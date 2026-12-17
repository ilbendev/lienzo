import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  WS_CLOSE,
  WS_PATH,
  can,
  decodeMessage,
  encodePresence,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
  parseClientPresence,
  sanitizeName,
  type ClientPresence,
  type Peer,
  type Role,
} from '@lienzo/shared';
import type { FastifyInstance } from 'fastify';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import * as Y from 'yjs';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { getRole } from '../boards/access.js';
import { createVersion, hasRecentVersion, type Snapshot } from '../boards/versions.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import type { RealtimeLimits } from './config.js';
import { DocManager, type DocEntry, type Listener } from './docs.js';
import { consumeTicket } from './tickets.js';

const hello = z.strictObject({ ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const MAX_HELLO_BYTES = 256;

export interface RealtimeHub {
  /** Current objects of a board (live if open, otherwise loaded from the database). */
  snapshot(boardId: string): Promise<Snapshot>;
  /** Replaces the board's objects with a snapshot, as an ordinary update to connected clients. */
  restore(boardId: string, data: Snapshot): Promise<void>;
  /** Re-checks membership for every open connection of a board, closing revoked ones. */
  revalidateBoard(boardId: string): Promise<void>;
  connectionCount(): number;
  close(): Promise<void>;
}

interface Conn extends Listener {
  ws: WebSocket;
  ip: string;
  state: 'pending' | 'ready' | 'closed';
  userId: string | null;
  boardId: string | null;
  role: Role | null;
  /** Random public id for presence; never the user id, so tabs of one user stay distinct. */
  peerId: string;
  name: string;
  presence: ClientPresence | null;
  entry: DocEntry | null;
  alive: boolean;
  lastActivity: number;
  tokens: number;
  lastRefill: number;
  violations: number;
  queue: Promise<void>;
}

/** True for a well-formed update that carries no changes. */
function isEmptyUpdate(update: Uint8Array): boolean {
  try {
    const { structs, ds } = Y.decodeUpdate(update);
    return structs.length === 0 && ds.clients.size === 0;
  } catch {
    return false;
  }
}

function reject(socket: Duplex, status: number, text: string): void {
  socket.write(
    `HTTP/1.1 ${String(status)} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
  socket.destroy();
}

export function attachRealtime(
  app: FastifyInstance,
  deps: { db: Db; env: Env; limits: RealtimeLimits },
): RealtimeHub {
  const { db, env, limits } = deps;
  const log = app.log;
  const docs = new DocManager(db, limits, log, async (entry) => {
    // Last person left and something changed: keep an automatic snapshot, at most one per gap.
    if (!entry.dirty || entry.objectCount === 0) return;
    if (await hasRecentVersion(db, entry.boardId, limits.autoVersionGapSeconds)) return;
    await createVersion(db, {
      boardId: entry.boardId,
      userId: null,
      label: 'Automática',
      auto: true,
      data: entry.snapshotObjects(),
    });
  });
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: limits.maxMessageBytes,
    perMessageDeflate: false,
  });
  const conns = new Set<Conn>();
  const perIp = new Map<string, number>();
  const perUser = new Map<string, number>();
  const perBoard = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string, delta: number): void => {
    const next = (map.get(key) ?? 0) + delta;
    if (next <= 0) map.delete(key);
    else map.set(key, next);
  };

  const clientIp = (req: IncomingMessage): string => {
    const forwarded = req.headers['x-forwarded-for'];
    if (env.TRUST_PROXY && typeof forwarded === 'string') {
      return forwarded.split(',')[0]?.trim() ?? req.socket.remoteAddress ?? 'unknown';
    }
    return req.socket.remoteAddress ?? 'unknown';
  };

  function close(conn: Conn, code: number, reason: string): void {
    if (conn.state === 'closed') return;
    conn.ws.close(code, reason);
    // A peer that ignores the close handshake must not keep the slot.
    setTimeout(() => conn.ws.terminate(), 2_000).unref();
  }

  function send(conn: Conn, data: Uint8Array | string): void {
    if (conn.ws.readyState !== conn.ws.OPEN) return;
    if (conn.ws.bufferedAmount > limits.maxBufferedBytes) {
      close(conn, WS_CLOSE.overloaded, 'slow consumer');
      return;
    }
    if (typeof data === 'string') conn.ws.send(data);
    else conn.ws.send(data, { binary: true });
  }

  const peerOf = (conn: Conn, presence: ClientPresence): Peer => ({
    id: conn.peerId,
    userId: conn.userId ?? '',
    name: conn.name,
    color: presence.color,
    cursor: presence.cursor,
  });

  /** Everyone else on the board who has announced themselves. */
  function peersOf(conn: Conn): Peer[] {
    const peers: Peer[] = [];
    for (const other of conns) {
      if (
        other !== conn &&
        other.state === 'ready' &&
        other.boardId === conn.boardId &&
        other.presence
      ) {
        peers.push(peerOf(other, other.presence));
      }
    }
    return peers.slice(0, 100);
  }

  function broadcastPresence(from: Conn, message: Parameters<typeof encodePresence>[0]): void {
    const frame = encodePresence(message);
    for (const other of conns) {
      if (other !== from && other.state === 'ready' && other.boardId === from.boardId)
        send(other, frame);
    }
  }

  function onClosed(conn: Conn): void {
    if (conn.state === 'closed') return;
    const announced = conn.presence !== null;
    conn.state = 'closed';
    conns.delete(conn);
    if (announced) broadcastPresence(conn, { t: 'leave', id: conn.peerId });
    bump(perIp, conn.ip, -1);
    if (conn.userId) bump(perUser, conn.userId, -1);
    if (conn.boardId) bump(perBoard, conn.boardId, -1);
    if (conn.entry) docs.release(conn.entry, conn);
  }

  async function authenticate(conn: Conn, data: RawData, isBinary: boolean): Promise<void> {
    const raw = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
    if (isBinary || raw.byteLength > MAX_HELLO_BYTES) {
      close(conn, WS_CLOSE.unauthorized, 'unauthorized');
      return;
    }
    let parsed: z.infer<typeof hello>;
    try {
      parsed = hello.parse(JSON.parse(raw.toString('utf8')));
    } catch {
      {
        close(conn, WS_CLOSE.unauthorized, 'unauthorized');
        return;
      }
    }
    const ticket = await consumeTicket(db, parsed.ticket);
    if (!ticket) {
      log.warn({ ip: conn.ip }, 'websocket ticket rejected');
      {
        close(conn, WS_CLOSE.unauthorized, 'unauthorized');
        return;
      }
    }
    // The ticket proves identity; access is decided again from the current membership.
    const role = await getRole(db, ticket.boardId, ticket.userId);
    if (!role || !can(role, 'doc:read')) {
      close(conn, WS_CLOSE.forbidden, 'forbidden');
      return;
    }
    if (
      (perUser.get(ticket.userId) ?? 0) >= limits.connectionsPerUser ||
      (perBoard.get(ticket.boardId) ?? 0) >= limits.connectionsPerBoard
    ) {
      {
        close(conn, WS_CLOSE.tooManyConnections, 'too many connections');
        return;
      }
    }
    const user = await db
      .selectFrom('users')
      .select('display_name')
      .where('id', '=', ticket.userId)
      .executeTakeFirst();
    if (!user) {
      close(conn, WS_CLOSE.forbidden, 'forbidden');
      return;
    }
    conn.name = sanitizeName(user.display_name);
    conn.userId = ticket.userId;
    conn.boardId = ticket.boardId;
    conn.role = role;
    bump(perUser, ticket.userId, 1);
    bump(perBoard, ticket.boardId, 1);
    const entry = await docs.open(ticket.boardId, conn);
    if (conn.state === 'closed') {
      docs.release(entry, conn);
      return;
    }
    conn.entry = entry;
    conn.state = 'ready';
    send(conn, JSON.stringify({ type: 'ready', role }));
    send(conn, encodeSyncStep1(Y.encodeStateVector(entry.doc)));
    send(conn, encodePresence({ t: 'snapshot', peers: peersOf(conn) }));
  }

  async function handleMessage(conn: Conn, data: RawData, isBinary: boolean): Promise<void> {
    if (!isBinary) {
      close(conn, 1003, 'binary frames only');
      return;
    }
    const entry = conn.entry;
    if (!entry) return;
    const raw = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
    let message;
    try {
      message = decodeMessage(raw);
    } catch {
      {
        close(conn, WS_CLOSE.badMessage, 'malformed message');
        return;
      }
    }
    if (message.kind === 'awareness') {
      // Anything that is not exactly a valid presence is a protocol violation.
      const presence = parseClientPresence(message.payload);
      if (!presence) {
        close(conn, WS_CLOSE.badMessage, 'malformed presence');
        return;
      }
      conn.presence = presence;
      broadcastPresence(conn, { t: 'state', peer: peerOf(conn, presence) });
      return;
    }
    if (message.sync === 'step1') {
      try {
        Y.decodeStateVector(message.payload);
        send(conn, encodeSyncStep2(Y.encodeStateAsUpdate(entry.doc, message.payload)));
      } catch {
        close(conn, WS_CLOSE.badMessage, 'malformed state vector');
      }
      return;
    }
    // step2 and update both write. Only editors and owners may.
    if (!can(conn.role, 'doc:write')) {
      // The sync handshake makes every client answer with a step2, which is empty for a viewer.
      if (isEmptyUpdate(message.payload)) return;
      conn.violations += 1;
      if (conn.violations === 1) {
        send(conn, JSON.stringify({ type: 'error', code: 'read_only' }));
        if (conn.userId && conn.boardId) {
          await recordAudit(db, {
            event: 'ws_write_denied',
            userId: conn.userId,
            ip: conn.ip,
            meta: { boardId: conn.boardId },
          });
        }
      }
      if (conn.violations > limits.maxViolations) close(conn, WS_CLOSE.policy, 'read-only');
      return;
    }
    const result = entry.apply(message.payload, conn);
    if (result === 'bad') close(conn, WS_CLOSE.badMessage, 'malformed update');
    else if (result === 'too_big') close(conn, WS_CLOSE.tooBig, 'document too large');
    else if (result === 'too_many_objects') close(conn, WS_CLOSE.policy, 'too many objects');
  }

  function onConnection(ws: WebSocket, ip: string): void {
    const now = Date.now();
    const conn: Conn = {
      ws,
      ip,
      state: 'pending',
      userId: null,
      boardId: null,
      role: null,
      peerId: randomBytes(8).toString('hex'),
      name: '',
      presence: null,
      entry: null,
      alive: true,
      lastActivity: now,
      tokens: limits.messageBurst,
      lastRefill: now,
      violations: 0,
      queue: Promise.resolve(),
      sendUpdate: (update) => send(conn, encodeUpdate(update)),
    };
    conns.add(conn);
    bump(perIp, ip, 1);
    const authTimer = setTimeout(() => {
      if (conn.state === 'pending') close(conn, WS_CLOSE.unauthorized, 'auth timeout');
    }, limits.authTimeoutMs);
    authTimer.unref();

    ws.on('pong', () => {
      conn.alive = true;
    });
    ws.on('message', (data: RawData, isBinary: boolean) => {
      const t = Date.now();
      conn.tokens = Math.min(
        limits.messageBurst,
        conn.tokens + ((t - conn.lastRefill) / 1000) * limits.messagesPerSecond,
      );
      conn.lastRefill = t;
      if (conn.tokens < 1) {
        close(conn, WS_CLOSE.policy, 'rate limit');
        return;
      }
      conn.tokens -= 1;
      conn.lastActivity = t;
      conn.queue = conn.queue
        .then(() =>
          conn.state === 'pending'
            ? authenticate(conn, data, isBinary)
            : handleMessage(conn, data, isBinary),
        )
        .catch((error: unknown) => {
          log.error({ err: error }, 'websocket handler failed');
          close(conn, 1011, 'internal error');
        });
    });
    ws.on('close', () => {
      clearTimeout(authTimer);
      onClosed(conn);
    });
    ws.on('error', () => ws.terminate());
  }

  app.server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = (req.url ?? '').split('?')[0];
    if (path !== WS_PATH) {
      reject(socket, 404, 'Not Found');
      return;
    }
    // Browsers always send Origin on WebSocket handshakes; anything else is refused.
    if (!req.headers.origin || !env.ALLOWED_ORIGINS.includes(req.headers.origin)) {
      log.warn({ origin: req.headers.origin }, 'websocket origin rejected');
      {
        reject(socket, 403, 'Forbidden');
        return;
      }
    }
    const ip = clientIp(req);
    if ((perIp.get(ip) ?? 0) >= limits.connectionsPerIp) {
      reject(socket, 429, 'Too Many Requests');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, ip));
  });

  async function revalidateBoard(boardId: string): Promise<void> {
    const open = [...conns].filter((c) => c.boardId === boardId && c.state === 'ready');
    if (open.length === 0) return;
    const rows = await db
      .selectFrom('board_members')
      .select(['user_id', 'role'])
      .where('board_id', '=', boardId)
      .where('user_id', 'in', [...new Set(open.map((c) => c.userId ?? ''))])
      .execute();
    const roles = new Map(rows.map((r) => [r.user_id, r.role]));
    for (const conn of open) {
      const current = conn.userId ? roles.get(conn.userId) : undefined;
      if (!current) {
        close(conn, WS_CLOSE.forbidden, 'access revoked');
      } else if (current !== conn.role) {
        conn.role = current as Role;
        send(conn, JSON.stringify({ type: 'role', role: current }));
      }
    }
  }

  const revalidateTimer = setInterval(() => {
    for (const boardId of docs.activeBoardIds()) {
      revalidateBoard(boardId).catch((error: unknown) =>
        log.error({ err: error }, 'revalidation failed'),
      );
    }
  }, limits.revalidateMs);
  const heartbeatTimer = setInterval(() => {
    const now = Date.now();
    for (const conn of conns) {
      if (!conn.alive) {
        conn.ws.terminate();
        continue;
      }
      if (now - conn.lastActivity > limits.idleTimeoutMs) {
        close(conn, WS_CLOSE.policy, 'idle');
        continue;
      }
      conn.alive = false;
      conn.ws.ping();
    }
  }, limits.heartbeatMs);
  revalidateTimer.unref();
  heartbeatTimer.unref();

  return {
    snapshot: (boardId) => docs.withEntry(boardId, (entry) => entry.snapshotObjects()),
    restore: (boardId, data) =>
      docs.withEntry(boardId, async (entry) => {
        entry.restoreObjects(data);
        await entry.flush();
      }),
    revalidateBoard,
    connectionCount: () => conns.size,
    close: async () => {
      clearInterval(revalidateTimer);
      clearInterval(heartbeatTimer);
      for (const conn of conns) conn.ws.terminate();
      wss.close();
      await docs.shutdown();
    },
  };
}

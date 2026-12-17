import type { AddressInfo } from 'node:net';
import {
  decodeMessage,
  encodePresence,
  encodeSyncStep1,
  parseServerPresence,
  type ClientPresence,
  type ServerPresence,
  encodeSyncStep2,
  encodeUpdate,
  WS_PATH,
} from '@lienzo/shared';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { ORIGIN, send, type Actor, type TestApp } from './helpers.js';

export async function listen(t: TestApp): Promise<string> {
  await t.app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = t.app.server.address() as AddressInfo;
  return `ws://127.0.0.1:${String(port)}${WS_PATH}`;
}

export async function ticketFor(t: TestApp, actor: Actor, boardId: string): Promise<string> {
  const res = await send(t.app, 'POST', `/api/boards/${boardId}/ws-ticket`, {
    cookies: actor.cookies,
  });
  if (res.statusCode !== 200) throw new Error(`ticket request failed: ${String(res.statusCode)}`);
  return res.json<{ ticket: string }>().ticket;
}

export async function until(
  check: () => boolean | Promise<boolean>,
  timeoutMs = 4000,
): Promise<void> {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

export interface ClientOptions {
  /** Reuse a document, to model a client that goes offline and comes back with its edits. */
  doc?: Y.Doc;
  origin?: string | null;
  autoPong?: boolean;
}

/** A minimal Yjs client speaking the real wire protocol. */
export class TestClient {
  readonly doc: Y.Doc;
  readonly ws: WebSocket;
  role: string | null = null;
  closed: { code: number; reason: string } | null = null;
  rejectedStatus: number | null = null;
  texts: Record<string, unknown>[] = [];
  presence: ServerPresence[] = [];

  constructor(url: string, options: ClientOptions = {}) {
    this.doc = options.doc ?? new Y.Doc();
    const origin = options.origin === undefined ? ORIGIN : options.origin;
    this.ws = new WebSocket(url, {
      ...(origin ? { origin } : {}),
      ...(options.autoPong === false ? { autoPong: false } : {}),
    });
    this.ws.on('unexpected-response', (_req, res) => {
      this.rejectedStatus = res.statusCode ?? 0;
      res.destroy();
    });
    this.ws.on('error', () => undefined);
    this.ws.on('close', (code, reason) => {
      this.closed = { code, reason: reason.toString() };
    });
    this.ws.on('message', (data: Buffer, isBinary) => {
      if (!isBinary) {
        const msg = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
        this.texts.push(msg);
        if (msg['type'] === 'ready') {
          this.role = String(msg['role']);
          this.ws.send(encodeSyncStep1(Y.encodeStateVector(this.doc)));
        } else if (msg['type'] === 'role') {
          this.role = String(msg['role']);
        }
        return;
      }
      const message = decodeMessage(data);
      if (message.kind === 'awareness') {
        const parsed = parseServerPresence(message.payload);
        if (parsed) this.presence.push(parsed);
        return;
      }
      if (message.sync === 'step1') {
        this.ws.send(encodeSyncStep2(Y.encodeStateAsUpdate(this.doc, message.payload)));
      } else {
        Y.applyUpdate(this.doc, message.payload, 'remote');
      }
    });
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'remote' && this.ws.readyState === WebSocket.OPEN)
        this.ws.send(encodeUpdate(update));
    });
  }

  get objects(): Y.Map<unknown> {
    return this.doc.getMap('objects');
  }

  opened(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }
      this.ws.once('open', resolve);
      this.ws.once('close', () => reject(new Error('closed before open')));
    });
  }

  hello(ticket: string): void {
    this.ws.send(JSON.stringify({ ticket }));
  }

  announce(presence: ClientPresence): void {
    this.ws.send(encodePresence(presence));
  }

  raw(data: Uint8Array | string): void {
    this.ws.send(data);
  }

  waitReady(): Promise<void> {
    return until(() => this.role !== null || this.closed !== null).then(() => {
      if (this.role === null)
        throw new Error(`never became ready, closed ${JSON.stringify(this.closed)}`);
    });
  }

  waitClosed(): Promise<{ code: number; reason: string }> {
    return until(() => this.closed !== null).then(
      () => this.closed as { code: number; reason: string },
    );
  }

  close(): void {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
      this.ws.terminate();
  }
}

export async function connect(
  t: TestApp,
  url: string,
  actor: Actor,
  boardId: string,
  options: ClientOptions = {},
): Promise<TestClient> {
  const client = new TestClient(url, options);
  await client.opened();
  client.hello(await ticketFor(t, actor, boardId));
  await client.waitReady();
  return client;
}

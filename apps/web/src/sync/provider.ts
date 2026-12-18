import {
  WS_CLOSE,
  WS_PATH,
  decodeMessage,
  encodePresence,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
  parseServerPresence,
  PALETTE,
  type ClientPresence,
} from '@lienzo/shared';
import * as Y from 'yjs';
import type { Role } from '../api/client.js';
import { PeerStore } from './peers.js';

export type SyncStatus = 'connecting' | 'online' | 'offline' | 'forbidden';

export interface ProviderOptions {
  doc: Y.Doc;
  getTicket: () => Promise<string>;
  url?: string;
  onStatus: (status: SyncStatus) => void;
  onRole: (role: Role) => void;
  /** Colour for this tab's cursor. */
  color?: string;
}

const ORIGIN = 'remote';

/**
 * Keeps a Y.Doc in sync with the server. Local edits made while offline stay in the document and are
 * exchanged by the state-vector handshake on the next connection, so nothing is lost on reconnect.
 */
export class SyncProvider {
  private ws: WebSocket | null = null;
  private attempts = 0;
  /** Identifies the latest connection attempt; anything started earlier is stale and must do nothing. */
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly url: string;
  readonly peers = new PeerStore();
  private cursor: { x: number; y: number } | null = null;
  private lastSent = 0;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private readonly color: string;

  constructor(private readonly opts: ProviderOptions) {
    this.url =
      opts.url ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`;
    this.color = opts.color ?? PALETTE[Math.floor(Math.random() * 5) + 1] ?? '#1971c2';
    opts.doc.on('update', this.onLocalUpdate);
  }

  start(): void {
    window.addEventListener('offline', this.onNetworkLost);
    window.addEventListener('online', this.onNetworkBack);
    void this.connect();
  }

  /** A dead network is noticed immediately instead of after the heartbeat timeout. */
  private readonly onNetworkLost = (): void => {
    this.ws?.close(4000, 'offline');
  };

  private readonly onNetworkBack = (): void => {
    if (this.ready || this.isStopped()) return;
    if (this.timer) clearTimeout(this.timer);
    this.attempts = 0;
    void this.connect();
  };

  destroy(): void {
    this.stopped = true;
    window.removeEventListener('offline', this.onNetworkLost);
    window.removeEventListener('online', this.onNetworkBack);
    this.opts.doc.off('update', this.onLocalUpdate);
    if (this.timer) clearTimeout(this.timer);
    if (this.pending) clearTimeout(this.pending);
    this.ws?.close(1000);
  }

  private readonly onLocalUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin !== ORIGIN && this.ws?.readyState === WebSocket.OPEN && this.ready) {
      this.ws.send(encodeUpdate(update));
    }
  };

  private ready = false;

  private isStopped(): boolean {
    return this.stopped;
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    const generation = ++this.generation;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.opts.onStatus('connecting');
    let ticket: string;
    try {
      ticket = await this.opts.getTicket();
    } catch {
      if (generation === this.generation) this.scheduleRetry();
      return;
    }
    // Another attempt started while the ticket was being fetched (for example the network came back):
    // that one owns the connection, so this one must not open a second socket.
    if (this.isStopped() || generation !== this.generation) return;
    const previous = this.ws;
    this.ws = null;
    previous?.close(1000);
    const ws = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.ready = false;
    ws.onopen = () => {
      ws.send(JSON.stringify({ ticket }));
    };
    ws.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
      if (this.ws === ws) this.onMessage(ws, event.data);
    };
    ws.onclose = (event) => {
      // The close of a socket that was already replaced says nothing about the current connection.
      if (this.ws !== ws) return;
      this.ready = false;
      this.peers.clear();
      if (this.stopped) return;
      if (event.code === WS_CLOSE.forbidden) {
        this.opts.onStatus('forbidden');
        return;
      }
      this.opts.onStatus('offline');
      this.scheduleRetry();
    };
    ws.onerror = () => {
      ws.close();
    };
  }

  private onMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    const doc = this.opts.doc;
    if (typeof data === 'string') {
      const msg = JSON.parse(data) as { type?: string; role?: Role };
      if (msg.type === 'ready' && msg.role) {
        this.ready = true;
        this.attempts = 0;
        this.opts.onRole(msg.role);
        this.opts.onStatus('online');
        ws.send(encodeSyncStep1(Y.encodeStateVector(doc)));
        this.sendPresence();
      } else if (msg.type === 'role' && msg.role) {
        this.opts.onRole(msg.role);
      }
      return;
    }
    let message;
    try {
      message = decodeMessage(new Uint8Array(data));
    } catch {
      ws.close(WS_CLOSE.badMessage);
      return;
    }
    if (message.kind === 'awareness') {
      // Remote presence is untrusted input like everything else: ignore what does not validate.
      const presence = parseServerPresence(message.payload);
      if (presence) this.peers.apply(presence);
      return;
    }
    if (message.sync === 'step1') {
      ws.send(encodeSyncStep2(Y.encodeStateAsUpdate(doc, message.payload)));
    } else {
      Y.applyUpdate(doc, message.payload, ORIGIN);
    }
  }

  /** Reports the local pointer (world coordinates), at most about 20 times a second. */
  setCursor(cursor: { x: number; y: number } | null): void {
    this.cursor = cursor;
    const wait = 50 - (Date.now() - this.lastSent);
    if (wait <= 0) this.sendPresence();
    else this.pending ??= setTimeout(() => this.sendPresence(), wait);
  }

  private sendPresence(): void {
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
    if (this.ws?.readyState !== WebSocket.OPEN || !this.ready) return;
    const presence: ClientPresence = { color: this.color, cursor: this.cursor };
    this.lastSent = Date.now();
    this.ws.send(encodePresence(presence));
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    this.attempts += 1;
    const base = Math.min(10_000, 500 * 2 ** Math.min(this.attempts, 5));
    this.timer = setTimeout(
      () => {
        this.timer = null;
        if (!this.ready) void this.connect();
      },
      base / 2 + Math.random() * (base / 2),
    );
  }
}

import {
  WS_CLOSE,
  WS_PATH,
  decodeMessage,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
} from '@lienzo/shared';
import * as Y from 'yjs';
import type { Role } from '../api/client.js';

export type SyncStatus = 'connecting' | 'online' | 'offline' | 'forbidden';

export interface ProviderOptions {
  doc: Y.Doc;
  getTicket: () => Promise<string>;
  url?: string;
  onStatus: (status: SyncStatus) => void;
  onRole: (role: Role) => void;
}

const ORIGIN = 'remote';

/**
 * Keeps a Y.Doc in sync with the server. Local edits made while offline stay in the document and are
 * exchanged by the state-vector handshake on the next connection, so nothing is lost on reconnect.
 */
export class SyncProvider {
  private ws: WebSocket | null = null;
  private attempts = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly url: string;

  constructor(private readonly opts: ProviderOptions) {
    this.url =
      opts.url ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`;
    opts.doc.on('update', this.onLocalUpdate);
  }

  start(): void {
    void this.connect();
  }

  destroy(): void {
    this.stopped = true;
    this.opts.doc.off('update', this.onLocalUpdate);
    if (this.timer) clearTimeout(this.timer);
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
    this.opts.onStatus('connecting');
    let ticket: string;
    try {
      ticket = await this.opts.getTicket();
    } catch {
      this.scheduleRetry();
      return;
    }
    if (this.isStopped()) return;
    const ws = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.ready = false;
    ws.onopen = () => {
      ws.send(JSON.stringify({ ticket }));
    };
    ws.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
      this.onMessage(ws, event.data);
    };
    ws.onclose = (event) => {
      this.ready = false;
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
    if (message.kind !== 'sync') return;
    if (message.sync === 'step1') {
      ws.send(encodeSyncStep2(Y.encodeStateAsUpdate(doc, message.payload)));
    } else {
      Y.applyUpdate(doc, message.payload, ORIGIN);
    }
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    this.attempts += 1;
    const base = Math.min(10_000, 500 * 2 ** Math.min(this.attempts, 5));
    this.timer = setTimeout(() => void this.connect(), base / 2 + Math.random() * (base / 2));
  }
}

import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncProvider, type SyncStatus } from './provider.js';

class FakeSocket {
  static readonly OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 1;
  binaryType = '';
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: unknown[] = [];
  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
  }
  send(data: unknown): void {
    this.sent.push(data);
  }
  close(code = 1000): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    queueMicrotask(() => this.onclose?.({ code }));
  }
  serverReady(): void {
    this.onmessage?.({ data: JSON.stringify({ type: 'ready', role: 'editor' }) });
  }
}

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('SyncProvider connection handling', () => {
  const win = new EventTarget();
  let statuses: SyncStatus[];

  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.instances = [];
    statuses = [];
    vi.stubGlobal('window', win);
    vi.stubGlobal('location', { protocol: 'http:', host: 'localhost' });
    vi.stubGlobal('WebSocket', FakeSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const make = (getTicket: () => Promise<string>) => {
    const provider = new SyncProvider({
      doc: new Y.Doc(),
      getTicket,
      onStatus: (s) => statuses.push(s),
      onRole: () => undefined,
    });
    provider.start();
    return provider;
  };

  it('opens a single socket when the network returns while a connection attempt is in flight', async () => {
    const tickets = [deferred<string>(), deferred<string>()];
    let n = 0;
    const provider = make(() => (tickets[n++] ?? deferred<string>()).promise);
    win.dispatchEvent(new Event('online'));
    tickets[0]?.resolve('t1');
    tickets[1]?.resolve('t2');
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSocket.instances).toHaveLength(1);
    provider.destroy();
  });

  it('does not start a second attempt from a stale retry timer once connected', async () => {
    const failing = deferred<string>();
    let n = 0;
    const provider = make(() => (n++ === 0 ? failing.promise : Promise.resolve('t')));
    win.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.instances[0]?.serverReady();
    failing.reject(new Error('offline'));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(statuses.at(-1)).toBe('online');
    provider.destroy();
  });

  it('ignores the close of a replaced socket', async () => {
    const provider = make(() => Promise.resolve('t'));
    await vi.advanceTimersByTimeAsync(0);
    const first = FakeSocket.instances[0];
    first?.serverReady();
    // A forced reconnect replaces the socket; the old one then reports its close late.
    first?.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(2_000);
    const second = FakeSocket.instances.at(-1);
    second?.serverReady();
    first?.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(statuses.at(-1)).toBe('online');
    expect(FakeSocket.instances.filter((s) => s.readyState !== 3)).toHaveLength(1);
    provider.destroy();
  });
});

import type { Peer, ServerPresence } from '@lienzo/shared';

/** Remote participants, built only from messages that already passed schema validation. */
export class PeerStore {
  private peers = new Map<string, Peer>();
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }

  apply(message: ServerPresence): void {
    if (message.t === 'snapshot') this.peers = new Map(message.peers.map((p) => [p.id, p]));
    else if (message.t === 'state') this.peers.set(message.peer.id, message.peer);
    else this.peers.delete(message.id);
    this.notify();
  }

  clear(): void {
    if (this.peers.size === 0) return;
    this.peers.clear();
    this.notify();
  }

  all(): Peer[] {
    return [...this.peers.values()];
  }

  /** One entry per person, even with several tabs open. */
  people(): { userId: string; name: string; color: string }[] {
    const seen = new Map<string, { userId: string; name: string; color: string }>();
    for (const p of this.peers.values()) {
      if (!seen.has(p.userId))
        seen.set(p.userId, { userId: p.userId, name: p.name, color: p.color });
    }
    return [...seen.values()];
  }
}

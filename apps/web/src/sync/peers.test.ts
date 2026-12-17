import { describe, expect, it } from 'vitest';
import { PeerStore } from './peers.js';

const peer = (id: string, userId: string, name = 'Ana') => ({
  id,
  userId,
  name,
  color: '#e03131',
  cursor: null,
});
const U1 = '3f6c1b0e-5a2d-4d8e-9c1a-0b7f2d4e6a11';
const U2 = '4f6c1b0e-5a2d-4d8e-9c1a-0b7f2d4e6a22';

describe('PeerStore', () => {
  it('applies snapshots, updates and departures', () => {
    const s = new PeerStore();
    s.apply({ t: 'snapshot', peers: [peer('aaaaaaaaaaaaaaaa', U1)] });
    s.apply({
      t: 'state',
      peer: { ...peer('bbbbbbbbbbbbbbbb', U2, 'Beto'), cursor: { x: 1, y: 2 } },
    });
    expect(s.all()).toHaveLength(2);
    s.apply({ t: 'leave', id: 'aaaaaaaaaaaaaaaa' });
    expect(s.all().map((p) => p.name)).toEqual(['Beto']);
  });
  it('lists one person once even with two tabs, and clears on disconnect', () => {
    const s = new PeerStore();
    s.apply({ t: 'state', peer: peer('aaaaaaaaaaaaaaaa', U1) });
    s.apply({ t: 'state', peer: peer('cccccccccccccccc', U1) });
    expect(s.all()).toHaveLength(2);
    expect(s.people()).toHaveLength(1);
    let changes = 0;
    s.subscribe(() => (changes += 1));
    s.clear();
    expect(s.all()).toHaveLength(0);
    expect(changes).toBe(1);
  });
});

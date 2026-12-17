import { describe, expect, it } from 'vitest';
import { decodeMessage } from './realtime.js';
import {
  MAX_PRESENCE_BYTES,
  encodePresence,
  parseClientPresence,
  parseServerPresence,
  sanitizeName,
} from './presence.js';

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const ok = { color: '#e03131', cursor: { x: 10, y: -20.5 } };

describe('client presence', () => {
  it('accepts a valid cursor, and a null cursor', () => {
    expect(parseClientPresence(bytes(ok))).toEqual(ok);
    expect(parseClientPresence(bytes({ color: '#1971c2', cursor: null }))).not.toBeNull();
  });

  it.each([
    ['colour outside the palette', { ...ok, color: '#123456' }],
    ['css injection as colour', { ...ok, color: 'red;background:url(x)' }],
    ['non-numeric coordinate', { ...ok, cursor: { x: '1', y: 2 } }],
    ['out of range coordinate', { ...ok, cursor: { x: 1e9, y: 0 } }],
    ['extra field (identity spoofing)', { ...ok, userId: '3f6c1b0e-5a2d-4d8e-9c1a-0b7f2d4e6a11' }],
    ['extra field (name)', { ...ok, name: 'Admin' }],
    ['missing cursor', { color: '#e03131' }],
    ['array', [1, 2]],
  ])('rejects %s', (_label, value) => {
    expect(parseClientPresence(bytes(value))).toBeNull();
  });

  it('rejects non-JSON, invalid UTF-8 and oversized payloads', () => {
    expect(parseClientPresence(new TextEncoder().encode('{nope'))).toBeNull();
    expect(parseClientPresence(new Uint8Array([0xff, 0xfe, 0x7b]))).toBeNull();
    const big = bytes({ ...ok, pad: 'x'.repeat(MAX_PRESENCE_BYTES) });
    expect(parseClientPresence(big)).toBeNull();
  });

  it('round-trips through the awareness frame', () => {
    const frame = decodeMessage(encodePresence(ok));
    expect(frame.kind).toBe('awareness');
    if (frame.kind === 'awareness') expect(parseClientPresence(frame.payload)).toEqual(ok);
  });
});

describe('server presence', () => {
  const peer = {
    id: 'a1b2c3d4e5f60718',
    userId: '3f6c1b0e-5a2d-4d8e-9c1a-0b7f2d4e6a11',
    name: 'Ana',
    color: '#2f9e44',
    cursor: null,
  };
  it('accepts snapshots, states and leaves', () => {
    expect(parseServerPresence(bytes({ t: 'snapshot', peers: [peer] }))).not.toBeNull();
    expect(parseServerPresence(bytes({ t: 'state', peer }))).not.toBeNull();
    expect(parseServerPresence(bytes({ t: 'leave', id: peer.id }))).not.toBeNull();
  });
  it('rejects a hostile name, bad id and unknown message types', () => {
    expect(
      parseServerPresence(bytes({ t: 'state', peer: { ...peer, name: 'x'.repeat(41) } })),
    ).toBeNull();
    expect(
      parseServerPresence(bytes({ t: 'state', peer: { ...peer, name: 'a\u0000b' } })),
    ).toBeNull();
    expect(parseServerPresence(bytes({ t: 'state', peer: { ...peer, id: '../..' } }))).toBeNull();
    expect(parseServerPresence(bytes({ t: 'eval', code: '1' }))).toBeNull();
  });
});

describe('sanitizeName', () => {
  it('caps length and strips control characters', () => {
    expect(sanitizeName('x'.repeat(100))).toHaveLength(40);
    expect(sanitizeName('a\nb\u0000c')).toBe('a b c');
    expect(sanitizeName('   ')).toBe('Anónimo');
  });
});

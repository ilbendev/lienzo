import { describe, expect, it } from 'vitest';
import { decodeMessage, encodeSyncStep1, encodeSyncStep2, encodeUpdate } from './realtime.js';

describe('wire protocol', () => {
  it('round-trips the three sync messages', () => {
    const payload = new Uint8Array([1, 2, 3, 250]);
    expect(decodeMessage(encodeSyncStep1(payload))).toEqual({
      kind: 'sync',
      sync: 'step1',
      payload,
    });
    expect(decodeMessage(encodeSyncStep2(payload))).toEqual({
      kind: 'sync',
      sync: 'step2',
      payload,
    });
    expect(decodeMessage(encodeUpdate(payload))).toEqual({ kind: 'sync', sync: 'update', payload });
  });

  it.each([
    ['empty', new Uint8Array([])],
    ['unknown type', new Uint8Array([9, 0])],
    ['unknown sync kind', new Uint8Array([0, 7, 0])],
    ['truncated payload', new Uint8Array([0, 2, 10, 1])],
    ['trailing bytes', new Uint8Array([0, 2, 1, 5, 99])],
  ])('rejects %s', (_label, bytes) => {
    expect(() => decodeMessage(bytes)).toThrow();
  });
});

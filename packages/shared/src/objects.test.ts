import { describe, expect, it } from 'vitest';
import { DOC_LIMITS, parseObject } from './objects.js';

const id = '3f6c1b0e-5a2d-4d8e-9c1a-0b7f2d4e6a11';
const base = { id, type: 'rect', x: 0, y: 0, w: 10, h: 10 };

describe('parseObject', () => {
  it('fills defaults for a minimal object', () => {
    expect(parseObject(base)).toMatchObject({ rotation: 0, strokeWidth: 2, fill: null, text: '' });
  });

  it.each([
    ['unknown type', { ...base, type: 'script' }],
    ['non-uuid id', { ...base, id: '../../etc' }],
    ['NaN coordinate', { ...base, x: Number.NaN }],
    ['Infinity size', { ...base, w: Number.POSITIVE_INFINITY }],
    ['huge coordinate', { ...base, x: 1e12 }],
    ['css colour injection', { ...base, stroke: 'red; background:url(x)' }],
    ['named colour', { ...base, fill: 'red' }],
    ['giant text', { ...base, text: 'a'.repeat(DOC_LIMITS.maxTextLength + 1) }],
    ['text of wrong type', { ...base, text: { toString: 1 } }],
    ['points out of range', { ...base, points: [0, 2] }],
    ['too many points', { ...base, points: new Array(DOC_LIMITS.maxDrawPoints * 2 + 1).fill(0.5) }],
    ['stroke width zero', { ...base, strokeWidth: 0 }],
    ['not an object', 'rect'],
    ['null', null],
  ])('rejects %s', (_label, raw) => {
    expect(parseObject(raw)).toBeNull();
  });

  it('drops unknown keys', () => {
    expect(
      parseObject({ ...base, __proto__: { polluted: true }, onclick: 'x' }),
    ).not.toHaveProperty('onclick');
  });
});

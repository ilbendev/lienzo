import { describe, expect, it } from 'vitest';
import { parseRoute } from './route.js';

const id = '3f6c1b0e-5a2d-4d8e-9c1a-0b7f2d4e6a11';
const token = 'A'.repeat(43);

describe('parseRoute', () => {
  it('parses boards, a board and an invite link', () => {
    expect(parseRoute('')).toEqual({ name: 'boards' });
    expect(parseRoute(`#/b/${id}`)).toEqual({ name: 'board', id });
    expect(parseRoute(`#/join/${token}`)).toEqual({ name: 'join', token });
  });
  it('falls back to the board list for anything malformed', () => {
    for (const hash of [
      '#/b/../../x',
      '#/b/not-a-uuid',
      '#/join/short',
      '#/join/' + 'A'.repeat(44),
      '#/x',
    ]) {
      expect(parseRoute(hash)).toEqual({ name: 'boards' });
    }
  });
});

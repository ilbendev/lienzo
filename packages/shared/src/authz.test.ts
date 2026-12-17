import { describe, expect, it } from 'vitest';
import { ACTIONS, can, type Action } from './authz.js';
import type { Role } from './index.js';

// Written out by hand on purpose: the implementation must match this table, not derive it.
const EXPECTED: Record<Action, Record<Role, boolean>> = {
  'board:read': { owner: true, editor: true, viewer: true },
  'board:rename': { owner: true, editor: false, viewer: false },
  'board:delete': { owner: true, editor: false, viewer: false },
  'members:list': { owner: true, editor: true, viewer: true },
  'members:view_email': { owner: true, editor: false, viewer: false },
  'members:update_role': { owner: true, editor: false, viewer: false },
  'members:remove': { owner: true, editor: false, viewer: false },
  'members:leave': { owner: false, editor: true, viewer: true },
  'invites:create': { owner: true, editor: false, viewer: false },
  'invites:list': { owner: true, editor: false, viewer: false },
  'invites:revoke': { owner: true, editor: false, viewer: false },
  'doc:read': { owner: true, editor: true, viewer: true },
  'doc:write': { owner: true, editor: true, viewer: false },
  'versions:create': { owner: true, editor: true, viewer: false },
  'versions:restore': { owner: true, editor: false, viewer: false },
  'versions:delete': { owner: true, editor: false, viewer: false },
};

describe('authorization matrix (role x action)', () => {
  it('covers every action', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...ACTIONS].sort());
  });

  for (const action of ACTIONS) {
    for (const role of ['owner', 'editor', 'viewer'] as const) {
      it(`${role} ${EXPECTED[action][role] ? 'can' : 'cannot'} ${action}`, () => {
        expect(can(role, action)).toBe(EXPECTED[action][role]);
      });
    }
    it(`a non-member cannot ${action}`, () => {
      expect(can(null, action)).toBe(false);
      expect(can(undefined, action)).toBe(false);
    });
  }
});

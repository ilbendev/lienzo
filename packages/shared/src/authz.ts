import type { Role } from './index.js';

/** Every guarded operation on a board. The server enforces this table; the UI only mirrors it. */
export const ACTIONS = [
  'board:read',
  'board:rename',
  'board:delete',
  'members:list',
  'members:view_email',
  'members:update_role',
  'members:remove',
  'members:leave',
  'invites:create',
  'invites:list',
  'invites:revoke',
  'doc:read',
  'doc:write',
  'versions:create',
  'versions:restore',
  'versions:delete',
] as const;
export type Action = (typeof ACTIONS)[number];

const MATRIX: Record<Role, readonly Action[]> = {
  owner: [
    'board:read',
    'board:rename',
    'board:delete',
    'members:list',
    'members:view_email',
    'members:update_role',
    'members:remove',
    'invites:create',
    'invites:list',
    'invites:revoke',
    'doc:read',
    'doc:write',
    'versions:create',
    'versions:restore',
    'versions:delete',
  ],
  editor: [
    'board:read',
    'members:list',
    'members:leave',
    'doc:read',
    'doc:write',
    'versions:create',
  ],
  viewer: ['board:read', 'members:list', 'members:leave', 'doc:read'],
};

/** Non-members (null) can do nothing. */
export function can(role: Role | null | undefined, action: Action): boolean {
  return role != null && MATRIX[role].includes(action);
}

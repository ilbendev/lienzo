import { z } from 'zod';

export const roleSchema = z.enum(['owner', 'editor', 'viewer']);
export type Role = z.infer<typeof roleSchema>;

export const ROLES: readonly Role[] = roleSchema.options;
export * from './auth.js';
export * from './authz.js';
export * from './boards.js';
export * from './realtime.js';
export * from './objects.js';
export * from './presence.js';

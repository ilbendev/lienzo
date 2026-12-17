import { z } from 'zod';

export const INVITE_ROLES = ['editor', 'viewer'] as const;
export const inviteRoleSchema = z.enum(INVITE_ROLES);

export const LIMITS = {
  boardsOwnedPerUser: 50,
  membersPerBoard: 100,
  activeInvitesPerBoard: 20,
  inviteMaxHours: 720,
  versionsPerBoard: 30,
  versionLabelMax: 80,
} as const;

export const createBoardSchema = z.strictObject({ name: z.string().trim().min(1).max(100) });
export const renameBoardSchema = createBoardSchema;

export const createInviteSchema = z.strictObject({
  role: inviteRoleSchema,
  expiresInHours: z.number().int().min(1).max(LIMITS.inviteMaxHours).default(168),
});

export const createVersionSchema = z.strictObject({
  label: z.string().trim().min(1).max(LIMITS.versionLabelMax),
});

export const updateMemberSchema = z.strictObject({ role: inviteRoleSchema });

/** 32 random bytes in base64url are exactly 43 characters. */
export const redeemInviteSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

export const deleteAccountSchema = z.strictObject({ password: z.string().min(1).max(128) });

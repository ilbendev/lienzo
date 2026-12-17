import { describe, expect, it } from 'vitest';
import { roleSchema } from './index.js';

describe('roleSchema', () => {
  it('accepts the three board roles', () => {
    for (const role of ['owner', 'editor', 'viewer']) {
      expect(roleSchema.safeParse(role).success).toBe(true);
    }
  });

  it('rejects anything else', () => {
    expect(roleSchema.safeParse('admin').success).toBe(false);
    expect(roleSchema.safeParse(undefined).success).toBe(false);
  });
});

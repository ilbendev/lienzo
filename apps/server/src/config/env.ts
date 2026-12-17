import { z } from 'zod';

const PLACEHOLDER = /^change-me/i;

const originList = z
  .string()
  .min(1)
  .transform((value) => value.split(',').map((item) => item.trim()))
  .pipe(
    z.array(
      z.url().refine((value) => new URL(value).origin === value, 'must be a bare origin, no path'),
    ),
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().startsWith('postgres'),
    JWT_ACCESS_SECRET: z.string().min(32),
    ALLOWED_ORIGINS: originList,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    for (const key of ['DATABASE_URL', 'JWT_ACCESS_SECRET'] as const) {
      if (PLACEHOLDER.test(env[key])) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'placeholder value in production' });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Validates the environment once at startup and fails fast with every problem listed. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}

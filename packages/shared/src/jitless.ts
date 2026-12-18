import { z } from 'zod';

/**
 * Side-effect module for browsers: import it before anything else that builds schemas.
 * zod compiles validators with `new Function` when it can, and a page served with Trusted Types
 * and no `unsafe-eval` must not even try.
 */
z.config({ jitless: true });

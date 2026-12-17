import { loadEnv } from './config/env.js';
import { createDb } from './db/client.js';
import { buildApp } from './app.js';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const app = buildApp({ env, db });

const shutdown = async (): Promise<void> => {
  await app.close();
  await db.destroy();
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

await app.listen({ host: env.HOST, port: env.PORT });

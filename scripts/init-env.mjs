// Creates .env from .env.example with random secrets. Refuses to overwrite.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

if (existsSync('.env')) {
  console.log('.env already exists; leaving it untouched.');
  process.exit(0);
}
const secret = (bytes = 24) => randomBytes(bytes).toString('base64url');
const pw = { POSTGRES: secret(), MIGRATOR: secret(), APP: secret() };
let text = readFileSync('.env.example', 'utf8');
text = text
  .replace('POSTGRES_PASSWORD=change-me', `POSTGRES_PASSWORD=${pw.POSTGRES}`)
  .replace('MIGRATOR_PASSWORD=change-me', `MIGRATOR_PASSWORD=${pw.MIGRATOR}`)
  .replace('APP_PASSWORD=change-me', `APP_PASSWORD=${pw.APP}`)
  .replace('lienzo_app:change-me', `lienzo_app:${pw.APP}`)
  .replace('lienzo_migrator:change-me', `lienzo_migrator:${pw.MIGRATOR}`)
  .replace(/JWT_ACCESS_SECRET=.*/, `JWT_ACCESS_SECRET=${secret(48)}`);
writeFileSync('.env', text, { mode: 0o600 });
console.log('.env created with random local secrets.');

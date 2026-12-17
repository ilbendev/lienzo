// commit-msg hook: Conventional Commits, English imperative style, and no attribution text.
import { readFileSync } from 'node:fs';

const message = readFileSync(process.argv[2] ?? '', 'utf8');
const subject = message.split('\n')[0] ?? '';

const types = 'feat|fix|test|docs|chore|refactor|perf|build|ci|style|revert';
const conventional = new RegExp(`^(${types})(\\([a-z0-9-]+\\))?!?: \\S.{0,71}$`);
if (!conventional.test(subject)) {
  console.error(`Invalid commit subject: "${subject}"`);
  console.error(`Expected "<type>(scope)?: <imperative summary>" (<= 72 chars), types: ${types}`);
  process.exit(1);
}

// Patterns are assembled from fragments so this file does not match its own check.
const banned = [
  ['co-auth', 'ored'],
  ['cla', 'ude'],
  ['anthr', 'opic'],
  ['gener', 'ated'],
].map((parts) => parts.join(''));
const lower = message.toLowerCase();
const hit = banned.find((word) => lower.includes(word));
if (hit) {
  console.error(`Commit message contains a forbidden term: "${hit}"`);
  process.exit(1);
}

// Small built-in blocklist. It catches the most common choices and their usual decorations
// (trailing digits/symbols, case changes); it is not a substitute for a breach-corpus check.
const COMMON = new Set([
  '123456789012',
  '1234567890123',
  'qwertyuiop12',
  'qwertyuiopas',
  'asdfghjkl123',
  'zxcvbnm12345',
  '1q2w3e4r5t6y',
  '1qaz2wsx3edc',
  'abcdefghijkl',
  'passwordpassword',
  'letmeinletmein',
  'iloveyouiloveyou',
  'administrator',
  'contrasenacontrasena',
  'changemechangeme',
]);

const BASES = new Set([
  'password',
  'passw0rd',
  'p4ssword',
  'qwerty',
  'qwertyuiop',
  'letmein',
  'welcome',
  'iloveyou',
  'admin',
  'administrator',
  'contrasena',
  'contraseña',
  'secret',
  'monkey',
  'dragon',
  'football',
  'baseball',
  'master',
  'shadow',
  'sunshine',
  'princess',
  'trustno1',
  'changeme',
  'abc',
  'abcdef',
  'abcdefgh',
  'login',
  'whatever',
  'freedom',
  'starwars',
  'lienzo',
  'pizarra',
  'barcelona',
  'realmadrid',
  'cristiano',
  'messi',
  'te quiero',
  'tequiero',
  'hola',
  'holamundo',
]);

export function isCommonPassword(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return true;
  if (/^(.)\1+$/u.test(lower)) return true;
  if ('0123456789012345678901234567890'.includes(lower)) return true;
  const stripped = lower.replace(/[\d\W_]+$/u, '');
  return BASES.has(stripped) || BASES.has(lower.replace(/[\d\W_]+/gu, ''));
}

import { expect, type BrowserContext, type Page } from '@playwright/test';

export const PASSWORD = 'correct horse battery staple 42';
export const uniqueEmail = (): string =>
  `e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}@example.com`;

export const WEB_ORIGIN = `http://localhost:${process.env['LIENZO_WEB_PORT'] ?? '5173'}`;
const API_HEADERS = { origin: WEB_ORIGIN, 'x-requested-with': 'lienzo' };

/** Registers through the UI so the whole login flow is exercised. */
export async function registerViaUi(page: Page, name: string): Promise<string> {
  const email = uniqueEmail();
  await page.goto('/');
  await page.getByRole('button', { name: '¿No tienes cuenta? Regístrate' }).click();
  await page.getByLabel('Nombre').fill(name);
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Tus tableros' })).toBeVisible();
  return email;
}

export async function createBoardViaUi(page: Page, name: string): Promise<string> {
  await page.getByLabel('Nombre del tablero').fill(name);
  await page.getByRole('button', { name: 'Crear tablero' }).click();
  await expect(page.getByTestId('canvas')).toBeVisible();
  return page.url().split('/b/')[1] ?? '';
}

export const objectCount = async (page: Page): Promise<number> => {
  const text = (await page.getByTestId('object-count').textContent()) ?? '';
  return Number(/\d+/.exec(text)?.[0] ?? '-1');
};

export async function drag(
  page: Page,
  from: [number, number],
  to: [number, number],
): Promise<void> {
  const box = await page.getByTestId('canvas').boundingBox();
  if (!box) throw new Error('canvas not visible');
  await page.mouse.move(box.x + from[0], box.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 6 });
  await page.mouse.up();
}

/** API access that shares the browser context's cookies. */
export async function apiPost<T>(
  context: BrowserContext,
  path: string,
  data?: unknown,
): Promise<T> {
  const res = await context.request.post(path, {
    headers: API_HEADERS,
    ...(data === undefined ? {} : { data }),
  });
  expect(res.ok(), `${path} -> ${String(res.status())}`).toBe(true);
  return (res.status() === 204 ? undefined : await res.json()) as T;
}

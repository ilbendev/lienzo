import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createBoardViaUi, drag, objectCount, registerViaUi } from './helpers.js';
import { resetThrottle } from './reset.js';

test.beforeEach(() => {
  resetThrottle();
});

async function pair(browser: Browser): Promise<{ a: Page; b: Page; close: () => Promise<void> }> {
  const ctxA = await browser.newContext({ acceptDownloads: true });
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  await registerViaUi(a, 'Ana');
  await createBoardViaUi(a, 'Robustez');
  await expect(a.getByTestId('connection')).toHaveAttribute('data-status', 'online');
  await a.getByRole('button', { name: 'Compartir' }).click();
  await a.getByRole('button', { name: 'Crear enlace' }).click();
  const link = await a.getByTestId('invite-link').inputValue();
  await registerViaUi(b, 'Beto');
  await b.goto(link);
  await expect(b.getByTestId('connection')).toHaveAttribute('data-status', 'online');
  await a.getByRole('button', { name: 'Cerrar' }).click();
  return {
    a,
    b,
    close: async () => {
      await Promise.all([ctxA.close(), ctxB.close()]);
    },
  };
}

test('edits made offline are merged with what others did meanwhile, nothing is lost', async ({
  browser,
}) => {
  const { a, b, close } = await pair(browser);

  await a.getByRole('button', { name: 'Rectángulo' }).click();
  await drag(a, [100, 100], [200, 160]);
  await expect.poll(() => objectCount(b), { timeout: 10_000 }).toBe(1);

  // Beto goes offline and keeps drawing; Ana keeps drawing too.
  await b.context().setOffline(true);
  await expect(b.getByTestId('connection')).toHaveAttribute('data-status', 'offline');
  await b.getByRole('button', { name: 'Elipse' }).click();
  await drag(b, [300, 200], [400, 260]);
  await b.getByRole('button', { name: 'Línea' }).click();
  await drag(b, [300, 320], [420, 340]);
  await expect.poll(() => objectCount(b)).toBe(3);
  await a.getByRole('button', { name: 'Rectángulo' }).click();
  await drag(a, [500, 100], [600, 160]);
  await expect.poll(() => objectCount(a)).toBe(2);

  // Back online: every edit from both sides ends up on both screens.
  await b.context().setOffline(false);
  await expect(b.getByTestId('connection')).toHaveAttribute('data-status', 'online', {
    timeout: 30_000,
  });
  await expect.poll(() => objectCount(a), { timeout: 15_000 }).toBe(4);
  await expect.poll(() => objectCount(b), { timeout: 15_000 }).toBe(4);

  // And it was persisted: a fresh load shows all four.
  await a.reload();
  await expect.poll(() => objectCount(a), { timeout: 10_000 }).toBe(4);
  await close();
});

test('versions can be saved and restored, and the board exports to SVG and PNG', async ({
  browser,
}) => {
  const { a, b, close } = await pair(browser);

  await a.getByRole('button', { name: 'Rectángulo' }).click();
  await drag(a, [100, 100], [200, 160]);
  await expect.poll(() => objectCount(b), { timeout: 10_000 }).toBe(1);

  await a.getByRole('button', { name: 'Historial' }).click();
  await a.getByLabel('Nombre de la versión').fill('Un rectángulo');
  await a.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(a.getByText('Un rectángulo').first()).toBeVisible();
  await a.getByRole('button', { name: 'Cerrar' }).click();

  await a.getByRole('button', { name: 'Elipse' }).click();
  await drag(a, [300, 200], [400, 260]);
  await expect.poll(() => objectCount(b), { timeout: 10_000 }).toBe(2);

  // Exports include the whole board.
  const svgDownload = a.waitForEvent('download');
  await a.getByRole('button', { name: 'Exportar SVG' }).click();
  const svgPath = await (await svgDownload).path();
  const svg = await readFile(svgPath, 'utf8');
  expect(svg).toContain('<svg');
  expect(svg).toContain('<rect');
  expect(svg).toContain('<ellipse');
  expect(svg).not.toContain('<script');

  const pngDownload = a.waitForEvent('download');
  await a.getByRole('button', { name: 'Exportar PNG' }).click();
  const png = await readFile(await (await pngDownload).path());
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  // Restoring needs a confirmation step, then rewinds the board for everyone.
  await a.getByRole('button', { name: 'Historial' }).click();
  await a.getByRole('button', { name: 'Restaurar' }).first().click();
  await a.getByRole('button', { name: 'Confirmar restauración' }).click();
  await expect(a.getByText('Versión restaurada')).toBeVisible();
  await expect.poll(() => objectCount(a), { timeout: 10_000 }).toBe(1);
  await expect.poll(() => objectCount(b), { timeout: 10_000 }).toBe(1);
  await expect(a.getByText('Antes de restaurar', { exact: true })).toBeVisible();

  // Beto is an editor, not the owner: he can read the history but cannot restore it.
  await b.getByRole('button', { name: 'Historial' }).click();
  await expect(b.getByText('Un rectángulo')).toBeVisible();
  await expect(b.getByRole('button', { name: 'Restaurar' })).toHaveCount(0);
  await close();
});

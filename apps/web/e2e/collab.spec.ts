import { expect, test } from '@playwright/test';
import { createBoardViaUi, drag, objectCount, registerViaUi } from './helpers.js';
import { resetThrottle } from './reset.js';

test.beforeEach(() => {
  resetThrottle();
});

test('two browsers edit the same board in real time, and a viewer cannot draw', async ({
  browser,
}) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const ctxC = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const c = await ctxC.newPage();

  await registerViaUi(a, 'Ana');
  await createBoardViaUi(a, 'Pizarra de prueba');
  await expect(a.getByTestId('connection')).toHaveAttribute('data-status', 'online');

  // Ana draws a rectangle.
  await a.getByRole('button', { name: 'Rectángulo' }).click();
  await drag(a, [200, 150], [360, 250]);
  await expect.poll(() => objectCount(a)).toBe(1);

  // Ana invites Beto as editor.
  await a.getByRole('button', { name: 'Compartir' }).click();
  await a.getByRole('button', { name: 'Crear enlace' }).click();
  const editorLink = await a.getByTestId('invite-link').inputValue();
  expect(editorLink).toContain('#/join/');

  await registerViaUi(b, 'Beto');
  await b.goto(editorLink);
  await expect(b.getByTestId('canvas')).toBeVisible();
  await expect.poll(() => objectCount(b), { timeout: 10_000 }).toBe(1);

  // Beto draws an ellipse; Ana sees it without reloading.
  await b.getByRole('button', { name: 'Elipse' }).click();
  await drag(b, [400, 300], [520, 380]);
  await expect.poll(() => objectCount(a), { timeout: 10_000 }).toBe(2);

  // Ana undoes only her own rectangle; Beto's ellipse survives on both screens.
  await a.getByTestId('canvas').focus();
  await a.keyboard.press('Control+z');
  await expect.poll(() => objectCount(a)).toBe(1);
  await expect.poll(() => objectCount(b), { timeout: 10_000 }).toBe(1);

  // Persistence: after reloading, the board is restored from PostgreSQL.
  await a.reload();
  await expect.poll(() => objectCount(a), { timeout: 10_000 }).toBe(1);

  // A viewer sees the content but the drawing tools are off.
  await a.getByRole('button', { name: 'Compartir' }).click();
  await a.getByLabel('Permisos').selectOption('viewer');
  await a.getByRole('button', { name: 'Crear enlace' }).click();
  const viewerLink = await a.getByTestId('invite-link').inputValue();
  await registerViaUi(c, 'Carla');
  await c.goto(viewerLink);
  await expect.poll(() => objectCount(c), { timeout: 10_000 }).toBe(1);
  await expect(c.getByText('Solo lectura')).toBeVisible();
  await expect(c.getByRole('button', { name: 'Rectángulo' })).toBeDisabled();

  await Promise.all([ctxA.close(), ctxB.close(), ctxC.close()]);
});

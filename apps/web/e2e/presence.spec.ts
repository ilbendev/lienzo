import { expect, test } from '@playwright/test';
import { createBoardViaUi, drag, objectCount, registerViaUi } from './helpers.js';
import { resetThrottle } from './reset.js';

test.beforeEach(() => {
  resetThrottle();
});

test('participants appear and leave, and the connection state follows the network', async ({
  browser,
}) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();

  await registerViaUi(a, 'Ana');
  await createBoardViaUi(a, 'Presencia');
  await expect(a.getByTestId('connection')).toHaveAttribute('data-status', 'online');
  await a.getByRole('button', { name: 'Compartir' }).click();
  await a.getByRole('button', { name: 'Crear enlace' }).click();
  const link = await a.getByTestId('invite-link').inputValue();

  await registerViaUi(b, 'Beto');
  await b.goto(link);
  await expect(b.getByTestId('connection')).toHaveAttribute('data-status', 'online');

  // Each sees the other in the participant list.
  await expect(a.getByTestId('people')).toContainText('Beto');
  await expect(b.getByTestId('people')).toContainText('Ana');

  // Beto loses the network: the indicator and banner say so, and Ana sees him leave.
  await ctxB.setOffline(true);
  await expect(b.getByTestId('connection')).toHaveAttribute('data-status', 'offline');
  await expect(b.getByRole('alert')).toContainText('Sin conexión');
  await expect(a.getByTestId('people')).not.toContainText('Beto', { timeout: 40_000 });
  await ctxB.setOffline(false);
  await expect(a.getByTestId('people')).toContainText('Beto', { timeout: 40_000 });
  await expect(b.getByTestId('connection')).toHaveAttribute('data-status', 'online');

  // After reconnecting, edits flow both ways again.
  await b.getByRole('button', { name: 'Rectángulo' }).click();
  await drag(b, [120, 120], [260, 200]);
  await expect.poll(() => objectCount(a), { timeout: 10_000 }).toBe(1);

  await Promise.all([ctxA.close(), ctxB.close()]);
});

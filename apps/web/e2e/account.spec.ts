import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { PASSWORD, createBoardViaUi, registerViaUi } from './helpers.js';
import { resetThrottle } from './reset.js';

test.beforeEach(() => {
  resetThrottle();
});

test('a user can download their data and erase the account, and cannot sign in afterwards', async ({
  page,
}) => {
  const email = await registerViaUi(page, 'Datos Propios');
  await createBoardViaUi(page, 'Tablero a borrar');
  await page.goto('/');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar mis datos' }).click();
  const file = await (await download).path();
  const exported = JSON.parse(await readFile(file, 'utf8')) as {
    user: { email: string };
    boards: { name: string }[];
  };
  expect(exported.user.email).toBe(email);
  expect(exported.boards.map((b) => b.name)).toContain('Tablero a borrar');

  await page.getByRole('button', { name: 'Eliminar mi cuenta' }).click();
  await page.getByLabel(/Contraseña/).fill('not the password at all 99');
  await page.getByRole('button', { name: 'Eliminar definitivamente' }).click();
  await expect(page.getByRole('alert')).toContainText('No se pudo eliminar la cuenta');

  await page.getByLabel(/Contraseña/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Eliminar definitivamente' }).click();
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();

  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tus tableros' })).toHaveCount(0);
});

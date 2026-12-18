import { expect, test } from '@playwright/test';
import { createBoardViaUi, drag, objectCount, registerViaUi } from './helpers.js';
import { resetThrottle } from './reset.js';

test.beforeEach(() => {
  resetThrottle();
});

const port = process.env['LIENZO_PROD_PORT'] ?? '3200';
test.use({ baseURL: `http://localhost:${port}` });

test('the production build runs under the strict CSP with no violations and nothing in browser storage', async ({
  page,
}) => {
  const violations: string[] = [];
  const consoleErrors: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __csp: string[] }).__csp = [
        ...((window as unknown as { __csp?: string[] }).__csp ?? []),
        `${e.violatedDirective} ${e.blockedURI} ${e.sample} ${e.sourceFile}:${String(e.lineNumber)}`,
      ];
    });
  });
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });

  const response = await page.goto('/');
  const csp = response?.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain('unsafe-inline');

  await registerViaUi(page, 'Produccion');
  await createBoardViaUi(page, 'CSP');
  await expect(page.getByTestId('connection')).toHaveAttribute('data-status', 'online');

  // Exercise the features most likely to trip a policy: canvas, text editing, downloads, panels.
  await page.getByRole('button', { name: 'Rectángulo' }).click();
  await drag(page, [100, 100], [220, 180]);
  await page.getByRole('button', { name: 'Nota adhesiva' }).click();
  await drag(page, [300, 100], [301, 101]);
  await page.getByLabel('Texto del objeto').fill('<img src=x onerror=alert(1)> hola');
  await page.getByLabel('Texto del objeto').press('Control+Enter');
  await expect.poll(() => objectCount(page)).toBe(2);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar SVG' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.svg$/);
  await page.getByRole('button', { name: 'Historial' }).click();
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Compartir' }).click();

  violations.push(
    ...((await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp)) ?? []),
  );
  expect(violations).toEqual([]);
  expect(consoleErrors.filter((e) => /content security|trusted type/i.test(e))).toEqual([]);

  // Sessions live in HttpOnly cookies: script cannot see tokens, and nothing is kept in web storage.
  const storage = await page.evaluate(() => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    cookie: document.cookie,
  }));
  expect(storage).toEqual({ local: [], session: [], cookie: '' });
  const cookies = await page.context().cookies();
  expect(cookies.length).toBeGreaterThan(0);
  for (const c of cookies) {
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe('Strict');
  }
  // The hostile text is displayed as text on the canvas, never executed.
  expect(await page.evaluate(() => document.querySelectorAll('img').length)).toBe(0);
});

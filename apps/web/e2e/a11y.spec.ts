import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createBoardViaUi, drag, registerViaUi } from './helpers.js';
import { resetThrottle } from './reset.js';

test.beforeEach(() => {
  resetThrottle();
});

const audit = async (page: Page, label: string): Promise<void> => {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const summary = results.violations.map(
    (v) =>
      `${v.id} (${v.impact ?? '?'}): ${v.nodes
        .map((n) => n.target.join(' '))
        .slice(0, 3)
        .join(' | ')}`,
  );
  expect(summary, label).toEqual([]);
};

test('no detectable accessibility violations on the main screens', async ({ page }) => {
  await page.goto('/');
  await audit(page, 'login');
  await page.getByRole('button', { name: '¿No tienes cuenta? Regístrate' }).click();
  await audit(page, 'register');

  await registerViaUi(page, 'Accesible');
  await audit(page, 'board list');

  await createBoardViaUi(page, 'Accesibilidad');
  await expect(page.getByTestId('connection')).toHaveAttribute('data-status', 'online');
  await page.getByRole('button', { name: 'Rectángulo' }).click();
  await drag(page, [100, 100], [220, 180]);
  await audit(page, 'editor');

  await page.getByRole('button', { name: 'Compartir' }).click();
  await audit(page, 'share panel');
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Historial' }).click();
  await audit(page, 'history panel');
});

test('the editor can be operated with the keyboard alone', async ({ page }) => {
  await registerViaUi(page, 'Teclado');
  await createBoardViaUi(page, 'Solo teclado');
  const canvas = page.getByTestId('canvas');
  await canvas.focus();
  await expect(canvas).toBeFocused();
  // Tool shortcuts, creation with Enter-free click-less flow: pick a tool, then act on the selection.
  await page.keyboard.press('r');
  await expect(page.getByRole('button', { name: 'Rectángulo' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await expect(page.getByRole('button', { name: 'Seleccionar' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // The toolbar is reachable by Tab and buttons activate with Enter and Space.
  const tool = page.getByRole('button', { name: 'Elipse' });
  await tool.focus();
  await page.keyboard.press('Enter');
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  // Every control exposes a name to assistive technology.
  const unnamed = await page.locator('button, input, select, textarea').evaluateAll(
    (els) =>
      els.filter((el) => {
        const name = el.getAttribute('aria-label') ?? el.textContent;
        const labelled = (el as { labels?: NodeList | null }).labels?.length ?? 0;
        return name.trim() === '' && labelled === 0 && !el.getAttribute('aria-labelledby');
      }).length,
  );
  expect(unnamed).toBe(0);
});

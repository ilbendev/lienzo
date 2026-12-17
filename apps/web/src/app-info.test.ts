import { expect, it } from 'vitest';
import { APP_NAME, AVAILABLE_ROLES } from './app-info.js';

it('exposes the shared roles', () => {
  expect(APP_NAME).toBe('Lienzo');
  expect(AVAILABLE_ROLES).toEqual(['owner', 'editor', 'viewer']);
});

import { expect, test } from '@playwright/test';

test('reports PostgreSQL readiness through the Angular origin', async ({ page }) => {
  const readiness = page.waitForResponse(response => new URL(response.url()).pathname === '/readyz');
  await page.goto('/');
  expect(await (await readiness).json()).toEqual({ status: 'ok' });
  await expect(page.getByRole('heading', { name: 'Herath SuperPOS' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Development API ready');
});

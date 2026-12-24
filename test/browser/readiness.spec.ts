import { expect, test } from '@playwright/test';

test('reports PostgreSQL readiness through the Angular origin', async ({ page, request }) => {
  const readiness = await request.get('/readyz');
  expect(readiness.status()).toBe(200);
  expect(await readiness.json()).toEqual({ status: 'ok' });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('loads the theme script and favicon on a direct sign-in visit', async ({ page, request }) => {
  const [script, icon] = await Promise.all([request.get('/theme.js'), request.get('/favicon.ico')]);
  expect(script.status()).toBe(200);
  expect(script.headers()['content-type']).toMatch(/^(?:text|application)\/javascript\b/);
  expect(icon.status()).toBe(200);
  expect(icon.headers()['content-type']).toMatch(/^image\/(?:x-icon|vnd\.microsoft\.icon)\b/);

  await page.addInitScript(() => localStorage.setItem('superpos.theme', 'graphite'));
  await page.route(/\/main\.js(?:\?.*)?$/, route => route.abort());
  await page.goto('/login?returnTo=%2Faccount');
  await expect(page.locator('superpos-root')).toBeEmpty();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'graphite');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', 'favicon.ico');
});

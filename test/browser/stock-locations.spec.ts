import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import administration from '../../src/app/administration-messages.json';
import catalogue from '../../src/app/catalogue-messages.json';
import identity from '../../src/app/messages.json';
import messages from '../../src/app/receiving-messages.json';

test('stock locations accept three names from English and display them across languages and themes', async ({ page }, info) => {
  test.setTimeout(90_000);
  const username = process.env['SUPERPOS_E2E_CATALOGUE_USERNAME'] || 'm04.browser';
  const password = process.env['SUPERPOS_E2E_PASSWORD'];
  if (!password) throw new Error('Set SUPERPOS_E2E_PASSWORD for the isolated browser fixture');
  await page.goto('/inventory/locations');
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await page.getByLabel(identity.en.username, { exact: true }).fill(username);
  await page.getByLabel(identity.en.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: identity.en.signIn, exact: true }).click();
  await expect(page).toHaveURL(/\/inventory\/locations$/);
  await expect(page.getByRole('row').filter({ hasText: 'Main Store' })).toBeVisible();

  const suffix = randomUUID().slice(0, 6);
  const room = 'Rear Room ' + suffix;
  const sinhala = 'පසුපස කාමරය ' + suffix;
  const tamil = 'பின்புற அறை ' + suffix;
  const names = {
    english: page.getByRole('textbox', { name: 'Storage Location Name English', exact: true }),
    sinhala: page.getByRole('textbox', { name: 'Storage Location Name Sinhala', exact: true }),
    tamil: page.getByRole('textbox', { name: 'Storage Location Name Tamil', exact: true }),
  };
  await page.getByRole('button', { name: messages.en.newStockLocation }).click();
  await names.english.fill(room);
  await names.sinhala.fill(sinhala);
  await names.tamil.fill(tamil);
  await page.getByLabel(identity.en.displayLanguage).selectOption('si');
  await expect(page.locator('input[lang="en"]')).toHaveValue(room);
  await expect(page.locator('input[lang="si"]')).toHaveValue(sinhala);
  await page.getByLabel(identity.si.displayLanguage).selectOption('ta');
  await expect(page.locator('input[lang="ta"]')).toHaveValue(tamil);

  for (const theme of ['graphite', 'pearl'] as const) {
    await page.getByLabel(identity.ta.theme).selectOption(theme);
    for (const [width, height] of [[1440, 800], [1366, 768], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(overflow, `${theme} ${width}×${height}`).toBe(false);
    }
    await expect.poll(() => page.locator('.location-table').evaluate(table => {
      const region = table.parentElement!;
      return region.scrollWidth > region.clientWidth;
    })).toBe(true);
    await page.screenshot({ path: info.outputPath(`locations-${theme}-ta-320.png`), fullPage: true });
  }
  await page.evaluate(() => document.documentElement.style.fontSize = '200%');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
  await page.getByLabel(identity.ta.displayLanguage).selectOption('en');
  await page.getByRole('button', { name: identity.en.save, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: messages.en.stockLocationSaved })).toBeVisible();

  const search = page.getByRole('searchbox', { name: catalogue.en.search, exact: true });
  await search.fill(tamil);
  await expect(page.getByRole('row').filter({ hasText: room })).toBeVisible();
  await page.getByLabel(identity.en.displayLanguage).selectOption('si');
  await expect(page.getByRole('row').filter({ hasText: sinhala })).toBeVisible();
  await page.getByLabel(identity.si.displayLanguage).selectOption('ta');
  await expect(page.getByRole('row').filter({ hasText: tamil })).toBeVisible();
  await page.getByLabel(identity.ta.displayLanguage).selectOption('en');
  await page.getByRole('row').filter({ hasText: room }).getByRole('button', { name: messages.en.editStockLocation }).click();
  await expect(names.english).toHaveValue(room);
  await expect(names.sinhala).toHaveValue(sinhala);
  await expect(names.tamil).toHaveValue(tamil);
  await page.locator('select[formcontrolname="status"]').selectOption('inactive');
  await page.getByRole('button', { name: identity.en.save, exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: room })).toContainText(administration.en.inactive);

  const fields = '/api/v1/settings/fields';
  const showLocations = async (enabled: boolean): Promise<void> => {
    const current = await (await page.request.get(fields)).json();
    const result = await page.request.patch(fields, {
      headers: { Origin: new URL(page.url()).origin },
      data: { revision: current.revision, changes: [{ key: 'storage_location', enabled }] },
    });
    expect(result.status()).toBe(200);
  };
  try {
    await showLocations(false);
    await page.reload();
    await expect(page.getByText(messages.en.locationsHidden)).toBeVisible();
    await expect(page.getByRole('link', { name: messages.en.stockLocations })).toHaveCount(0);
  } finally {
    await showLocations(true);
  }
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: room })).toContainText(administration.en.inactive);
});

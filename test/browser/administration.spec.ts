import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { components } from '../../src/app/administration.generated';
import identity from '../../src/app/messages.json';
import messages from '../../src/app/administration-messages.json';

const fieldsURL = '/api/v1/settings/fields';
const languagesURL = '/api/v1/settings/languages';
const username = process.env['SUPERPOS_E2E_USERNAME'] || 'm02.browser';
type Fields = components['schemas']['Fields'];
type StoreLanguages = components['schemas']['Languages'];
type SupplierLookup = components['schemas']['SupplierLookup'];

async function enter(page: Page, path: string): Promise<void> {
  const secret = process.env['SUPERPOS_E2E_PASSWORD'];
  if (!secret) throw new Error('Set SUPERPOS_E2E_PASSWORD for the isolated browser fixture');
  await page.goto(path);
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await page.getByLabel(identity.en.username, { exact: true }).fill(username);
  await page.getByLabel(identity.en.password, { exact: true }).fill(secret);
  await page.getByRole('button', { name: identity.en.signIn, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(path + '$'));
}

async function setFields(page: Page, values: Record<string, boolean>): Promise<void> {
  const current: Fields = await (await page.request.get(fieldsURL)).json();
  const response = await page.request.patch(fieldsURL, {
    headers: { Origin: new URL(page.url()).origin },
    data: { revision: current.revision, changes: Object.entries(values).map(([key, enabled]) => ({ key, enabled })) },
  });
  expect(response.status()).toBe(200);
}

async function verifyFit(page: Page, width: number): Promise<void> {
  const layout = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const overflowing = [...document.querySelectorAll('main *, .sidebar *, .top-bar *')].filter(element =>
      element.getBoundingClientRect().right > width && !element.closest('.table-region, .registry-list'));
    return {
      scrollWidth: document.documentElement.scrollWidth,
      overflowing: overflowing.slice(0, 8).map(element => element.tagName + ' ' + element.getAttribute('class')),
    };
  });
  expect(layout.scrollWidth, layout.overflowing.join(', ')).toBeLessThanOrEqual(width);
}

test('T02 and T17 compare two settings revisions, retain a draft, and restore location visibility', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  await page.clock.install();
  await enter(page, '/settings/fields');
  const first = page.locator('#registry-heading').locator('..').locator('..');
  const switches = first.locator('input[role=switch]');
  await expect(switches).toHaveCount(170);
  const fieldSearch = page.getByRole('searchbox', { name: messages.en.searchFields });
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await fieldSearch.fill('supplier_notes');
  await page.clock.runFor(499);
  await expect(switches).toHaveCount(170);
  await page.clock.runFor(25);
  await expect(switches).toHaveCount(1);
  await page.clock.resume();
  await fieldSearch.fill('');
  await expect(switches).toHaveCount(170);
  const secondContext = await browser.newContext({ baseURL });
  const secondPage = await secondContext.newPage();

  try {
    await enter(secondPage, '/settings/fields');
    const second = secondPage.locator('#registry-heading').locator('..').locator('..');
    const secondSave = second.getByRole('button', { name: identity.en.save, exact: true });
    const firstSave = first.getByRole('button', { name: identity.en.save, exact: true });
    await secondPage.getByRole('searchbox', { name: messages.en.searchFields }).fill('supplier_notes');
    await second.locator('[data-field=supplier_notes] input').uncheck();
    await expect(secondSave).toBeEnabled();

    await page.getByRole('searchbox', { name: messages.en.searchFields }).fill('storage_location');
    await first.locator('[data-field=storage_location] input').uncheck();
    await expect(page.getByText('Inventory · Stock receipt', { exact: true })).toBeVisible();
    await expect(page.getByText(messages.en.hiddenByLocation).first()).toBeVisible();
    await firstSave.click();
    await expect(first.getByRole('status').filter({ hasText: identity.en.saved })).toBeVisible();
    if (await secondSave.isEnabled()) await secondSave.click();
    await expect(secondPage.getByText(messages.en.stale_revision, { exact: false })).toBeVisible();
    await expect(second.locator('[data-field=supplier_notes] input')).not.toBeChecked();
    await expect(second.getByRole('columnheader', { name: messages.en.latest })).toBeVisible();
    await second.getByRole('button', { name: messages.en.keepDraft }).click();
    await secondSave.click();
    await expect(second.getByRole('status').filter({ hasText: identity.en.saved })).toBeVisible();

    const resetButton = second.getByRole('button', { name: messages.en.resetFields, exact: true });
    await resetButton.click();
    const dialog = secondPage.getByRole('dialog', { name: messages.en.resetFields });
    await expect(dialog.getByRole('button', { name: identity.en.cancel, exact: true })).toBeFocused();
    await secondPage.keyboard.press('Escape');
    await expect(resetButton).toBeFocused();
    await resetButton.click();
    await dialog.getByRole('button', { name: messages.en.resetFields }).click();
    await expect(second.locator('[data-field=supplier_notes] input')).toBeChecked();
    await secondSave.click();
    await expect(second.getByRole('status').filter({ hasText: identity.en.saved })).toBeVisible();
    const restored: Fields = await (await secondPage.request.get(fieldsURL)).json();
    expect(restored.fields.every(field => field.enabled)).toBe(true);
  } finally {
    await secondContext.close();
    await setFields(page, { storage_location: true, supplier_notes: true });
  }
});

test('T03 and T18 exercise supplier creation, duplicate review, hidden contact preservation and deactivation', async ({ page, context }) => {
  test.setTimeout(100_000);
  await enter(page, '/suppliers');
  const company = 'Example Grower ' + randomUUID().slice(0, 8);
  const dialog = page.getByRole('dialog');
  const results = page.locator('.supplier-results');
  const query = page.getByRole('searchbox', { name: messages.en.supplierSearch });

  try {
    await page.getByRole('button', { name: messages.en.newSupplier }).click();
    await dialog.getByRole('button', { name: identity.en.save, exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveText(messages.en.nameRequired);
    await dialog.locator('#supplier-company_name').fill(company);
    await dialog.locator('#supplier-contact_person').fill('Example Grower Contact');
    await dialog.locator('#supplier-phone_number').fill('071 234-5678');
    await dialog.locator('#supplier-email_address').fill('example@farm.invalid');
    await dialog.getByRole('button', { name: identity.en.save, exact: true }).click();
    await expect(dialog.getByRole('heading', { name: messages.en.supplierDetails })).toBeVisible();
    await expect(dialog.getByRole('link', { name: '071 234-5678' })).toHaveAttribute('href', 'tel:0712345678');
    await expect(dialog.getByRole('link', { name: 'example@farm.invalid' })).toHaveAttribute('href', 'mailto:example@farm.invalid');
    await dialog.getByRole('button', { name: messages.en.close }).click();

    await query.fill('0712345678');
    await expect(results.locator('tbody tr')).toHaveCount(1);
    await expect(results.getByText(company)).toBeVisible();

    await page.getByRole('button', { name: messages.en.newSupplier }).click();
    await dialog.locator('#supplier-company_name').fill(company);
    await dialog.locator('#supplier-email_address').fill('example@farm.invalid');
    await dialog.getByRole('button', { name: identity.en.save, exact: true }).click();
    await expect(dialog.getByText(messages.en.possible_duplicate)).toBeVisible();
    await dialog.getByRole('button', { name: messages.en.saveDuplicate }).click();
    await expect(dialog.getByRole('heading', { name: messages.en.supplierDetails })).toBeVisible();
    await dialog.getByRole('button', { name: messages.en.close }).click();
    await expect(results.locator('tbody tr')).toHaveCount(1);

    const settingsPage = await context.newPage();
    try {
      await settingsPage.goto('/settings/fields');
      await settingsPage.getByRole('searchbox', { name: messages.en.searchFields }).fill('phone_number');
      const registry = settingsPage.locator('#registry-heading').locator('..').locator('..');
      await registry.locator('[data-field=phone_number] input').uncheck();
      await registry.getByRole('button', { name: identity.en.save, exact: true }).click();
      await expect(query).toHaveValue('');
      await expect(page.getByRole('columnheader', { name: 'Phone Number', exact: true })).toHaveCount(0);
      await expect(page.locator('#supplier-search-fields')).not.toContainText('Phone Number');

      const profilePage = await context.newPage();
      await profilePage.goto('/account');
      await expect(profilePage.locator('#profile-phone_number')).toBeVisible();
      await profilePage.close();

      await results.getByRole('row').filter({ hasText: 'Example Grower Contact' }).getByRole('button', { name: messages.en.viewSupplier }).click();
      await dialog.getByRole('button', { name: messages.en.editSupplier }).click();
      await expect(dialog.locator('#supplier-phone_number')).toHaveCount(0);
      await dialog.locator('#supplier-city').fill('Example Town');
      await dialog.getByRole('button', { name: identity.en.save, exact: true }).click();
      await expect(dialog.getByText('Example Town')).toBeVisible();
      await dialog.getByRole('button', { name: messages.en.close }).click();

      await registry.locator('[data-field=phone_number] input').check();
      await registry.getByRole('button', { name: identity.en.save, exact: true }).click();
      await expect(page.getByRole('columnheader', { name: 'Phone Number', exact: true })).toBeVisible();
    } finally {
      await settingsPage.close();
    }

    await query.fill('0712345678');
    await expect(results.locator('tbody tr')).toHaveCount(1);
    await results.getByRole('button', { name: messages.en.viewSupplier }).click();
    await expect(dialog.getByRole('link', { name: '071 234-5678' })).toBeVisible();
    await dialog.getByRole('button', { name: messages.en.deactivateSupplier }).click();
    await dialog.getByRole('button', { name: messages.en.deactivateSupplier }).click();
    await expect(dialog.getByText(messages.en.inactive, { exact: true })).toBeVisible();
    const directory: SupplierLookup = await (await page.request.get('/api/v1/suppliers/lookup?q=' + encodeURIComponent(company))).json();
    expect(directory.total).toBe(1);
    await dialog.getByRole('button', { name: messages.en.close }).click();
    await expect(results.getByText(messages.en.inactive, { exact: true })).toBeVisible();
  } finally {
    await setFields(page, { phone_number: true });
  }
});

test('store language fallback and both V32 themes support narrow screens and all three languages', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await enter(page, '/settings/fields');
  const languagePanel = page.locator('superpos-language-settings');
  const initial: StoreLanguages = await (await page.request.get(languagesURL)).json();
  const { preferred_language: initialPreference } = await (await page.request.get('/api/v1/me')).json();
  const headers = { Origin: new URL(page.url()).origin };
  try {
    for (const language of ['en', 'si', 'ta'] as const) {
      await page.locator('.top-bar label').first().locator('select').selectOption(language);
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      for (const theme of ['graphite', 'pearl'] as const) {
        await page.locator('.top-bar label').nth(1).locator('select').selectOption(theme);
        for (const [width, height] of [[1440, 800], [1366, 768], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
          await page.setViewportSize({ width, height });
          await expect(page.locator('#registry-heading')).toHaveText(messages[language].fieldVisibility);
          await verifyFit(page, width);
          if (language === 'en' && (width === 1440 || width === 390)) {
            await page.screenshot({ path: testInfo.outputPath('field-settings-' + theme + '-' + width + '.png') });
          }
        }
      }
    }

    await page.locator('html').evaluate(element => { element.style.fontSize = '200%'; });
    await verifyFit(page, 320);
    await page.locator('html').evaluate(element => { element.style.fontSize = ''; });
    const preference = await page.request.patch('/api/v1/me', { headers, data: { preferred_language: 'ta' } });
    expect(preference.status()).toBe(200);
    await expect(languagePanel.getByRole('checkbox', { name: 'தமிழ்' })).toBeChecked();
    await languagePanel.getByRole('checkbox', { name: 'தமிழ்' }).uncheck();
    await languagePanel.getByRole('button', { name: identity.ta.save, exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.top-bar select').first().locator('option[value=ta]')).toHaveCount(0);
    await page.locator('a[href="/account"]').click();
    await expect(page.getByText(messages.en.preferredUnavailable)).toBeVisible();
    await expect(page.locator('#profile-preferred_language option[value=ta]')).toBeDisabled();
    await page.locator('a[href="/settings/fields"]').click();

    await languagePanel.getByRole('checkbox', { name: 'English' }).uncheck();
    await expect(languagePanel.getByText(messages.en.defaultLanguageRule)).toBeVisible();
    await expect(languagePanel.getByRole('button', { name: identity.en.save, exact: true })).toBeDisabled();
    await languagePanel.getByRole('checkbox', { name: 'English' }).check();
    await languagePanel.getByRole('checkbox', { name: 'தமிழ்' }).check();
    await languagePanel.getByRole('button', { name: identity.en.save, exact: true }).click();
    await expect(page.locator('.top-bar select').first().locator('option[value=ta]')).toHaveCount(1);

    for (const theme of ['graphite', 'pearl'] as const) {
      await page.locator('a[href="/suppliers"]').click();
      await expect(page.locator('#supplier-directory-heading')).toBeVisible();
      await page.locator('.top-bar label').nth(1).locator('select').selectOption(theme);
      for (const [width, height] of [[1440, 800], [1366, 768], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
        await page.setViewportSize({ width, height });
        await verifyFit(page, width);
      }
      await page.locator('.admin-heading .primary').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await verifyFit(page, 320);
      await page.screenshot({ path: testInfo.outputPath('supplier-editor-' + theme + '-320.png') });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.locator('.admin-heading .primary')).toBeFocused();
    }
  } finally {
    const current: StoreLanguages = await (await page.request.get(languagesURL)).json();
    const response = await page.request.patch(languagesURL, {
      headers,
      data: { ...initial, revision: current.revision },
    });
    expect(response.status()).toBe(200);
    const restored = await page.request.patch('/api/v1/me', { headers, data: { preferred_language: initialPreference } });
    expect(restored.status()).toBe(200);
  }
});

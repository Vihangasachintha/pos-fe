import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import messages from '../../src/app/messages.json';

const username = process.env['SUPERPOS_E2E_USERNAME'] || 'm02.browser';
const password = process.env['SUPERPOS_E2E_PASSWORD'];

type Language = keyof typeof messages;

async function signIn(page: Page, labels: typeof messages.en): Promise<void> {
  const secret = password;
  if (!secret) throw new Error('Set SUPERPOS_E2E_PASSWORD for a synthetic administrator on the isolated backend');
  await page.getByRole('textbox', { name: labels.username }).fill(username);
  // Use the label for the password control because input[type=password] has no textbox role.
  await page.getByLabel(labels.password, { exact: true }).fill(secret);
  const session = page.waitForResponse(r => r.url().endsWith('/api/v1/sessions') && r.request().method() === 'POST');
  await page.getByRole('button', { name: labels.signIn }).click();
  expect((await session).status()).toBe(201);
  await expect(page).toHaveURL(/\/account(?:#(?:profile|security))?$/);
}

test('T01 saves all three languages, revokes old sessions and protects Back navigation', async ({ page, context, playwright }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto('/account#security');
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await expect(page.getByRole('heading', { name: messages.en.signIn })).toBeVisible();
  await signIn(page, messages.en);
  await expect(page).toHaveURL(/\/account#security$/);
  // Start with the account's persisted language so the synthetic run is repeatable.
  let active: Language = await page.locator('html').getAttribute('lang') as Language;

  for (const language of ['si', 'ta', 'en'] as const) {
    const previous = messages[active];
    const labels = messages[language];
    const form = page.locator('#profile');
    const name = form.getByLabel(previous.fullName);
    const originalName = await name.inputValue();
    await name.fill(originalName + ' Draft');
    const languageSelect = form.locator('#profile-preferred_language');
    await languageSelect.focus();
    await languageSelect.selectOption(language);
    await expect(languageSelect).toBeFocused();
    await expect(form.getByLabel(labels.fullName)).toHaveValue(originalName + ' Draft');
    await form.getByLabel(labels.fullName).fill(originalName);
    if (language !== active) {
      await form.getByRole('button', { name: labels.save }).click();
      await expect(form.getByRole('status')).toHaveText(labels.saved);
    }
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.locator('html').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: testInfo.outputPath(`account-language-${language}.png`), fullPage: true });
    // Leave a real protected document in history before signing out on a new entry.
    await page.goto('/account?test-entry=back');
    await expect(page.getByRole('heading', { name: labels.account, exact: true })).toBeVisible();
    await page.goto('/account?test-entry=logout');
    await expect(page.getByRole('heading', { name: labels.account, exact: true })).toBeVisible();
    const cookie = (await context.cookies()).find(value => value.name.endsWith('superpos_session'));
    expect(cookie).toBeDefined();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('Strict');

    const otherTab = await context.newPage();
    await otherTab.goto('/account');
    await expect(otherTab.getByRole('heading', { name: labels.account, exact: true })).toBeVisible();
    await page.bringToFront();

    const signOut = page.locator('.sidebar').getByRole('button', { name: labels.signOut, exact: true });
    const confirmation = page.getByRole('dialog', { name: labels.signOutTitle, exact: true });
    const cancel = confirmation.getByRole('button', { name: labels.cancel, exact: true });
    await signOut.click();
    await expect(cancel).toBeFocused();
    if (language === 'en') {
      await page.screenshot({ path: testInfo.outputPath('account-sign-out-confirmation.png') });
    }
    await cancel.click();
    await expect(confirmation).toBeHidden();
    await expect(signOut).toBeFocused();
    expect((await page.request.get('/api/v1/me')).status()).toBe(200);

    await signOut.click();
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(signOut).toBeFocused();

    await signOut.click();
    await confirmation.getByRole('button', { name: labels.signOut, exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(otherTab).toHaveURL(/\/login$/);
    await expect(otherTab.getByLabel(labels.fullName)).toHaveCount(0);
    await otherTab.close();

    // Replay the former cookie outside the browser cookie jar. Keep its value out of the report.
    const replay = await playwright.request.newContext();
    try {
      const response = await replay.get(new URL('/api/v1/me', page.url()).href, {
        headers: { Cookie: cookie!.name + '=' + cookie!.value },
      });
      expect(response.status()).toBe(401);
      expect((await response.json()).code).toBe('authentication_required');
      expect(response.headers()['cache-control']).toBe('no-store');
    } finally {
      await replay.dispose();
    }

    await page.goBack();
    await expect(page.getByRole('heading', { name: labels.signIn })).toBeVisible();
    await expect(page.getByLabel(labels.fullName)).toHaveCount(0);
    await signIn(page, labels);
    await expect(page.getByLabel(labels.preferredLanguage)).toHaveValue(language);
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    active = language;
  }
  for (const theme of ['graphite', 'pearl'] as const) {
    await page.getByLabel(messages.en.theme).selectOption(theme);
    for (const [width, height] of [[1920, 1080], [1440, 800], [1366, 768], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      expect(await page.locator('html').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(width);
      await expect(page.getByRole('heading', { name: 'Account', exact: true })).toBeVisible();
      const gutters = await page.locator('.authenticated').evaluate(frame => ({
        left: frame.querySelector('.sidebar')!.getBoundingClientRect().left,
        right: document.documentElement.clientWidth - frame.querySelector('.top-bar')!.getBoundingClientRect().right,
      }));
      expect(Math.max(gutters.left, gutters.right)).toBeLessThanOrEqual(16);
      const toolbarFields = await page.locator('.tools label').evaluateAll(labels => labels.map(label => {
        const text = label.querySelector('span')!.getBoundingClientRect();
        const dropdown = label.querySelector('select')!.getBoundingClientRect();
        return { gap: dropdown.top - text.bottom, top: dropdown.top, width: dropdown.width };
      }));
      expect(toolbarFields).toHaveLength(2);
      for (const field of toolbarFields) expect(field.gap).toBeCloseTo(8);
      if (width === 1920) expect(toolbarFields[0]).toEqual(toolbarFields[1]);
      await page.screenshot({ path: testInfo.outputPath(`account-${theme}-${width}.png`), fullPage: true });
    }
  }
  await page.locator('html').evaluate(element => { element.style.fontSize = '200%'; });
  expect(await page.locator('html').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(320);
});

test('generic failure and unsafe return only lead to the local account page', async ({ page }) => {
  await page.goto('/login?returnTo=' + encodeURIComponent('//example.invalid/account'));
  await page.getByLabel('Username').fill('unknown.browser');
  await page.getByLabel('Password', { exact: true }).fill('synthetic incorrect password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText(messages.en.invalid_credentials);
  await signIn(page, messages.en);
  expect(new URL(page.url()).pathname).toBe('/account');
});

test('profile contact and password changes require reauthentication', async ({ page, context, playwright }) => {
  const secret = password;
  if (!secret) throw new Error('Set SUPERPOS_E2E_PASSWORD for the synthetic administrator');
  await page.goto('/login');
  await signIn(page, messages.en);
  const profile = page.locator('#profile');
  const phone = profile.getByLabel('Phone number');
  const original = await phone.inputValue();
  await phone.fill('0710000000');
  await profile.getByLabel('Current password').fill('synthetic incorrect password');
  await profile.getByRole('button', { name: 'Save changes' }).click();
  await expect(profile.getByRole('alert')).toContainText(messages.en.reauthentication_required);
  await profile.getByLabel('Current password').fill(secret);
  await profile.getByRole('button', { name: 'Save changes' }).click();
  await expect(profile.getByRole('status')).toHaveText(messages.en.saved);
  await page.reload();
  await expect(phone).toHaveValue('0710000000');
  await phone.fill(original);
  await profile.getByLabel('Current password').fill(secret);
  await profile.getByRole('button', { name: 'Save changes' }).click();
  await expect(profile.getByRole('status')).toHaveText(messages.en.saved);

  const originalCookie = (await context.cookies()).find(cookie => cookie.name.endsWith('superpos_session'))!;
  const changePassword = async (current: string, replacement: string): Promise<void> => {
    const form = page.locator('#security');
    await form.getByLabel('Current password', { exact: true }).fill(current);
    await form.getByLabel('New password', { exact: true }).fill(replacement);
    await form.getByLabel('Confirm new password', { exact: true }).fill(replacement);
    await form.getByRole('button', { name: 'Change password' }).click();
    await expect(form.getByRole('status')).toHaveText(messages.en.passwordChanged);
  };
  const replacement = randomUUID();
  await changePassword(secret, replacement);
  const replay = await playwright.request.newContext();
  try {
    const response = await replay.get(new URL('/api/v1/me', page.url()).href, {
      headers: { Cookie: originalCookie.name + '=' + originalCookie.value },
    });
    expect(response.status()).toBe(401);
  } finally {
    await replay.dispose();
    await changePassword(replacement, secret);
  }
});

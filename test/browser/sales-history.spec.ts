import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { components as Posting } from '../../src/app/api.generated';
import type { components as History } from '../../src/app/sales-history.generated';
import identity from '../../src/app/messages.json';
import sales from '../../src/app/sales-messages.json';
import stock from '../../src/app/stock-controls-messages.json';

test.use({ actionTimeout: 12000 });

test('sales history collects a balance and recovers a split refund through settlement', async ({ page, baseURL }, testInfo) => {
  test.setTimeout(90_000);
  test.skip(process.env['SUPERPOS_ENABLE_DEVELOPMENT_SALES'] !== '1', 'Requires a sales-enabled loopback API');
  const password = process.env['SUPERPOS_E2E_PASSWORD'];
  if (!password || !baseURL) throw new Error('Requires the isolated browser fixture');
  const headers = { Origin: new URL(baseURL).origin };
  await page.goto('/sales');
  await page.getByLabel(identity.en.username, { exact: true }).fill(process.env['SUPERPOS_E2E_CATALOGUE_USERNAME'] || 'm04.browser');
  await page.getByLabel(identity.en.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: identity.en.signIn, exact: true }).click();
  await expect(page).toHaveURL(/\/sales$/);

  const sku = 'RETURN-' + randomUUID().slice(0, 8);
  const product = await page.request.post('/api/v1/products', { headers, data: {
    sku, product_name_english: 'Original return fixture ' + sku, unit_of_measure: 'piece',
    unit_selling_price: '350', offer_rate: '10', product_status: 'active',
  } });
  expect(product.status()).toBe(201);
  const { id } = await product.json() as { id: string };
  const opening = await page.request.post('/api/v1/stock-receipts', {
    headers: { ...headers, 'Idempotency-Key': randomUUID() }, data: {
      kind: 'opening', verification_reference: 'Checked count', rows: [
        { product_id: id, received_quantity: '2', unit_purchase_cost: '80' },
      ],
    },
  });
  expect(opening.status()).toBe(201);
  const post = await page.request.post('/api/v1/sales', {
    headers: { ...headers, 'Idempotency-Key': randomUUID() }, data: {
      expected_grand_total: '630.00', items: [{ product_id: id, quantity: '2', expected_unit_billing_price: '315.00' }],
      payments: [{ payment_method: 'cash', payment_amount: '215.00' }],
    } satisfies Posting['schemas']['SaleRequest'],
  });
  expect(post.status()).toBe(201);
  const invoice: Posting['schemas']['SaleReceipt'] = await post.json();
  const cardRef = 'demo:collection-' + randomUUID().slice(0, 8);
  await page.getByLabel(sales.en.salesSearch).fill(invoice.invoice_number);
  const row = page.getByRole('row').filter({ hasText: invoice.invoice_number });
  await expect(row).toHaveCount(1);
  await expect(row.getByText('LKR 630.00', { exact: true })).toBeVisible();
  await row.getByRole('link', { name: sales.en.salesOpenInvoice }).click();
  await expect(page.getByRole('heading', { name: invoice.invoice_number })).toBeVisible();
  await expect(page.getByText(sales.en.salesWalkIn)).toBeVisible();
  const payments = page.getByRole('region', { name: sales.en.salesPayments });
  await payments.getByRole('button', { name: sales.en.salesAddPayment }).click();
  await payments.getByRole('combobox', { name: 'Payment Method', exact: true }).selectOption('card');
  const paymentAmount = payments.getByLabel('Payment Amount', { exact: true });
  await paymentAmount.fill('416');
  await payments.getByLabel('Payment Reference', { exact: true }).fill(cardRef);
  await payments.getByRole('button', { name: sales.en.salesAddPayment }).last().click();
  await expect(paymentAmount).toBeFocused();
  await expect(paymentAmount).toHaveAttribute('aria-invalid', 'true');
  await paymentAmount.fill('415');
  await payments.getByRole('button', { name: sales.en.salesAddPayment }).last().click();
  await expect(page.getByRole('status').filter({ hasText: sales.en.salesPaymentRecorded })).toBeVisible();
  await expect(payments.getByText(cardRef, { exact: true })).toBeVisible();

  const refunds = page.getByRole('region', { name: sales.en.salesRefunds });
  await refunds.getByRole('button', { name: sales.en.salesAddRefund }).click();
  const returned = refunds.getByLabel('Returned Quantity', { exact: true });
  await returned.fill('3');
  await refunds.getByLabel('Restocked Quantity', { exact: true }).fill('1');
  await refunds.getByLabel('Refund Reason', { exact: true }).fill('Inspected return');
  await refunds.getByRole('button', { name: sales.en.salesReview }).click();
  await expect(returned).toBeFocused();
  await returned.fill('1');
  await refunds.getByRole('button', { name: sales.en.salesReview }).click();
  await expect(refunds.getByRole('heading', { name: /Proposed credit.*315\.00/ })).toBeVisible();
  await refunds.getByRole('group', { name: /^Cash$/ }).getByLabel('Refund Amount', { exact: true }).fill('215');
  const card = refunds.getByRole('group', { name: /Card.*demo:collection/ });
  await card.getByLabel('Refund Amount', { exact: true }).fill('100');
  const refundRef = 'demo:refund-' + randomUUID().slice(0, 8);
  await card.getByLabel('Refund Reference', { exact: true }).fill(refundRef);
  let savedRequest: { key: string | undefined; body: string | null } | undefined;
  const lost = '**/api/v1/sales/' + invoice.transaction_id + '/refunds';
  await page.route(lost, async route => {
    savedRequest = { key: route.request().headers()['idempotency-key'], body: route.request().postData() };
    const first = await route.fetch();
    expect(first.status()).toBe(201);
    await route.abort('failed');
  }, { times: 1 });
  await refunds.getByRole('button', { name: sales.en.salesConfirmCredit }).click();
  const retry = page.getByRole('button', { name: sales.en.salesRetryPost });
  await expect(retry).toBeEnabled();
  expect(savedRequest?.key).toBeTruthy();
  await page.reload();
  await expect(retry).toBeEnabled();
  const request = page.waitForRequest(req => req.url().endsWith('/refunds') && req.method() === 'POST');
  const result = page.waitForResponse(res => res.url().endsWith('/refunds') && res.request().method() === 'POST');
  await retry.click();
  const repeated = await request;
  expect(repeated.headers()['idempotency-key']).toBe(savedRequest?.key);
  expect(repeated.postData()).toBe(savedRequest?.body);
  expect((await result).status()).toBe(200);
  await expect(refunds.getByText(refundRef, { exact: true })).toBeVisible();
  await expect(refunds.getByText(sales.en.salesPhysicalWaiting).first()).toBeVisible();

  const pendingLeg = refunds.getByRole('article').filter({ hasText: refundRef });
  await pendingLeg.getByRole('button', { name: sales.en.salesResolve }).click();
  await pendingLeg.getByRole('combobox', { name: sales.en.salesRefundState }).selectOption('confirmed');
  await pendingLeg.getByRole('button', { name: sales.en.salesResolve }).click();
  await expect(refunds.getByText(sales.en.salesPhysicalWaiting)).toHaveCount(0);
  const response = await page.request.get('/api/v1/sales/' + invoice.transaction_id);
  const detail: History['schemas']['SaleDetail'] = await response.json();
  expect(detail.invoice).toMatchObject({ grand_total: '630.00', payment_status: 'paid', total_refunded: '315.00', refund_status: 'partial' });
  expect(detail.refunds).toHaveLength(2);

  for (const theme of ['graphite', 'pearl'] as const) {
    await page.getByRole('combobox', { name: identity.en.theme, exact: true }).selectOption(theme);
    for (const [width, height] of [[1440, 800], [1366, 768], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    for (const lang of ['si', 'ta', 'en'] as const) {
      await page.locator('header select').first().selectOption(lang);
      await expect(page.getByRole('heading', { name: sales[lang].saleDetail, exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: sales[lang].salesRefunds, exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      if (lang === 'ta') {
        await page.getByRole('heading', { name: sales[lang].salesRefunds, exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath(`invoice-${theme}-ta-320.png`) });
      }
    }
    await page.evaluate(() => document.documentElement.style.fontSize = '200%');
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
  }
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.getByRole('link', { name: sales.en.salesBack }).click();
  await page.getByLabel(sales.en.salesSearch).fill(cardRef);
  await expect(row).toHaveCount(1);
  await expect(row.getByText(sales.en.sales_split, { exact: true })).toBeVisible();
  await expect(row.getByText(sales.en.sales_partial, { exact: true })).toBeVisible();
  await expect(page.getByText('LKR 315.00', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('sales-history-pearl-1440.png') });
  await page.getByRole('link', { name: stock.en.inventoryOverview, exact: true }).click();
  await page.getByLabel(stock.en.stockSearch).fill(sku);
  await expect(page.getByRole('row').filter({ hasText: sku })).toHaveCount(1);
});

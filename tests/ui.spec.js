// UI tests for the staging-area screen.
const { test, expect } = require('@playwright/test');
const { resetData } = require('./helpers');

test.beforeEach(async ({ page, request }) => {
  await resetData(request);
  await page.goto('/');
});

async function createViaUi(page, { recipient, item, qty }) {
  await page.getByTestId('recipient-ref').fill(recipient);
  await page.getByTestId('item-select').selectOption(item);
  await page.getByTestId('quantity').fill(String(qty));
  await page.getByTestId('create-btn').click();
}

test('TC-21 created order appears in the staging area and reserves stock', async ({ page }) => {
  await createViaUi(page, { recipient: 'DEMO-001', item: 'DRESS10', qty: 10 });

  await expect(page.getByTestId('message')).toContainText('placed in STAGE-01');
  await expect(page.getByTestId('pickup-table').getByRole('row', { name: /DEMO-001/ })).toBeVisible();
  await expect(page.getByTestId('stock-DRESS10-reserved')).toHaveText('10');
  await expect(page.getByTestId('stock-DRESS10-available')).toHaveText('90');
  await expect(page.getByTestId('revenue')).toHaveText('0.00');
});

test('TC-22 pickup removes the row, deducts stock and recognises revenue', async ({ page }) => {
  await createViaUi(page, { recipient: 'DEMO-002', item: 'DRESS10', qty: 10 });
  const row = page.getByTestId('pickup-table').getByRole('row', { name: /DEMO-002/ });
  await row.getByRole('button', { name: 'Pick up' }).click();

  await expect(page.getByTestId('pickup-table').getByRole('row', { name: /DEMO-002/ })).toHaveCount(0);
  await expect(page.getByTestId('stock-DRESS10-onhand')).toHaveText('90');
  await expect(page.getByTestId('stock-DRESS10-reserved')).toHaveText('0');
  await expect(page.getByTestId('revenue')).toHaveText('125.00');
});

test('TC-23 return to stock frees the reservation and shows no revenue', async ({ page }) => {
  await createViaUi(page, { recipient: 'DEMO-003', item: 'GLOVE50', qty: 25 });
  await expect(page.getByTestId('stock-GLOVE50-available')).toHaveText('175');

  await page.getByTestId('pickup-table').getByRole('row', { name: /DEMO-003/ }).getByRole('button', { name: 'Return to stock' }).click();

  await expect(page.getByTestId('stock-GLOVE50-available')).toHaveText('200');
  await expect(page.getByTestId('stock-GLOVE50-onhand')).toHaveText('200');
  await expect(page.getByTestId('revenue')).toHaveText('0.00');
});

test('TC-24 insufficient stock shows an error and leaves the shelf empty', async ({ page }) => {
  await createViaUi(page, { recipient: 'Low Stock', item: 'BP-MON', qty: 6 });

  await expect(page.getByTestId('message')).toHaveText('Insufficient stock');
  await expect(page.getByTestId('pickup-table').getByRole('row')).toHaveCount(0);
  await expect(page.getByTestId('stock-BP-MON-available')).toHaveText('5');
});


test('TC-30 recipient reference containing HTML is displayed as literal text', async ({ page }) => {
  const recipient = '<img src=x onerror="window.injected=true">';
  await createViaUi(page, { recipient, item: 'DRESS10', qty: 1 });
  await expect(page.getByTestId('pickup-table')).toContainText(recipient);
  await expect(page.getByTestId('pickup-table').locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
});

test('TC-36 delivery UI shows dispatch and confirmation actions in order', async ({ page }) => {
  await page.getByTestId('channel').selectOption('HOME_DELIVERY');
  await createViaUi(page,{recipient:'DEMO-HOME',item:'DRESS10',qty:2});
  const row=page.getByTestId('pickup-table').getByRole('row',{name:/DEMO-HOME/});
  await expect(row).toContainText('READY_FOR_DISPATCH');
  await row.getByRole('button',{name:'Dispatch'}).click();
  await expect(row).toContainText('DISPATCHED');
  await expect(page.getByTestId('revenue')).toHaveText('0.00');
  await row.getByRole('button',{name:'Confirm delivery'}).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId('stock-DRESS10-onhand')).toHaveText('98');
  await expect(page.getByTestId('revenue')).toHaveText('25.00');
});

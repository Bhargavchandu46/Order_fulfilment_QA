const path = require('path');
const { DatabaseSync } = require('node:sqlite');

// Opens the same database file the app uses, read-only, so tests can run SQL checks.
function openDb() {
  return new DatabaseSync(path.resolve(__dirname, '..', 'data', 'test.db'), { readOnly: true });
}

async function resetData(request) {
  const res = await request.post('/api/test/reset');
  if (!res.ok()) throw new Error('Could not reset test data');
}

async function createOrder(request, { recipientRef = 'Test Recipient', sku = 'DRESS10', quantity = 10, channel = 'PICKUP' } = {}) {
  const res = await request.post('/api/orders', { data: { recipientRef, sku, quantity, channel } });
  return { res, body: await res.json() };
}

async function stockOf(request, sku) {
  const res = await request.get('/api/inventory');
  if (!res.ok()) throw new Error(`Inventory request failed: ${res.status()}`);
  const list = await res.json();
  return list.find((d) => d.sku === sku);
}

module.exports = { openDb, resetData, createOrder, stockOf };

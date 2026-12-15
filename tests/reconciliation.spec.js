// SQL data-validation and reconciliation checks: revenue recognition and inventory.
// The app is driven through its API, then the database is checked with SQL joins.
const { test, expect } = require('@playwright/test');
const { openDb, resetData, createOrder } = require('./helpers');

test.beforeEach(async ({ request }) => resetData(request));

async function createChecked(request, options) {
  const { res, body } = await createOrder(request, options);
  expect(res.status()).toBe(201);
  return { body };
}

async function closeChecked(request, id, action) {
  const res = await request.post(`/api/orders/${id}/${action}`);
  expect(res.status()).toBe(200);
}

const salesTotal = (db) => db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS t FROM payments WHERE type='SALE'").get().t;

test('TC-16 no revenue is recognised while an order sits in the staging area', async ({ request }) => {
  await createChecked(request, { sku: 'DRESS10', quantity: 10 });
  const db = openDb();
  try {
    expect(salesTotal(db)).toBe(0);
    const rev = await (await request.get('/api/reports/revenue')).json();
    expect(rev.revenueCents).toBe(0);
  } finally { db.close(); }
});

test('TC-17 revenue is recognised at pickup and equals quantity x price', async ({ request }) => {
  const { body: rx } = await createChecked(request, { sku: 'DRESS10', quantity: 10 });
  await closeChecked(request, rx.orderId, 'pickup');
  const db = openDb();
  try {
    expect(salesTotal(db)).toBe(10 * 1250);
  } finally { db.close(); }
});

test('TC-18 a returned order never creates revenue', async ({ request }) => {
  const { body: rx } = await createChecked(request);
  await closeChecked(request, rx.orderId, 'return-to-stock');
  const db = openDb();
  try {
    const row = db.prepare('SELECT COUNT(*) AS n FROM payments WHERE order_id = ?').get(rx.orderId);
    expect(row.n).toBe(0);
  } finally { db.close(); }
});

test('TC-19 mixed day: payments, orders and stock all reconcile', async ({ request }) => {
  const a = (await createChecked(request, { recipientRef: 'A', sku: 'DRESS10', quantity: 10 })).body;
  const b = (await createChecked(request, { recipientRef: 'B', sku: 'GLOVE50', quantity: 30 })).body;
  const c = (await createChecked(request, { recipientRef: 'C', sku: 'THERMO', quantity: 5 })).body;
  await createChecked(request, { recipientRef: 'D', sku: 'DRESS10', quantity: 7 }); // stays on the shelf

  await closeChecked(request, a.orderId, 'pickup');
  await closeChecked(request, b.orderId, 'pickup');
  await closeChecked(request, c.orderId, 'return-to-stock');

  const db = openDb();
  try {

    // 1. Every picked-up order has exactly one sale, and the amount matches quantity x price.
    const badSales = db
      .prepare(
        `SELECT p.order_id, p.quantity * p.unit_price_cents AS expected, COALESCE(SUM(pay.amount_cents),0) AS paid, COUNT(pay.payment_id) AS n
           FROM orders p
           LEFT JOIN payments pay ON pay.order_id = p.order_id
          WHERE p.status IN ('PICKED_UP','DELIVERED')
          GROUP BY p.order_id
         HAVING n <> 1 OR paid <> expected`
      )
      .all();
    expect(badSales).toEqual([]);

    // 2. No payment belongs to an order that was not picked up.
    const orphanPayments = db
      .prepare(
        `SELECT pay.payment_id
           FROM payments pay
           LEFT JOIN orders p ON p.order_id = pay.order_id
          WHERE p.order_id IS NULL OR p.status NOT IN ('PICKED_UP','DELIVERED')`
      )
      .all();
    expect(orphanPayments).toEqual([]);

    // 3. Reserved stock equals the quantity still sitting in the staging area, per item.
    const reservedMismatch = db
      .prepare(
        `SELECT i.sku, i.qty_reserved, COALESCE(SUM(p.quantity),0) AS on_shelf
           FROM inventory i
           LEFT JOIN orders p ON p.sku = i.sku AND p.status IN ('READY_FOR_PICKUP','READY_FOR_DISPATCH')
          GROUP BY i.sku
         HAVING i.qty_reserved <> on_shelf`
      )
      .all();
    expect(reservedMismatch).toEqual([]);

    // 4. On-hand stock equals the starting stock minus everything picked up, per item.
    const start = { DRESS10: 100, GLOVE50: 200, THERMO: 50, 'BP-MON': 5 };
    const onHandRows = db
      .prepare(
        `SELECT i.sku, i.qty_on_hand, COALESCE(SUM(p.quantity),0) AS picked
           FROM inventory i
           LEFT JOIN orders p ON p.sku = i.sku AND p.status IN ('PICKED_UP','DISPATCHED','DELIVERED')
          GROUP BY i.sku`
      )
      .all();
    expect(onHandRows).toHaveLength(Object.keys(start).length);
    for (const r of onHandRows) expect(r.qty_on_hand).toBe(start[r.sku] - r.picked);

    // 5. Revenue report from the API equals the SQL total: (10 x 12.50) + (30 x 8.00) = 365.00
    const rev = await (await request.get('/api/reports/revenue')).json();
    expect(rev.revenueCents).toBe(salesTotal(db));
    expect(rev.revenueCents).toBe(12500 + 24000);
    expect(rev.salesCount).toBe(2);

  } finally { db.close(); }
});

test('TC-20 order status counts add up to the number of orders created', async ({ request }) => {
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push((await createChecked(request, { recipientRef: `P${i}`, quantity: 2 })).body.orderId);
  await closeChecked(request, ids[0], 'pickup');
  await closeChecked(request, ids[1], 'pickup');
  await closeChecked(request, ids[2], 'return-to-stock');

  const db = openDb();
  try {
    const counts = Object.fromEntries(
      db.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all().map((r) => [r.status, r.n])
    );
    expect(counts).toEqual({ PICKED_UP: 2, RETURNED_TO_STOCK: 1, READY_FOR_PICKUP: 2 });
  } finally { db.close(); }
});

test('TC-35 mixed channels reconcile staged, dispatched, delivered and collected units', async ({ request }) => {
  const pickup=(await createChecked(request,{quantity:2})).body;
  const home=(await createChecked(request,{quantity:3,channel:'HOME_DELIVERY'})).body;
  const facility=(await createChecked(request,{quantity:4,channel:'FACILITY_DELIVERY'})).body;
  await createChecked(request,{quantity:5,channel:'HOME_DELIVERY'});
  await closeChecked(request,pickup.orderId,'pickup');
  await closeChecked(request,home.orderId,'dispatch');
  await closeChecked(request,facility.orderId,'dispatch');
  await closeChecked(request,facility.orderId,'deliver');
  const db=openDb();
  try {
    const stock=db.prepare("SELECT qty_on_hand,qty_reserved FROM inventory WHERE sku='DRESS10'").get();
    expect(stock).toMatchObject({qty_on_hand:91,qty_reserved:5});
    const bad=db.prepare(`SELECT o.order_id FROM orders o LEFT JOIN payments p ON p.order_id=o.order_id
      GROUP BY o.order_id HAVING COUNT(p.payment_id) <> CASE WHEN o.status IN ('PICKED_UP','DELIVERED') THEN 1 ELSE 0 END
      OR COALESCE(SUM(p.amount_cents),0) <> CASE WHEN o.status IN ('PICKED_UP','DELIVERED') THEN o.quantity*o.unit_price_cents ELSE 0 END`).all();
    expect(bad).toEqual([]);
    expect(salesTotal(db)).toBe(7500);
    expect(await (await request.get('/api/reports/revenue')).json()).toEqual({revenueCents:7500,salesCount:2});
  } finally {db.close();}
});

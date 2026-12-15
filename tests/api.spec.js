// API tests for the staging-area workflow: create, pickup and return-to-stock.
const { test, expect } = require('@playwright/test');
const { resetData, createOrder, stockOf } = require('./helpers');

test.beforeEach(async ({ request }) => resetData(request));

test.describe('Create order', () => {
  test('TC-01 new order goes to the staging area and reserves stock', async ({ request }) => {
    const { res, body } = await createOrder(request, { recipientRef: 'DEMO-001', sku: 'DRESS10', quantity: 10 });
    expect(res.status()).toBe(201);
    expect(body).toMatchObject({ status: 'READY_FOR_PICKUP', stagingSlot: 'STAGE-01', quantity: 10, amountCents: 12500 });

    const stock = await stockOf(request, 'DRESS10');
    expect(stock).toMatchObject({ qtyOnHand: 100, qtyReserved: 10, qtyAvailable: 90 });
  });

  test('TC-02 second order gets the next free shelf slot', async ({ request }) => {
    await createOrder(request, { recipientRef: 'First' });
    const { body } = await createOrder(request, { recipientRef: 'Second' });
    expect(body.stagingSlot).toBe('STAGE-02');
  });

  test('TC-03 quantity above available stock is rejected', async ({ request }) => {
    const { res, body } = await createOrder(request, { sku: 'BP-MON', quantity: 6 });
    expect(res.status()).toBe(409);
    expect(body).toMatchObject({ error: 'Insufficient stock', available: 5 });
  });

  test('TC-04 exact available quantity is accepted (boundary)', async ({ request }) => {
    const { res } = await createOrder(request, { sku: 'BP-MON', quantity: 5 });
    expect(res.status()).toBe(201);
    expect((await stockOf(request, 'BP-MON')).qtyAvailable).toBe(0);
  });

  for (const bad of [0, -1, 1.5, 181]) {
    test(`TC-05 invalid quantity ${bad} is rejected`, async ({ request }) => {
      const { res } = await createOrder(request, { quantity: bad });
      expect(res.status()).toBe(400);
    });
  }

  test('TC-06 blank recipient reference is rejected', async ({ request }) => {
    const { res } = await createOrder(request, { recipientRef: '   ' });
    expect(res.status()).toBe(400);
  });

  test('TC-07 unknown item code returns 404', async ({ request }) => {
    const { res } = await createOrder(request, { sku: 'NOPE' });
    expect(res.status()).toBe(404);
  });

  test('TC-08 staging area rejects the 21st order (capacity 20)', async ({ request }) => {
    for (let i = 1; i <= 20; i++) {
      const { res } = await createOrder(request, { recipientRef: `Recipient ${i}`, sku: 'GLOVE50', quantity: 1 });
      expect(res.status()).toBe(201);
    }
    const { res, body } = await createOrder(request, { recipientRef: 'Recipient 21', sku: 'GLOVE50', quantity: 1 });
    expect(res.status()).toBe(409);
    expect(body.error).toBe('Staging area is full');
  });
});

test.describe('Pickup', () => {
  test('TC-09 pickup moves stock off the shelf and frees the shelf slot', async ({ request }) => {
    const { body: rx } = await createOrder(request, { sku: 'THERMO', quantity: 4 });
    const res = await request.post(`/api/orders/${rx.orderId}/pickup`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'PICKED_UP', stagingSlot: null });

    expect(await stockOf(request, 'THERMO')).toMatchObject({ qtyOnHand: 46, qtyReserved: 0, qtyAvailable: 46 });
  });

  test('TC-10 picking up the same order twice is rejected', async ({ request }) => {
    const { body: rx } = await createOrder(request);
    await request.post(`/api/orders/${rx.orderId}/pickup`);
    const second = await request.post(`/api/orders/${rx.orderId}/pickup`);
    expect(second.status()).toBe(409);
    // stock must not be deducted twice
    expect((await stockOf(request, 'DRESS10')).qtyOnHand).toBe(90);
  });

  test('TC-11 unknown order returns 404', async ({ request }) => {
    const res = await request.post('/api/orders/9999/pickup');
    expect(res.status()).toBe(404);
  });
});

test.describe('Return to stock', () => {
  test('TC-12 return releases the reservation and keeps on-hand unchanged', async ({ request }) => {
    const { body: rx } = await createOrder(request, { sku: 'DRESS10', quantity: 10 });
    const res = await request.post(`/api/orders/${rx.orderId}/return-to-stock`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'RETURNED_TO_STOCK', stagingSlot: null });
    expect(await stockOf(request, 'DRESS10')).toMatchObject({ qtyOnHand: 100, qtyReserved: 0, qtyAvailable: 100 });
  });

  test('TC-13 returned order cannot be picked up', async ({ request }) => {
    const { body: rx } = await createOrder(request);
    await request.post(`/api/orders/${rx.orderId}/return-to-stock`);
    const res = await request.post(`/api/orders/${rx.orderId}/pickup`);
    expect(res.status()).toBe(409);
  });

  test('TC-14 picked-up order cannot be returned to stock', async ({ request }) => {
    const { body: rx } = await createOrder(request);
    await request.post(`/api/orders/${rx.orderId}/pickup`);
    const res = await request.post(`/api/orders/${rx.orderId}/return-to-stock`);
    expect(res.status()).toBe(409);
  });

  test('TC-15 freed shelf slot is reused by the next order', async ({ request }) => {
    const { body: first } = await createOrder(request, { recipientRef: 'First' });
    await createOrder(request, { recipientRef: 'Second' });
    await request.post(`/api/orders/${first.orderId}/return-to-stock`);
    const { body: third } = await createOrder(request, { recipientRef: 'Third' });
    expect(third.stagingSlot).toBe('STAGE-01');
  });
});


test('TC-25 missing or non-string sku is rejected without changing stock', async ({ request }) => {
  for (const sku of [null, '', 123, {}]) {
    const { res } = await createOrder(request, { sku });
    expect(res.status()).toBe(400);
  }
  const res = await request.post('/api/orders', { data: { recipientRef: 'Test', quantity: 1 } });
  expect(res.status()).toBe(400);
  expect(await stockOf(request, 'DRESS10')).toMatchObject({ qtyOnHand: 100, qtyReserved: 0 });
});

test('TC-26 malformed JSON receives a JSON 400 response', async ({ request }) => {
  const res = await request.post('/api/orders', { headers: { 'Content-Type': 'application/json' }, data: '{' });
  expect(res.status()).toBe(400);
  expect(await res.json()).toEqual({ error: 'Invalid JSON' });
});

test('TC-27 duplicate return does not release inventory twice', async ({ request }) => {
  const { res, body: rx } = await createOrder(request);
  expect(res.status()).toBe(201);
  expect((await request.post(`/api/orders/${rx.orderId}/return-to-stock`)).status()).toBe(200);
  expect((await request.post(`/api/orders/${rx.orderId}/return-to-stock`)).status()).toBe(409);
  expect(await stockOf(request, 'DRESS10')).toMatchObject({ qtyOnHand: 100, qtyReserved: 0, qtyAvailable: 100 });
  expect(await (await request.get('/api/reports/revenue')).json()).toEqual({ revenueCents: 0, salesCount: 0 });
});

test('TC-28 concurrent pickup attempts record just one sale', async ({ request }) => {
  const { res, body: rx } = await createOrder(request);
  expect(res.status()).toBe(201);
  const results = await Promise.all([1, 2].map(() => request.post(`/api/orders/${rx.orderId}/pickup`)));
  expect(results.map(r => r.status()).sort()).toEqual([200, 409]);
  expect(await stockOf(request, 'DRESS10')).toMatchObject({ qtyOnHand: 90, qtyReserved: 0 });
  expect(await (await request.get('/api/reports/revenue')).json()).toEqual({ revenueCents: 12500, salesCount: 1 });
});

test('TC-29 invalid status filter returns 400', async ({ request }) => {
  const res = await request.get('/api/orders?status=INVALID');
  expect(res.status()).toBe(400);
});

test('TC-31 home delivery reserves stock and dispatch deducts it without revenue', async ({ request }) => {
  const {res,body:o}=await createOrder(request,{channel:'HOME_DELIVERY',quantity:4});
  expect(res.status()).toBe(201);
  expect(o).toMatchObject({channel:'HOME_DELIVERY',status:'READY_FOR_DISPATCH',stagingSlot:'STAGE-01'});
  expect(await stockOf(request,'DRESS10')).toMatchObject({qtyOnHand:100,qtyReserved:4});
  const dispatch=await request.post(`/api/orders/${o.orderId}/dispatch`);
  expect(dispatch.status()).toBe(200);
  expect(await dispatch.json()).toMatchObject({status:'DISPATCHED',stagingSlot:null});
  expect(await stockOf(request,'DRESS10')).toMatchObject({qtyOnHand:96,qtyReserved:0,qtyAvailable:96});
  expect(await (await request.get('/api/reports/revenue')).json()).toEqual({revenueCents:0,salesCount:0});
});
test('TC-32 facility delivery recognises revenue exactly once at confirmation', async ({ request }) => {
  const {res,body:o}=await createOrder(request,{channel:'FACILITY_DELIVERY',sku:'GLOVE50',quantity:3});
  expect(res.status()).toBe(201);
  expect((await request.post(`/api/orders/${o.orderId}/dispatch`)).status()).toBe(200);
  const delivered=await request.post(`/api/orders/${o.orderId}/deliver`);
  expect(delivered.status()).toBe(200);
  expect(await delivered.json()).toMatchObject({status:'DELIVERED'});
  expect((await request.post(`/api/orders/${o.orderId}/deliver`)).status()).toBe(409);
  expect(await (await request.get('/api/reports/revenue')).json()).toEqual({revenueCents:2400,salesCount:1});
  expect(await stockOf(request,'GLOVE50')).toMatchObject({qtyOnHand:197,qtyReserved:0});
});
test('TC-33 invalid channel and invalid lifecycle transitions are rejected', async ({ request }) => {
  expect((await createOrder(request,{channel:'INVALID'})).res.status()).toBe(400);
  const {body:o}=await createOrder(request,{channel:'HOME_DELIVERY'});
  for (const action of ['pickup','deliver']) expect((await request.post(`/api/orders/${o.orderId}/${action}`)).status()).toBe(409);
  expect((await request.post(`/api/orders/${o.orderId}/dispatch`)).status()).toBe(200);
  for (const action of ['dispatch','return-to-stock']) expect((await request.post(`/api/orders/${o.orderId}/${action}`)).status()).toBe(409);
  expect(await stockOf(request,'DRESS10')).toMatchObject({qtyOnHand:90,qtyReserved:0});
});
test('TC-34 cancelling staged delivery releases reservation and reuses slot', async ({ request }) => {
  const {body:o}=await createOrder(request,{channel:'FACILITY_DELIVERY',quantity:5});
  expect((await request.post(`/api/orders/${o.orderId}/return-to-stock`)).status()).toBe(200);
  expect(await stockOf(request,'DRESS10')).toMatchObject({qtyOnHand:100,qtyReserved:0});
  expect((await createOrder(request)).body.stagingSlot).toBe(o.stagingSlot);
});

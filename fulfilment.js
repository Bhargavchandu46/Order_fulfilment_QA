// Business rules for a synthetic healthcare supplies fulfilment workflow.
const { db, tx } = require('./db');
const CHANNELS = ['PICKUP', 'HOME_DELIVERY', 'FACILITY_DELIVERY'];
const STATUSES = ['READY_FOR_PICKUP', 'READY_FOR_DISPATCH', 'DISPATCHED', 'PICKED_UP', 'DELIVERED', 'RETURNED_TO_STOCK'];
const MAX_QUANTITY = 180;
const MAX_SLOTS = 20;
class BusinessError extends Error {
  constructor(status, message, details = {}) { super(message); this.status = status; this.details = details; }
}
const fail = (status, message, details) => { throw new BusinessError(status, message, details); };
const toOrder = r => ({ orderId: r.order_id, recipientRef: r.recipient_ref, sku: r.sku, quantity: r.quantity,
  channel: r.channel, status: r.status, stagingSlot: r.staging_slot, amountCents: r.quantity * r.unit_price_cents });
function rawOrder(id) {
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0) fail(404, 'Order not found');
  const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(Number(id));
  if (!order) fail(404, 'Order not found');
  return order;
}
function inventory() {
  return db.prepare('SELECT * FROM inventory ORDER BY sku').all().map(r => ({ sku: r.sku, itemName: r.item_name,
    qtyOnHand: r.qty_on_hand, qtyReserved: r.qty_reserved, qtyAvailable: r.qty_on_hand-r.qty_reserved, unitPriceCents: r.unit_price_cents }));
}
function listOrders(status) {
  if (status !== undefined && !STATUSES.includes(status)) fail(400, 'Invalid order status');
  return (status === undefined ? db.prepare('SELECT * FROM orders ORDER BY order_id').all() :
    db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY order_id').all(status)).map(toOrder);
}
function getOrder(id) { return toOrder(rawOrder(id)); }
function createOrder(input) {
  const { recipientRef, sku, quantity, channel = 'PICKUP' } = input || {};
  if (typeof recipientRef !== 'string' || !recipientRef.trim() || recipientRef.trim().length > 120) fail(400, 'recipientRef must contain 1 to 120 characters');
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) fail(400, `quantity must be a whole number from 1 to ${MAX_QUANTITY}`);
  if (typeof sku !== 'string' || !sku.trim()) fail(400, 'sku is required');
  if (!CHANNELS.includes(channel)) fail(400, 'Invalid fulfilment channel');
  return tx(() => {
    const item = db.prepare('SELECT * FROM inventory WHERE sku = ?').get(sku);
    if (!item) fail(404, 'Unknown item code');
    const available = item.qty_on_hand - item.qty_reserved;
    if (quantity > available) fail(409, 'Insufficient stock', { available });
    const used = new Set(db.prepare('SELECT staging_slot FROM orders WHERE staging_slot IS NOT NULL').all().map(r => r.staging_slot));
    let slot;
    for (let i=1; i<=MAX_SLOTS; i++) {
      const candidate = `STAGE-${String(i).padStart(2,'0')}`;
      if (!used.has(candidate)) { slot = candidate; break; }
    }
    if (!slot) fail(409, 'Staging area is full');
    const status = channel === 'PICKUP' ? 'READY_FOR_PICKUP' : 'READY_FOR_DISPATCH';
    const r = db.prepare('INSERT INTO orders(recipient_ref,sku,quantity,unit_price_cents,channel,status,staging_slot) VALUES (?,?,?,?,?,?,?)')
      .run(recipientRef.trim(),sku,quantity,item.unit_price_cents,channel,status,slot);
    db.prepare('UPDATE inventory SET qty_reserved=qty_reserved+? WHERE sku=?').run(quantity,sku);
    return getOrder(Number(r.lastInsertRowid));
  });
}
// One atomic transition controls stock, staging and sale entries.
const transitions = {
  pickup: { from: ['READY_FOR_PICKUP'], to: 'PICKED_UP', removeStock: true, sale: true },
  dispatch: { from: ['READY_FOR_DISPATCH'], to: 'DISPATCHED', removeStock: true, sale: false },
  deliver: { from: ['DISPATCHED'], to: 'DELIVERED', sale: true },
  'return-to-stock': { from: ['READY_FOR_PICKUP','READY_FOR_DISPATCH'], to: 'RETURNED_TO_STOCK', release: true },
};
function transition(id, action) {
  if (!Object.hasOwn(transitions, action)) fail(404, 'Endpoint not found');
  const rule = transitions[action];
  return tx(() => {
    const order = rawOrder(id);
    if (!rule.from.includes(order.status)) fail(409, `Cannot ${action} an order in status ${order.status}`);
    if (rule.removeStock) db.prepare('UPDATE inventory SET qty_on_hand=qty_on_hand-?,qty_reserved=qty_reserved-? WHERE sku=?').run(order.quantity,order.quantity,order.sku);
    if (rule.release) db.prepare('UPDATE inventory SET qty_reserved=qty_reserved-? WHERE sku=?').run(order.quantity,order.sku);
    db.prepare("UPDATE orders SET status=?,staging_slot=NULL,closed_at=CASE WHEN ?='DISPATCHED' THEN NULL ELSE datetime('now') END WHERE order_id=?").run(rule.to,rule.to,order.order_id);
    if (rule.sale) db.prepare("INSERT INTO payments(order_id,type,amount_cents) VALUES (?,'SALE',?)").run(order.order_id, order.quantity*order.unit_price_cents);
    return getOrder(id);
  });
}
function revenue() {
  const r = db.prepare("SELECT COALESCE(SUM(amount_cents),0) total,COUNT(*) n FROM payments WHERE type='SALE'").get();
  return { revenueCents:r.total,salesCount:r.n };
}
module.exports = { BusinessError, inventory, listOrders, getOrder, createOrder, transition, revenue };

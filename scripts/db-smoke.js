// Dependency-free database smoke checks. No demo or test database file is modified.
process.env.DB_FILE = ':memory:';
const assert = require('node:assert/strict');
const { db, init, tx } = require('../db');
try {
  init();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory').get().n, 4);
  assert.throws(() => db.prepare("UPDATE inventory SET qty_reserved=101 WHERE sku='DRESS10'").run());
  assert.throws(() => tx(() => {
    db.prepare("UPDATE inventory SET qty_reserved=10 WHERE sku='DRESS10'").run();
    throw Error('rollback');
  }), /rollback/);
  assert.equal(db.prepare("SELECT qty_reserved FROM inventory WHERE sku='DRESS10'").get().qty_reserved, 0);
  const insert = db.prepare("INSERT INTO orders(recipient_ref,sku,quantity,unit_price_cents,status,staging_slot) VALUES ('Test','DRESS10',1,1250,'READY_FOR_PICKUP','STAGE-01')");
  insert.run();
  assert.throws(() => insert.run());
  assert.throws(() => db.prepare("INSERT INTO payments(order_id,type,amount_cents) VALUES (999,'SALE',1250)").run());
  init();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM orders').get().n, 0);
  console.log('PASS: seed, reservation constraint, rollback, slot uniqueness, foreign keys, reset');
} finally {
  db.close();
}

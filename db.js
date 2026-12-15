// SQLite database for the mock healthcare staging-area app (uses Node's built-in node:sqlite).
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const DB_FILE = process.env.DB_FILE === ':memory:' ? ':memory:' : path.resolve(process.env.DB_FILE || path.join(__dirname, 'data', 'healthcare.db'));
if (DB_FILE !== ':memory:') fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");

// Starting stock. Prices are stored in cents to avoid floating point errors.
const SEED = [
  { code: 'DRESS10', name: 'Dressing kit', onHand: 100, priceCents: 1250 },
  { code: 'GLOVE50', name: 'Exam gloves (box)', onHand: 200, priceCents: 800 },
  { code: 'THERMO', name: 'Digital thermometer', onHand: 50, priceCents: 1575 },
  { code: 'BP-MON', name: 'Blood pressure monitor', onHand: 5, priceCents: 925 },
];

function init() {
  tx(() => {
    db.exec(`
      DROP TABLE IF EXISTS payments;
      DROP TABLE IF EXISTS orders;
      DROP TABLE IF EXISTS inventory;

      CREATE TABLE inventory (
        sku        TEXT PRIMARY KEY,
        item_name        TEXT NOT NULL,
        qty_on_hand      INTEGER NOT NULL CHECK (qty_on_hand >= 0),
        qty_reserved     INTEGER NOT NULL DEFAULT 0 CHECK (qty_reserved >= 0 AND qty_reserved <= qty_on_hand),
        unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0)
      );

      CREATE TABLE orders (
        order_id            INTEGER PRIMARY KEY AUTOINCREMENT,
        recipient_ref     TEXT NOT NULL,
        sku        TEXT NOT NULL REFERENCES inventory(sku),
        quantity         INTEGER NOT NULL CHECK (quantity > 0),
        unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
        channel          TEXT NOT NULL DEFAULT 'PICKUP' CHECK (channel IN ('PICKUP','HOME_DELIVERY','FACILITY_DELIVERY')),
        status           TEXT NOT NULL CHECK (status IN ('READY_FOR_PICKUP','READY_FOR_DISPATCH','DISPATCHED','DELIVERED','PICKED_UP','RETURNED_TO_STOCK')), 
        staging_slot         TEXT,
        created_at       TEXT NOT NULL DEFAULT (datetime('now')),
        closed_at        TEXT,
        CHECK ((channel = 'PICKUP' AND status IN ('READY_FOR_PICKUP','PICKED_UP','RETURNED_TO_STOCK')) OR
               (channel <> 'PICKUP' AND status IN ('READY_FOR_DISPATCH','DISPATCHED','DELIVERED','RETURNED_TO_STOCK'))),
        CHECK ((status IN ('READY_FOR_PICKUP','READY_FOR_DISPATCH') AND staging_slot IS NOT NULL AND closed_at IS NULL) OR
               (status = 'DISPATCHED' AND staging_slot IS NULL AND closed_at IS NULL) OR
               (status IN ('PICKED_UP','DELIVERED','RETURNED_TO_STOCK') AND staging_slot IS NULL AND closed_at IS NOT NULL))
      );

      CREATE UNIQUE INDEX unique_active_slot ON orders(staging_slot) WHERE staging_slot IS NOT NULL;

      CREATE TABLE payments (
        payment_id   INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id        INTEGER NOT NULL UNIQUE REFERENCES orders(order_id),
        type         TEXT NOT NULL CHECK (type IN ('SALE')),
        amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
        created_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
    const ins = db.prepare(
      'INSERT INTO inventory (sku, item_name, qty_on_hand, qty_reserved, unit_price_cents) VALUES (?, ?, ?, 0, ?)'
    );
    for (const d of SEED) ins.run(d.code, d.name, d.onHand, d.priceCents);
  });
}

// Run several statements as one transaction.
function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { db, init, tx, DB_FILE, SEED };

# Healthcare Order Fulfilment — QA Portfolio Project

A personal, AI-assisted QA practice project for a simulated healthcare supplies order management system. It applies transferable retail order fulfilment, inventory, payment and database validation concepts to general healthcare distribution. This is not a client project or professional healthcare experience.

The local demo uses synthetic recipient references and sample medical supplies only: dressing kits, examination gloves, thermometers and blood pressure monitors. It is not connected to a hospital, pharmacy, patient records or any real payment system.

## Business workflows

| Channel | Lifecycle |
|---|---|
| Counter pickup | Create/reserve → Ready for pickup → Picked up |
| Home delivery | Create/reserve → Ready for dispatch → Dispatched → Delivered |
| Healthcare facility delivery | Create/reserve → Ready for dispatch → Dispatched → Delivered |
| Unclaimed/cancelled before handover | Ready for pickup/dispatch → Returned to stock |

```mermaid
flowchart TD
  A[Create order and reserve inventory] --> B{Channel}
  B -->|Counter pickup| C[Ready for pickup]
  B -->|Home or facility delivery| D[Ready for dispatch]
  C --> E[Picked up: deduct stock and recognise revenue]
  D --> F[Dispatched: deduct stock, no revenue]
  F --> G[Delivered: recognise revenue]
  C --> H[Return to stock: release reservation]
  D --> H
```

### Business rules (demo assumptions)

- Every order has one SKU and a positive integer quantity (1–180). Stock must be available and a staging slot must be free (20 shared slots).
- Creation reserves stock; available stock = on-hand minus reserved. No sale is recorded at creation.
- Pickup and dispatch free the staging slot and deduct physical stock once. Dispatch does not recognise revenue. Confirmed delivery or pickup recognises one sale using the order's captured unit price.
- An unclaimed pickup or cancelled staged delivery can be returned to available stock before handover. No sale is recorded. Dispatched or completed orders cannot use this action.
- Repeated or out-of-sequence actions are rejected; related database changes run in one transaction. The system does not implement request-level idempotency for order creation.
- Revenue recognition is a simplified demonstration policy, not an accounting standard, clinical rule or guarantee of how a real healthcare system works. Payment records are simulated sale entries, not payment gateway transactions.

## QA coverage

39 Playwright tests across 36 manual test case IDs (TC-05 has four parameterized quantity tests).

| Layer | Count | Coverage |
|---|---:|---|
| REST API | 27 | Order creation, validation, capacity, pickup, dispatch, delivery, return, concurrent pickup and invalid transitions |
| SQL / database | 6 | Revenue, reservations, inventory movement, payment joins, status counts and mixed-channel reconciliation |
| UI | 6 | Counter pickup, delivery lifecycle, stock and revenue display, error handling and safe rendering |

Additional checks: seven dependency-free business-layer tests and a SQLite integrity smoke script. See [manual test cases](docs/manual-test-cases.md) and [test strategy](docs/test-strategy.md).

## Technology

Node.js 22.5+, JavaScript, Express, built-in SQLite (`node:sqlite`), Playwright, GitHub Actions.

```bash
npm ci
npx playwright install chromium
npm test
npm run report
```

Run individual suites with `npm run test:api`, `npm run test:sql`, or `npm run test:ui`.

Dependency-free verification (no npm install required):

```bash
node scripts/db-smoke.js
node --test scripts/fulfilment-smoke.js
```

To explore the local demo UI, run `npm start` then open http://127.0.0.1:3000. Use a synthetic reference such as DEMO-001. The demo resets on startup; Playwright uses a separate database and a test-only reset endpoint. The server binds to loopback. Do not expose it as a production service.

## REST API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/inventory` | On-hand, reserved, available stock |
| POST | `/api/orders` | Create a staged order (201) |
| GET | `/api/orders` | List orders; optional `?status=DISPATCHED` filter |
| GET | `/api/orders/:id` | View order by ID |
| POST | `/api/orders/:id/pickup` | Complete counter collection |
| POST | `/api/orders/:id/dispatch` | Dispatch a staged delivery |
| POST | `/api/orders/:id/deliver` | Confirm delivery |
| POST | `/api/orders/:id/return-to-stock` | Release staged reservation |
| GET | `/api/reports/revenue` | Total simulated revenue and number of sales |

Example request:

```json
{"recipientRef":"DEMO-001","sku":"DRESS10","quantity":2,"channel":"HOME_DELIVERY"}
```

Supported channels: `PICKUP` (default), `HOME_DELIVERY`, `FACILITY_DELIVERY`. Errors: 400 invalid input, 404 unknown item/order/action, 409 insufficient stock, capacity or invalid lifecycle transition.

## Repository structure

```
server.js                  Express HTTP adapter
fulfilment.js              Transactional business logic
db.js                      SQLite schema and seed data
public/index.html           Demo UI
tests/                     Playwright API, SQL and UI suites
scripts/                   Dependency-free validation
docs/                      Test strategy and manual cases
.github/workflows/qa.yml    CI with Playwright HTML report
```

## Scope and limitations

No real patient data, prescriptions, insurance claims, clinical decisions, billing integrations, identity verification or regulatory compliance claims. Multi-item carts, shipment tracking, expiry/lot control, partial fulfilment, failed delivery recovery, refunds and return eligibility after handover are future extensions, not implemented. The demo uses synthetic prices in cents and an intentionally simplified stock model. Full Playwright execution requires the npm dependencies and a Chromium installation. The included CI workflow runs both smoke scripts and Playwright and uploads its report; no CI run is claimed until executed.

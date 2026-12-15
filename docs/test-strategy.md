# QA test strategy

## Objective
Validate fulfilment lifecycle, stock consistency and simulated financial accuracy for healthcare supply orders across pickup, home delivery and facility delivery.

## Risk-based approach

| Risk | Priority | Coverage |
|---|---|---|
| Duplicate sale or stock deduction | Critical | TC-10, TC-27, TC-28, TC-32, TC-33 |
| Revenue recorded before handover | Critical | TC-16–19, TC-31, TC-35, TC-36 |
| Stock over-reservation or incorrect return | High | TC-01, TC-03–05, TC-09, TC-12, TC-19, TC-34–35 |
| Invalid order transitions | High | TC-13–14, TC-29, TC-33 |
| Staging capacity and slot allocation | High | TC-02, TC-08, TC-15, TC-31, TC-34 |
| Invalid inputs or unsafe UI content | High | TC-05–07, TC-25–26, TC-30, TC-33 |
| UI and backend mismatch | High | TC-21–24, TC-36 |

## Test execution

- Reset synthetic data before each test. Never use real recipient data. Test server and database are isolated from the demo.
- Execute positive, negative and boundary scenarios through the API and selected end-to-end UI flows.
- Independently verify data using SQL joins and aggregation: reserved = staged units; on-hand = initial stock minus picked up/dispatched/delivered units; one sale for each picked-up or delivered order, none otherwise.
- Report a defect with steps, expected/actual behaviour, severity, order ID, request/response and relevant SQL evidence (synthetic only).
- Exit criteria: no unresolved critical/high defects, all planned scenarios run with results captured, no stock/revenue inconsistencies. Passing smoke tests alone does not meet full-suite exit criteria.

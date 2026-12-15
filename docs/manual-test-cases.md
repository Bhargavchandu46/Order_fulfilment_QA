# Manual Test Cases: Healthcare Order Fulfilment

Each case maps to an automated test of the same ID. Reset the demo data before each case; use synthetic recipient references and the default PICKUP channel unless specified. All cases are designed, not claimed executed. Starting stock: DRESS10 = 100 (12.50), GLOVE50 = 200 (8.00), THERMO = 50 (15.75), BP-MON = 5 (9.25).

| ID | Scenario | Steps | Expected result |
|---|---|---|---|
| TC-01 | Create reserves stock | Create 10 x DRESS10 | Status READY_FOR_PICKUP, slot STAGE-01, reserved 10, available 90, on hand still 100 |
| TC-02 | Next free slot | Create two orders | Second one is in STAGE-02 |
| TC-03 | Above available stock | Create 6 x BP-MON | Rejected, "Insufficient stock", available 5 |
| TC-04 | Boundary quantity | Create 5 x BP-MON | Accepted, available becomes 0 |
| TC-05 | Invalid quantity | Create with 0, -1, 1.5 or 181 | Rejected with 400 |
| TC-06 | Blank recipient reference | Create with spaces only as the name | Rejected with 400 |
| TC-07 | Unknown SKU | Create with an item code that does not exist | 404 |
| TC-08 | Shelf capacity | Create 21 orders without closing any | 21st rejected, "Staging area is full" |
| TC-09 | Pickup | Create 4 x THERMO, then pick up | PICKED_UP, slot freed, on hand 46, reserved 0 |
| TC-10 | Double pickup | Pick up the same order twice | Second pickup rejected, stock deducted once |
| TC-11 | Unknown order | Pick up order 9999 | 404 |
| TC-12 | Return to stock | Create 10 x DRESS10, then return | RETURNED_TO_STOCK, on hand 100, reserved 0 |
| TC-13 | Pickup after return | Return, then try to pick up | Rejected with 409 |
| TC-14 | Return after pickup | Pick up, then try to return | Rejected with 409 |
| TC-15 | Slot reuse | Create two, return the first, create a third | Third order is in STAGE-01 |
| TC-16 | No early revenue | Create 10 x DRESS10, do not pick up | Revenue is 0 |
| TC-17 | Revenue at pickup | Create 10 x DRESS10 and pick up | Revenue = 10 x 12.50 = 125.00 |
| TC-18 | Return gives no revenue | Create and return | No payment record exists |
| TC-19 | Full reconciliation | Mixed pickups, one return, one left on the shelf | Payments match picked-up orders, reserved = quantity on the shelf, on hand = start - picked up, API revenue = SQL total (365.00) |
| TC-20 | Status counts | Create 5, pick up 2, return 1 | 2 picked up, 1 returned, 2 ready for pickup |
| TC-21 | UI create | Create 10 x DRESS10 on the screen | Row in staging area, reserved 10, available 90, revenue 0.00 |
| TC-22 | UI pickup | Create and click Pick up | Row removed, on hand 90, revenue 125.00 |
| TC-23 | UI return | Create 25 x GLOVE50 and click Return to stock | Available back to 200, revenue 0.00 |
| TC-24 | UI stock error | Create 6 x BP-MON | "Insufficient stock" message, shelf empty |
| TC-25 | Invalid item field | Submit missing, blank, numeric and object item codes | 400, stock unchanged |
| TC-26 | Malformed JSON | POST an invalid JSON body | 400 with JSON error |
| TC-27 | Duplicate return | Create, return twice | First 200, second 409, stock restored once, no revenue |
| TC-28 | Concurrent pickup | Send two pickup requests for the same order together | One 200, one 409, one sale, stock deducted once |
| TC-29 | Invalid status | GET orders with status INVALID | 400 |
| TC-30 | HTML in recipient reference | Create using an HTML-like synthetic name | Text displayed literally; no injected element or script execution |
| TC-31 | Home delivery dispatch | Create 4 x DRESS10 for HOME_DELIVERY; dispatch | READY_FOR_DISPATCH then DISPATCHED; on hand 96, reserved 0, slot released, revenue 0 |
| TC-32 | Facility delivery completion | Create 3 x GLOVE50 for FACILITY_DELIVERY; dispatch; confirm twice | DELIVERED; one sale of 24.00; duplicate confirmation 409; on hand 197 |
| TC-33 | Invalid lifecycle | Submit invalid channel; try pickup/delivery before dispatch; dispatch twice; try return after dispatch | Invalid channel 400; invalid transitions 409; stock deducted only once |
| TC-34 | Cancel staged delivery | Create 5 x DRESS10 for facility; return to stock; create another order | On hand 100, reserved 0, slot reusable |
| TC-35 | Mixed-channel reconciliation | Collect 2, dispatch 3, deliver 4, stage 5 DRESS10 | On hand 91, reserved 5, two sale entries totalling 75.00; no SQL mismatch |
| TC-36 | UI home delivery | Select Home delivery, create 2 x DRESS10, dispatch, confirm delivery | Correct action by status; no early revenue; active row removed; on hand 98; revenue 25.00 |

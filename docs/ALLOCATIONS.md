# PR06 — Procurement allocations

The private `procurement_allocations_v1` register links a purchase order variant to a concrete Shopify order and line item. It stores identifiers, product title and order reference, with no customer names, email addresses or addresses. Only ordered supply and fresh payment-verified, non-test, non-cancelled demand without open exceptions are eligible. Native and approved local-ledger eligibility use the same existing financial proof.

All purchase orders share one compare-and-set register. Allocation saves atomically compare the register, purchase order, shipment reservations and the order operations metafield. Manual-payment orders also compare their payment-ledger digest, so a concurrent local refund invalidates an allocation that relied on the advance. Concurrent allocations cannot double-book a customer line. Manual receipts reduce remaining demand; receipt inconsistencies stop writes. Purchase cancellation and direct purchase receipts also compare the allocation register: linked purchase orders must receive through shipments.

All saves use stable allocation IDs. An exact retry after a lost response returns the recorded allocation; stale changes fail and must be refreshed. Release preserves a reason and history and is only available before receipt and shipment commitment. A smaller allocation cannot undercut an existing reservation. The interactive register is bounded at 3,000 allocation records and the shared 120,000-byte UTF-8 metafield guard; the byte limit can be reached sooner. Overflow fails explicitly before mutation, without truncation.

## Review

1. Order a purchase order, then open Allocations. Choose its paid order lines within a UTC order date range.
2. Split one line between two purchase orders. The sum must not exceed its remaining quantity.
3. Attempt the same last unit in two sessions. One CAS write succeeds; the other asks for refresh.
4. Record a manual receipt or cancel the native order while the allocation dialog is open. Saving rereads eligibility and demand; simultaneous custom receipt writes conflict atomically.
5. Release an unreceived allocation with a reason. It becomes available again and history remains.

Shopify does not provide a transaction spanning native order edits/payment mutations and app metafields. A fresh native read is required at save and receipt; a native cancellation immediately after that read is a residual platform race and is caught on the next operational action. Atomic custom metafield writes do not represent supplier orders or Shopify fulfillment.

Platform reference: [metafieldsSet](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/metafieldsSet).

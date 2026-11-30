# PR07 — Shipments, receiving and landed costs

Shipments consolidate up to 20 concrete allocations from one or several purchase orders. Each has origin, destination, carrier, tracking reference, an optional HTTPS tracking link, expected arrival, freight/duty/other charges, and recent activity. Draft manifests reserve quantities across all other shipments. Departure rereads the linked orders and atomically compares their operational state with the shipment and allocation registers. Manual orders also compare the local payment-ledger digest. The transaction must fit Shopify's 25-field limit: at most 11 distinct manual-payment orders or 20 native orders fit; mixed manifests are checked by their actual guard count. Oversized departures fail before writing and ask the merchant to split the draft. Quantity edits stop after departure.

## Receiving integrity

Receiving is per manifest line. The merchant enters cumulative good, damaged and missing quantities, whose sum cannot exceed the shipped quantity. The same atomic `metafieldsSet` changes the shipment register, global allocation register, purchase order receipt and customer order operations record, with an additional local payment-ledger comparison for manual orders. A local refund between the fresh read and final write therefore conflicts. A failed comparison changes none of the procurement records. Retrying identical cumulative counts after a lost response performs no write. The dialog retains input after failure, and Refresh exposes committed state before another attempt. There is no cross-resource half-receipt repair job.

Good units count towards readiness only after fresh payment/cancellation/classification checks. Damage and shortage open native-order operational exceptions and never count as good stock. Decreasing an open receipt requires an audit note. Closing is available only when every unit is accounted for and makes counts final. Closed losses increase the allocation's `failed` quantity: customer demand becomes available for replacement procurement, but original PO supply remains consumed. The open exception must be resolved before replacement allocation. Cancel is available only without receipts or recorded losses and releases shipment reservations.

Departure also checks current native order-line identity, variant and quantity against all active allocations and current receipts. A native item reduction, variant replacement or unlinked manual receipt can invalidate an old manifest; the merchant must reconcile the allocation before dispatch, even if the advance remains verified.

Shipment receiving records procurement arrival. It does not increase Shopify inventory, charge customers, contact suppliers, create fulfillments or claim delivery.

## Cost basis

Purchase orders retain supplier unit costs, supplier shipping and supplier tax. “Confirm final costs” accepts corrected invoice amounts and requires an invoice reference or reason, retaining the previous cost values in history. Shipment costs represent additional carrier freight, duties and other charges. Blank means unknown; zero explicitly means no cost. An “invoiced” flag requires all fields to be entered. Cost changes after departure require a note.

Each charge must be entered once. Costs stay in their actual currency; there is no implicit foreign exchange conversion. The analytics model excludes cross-currency or missing landed cost components from contribution estimates and reports coverage. Costs remain estimates until both supplier and carrier costs are explicitly finalized. Shipments retain their 100 most recent events and purchase cost history retains the 50 most recent confirmations.

## Acceptance scenarios

- Split one allocation across shipments. Total manifest quantity cannot exceed reserved supply.
- Receive partial quantities, retry the same counts, and force a concurrent order receipt. Exactly one coherent transaction persists.
- Enter damage/shortage, close the shipment, resolve the order issue, and allocate replacement demand to remaining/new PO supply.
- Attempt cancellation after receiving, a lower count without a note, or an over-receipt. Each fails without changes.
- Record costs in a different currency. No converted landed cost or realized margin is invented.

The interactive registry holds at most 500 shipments, subject to the shared 120,000-byte UTF-8 metafield guard; the byte limit can be reached sooner. Capacity or malformed records produce explicit review errors before mutation. Current Shopify order state is checked at dispatch and receiving; native payment/order edits cannot be locked in the same transaction as private metafields. Concurrent app receipt writes are protected by compare digests.

Platform reference: [Atomic metafield writes and compare-and-set](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/metafieldsSet).

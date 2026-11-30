# PR10 — Business analytics from real source links

`BusinessAnalyticsV2` reports order cohorts, supplier cohorts, product and current-campaign demand, operational cycle times, cash sources and procurement contribution. No aggregates are persisted, and no customer PII is copied to supplier or procurement analytics records.

## Cohorts and source coverage

- Customer data uses tagged preorder **creation date** in an explicit UTC window (maximum 366 days). Supplier performance uses the PO's **ordered date** in the same window. These are different cohorts and are labeled.
- Native order lists are fully paginated. Missing pages, repeated cursors and excessive volume fail the report rather than showing page totals. At most 150 detailed orders are processed interactively; choose a smaller window above this limit.
- Full details are reread for financial and line classification. Test, cancelled and review orders are excluded. Unreadable order details are counted and listed, with an explicit partial-coverage warning. Missing cost sources and timing samples are separately reported.
- Allocation, shipment and supplier compare digests are checked again after loading the report. Every actual purchase-order action increments the allocation registry's revision, including invoice cost corrections and direct receipts. This is necessary because compare digests hash content; rewriting an unchanged register does not invalidate a report. Concurrent procurement changes reject the view and request refresh. Shopify does not expose one atomic snapshot across native order/payment reads, so this is a current operational report, not a closed accounting period.
- Campaign cohorts use **current product assignment**, including unassigned and unavailable buckets. They are not historical marketing attribution. An order may touch several campaigns; touched-order counts are not additive across campaigns.

## Cash and order value

Shopify order value, native net cash collected and native outstanding amounts remain separate. Verified manual-ledger receipts are shown as external unreconciled cash. Reconciled local receipts appear in the “already in native” disclosure and are not added a second time. Operational balance uses the local ledger for manual orders and native outstanding for native orders. Values always remain in their source currency; no rate or conversion is assumed.

## Landed contribution

A product line is costed only when its complete current quantity is covered by concrete allocation links, and every source allocation is covered by non-cancelled shipment manifests. Current customer receipt totals must agree with the linked shipment receipts; later manual corrections or unrelated receipts are reported as reconciliation exclusions. The source PO must contain every unit cost, shipping and tax amount. Shipment freight, duties and other costs must also be entered. Zero is valid; blank is unknown. Sales and every source cost must use the same currency.

Supplier overhead is allocated by ordered unit count across the whole PO, including unallocated supply. Shipment overhead is allocated by shipped unit count across its full manifest. The largest-remainder method conserves exact integer minor units, with deterministic ID tie breaks. Costs include original damaged/missing source units plus replacements, avoiding understated replacement cost. Allocation failures free demand but retain source cost and supply history.

Contribution is discounted item value minus these source costs. It excludes customer shipping revenue, payment fees, last-mile delivery, labor and operating overhead. It is not accounting gross or net profit. Tax-inclusive or unknown tax treatment, changed line quantities, edited order totals and refunded orders are excluded from contribution rather than guessed. Product demand quantities remain visible, with unpriced-line counts when needed.

**Realized contribution** requires all of: complete cost coverage; explicitly final supplier and shipment invoices; all source receiving closed and accounted; good received quantity equal to the customer line; Shopify financial status `PAID`, zero native outstanding and native collected cash covering the order total; and merchant-reported order stage `Delivered`. Other fully costed lines are **estimates**. An external receipt alone cannot claim native settlement or realized contribution. Both buckets report their coverage; unknown costs do not become zero-cost margin.

## Performance measures

Supplier rows show PO counts, good/ordered units, closed losses, known purchase commitments, invoice-finalization coverage, on-time completed receipts, late open POs and mean completed lead time. Commitments are not supplier payment evidence. On-time compares recorded final receipt/closure date with expected PO arrival. Timing averages omit missing or invalid endpoints and show their sample counts.

Sourcing cycle uses recorded `Confirmed → Arrived` order transitions. Reported delivery cycle uses order creation to merchant-reported `Delivered`. Neither implies a carrier scan. Product and campaign rows show current demand, known item value, costed quantity and separate contribution buckets.

## Bounded Shopify storage

The directory/register limits are upper record-count limits, not guaranteed capacities. Shopify metafield UTF-8 byte limits can be reached sooner (the shared persistence layer uses a 120,000-byte guard). A full registry fails before mutation with an explicit capacity error; nothing is truncated and automatic sharding is not claimed. Reports do not write aggregates or grow registries.

## Verification

Automated tests cover minor-unit conservation (including large amounts), manual/native reconciliation deduplication, final-cost and delivery gates, incomplete/cross-currency/tax/edit exclusions, loss plus replacement costs, current campaign grouping, supplier timing samples, absence of raw customer PII in outputs, explicit unreadable-order coverage, and concurrent invoice revisions. The persistence test double uses content hashes and cloned read snapshots rather than increasing a digest for unchanged writes. Platform operations and components are checked against Shopify API version 2026-07 with the AI Toolkit.

References: [Admin nodes query](https://shopify.dev/docs/api/admin-graphql/2026-07/queries/nodes), [Product metafields](https://shopify.dev/docs/api/admin-graphql/2026-07/queries/product), [metafieldsSet](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/metafieldsSet).

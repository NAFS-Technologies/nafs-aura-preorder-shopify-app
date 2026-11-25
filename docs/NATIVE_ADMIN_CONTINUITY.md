# Native admin continuity and read performance

## Audit
The installed last-version app rendered 13 sample preorders, 5 campaigns, 11 configured variants and 4 active procurement requests. Browser access exposed rendered text and controls, not a screenshot or performance timeline. No pixel or latency measurements are claimed.

The refactor targets the Shopify-hosted App Home 2026-10 runtime, not the iframe-based App Home component set. Use host loading (shopify.loading), native table loading and pagination, row clickDelegate, native field types, and standard Polaris spacing. A small delay avoids showing a header indicator for very short requests; the minimum indicator duration does not delay rendering completed data. No custom CSS, fake skeletons, animation libraries, or additional server.

## Read paths
- Read-only presentation cache is bounded (32 entries, 15-second fresh window, 60-second expiry), in memory only for the current extension runtime. It coalesces concurrent requests and is invalidated after attempted Admin API mutations. It never supplies authoritative data for money, permissions, mutations or payment verification. Action forms, exports and writes continue to reread live Shopify records. Explicit refresh bypasses the cache.
- Native table headers and filters stay mounted on cold load; existing rows stay visible on refresh and pagination. First page loads independently of campaign and saved-view metadata. One next page is warmed where available; local search/filter results are explicitly partial while more server records exist. No full request-list scan on mount.
- Procurement reads a page of requests, then one batched linked-payment-summary query when necessary. Missing draft invoices are looked up in bounded groups using linked reference attributes. Missing or mismatched evidence is excluded and reported. Fresh full getRequest calls still protect export/actions. Supplier totals are explicitly partial until all required pages have been loaded.
- Existing stores automatically build a private Shopify app-installation metafield containing configured variant IDs and campaign assignments on the first product-list visit. This first discovery still scans existing Shopify metadata and can be slower; show progress while it completes. Subsequent reads load only a 25-variant slice via nodes. Configuration updates maintain the index in the same compare-and-set mutation as variant metadata. No product prices, inventory, or customer data are written by index bootstrap. Outside-app edits may require explicit Reconcile catalog. If CAS/storage fails, display freshly discovered variants with a warning; a short-lived fallback permits paging without repeatedly scanning. Changing the index invalidates old cursors.
- Campaign detail counts use the private assignment index rather than rescanning variants; actual campaign display sync remains a canonical fresh scan before writes.
- History and analytics share cursor-page reads. Data coverage remains clearly labeled.

## Acceptance
Run npm test and Shopify CLI build; deploy to a dev store, then test cold/warm list navigation, back/forward, rapid filters, pagination, manual refresh, catalog bootstrap and outside-app edits, permission errors, overlapping loads, customer/financial edits and mobile layout. Measure real first-render/next-page timings with browser performance tooling. Do not claim pixel or timing parity until this is done.

References:
https://shopify.dev/docs/api/app-home-ui-extension/latest/target-apis/utility-apis/loading-api
https://shopify.dev/docs/api/app-home-ui-extension/latest/web-components/layout-and-structure/table
https://shopify.dev/docs/api/app-home-ui-extension/latest/web-components/forms/money-field
https://shopify.dev/docs/apps/build/metafields/query-using-metafields

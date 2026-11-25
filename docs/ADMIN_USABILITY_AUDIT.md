# Admin usability audit — 26 November 2026

Audit basis: read-only browser tab content from the installed Aura Preorders app: Preorders, Campaigns, Products, Procurement, History, Analytics and Settings. The available browser connection exposes rendered text and controls, not screenshots or interactive testing. The separate dev dashboard tab was displaying an older version detail, so it is not evidence of the currently installed app version.

Observed: 13 demo preorder rows with ambiguous deposit labels (including partially cancelled merchandise); five demo campaigns; catalog view dominated by unconfigured variants; procurement repeated checkbox labels and disabled bulk actions; history sorted ascending; report campaign handles rather than merchant names.

Changes:
- Native segmented button groups, accessible compact search inputs, removable filter chips, separate filter and saved-view dialogs. Attention view includes payment review, expiry review and customer cancellation requests. Loaded-record searches are explicitly labeled partial when more records exist.
- Payment column reflects proposed deposit, outstanding deposit, recorded net receipts, closed requests or reconciliation, rather than showing original deposit as if currently owed. Closed/confirmed historical deadlines are not displayed as live due dates. The detail retains original quote and receipt/refund values; actions remain guarded.
- Products defaults to configured or explicitly marked preorder variants. Separate all-catalog search remains accessible. Read-only scan uses lightweight 100-variant pages and fetches full data only for matching IDs, up to the Shopify 25,000-variant pagination limit; fail visibly if incomplete. No product/inventory/price writes. Real native thumbnails use the current Shopify image projection and fallback placeholder.
- Campaign list sorts active/scheduled first, displays schedule, arrival and capacity limit. Detail automatically reads reservation totals and assigned variants, differentiates visibility and synchronizes only on explicit action. Calendar editing remains Bangladesh-local.
- Procurement uses selection only when relevant; hidden accessible row checkbox labels, header selection, progress counts, contextual export action, 100-request export limit and fresh verification. Failed verification is reported, not silently omitted. Supplier totals resolve campaign names.
- History/analytics use newest-first history query independently of existing Flow cursor direction. Analytics resolves campaign names and filters dates by Bangladesh local day. Reports remain recorded snapshots and expose incomplete coverage.
- Staff create uses a compact native product table, thumbnails and picker preselection; final quote and financial checks remain required.
- No new external dependencies, Shopify permissions, database, payment changes, or storefront changes.

Acceptance: run all Node tests, Shopify CLI build and deploy the new app version to development. Test lists with real data and narrow screens; filter, save, clear and delete views; picker preselection; campaign creation/edit dates; native and manual deposit cases; partial cancellation/refunds; procurement export and supplier totals; history ordering; analytics date ranges. Confirm no changes to financial state from read-only navigation. Live visual inspection is still required after deployment.

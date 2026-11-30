# PR09 — Campaign operations

## Implemented

`CampaignOperations` adds campaign cloning, bulk draft assignment and term edits, persisted quantity/value targets, and a bounded campaign demand report. This stays on Shopify-hosted UI extensions, Admin GraphQL and app-installation metafields.

### Cloning and recovery

A clone first saves its options and source product snapshots in a private compare-and-set job. It creates a new manual collection and can copy up to 100 dedicated preorder products with up to 100 variants per product. Product images and source schedule/term overrides are configurable. Native `productDuplicate` runs asynchronously with `newStatus: DRAFT`. Source orders, payments, targets, sales and activation state are not copied.

Every native create is preceded by a durable reservation. The new collection has a deterministic handle and clone provenance in its configuration. Each product has a unique reserved title containing the job and source product identifiers. If a create response is lost, Continue clone searches for the reserved resource or polls the saved Shopify operation. It never repeats an uncertain create. A still-unknown outcome remains visible for review, blocks another job for this source, and is safe to check again. Pending items can be skipped before creation; in-flight items cannot be skipped and silently orphaned.

Copied drafts keep their native/manual payment mode. Sanitization removes inherited activation, campaign, old selling-plan IDs and closure state. Product-level and variant-level selling-plan associations are removed only for the copied resources before assigning them to the new campaign. The source product and original selling-plan group remain intact. A copy with unexpected identity, status, pagination or a changed source policy stops for review. Copies retain their reserved titles so support can locate them after an interrupted response; merchants can rename them after review.

The job is resumable across extension/browser sessions. It is an interactive job, not a server worker: Continue clone processes a bounded number of steps, then asks the merchant to check again while Shopify's native operation is still running. Simultaneous sessions compete through metafield digests before they can initiate creation. Collection indexing is repaired idempotently after a successful create.

### Draft bulk edits

Bulk actions require selected products to be inactive drafts and compare each product's configuration digest with the loaded selection. The merchant can replace overrides (blank values inherit campaign defaults) or assign/remove a campaign. Each result is reported separately; failed products stay selected for review. Date overrides are validated through the existing campaign-window model. The feature does not rewrite terms of placed orders.

### Targets and demand reporting

Targets persist on the app installation with a quantity, monetary amount in minor units, and shop currency. They are displayed as actual/target values and percentage progress. They do not enforce checkout caps, reserve stock, close a campaign or claim to schedule a background action.

The report reads all cursor pages within a UTC date range of up to 366 days, with an interactive ceiling of 2,000 orders and 100 lines per order. A truncated/repeated cursor or incomplete order fails visibly instead of returning a partial total. It counts verified preorder line identities for the collection's current product membership; test/cancelled orders are excluded, unclassified orders counted separately. Native and enrolled local-payment preorder line proof are supported when integrated with PR02/03. Local proof receives its immutable ledger, current order total and complete variant/quantity/line amount snapshot.

Quantities are current quantities. Line values are discounted order-line amounts apportioned for removed quantities, with currency precision and per-currency totals. They are not money collected, net revenue or lifetime historical campaign attribution. Shipping is excluded; tax treatment follows the original line pricing. A past product reassignment can change which orders appear because membership is current. The page explains those bounds next to the results. There is no fabricated waitlist or unsupported quota enforcement.

## Integration

1. Import named `CampaignOperations` from `extensions/app-home/src/pages/CampaignOperations.jsx` and route `/campaign-operations/:id`.
2. Add a campaign detail action link: `href={'/campaign-operations/'+shortId(collection.id)}` with label **Campaign operations**.
3. Keep the existing `Duplicate campaign details` action for its lightweight copy; the new page handles products, resumability and options.
4. No new Admin scopes beyond the existing product, order and purchase-option permissions. No new definition is required for the private app-installation record `aura_preorders.campaign_ops_v1_{collection_id}`. New copied resources use the existing Aura product/collection configuration keys.
5. Release bundle integration belongs with the App Home packaging changes. This commit does not change `AppHome.jsx`, `StoreCatalog.jsx`, shared existing models or routing.

Primary model exports: `loadCampaignOperations`, `startCampaignClone`, `advanceCampaignClone`, `skipPendingCloneProduct`, `bulkCampaignDrafts`, `saveCampaignTargets`, `campaignDemandReport`. Each mutation takes an injectable Admin API for tests; job/target writes compare the displayed digest.

## Verification

Nine behavior tests cover asynchronous cloning through final campaign assignment, interrupted collection and product responses, concurrent workers, unknown-create no-retry behavior, source term changes and safe skip, clone-of-clone manual-mode preservation, copy-only plan removal, currency precision/CAS targets, per-product bulk guards, multi-currency demand and incomplete cursor handling. The Shopify AI Toolkit validates every new Admin GraphQL operation for 2026-07 and the App Home page for 2026-10. Syntax validation passes.

Release acceptance still requires a connected development store: copy a product with variants/images and both kinds of plan association, force a disconnect around creation, resume in another session, confirm only the copies were detached and remain drafts, verify manual/native activation separately, and compare a report against known placed/cancelled/refunded orders. No live store behavior, emails, waitlist subscription or automatic scheduling is claimed by these tests.

## Sources

- [productDuplicate, asynchronous operation and explicit DRAFT status](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/productDuplicate)
- [ProductDuplicateOperation polling](https://shopify.dev/docs/api/admin-graphql/2026-07/objects/ProductDuplicateOperation)
- [collectionCreate and CollectionCreateInput](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/collectionCreate)
- [CollectionIdentifierInput](https://shopify.dev/docs/api/admin-graphql/2026-07/input-objects/CollectionIdentifierInput)
- [sellingPlanGroupRemoveProducts](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/sellingPlanGroupRemoveProducts)
- [sellingPlanGroupRemoveProductVariants](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/sellingPlanGroupRemoveProductVariants)
- [Order fields and current quantities](https://shopify.dev/docs/api/admin-graphql/2026-07/objects/Order)
- [metafieldsSet compare-and-set](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/metafieldsSet)

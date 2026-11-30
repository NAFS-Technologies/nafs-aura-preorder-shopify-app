# Suppliers

Suppliers live in the app installation's private `supplier_directory_v1` JSON record. App installation metafields do not expose supplier contacts to storefront or customer accounts. All edits use Shopify `metafieldsSet` compare-and-set; a stale editor must refresh. The bounded directory supports at most 200 suppliers and 200 variant mappings per supplier, subject to the shared 120,000-byte UTF-8 metafield guard. The byte limit can be reached sooner; a full record fails before mutation without truncating saved data.

Use Procurement → Suppliers to create a supplier, save contact details, currency, lead time, terms, and product variant mappings. Purchase order drafts can select a saved active supplier. A purchase order keeps the selected supplier ID and name snapshot; supplier renaming does not rewrite history. Archiving prevents new linked drafts while preserving previous purchase records. Currency on an existing draft is not silently converted when changing supplier.

This directory stores purchasing contacts and references, not bank credentials. Saving a supplier or purchase order does not send an email or place a supplier order.

Validate contact changes, archive/restore, concurrent edits, draft supplier selection, and product picker behavior on a development store before release.

Reference: https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/metafieldsSet

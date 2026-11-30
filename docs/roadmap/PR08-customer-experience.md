# PR08 — Customer preorder experience

## Implemented

The existing customer-account order-status block shows a merchant-published timeline, expected arrival at the merchant, delay explanation, public update, and a preserved snapshot of the native selling-plan names on the order. The snapshot records when Aura first copied the checkout terms; it does not pretend to reconstruct a historical arrival estimate. History retains the latest 24 published updates. The public projection excludes arbitrary input properties, internal notes, customer contact data, cost and offline payment references.

Signed-in customers can submit an actual cancellation request using the Customer Account API `metafieldsSet` mutation on their order. This is persisted Shopify data, not a local browser flag. A separate customer-read-only response field prevents a customer editing the request from forging a merchant decision. Neither action cancels, captures or refunds an order. Merchant order actions remain separate. Requests are customer-authored input, never financial authority. Failure and missing-access states retain the store contact fallback and do not claim a request succeeded.

Payment totals come only from the authenticated Customer Account API `Order.paymentInformation`: paid before refunds and total outstanding. Local/manual payments awaiting reconciliation are explicitly distinguished. There is no invented payment timer or waitlist service.

## Integration

- Import named `CustomerUpdates` from `extensions/app-home/src/pages/CustomerUpdates.jsx` and route `/customer-updates/:id`. Add a customer-updates link to order detail.
- Change the existing `store-v2.mjs` `customerProgressField` call to `progressRecord(stage, at, order.customerProgress)` so ordinary workflow updates preserve public arrival, original checkout-plan terms and history. The old two-argument API still returns the original version-1 record.
- The Admin page uses `loadCustomerUpdates`, `publishCustomerUpdate`, `respondToCustomerRequest`; all saves re-read and compare digests. Replies compare both the request shown to the merchant and the prior response.
- Add the definitions below to `shopify.app.toml` before using request writes; keep the existing `preorder_progress` field customer-read-only.

```toml
[order.metafields.app.preorder_request]
name = "Preorder cancellation request"
description = "Customer-authored request for merchant review; never cancellation or payment authority"
type = "json"
access.customer_account = "read_write"

[order.metafields.app.preorder_request_response]
name = "Preorder request response"
description = "Merchant response to a customer request; does not cancel or refund the order"
type = "json"
access.customer_account = "read"
```

The Customer API `order` and `OrderPaymentInformation` require `customer_read_orders`; use that supported scope. Shopify's metafield-write guide additionally documents `customer_read_customers` and `customer_write_customers` for CUSTOMER-resource writes. It does not define a `customer_write_orders` scope. Do not invent that scope. Order metafield writes require the resource's available access and a definition granting customer-account read/write. Verify installed-store scope approval and protected customer data access in the development-store gate. No network_access capability, server, token store, or Plus dependency is introduced. The `shopify://customer-account/api/2026-10/graphql.json` protocol supplies authentication automatically.

## Verification and release gate

Unit tests exercise bounded public projection, immutable terms, timeline preservation, strict calendar dates, stale publication, test-order exclusion, authenticated owner mismatch, duplicate requests after uncertain writes, and double-CAS merchant replies. Shopify AI Toolkit schema validation passes Customer API 2026-10 operations and Admin API 2026-07 operations. Component validation passes both existing customer target and App Home components.

Before release, install the block in a development store and exercise pre-auth versus fully authenticated views, Customer API resource permissions, an actual request/reply across two sessions, a concurrent request update, missing protected-data access, cancellation by Shopify, native payment totals after refund, and theme/editor placement. No live-store validation is claimed by this source-only change.

## Sources

- [Customer account metafields, reading and writing](https://shopify.dev/docs/apps/build/customer-accounts/metafields-in-customer-accounts)
- [Building metafield writes, resource limitation and scope requirements](https://shopify.dev/docs/apps/build/customer-accounts/metafields)
- [Customer API metafieldsSet, atomic compareDigest writes](https://shopify.dev/docs/api/customer/2026-10/mutations/metafieldsSet)
- [Customer API order](https://shopify.dev/docs/api/customer/2026-10/queries/order)
- [OrderPaymentInformation](https://shopify.dev/docs/api/customer/2026-10/objects/OrderPaymentInformation)
- [Authentication State API](https://shopify.dev/docs/api/customer-account-ui-extensions/2026-10/target-apis/account-apis/authentication-state-api)
- [Require Login API](https://shopify.dev/docs/api/customer-account-ui-extensions/2026-10/target-apis/account-apis/require-login-api)
- [Declarative custom data](https://shopify.dev/docs/apps/build/custom-data)

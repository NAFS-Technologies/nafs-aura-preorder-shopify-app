# PR01 — platform capabilities and acceptance

Documentation checked on 30 November 2026. The app targets Shopify Admin API **2026-07**. These are platform constraints and implementation choices; they are not evidence of a completed checkout or an active workflow on a merchant store.

## Supported payment journeys

| Journey | Supported implementation | Acceptance requirement |
| --- | --- | --- |
| Native `PRE_ORDER` | Dedicated products with a Shopify selling plan and an eligible gateway. Shopify lists Shopify Payments, PayPal Express, Adyen on Shopify and certain Stripe integrations. Local payment methods are excluded. | Run actual advance, balance, refund and mixed-cart scenarios with the configured gateway. A selected gateway name and granted scopes do not verify its operation. |
| Ordinary manual-payment order | An ordinary Shopify order using the merchant's manual method. Staff reconcile externally received deposits in a separate ledger. | Shopify stays unpaid while only a deposit has been received. Independently verify provider receipts, deduplication, reversals, complete settlement and expiry review. |
| Native partial manual payment | `orderCreateManualPayment(amount: ...)`. Shopify restricts the `amount` argument to Plus stores. | Never call this path on the assumption that an ordinary store supports partial financial status. Do not mark an order fully paid for a deposit. |
| Full manual settlement | Record payment only after the entire outstanding amount has genuinely been received and reconciled. | Re-read the order and receipts; review discrepancies and external pending transactions before updating Shopify. |

An external local payment gateway redirect is not a manual-payment integration. A provider's own pending state and capture behavior need separate verification. No bank or wallet API has been connected by this acceptance page.

## What the app verifies automatically

`shared/models/acceptance.mjs` reads the current Shopify store identity, plan, development-store flag, currency, timezone, granted app scopes and the current payment configuration. It reports missing prerequisites and platform limitations. It never reports an active gateway or installed Flow workflow from a configuration choice.

The acceptance page records **staff attestations**, with an order or run reference, observation, timestamp and exact store/configuration context. Each payment journey has separate evidence. A configuration, store, plan, timezone or scope change makes previous results require another test. Development evidence remains identified as development evidence. Writes use the existing private AppInstallation metafield compare-and-set mechanism; concurrent changes fail instead of replacing another operator's evidence. The page does not activate checkout or publish resources.

Store the report in `aura_preorders.release_acceptance_v1` on AppInstallation. This is private app data, not a resource metafield intended for customers or Shopify Flow. AppInstallation app-data metafields are not declared through app TOML definitions.

## Acceptance scenarios

Native: advance checkout; actual gateway balance and payment actions. Manual: ordinary checkout; deposit receipt reconciliation and reversal; full settlement and expiry. Both: ordinary/preorder/mixed/test classification, campaign dates including cached carts, interrupted export and deduplication, customer-safe progress, partial receiving and fulfillment guards, and concurrent-edit recovery.

Enter the actual observed result. An unperformed scenario stays **Not tested**. Unit tests exercise evidence and capability rules; they do not establish a successful checkout, correct production gateway setup, Shopify CLI deployment, workflow activation or customer account acceptance.

## Shopify-only automation boundaries

Hosted App Home is a custom-distribution UI extension, with a 64 KiB compressed entrypoint limit. It has no continuously running background process. Shopify Flow is available on Basic and above; custom-app Flow triggers and actions require Plus. Native Flow tasks can implement review routing, tagging, supported notifications and configured schedules without an external backend.

The **Send payment reminder** Flow action targets B2B payment schedules. **Send internal email** accepts fixed staff recipients, not customer-address variables. **Send order invoice** requires payment terms. Do not advertise any of those as a general D2C local-deposit reminder service. A supported customer messaging connector or staff action needs separate configuration.

Flow's automation Admin API currently needs approved `write_automations` access and the unstable API. It is not a prerequisite of this app. Flow workflow files must be created and exported in the actual editor; Shopify advises against editing `.flow` files directly. No handcrafted import file, active schedule or successful live test is claimed here.

## Primary sources

- [Deferred purchase-option requirements and limitations](https://shopify.dev/docs/apps/build/purchase-options/deferred)
- [Manual payment methods](https://help.shopify.com/en/manual/payments/manual-payments)
- [Partial payments](https://help.shopify.com/en/manual/payments/partial-payments)
- [orderCreateManualPayment, 2026-07](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/orderCreateManualPayment)
- [Pending payments and provider reconciliation](https://help.shopify.com/en/manual/fulfillment/managing-orders/payments/pending-payments)
- [AppInstallation app-data metafields](https://shopify.dev/docs/apps/build/metafields)
- [Hosted App Home limitations](https://shopify.dev/docs/api/app-home-ui-extension/latest)
- [Flow plans and capabilities](https://help.shopify.com/en/manual/shopify-flow)
- [Send payment reminder](https://help.shopify.com/en/manual/shopify-flow/reference/actions/send-payment-reminder), [Send internal email](https://help.shopify.com/en/manual/shopify-flow/reference/actions/send-email), [Send order invoice](https://help.shopify.com/en/manual/shopify-flow/reference/actions/send-order-invoice)
- [Create and test exported Flow templates](https://shopify.dev/docs/apps/build/flow/templates/create-a-template)
- [Flow automation API announcement](https://shopify.dev/changelog/posts/shopify-flow-manage-automations-through-admin-api)

## Integration

Route `/settings/acceptance` to `AcceptanceV2` from `extensions/app-home/src/pages/Acceptance.jsx` and add a Settings link. This change intentionally leaves checkout approval as its existing separate workflow. Review the complete current acceptance report before authorizing a release.

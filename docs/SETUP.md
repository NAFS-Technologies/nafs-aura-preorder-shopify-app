# Installation, release and acceptance

All twelve workstreams have implementation sources in the combined Aura release. [RELEASE_ROADMAP.md](RELEASE_ROADMAP.md) maps their implementation and review order. Source completion and local checks do not establish a successful merchant checkout, installed Flow workflow or production readiness.

The checked-in `shopify.app.toml` still has an empty `client_id`. Link the intended Shopify Dev Dashboard custom-distribution app and authenticate against the intended development store before the Shopify CLI build, seed and deployment sequence. A blank app identity blocks that linked release gate; local bundles and unit tests do not replace it.

## Architecture and payment journeys

Aura uses Shopify-hosted App Home, contextual Admin and customer-account UI extensions, Shopify APIs and Shopify metafields. Shopify Flow supplies separately configured background workflows. There is no external backend, external database, payment credential store or remotely loaded executable code.

| Journey | Setup and financial authority |
| --- | --- |
| Native preorder | A dedicated product uses a real `PRE_ORDER` selling plan and an eligible gateway. Shopify provides native payment schedules and transaction state. Documented gateways include Shopify Payments, PayPal Express, Adyen on Shopify and eligible Stripe integrations. Local payment methods cannot be used with native preorders. |
| Ordinary manual-payment preorder | A dedicated product uses ordinary checkout and the full Shopify order total. Staff verify the agreed advance and deadline, then record externally verified transfers in Aura's separate ledger. A partial local advance leaves Shopify unpaid. After the entire amount is actually received, staff record the matching full manual payment in Shopify and reconcile it in Aura. |

The ordinary manual ledger introduces no mandatory Shopify Plus dependency. Shopify's Plus-only native partial-manual-payment capability remains gated: Aura does not use `orderCreateManualPayment(amount: ...)` to imitate native partial payments on a standard plan. Gateway compatibility, access and plan-gated features still require actual-store verification. See [platform capabilities](PLATFORM_CAPABILITIES.md) and [local payments](LOCAL_PAYMENTS.md).

## Merchant setup

1. Link the intended app configuration and development store using Shopify CLI. Review the declared Admin, purchase-option and Customer Account API scopes, protected customer/order access, older-order access and app-owned metafield definitions. Verify granted access in the installed store. Use the optional authorization links for operations needing additional order-edit, return, fulfillment or location access.
2. Select the actual Online Store publication and eligible native gateway in Aura's payment settings. Configure any ordinary manual method and customer-facing instructions in Shopify **Settings → Payments**. Aura's staff instructions are separate; saving them does not update checkout. Test the actual journey before recording setup attestation.
3. Create a campaign with dates and an advance rate. Create dedicated draft products, choose native or manual mode while safely draft, add media and positive physical-variant prices, and assign the campaign. Activation checks the configured window and effective terms. The native path creates and requires its selling plan; the manual path uses ordinary checkout. Resolve any `/collections/aura-preorders` handle collision before activation.
4. For a manual order, use the local payment worklist to review the proposed amount and deadline. Confirm the actual manual method and customer agreement with an observation before enrollment. Current catalog settings are not a historical checkout snapshot. The ledger marks terms as merchant-confirmed at enrollment and retains receipt references, reversals and deadline history.
5. Install the matching theme components and enable the preorder storefront setting in the development store. Add the Preorder information block to the product template. Theme text does not enforce dates, payment-method isolation, customer-specific quantity limits or mixed-cart separation. Test regular shopping, cached carts and direct checkout URLs.
6. Configure actual Shopify Flow workflows using the [Flow pack](flow-pack/README.md). Exclude preorder and mixed orders from inappropriate ready-stock, warehouse, loyalty and fulfillment workflows. Later classification tagging cannot stop an unrelated order-created workflow that has already run.
7. Deploy the customer-account extension and its public metafield definitions, then add the order-status block in the checkout and accounts editor. Verify authenticated ownership, granted resource access, request writes and merchant replies across actual development-store sessions.

Record performed tests in **Settings → Acceptance checks**. Automatic capability checks and staff test attestations are separate. Evidence is specific to its store, development/live state and configuration; changes require another check. Selected settings and successful unit tests do not activate or verify Shopify services.

## Where staff perform work

| Surface | Workflows |
| --- | --- |
| Aura App Home | Lists, campaign operations, acceptance/setup, local enrollment and payment worklist, suppliers, purchase orders, allocations, shipments, customer updates and analytics. |
| Shopify order → **More actions → Aura Preorders** | Native payments, local receipt/refund ledger, audit/recovery, item edits, cancellation, returns and fulfillment. Choose the relevant panel in the action. The contextual order block also links to it. |
| Shopify product → **More actions → Aura Preorders** | Product media, variants and prices. The contextual product block links to the same action. |
| Customer-account order-status block | Published progress/history and arrival information, authenticated native payment information and a persisted request for merchant cancellation review. |

App Home's local-payment and audit detail routes hand off to the native Shopify order action. The forms remain Shopify-hosted. Their placement keeps App Home and the complete contextual extensions within separate compressed bundle budgets. Verify handoffs, More actions entries, selected-resource context, optional permissions and modal behavior in the linked store.

## Flow, campaign dates and customer requests

The [Flow pack](flow-pack/README.md) contains deterministic Run code, input queries, output schemas and editor recipes for classification, payment review, selected-order export and campaign closure. Configure aliases, IDs, connector accounts, recipients, coverage and timezone in the actual editor. Test the workflow, export Shopify's real `.flow` file, and test importing that export into another development store. No fabricated import file or enabled workflow is supplied by the source release. Automation center records staff setup/run evidence; it does not read live activation or run history.

Payment automation prepares reminder and expiry **review** queues. It does not prove that an external transfer is absent, settled or recorded, and it does not automatically cancel orders. Shopify's B2B payment-reminder action is not a general local-deposit reminder service. Eligible native invoices or a separately configured customer messaging connector need their own acceptance. A fixed-recipient internal summary is a staff notification, not customer delivery evidence.

Campaign closing dates are inclusive. Schedule native unpublication at the start of the following day in the verified store timezone, including narrower product overrides. Check intended products/publications, query truncation and cached/direct checkout, then reconcile Aura's durable campaign state. The app records closing state before pausing members and supports retry after partial failure. Opening remains reviewed staff activation; a generic Flow publish action must not activate an unprepared draft. Reopening does not automatically publish.

Customer cancellation requests are persisted through the authenticated Customer Account API. Request and merchant-response fields are separate. **A request or reply does not cancel or refund the Shopify order.** Actual cancellation remains a merchant native action with fresh payment checks. Public progress excludes internal notes, supplier/cost data and local transfer references. Payment totals come from Shopify; local receipts awaiting reconciliation are not native paid amounts. Existing orders need a published progress update; checkout does not automatically publish one.

## Operations acceptance

- **Suppliers and purchases:** verify contact changes, archive/restore, supplier selection, preserved identity snapshots and stale edits. Saving records does not contact a supplier or place an external order.
- **Allocations:** test split demand, competing sessions, native edits/cancellation, simultaneous local refunds and release before commitment. Supply links to actual verified order lines. Linked purchase supply must receive through shipments when required by its reservations.
- **Shipments:** test partial good receipts, damage, shortages, corrections, closed losses and replacement demand. Dispatch and receiving re-read payment/demand; related custom records compare digests together. Procurement arrival does not increase Shopify inventory, charge customers, create fulfillment or prove carrier delivery. Blank costs remain unknown; explicit zero means no cost.
- **Analytics:** compare UTC cohorts with known orders and purchases. Cursor truncation and oversized reports fail visibly; unreadable detailed orders and missing cost/timing sources remain explicit coverage exclusions. Keep Shopify cash, external unreconciled cash and external receipts already in native cash separate. Do not add reconciled receipts twice or assume currency conversion. Contribution is an operational item-value-minus-linked-cost measure, not accounting profit; its realized state requires the documented settlement, delivery and final-cost gates.
- **Campaign operations:** clone into drafts, interrupt native creation and resume without duplication. Confirm that plan associations are removed only from copies. Bulk edits recheck each draft. Targets are reporting goals, not checkout caps. Demand uses current campaign membership, not reconstructed historical attribution.
- **Audit/recovery:** inspect retained history, timestamps, unresolved native attempts and malformed-source diagnostics. Unknown staff identity remains unknown. Raw snapshots contain private references and notes; preserve them securely. Do not clear a lock or repeat a financial mutation before reconciling its native transaction/job. Source histories have retention bounds; the combined view is not Shopify's complete activity log.

Full Shopify payment, zero native outstanding and receiving checks still govern fulfillment. Verify item edits, returns, paid cancellation and authorization capture using the actual gateway. Native order/payment mutations and app metafields are not one cross-resource transaction; direct Admin actions or other apps can race a fresh native read. Recheck unresolved exceptions before continuing.

## Storage and transaction capacity

The shared persistence layer applies a conservative **120,000-byte UTF-8 guard per JSON value before any atomic write**. The App Home static-data payload has the same guard. Record-count limits are upper bounds; the byte limit may be reached first. Capacity errors do not truncate saved records, silently archive them or automatically shard storage. Preserve a snapshot and plan a supported storage migration when a register approaches capacity.

Shipment manifests allow at most **20 allocation lines**. Departure must also fit Shopify's **25-field atomic write** limit: at most **20 distinct native orders** or **11 distinct manual-payment orders** fit the supported manifest, because manual orders require an additional ledger comparison. Mixed manifests are checked by actual guard count. Split an oversized draft before departure; an oversized operation fails before writing. See [shipments](SHIPMENTS.md), [allocations](ALLOCATIONS.md) and [suppliers](SUPPLIERS.md).

## Release QA commands

Use Node 22 and pinned workspace dependencies. Run checks on the final combined commit and retain their output; do not reuse a pass count or bundle size from an intermediate commit.

```bash
npm test
npm run check:syntax
npm run check:bundles
npm run check:contextual-budgets
npm run build:app-home -- --release-data .shopify/app-home-release
node scripts/check-release.cjs .shopify/app-home-release/app-home-release.json
```

`check:contextual-budgets` checks the registered order and product blocks and actions as separate Shopify extensions and verifies matching language assets. The release builder enforces App Home's 64 KiB compressed entrypoint budget; the release validator checks generated JavaScript and its static-data manifest. `.github/workflows/ci.yml` runs corresponding checks. These are not an authenticated Shopify CLI build, Theme Check, connector run or real-store UI acceptance. Built for Shopify remains a design/performance target, not a certification claim.

## Linked development-store release

First link the configuration, authenticate, verify the installed Aura identity and resolve the empty `client_id`. Replace `<config>` and `<dev-store.myshopify.com>` below with the intended configuration and development store. From the final combined release checkout, run this exact sequence:

```bash
npm run build -- --config <config>
npm run build:app-home -- --release-data .shopify/app-home-release
node scripts/seed-app-home-release.cjs <config> <dev-store.myshopify.com> .shopify/app-home-release/app-home-release.json
npm run deploy -- --no-build --config <config>
```

The Shopify CLI build prepares extensions. `build:app-home` then creates the packed entrypoint and its exact static-data manifest. The seed script checks the manifest-derived key and installed app identity, writes matching private AppInstallation data when absent, and reads it back before succeeding. Deploy with `--no-build` to preserve that checked entrypoint. Do not rebuild or change source between packing, seeding and deployment; repeat the sequence for a changed artifact.

Keep `app-home-release.json` with the deployed version. On a merchant store missing that version’s data, open Aura Preorders and paste the file’s contents into **Set up App Home**. Aura verifies the release digest, creates the app-owned record, and reads it back before opening the app. Shopify CLI limits `app execute` mutations to development stores.

Static text and GraphQL selections are persisted as data under a release-specific key. The entrypoint verifies their SHA-256 digest before use. It does not fetch or evaluate remote executable code. A missing record opens setup. A mismatched record fails closed with an error view. Retain prior release data for rollback; every previous entrypoint needs its matching payload.

Shopify manages IP enforcement in the Dev Dashboard. The **Block all requests** policy permits embedded Direct API access and blocks Admin API calls that use Aura’s app access tokens. For installs under this policy, initialize App Home from the release manifest in Shopify Admin.

Deploy the entire stack as one release. Intermediate branches can have mismatched routes, proof rules, definitions, targets and data. Complete development-store acceptance before authorizing the corresponding live rollout.

## Remaining real-store gates

| Gate | Required evidence |
| --- | --- |
| App/build | Linked nonempty app identity, approved scopes/definitions, protected-data access and authenticated Shopify CLI build. |
| Checkout/payments | Actual gateway/manual method, customer-agreed terms, tax/shipping, mixed/regular carts, reversals, full settlement and reconciliation. |
| Contextual actions | Order/product More actions placement, selected-resource context, modal behavior, permission grants, native previews and interruption recovery. |
| Flow | Real configured/activated workflows, failure/retry results, bounded coverage, connector delivery, matching receipts and export/import round trip. |
| Campaign/storefront | Store-local window, prepared activation, unpublication, cached/direct checkout and unaffected regular shopping. |
| Customer accounts | Authenticated ownership, public-field isolation, actual request/reply persistence, concurrency and separation from native cancellation. |
| Procurement/reporting | Concurrent allocation/refund checks, dispatch capacity, partial receipt/loss/replacement, final costs and reports reconciled to known source data. |
| Release artifact | Matching manifest/hash seeding/readback, all bundle gates, deployed matching targets and rollback using retained release data. |

These gates remain pending until performed and recorded in the linked store. Local source validation cannot establish their outcome.


### Native COD for ready stock

After releasing the app version containing `aura-preorder-cod` and granting `write_payment_customizations`, open **Aura Preorders → Settings → Payments → Enable pre-order rule**. Check that it reads **Pre-order rule active**, then enable Shopify's built-in **Cash on Delivery (COD)** in Settings → Payments. App deployment and shop-specific rule activation are separate steps. The Checkouts payment function reads Shopify product tags rather than browser-supplied line properties. It covers native products tagged `aura-preorder-v2`, test deposits tagged `aura-test-deposit`, and mixed checkouts.

Verify that COD appears on a ready-stock payment screen and is absent on each of the six test-deposit payment screens. Use the Test payment gateway for submitted development orders. A storewide-disabled manual method does not verify the conditional rule. Shopify requires a supported store plan for Functions distributed through custom apps.

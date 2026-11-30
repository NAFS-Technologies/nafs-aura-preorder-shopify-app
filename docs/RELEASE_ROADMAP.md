# PR01–PR12 release roadmap

All twelve workstreams have implementation sources in the combined Aura release. Their authority remains Shopify's real orders, payments, publications and access controls, plus explicitly merchant-recorded app data. Source completion is separate from real-store acceptance.

Review and merge **PR01 → PR02 → PR03 → PR04 → PR05 → PR06 → PR07 → PR08 → PR09 → PR10 → PR11 → PR12** in the order below. Include follow-up enrollment, reconciliation, procurement and recovery fixes in their affected workstream or final integration. Release only the complete validated head. **Do not deploy an intermediate PR:** financial proof, routes, definitions, contextual targets and release data are coupled across the stack.

The published stack uses `main` as PR01's base; PR02–PR12 initially target the preceding `feat/roadmap-pr-*` branch. After merging the preceding PR into `main`, retarget the next PR to `main`, confirm its remaining diff and CI, then merge it. GitHub may retarget automatically when the prior branch is deleted; verify the actual base. Do not simply merge a later PR into its current feature-branch base. Prefer merge commits to preserve stack ancestry. Squashing or rebasing a merged step requires rebasing the remaining stack before proceeding.

## Implementation and review map

Paths are relative to the repository root. PR identifiers describe review workstreams; use repository history for actual commit identifiers.

| PR | Implemented scope and review focus | Primary implementation paths | Verification and detail |
| --- | --- | --- | --- |
| **PR01 — Platform acceptance** | Automatic store/scope/configuration checks and separate staff attestations; stale context and development/live evidence remain explicit. | `shared/models/acceptance.mjs`; `extensions/app-home/src/pages/Acceptance.jsx` | `tests/acceptance.test.mjs`; [Capabilities](PLATFORM_CAPABILITIES.md) |
| **PR02 — Local manual payments** | Ordinary checkout, explicit mode, reviewed enrollment/merchant agreement, receipt/refund ledger, reference deduplication and full native reconciliation. | `shared/models/local-ledger.mjs`; `shared/models/local-payments.mjs`; `extensions/app-home/src/pages/LocalPayments.jsx` | `tests/local-ledger.test.mjs`; `tests/local-enrollment.test.mjs`; [Local payments](LOCAL_PAYMENTS.md) |
| **PR03 — Reconciliation worklist** | Paginated review, persisted advance deadlines/extensions, native/ledger exceptions and handoff to fresh order actions; overdue means review. | `shared/models/payment-worklist.mjs`; `extensions/app-home/src/pages/PaymentWorklist.jsx`; `extensions/app-home/src/pages/NativeOrderHandoff.jsx` | `tests/payment-worklist.test.mjs`; [Reconciliation](PAYMENT_RECONCILIATION.md) |
| **PR04 — Shopify Flow pack** | Classification, review and export Run code with schemas; closure recipe; staff setup/run evidence and local review preview. | `docs/flow-pack/`; `shared/models/automation.mjs`; `extensions/app-home/src/pages/AutomationCenter.jsx` | `tests/flow-pack.test.mjs`; `tests/automation.test.mjs`; [Flow pack](flow-pack/README.md) |
| **PR05 — Supplier directory** | Private contacts, currency, terms, lead times, variant mappings, archive/restore and preserved purchase-order supplier snapshots. | `shared/models/suppliers.mjs`; `shared/models/purchase-orders.mjs`; `extensions/app-home/src/pages/Suppliers.jsx`; `extensions/app-home/src/pages/StorePurchases.jsx` | `tests/suppliers.test.mjs`; [Suppliers](SUPPLIERS.md) |
| **PR06 — Procurement allocations** | Concrete supply/order-line links, current payment/demand proof, reservations, local-ledger CAS guards, splits and release before commitment. | `shared/models/allocations.mjs`; `shared/models/procurement-state.mjs`; `extensions/app-home/src/pages/Allocations.jsx` | `tests/allocations.test.mjs`; `tests/procurement-local-integration.test.mjs`; [Allocations](ALLOCATIONS.md) |
| **PR07 — Shipments and landed costs** | Manifests, fresh dispatch checks, atomic cumulative receiving, damage/shortage, closed losses/replacements and final supplier/carrier costs. | `shared/models/shipments.mjs`; `shared/models/purchase-orders.mjs`; `extensions/app-home/src/pages/Shipments.jsx` | `tests/shipments.test.mjs`; [Shipments](SHIPMENTS.md) |
| **PR08 — Customer experience** | Published timeline/arrival, customer-safe projection, native payment information, persisted cancellation requests and separate merchant replies. | `shared/models/customer-progress.mjs`; `shared/models/customer-updates.mjs`; `shared/models/customer-requests.mjs`; `extensions/app-home/src/pages/CustomerUpdates.jsx`; `extensions/customer-preorder-status/src/OrderStatus.jsx` | `tests/customer-progress.test.mjs`; `tests/customer-updates.test.mjs`; [Customer experience](roadmap/PR08-customer-experience.md) |
| **PR09 — Campaign operations** | Resumable draft cloning, native-create reservations, copy-only plan cleanup, guarded bulk drafts, stored targets and bounded demand reports. | `shared/models/campaign-operations.mjs`; `extensions/app-home/src/pages/CampaignOperations.jsx` | `tests/campaign-operations.test.mjs`; [Campaign operations](roadmap/PR09-campaign-operations.md) |
| **PR10 — Business analytics** | Separate cash sources/currencies, no reconciliation double counting, supplier/product performance, current campaign cohorts, timing and covered estimated/realized contribution. | `shared/models/advanced-analytics.mjs`; `extensions/app-home/src/pages/BusinessAnalytics.jsx` | `tests/advanced-analytics.test.mjs`; [Analytics](BUSINESS_ANALYTICS.md) |
| **PR11 — Audit and recovery** | Retained event history, durable notes, unresolved attempts, malformed-source diagnostics and private raw snapshots; unknown staff identity remains explicit. | `shared/models/audit.mjs`; `extensions/app-home/src/pages/Audit.jsx`; `extensions/contextual-admin/src/OrderActions.jsx` | `tests/audit.test.mjs`; [Recovery](AUDIT_RECOVERY.md) |
| **PR12 — Release integration** | Final routing/definitions, contextual action surfaces, JSON capacity guards, exact static-data packing/seeding, complete contextual budgets, CI and linked-store gates. | `extensions/app-home/src/AppHome.jsx`; `extensions/contextual-admin/`; `shopify.app.toml`; `shared/models/storage.mjs`; `scripts/build-app-home.cjs`; `scripts/app-home-release-data.cjs`; `scripts/seed-app-home-release.cjs`; `scripts/check-contextual-budgets.cjs`; `scripts/check-release.cjs`; `.github/workflows/ci.yml` | `tests/app-home-release.test.mjs`; `tests/storage-limits.test.mjs`; [Setup/release](SETUP.md) |

## Authority and limits of the complete release

### Native and manual payments

Native `PRE_ORDER` still requires an eligible gateway and Shopify access. Local/manual orders use ordinary checkout and a merchant-verified ledger. That ledger cannot charge, refund, verify a bank transfer or alter Shopify financial status by itself. A partial local advance remains unpaid in Shopify on a standard plan; full settlement and native reconciliation are later explicit steps.

The manual-ledger path introduces no mandatory Plus dependency. This does not promise that Plus-gated native partial manual payments or custom-app Flow tasks work on standard plans. [Platform capabilities](PLATFORM_CAPABILITIES.md) retains the actual gateway, permission and plan restrictions.

Enrollment displays the current proposed advance/deadline and requires confirmation of the actual customer agreement. Its source is **merchant confirmed at enrollment**. Terms are not reconstructed from untrusted customer properties or described as an immutable historical checkout snapshot. Exact receipt retries, reference reservations, authorization checks and stale-write guards are part of the combined release.

### Customer requests and public information

A customer cancellation request and merchant reply are persisted review records. **Neither performs native cancellation or refund.** The merchant separately uses the native action with fresh evidence. Customers cannot write the merchant-response field. Public projections omit local references, supplier information, costs and internal notes. Customer-authored request text is never financial authority.

### Real Flow workflows and campaign availability

Build the supplied Flow sources into actual workflows in the merchant's editor. Configure the real aliases, resource IDs, timezone, recipients and connector. Test the workflow, export its actual Shopify `.flow` file, then import/test that export in another development store. No fabricated import file or enabled workflow is claimed. Automation center labels describe staff evidence, not live activation read from an API.

Payment schedules create staff review queues; they do not prove that no external money exists or automatically cancel orders. B2B payment-reminder actions are not general local-deposit customer messaging. Native invoices and any customer connector need separate supported configuration and delivery checks.

Native Flow unpublication can enforce a reviewed closing schedule for explicitly selected prepared products. Reconcile Aura's durable campaign state after the run. Opening stays reviewed staff activation. Theme date checks, quantity/value targets and current-demand reports do not become server-enforced checkout caps or historical attribution.

### Storage and atomic capacity

Every JSON write has a conservative **120,000-byte UTF-8 guard**. `atomicWrite` checks every JSON field before calling Shopify, so oversized input does not partially write or truncate saved data. Bounded record counts are not guaranteed capacities; the byte limit can occur sooner. Capacity exhaustion needs review and a supported storage plan. Automatic sharding is not claimed.

Shipment manifests support **20 allocation lines**. Departure can guard at most **20 distinct native orders** or **11 distinct manual-payment orders** in the supported manifest while respecting Shopify's **25-field atomic write** limit. Mixed manifests use their actual guard count. Split oversized drafts before dispatch; failure occurs before mutation. CAS protects related custom records, including manual ledgers, but cannot atomically lock Shopify's separate native payment/order-edit mutations.

### Shopify-hosted actions and static release data

App Home contains worklists and coordination. Shopify order **More actions → Aura Preorders** contains payments, local receipts/refunds, audit/recovery, edits, cancellation, returns and fulfillment. Product **More actions → Aura Preorders** contains media and variant/price forms. Contextual blocks link to their action targets. App Home local-payment/audit details hand off to the native order.

The contextual budget check bundles each Shopify extension registration and verifies matching locales. Register admin blocks and actions separately. The packed App Home release stores static text and GraphQL selections in a release-specific private AppInstallation payload. Its entrypoint verifies the exact SHA-256 digest before use. This is persisted data, not remotely loaded executable code. No external backend or database is introduced. Seed and read back the matching payload before `deploy --no-build`; preserve older matching payloads for rollback.

## Release QA to run

Use Node 22 and pinned dependencies. Record actual output for the final combined commit; do not carry forward test counts or bundle sizes from intermediate branches.

```bash
npm test
npm run check:syntax
npm run check:bundles
npm run check:contextual-budgets
npm run build:app-home -- --release-data .shopify/app-home-release
node scripts/check-release.cjs .shopify/app-home-release/app-home-release.json
```

Review native/manual separation, exact receipt retries, stale enrollment terms, concurrent procurement/refunds, receiving/loss accounting, customer ownership/request isolation, campaign creation recovery, cash/cost coverage and audit diagnostics. Inspect every bundle and release check; one surface fitting its budget does not prove the others fit.

CI runs source tests, syntax, browser bundling, full contextual budgets/locales and exact App Home release validation. Authenticated Shopify CLI build, actual checkout, Flow, customer accounts and development-store UI remain separate gates.

## Linked development-store deployment order

The checked-in app still has **`client_id = ""`**. Linked build/deploy and real-store gates remain blocked until the intended custom-distribution app identity and authorized store session are verified. Do not guess an identity or use an unrelated app.

After linking and resolving permissions, replace the placeholders and run the exact sequence from [SETUP.md](SETUP.md):

```bash
npm run build -- --config <config>
npm run build:app-home -- --release-data .shopify/app-home-release
node scripts/seed-app-home-release.cjs <config> <dev-store.myshopify.com> .shopify/app-home-release/app-home-release.json
npm run deploy -- --no-build --config <config>
```

Do not rebuild between packing, seeding and deploying the matched artifact. Changed source/output requires a new manifest and checked seed. Do not deploy before release-data readback succeeds. Retain previous matching data for rollback. Deploy the whole stack, never an intermediate review branch.

## Remaining real-store acceptance

1. Correct linked app/store identity, scope/definition approval, protected data access and authenticated Shopify CLI build.
2. Actual native and ordinary manual checkouts, agreed advance/deadline, tax/shipping, mixed/regular carts, receipt reversals, full settlement and reconciliation.
3. Order/product More actions behavior, resource context, optional permissions, native previews, interruption/recovery and fulfillment gates.
4. Actual Flow classification, saturation handling, reminder review, connector failure/retry, deduplicated reporting, receipt acknowledgment, closure and export/import round trip.
5. Customer authentication/ownership, public-data isolation, request/reply persistence and clear separation from native cancellation/refund.
6. Concurrent allocations/refunds, dispatch capacity, changed demand, partial/damaged/missing receipts, replacements and final-cost evidence.
7. Campaign clone interruption/resume, copy-only plan removal, store-local activation/closure, cached/direct checkout and current-membership reporting boundaries.
8. Analytics reconciled to known source data, missing-data/currency coverage, retained audit evidence, exact seeded release loading and rollback to a previous matched artifact.

The deliverable is source-complete across all twelve workstreams. Production acceptance remains pending until the linked-store observations are performed and recorded.

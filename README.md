# Aura Preorders
A Shopify-native preorder application with campaigns, local-payment reconciliation, suppliers, purchase allocations, consolidated shipments, customer progress, contribution analytics, and audit/recovery. Shopify hosts the admin extensions and stores the application records; no standalone backend or external database is required.

Customers use either native `PRE_ORDER` selling plans with an eligible gateway, or ordinary manual-payment checkout with independently verified local receipts. Local deposits remain separate from Shopify's financial state until full settlement is reconciled. Staff use App Home for operations and **More actions → Aura Preorders** on native Shopify orders/products for the detailed action forms.

Read the [twelve-part release guide](docs/RELEASE_ROADMAP.md), [setup and acceptance instructions](docs/SETUP.md), and [Flow configuration](docs/FLOW.md) before activation. Review and merge PR01 through PR12 in order, then release the complete integration. The checked-in app has no linked client ID; source checks do not establish a deployed app, active workflow, or successful live checkout.

## Local checks

Use Node 22 and the pinned workspace dependencies. Run `npm test`, `npm run check:syntax`, `npm run check:bundles`, and `npm run check:contextual-budgets`. Build the versioned App Home release with `npm run build:app-home -- --release-data .shopify/app-home-release`, then verify it with `node scripts/check-release.cjs .shopify/app-home-release/app-home-release.json`.

The release guide describes the separate authenticated Shopify CLI build, release-data seeding, development-store acceptance, and deployment steps. Test the app, customer account extension, Flow recipes, and theme together before live publication.

# Aura Preorders

Shopify extension-only app for the Aura by Athina storefront. Native Preact/Polaris App Home; Shopify draft orders hold customer details and variant records, Shopify metaobjects store campaigns. No separate database or hosted admin server.

## Development
Install current Shopify CLI and dependencies, link the project to the merchant's custom-distribution app with `shopify app config link`, then `shopify app dev`. Run `npm test`. Use `shopify app deploy` only after the release gates in [docs/RELEASE.md](docs/RELEASE.md). Request access to protected customer data and necessary staff draft-order scopes. The client ID is intentionally blank until linking.

The initial release supports staff-assisted intake from the theme's Shopify contact notification, variant/campaign management, native tagged draft creation, verified manual deposits, a guarded deposit-only native draft-invoice path, expiry review and CSV export. No payment is collected by the theme. No automatic payment capture or external database. The actual guest self-service bridge, automated emails/deadline enforcement, Google Sheets automation and production gate require merchant setup and integration validation; see the runbook.

The upstream license is preserved. The FAQ and Sidekick demonstration are removed from the deployed app.

# Installation and acceptance

1. Use a Shopify Dev Dashboard app eligible for purchase options. Request purchase-option API access and protected customer/order access including read_all_orders. Public distribution requires app review. See https://shopify.dev/docs/apps/build/purchase-options/deferred.
2. Link and build using Shopify CLI. Deploy the matching theme; enable the new native preorder storefront setting in a development store first. No conversion of previous records.
3. Configure Shopify Flow using FLOW.md. Exclude dedicated orders from ready-stock apps, shipping, warehouse and loyalty workflows. No automatic fulfillment is added.
4. In Settings > Payments, select the actual Online Store publication and supported gateway. Development stores may publish test products; live approval is a merchant attestation of verified checkout, order classification, closure and balance collection. Changing settings resets approval. The app does not change gateways.
5. Create a campaign with dates and advance rate; create a dedicated draft product and edit it in Shopify's native editor. Add an image, physical variants and valid prices, assign campaign, then activate. The app creates /collections/aura-preorders, a real PRE_ORDER selling plan, requires that plan and publishes the product and campaign. Resolve any collection handle collision manually.
6. Verify cart totals, actual advance payment, native order and payment schedule, balance collection, status progression, cancellations, export receipt, mixed cart behavior and regular shopping. Collect the remaining balance from the actual Shopify order with the supported payment method; the app does not create invoices or charge cards.
7. Pause products in Shopify when a campaign closes. Theme rules are not server-side validation on non-Plus. Cached carts and direct checkout URLs can bypass theme checks; configure operational checks and scheduled unpublication before live activation. Ordinary automated collections must exclude aura-preorder-v2. Real products/orders remain visible in Shopify native admin and may affect Shopify reports.
8. Enable the storefront only after all checks pass. Eligible gateways: Shopify Payments, PayPal Express, Adyen on Shopify and eligible Stripe integrations. Local payment methods are not supported for native preorders. Do not enable with an incompatible gateway.

No migration, compatibility routes or automatic deletion of Shopify records.

## Native admin acceptance

- Create products and campaigns through the app's dedicated creation pages, then complete standard Shopify content in its native editor. Verify that only app-owned resources enter these lists.
- Verify native back navigation, field reset, asynchronous save, filter chips, sorting, payment and fulfillment badges, and mobile table layouts in a development store. Test refresh while records are already visible. Verify app permissions and protected customer data.
- Analytics reads every page for the applied UTC date range (maximum 366 days; bounded interactive cursor walk). A failed or oversized report is an error, not a partial total. Compare the result to tagged Shopify orders and validate currency separation.
- The new Settings pages link to actual Shopify surfaces; they do not install or enable workflows, activate payment providers, or verify gateway health. Local payment methods and a 24-hour unpaid deadline remain production blockers until a compatible, tested checkout and automation solution exists.
- Built for Shopify is a design/performance target, not a certification claim. Run the Shopify CLI build and development-store UI acceptance before deployment.

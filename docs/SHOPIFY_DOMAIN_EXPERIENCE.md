# Shopify domain-experience standard — Aura Preorders

Basis: official 2026-10 hosted App Home UI extension documentation and the previous read-only installed Admin tab audit. Native Shopify internal screens are not embeddable wholesale. Build only the domain-specific extensions and use native resource navigation or intents for the rest.

| Domain | Shopify reference | Implementation / ownership |
| --- | --- | --- |
| Preorder index | Orders / Drafts | Native table and views. Link actual customer. Request is the separate draft-backed preorder, never ordinary fulfillment. History accessible from preorder page; no extra history sidebar item. |
| Request detail | Order details | Real Shopify product thumbnail and link from the merchandise draft relation; original quoted price and quantity snapshot preserved. Native section actions, customer aside, More actions menu, timeline, native draft link. Small actions open a native modal, not another page. Old task routes remain valid. |
| Staff intake | Create draft order | Product/quantity table with native resource picker, actual customer link and hosted customer selection/creation/editor; guest delivery details in a modal; authoritative quote review in separate confirmation modal. The draft must be created by guarded preorder logic, not a normal unvalidated draft editor. |
| Campaigns | Collections / discount publishing | Validated app-owned campaign metaobject, date inputs, native radio choices, responsive limits and explicit publication controls. No merchant-write schema change: generic metaobject editing would bypass campaign and storefront synchronization validation. |
| Product and variant | Products / variants | Real product link is product identity; separate Manage preorder rules action. Native product and variant editors and context actions remain. Do not duplicate full catalog. |
| Collections | Collections | Existing Shopify collection More actions extension, no duplicated collection editor. |
| Payments | Draft invoices / order transactions | Real invoice and payment links; native order contextual block can reconcile only a verified linked, exact, on-time deposit. Manual receipts remain staff verified. Refund selector uses existing Shopify successful refund transactions; no refund is initiated from the selector. No ordinary merchandise payment or fulfillment actions. |
| Procurement | Purchase orders / inventory receiving | Quantities to order / receive, not payment-centric columns. Native purchase orders link for merchant reference; the preorder app continues separate supplier processing and does not fabricate Shopify purchase orders, fulfillment or stock movements. |
| Analytics | Shopify reports | Responsive KPI summary, date/coverage controls, campaign links. Recorded snapshots only; no false live metrics. |
| Settings | Shopify settings | Preorder-specific rules separate from actual Shopify payment, notification, checkout, customer account and theme pages. |
| History | Order timeline / archive | Durable private snapshot and unlinked claim handling, not a duplicate main navigation destination. |
| Interaction | Hosted Polaris | Native menus, section action slots, choice lists, modal slots, query containers, existing loading and cursor pagination. One page primary action. No CSS imitation or external UI framework. |

All financial mutations retain existing fresh-state verification and CAS safeguards. Dialogs reread the draft on open and reject changed records before writing. The native order block rechecks selected order identity before reconciliation. Customer-context lists revalidate actual linked customer ID. No scopes, inventory policy, gateway setup, customer data retention or production workflow changed.

References:
- https://shopify.dev/docs/api/app-home-ui-extension/latest/target-apis/utility-apis/intents-api
- https://shopify.dev/docs/api/app-home-ui-extension/latest/web-components/layout-and-structure/page
- https://shopify.dev/docs/api/app-home-ui-extension/latest/web-components/layout-and-structure/section
- https://shopify.dev/docs/api/app-home-ui-extension/latest/web-components/layout-and-structure/table
- https://shopify.dev/docs/api/app-home-ui-extension/latest/web-components/actions/menu
- https://shopify.dev/docs/api/app-home-ui-extension/latest/web-components/overlays/modal
- https://shopify.dev/docs/api/app-home-ui-extension/latest/web-components/forms/choice-list
- https://shopify.dev/docs/api/admin-extensions/latest

Acceptance: CLI build/deploy development app, pin contextual blocks, exercise actual resource pickers and intents; compare native Orders, Drafts, Products, Collections, Customers, Purchase orders, Settings on the same viewport. Test record switching, modal keyboard escape/focus and pending saves, refund selection, native reconciliation, campaign date/rules, customer scoped navigation, procurement partial coverage and native links. Browser read-only text is not evidence of pixel fidelity or animation performance.
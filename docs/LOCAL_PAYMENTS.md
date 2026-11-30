# Local payment workflow (PR02)

Aura supports bKash, Nagad, bank and cash **receipt reconciliation**, with no payment credentials, remote server or external database. Staff verify actual transfers in the provider/bank records. The ledger cannot collect, refund or verify funds by itself.

Shopify's native PRE_ORDER purchase option and an ordinary checkout with a manual payment method are different workflows. Native purchase options still require a supported gateway. Standard Shopify plans do not support supplying a partial amount to `orderCreateManualPayment`; Aura does not use that API to imitate a partial payment.

## Merchant setup

1. Configure the real manual payment method and customer-facing instructions in Shopify Settings → Payments. The ordinary checkout shows the full total. Explain the advance, remaining balance, deadline, refund and cancellation policy explicitly.
2. In Aura → Settings → Local payments, save the staff instructions, deadline and attestation **after** testing a real ordinary checkout, regular-stock orders, and mixed-cart behavior. This is a merchant attestation, not automated gateway discovery.
3. Create a dedicated draft preorder product. Choose local payment mode before creating any native selling plan, assign a campaign, then activate it. Native and local modes cannot be switched on a published product. Existing order terms never change.
4. Review the resulting unpaid Shopify order from the payment worklist. Aura checks every active line, complete pagination, payment state and consistent current product terms. The review displays the proposed advance and deadline. Staff must verify the actual ordinary manual method and customer agreement, add a confirmation note and confirm those terms before enrollment. Current catalog settings are not an immutable checkout snapshot; the ledger marks its terms as **merchant confirmed at enrollment**. Changes while the review is open require another review. Mixed, native-plan, already-paid, cancelled and unsupported test orders cannot create a new ledger. The advance applies to the complete order total, including tax and shipping, rounded to the currency's minor unit.
5. Record a receipt only after verifying it externally. Supply a transfer reference and explanation. The CAS write atomically reserves a per-method reference across the store and updates the order ledger. Reusing a reference for another order fails. Corrections are explicit refund entries, never deletion.
6. When the entire balance is received, record the full **manual** payment in the Shopify order. Reconcile it in Aura only when the native total, currency and payment status match the ledger. Aura does not add local and Shopify receipts together. New provider charges or mismatches require review.

## Guarantees and boundaries

- `$app.preorder_local_payments_v1` is private order data and is not customer-readable. Transfer references and staff notes are never published in customer progress.
- `aura-preorder-manual-v1` identifies enrolled local orders, alongside the normal Aura order tag. Tags alone are not receipt evidence. Line/variant/quantity/amount snapshots must match the current order before operations proceed.
- Operational advance verification can allow procurement. Actual shipping still requires Shopify's authoritative **PAID** status and zero native outstanding balance, plus receiving checks.
- Payment deadlines begin at Shopify order creation. The queue marks overdue advances for staff review. No automatic cancellation or background polling runs when App Home is closed.
- Standard-plan storefront rules do not enforce payment-method isolation or automatically split mixed carts. Acceptance must test the merchant's real theme and checkout. Aura refuses unsupported mixed orders.
- Staff instructions in Aura are not silently copied to Shopify checkout. Edit the customer-facing payment instructions in Shopify and verify them.
- Cross-system payment receipt and Shopify mutation are not a distributed transaction. If a native payment changes while staff are recording a ledger entry, the next fresh review detects the mismatch; do not fulfil until reconciled.
- A pending sale explicitly identified by Shopify as a manual gateway is an unconfirmed offline marker, not receipt evidence. Pending nonmanual transactions, ambiguous provider responses and successful native authorizations block local writes. Verify the actual gateway behavior in development-store acceptance.
- If the ledger write succeeds but tagging fails, review the order again and complete enrollment to repair its managed tags. This does not replace its terms or receipts. Repeating a transfer with the exact saved operation ID and fields confirms the existing record without creating a second receipt; a changed request with the same ID is rejected.

References: [manual payment mutation and Plus amount restriction](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/orderCreateManualPayment), [manual payment methods](https://help.shopify.com/en/manual/payments/manual-payments), [preorder requirements](https://help.shopify.com/en/manual/products/purchase-options/pre-orders).

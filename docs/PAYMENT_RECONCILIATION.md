# Reconciliation and expiry review (PR03)

The payment worklist reads current Shopify order state and the private local receipt ledger on demand. Its page-local states are Awaiting advance, Expiry review, Balance due, Ledger fully received, Needs reconciliation, Reconciled, Cancelled and Unreadable ledger. Pagination is explicit; counts are never presented as store-wide totals.

An expired deadline is a **review flag**. App Home cannot run while closed, and an unpaid Shopify status does not prove a local bank/mobile-wallet transfer did not arrive. Verify provider records and any receipt that is pending review before cancelling in Shopify. Aura does not automatically discard external money, refund funds or email customers.

Deadline extensions require a reason, a later ISO timestamp with timezone, and a fresh ledger revision. The old deadline remains in the audit events. A received advance stops the expiry flag. Refunds can make the advance due again. Changed line/quantity/total snapshots and unexpected native funds block operational processing.

References are reserved atomically across the installation per payment method, preventing the same transfer being entered against multiple orders. A receipt write and its reference reservation either both commit or both fail. The order's payment/edit/cancellation/return locks are checked before recording. Unknown Shopify outcomes require refresh and reconciliation; there is no blind retry of financial mutations.

Acceptance: test a paid advance, an expired unpaid order, a late transfer, an extended deadline, a duplicate transfer on a second order, a partial refund, a changed order, and a matching full manual Shopify settlement. Compare the provider's actual statement to the ledger and Shopify separately.

# Audit and recovery (PR11)

Each preorder links to a combined history of operational stages, receiving events, local receipts/refunds, deadline changes, reconciliation and native action attempt records. The source and recorded timestamp remain visible. A missing timestamp is shown as missing. Staff identity is not available through the current permission set, so Aura says “recorded merchant session” instead of attributing actions to an invented staff member.

Review notes are durable private installation records with compare-and-set protection and stable retry identifiers. Existing notes cannot be overwritten through the UI. History is bounded by each source's retention policy; the combined view is not represented as an immutable, comprehensive Shopify activity log.

The recovery view identifies unfinished payment, cancellation, return and item-edit attempts, unresolved export receipts and local-payment reconciliation. It links staff to the native Aura order action to inspect fresh Shopify evidence. It never clears an unknown transaction lock, repeats a charge/refund, or cancels a potentially paid order. Existing native action recovery remains the only mutation path for those attempts.

An on-demand JSON snapshot contains order/resource IDs and app-owned records only, without customer names, addresses or email. It **does contain private provider references and internal notes** and should be saved securely. Snapshot creation is read-only. There is deliberately no automatic restore of historical financial state over a current order: restore/recovery requires comparing current Shopify transactions and CAS revisions first.

Acceptance: force a transport failure after a native mutation, reopen the app, inspect the pending attempt, and reconcile the authoritative transaction/job before repeating any action. Test concurrent notes, stale note revisions and idempotent repeated note IDs. Test export receipt tokens and changed order revisions using the Flow pack.

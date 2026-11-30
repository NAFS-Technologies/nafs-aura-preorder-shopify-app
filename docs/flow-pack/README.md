# PR04 — Shopify Flow configuration pack

This pack contains tested JavaScript, matching Run code input queries and output schemas, and editor recipes. **No workflow has been installed, activated or tested in a merchant store by adding these files.** The Automation center records staff setup evidence separately from live Shopify state.

The scripts use synchronous ECMAScript 2020, accept all dates as input and make no network requests. Shopify Flow provides the background execution; App Home provides setup evidence and the local-payment review worklist. No external backend, database, custom Flow task or `write_automations` approval is required.

## Install and verify in the editor

1. Install Shopify Flow and create the workflow in the intended store. Start with a development store. Confirm that the desired native actions and any Google Sheets connector are available to that store and staff member.
2. For a Run code step, copy the matching `.input.graphql`, `.output.graphql` and `.mjs` contents into its Input, Output and Code fields. The input query addresses the **Flow environment**, not the Admin API. It deliberately has no `nodes`, `edges` or pagination arguments.
3. Register the metafield aliases below in a preceding action such as **Log output**, using **Add variable**. Flow cannot create a metafield alias inside Run code. Use the exact alias from your editor in the input query. If the editor generates a different name, change the query and corresponding JavaScript property together, then rerun the tests in the editor. Remove any diagnostic logging of complete resource records before activation.
4. Select downstream variables through Flow's picker. Repeated Get data and Run code actions receive different environment names; the supplied inputs assume the first instance. Do not copy a loop variable name from a different workflow.
5. Test the failure and retry scenarios below, inspect the actual run history and record the workflow/run reference in Aura's Automation center. Configuration changes invalidate the recorded evidence. Check actual activation in Shopify Flow.
6. Export the tested workflow from Flow. Test importing that export into a second development store, reconnect its connector and replace store-specific IDs, schedules and recipients. Commit that **actual exported** `.flow` file only after this round trip. This pack intentionally does not fabricate Shopify's export checksum or task metadata.

| Workflow | Resource namespace/key | Alias used by the supplied input |
| --- | --- | --- |
| Classification | Product `custom.aura_preorder_v2` | `auraPreorderV2` |
| Export | Order `custom.aura_preorder_export_queue_v2` | `exportQueue` |
| Export | Order `custom.aura_preorder_export_receipt_v2` | `exportReceipt` |

Create merchant-readable JSON metafield definitions for those shared fields if the store has not already done so. Private AppInstallation setup records are not Flow input. Aura's local ledger is app-owned; literal `$app` in another app's request does not identify Aura. The review recipe intentionally does not require Flow to read or alter that ledger.

## 1. Order classification

Use **Order created → Log output / metafield alias registration → Run code** with the `classify-order` files. The code requires a dedicated product tag and an exact Aura native plan signature for native classification. Ordinary manual checkout requires explicit product `paymentMode: "manual"` and no selling plan. Missing or malformed dedicated-product configuration routes to review.

Connect these independent conditions to **Add order tags** using the original trigger order:

| Output condition | Tag/action |
| --- | --- |
| `nativeOrder` | Add `aura-preorder-order-v2`. |
| `manualOrder` | Add `aura-preorder-manual-candidate-v1` for staff enrollment. |
| `mixed` | Add `aura-preorder-mixed`; exclude from preorder-only downstream operations. |
| `needsReview` | Add `aura-preorder-classification-review-v1`; optionally notify a fixed internal address. |

The manual candidate tag is deliberately different from the managed `aura-preorder-manual-v1` tag. Staff enroll the ordinary order through Aura after verifying all active lines, the manual payment method and the absence of pending/native successful transactions. Enrollment creates the immutable terms and line snapshot before adding managed tags. **Do not add the managed manual tag or create a local ledger in Flow.** Product data at workflow time is classification evidence, not a historical payment contract.

Add the same eligibility/exclusion checks to fulfillment, loyalty and ready-stock workflows. Order-created workflows can race one another; later tagging does not prevent an earlier unrelated workflow from processing an order.

## 2. Scheduled payment reminders and expiry review

Use **Scheduled time → Get order data → Run code → conditions → For each** with the `payment-review` files. Confirm the store timezone in the scheduler. Start with a daily staff review; Shopify allows schedule intervals no shorter than ten minutes.

Get up to 100 open managed orders with this search, verified in the store's query preview:

```text
status:open AND (tag:aura-preorder-order-v2 OR tag:aura-preorder-manual-v1)
```

If `saturated` is true, stop the branch and notify staff that the query may be truncated. Divide the query into explicit, non-overlapping `created_at` ranges and keep coverage recorded, or use Aura's paginated worklist. A result count of 100 never establishes complete coverage. Do not rely on a rolling date window that silently loses old unpaid orders.

For an unsaturated batch, loop over the original `getOrderData` list. Compare its current order ID to the returned `reviewIds` and `reminderIds` with a dynamic list condition. Use the original Order resource for native tag actions:

- `reviewIds`: add `aura-preorder-expiry-review-v1`.
- `reminderIds`: add `aura-preorder-reminder-review-v1`.
- Optionally send one fixed-recipient internal summary after the loop. The schedule determines that staff summary's frequency.

The native branch considers incomplete payment schedules, amounts due now, and schedules due in the next 24 hours. Completed schedules, paid/refunded/voided orders, cancelled orders, mixed orders and test orders are excluded. Missing schedule data goes to review.

The manual branch uses **24 hours since creation only as an attention threshold**. It does not know the persisted ledger deadline, extensions, external pending transfers or unrecorded receipts. Aura's worklist reads the current ledger and native payment summary; the order page rechecks the full order before a financial action. A review tag is never cancellation permission. This pack contains no cancellation mutation, no auto-mark-paid action and no automatic customer message.

### Customer reminder delivery

Shopify's **Send payment reminder** Flow action is for B2B payment schedules. **Send order invoice** requires payment terms. **Send internal email** uses fixed staff recipients. They do not constitute a general local-deposit customer reminder service. After staff check receipt/provider state, use the supported native invoice action for an eligible order or configure a customer messaging connector with its own authorization, delivery and duplicate-send checks. Test the actual connector before recording successful delivery evidence.

## 3. Selected-order export and receipts

Connect Google Sheets. Aura queues an immutable order snapshot, then adds `aura-preorder-export-v2`. Use a scheduled workflow with **Get order data** query:

```text
tag:aura-preorder-export-v2
```

Start with a maximum of **10 orders**, oldest first. This is a drain queue: successfully acknowledged orders have their export tag removed so the next run can process the remaining orders. Register the two order metafield aliases, then run `export-batch` **before any For each branch**. Shopify does not permit Run code, Wait or Get data inside a loop's repeat branch.

The code validates each snapshot, order identity, line identity, revision, token and row types. A bad record aborts the batch without producing acknowledgments. The code also escapes potential spreadsheet formulas and conservatively bounds its output below Flow's 50 KB limit. Reduce the Get data batch if it is too large. If one complete order still exceeds the bound, use Aura's reviewed manual export for that order; do not split its receipt across untracked partial workflows.

Wire the steps sequentially:

1. **For each `runCode.rows`**: append its fields to the raw sheet, including `token` and `deduplicationKey`. Select each scalar through the editor picker. The key is `orderId|lineKey|token`.
2. On **After last item**, **For each `runCode.receipts`**: use **Send Admin API request**, select `metafieldsSet`, and write the current receipt's `receiptJson` to the current `orderId`, namespace `custom`, key `aura_preorder_export_receipt_v2`, type `json`. Insert the JSON string using Flow's `json` Liquid filter so it stays correctly escaped.
3. Only after the receipt action succeeds, remove `aura-preorder-export-v2` from that same order using `tagsRemove` through Send Admin API request. Select the current receipt's `orderId`; never use the last order from an unrelated loop.
4. Separately loop `runCode.alreadyAcknowledged` and remove the export tag for those IDs without appending any rows. These orders already have a matching receipt token.

Check every mutation result in the actual Flow run. A connector or metafield error must stop the acknowledgment path. Do not remove a tag merely because the append action started. Flow uses its own Admin API version; verify that `metafieldsSet` and `tagsRemove` are available in that editor before activation.

Appending to Sheets is **at least once**. A partial connector success followed by retry can duplicate rows. The reporting table must deduplicate `deduplicationKey`, and acceptance must demonstrate that behavior; a raw append table is not an exactly-once ledger. Do not include customer addresses, phone numbers or emails in this export. Do not run overlapping exporter schedules; if a run exceeds its interval, pause and reconcile before resuming. Aura prevents replacement of an unacknowledged queued snapshot, but mutations by other tools still require operational review.

## 4. Campaign closure and opening

Use Shopify's **Schedule products to be removed from Online Store at the specified date and time** template or its native equivalent: **Scheduled time → Get product data → For each → Unpublish product**. Choose the exact prepared products by ID or a reviewed per-campaign tag, and the actual publication. Never use the broad `aura-preorder-v2` tag as a substitute for a single campaign's membership.

Aura's closing calendar date is inclusive. Schedule closure at the start of the following day in the verified store timezone, accounting for each product's narrower overrides. Recheck the schedule after changing campaign dates, membership, timezone or publication. Detect a full Get data batch and partition it; do not silently leave later products published. Test normal storefront purchase, a cached cart and a direct checkout attempt after unpublication.

This native action changes Shopify publication, not Aura's campaign metadata. After checking the run, complete the app's Close campaign operation to reconcile its durable closing/closed state and retry any partial failure. Maintain a staff fallback for a failed scheduled run.

**Opening remains a reviewed staff activation.** The app currently creates and checks the selling plan, media, variants, campaign membership and effective terms during activation inside the configured window. A draft product is not proof that those checks have run. A generic Flow publish action must not activate an unprepared draft. Automatic opening needs an explicit, verified preparation contract before it can be added safely.

## Required editor acceptance

| Scenario | Expected result |
| --- | --- |
| Ordinary/native/manual/mixed/test checkout | Correct classification; manual remains a candidate until enrollment; ordinary orders never receive managed native tags. |
| Missing alias or malformed JSON | Failed or review-required run; no ledger write, payment or cancellation. |
| Native due date immediately before/at deadline | Reminder review before deadline; payment review at deadline. |
| Local receipt awaiting reconciliation | Staff review; no assumption that Shopify unpaid means money was not received. |
| Exactly 100 payment-query results | Coverage warning; no claim that every open order was examined. |
| Partial export append failure | No receipt; retry allowed; reporting deduplicates by the stable key. |
| Matching export receipt | No repeated append; tag cleanup only. |
| Oversized or invalid export snapshot | No acknowledgment; smaller batch or reviewed manual fallback. |
| Campaign membership/date change | Rechecked schedule and all intended publications; no unrelated products changed. |
| Export/import into second development store | Replace IDs, aliases, recipients and connector configuration; successful verified run. |

Local tests: `node --test tests/flow-pack.test.mjs tests/automation.test.mjs tests/acceptance.test.mjs`. These test deterministic script behavior and app evidence guards. They do not validate a particular store's Flow environment, connector account, active schedule or import file.

## Automation center integration

Route `/settings/automations` to `AutomationCenterV2` from `extensions/app-home/src/pages/AutomationCenter.jsx`. Keep `/settings/acceptance` routed to `AcceptanceV2` and `/payments` to the payment worklist. Setup records use private AppInstallation key `aura_preorders.automation_setup_v1`, with compare-and-set writes, explicit attestation, reference and observation. They display **Configured by staff**, **Run checked by staff**, **Disabled by staff** or **Recheck required**; none implies that the app read live workflow activation.

## Official references

- [Run code environment, aliases and limits](https://help.shopify.com/en/manual/shopify-flow/reference/actions/run-code)
- [For each restrictions and native templates](https://help.shopify.com/en/manual/shopify-flow/reference/actions/for-each)
- [Flow metafield aliases](https://help.shopify.com/en/manual/shopify-flow/getting-started/concepts/metafields)
- [Scheduled time, timezone and scheduledAt](https://help.shopify.com/en/manual/shopify-flow/reference/triggers/scheduled-time)
- [Get order data and bounded results](https://help.shopify.com/en/manual/shopify-flow/reference/actions/get-order-data)
- [Send Admin API request and JSON escaping](https://help.shopify.com/en/manual/shopify-flow/reference/actions/send-admin-api-request)
- [Unpublish product and scheduling template](https://help.shopify.com/en/manual/shopify-flow/reference/actions/unpublish-product)
- [Create and test actual Flow exports](https://shopify.dev/docs/apps/build/flow/templates/create-a-template)
- [Payment and hosting boundaries](../PLATFORM_CAPABILITIES.md)

Documentation reviewed on 30 November 2026. Flow availability and its own API version must still be checked in the intended store.

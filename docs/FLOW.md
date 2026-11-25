# Native Shopify Flow

## Classify native orders
Create an Order created workflow. Identify line items with product tag aura-preorder-v2 AND native selling plan name beginning "Aura Preorder · " and ending "% advance". If at least one matches, add order tag aura-preorder-order-v2. If some lines do not match, also add aura-preorder-mixed and route for manual review; never automatically fulfill it. Test ordinary, preorder, mixed and test-payment orders. Add the same eligibility test before external fulfillment/loyalty automation to prevent races with order tagging.

## Export selected orders
Connect the Google Sheets Flow connector. Create JSON order metafield definitions custom.aura_preorder_export_queue_v2 and custom.aura_preorder_export_receipt_v2. The app writes an immutable snapshot then adds aura-preorder-export-v2. Use a Scheduled time workflow with Get order data filtering tag:aura-preorder-export-v2. Process orders sequentially. Read the queue JSON (token, revision, summary, rows). For each row append columns plus token to the selected sheet. Deduplicate retries by orderId + lineKey + token in the reporting tab; append is not exactly-once. After all rows succeed, write JSON receipt {"token":"<same queue token>"} to custom.aura_preorder_export_receipt_v2, then remove the export tag. Never acknowledge a connector failure. If receipt already matches, skip appending and remove the tag. Test partial failures and retry. No customer addresses or contact details are exported.

Configure and test in the actual Flow editor. There is no HTTP action, private proxy or custom backend. The app displays Queued until matching receipt exists, and Update required if the order changes.

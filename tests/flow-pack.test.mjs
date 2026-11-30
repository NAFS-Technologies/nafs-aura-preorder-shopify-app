import test from 'node:test';
import assert from 'node:assert/strict';
import classify from '../docs/flow-pack/classify-order.mjs';
import review from '../docs/flow-pack/payment-review.mjs';
import exportBatch from '../docs/flow-pack/export-batch.mjs';
const id='gid://shopify/Order/1',nativeTag='aura-preorder-order-v2',manualTag='aura-preorder-manual-v1';
const native={quantity:1,currentQuantity:1,product:{tags:['aura-preorder-v2']},sellingPlan:{name:'Aura Preorder · 50% advance',sellingPlanId:'gid://shopify/SellingPlan/1'}};
const manual={quantity:1,currentQuantity:1,product:{tags:['aura-preorder-v2'],auraPreorderV2:{value:'{"version":2,"paymentMode":"manual"}'}}};
const ordinary={quantity:1,currentQuantity:1,product:{tags:[]}};
test('classification uses strict native plan proof or explicit manual product configuration',()=>{
 assert.equal(classify({order:{lineItems:[native]}}).classification,'Native preorder');
 assert.equal(classify({order:{lineItems:[manual]}}).classification,'Manual preorder');
 assert.equal(classify({order:{lineItems:[ordinary]}}).classification,'Ordinary order');
 assert.equal(classify({order:{lineItems:[{...native,sellingPlan:{...native.sellingPlan,name:'Aura Preorder · 100% advance'}}]}}).needsReview,true);
 assert.equal(classify({order:{lineItems:[{...native,product:null}]}}).needsReview,true);
 assert.equal(classify({order:{lineItems:[{...manual,product:{tags:['aura-preorder-v2'],auraPreorderV2:{value:'bad'}}}]}}).needsReview,true);
});
test('mixed, malformed and test orders cannot appear clean',()=>{
 for(const lines of [[native,ordinary],[native,manual],[manual,ordinary]])assert.equal(classify({order:{lineItems:lines}}).mixed,true);
 assert.equal(classify({order:{lineItems:[native],test:true}}).needsReview,true);
 assert.equal(classify({order:{lineItems:[native],cancelledAt:'2026-11-30'}}).nativeOrder,false);
 assert.throws(()=>classify({order:{}}));
});
const dueOrder={id,tags:[nativeTag],createdAt:'2026-11-28T00:00:00Z',displayFinancialStatus:'PARTIALLY_PAID',paymentTerms:{paymentSchedules:[{dueAt:'2026-12-01T00:00:00Z',completedAt:null}]}};
test('scheduled review uses the supplied timestamp and never supplies cancellation instructions',()=>{
 const before=review({scheduledAt:'2026-11-30T12:00:00Z',getOrderData:[dueOrder]});assert.deepEqual(before.reminderIds,[id]);assert.deepEqual(before.reviewIds,[]);
 const after=review({scheduledAt:'2026-12-01T00:00:00Z',getOrderData:[dueOrder]});assert.deepEqual(after.reviewIds,[id]);assert.deepEqual(after.reminderIds,[]);
 assert.deepEqual(Object.keys(after).sort(),['reminderIds','reviewIds','saturated','scannedCount']);
 for(const patch of [{test:true},{cancelledAt:'2026-11-30'},{displayFinancialStatus:'PAID'},{tags:[nativeTag,'aura-preorder-mixed']}])assert.deepEqual(review({scheduledAt:'2026-12-02T00:00:00Z',getOrderData:[{...dueOrder,...patch}]}).reviewIds,[]);
});
test('manual order age creates only a provider review candidate; missing schedules are also review',()=>{
 const result=review({scheduledAt:'2026-11-30T00:00:00Z',getOrderData:[{...dueOrder,tags:[manualTag],paymentTerms:null}]});assert.deepEqual(result.reviewIds,[id]);
 assert.deepEqual(review({scheduledAt:'2026-11-30T00:00:00Z',getOrderData:[{...dueOrder,paymentTerms:null}]}).reviewIds,[id]);
 assert.throws(()=>review({scheduledAt:'not-a-date',getOrderData:[]}));
 assert.equal(review({scheduledAt:'2026-12-02T00:00:00Z',getOrderData:Array.from({length:100},(_,i)=>({...dueOrder,id:'gid://shopify/Order/'+(i+1)}))}).saturated,true);
});
const token='a'.repeat(32),revision='snapshot1';
const row={order:'#1001',orderId:id,lineKey:'gid://shopify/LineItem/1',revision,status:'Confirmed',vendor:'Maker',sku:'D1',product:'Dress',variant:'M',quantity:1,currency:'BDT',unitPrice:'100.00',lineTotal:'100.00',advanceReceived:'50.00',balance:'50.00',createdAt:'2026-11-30T00:00:00Z'};
const queued=(patch={})=>({id,tags:['aura-preorder-export-v2'],exportQueue:{value:JSON.stringify({version:2,token,revision,rows:[row]})},...patch});
test('export flattens rows and separate receipts, with stable retry deduplication keys',()=>{
 const result=exportBatch({getOrderData:[queued()]});assert.equal(result.rows.length,1);assert.equal(result.receipts.length,1);
 assert.equal(result.rows[0].deduplicationKey,id+'|'+row.lineKey+'|'+token);
 assert.equal(JSON.parse(result.receipts[0].receiptJson).token,token);
 const done=exportBatch({getOrderData:[queued({exportReceipt:{value:JSON.stringify({token})}})]});assert.equal(done.rows.length,0);assert.equal(done.receipts.length,0);assert.deepEqual(done.alreadyAcknowledged,[id]);
});
test('invalid, duplicate and oversized export snapshots cannot produce an acknowledgement',()=>{
 for(const rows of [[{...row,revision:'changed'}],[row,row],[{...row,quantity:-1}],[{...row,product:'x'.repeat(17000)}]])assert.throws(()=>exportBatch({getOrderData:[queued({exportQueue:{value:JSON.stringify({version:2,token,revision,rows})}})]}));
 assert.throws(()=>exportBatch({getOrderData:[queued({exportReceipt:{value:'broken'}})]}));
 assert.throws(()=>exportBatch({getOrderData:[queued({test:true})]}));
 assert.throws(()=>exportBatch({getOrderData:[queued(),queued()]}));
});
test('spreadsheet formulas are escaped in the export code even for legacy queues',()=>{
 const q=queued({exportQueue:{value:JSON.stringify({version:2,token,revision,rows:[{...row,product:'=IMPORTDATA("bad")',vendor:'\tformula'}]})}}),result=exportBatch({getOrderData:[q]});
 assert.ok(result.rows[0].product.startsWith("'="));assert.ok(result.rows[0].vendor.startsWith("'\t"));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {applyOperation,eligibleForReceiving,receivingLines,groupProcurement,purchaseCsv,saveOperation,operationsState} from '../shared/models/operations.mjs';
import {normalizeView,orderViewHref,changeView} from '../shared/models/worklists.mjs';
import {effectiveProductTerms,effectiveProductWindow,PRODUCT_TAG,ORDER_TAG,updateProductTerms,closeCampaign,updateOrderNote,updateOrderTag} from '../shared/models/store-v2.mjs';
import {orderQuery} from '../shared/models/native-report.mjs';
const money=amount=>({shopMoney:{amount:String(amount),currencyCode:'BDT'}});
const record=(patch={})=>({id:'gid://shopify/Order/1',name:'#1001',createdAt:'2026-11-26T00:00:00Z',tags:[ORDER_TAG],test:false,cancelledAt:null,displayFinancialStatus:'PARTIALLY_PAID',paymentTerms:{id:'gid://shopify/PaymentTerms/1'},totalPriceSet:money('100.00'),currentTotalPriceSet:money('100.00'),netPaymentSet:money('50.00'),totalOutstandingSet:money('50.00'),lineItems:{nodes:[{id:'gid://shopify/LineItem/1',title:'Dress',sku:'D-1',quantity:2,currentQuantity:2,product:{tags:[PRODUCT_TAG]},variant:{id:'gid://shopify/ProductVariant/1'},sellingPlan:{sellingPlanId:'gid://shopify/SellingPlan/1',name:'Aura Preorder · 50% advance'},originalUnitPriceSet:money('50.00'),discountedTotalSet:money('100.00')}],pageInfo:{hasNextPage:false}},...patch});
const at='2026-11-29T00:00:00Z',lineId='gid://shopify/LineItem/1',receive=(quantity,note='')=>({kind:'receive',lineId,quantity,note});
const withOps=(order,operations)=>({...order,operations:{value:JSON.stringify(operations),compareDigest:'digest'}});
test('receipts are absolute, idempotent, bounded and correction requires a note',()=>{
 const o=record(),state=applyOperation(o,receive(1),at),saved=withOps(o,state);
 assert.equal(receivingLines(saved)[0].outstanding,1);
 assert.equal(state.snapshot.lines[0].advanceRate,50);
 assert.deepEqual(applyOperation(saved,receive(1),at),state);
 assert.throws(()=>applyOperation(saved,receive(3),at),/exceeds/);
 assert.throws(()=>applyOperation(saved,receive(0),at),/note/);
 assert.equal(applyOperation(saved,receive(0,'Stock correction'),at).receipts.length,0);
 assert.throws(()=>applyOperation(record({netPaymentSet:money('0.00'),displayFinancialStatus:'PENDING'}),receive(1),at),/verified/);
});
test('development test receipts are recorded on order detail and excluded from procurement',()=>{
 const order=record({test:true,developmentStore:true});
 const options={allowDevelopmentTest:true};
 assert.equal(eligibleForReceiving(order,options),true);
 assert.equal(eligibleForReceiving(order),false);
 assert.equal(eligibleForReceiving({...order,developmentStore:false},options),false);
 const receipt=applyOperation(order,receive(1),at);
 assert.equal(receipt.receipts[0].quantity,1);
 assert.deepEqual(groupProcurement([withOps(order,receipt)]).groups,[]);
 assert.throws(()=>applyOperation(order,{kind:'note',note:'Test note'},at),/Test/);
 assert.throws(()=>applyOperation({...order,developmentStore:false},receive(1),at),/Test/);
});
test('issues can be opened and resolved without changing financial status',()=>{
 const o=record(),state=applyOperation(o,{kind:'issue',id:'issue-1234',type:'Damage',note:'Torn'},at);
 assert.equal(state.issues[0].status,'Open');
 assert.throws(()=>applyOperation(withOps(o,state),{kind:'resolve',id:'issue-1234'},at),/resolution/);
 const next=applyOperation(withOps(o,state),{kind:'resolve',id:'issue-1234',note:'Replacement received'},at);
 assert.equal(next.issues[0].status,'Resolved');
 assert.equal(o.displayFinancialStatus,'PARTIALLY_PAID');
 assert.throws(()=>applyOperation(record({test:true}),{kind:'note',note:'x'},at),/Test/);
});
test('procurement aggregates by variant, excludes cancellation, never nets over receipts against shortages',()=>{
 const a=withOps(record(),applyOperation(record(),receive(1),at));
 const b=record({id:'gid://shopify/Order/2',name:'#1002'});
 const result=groupProcurement([a,b,record({cancelledAt:at})]);
 assert.equal(result.groups[0].required,4);assert.equal(result.groups[0].received,1);assert.equal(result.groups[0].outstanding,3);
 assert.match(purchaseCsv([{...result.groups[0],sku:'=HYPERLINK()'}]),/'=HYPERLINK/);
});
test('stale order digest prevents operations writes',async()=>{
 const o=withOps(record(),operationsState(record()));let writes=0;
 const api=async q=>{if(q.includes('query NativePreorder'))return {order:o};writes++;throw Error('unexpected');};
 await assert.rejects(()=>saveOperation(o.id,receive(1),null,api),/changed elsewhere/);assert.equal(writes,0);
});
test('saved views normalize untrusted URL fields and never introduce unrestricted queries',()=>{
 assert.deepEqual(normalizeView({status:'invalid',sort:'invalid',payment:'invalid'}),normalizeView());
 assert.equal(orderViewHref({status:'Open issues',query:'A & B'}),'/?query=A%20%26%20B&status=Open%20issues');
});
test('order views compose Shopify fulfillment, payment, status and order date filters',()=>{
 const view=normalizeView({fulfillment:'needs_fulfillment',payment:'unpaid',recordStatus:'open',from:'2026-11-01',to:'2026-11-30'});
 assert.match(orderViewHref(view),/recordStatus=open/);
 const {q}=orderQuery(ORDER_TAG,{...view,sort:'CREATED_AT'});
 assert.match(q,/\(financial_status:authorized OR financial_status:pending OR financial_status:partially_paid\)/);
 assert.match(q,/\(fulfillment_status:unfulfilled OR fulfillment_status:partial\)/);
 assert.match(q,/status:open created_at:>='2026-11-01/);
 assert.equal(normalizeView({from:'2026-11-31',to:'2026-12-01'}).from,'');
 assert.throws(()=>orderQuery(ORDER_TAG,{fulfillment:'fulfilled OR tag:anything'}),/Unsupported/);
});
test('order metadata targets preorder-only records and preserves unrelated tags',async()=>{
 const order=record({note:'Previous note',tags:[ORDER_TAG,'Gift wrap']});
 const writes=[];
 const api=async(query,variables)=>{
  if(query.startsWith('query'))return {order};
  const operation=query.includes('orderUpdate')?'orderUpdate':query.includes('tagsAdd')?'tagsAdd':'tagsRemove';
  writes.push([operation,variables]);
  return {[operation]:{userErrors:[]}};
 };
 await assert.rejects(()=>updateOrderNote(order.id,'Next note','Stale note',api),/changed elsewhere/);
 await assert.rejects(()=>updateOrderTag(order.id,ORDER_TAG.toUpperCase(),'remove',api),/managed by the app/);
 await updateOrderNote(order.id,'Next note','Previous note',api);
 await updateOrderTag(order.id,'Priority','add',api);
 await updateOrderTag(order.id,'gift wrap','remove',api);
 await updateOrderTag(order.id,'gift wrap','add',api);
 await assert.rejects(()=>updateOrderNote(order.id,'Next note','Previous note',async()=>({order:record({tags:[]})})),/classification/);
 assert.deepEqual(writes,[
  ['orderUpdate',{input:{id:order.id,note:'Next note'}}],
  ['tagsAdd',{id:order.id,tags:['Priority']}],
  ['tagsRemove',{id:order.id,tags:['Gift wrap']}]
 ]);
});
test('saved views use compare-and-set and cannot overwrite an existing named view',async()=>{
 const api=async q=>{if(q.includes('PrivateState'))return {currentAppInstallation:{id:'gid://shopify/AppInstallation/1',f0:{value:JSON.stringify({version:1,views:[{name:'Urgent',filters:{}}]}),compareDigest:'x'}}};throw Error('unexpected write');};
 await assert.rejects(()=>changeView({kind:'save',name:'urgent',filters:{}},'x',api),/already exists/);
 await assert.rejects(()=>changeView({kind:'remove',name:'Urgent'},'old',api),/changed elsewhere/);
});
test('product-specific overrides inherit campaign defaults and reject invalid percentages',()=>{
 assert.deepEqual(effectiveProductTerms({}, {rate:40,arrival:'December'}),{rate:40,arrival:'December'});
 assert.deepEqual(effectiveProductTerms({overrides:{rate:25,arrival:'January'}},{rate:40,arrival:'December'}),{rate:25,arrival:'January'});
 assert.throws(()=>effectiveProductTerms({overrides:{rate:100}},{rate:40}),/integer/);
});

test('product-specific dates narrow the campaign and cannot extend it',()=>{const c={opens:'2026-11-01',closes:'2026-11-30'};assert.deepEqual(effectiveProductWindow({overrides:{opens:'2026-11-05',closes:'2026-11-25'}},c),{opens:'2026-11-05',closes:'2026-11-25'});assert.throws(()=>effectiveProductWindow({overrides:{closes:'2026-12-01'}},c),/within/);});

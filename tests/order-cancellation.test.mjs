import './helpers/aura-locale.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {ORDER_TAG,PRODUCT_TAG} from '../shared/models/store-v2.mjs';
import {
 cancellationJobQuery,cancellationSnapshotQuery,cancelPreorder,readCancellation,requestCancellationMutation
} from '../shared/models/order-cancellation.mjs';

const id='gid://shopify/Order/1',jobId='gid://shopify/Job/test';
const money=amount=>({shopMoney:{amount,currencyCode:'USD'},presentmentMoney:{amount,currencyCode:'USD'}});
const count=count=>({count,precision:'EXACT'});
const auth={id:'gid://shopify/OrderTransaction/1',kind:'AUTHORIZATION',status:'SUCCESS',test:false,manualPaymentGateway:false};
const record=(patch={})=>({
 id,tags:[ORDER_TAG],test:false,cancelledAt:null,closedAt:null,displayFinancialStatus:'EXPIRED',
 displayFulfillmentStatus:'UNFULFILLED',returnStatus:'NO_RETURN',paymentTerms:{id:'gid://shopify/PaymentTerms/1'},
 updatedAt:'2026-12-01T00:00:00Z',presentmentCurrencyCode:'USD',restockable:true,canNotifyCustomer:true,refundable:false,
 totalPriceSet:money('100'),currentTotalPriceSet:money('100'),netPaymentSet:money('0'),
 totalOutstandingSet:money('100'),totalReceivedSet:money('0'),totalCapturableSet:money('0'),totalRefundedSet:money('0'),
 transactions:[auth],transactionsCount:count(1),fulfillmentsCount:count(0),
 lineItems:{nodes:[{id:'gid://shopify/LineItem/1',discountedTotalSet:money('100'),product:{id:'gid://shopify/Product/1',tags:[PRODUCT_TAG]},
  sellingPlan:{sellingPlanId:'gid://shopify/SellingPlan/1',name:'Aura Preorder · 50% advance'}}],pageInfo:{hasNextPage:false}},
 ...patch
});
const sale=(amount)=>({id:'gid://shopify/OrderTransaction/2',kind:'SALE',status:'SUCCESS',test:false,manualPaymentGateway:false,
 gateway:'shopify_payments',amountSet:money(amount)});
const paid=(amount='100')=>record({
 displayFinancialStatus:amount==='100'?'PAID':'PARTIALLY_PAID',refundable:true,
 netPaymentSet:money(amount),totalReceivedSet:money(amount),totalOutstandingSet:money(String(100-Number(amount))),
 transactions:[sale(amount)],suggestedRefund:{maximumRefundableSet:money(amount),suggestedTransactions:[{
  kind:'SUGGESTED_REFUND',gateway:'shopify_payments',maximumRefundableSet:money(amount),parentTransaction:{id:sale(amount).id}
 }]}
});
const permission={reason:'OTHER',restock:true,notifyCustomer:false};
const stateOf=async fixture=>(await readCancellation(id,fixture.api)).state;
const optionsFor=async fixture=>({...permission,snapshot:(await readCancellation(id,fixture.api)).quote?.snapshot});

function mock({order=record(),mutate,afterLock,expected={id,...permission,refund:false}}={}){
 let marker=null,digest=0,submissions=0;const installation={};
 let done=false,completedOrder=null;
 const api=async(query,variables)=>{
  if(query===cancellationSnapshotQuery){
   return {order,currentAppInstallation:{id:'gid://shopify/AppInstallation/1',request:marker,...installation}};
  }
  if(query===requestCancellationMutation){
   assert.deepEqual(variables,expected);
   assert.match(query,/originalPaymentMethodsRefund:\$refund/);
   submissions++;
   return {orderCancel:mutate?mutate():{job:{id:jobId,done:false},orderCancelUserErrors:[]}};
  }
  if(query===cancellationJobQuery){
   assert.deepEqual(variables,{id:jobId,orderId:id});
   return {job:{done,query:done?{order:completedOrder}:null}};
  }
  assert.match(query,/metafieldsSet/);
  const [write]=variables.input;
  assert.equal(write.compareDigest,marker?.compareDigest??null,'second writer must lose its stale reservation');
  assert.equal(write.key,'unpaid_cancel_1');
  marker={value:write.value,compareDigest:String(++digest)};
  if(afterLock&&JSON.parse(marker.value).status==='started')afterLock(order);
  return {metafieldsSet:{metafields:[marker],userErrors:[]}};
 };
 return {api,order,installation,submissions:()=>submissions,finish:(order=null)=>{done=true;completedOrder=order;}};
}

test('unpaid cancellation fails closed with nonterminal payments, incomplete evidence, and active operations',async()=>{
 const operations=value=>({value:JSON.stringify({version:1,receipts:[],issues:[],events:[],...value})});
 const patches=[
  {displayFinancialStatus:'PENDING'},{displayFinancialStatus:'PARTIALLY_PAID'},
  {totalReceivedSet:money('50')},{totalCapturableSet:money('50')},
  {transactions:[{kind:'CAPTURE',status:'PENDING'}]},{transactionsCount:count(2)},
  {transactions:[{kind:'SALE',status:'SUCCESS'}]},{fulfillmentsCount:count(1)},
  {operations:operations({issues:[{status:'Open'}]})},{operations:operations({receipts:[{quantity:1}]})},
  {test:true},{tags:[ORDER_TAG,'aura-preorder-mixed']}
 ];
 for(const patch of patches){
  const fixture=mock({order:record(patch)});
  assert.equal(await stateOf(fixture),'ineligible',JSON.stringify(patch));
  await assert.rejects(cancelPreorder(id,permission,fixture.api),/eligibility has changed/);
  assert.equal(fixture.submissions(),0);
 }
});

test('cancellation rechecks payment after reserving and refuses a newly paid order',async()=>{
 const fixture=mock({afterLock:order=>{Object.assign(order,paid());}});
 await assert.rejects(cancelPreorder(id,await optionsFor(fixture),fixture.api),/status changed/);
 assert.equal(await stateOf(fixture),'eligible');
 assert.equal(fixture.submissions(),0);
});

test('durable cancellation reservation permits one request across two callers',async()=>{
 const fixture=mock();
 assert.equal(await stateOf(fixture),'eligible');
 const options=await optionsFor(fixture);
 const results=await Promise.allSettled([cancelPreorder(id,options,fixture.api),cancelPreorder(id,options,fixture.api)]);
 assert.deepEqual(results.filter(result=>result.status==='fulfilled').map(result=>result.value),['submitted']);
 assert.equal(fixture.submissions(),1);
 assert.equal(await stateOf(fixture),'submitted');
 fixture.finish();
 assert.equal(await stateOf(fixture),'review');
 fixture.finish({id,cancelledAt:'2026-11-30T00:00:00Z'});
 assert.equal(await stateOf(fixture),'cancelled');
 fixture.order.cancelledAt='2026-11-30T00:00:00Z';
 assert.equal(await stateOf(fixture),'cancelled');
});

test('unknown Shopify outcome stays locked while explicit rejection allows a corrected attempt',async()=>{
 const uncertain=mock({mutate:()=>{throw Error('Network disconnected');}});
 const options=await optionsFor(uncertain);
 assert.equal(await cancelPreorder(id,options,uncertain.api),'unconfirmed');
 assert.equal(await stateOf(uncertain),'unconfirmed');
 await assert.rejects(cancelPreorder(id,options,uncertain.api),/already been requested/);
 assert.equal(uncertain.submissions(),1);

 const rejected=mock({mutate:()=>({job:null,orderCancelUserErrors:[{message:'Order is locked'}]})});
 await assert.rejects(cancelPreorder(id,await optionsFor(rejected),rejected.api),/Order is locked/);
 assert.equal(await stateOf(rejected),'eligible');
});

test('paid and settled deposit cancellations refund original methods and honor merchant choices',async()=>{
 for(const amount of ['100','50']){
  const choice={reason:'CUSTOMER',restock:false,notifyCustomer:true};
  const fixture=mock({order:paid(amount),expected:{id,...choice,refund:true}});
  const {quote}=await readCancellation(id,fixture.api);
  assert.equal(quote.kind,'refund');
  assert.equal(quote.amount,Number(amount)*100);
  assert.equal(await cancelPreorder(id,{snapshot:quote.snapshot,...choice},fixture.api),'submitted');
  assert.equal(fixture.submissions(),1);
 }
});

test('authorized cancellation previews hold release and guards against a concurrent payment action',async()=>{
 const authorized=record({displayFinancialStatus:'AUTHORIZED',totalCapturableSet:money('50'),
  transactions:[{...auth,totalUnsettledSet:money('50')}]});
 const held=mock({order:structuredClone(authorized),expected:{id,...permission,refund:true}});
 const {quote}=await readCancellation(id,held.api);
 assert.equal(quote.kind,'void');
 assert.equal(quote.amount,5000);
 assert.equal(await cancelPreorder(id,{snapshot:quote.snapshot,...permission},held.api),'submitted');

 const conflicted=mock({order:authorized,afterLock:order=>{order.paymentAction={value:'{"status":"pending"}'};}});
 await assert.rejects(cancelPreorder(id,await optionsFor(conflicted),conflicted.api),/status changed/);
 assert.equal(await stateOf(conflicted),'ineligible');
 assert.equal(conflicted.submissions(),0);
});

test('refund-related cancellation rejects missing, manual, or partially reversed payment evidence',async()=>{
 const withoutQuote=paid();
 delete withoutQuote.suggestedRefund;
 const manual=paid();manual.transactions[0].manualPaymentGateway=true;
 for(const order of [withoutQuote,manual,{...paid(),totalRefundedSet:money('5')},{...paid('50'),totalCapturableSet:money('10')},
  {...paid(),paymentAction:{value:'{"status":"partial"}'}}]){
  const fixture=mock({order});
  assert.equal(await stateOf(fixture),'ineligible');
  await assert.rejects(cancelPreorder(id,permission,fixture.api),/eligibility has changed/);
  assert.equal(fixture.submissions(),0);
 }
});

test('cancellation is unavailable while a return reservation is open',async()=>{
 const fixture=mock();fixture.installation.returnWrite={value:'{"phase":"started"}'};
 assert.equal(await stateOf(fixture),'ineligible');
 await assert.rejects(cancelPreorder(id,permission,fixture.api),/eligibility has changed/);
 assert.equal(fixture.submissions(),0);
});

import './helpers/aura-locale.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {executeOrderPayment,readOrderPayments,refundAllocation} from '../shared/models/order-payments.mjs';
import {getOrder,ORDER_TAG,PRODUCT_TAG} from '../shared/models/store-v2.mjs';

const id='gid://shopify/Order/18';
const authId='gid://shopify/OrderTransaction/1';
const saleId='gid://shopify/OrderTransaction/2';
const secondSaleId='gid://shopify/OrderTransaction/3';
const createdAt='2026-11-29T06:05:00Z';
const money=(amount,currencyCode='USD')=>({amount:String(amount),currencyCode});
const bag=amount=>({shopMoney:money(amount),presentmentMoney:money(amount)});
const sale={id:saleId,test:false,kind:'SALE',status:'SUCCESS',gateway:'shopify_payments',formattedGateway:'Shopify Payments',createdAt,amountSet:bag(50)};
const authorization={id:authId,test:false,kind:'AUTHORIZATION',status:'SUCCESS',gateway:'shopify_payments',formattedGateway:'Shopify Payments',createdAt,
 manuallyCapturable:true,authorizationExpiresAt:'2099-12-01T00:00:00Z',amountSet:bag(50),totalUnsettledSet:bag(50)};
const invoiceOrder={id,name:'#1018',updatedAt:createdAt,test:false,tags:[ORDER_TAG],email:'customer@example.com',displayFinancialStatus:'PARTIALLY_PAID',
 totalPriceSet:bag(100),currentTotalPriceSet:bag(100),netPaymentSet:bag(50),totalOutstandingSet:bag(50),paymentTerms:{id:'terms'},
 lineItems:{nodes:[{quantity:1,currentQuantity:1,discountedTotalSet:bag(100),product:{tags:[PRODUCT_TAG]},sellingPlan:{name:'Aura Preorder · 50% advance',sellingPlanId:'gid://shopify/SellingPlan/1'}}]}};
const paymentState={id,updatedAt:createdAt,canNotifyCustomer:true,capturable:false,refundable:false,presentmentCurrencyCode:'USD',totalOutstandingSet:bag(50),
 totalCapturableSet:bag(0),transactions:[sale],transactionsCount:{count:1,precision:'EXACT'}};
const paid={displayFinancialStatus:'PAID',netPaymentSet:bag(100),totalOutstandingSet:bag(0)};
const suggestion={kind:'SUGGESTED_REFUND',parentTransaction:{id:saleId},gateway:sale.gateway,maximumRefundableSet:bag(50)};
const refundable={refundable:true,totalOutstandingSet:bag(0),suggestedRefund:{maximumRefundableSet:bag(40),suggestedTransactions:[suggestion]}};
const splitPayment={...refundable,transactions:[sale,{...sale,id:secondSaleId}],transactionsCount:{count:2,precision:'EXACT'},
 suggestedRefund:{maximumRefundableSet:bag(70),suggestedTransactions:[suggestion,{...suggestion,parentTransaction:{id:secondSaleId}}]}};
const refundTransaction=(id,parentId,amount,status)=>({id,kind:'REFUND',parentTransaction:{id:parentId},amountSet:bag(amount),status});
const refundResponse=(...nodes)=>({refundCreate:{refund:{id:'refund-id',transactions:{nodes}},userErrors:[]}});

function fixture(orderPatch={},statePatch={},respond=()=>({orderInvoiceSend:{order:{id},userErrors:[]}}),reserve=()=>{}){
 const order={...invoiceOrder,...orderPatch},state={...paymentState,...statePatch};
 const writes=[],installation={};
 let revision=0;
 const api=async(query,variables)=>{
  if(query.startsWith('query NativePreorder'))return {order};
  if(query.startsWith('query AuraOrderPaymentActions')){
   assert.equal(variables.cancellationKey,'unpaid_cancel_18');
   return {order:state,currentAppInstallation:installation};
  }
  if(query.startsWith('mutation Atomic')){
   const [record]=variables.input;
   assert.equal(record.compareDigest,state.attempt?.compareDigest??null);
   assert.equal(record.namespace,'$app');
   const compareDigest='digest'+(++revision);
   state.attempt={value:record.value,compareDigest};
   if(revision===1)reserve(order,state);
   return {metafieldsSet:{metafields:[{compareDigest}],userErrors:[]}};
  }
  writes.push({query,variables});
  return respond(variables);
 };
 return {order,state,writes,api,installation};
}

test('balance invoice confirms the current recipient and amount, and stale quotes cannot resend',async()=>{
 const {order,state,api,writes}=fixture();
 const {actions}=await readOrderPayments(order,api);
 assert.deepEqual(Object.keys(actions),['invoice']);
 assert.equal(actions.invoice.amount,5000);
 assert.equal((await executeOrderPayment(id,'invoice',actions.invoice,{},api)).status,'completed');
 assert.deepEqual(writes[0].variables,{id,email:{to:order.email}});
 assert.doesNotMatch(state.attempt.value,/example\.com/);
 await assert.rejects(()=>executeOrderPayment(id,'invoice',actions.invoice,{},api),/Payment details changed/);
 assert.equal(writes.length,1);
});

test('reserving an action rechecks native details and does not mistake its own timestamp update for a payment change',async()=>{
 const refreshTime=(order,state)=>{order.updatedAt=state.updatedAt='2026-11-29T06:06:00Z';};
 const same=fixture({}, {}, undefined, refreshTime);
 const {actions}=await readOrderPayments(same.order,same.api);
 assert.equal((await executeOrderPayment(id,'invoice',actions.invoice,{},same.api)).status,'completed');

 const changed=fixture({}, {}, undefined, (order,state)=>{refreshTime(order,state);order.email='changed@example.com';});
 const quote=(await readOrderPayments(changed.order,changed.api)).actions.invoice;
 await assert.rejects(()=>executeOrderPayment(id,'invoice',quote,{},changed.api),/Payment details changed/);
 assert.equal(changed.writes.length,0);
 assert.equal(JSON.parse(changed.state.attempt.value).status,'rejected');
});

test('capture requires the sole full, matching authorization and blocks an unconfirmed duplicate across sessions',async()=>{
 const captureOrder={displayFinancialStatus:'AUTHORIZED',netPaymentSet:bag(0),totalOutstandingSet:bag(100)};
 const captureState={capturable:true,totalOutstandingSet:bag(100),totalCapturableSet:bag(50),transactions:[authorization]};
 const {order,state,api,writes}=fixture(captureOrder,captureState,()=>{throw Error('Response lost');});
 const {actions}=await readOrderPayments(order,api);
 assert.deepEqual(Object.keys(actions),['capture']);
 const {actions:expired}=await readOrderPayments(order,api,Date.parse('2100-01-01T00:00:00Z'));
 assert.deepEqual(expired,{});
 await assert.rejects(()=>executeOrderPayment(id,'capture',actions.capture,{},api),/did not confirm/);
 assert.deepEqual(writes[0].variables,{input:{id,parentTransactionId:authId,currency:'USD',amount:'50.00'}});
 const pending=await readOrderPayments(order,api);
 assert.equal(pending.attempt.status,'pending');
 assert.deepEqual(pending.actions,{});
 await assert.rejects(()=>executeOrderPayment(id,'capture',actions.capture,{},api),/Payment details changed/);
 assert.equal(writes.length,1);
 state.transactions=[authorization,{...sale,kind:'CAPTURE',parentTransaction:{id:authId}}];
 state.transactionsCount={count:2,precision:'EXACT'};
 const confirmed=await readOrderPayments(order,api);
 assert.equal(confirmed.attempt.status,'completed');
 assert.deepEqual(confirmed.actions,{});
});

test('amount-only refunds follow the Shopify allocation and persist the same idempotency key used in the request',async()=>{
 const response=refundResponse(refundTransaction('refund-transaction-id',saleId,12.50,'SUCCESS'));
 const {order,state,api,writes}=fixture(paid,refundable,()=>response);
 const {actions}=await readOrderPayments(order,api);
 assert.deepEqual(Object.keys(actions),['refund']);
 assert.equal(actions.refund.amount,4000);
 await assert.rejects(()=>executeOrderPayment(id,'refund',actions.refund,{amount:'40.01'},api),/available limit/);
 assert.equal(writes.length,0);
 const result=await executeOrderPayment(id,'refund',actions.refund,{amount:'12.50',notify:true,note:'Adjustment'},api);
 assert.equal(result.status,'completed');
 assert.match(writes[0].query,/@idempotent\(key:\$key\)/);
 assert.deepEqual(writes[0].variables,{key:JSON.parse(state.attempt.value).id,input:{orderId:id,currency:'USD',allowOverRefunding:false,
  discrepancyReason:'OTHER',notify:true,note:'Adjustment',transactions:[{orderId:id,parentId:saleId,gateway:'shopify_payments',kind:'REFUND',amount:'12.50'}]}});
 const duplicate=fixture(paid,{...refundable,suggestedRefund:{...refundable.suggestedRefund,suggestedTransactions:[suggestion,suggestion]}});
 assert.deepEqual((await readOrderPayments(duplicate.order,duplicate.api)).actions,{});
});

test('split refunds require valid per-tender amounts within the available total and use one idempotent mutation',async()=>{
 const response=refundResponse(refundTransaction('refund-one',saleId,35,'SUCCESS'),refundTransaction('refund-two',secondSaleId,25,'SUCCESS'));
 const {order,state,api,writes}=fixture(paid,splitPayment,()=>response);
 const {refund:quote}=(await readOrderPayments(order,api)).actions;
 assert.deepEqual(quote.tenders.map(tender=>[tender.parentId,tender.amount]),[[saleId,5000],[secondSaleId,5000]]);
 assert.equal(quote.amount,7000);
 const allocations={amounts:{[saleId]:'35',[secondSaleId]:'25'}};
 assert.equal(refundAllocation(quote,allocations.amounts).amount,6000);
 for(const amounts of [{[saleId]:'40',[secondSaleId]:'40'},{[saleId]:'51'},{[saleId]:'-1'},{[saleId]:'2.001'},{[saleId]:'0'}]){
  await assert.rejects(()=>executeOrderPayment(id,'refund',quote,{amounts},api),/valid amount|available limit/);
 }
 await assert.rejects(()=>executeOrderPayment(id,'refund',quote,{amounts:{...allocations.amounts,unquoted:'1'}},api),/Payment details changed/);
 assert.equal(writes.length,0);
 const result=await executeOrderPayment(id,'refund',quote,allocations,api);
 assert.equal(result.status,'completed');
 assert.equal(result.refunded,6000);
 assert.equal(writes.length,1);
 assert.equal(writes[0].variables.key,JSON.parse(state.attempt.value).id);
 assert.deepEqual(writes[0].variables.input.transactions.map(({parentId,amount})=>[parentId,amount]),[[saleId,'35.00'],[secondSaleId,'25.00']]);
});

test('mixed split leg outcomes stay locked while pending and show the confirmed partial result',async()=>{
 const succeeded=refundTransaction('refund-one',saleId,30,'SUCCESS');
 const waiting=refundTransaction('refund-two',secondSaleId,20,'PENDING');
 const {order,state,api,writes}=fixture(paid,splitPayment,()=>refundResponse(succeeded,waiting));
 const {refund:quote}=(await readOrderPayments(order,api)).actions;
 const values={amounts:{[saleId]:'30',[secondSaleId]:'20'}};
 const pending=await executeOrderPayment(id,'refund',quote,values,api);
 assert.equal(pending.status,'pending');
 assert.equal(pending.refunded,3000);
 const saleTransactions=[...state.transactions];
 state.transactions=[...saleTransactions,succeeded,{...waiting,id:'another-refund',status:'SUCCESS'}];
 state.transactionsCount={count:4,precision:'EXACT'};
 assert.equal((await readOrderPayments(order,api)).attempt.status,'pending');
 assert.deepEqual((await readOrderPayments(order,api)).actions,{});
 await assert.rejects(()=>executeOrderPayment(id,'refund',quote,values,api),/Payment details changed/);
 state.transactions=[...saleTransactions,succeeded,{...waiting,status:'FAILURE'}];
 const settled=(await readOrderPayments(order,api)).attempt;
 assert.equal(settled.status,'partial');
 assert.equal(settled.refunded,3000);
 assert.equal(settled.failed,2000);
 assert.deepEqual((await readOrderPayments(order,api)).actions,{});
 assert.equal(writes.length,1);
});

test('split refund rechecks tender limits and blocks an overlapping cancellation before sending funds',async()=>{
 const changed=fixture(paid,splitPayment,undefined,(_order,state)=>{
  state.suggestedRefund={...state.suggestedRefund,maximumRefundableSet:bag(30)};
 });
 const values={amounts:{[saleId]:'30',[secondSaleId]:'20'}};
 const quote=(await readOrderPayments(changed.order,changed.api)).actions.refund;
 await assert.rejects(()=>executeOrderPayment(id,'refund',quote,values,changed.api),/Payment details changed/);
 assert.equal(changed.writes.length,0);

 const cancelling=fixture(paid,splitPayment,undefined,()=>{
  cancelling.installation.cancellation={value:'{"status":"started"}'};
 });
 const cancellableQuote=(await readOrderPayments(cancelling.order,cancelling.api)).actions.refund;
 await assert.rejects(()=>executeOrderPayment(id,'refund',cancellableQuote,values,cancelling.api),/Payment details changed/);
 assert.equal(cancelling.writes.length,0);
 assert.deepEqual((await readOrderPayments(cancelling.order,cancelling.api)).actions,{});
});

test('negative balance after a confirmed order edit limits a split refund to the exact credit',async()=>{
 const reduction={...paid,currentTotalPriceSet:bag(75),totalOutstandingSet:bag(-25)};
 const state={...splitPayment,edited:true,totalOutstandingSet:bag(-25)};
 const response=refundResponse(refundTransaction('refund-one',saleId,10,'SUCCESS'),refundTransaction('refund-two',secondSaleId,15,'SUCCESS'));
 const edited=fixture(reduction,state,()=>response);
 const {refund:quote}=(await readOrderPayments(edited.order,edited.api)).actions;
 assert.equal(quote.amount,2500);
 await assert.rejects(()=>executeOrderPayment(id,'refund',quote,{amounts:{[saleId]:'10',[secondSaleId]:'16'}},edited.api),/available limit/);
 assert.equal(edited.writes.length,0);
 const result=await executeOrderPayment(id,'refund',quote,{amounts:{[saleId]:'10',[secondSaleId]:'15'}},edited.api);
 assert.equal(result.refunded,2500);
 const unexplained=fixture(reduction,{...state,edited:false});
 assert.equal((await readOrderPayments(unexplained.order,unexplained.api)).actions.refund,undefined);
});

test('test, cancelled, mixed and payment-review orders have no actions',async()=>{
 for(const patch of [{test:true},{cancelledAt:createdAt},{tags:[ORDER_TAG,'aura-preorder-mixed']},{paymentTerms:null}]){
  const {order,api}=fixture(patch);
  assert.deepEqual((await readOrderPayments(order,api)).actions,{});
 }
});

test('Shopify test authorizations are available only on a verified development store',async()=>{
 const patch={test:true,displayFinancialStatus:'AUTHORIZED',netPaymentSet:bag(0),totalOutstandingSet:bag(100)};
 const state={capturable:true,totalOutstandingSet:bag(100),totalCapturableSet:bag(50),transactions:[{...authorization,test:true}]};
 const {order,api}=fixture(patch,state);
 const forStore=async partnerDevelopment=>getOrder(id,async()=>({order,shop:{plan:{partnerDevelopment}}}));
 assert.deepEqual((await readOrderPayments(await forStore(false),api)).actions,{});
 const development=await forStore(true);
 assert.equal((await readOrderPayments(development,api)).actions.capture.amount,5000);
 const productionAuthorization=fixture(patch,{...state,transactions:[authorization]});
 assert.deepEqual((await readOrderPayments(development,productionAuthorization.api)).actions,{});
});

test('payment actions require exact transaction evidence and reject pending item edits',async()=>{
 const {order,api,installation,state}=fixture();
 installation.itemEdit={value:'{"pending":true}'};
 assert.deepEqual((await readOrderPayments(order,api)).actions,{});
 installation.itemEdit={value:'{"pending":false}'};
 state.transactionsCount={count:1,precision:'AT_LEAST'};
 assert.deepEqual((await readOrderPayments(order,api)).actions,{});
});

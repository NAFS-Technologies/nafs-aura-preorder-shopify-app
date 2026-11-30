import test from 'node:test';
import assert from 'node:assert/strict';
import {ORDER_TAG,PRODUCT_TAG} from '../shared/models/store-v2.mjs';
import {
 RETURNABLE_LINES,RETURNS_LIST,RETURN_DEF,RETURN_DETAIL,RETURN_LOCATIONS,RETURN_QUOTE,RETURN_REASON_PAGE,changeOrderReturn,createOrderReturn,
 listOrderReturns,prepareReturnCreation,processOrderReturn,quoteOrderReturn,readOrderReturn
} from '../shared/models/order-returns.mjs';

const gid=(type,id=1)=>'gid://shopify/'+type+'/'+id;
const orderId=gid('Order'),returnId=gid('Return'),lineId=gid('ReturnLineItem'),location=gid('Location');
const reason=gid('ReturnReasonDefinition');
const money=amount=>({amount:String(amount),currencyCode:'BDT'});
const bag=amount=>({shopMoney:money(amount),presentmentMoney:money(amount)});
const connection=nodes=>({nodes,pageInfo:{hasNextPage:false}});
const nativeLine={id:gid('FulfillmentLineItem'),lineItem:{id:gid('LineItem'),title:'Preorder item',variantTitle:'Blue'}};
const paid={
 id:orderId,updatedAt:'2026-11-29T00:00:00Z',tags:[ORDER_TAG],displayFinancialStatus:'PAID',paymentTerms:{id:gid('PaymentTerms')},
 totalPriceSet:bag(100),currentTotalPriceSet:bag(100),netPaymentSet:bag(100),totalOutstandingSet:bag(0),
 lineItems:connection([{id:nativeLine.lineItem.id,title:'Preorder item',quantity:2,currentQuantity:2,discountedTotalSet:bag(100),
  product:{tags:[PRODUCT_TAG]},sellingPlan:{sellingPlanId:gid('SellingPlan'),name:'Aura Preorder · 50% advance'}}])
};
const reverseLine={id:gid('ReverseFulfillmentOrderLineItem'),totalQuantity:2,dispositions:[],fulfillmentLineItem:{id:nativeLine.id}};
const route={id:gid('ReverseFulfillmentOrder'),status:'OPEN',thirdPartyConfirmation:null,lineItems:connection([reverseLine]),reverseDeliveries:connection([])};
const detail={
 id:returnId,name:'#1001-R1',status:'OPEN',order:{id:orderId,totalReceivedSet:bag(100)},
 exchangeLineItems:connection([]),refunds:connection([]),reverseFulfillmentOrders:connection([route]),
 returnLineItems:connection([{id:lineId,quantity:2,processableQuantity:2,processedQuantity:0,refundedQuantity:0,fulfillmentLineItem:nativeLine}])
};
const suggested=(amount,id=1)=>({kind:'SUGGESTED_REFUND',amountSet:bag(amount),parentTransaction:{id:gid('OrderTransaction',id),status:'SUCCESS',kind:'SALE'}});

function fixture(initial={}){
 const state={
  order:paid,detail,available:2,quote:[suggested(30),suggested(20,2)],
  returns:connection([{id:returnId,name:detail.name,status:detail.status,totalQuantity:2}]),...initial
 };
 const writes=[];
 let revision=0;
 const api=async(query,variables)=>{
  if(query.startsWith('query NativePreorder'))return {order:state.order,shop:{plan:{partnerDevelopment:state.developmentStore}}};
  if(query===RETURNS_LIST)return {order:{id:orderId,totalReceivedSet:bag(100),returns:state.returns,closedAt:state.closedAt},
   currentAppInstallation:{id:gid('AppInstallation'),state:state.lock,cancellation:state.cancellation,itemEdit:state.itemEdit}};
  if(query===RETURNABLE_LINES)return {returnableFulfillments:connection([
   {returnableFulfillmentLineItems:connection([{quantity:state.available,fulfillmentLineItem:nativeLine}])}
  ]),returnReasonDefinitions:connection([{id:reason,name:'Changed mind',deleted:false},{id:gid('ReturnReasonDefinition',2),name:'Old',deleted:true}])};
  if(query===RETURN_DETAIL)return {return:state.detail};
  if(query===RETURN_LOCATIONS)return {locations:connection([{id:location,name:'Warehouse',isActive:true}])};
  if(query===RETURN_QUOTE)return {return:{id:returnId,status:'OPEN',suggestedFinancialOutcome:{
   maximumRefundable:bag(100),financialTransfer:{suggestedTransactions:state.quote}
  }}};
  if(query.startsWith('mutation Atomic')){
   const [field]=variables.input;
   assert.equal(field.compareDigest,state.lock?.compareDigest??null);
   state.lock={value:field.value,compareDigest:String(++revision)};
   if(state.onAtomic)state.onAtomic();
   return {metafieldsSet:{metafields:[{compareDigest:state.lock.compareDigest}],userErrors:[]}};
  }
  const [key]=Object.values(RETURN_DEF).find(([,operation])=>operation===query);
  writes.push({key,variables});
  if(state.dropResponse)throw Error('Response lost');
  if(state.userError)return {[key]:{return:null,userErrors:[{message:state.userError}]}};
  return {[key]:{return:{id:returnId,status:'OPEN'},userErrors:[]}};
 };
 return {api,state,writes};
}
const createInput=preview=>({revision:preview.revision,lines:[{id:nativeLine.id,quantity:'1'}],reason,note:'Changed mind'});
const processInput=preview=>({revision:preview.revision,lines:[{id:lineId,quantity:'1'}],disposition:'RESTOCKED',location,refund:true,notifyCustomer:true});

test('return creation uses only current returnable fulfillment lines and releases rejected writes',async()=>{
 const {api,state,writes}=fixture();
 const preview=await prepareReturnCreation(orderId,api);
 assert.deepEqual(preview.reasons,[{id:reason,name:'Changed mind',deleted:false}]);
 assert.equal(preview.items[0].quantity,2);
 state.onAtomic=()=>{state.available=1;};
 await assert.rejects(createOrderReturn(orderId,createInput(preview),api),/details changed/);
 assert.equal(writes.length,0);
 assert.equal((await listOrderReturns(orderId,api)).locked,false);
 state.onAtomic=null;
 const fresh=await prepareReturnCreation(orderId,api);
 await assert.rejects(createOrderReturn(orderId,{...createInput(fresh),lines:[{id:nativeLine.id,quantity:2}]},api),/available return quantities/);
 await createOrderReturn(orderId,createInput(fresh),api);
 assert.deepEqual(writes,[{key:'returnCreate',variables:{input:{orderId,returnLineItems:[
  {fulfillmentLineItemId:nativeLine.id,quantity:1,returnReasonDefinitionId:reason,returnReasonNote:'Changed mind'}
 ]}}}]);
});

test('lost response keeps a durable reservation and Shopify user errors release it',async()=>{
 const {api,state,writes}=fixture({dropResponse:true});
 const input=createInput(await prepareReturnCreation(orderId,api));
 await assert.rejects(createOrderReturn(orderId,input,api),/did not confirm/);
 assert.equal((await listOrderReturns(orderId,api)).locked,true);
 state.dropResponse=false;
 await assert.rejects(createOrderReturn(orderId,input,api),/did not confirm/);
 assert.equal(writes.length,1);
 const rejected=fixture({userError:'Not returnable'});
 await assert.rejects(createOrderReturn(orderId,input,rejected.api),/Not returnable/);
 assert.equal((await listOrderReturns(orderId,rejected.api)).locked,false);
});

test('processing rechecks the exact Shopify refund and matches each received quantity to its reverse line',async()=>{
 const {api,state,writes}=fixture();
 const input=processInput(await readOrderReturn(orderId,returnId,api));
 const quote=await quoteOrderReturn(orderId,returnId,input,api);
 assert.equal(quote.total,5000);
 state.quote=[suggested(25),suggested(20,2)];
 await assert.rejects(processOrderReturn(orderId,returnId,{...input,confirmation:quote.confirmation},api),/quote changed/);
 assert.equal(writes.length,0);
 const fresh=await quoteOrderReturn(orderId,returnId,input,api);
 await processOrderReturn(orderId,returnId,{...input,confirmation:fresh.confirmation},api);
 assert.deepEqual(writes,[{key:'returnProcess',variables:{input:{
  returnId,returnLineItems:[{id:lineId,quantity:1,dispositions:[
   {reverseFulfillmentOrderLineItemId:reverseLine.id,quantity:1,dispositionType:'RESTOCKED',locationId:location}
  ]}],financialTransfer:{issueRefund:{orderTransactions:[
   {parentId:gid('OrderTransaction'),transactionAmount:money(25)},{parentId:gid('OrderTransaction',2),transactionAmount:money(20)}
  ]}},notifyCustomer:true
 }}}]);
});

test('unpaid, mixed, exchanged and externally shipped orders cannot bypass return controls',async()=>{
 const {api,state,writes}=fixture();
 state.order={...paid,displayFinancialStatus:'PARTIALLY_PAID',netPaymentSet:bag(50),totalOutstandingSet:bag(50)};
 await assert.rejects(prepareReturnCreation(orderId,api),/fully paid/);
 state.order={...paid,tags:[ORDER_TAG,'aura-preorder-mixed']};
 await assert.rejects(prepareReturnCreation(orderId,api),/fully paid/);
 state.order={...paid,displayFinancialStatus:'PARTIALLY_REFUNDED',netPaymentSet:bag(50)};
 state.detail={...detail,exchangeLineItems:connection([{id:gid('ExchangeLineItem')}])};
 assert.deepEqual((await readOrderReturn(orderId,returnId,api)).actions,[]);
 state.detail={...detail,reverseFulfillmentOrders:connection([{...route,reverseDeliveries:connection([{id:gid('ReverseDelivery')}])}])};
 let latest=await readOrderReturn(orderId,returnId,api);
 assert.deepEqual(latest.actions,['process']);
 await assert.rejects(changeOrderReturn(orderId,returnId,'cancel',{revision:latest.revision},api),/details changed/);
 state.detail={...detail,status:'REQUESTED',reverseFulfillmentOrders:connection([])};
 latest=await readOrderReturn(orderId,returnId,api);
 assert.deepEqual(latest.actions,['approve','decline']);
 await changeOrderReturn(orderId,returnId,'decline',{revision:latest.revision,reason:'FINAL_SALE'},api);
 assert.deepEqual(writes,[{key:'returnDeclineRequest',variables:{input:{id:returnId,notifyCustomer:false,declineReason:'FINAL_SALE',declineNote:''}}}]);
});

test('returns are locked by an overlapping cancellation or item edit',async()=>{
 const {state,api}=fixture();state.cancellation={value:'{"status":"started"}'};
 assert.equal((await listOrderReturns(orderId,api)).locked,true);
 state.cancellation={value:'{"status":"ready"}'};state.itemEdit={value:'{"pending":true}'};
 assert.equal((await listOrderReturns(orderId,api)).locked,true);
});

test('development-store returns require Shopify test transactions for original-payment refunds',async()=>{
 const {api,state}=fixture({order:{...paid,test:true}});
 await assert.rejects(prepareReturnCreation(orderId,api),/fully paid/);
 state.developmentStore=true;
 assert.equal((await prepareReturnCreation(orderId,api)).items.length,1);
 const preview=await readOrderReturn(orderId,returnId,api);
 await assert.rejects(quoteOrderReturn(orderId,returnId,processInput(preview),api),/payment allocation/);
 state.quote=[{...suggested(30),parentTransaction:{...suggested(30).parentTransaction,test:true}}];
 assert.equal((await quoteOrderReturn(orderId,returnId,processInput(preview),api)).total,3000);
});

test('return creation reads active reason definitions beyond the first page',async()=>{
 const {api}=fixture();
 const second={id:gid('ReturnReasonDefinition',3),name:'Arrived late',deleted:false};
 const calls=[];
 const paged=async(query,variables)=>{
  if(query===RETURN_REASON_PAGE){
   calls.push(variables.after);
   return {returnReasonDefinitions:connection([second])};
  }
  const result=await api(query,variables);
  if(query===RETURNABLE_LINES)result.returnReasonDefinitions.pageInfo={hasNextPage:true,endCursor:'reasons-2'};
  return result;
 };
 const preview=await prepareReturnCreation(orderId,paged);
 assert.deepEqual(calls,['reasons-2']);
 assert.deepEqual(preview.reasons.map(item=>item.id),[reason,second.id]);
});

test('return creation reports that Shopify will reopen an archived order',async()=>{
 const {api,state,writes}=fixture({closedAt:'2026-11-29T01:00:00Z'});
 const preview=await prepareReturnCreation(orderId,api);
 assert.equal(preview.reopensOrder,true);
 state.closedAt=null;
 await assert.rejects(createOrderReturn(orderId,createInput(preview),api),/details changed/);
 assert.equal(writes.length,0);
 state.closedAt='2026-11-29T01:00:00Z';
 await createOrderReturn(orderId,createInput(preview),api);
 assert.equal(writes[0].key,'returnCreate');
});

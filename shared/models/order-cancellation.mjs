import {t} from './i18n.mjs';
import {admin,toMinor} from './shopify.mjs';
import {atomicWrite,privateWrite} from './storage.mjs';
import {financials,orderProof,orderStatus} from './store-v2.mjs';
import {operationsState} from './operations.mjs';
import {paymentInProgress,editInProgress,returnInProgress} from './order-action-locks.mjs';

const cancellablePayments=['EXPIRED','VOIDED','AUTHORIZED','PARTIALLY_PAID','PAID'];
const authorizationKinds=['AUTHORIZATION','EMV_AUTHORIZATION'];
export const cancellationReasons=['CUSTOMER','DECLINED','FRAUD','INVENTORY','OTHER','STAFF'];
const shopMoney='shopMoney{amount currencyCode}';
const presentment='presentmentMoney{amount currencyCode}';
export const cancellationSnapshotQuery=`query AuraCancellationSnapshot($id:ID!,$key:String!,$editKey:String!,$returnKey:String!){
 order(id:$id){
  id updatedAt cancelledAt closedAt test tags displayFinancialStatus displayFulfillmentStatus returnStatus
  presentmentCurrencyCode restockable canNotifyCustomer refundable
  totalPriceSet{${shopMoney}} currentTotalPriceSet{${shopMoney}} netPaymentSet{${shopMoney}}
  totalOutstandingSet{${shopMoney} ${presentment}}
  totalReceivedSet{${shopMoney} ${presentment}} totalRefundedSet{${presentment}} totalCapturableSet{${presentment}}
  transactions(first:50){id kind status test manualPaymentGateway gateway
   amountSet{${presentment}} totalUnsettledSet{${presentment}}} transactionsCount{count precision}
  suggestedRefund(suggestFullRefund:true,refundShipping:true){
   maximumRefundableSet{${presentment}}
   suggestedTransactions{kind gateway maximumRefundableSet{${presentment}} parentTransaction{id}}
  }
  fulfillmentsCount{count precision} paymentTerms{id}
  config:metafield(namespace:"custom",key:"aura_preorder_order_v2"){value}
  operations:metafield(namespace:"custom",key:"aura_preorder_operations_v1"){value}
  paymentAction:metafield(namespace:"$app",key:"preorder_payment_action_v1"){value}
  lineItems(first:100){nodes{id quantity currentQuantity discountedTotalSet{${shopMoney}} sellingPlan{name sellingPlanId} product{id tags}} pageInfo{hasNextPage}}
 }
 currentAppInstallation{id request:metafield(namespace:"aura_preorders",key:$key){value compareDigest} itemEdit:metafield(namespace:"aura_preorders",key:$editKey){value} returnWrite:metafield(namespace:"aura_preorders",key:$returnKey){value}}
}`;
export const requestCancellationMutation=`mutation CancelAuraPreorder($id:ID!,$reason:OrderCancelReason!,$refund:Boolean!,$restock:Boolean!,$notifyCustomer:Boolean!){
 orderCancel(orderId:$id,reason:$reason,refundMethod:{originalPaymentMethodsRefund:$refund},restock:$restock,notifyCustomer:$notifyCustomer){
  job{id done} orderCancelUserErrors{field message code}
 }
}`;
export const cancellationJobQuery=`query AuraCancellationJob($id:ID!,$orderId:ID!){
 job(id:$id){done query{order(id:$orderId){id cancelledAt}}}
}`;

export function isCancellationCandidate(order){
 return order?.test===false&&!order.cancelledAt&&order.displayFulfillmentStatus==='UNFULFILLED'&&
  cancellablePayments.includes(order.displayFinancialStatus);
}

function cancellationQuote(order){
 if(!isCancellationCandidate(order)||order.closedAt||order.returnStatus!=='NO_RETURN')return null;
 const proof=orderProof(order);
 if(!proof||proof.lines.some(line=>!line.product?.id))return null;
 const funds=financials(order),ops=operationsState(order);
 const {displayFinancialStatus,fulfillmentsCount,transactions,transactionsCount,presentmentCurrencyCode:currency}=order;
 const stage=orderStatus(order);
 if(funds.review||funds.mixed||!['Pending','Request confirmed','Confirmed'].includes(stage)||funds.total<=0||
  ops.receipts.length||ops.issues.some(issue=>issue.status==='Open')||
  paymentInProgress(order.paymentAction)||
  fulfillmentsCount?.precision!=='EXACT'||fulfillmentsCount.count!==0||!Array.isArray(transactions)||
  transactionsCount?.precision!=='EXACT'||transactionsCount.count!==transactions.length||
  transactions.some(tx=>tx.test||!['FAILURE','SUCCESS'].includes(tx.status)))return null;
 const minor=bag=>bag?.presentmentMoney?.currencyCode===currency?toMinor(bag.presentmentMoney.amount,currency):null;
 const received=minor(order.totalReceivedSet),capturable=minor(order.totalCapturableSet),
  outstanding=minor(order.totalOutstandingSet),refunded=minor(order.totalRefundedSet);
 if(refunded!==0||received===null||capturable===null||outstanding===null||received<0||capturable<0||outstanding<0)return null;
 const charged=transactions.filter(tx=>tx.status==='SUCCESS'&&['SALE','CAPTURE'].includes(tx.kind));
 if(transactions.some(tx=>tx.status==='SUCCESS'&&!['SALE','CAPTURE','VOID',...authorizationKinds].includes(tx.kind)))return null;
 let kind='unpaid',amount=0;
 if(received>0&&['PAID','PARTIALLY_PAID'].includes(displayFinancialStatus)){
  const suggestions=order.suggestedRefund?.suggestedTransactions||[];
  const refundAmount=minor(order.suggestedRefund?.maximumRefundableSet);
  const refundTotal=suggestions.reduce((sum,suggestion)=>{
   const transaction=charged.find(tx=>tx.id===suggestion.parentTransaction?.id);
   const maximum=minor(suggestion.maximumRefundableSet);
   if(!transaction||transaction.manualPaymentGateway||!transaction.gateway||transaction.gateway!==suggestion.gateway||
    suggestion.kind!=='SUGGESTED_REFUND'||maximum<=0||maximum!==minor(transaction.amountSet))return NaN;
   return sum+maximum;
  },0);
  if(!funds.verified||funds.received<=0||!order.refundable||capturable!==0||
   suggestions.length!==charged.length||new Set(suggestions.map(item=>item.parentTransaction?.id)).size!==suggestions.length||
   refundAmount!==received||refundTotal!==received||(displayFinancialStatus==='PAID'?outstanding!==0:outstanding===0))return null;
  kind='refund';amount=received;
 }else{
  if(stage!=='Pending'||funds.received!==0||funds.outstanding!==funds.total||received!==0||charged.length)return null;
  if(displayFinancialStatus==='AUTHORIZED'){
   const holds=transactions.filter(tx=>tx.status==='SUCCESS'&&authorizationKinds.includes(tx.kind)&&minor(tx.totalUnsettledSet)>0);
   if(capturable<=0||capturable>outstanding||holds.some(tx=>tx.manualPaymentGateway)||
    holds.reduce((sum,tx)=>sum+minor(tx.totalUnsettledSet),0)!==capturable)return null;
   kind='void';amount=capturable;
  }else if(!['EXPIRED','VOIDED'].includes(displayFinancialStatus)||capturable!==0)return null;
 }
 const restock=order.restockable===true,notifyCustomer=order.canNotifyCustomer===true;
 const snapshot=JSON.stringify([order.updatedAt,displayFinancialStatus,kind,amount,currency,restock,notifyCustomer,
  transactions.map(tx=>[tx.id,tx.status])]);
 return {kind,amount,currency,restock,notifyCustomer,snapshot};
}

async function readSnapshot(id,api){
 if(!/^gid:\/\/shopify\/Order\/\d+$/.test(id||''))throw Error(t('orderMessages.cancellation.invalid'));
 const suffix=id.split('/').at(-1),key='unpaid_cancel_'+suffix;
 const {order,currentAppInstallation:app}=await api(cancellationSnapshotQuery,{id,key,editKey:'item_edit_'+suffix,returnKey:'aura_return_write_'+suffix});
 if(order?.id!==id||!orderProof(order)||!app?.id)throw Error(t('orderMessages.cancellation.unavailable'));
 const request=app.request?JSON.parse(app.request.value):null;
 if(request&&(!['ready','started','submitted'].includes(request.status)||
  request.status==='submitted'&&!/^gid:\/\/shopify\/Job\/.+$/.test(request.jobId||''))){
  throw Error(t('orderMessages.cancellation.requestData'));
 }
 const editing=editInProgress(app.itemEdit)||returnInProgress(app.returnWrite);
 return {order,owner:app.id,field:{key,raw:app.request},request,editing};
}

export async function readCancellation(id,api=admin){
 const {order,request,editing}=await readSnapshot(id,api);
 if(order.cancelledAt)return {state:'cancelled'};
 if(request?.status==='started')return {state:'unconfirmed'};
 if(request?.status==='submitted'){
  const {job}=await api(cancellationJobQuery,{id:request.jobId,orderId:id});
  const changed=job?.query?.order;
  if(changed?.id===id&&changed.cancelledAt)return {state:'cancelled'};
  if(!job)return {state:'unconfirmed'};
  return {state:job.done?'review':'submitted'};
 }
 const quote=!editing&&cancellationQuote(order);
 return quote?{state:'eligible',quote}:{state:'ineligible'};
}

export async function cancelPreorder(id,{snapshot,reason,restock,notifyCustomer},api=admin){
 const {order,owner,field,request,editing}=await readSnapshot(id,api);
 if(order.cancelledAt)return 'cancelled';
 if(request&&request.status!=='ready')throw Error(t('orderMessages.cancellation.alreadySent'));
 const quote=!editing&&cancellationQuote(order);
 if(!quote)throw Error(t('orderMessages.cancellation.eligibility'));
 if(quote.snapshot!==snapshot||!cancellationReasons.includes(reason)||typeof restock!=='boolean'||typeof notifyCustomer!=='boolean'||
  restock&&!quote.restock||notifyCustomer&&!quote.notifyCustomer)throw Error(t('orderMessages.cancellation.stale'));
 const {metafields}=await atomicWrite(api,[privateWrite(owner,field,{status:'started'})]);
 const compareDigest=metafields?.[0]?.compareDigest;
 if(!compareDigest)throw Error(t('orderMessages.cancellation.unconfirmed'));
 const lockedField={key:field.key,raw:{compareDigest}};
 const writeRequest=record=>atomicWrite(api,[privateWrite(owner,lockedField,record)]);

 // Read native payment and fulfillment again after reserving this cancellation across sessions.
 let latest;
 try{
  const fresh=await readSnapshot(id,api);
  latest=fresh.order;
  if(!latest.cancelledAt&&(fresh.editing||fresh.field.raw?.compareDigest!==compareDigest||cancellationQuote(latest)?.snapshot!==snapshot)){
   throw Error(t('orderMessages.cancellation.stale'));
  }
 }catch(error){
  await writeRequest({status:'ready'});
  throw error;
 }
 if(latest.cancelledAt)return 'cancelled';
 let response;
 try{({orderCancel:response}=await api(requestCancellationMutation,{id,reason,restock,notifyCustomer,refund:quote.kind!=='unpaid'}));}
 catch{return 'unconfirmed';}
 if(response?.orderCancelUserErrors?.length&&!response.job){
  await writeRequest({status:'ready'});
  throw Error(response.orderCancelUserErrors.map(item=>item.message).join('. '));
 }
 if(!response?.job?.id)return 'unconfirmed';
 try{await writeRequest({status:'submitted',jobId:response.job.id});}
 catch{return 'unconfirmed';}
 return 'submitted';
}

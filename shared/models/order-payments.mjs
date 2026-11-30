import {t} from './i18n.mjs';
import {admin,currencyDigits,toMinor} from './shopify.mjs';
import {atomicWrite} from './storage.mjs';
import {financials,getOrder,isDevelopmentTestOrder,orderProof} from './store-v2.mjs';
import {cancellationInProgress,returnInProgress,editInProgress} from './order-action-locks.mjs';

const KEY='preorder_payment_action_v1';
const PRESENTMENT='presentmentMoney{amount currencyCode}';
const UNSETTLED=['PENDING','AWAITING_RESPONSE','UNKNOWN'];
const NETWORK_ERROR='Shopify did not confirm the result. Check the payment status before taking another action.';

const paymentQuery=`query AuraOrderPaymentActions($id:ID!,$refund:Boolean!,$cancellationKey:String!,$returnKey:String!,$editKey:String!){
 order(id:$id){
  id updatedAt edited canNotifyCustomer capturable refundable returnStatus presentmentCurrencyCode
  totalOutstandingSet{${PRESENTMENT}} totalCapturableSet{${PRESENTMENT}}
  transactionsCount{count precision}
  transactions(first:25){id kind status test gateway formattedGateway manualPaymentGateway createdAt
   authorizationExpiresAt manuallyCapturable parentTransaction{id} amountSet{${PRESENTMENT}} totalUnsettledSet{${PRESENTMENT}}}
  suggestedRefund(suggestFullRefund:true,refundShipping:true) @include(if:$refund){
   maximumRefundableSet{${PRESENTMENT}}
   suggestedTransactions{gateway kind maximumRefundableSet{${PRESENTMENT}} parentTransaction{id}}
  }
  attempt:metafield(namespace:"$app",key:"${KEY}"){value compareDigest}
 }
 currentAppInstallation{cancellation:metafield(namespace:"aura_preorders",key:$cancellationKey){value} returnWrite:metafield(namespace:"aura_preorders",key:$returnKey){value} itemEdit:metafield(namespace:"aura_preorders",key:$editKey){value}}
}`;
const invoiceMutation=`mutation AuraSendBalanceInvoice($id:ID!,$email:EmailInput!){
 orderInvoiceSend(id:$id,email:$email){order{id} userErrors{message}}
}`;
const captureMutation=`mutation AuraCaptureAuthorization($input:OrderCaptureInput!){
 orderCapture(input:$input){transaction{id status} userErrors{message}}
}`;
const refundMutation=`mutation AuraRefundPayment($input:RefundInput!,$key:String!){
 refundCreate(input:$input) @idempotent(key:$key){
  refund{id transactions(first:25){nodes{id kind status parentTransaction{id} amountSet{${PRESENTMENT}}}}} userErrors{message}
 }
}`;

function amountIn(bag,currency){
 const money=bag?.presentmentMoney;
 if(!money||money.currencyCode!==currency)return null;
 return toMinor(money.amount,currency);
}
function moneyInput(minor,currency){
 const places=currencyDigits(currency),digits=String(minor).padStart(places+1,'0');
 return places?digits.slice(0,-places)+'.'+digits.slice(-places):digits;
}
function refundStatus(allocations,transactions,currency){
 let refunded=0,failed=0,settled=0;
 const matches=allocations.map(allocation=>{
  const payments=transactions.filter(transaction=>transaction.kind==='REFUND'&&transaction.parentTransaction?.id===allocation.parentId&&
   (!allocation.transactionId||transaction.id===allocation.transactionId)&&amountIn(transaction.amountSet,currency)===allocation.amount);
  if(payments.length!==1)return allocation;
  const [{id,status}]=payments;
  if(status==='SUCCESS'){refunded+=allocation.amount;settled++;}
  if(status==='FAILURE'){failed+=allocation.amount;settled++;}
  return {...allocation,transactionId:id};
 });
 const status=settled!==allocations.length?'pending':refunded?(failed?'partial':'completed'):'rejected';
 return {status,allocations:matches,refunded,failed};
}
function attemptState(field,transactions){
 const attempt=field?JSON.parse(field.value):null;
 if(attempt&&(!['invoice','capture','refund'].includes(attempt.kind)||!['pending','completed','rejected','partial'].includes(attempt.status)||attempt.version!==1||!Array.isArray(attempt.priorTransactions))){
  throw Error(t('orderMessages.payments.unreadable'));
 }
 if(!attempt||attempt.status!=='pending'||attempt.kind==='invoice')return attempt;
 if(attempt.kind==='refund'&&attempt.allocations?.length){
  const candidates=transactions.filter(transaction=>!attempt.priorTransactions.includes(transaction.id));
  return {...attempt,...refundStatus(attempt.allocations,candidates,attempt.currency)};
 }
 const expectedKind=attempt.kind==='capture'?'CAPTURE':'REFUND';
 const matches=transactions.filter(transaction=>attempt.transactionId?transaction.id===attempt.transactionId:
  transaction.kind===expectedKind&&transaction.parentTransaction?.id===attempt.parentId&&
  !attempt.priorTransactions.includes(transaction.id)&&amountIn(transaction.amountSet,attempt.currency)===attempt.amount);
 if(matches.length!==1)return attempt;
 if(matches[0].status==='SUCCESS')return {...attempt,status:'completed'};
 if(matches[0].status==='FAILURE')return {...attempt,status:'rejected'};
 return attempt;
}

export function readOrderPayments(order,api=admin,now=Date.now()){
 return loadPaymentActions(order,api,now);
}

async function loadPaymentActions(order,api,now,reservationId){
 const proof=orderProof(order);
 const developmentTest=isDevelopmentTestOrder(order);
 const funds=proof&&!proof.mixed&&(!order.test||developmentTest)&&!order.cancelledAt?financials(order,{allowDevelopmentTest:true}):null;
 const eligible=funds&&!funds.review;
 const refund=!!(eligible&&funds.verified&&order.displayFinancialStatus==='PAID'&&funds.outstanding<=0);
 const suffix=order.id.split('/').at(-1);
 const {order:state,currentAppInstallation}=await api(paymentQuery,{id:order.id,refund,cancellationKey:'unpaid_cancel_'+suffix,returnKey:'aura_return_write_'+suffix,editKey:'item_edit_'+suffix});
 if(state?.id!==order.id||state.updatedAt!==order.updatedAt)throw Error(t('orderMessages.payments.stale'));
 const conflict=cancellationInProgress(currentAppInstallation?.cancellation)||returnInProgress(currentAppInstallation?.returnWrite)||editInProgress(currentAppInstallation?.itemEdit);
 const {transactions=[],presentmentCurrencyCode:currency}=state;
 const attempt=attemptState(state.attempt,transactions),digest=state.attempt?.compareDigest??null;
 const outstanding=amountIn(state.totalOutstandingSet,currency);
 const capturable=amountIn(state.totalCapturableSet,currency);
 const revision=JSON.stringify([order.updatedAt,digest]);
 const actions={};
 const settled=state.transactionsCount?.precision==='EXACT'&&transactions.length===state.transactionsCount.count&&
  !transactions.some(transaction=>UNSETTLED.includes(transaction.status));
 if(!eligible||conflict||attempt?.status==='partial'||(attempt?.status==='pending'&&attempt.id!==reservationId)||!settled)return {attempt,actions,transactions,digest};

 const recipient=order.email;
 if(state.canNotifyCustomer&&recipient&&outstanding>0&&capturable===0&&!state.capturable&&['PENDING','PARTIALLY_PAID'].includes(order.displayFinancialStatus)){
  actions.invoice={revision,amount:outstanding,currency,recipient};
 }

 const authorizations=transactions.filter(transaction=>transaction.kind==='AUTHORIZATION'&&transaction.status==='SUCCESS'&&
  (transaction.test===true)===developmentTest&&!transaction.manualPaymentGateway&&transaction.manuallyCapturable&&
  (!transaction.authorizationExpiresAt||Date.parse(transaction.authorizationExpiresAt)>now));
 const [authorization]=authorizations;
 if(state.capturable&&['AUTHORIZED','PARTIALLY_PAID'].includes(order.displayFinancialStatus)&&authorizations.length===1&&
  capturable>0&&capturable<=outstanding&&capturable===amountIn(authorization.amountSet,currency)&&
  capturable===amountIn(authorization.totalUnsettledSet,currency)&&
  !transactions.some(transaction=>transaction.parentTransaction?.id===authorization.id&&['CAPTURE','VOID'].includes(transaction.kind)&&transaction.status!=='FAILURE')){
  actions.capture={revision,amount:capturable,currency,parentId:authorization.id,gateway:authorization.formattedGateway||authorization.gateway};
 }

 const suggestions=state.suggestedRefund?.suggestedTransactions||[];
 const refundOwed=state.edited&&funds?.outstanding<0&&outstanding<0;
 if(refund&&state.refundable&&!['RETURN_REQUESTED','IN_PROGRESS','INSPECTION_COMPLETE'].includes(state.returnStatus)&&suggestions.length&&(refundOwed||funds.outstanding===0&&outstanding===0)){
  const available=amountIn(state.suggestedRefund.maximumRefundableSet,currency);
  const orderMaximum=refundOwed?Math.min(available,-outstanding):available;
  const tenders=suggestions.map(suggestion=>{
   const original=transactions.find(transaction=>transaction.id===suggestion.parentTransaction?.id);
   const allowed=amountIn(suggestion.maximumRefundableSet,currency),paid=amountIn(original?.amountSet,currency);
   if(suggestion.kind!=='SUGGESTED_REFUND'||!original||!['CAPTURE','SALE'].includes(original.kind)||original.status!=='SUCCESS'||
    (original.test===true)!==developmentTest||original.manualPaymentGateway||!suggestion.gateway||suggestion.gateway!==original.gateway||!(allowed>0&&paid>0))return null;
   return {parentId:original.id,amount:Math.min(allowed,paid,orderMaximum),gateway:original.gateway,gatewayName:original.formattedGateway||original.gateway};
  });
  if(orderMaximum>0&&tenders.every(Boolean)&&new Set(tenders.map(tender=>tender.parentId)).size===tenders.length){
   const amount=tenders.reduce((sum,tender)=>Math.min(orderMaximum,sum+tender.amount),0);
   actions.refund={revision,amount,currency,tenders:tenders.sort((a,b)=>a.parentId.localeCompare(b.parentId))};
  }
 }
 return {attempt,actions,transactions,digest};
}

async function persistAttempt(api,orderId,attempt,digest){
 const result=await atomicWrite(api,[{ownerId:orderId,namespace:'$app',key:KEY,type:'json',value:JSON.stringify(attempt),compareDigest:digest}]);
 const next=result.metafields?.[0]?.compareDigest;
 if(!next)throw Error(t('orderMessages.payments.noAttempt'));
 return next;
}

export function refundAllocation(quote,amounts){
 const errors={},allocations=[];
 let amount=0;
 for(const tender of quote.tenders){
  const {parentId,gateway}=tender,raw=String(amounts?.[parentId]??'').trim();
  if(!raw)continue;
  let value;
  try{value=toMinor(raw,quote.currency);}
  catch{errors[parentId]='Enter a valid amount in '+quote.currency+'.';continue;}
  if(value<0||value>tender.amount){errors[parentId]=t('orderMessages.payments.refundLimit');continue;}
  if(value){allocations.push({parentId,gateway,amount:value});amount+=value;}
 }
 return {amount,allocations,errors,valid:amount>0&&amount<=quote.amount&&!Object.keys(errors).length};
}

export async function executeOrderPayment(id,kind,expected,values={},api=admin){
 if(!['invoice','capture','refund'].includes(kind))throw Error(t('orderMessages.payments.unsupported'));
 const order=await getOrder(id,api);
 const {actions,digest,transactions}=await readOrderPayments(order,api),quote=actions[kind];
 if(!quote||JSON.stringify(quote)!==JSON.stringify(expected))throw Error(t('orderMessages.payments.changed'));
 const {amount:maximum,currency,parentId}=quote;
 let amount=maximum,allocations;
 if(kind==='refund'){
  const amounts=values.amounts??(quote.tenders.length===1?{[quote.tenders[0].parentId]:values.amount}:{});
  if(Object.keys(amounts).some(id=>!quote.tenders.some(tender=>tender.parentId===id)))throw Error(t('orderMessages.payments.changed'));
  const allocation=refundAllocation(quote,amounts);
  if(!allocation.valid)throw Error(Object.values(allocation.errors)[0]||t('orderMessages.payments.refundLimit'));
  ({amount,allocations}=allocation);
 }
 const attempt={version:1,id:globalThis.crypto.randomUUID(),kind,status:'pending',createdAt:new Date().toISOString(),amount,currency,parentId,allocations,priorTransactions:transactions.map(transaction=>transaction.id)};
 const next=await persistAttempt(api,id,attempt,digest);
 try{
  const latestOrder=await getOrder(id,api);
  const latest=await loadPaymentActions(latestOrder,api,Date.now(),attempt.id);
  const available=latest.actions[kind];
  // The reservation can change Order.updatedAt. Compare the actionable payment details with the confirmed quote.
  if(latest.digest!==next||latest.attempt?.id!==attempt.id||latest.attempt.status!=='pending'||!available||
   JSON.stringify({...available,revision:quote.revision})!==JSON.stringify(quote)){
   throw Error(t('orderMessages.payments.changed'));
  }
 }catch(error){
  await persistAttempt(api,id,{...attempt,status:'rejected'},next);
  throw error;
 }
 try{
  let payload,transaction,resultId,refund;
  if(kind==='invoice'){
   ({orderInvoiceSend:payload}=await api(invoiceMutation,{id,email:{to:quote.recipient}}));
   resultId=payload?.order?.id;
  }else if(kind==='capture'){
   ({orderCapture:payload}=await api(captureMutation,{input:{id,parentTransactionId:parentId,currency,amount:moneyInput(amount,currency)}}));
   transaction=payload?.transaction;
   resultId=transaction?.id;
  }else{
   const note=String(values.note||'').trim();
   ({refundCreate:payload}=await api(refundMutation,{key:attempt.id,input:{orderId:id,currency,allowOverRefunding:false,
    discrepancyReason:'OTHER',notify:values.notify===true,...(note?{note}:{}),
    transactions:allocations.map(allocation=>({orderId:id,parentId:allocation.parentId,gateway:allocation.gateway,kind:'REFUND',amount:moneyInput(allocation.amount,currency)}))}}));
   resultId=payload?.refund?.id;
   if(resultId)refund=refundStatus(allocations,payload.refund.transactions?.nodes||[],currency);
  }
  const status=resultId?(kind==='invoice'||transaction?.status==='SUCCESS'?'completed':transaction?.status==='FAILURE'?'rejected':'pending'):
   payload?.userErrors?.length?'rejected':'pending';
  const result={...attempt,status,transactionId:transaction?.id,...refund};
  await persistAttempt(api,id,result,next);
  return {...result,error:payload?.userErrors?.map(item=>item.message).join(' · ')||''};
 }catch{
  throw Error(NETWORK_ERROR);
 }
}

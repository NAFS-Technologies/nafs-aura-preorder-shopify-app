import {admin,toMinor} from './shopify.mjs';
import {atomicWrite,privateWrite} from './storage.mjs';
import {financials,getOrder,isDevelopmentTestOrder,orderProof} from './store-v2.mjs';
import {paymentInProgress,cancellationInProgress,editInProgress} from './order-action-locks.mjs';

const page='pageInfo{hasNextPage}';
const money='shopMoney{amount currencyCode}';
const bothMoney=money+' presentmentMoney{amount currencyCode}';
const summary='id name status createdAt totalQuantity';
const nativeLine='fulfillmentLineItem{id lineItem{id title variantTitle}}';
const reasonFields='nodes{id name deleted} pageInfo{hasNextPage endCursor}';
const result='return{id status} userErrors{message}';
const lock='currentAppInstallation{id state:metafield(namespace:"aura_preorders",key:$key){value compareDigest} cancellation:metafield(namespace:"aura_preorders",key:$cancelKey){value} itemEdit:metafield(namespace:"aura_preorders",key:$editKey){value}}';
export const RETURNS_LIST='query AuraReturns($id:ID!,$key:String!,$cancelKey:String!,$editKey:String!){order(id:$id){id closedAt totalReceivedSet{'+money+'} paymentAction:metafield(namespace:"$app",key:"preorder_payment_action_v1"){value} returns(first:50){nodes{'+summary+'} '+page+'}} '+lock+'}';
export const RETURNABLE_LINES='query AuraReturnableLines($id:ID!){returnableFulfillments(orderId:$id,first:6){nodes{returnableFulfillmentLineItems(first:25){nodes{quantity '+nativeLine+'} '+page+'}} '+page+'} returnReasonDefinitions(first:250,query:"deleted:false"){'+reasonFields+'}}';
export const RETURN_REASON_PAGE='query AuraReturnReasonPage($after:String!){returnReasonDefinitions(first:250,query:"deleted:false",after:$after){'+reasonFields+'}}';
export const RETURN_DETAIL='query AuraReturn($id:ID!){return(id:$id){'+summary+' order{id totalReceivedSet{'+money+'}} exchangeLineItems(first:1){nodes{id}} refunds(first:1){nodes{id}} returnLineItems(first:25){nodes{...on ReturnLineItem{id quantity processableQuantity processedQuantity refundedQuantity returnReasonNote returnReasonDefinition{name} '+nativeLine+'}} '+page+'} reverseFulfillmentOrders(first:4){nodes{id status thirdPartyConfirmation{__typename} lineItems(first:25){nodes{id totalQuantity dispositions{quantity type} fulfillmentLineItem{id}} '+page+'} reverseDeliveries(first:5){nodes{id deliverable{...on ReverseDeliveryShippingDeliverable{tracking{number carrierName url} label{publicFileUrl}}}} '+page+'}} '+page+'}}}';
export const RETURN_LOCATIONS='query AuraReturnLocations{locations(first:50,includeInactive:false,includeLegacy:false){nodes{id name isActive} '+page+'}}';
export const RETURN_QUOTE='query AuraReturnQuote($id:ID!,$items:[SuggestedOutcomeReturnLineItemInput!]!){return(id:$id){id status suggestedFinancialOutcome(returnLineItems:$items,exchangeLineItems:[],refundMethodAllocation:ORIGINAL_PAYMENT_METHODS){maximumRefundable{'+bothMoney+'} financialTransfer{...on RefundReturnOutcome{suggestedTransactions{kind amountSet{'+bothMoney+'} parentTransaction{id status kind test}}}}}}}';
export const RETURN_DEF={
 create:['returnCreate','mutation AuraReturnCreate($input:ReturnInput!){returnCreate(returnInput:$input){'+result+'}}'],
 approve:['returnApproveRequest','mutation AuraReturnApprove($input:ReturnApproveRequestInput!){returnApproveRequest(input:$input){'+result+'}}'],
 decline:['returnDeclineRequest','mutation AuraReturnDecline($input:ReturnDeclineRequestInput!){returnDeclineRequest(input:$input){'+result+'}}'],
 cancel:['returnCancel','mutation AuraReturnCancel($id:ID!){returnCancel(id:$id){'+result+'}}'],
 close:['returnClose','mutation AuraReturnClose($id:ID!){returnClose(id:$id){'+result+'}}'],
 process:['returnProcess','mutation AuraReturnProcess($input:ReturnProcessInput!){returnProcess(input:$input){'+result+'}}']
};
export const DECLINE_REASONS=[
 {value:'RETURN_PERIOD_ENDED',label:'Return period ended'},
 {value:'FINAL_SALE',label:'Final sale'},
 {value:'OTHER',label:'Other'}
];
const gid=(id,type)=>typeof id==='string'&&new RegExp('^gid://shopify/'+type+'/[0-9]+$').test(id);
const uncertain='Shopify did not confirm the return change. Review the order in Shopify before taking another action.';
const stale='The return or payment details changed. Close this form and review the latest information before trying again.';
const getKey=id=>{
 if(!gid(id,'Order'))throw Error('Invalid order.');
 return 'aura_return_write_'+id.split('/').at(-1);
};
const nodes=(connection,label)=>{
 if(!Array.isArray(connection?.nodes)||connection.pageInfo?.hasNextPage!==false)throw Error(label+' exceed the details available here. Open the order in Shopify.');
 return connection.nodes;
};
const selectedNote=(value,max)=>{
 const note=String(value||'').trim();
 if(note.length>max)throw Error('Enter a note of '+max+' characters or fewer.');
 return note;
};
const amount=(bag,currency)=>bag?.currencyCode===currency?toMinor(bag.amount,currency):NaN;
function assertPaid(order,gross){
 const f=financials(order),proof=orderProof(order);
 const paid=amount(gross?.shopMoney,f.currency);
 if(!proof||(order.test&&!isDevelopmentTestOrder(order))||order.cancelledAt||f.mixed||!order.paymentTerms?.id||f.outstanding!==0||
  !['PAID','PARTIALLY_REFUNDED','REFUNDED'].includes(order.displayFinancialStatus)||!(paid>0&&paid>=f.total)){
  throw Error('Returns in Aura require a fully paid, dedicated preorder. Check this order in Shopify.');
 }
 return proof;
}
function readLock(raw){
 const state=raw?JSON.parse(raw.value):null;
 if(state!==null&&!['idle','started'].includes(state.phase))throw Error('The return operation record is unavailable. Open the order in Shopify.');
 return state?.phase==='started';
}
async function readList(orderId,api){
 const key=getKey(orderId),suffix=orderId.split('/').at(-1),{order,currentAppInstallation:app}=await api(RETURNS_LIST,{id:orderId,key,cancelKey:'unpaid_cancel_'+suffix,editKey:'item_edit_'+suffix});
 if(order?.id!==orderId||!app?.id||!Array.isArray(order.returns?.nodes))throw Error('Shopify returns are unavailable.');
 return {order,owner:app.id,field:{key,raw:app.state},locked:readLock(app.state),conflict:paymentInProgress(order.paymentAction)||cancellationInProgress(app.cancellation)||editInProgress(app.itemEdit)};
}
export async function listOrderReturns(orderId,api=admin){
 const {order,locked,conflict}=await readList(orderId,api);
 return {returns:order.returns.nodes,hasMore:order.returns.pageInfo.hasNextPage,locked:locked||conflict};
}
async function returnWrite(orderId,kind,prepare,api){
 const {owner,field,locked,conflict}=await readList(orderId,api);
 if(locked||conflict)throw Error(uncertain);
 const {metafields}=await atomicWrite(api,[privateWrite(owner,field,{phase:'started'})]);
 const digest=metafields?.[0]?.compareDigest;
 if(!digest)throw Error(uncertain);
 const release=()=>atomicWrite(api,[privateWrite(owner,{key:field.key,raw:{compareDigest:digest}},{phase:'idle'})]);
 let variables;
 try{
  const before=await readList(orderId,api);
  if(before.conflict||before.field.raw?.compareDigest!==digest)throw Error(stale);
  variables=await prepare();
  const after=await readList(orderId,api);
  if(after.conflict||after.field.raw?.compareDigest!==digest)throw Error(stale);
 }
 catch(error){await release();throw error;}
 const [key,query]=RETURN_DEF[kind];
 let response;
 // Leave a durable reservation after an ambiguous Shopify response to prevent repeating a return or refund.
 try{response=(await api(query,variables))[key];}
 catch{throw Error(uncertain);}
 if(response?.userErrors?.length&&!response.return?.id){
  await release();
  throw Error(response.userErrors.map(error=>error.message).join('. '));
 }
 if(!response?.return?.id||response.userErrors?.length)throw Error(uncertain);
 try{await release();}catch{throw Error(uncertain);}
 return response.return;
}

export async function prepareReturnCreation(orderId,api=admin){
 const [record,state,{returnableFulfillments,returnReasonDefinitions}]=await Promise.all([
  getOrder(orderId,api),readList(orderId,api),api(RETURNABLE_LINES,{id:orderId})
 ]);
 const proof=assertPaid(record,state.order.totalReceivedSet);
 const allowed=new Set(proof.lines.map(line=>line.id));
 const items=nodes(returnableFulfillments,'Returnable shipments').flatMap(row=>nodes(row.returnableFulfillmentLineItems,'Returnable items'))
  .filter(row=>row.quantity>0&&allowed.has(row.fulfillmentLineItem.lineItem.id))
  .map(({quantity,fulfillmentLineItem:{id,lineItem}})=>({id,quantity,title:lineItem.title,variant:lineItem.variantTitle}));
 const reasons=[],seen=new Set();
 let current=returnReasonDefinitions;
 while(current?.pageInfo?.hasNextPage===true){
  const after=current.pageInfo.endCursor;
  if(!after||seen.has(after))throw Error('Shopify could not load the return reasons.');
  seen.add(after);
  reasons.push(...current.nodes.filter(reason=>!reason.deleted));
  ({returnReasonDefinitions:current}=await api(RETURN_REASON_PAGE,{after}));
 }
 reasons.push(...nodes(current,'Return reasons').filter(reason=>!reason.deleted));
 const revision=JSON.stringify([record.updatedAt,state.order.closedAt,items.map(({id,quantity})=>[id,quantity])]);
 return {items,reasons,revision,reopensOrder:!!state.order.closedAt};
}
function lineSelections(items,input){
 const byId=new Map(items.map(item=>[item.id,item]));
 if(!Array.isArray(input)||!input.length||input.length>items.length)throw Error('Choose one or more return items.');
 const seen=new Set();
 return input.map(({id,quantity})=>{
  const item=byId.get(id);
  if(!item||seen.has(id)||!/^\d+$/.test(String(quantity))||!Number.isSafeInteger(Number(quantity))||quantity<1||quantity>item.quantity){
   throw Error('Choose whole quantities within Shopify’s available return quantities.');
  }
  seen.add(id);
  return {item,quantity:Number(quantity)};
 });
}
export async function createOrderReturn(orderId,input,api=admin){
 const note=selectedNote(input.note,255);
 return returnWrite(orderId,'create',async()=>{
  const preview=await prepareReturnCreation(orderId,api);
  if(preview.revision!==input.revision)throw Error(stale);
  if(input.reason&&!preview.reasons.some(reason=>reason.id===input.reason))throw Error('Choose an active Shopify return reason.');
  const lines=lineSelections(preview.items,input.lines).map(({item,quantity})=>({
   fulfillmentLineItemId:item.id,quantity,...(input.reason?{returnReasonDefinitionId:input.reason}:{}),...(note?{returnReasonNote:note}:{})
  }));
  return {input:{orderId,returnLineItems:lines}};
 },api);
}

async function details(orderId,returnId,api){
 if(!gid(returnId,'Return'))throw Error('Invalid return.');
 const [record,{return:result}]=await Promise.all([getOrder(orderId,api),api(RETURN_DETAIL,{id:returnId})]);
 if(result?.id!==returnId||result.order?.id!==orderId)throw Error('This return does not belong to this preorder.');
 const proof=orderProof(record),allowed=new Set(proof.lines.map(line=>line.id));
 const nativeItems=nodes(result.returnLineItems,'Return items');
 const belongs=nativeItems.length>0&&nativeItems.every(line=>allowed.has(line.fulfillmentLineItem?.lineItem?.id));
 const routes=nodes(result.reverseFulfillmentOrders,'Reverse shipments');
 const deliveries=routes.flatMap(route=>route.reverseDeliveries.nodes);
 const items=nativeItems.filter(line=>line.id).map(line=>({
  id:line.id,title:line.fulfillmentLineItem.lineItem.title,variant:line.fulfillmentLineItem.lineItem.variantTitle,
  quantity:line.quantity,processable:line.processableQuantity,processed:line.processedQuantity,refunded:line.refundedQuantity,
  reason:line.returnReasonDefinition?.name||'',note:line.returnReasonNote||''
 }));
 const simple=belongs&&!result.exchangeLineItems.nodes.length&&!routes.some(route=>route.thirdPartyConfirmation);
 const revision=JSON.stringify([record.updatedAt,result.status,items,routes,result.refunds.nodes]);
 let writable=false;
 try{assertPaid(record,result.order.totalReceivedSet);writable=simple;}catch{}
 const actions=[];
 if(writable&&result.status==='REQUESTED')actions.push('approve','decline');
 if(writable&&result.status==='OPEN'){
  if(items.some(item=>item.processable>0))actions.push('process');
  else actions.push('close');
  if(!result.refunds.nodes.length&&items.every(item=>!item.processed&&!item.refunded)&&
   !deliveries.length&&!routes.some(route=>route.reverseDeliveries.pageInfo.hasNextPage))actions.push('cancel');
 }
 return {result,record,items,deliveries,routes,nativeItems,actions,revision,simple};
}
export async function readOrderReturn(orderId,returnId,api=admin){
 const {result,items,deliveries,actions,revision,simple}=await details(orderId,returnId,api);
 return {name:result.name,status:result.status,items,deliveries,actions,revision,simple};
}
export async function changeOrderReturn(orderId,returnId,kind,input,api=admin){
 if(!['approve','decline','cancel','close'].includes(kind))throw Error('Unsupported return action.');
 return returnWrite(orderId,kind,async()=>{
  const preview=await details(orderId,returnId,api);
  if(preview.revision!==input.revision||!preview.actions.includes(kind))throw Error(stale);
  if(kind==='cancel'||kind==='close')return {id:returnId};
  const data={id:returnId,notifyCustomer:input.notifyCustomer===true};
  if(kind==='decline'){
   if(!DECLINE_REASONS.some(reason=>reason.value===input.reason))throw Error('Choose a reason for declining this return.');
   data.declineReason=input.reason;
   data.declineNote=selectedNote(input.note,500);
  }
  return {input:data};
 },api);
}

export async function returnLocations(api=admin){
 const {locations}=await api(RETURN_LOCATIONS);
 return nodes(locations,'Inventory locations').filter(location=>location.isActive);
}
async function quotedRefund(returnId,items,currency,developmentTest,api){
 const {return:result}=await api(RETURN_QUOTE,{id:returnId,items});
 const quote=result?.suggestedFinancialOutcome;
 const suggested=quote?.financialTransfer?.suggestedTransactions??[];
 if(result?.id!==returnId||result.status!=='OPEN'||!suggested.length)throw Error('Shopify could not quote an original-payment refund for these items.');
 const transactions=[],parents=new Set();
 let total=0;
 for(const row of suggested){
  const native=row.amountSet?.presentmentMoney,parent=row.parentTransaction;
  const value=amount(native,currency);
  if(!Number.isSafeInteger(value)||value<0)throw Error('Review this return’s currency and refund quote in Shopify.');
  if(value===0)continue;
  if(row.kind!=='SUGGESTED_REFUND'||parent?.status!=='SUCCESS'||!['SALE','CAPTURE'].includes(parent.kind)||
   (parent.test===true)!==developmentTest||!gid(parent.id,'OrderTransaction')||parents.has(parent.id)||
   amount(row.amountSet.shopMoney,currency)!==value)throw Error('This return uses a payment allocation that needs review in Shopify.');
  parents.add(parent.id);
  transactions.push({parentId:parent.id,transactionAmount:{amount:native.amount,currencyCode:currency}});
  total+=value;
 }
 if(!Number.isSafeInteger(total)||total<=0||!(total<=amount(quote.maximumRefundable.presentmentMoney,currency)))throw Error('Shopify did not confirm a refundable amount for these items.');
 return {total,currency,transactions};
}
async function preparedProcess(orderId,returnId,input,api){
 const preview=await details(orderId,returnId,api);
 if(preview.revision!==input.revision||!preview.actions.includes('process'))throw Error(stale);
 const choices=lineSelections(preview.items.map(item=>({...item,quantity:item.processable})),input.lines);
 const restock=input.disposition==='RESTOCKED';
 if(!restock&&input.disposition!=='NOT_RESTOCKED')throw Error('Choose how to handle the received items.');
 if(restock&&!(await returnLocations(api)).some(location=>location.id===input.location))throw Error('Choose an active restock location.');
 const reverse=preview.routes.flatMap(route=>nodes(route.lineItems,'Reverse shipment lines'));
 const returnLineItems=choices.map(({item,quantity})=>{
  const source=preview.nativeItems.find(line=>line.id===item.id).fulfillmentLineItem.id;
  const matched=reverse.filter(line=>line.fulfillmentLineItem?.id===source);
  const line=matched[0],available=line&&line.totalQuantity-line.dispositions.reduce((total,entry)=>total+entry.quantity,0);
  if(matched.length!==1||!(available>=quantity)||!gid(line?.id,'ReverseFulfillmentOrderLineItem'))throw Error('This receipt spans or exceeds the available reverse shipment. Manage the return in Shopify.');
  const disposition={reverseFulfillmentOrderLineItemId:line.id,quantity,dispositionType:input.disposition};
  return {id:item.id,quantity,dispositions:[restock?{...disposition,locationId:input.location}:disposition]};
 });
 const refund=input.refund===true?await quotedRefund(returnId,returnLineItems.map(({id,quantity})=>({id,quantity})),financials(preview.record).currency,isDevelopmentTestOrder(preview.record),api):null;
 return {returnLineItems,refund};
}
export async function quoteOrderReturn(orderId,returnId,input,api=admin){
 const {returnLineItems,refund}=await preparedProcess(orderId,returnId,input,api);
 return {total:refund?.total??0,currency:refund?.currency??'',confirmation:JSON.stringify([returnLineItems,refund])};
}
export async function processOrderReturn(orderId,returnId,input,api=admin){
 return returnWrite(orderId,'process',async()=>{
  const {returnLineItems,refund}=await preparedProcess(orderId,returnId,input,api);
  if(input.confirmation!==JSON.stringify([returnLineItems,refund]))throw Error('The return receipt or refund quote changed. Review the updated quote before confirming.');
  const transfer=refund?{financialTransfer:{issueRefund:{orderTransactions:refund.transactions}}}:{};
  return {input:{returnId,returnLineItems,...transfer,notifyCustomer:input.notifyCustomer===true}};
 },api);
}

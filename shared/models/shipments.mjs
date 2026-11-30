import {admin,toMinor,currencyDigits} from './shopify.mjs';
import {atomicWrite,privateWrite,readPrivate} from './storage.mjs';
import {getOrder} from './store-v2.mjs';
import {applyOperation,operationsState,receivingLines,eligibleForReceiving,hasOpenIssues} from './operations.mjs';
import {purchaseKey,purchaseState} from './purchase-orders.mjs';
import {allocationBalance} from './allocations.mjs';
import {recordIdPattern,cleanText} from './suppliers.mjs';
import {ALLOCATIONS_KEY,SHIPMENTS_KEY,allocationState,shipmentState,whole,requireDigest,operationWrite,localPaymentGuards,checkedShipmentGuards,reservedQuantity} from './procurement-state.mjs';
export const SHIPMENT_LINE_LIMIT=20;
export const shipmentName=s=>s.reference||'SHIP-'+s.id.slice(0,10).toUpperCase();
const accounted=l=>l.received+l.damaged+l.shortage;
export function shipmentStatus(s){
 if(s.cancelledAt)return 'Cancelled';
 if(s.closedAt)return s.lines.some(l=>l.damaged||l.shortage)?'Closed with exceptions':'Received';
 if(!s.departedAt)return 'Draft';
 if(s.lines.every(l=>accounted(l)===l.quantity))return 'Ready to close';
 return s.lines.some(l=>accounted(l)>0)?'Partially received':'In transit';
}
const decimal=(n,c)=>n===null?'':(n/10**currencyDigits(c)).toFixed(currencyDigits(c));
export function shipmentDraft(s){return {...s,costs:Object.fromEntries(Object.entries(s.costs).map(([k,n])=>[k,decimal(n,s.currency)])),costsFinal:!!s.costsFinalAt};}
function cost(value,currency){
 if(String(value??'').trim()==='')return null;
 const n=toMinor(String(value),currency);if(n<0||n>100000000000)throw Error('Enter nonnegative shipment costs.');return n;
}
function normalize(input){
 const currency=cleanText(input.currency,4).toUpperCase();if(!Intl.supportedValuesOf('currency').includes(currency))throw Error('Enter a valid shipment currency.');
 const eta=cleanText(input.eta,32);if(eta&&(!/^\d{4}-\d{2}-\d{2}$/.test(eta)||!Number.isFinite(Date.parse(eta))||new Date(eta+'T00:00:00Z').toISOString().slice(0,10)!==eta))throw Error('Select a valid arrival date.');
 const trackingUrl=cleanText(input.trackingUrl,600);if(trackingUrl){let url;try{url=new URL(trackingUrl);}catch{}if(url?.protocol!=='https:'||url.username||url.password)throw Error('Tracking links must be valid HTTPS URLs.');}
 const costs={freight:cost(input.costs?.freight,currency),duty:cost(input.costs?.duty,currency),other:cost(input.costs?.other,currency)};
 if(input.costsFinal&&Object.values(costs).some(n=>n===null))throw Error('Enter all final costs, including zero where none applies.');
 if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>SHIPMENT_LINE_LIMIT)throw Error('Select 1–'+SHIPMENT_LINE_LIMIT+' allocated order lines.');
 const ids=new Set(),lines=input.lines.map(l=>{if(!recordIdPattern.test(l.allocationId)||ids.has(l.allocationId))throw Error('Select each allocation once.');ids.add(l.allocationId);return {allocationId:l.allocationId,quantity:whole(l.quantity,'Shipment quantity',1)};});
 const reference=cleanText(input.reference,120),origin=cleanText(input.origin,160),destination=cleanText(input.destination,160);
 if(!reference||!origin||!destination)throw Error('Enter shipment reference, origin and destination.');
 return {reference,origin,destination,currency,eta,trackingUrl,carrier:cleanText(input.carrier,120),tracking:cleanText(input.tracking,120),note:cleanText(input.note,1000),costs,lines};
}
export async function shipments(api=admin){
 const {fields:[field]}=await readPrivate(api,[SHIPMENTS_KEY]);return {...shipmentState(field.value),digest:field.raw?.compareDigest??null};
}
function event(s,kind,note,at){return [...(s?.events||[]),{kind,note:cleanText(note),at}].slice(-100);}
function replace(state,next){return {...state,shipments:state.shipments.some(s=>s.id===next.id)?state.shipments.map(s=>s.id===next.id?next:s):[...state.shipments,next]};}
export async function saveShipment(id,input,expected,api=admin){
 if(!recordIdPattern.test(id))throw Error('Invalid shipment identifier.');
 const draft=normalize(input),{owner,fields:[field,allocationField]}=await readPrivate(api,[SHIPMENTS_KEY,ALLOCATIONS_KEY]);
 const state=shipmentState(field.value),ledger=allocationState(allocationField.value),previous=state.shipments.find(s=>s.id===id),at=new Date().toISOString();
 if(previous&&JSON.stringify(normalize(shipmentDraft(previous)))===JSON.stringify(draft)&&!!previous.costsFinalAt===!!input.costsFinal)return previous;
 requireDigest(field,expected);
 if(previous?.cancelledAt)throw Error('Cancelled shipments cannot be edited.');
 if(!previous&&state.shipments.length>=500)throw Error('Shipment register is full. Export and reconcile before continuing.');
 if(previous?.departedAt&&JSON.stringify(previous.lines.map(({allocationId,quantity})=>({allocationId,quantity})))!==JSON.stringify(draft.lines))throw Error('Shipment quantities are fixed after departure.');
 if(previous?.departedAt&&(JSON.stringify(previous.costs)!==JSON.stringify(draft.costs)||previous.currency!==draft.currency||!!previous.costsFinalAt!==!!input.costsFinal)&&!cleanText(input.changeNote))throw Error('Add a reason for changing shipment costs.');
 const lines=draft.lines.map(line=>{
  const allocation=ledger.allocations.find(a=>a.id===line.allocationId&&!a.releasedAt);
  if(!allocation)throw Error('An allocation was released or is unavailable. Refresh before saving.');
  const other=reservedQuantity(state.shipments.filter(s=>s.id!==id),line.allocationId);
  if(other+line.quantity>allocation.quantity)throw Error('Shipment quantity exceeds the allocation remaining across shipments.');
  const old=previous?.lines.find(l=>l.allocationId===line.allocationId);
  return {...line,received:old?.received||0,damaged:old?.damaged||0,shortage:old?.shortage||0};
 });
 const next={...previous,...draft,lines,id,costsFinalAt:input.costsFinal?(previous?.costsFinalAt||at):null,createdAt:previous?.createdAt||at,updatedAt:at,departedAt:previous?.departedAt||null,closedAt:previous?.closedAt||null,cancelledAt:null,events:event(previous,previous?'updated':'created',input.changeNote,at)};
 await atomicWrite(api,[privateWrite(owner,field,replace(state,next)),privateWrite(owner,allocationField,ledger)]);return next;
}
export async function changeShipment(id,action,expected,api=admin){
 const {owner,fields:[field,allocationField]}=await readPrivate(api,[SHIPMENTS_KEY,ALLOCATIONS_KEY]);
 const state=shipmentState(field.value),ledger=allocationState(allocationField.value),s=state.shipments.find(x=>x.id===id),at=new Date().toISOString();
 if(!s)throw Error('Shipment was not found.');
 if(action.kind==='depart'&&s.departedAt||action.kind==='close'&&s.closedAt||action.kind==='cancel'&&s.cancelledAt)return s;
 requireDigest(field,expected);
 if(s.cancelledAt||s.closedAt)throw Error('This shipment is already closed.');
 let next={...s,updatedAt:at,events:event(s,action.kind,action.note,at)},guards=[];
 if(action.kind==='depart'){
  const linked=s.lines.map(l=>ledger.allocations.find(a=>a.id===l.allocationId&&!a.releasedAt));
  if(linked.some(a=>!a))throw Error('A shipment allocation is unavailable.');
  for(const orderId of new Set(linked.map(a=>a.orderId))){
   const order=await getOrder(orderId,api);if(!eligibleForReceiving(order)||hasOpenIssues(order))throw Error('A linked order requires payment or exception review before departure.');
   const items=receivingLines(order);
   for(const a of linked.filter(a=>a.orderId===orderId)){
    const target=items.find(x=>x.line.id===a.lineId);
    if(!target||target.line.variant?.id!==a.variantId||allocationBalance(ledger.allocations,{orderId,lineId:a.lineId,required:target.required,received:target.received}).overbooked)throw Error('Current order demand changed. Reconcile its quantities and allocations before departure.');
   }
   guards.push(operationWrite(order,operationsState(order)),...localPaymentGuards(order));
  }
  checkedShipmentGuards(guards);
  next.departedAt=at;
 }else if(action.kind==='cancel'){
  if(s.lines.some(l=>accounted(l)>0))throw Error('A shipment with receipts or losses cannot be cancelled.');
  if(!cleanText(action.note))throw Error('Enter a cancellation reason.');next.cancelledAt=at;
 }else if(action.kind==='close'){
  if(!s.departedAt||s.lines.some(l=>accounted(l)!==l.quantity))throw Error('Account for every unit as received, damaged or short before closing.');
  next.closedAt=at;
  const all=replace(state,next).shipments;
  ledger.allocations=ledger.allocations.map(a=>({...a,failed:all.filter(x=>x.closedAt&&!x.cancelledAt).reduce((n,x)=>n+x.lines.filter(l=>l.allocationId===a.id).reduce((q,l)=>q+l.damaged+l.shortage,0),0)}));
 }else throw Error('Unsupported shipment action.');
 await atomicWrite(api,[privateWrite(owner,field,replace(state,next)),privateWrite(owner,allocationField,ledger),...guards]);return next;
}
export async function receiveShipment(id,allocationId,input,expected,api=admin){
 const {owner,fields:[field,allocationField]}=await readPrivate(api,[SHIPMENTS_KEY,ALLOCATIONS_KEY]);
 const state=shipmentState(field.value),ledger=allocationState(allocationField.value),s=state.shipments.find(x=>x.id===id),line=s?.lines.find(l=>l.allocationId===allocationId),a=ledger.allocations.find(x=>x.id===allocationId&&!x.releasedAt);
 if(!line||!a)throw Error('Shipment allocation was not found.');
 const amounts={received:whole(input.received,'Good units'),damaged:whole(input.damaged,'Damaged units'),shortage:whole(input.shortage,'Short units')};
 if(Object.keys(amounts).every(k=>amounts[k]===line[k]))return s;
 requireDigest(field,expected);
 if(!s.departedAt||s.cancelledAt||s.closedAt)throw Error('Only open, departed shipments can receive goods.');
 if(accounted(amounts)>line.quantity)throw Error('Received, damaged and short units exceed the shipment quantity.');
 const note=cleanText(input.note),correction=Object.keys(amounts).some(k=>amounts[k]<line[k]);
 if((correction||amounts.damaged>line.damaged||amounts.shortage>line.shortage)&&!note)throw Error('Add details for damage, shortage or a correction.');
 const {fields:[poField]}=await readPrivate(api,[purchaseKey(a.purchaseId)]),po=purchaseState(poField.value,a.purchaseId),poLine=po?.lines.find(l=>l.id===a.variantId),order=await getOrder(a.orderId,api);
 if(!poLine||po.cancelledAt||!po.orderedAt)throw Error('The source purchase order requires review.');
 if(!eligibleForReceiving(order))throw Error('The linked order is no longer eligible for receiving. Review its payment or cancellation.');
 const target=receivingLines(order).find(x=>x.line.id===a.lineId);
 if(!target||target.line.variant?.id!==a.variantId)throw Error('The order line no longer matches the shipment.');
 const orderApplied=ledger.allocations.filter(x=>x.orderId===a.orderId&&x.lineId===a.lineId).reduce((n,x)=>n+x.received,0),poApplied=ledger.allocations.filter(x=>x.purchaseId===a.purchaseId&&x.variantId===a.variantId).reduce((n,x)=>n+x.received,0);
 if(orderApplied>target.received||poApplied>poLine.received)throw Error('Receipt totals changed outside shipments. Reconcile before receiving.');
 const delta=amounts.received-line.received;
 if(a.received+delta<0||a.received+delta>a.quantity-(a.failed||0)||poLine.received+delta<0||poLine.received+delta>poLine.quantity)throw Error('Receipt exceeds the source allocation or purchase order.');
 const at=new Date().toISOString();let ops=applyOperation(order,{kind:'receive',lineId:a.lineId,quantity:target.received+delta,note:note||shipmentName(s)},at);
 for(const [key,type] of [['damaged','Damage'],['shortage','Shortage']])if(amounts[key]>line[key]){
  ops=applyOperation({...order,operations:{value:JSON.stringify(ops)}},{kind:'issue',id:'s_'+id+'_'+allocationId.slice(0,16)+'_'+key[0]+amounts[key],type,note:shipmentName(s)+': '+amounts[key]+' '+key+' units. '+note},at);
 }
 const next={...s,updatedAt:at,lastReceivedAt:at,lines:s.lines.map(l=>l.allocationId===allocationId?{...l,...amounts,updatedAt:at}:l),events:event(s,correction?'receipt corrected':'received',note||shipmentName(s),at)};
 const nextLedger={...ledger,allocations:ledger.allocations.map(x=>x.id===a.id?{...x,received:a.received+delta,updatedAt:at}:x)};
 const nextPo={...po,updatedAt:at,lastReceivedAt:at,lines:po.lines.map(l=>l.id===a.variantId?{...l,received:l.received+delta}:l)};
 await atomicWrite(api,[privateWrite(owner,field,replace(state,next)),privateWrite(owner,allocationField,nextLedger),privateWrite(owner,poField,nextPo),operationWrite(order,ops),...localPaymentGuards(order)]);return next;
}
// No conversion: an unknown cost or different currency makes this component unavailable.
export function shipmentCosts(s){const values=Object.values(s.costs);return {currency:s.currency,total:values.every(n=>n!==null)?values.reduce((a,b)=>a+b,0):null,final:!!s.costsFinalAt};}

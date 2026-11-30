// Operational records are separate from Shopify payments and fulfillment.
// The only authority for money, purchases and line quantities is Shopify.
import {admin,csvCell} from './shopify.mjs';
import {atomicWrite} from './storage.mjs';
import {localPaymentGuards} from './local-ledger.mjs';
import {collectReport,reportWindow} from './native-report.mjs';
import {getOrder,listOrders,financials,isDevelopmentTestOrder,orderStatus,orderProof,planRate} from './store-v2.mjs';
export const ISSUE_TYPES=['Supplier cancellation','Damage','Shortage','Variant change','Delivery delay','Payment review','Other'];
export const ORDER_VIEWS=['All','Pending','Request confirmed','Confirmed','Arrived','Delivered','Cancelled','Needs review','Open issues'];
export function operationsState(order){
 let value=null;try{value=JSON.parse(order?.operations?.value||'null');}catch{throw Error('Invalid preorder operations record.');}
 if(value!==null&&(value.version!==1||!Array.isArray(value.receipts)||!Array.isArray(value.issues)||!Array.isArray(value.events)))throw Error('Invalid preorder operations record.');
 return value||{version:1,receipts:[],issues:[],events:[],snapshot:null};
}
export function eligibleForReceiving(order,{allowDevelopmentTest=false}={}){
 if(order.test&&!(allowDevelopmentTest&&isDevelopmentTestOrder(order)))return false;
 const f=financials(order,{allowDevelopmentTest});
 return !order.cancelledAt&&!f.review&&f.verified&&orderStatus(order)!=='Delivered';
}
export function lineSnapshot(order,at){
 const proof=orderProof(order);
 if(!proof||proof.mixed)throw Error('Order line classification requires review.');
 return {capturedAt:at,lines:proof.lines.map(l=>({id:l.id,title:l.title,variant:l.variantTitle||'',sku:l.sku||'',vendor:l.vendor||'',quantity:l.quantity,originalUnitPrice:l.originalUnitPriceSet?.shopMoney||null,planId:l.sellingPlan?.sellingPlanId,advanceRate:planRate(l)})),currency:financials(order).currency};
}
const clean=(value,max=500)=>String(value||'').trim().slice(0,max);
const recordId=value=>String(value||'');
function quantity(value){const n=Number(value);if(value===''||!Number.isSafeInteger(n)||n<0)throw Error('Enter a whole nonnegative quantity.');return n;}
export function receivingLines(order){
 const state=operationsState(order),proof=orderProof(order);
 if(!proof||proof.mixed)throw Error('Order line classification requires review.');
 return proof.lines.map(line=>{
  const required=quantity(line.currentQuantity??line.quantity);
  const received=state.receipts.find(r=>r.lineId===line.id)?.quantity??0;
  return {line,required,received,outstanding:Math.max(0,required-received),overReceived:received>required};
 });
}
export function applyOperation(order,operation,at=new Date().toISOString()){
 const {kind}=operation;
 if(order.cancelledAt||order.test&&(kind!=='receive'||!isDevelopmentTestOrder(order)))throw Error('Test and cancelled orders cannot be changed here.');
 const previous=operationsState(order),next={...previous,receipts:[...previous.receipts],issues:[...previous.issues],events:[...previous.events]};
 const note=clean(operation.note);
 let event;
 if(kind==='receive'){
  if(!eligibleForReceiving(order,{allowDevelopmentTest:true}))throw Error('Only payment-verified, eligible preorders can be received.');
  const target=receivingLines(order).find(x=>x.line.id===operation.lineId);
  if(!target)throw Error('Order line not found.');
  const amount=quantity(operation.quantity);
  if(amount>target.required)throw Error('Received quantity exceeds current order quantity.');
  if(amount===target.received)return previous;
  if(amount<target.received&&!note)throw Error('Add a note for a quantity correction.');
  next.receipts=next.receipts.filter(r=>r.lineId!==target.line.id);
  if(amount)next.receipts.push({lineId:target.line.id,quantity:amount,updatedAt:at});
  event={kind,lineId:target.line.id,label:target.line.title,from:target.received,to:amount,note,at};
 }else if(kind==='issue'){
  if(!ISSUE_TYPES.includes(operation.type)||!note)throw Error('Select an issue type and enter details.');
  if(next.issues.length>=100)throw Error('Issue history limit reached. Review the native order.');
  const id=recordId(operation.id);
  if(!/^[a-zA-Z0-9_-]{8,80}$/.test(id))throw Error('Invalid issue ID.');
  if(next.issues.some(i=>i.id===id))return previous;
  next.issues.push({id,type:operation.type,details:note,status:'Open',createdAt:at});
  event={kind,label:operation.type,note,at};
 }else if(kind==='resolve'){
  const index=next.issues.findIndex(i=>i.id===operation.id);
  if(index<0)throw Error('Issue not found.');
  if(next.issues[index].status==='Resolved')return previous;
  if(!note)throw Error('Enter a resolution note.');
  next.issues[index]={...next.issues[index],status:'Resolved',resolution:note,resolvedAt:at};
  event={kind,label:next.issues[index].type,note,at};
 }else if(kind==='note'){
  if(!note)throw Error('Enter an internal note.');
  event={kind,label:'Internal note',note,at};
 }else throw Error('Unsupported operation.');
 if(!next.snapshot){const proof=orderProof(order);if(proof&&!proof.mixed)next.snapshot=lineSnapshot(order,at);}
 next.events=[...next.events,event].slice(-100);
 return next;
}
export async function saveOperation(id,operation,expectedDigest,api=admin){
 const order=await getOrder(id,api);
 if((order.operations?.compareDigest??null)!==expectedDigest)throw Error('Order operations changed elsewhere. Refresh before editing.');
 const previous=operationsState(order),next=applyOperation(order,operation);
 if(JSON.stringify(next)===JSON.stringify(previous))return previous;
 await atomicWrite(api,[{ownerId:order.id,namespace:'custom',key:'aura_preorder_operations_v1',type:'json',value:JSON.stringify(next),compareDigest:expectedDigest},...localPaymentGuards(order)]);
 return next;
}
export function hasOpenIssues(order){return operationsState(order).issues.some(i=>i.status==='Open');}
export function matchesWorklist(order,view,exportStatus){
 if(view==='Needs review')return financials(order).review;
 if(view==='Open issues')return hasOpenIssues(order);
 return view==='All'||orderStatus(order)===view;
}
export function groupProcurement(orders){
 const groups=new Map(),excluded=[];
 for(const order of orders){
  if(!eligibleForReceiving(order))continue;
  const state=operationsState(order);
  if(state.issues.some(i=>i.status==='Open'))excluded.push({id:order.id,name:order.name,reason:'Open issue — review before purchasing'});
  for(const item of receivingLines(order)){
   const line=item.line;if(!item.required&&!item.received)continue;
   if(item.overReceived)excluded.push({id:order.id,name:order.name,reason:'Received quantity exceeds current order quantity — review before purchasing'});
   // Never merge deleted variants or similar-looking products by name/SKU alone.
   const key=line.variant?.id||line.id;
   let g=groups.get(key);
   if(!g){g={key,title:line.title,variant:line.variantTitle||'',sku:line.sku||'',vendor:line.vendor||'',required:0,received:0,outstanding:0,overReceived:0,orders:[]};groups.set(key,g);}
   g.required+=item.required;g.received+=item.received;g.outstanding+=item.outstanding;g.overReceived+=Math.max(0,item.received-item.required);
   g.orders.push({id:order.id,name:order.name,lineId:line.id,required:item.required,received:item.received});
  }
 }
 return {groups:[...groups.values()].sort((a,b)=>a.vendor.localeCompare(b.vendor)||a.title.localeCompare(b.title)),excluded};
}
export async function operationalReport(from,to,api=admin){
 reportWindow(from,to);
 const summaries=await collectReport(cursor=>listOrders(cursor,api,{from,to}),{limit:40});
 const candidates=summaries.filter(o=>!o.test&&!o.cancelledAt&&['Request confirmed','Confirmed','Arrived'].includes(orderStatus(o)));
 if(candidates.length>150)throw Error('More than 150 eligible orders. Choose a shorter date range.');
 const orders=[],unavailable=[];
 // Read authoritative order details before grouping. Errors are displayed and never counted as zero.
 for(let i=0;i<candidates.length;i+=4){
  const results=await Promise.all(candidates.slice(i,i+4).map(async row=>{try{return {order:await getOrder(row.id,api)}}catch(e){return {error:{id:row.id,name:row.name,reason:e.message}}}}));
  for(const result of results){
   if(result.error){unavailable.push(result.error);continue;}
   const order=result.order;if(!eligibleForReceiving(order)){if(!order.cancelledAt&&!order.test&&orderStatus(order)!=='Delivered')unavailable.push({id:order.id,name:order.name,reason:'Payment or eligibility changed; review the order.'});continue;}
   orders.push(order);
  }
 }
 const result=groupProcurement(orders);
 return {...result,unavailable,verifiedOrders:orders.filter(eligibleForReceiving).length};
}
export function purchaseCsv(groups){
 const columns=['Vendor','Product','Variant','SKU','Required','Received','Outstanding','Over received'];
 return [columns.map(csvCell).join(','),...groups.map(g=>[g.vendor,g.title,g.variant,g.sku,g.required,g.received,g.outstanding,g.overReceived].map(csvCell).join(','))].join('\r\n');
}

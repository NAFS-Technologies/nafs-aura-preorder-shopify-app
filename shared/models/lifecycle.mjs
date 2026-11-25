import {cents} from "./preorders.mjs";
export const remainingQuantity=l=>l.quantity-(l.cancelledQuantity||0);
export const payableTotal=r=>r.items.reduce((sum,l)=>sum+remainingQuantity(l)*l.unitCents,0);
export const netReceived=r=>(r.receivedCents||0)-(r.refundedCents||0);
export const balanceDue=r=>Math.max(0,payableTotal(r)-netReceived(r));
export const creditDue=r=>Math.max(0,netReceived(r)-payableTotal(r));
const allowed=(r)=>{if(r.status!=="confirmed")throw Error("Only confirmed requests can enter manual processing.");};
const reasonOf=reason=>{if(typeof reason!=="string"||!reason.trim())throw Error("A reason is required.");return reason.trim().slice(0,250);};
function lineOf(r,id){const l=r.items.find(l=>l.id===id);if(!l)throw Error("Line does not exist.");return l;}
const count=n=>{n=Number(n);if(!Number.isInteger(n)||n<0||n>10)throw Error("Use a whole quantity from 0 to 10.");return n;};
function changed(r,items){return {items,procurementRevision:(r.procurementRevision||0)+1,exportedAt:null};}
export function procurementChange(r,id,ordered,received,note){
  allowed(r);const l=lineOf(r,id),o=count(ordered),v=count(received);
  if(o<(l.orderedQuantity||0)||v<(l.receivedQuantity||0)||v>o||o>remainingQuantity(l))throw Error("Quantities must progress from ordered to received and cannot exceed active quantity.");
  return changed(r,r.items.map(x=>x.id===id?{...x,orderedQuantity:o,receivedQuantity:v,procurementNote:reasonOf(note)}:x));
}
export function cancelLine(r,id,quantity,reason){
  allowed(r);const l=lineOf(r,id),n=count(quantity);
  if(!n||n>remainingQuantity(l)-(l.orderedQuantity||0))throw Error("Cancel only uncommitted units. Reconcile supplier commitments first.");
  return changed(r,r.items.map(x=>x.id===id?{...x,cancelledQuantity:(x.cancelledQuantity||0)+n,cancellationReason:reasonOf(reason)}:x));
}
export function financialEntry(r,{kind,amount,reference,reason,source="manual"}){
  allowed(r);
  const n=cents(amount),ref=reasonOf(reference),why=reasonOf(reason);
  if(!n||!["balance","refund"].includes(kind))throw Error("Invalid settlement.");
  if(r.paymentReference===ref||(r.ledger||[]).some(e=>e.reference===ref))throw Error("This transaction reference has already been recorded for this request.");
  if(kind==="balance"&&n>balanceDue(r))throw Error("Payment exceeds remaining merchandise balance.");
  if(kind==="refund"&&n>creditDue(r))throw Error("Refund exceeds verified credit due. Cancel unavailable units or reconcile policy first.");
  if(kind==="refund"&&r.mode==="native"&&source!=="shopify")throw Error("Native deposit refunds must be verified against Shopify transactions.");
  return {...(kind==="balance"?{receivedCents:(r.receivedCents||0)+n}:{refundedCents:(r.refundedCents||0)+n,...(source==="shopify"?{nativeRefundedCents:(r.nativeRefundedCents||0)+n}:{})}),ledger:[...(r.ledger||[]),{kind,cents:n,reference:ref,reason:why,source,at:new Date().toISOString()}],exportedAt:null,procurementRevision:(r.procurementRevision||0)+1};
}
export function completeRequest(r,reason){
  allowed(r);if(balanceDue(r)||creditDue(r)||r.items.some(l=>(l.receivedQuantity||0)!==remainingQuantity(l)))throw Error("Complete procurement and settle outstanding balance or credit before closing.");
  return {status:"completed",completedAt:new Date().toISOString(),completionReason:reasonOf(reason)};
}
export function progressOf(r){
  if(r.status==="completed")return "Completed";
  const active=r.items.filter(l=>remainingQuantity(l)>0);
  if(!active.length)return "All items cancelled";
  if(active.every(l=>(l.receivedQuantity||0)===remainingQuantity(l)))return "Ready for manual handoff";
  if(active.some(l=>(l.receivedQuantity||0)>0))return "Partially received";
  if(active.some(l=>(l.orderedQuantity||0)>0))return "Procurement in progress";
  return "Awaiting procurement";
}
export function procurementSummary(records){
  const groups=new Map();
  for(const r of records){if(!["confirmed","completed"].includes(r.status))continue;
    for(const l of r.items){const key=JSON.stringify([l.campaign,l.vendor,l.id]);const x=groups.get(key)||{campaign:l.campaign,vendor:l.vendor,sku:l.sku,variant:l.variant,title:l.title,required:0,ordered:0,received:0};x.required+=remainingQuantity(l);x.ordered+=l.orderedQuantity||0;x.received+=l.receivedQuantity||0;groups.set(key,x);}
  }
  return [...groups.values()].sort((a,b)=>[a.vendor,a.sku,a.variant].join().localeCompare([b.vendor,b.sku,b.variant].join()));
}

// A merchant-confirmed receipt ledger. These amounts never create Shopify payments.
import {toMinor} from './shopify.mjs';
export const LOCAL_ORDER_TAG='aura-preorder-manual-v1';
export const LOCAL_LEDGER_KEY='preorder_local_payments_v1';
export const LOCAL_METHODS=['bkash','nagad','bank','cash'];
export const localPaymentGuards=order=>order.localLedger?[{ownerId:order.id,namespace:'$app',key:LOCAL_LEDGER_KEY,type:'json',value:order.localLedger.value,compareDigest:order.localLedger.compareDigest??null}]:[];
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const validDate=s=>typeof s==='string'&&Number.isFinite(Date.parse(s));
export function localLedger(order){
 if(!order?.localLedger)return null;
 let l;try{l=JSON.parse(order.localLedger.value);}catch{throw Error('Local payment record is unreadable. Review the original record before continuing.');}
 if(l?.version!==1||l.mode!=='manual'||!integer(l.orderTotal)||!integer(l.requiredAdvance)||l.requiredAdvance<1||l.requiredAdvance>l.orderTotal||!Number.isInteger(l.revision)||l.revision<1||!validDate(l.dueAt)||!Array.isArray(l.lineSnapshot)||!l.lineSnapshot.length||!Array.isArray(l.entries)||!Array.isArray(l.events))throw Error('Local payment record is invalid.');
 if(l.entries.length>500||new Set(l.entries.map(e=>e.id)).size!==l.entries.length||l.entries.some(e=>!e.id||!['receipt','refund'].includes(e.kind)||!integer(e.amount)||e.amount<1||!LOCAL_METHODS.includes(e.method)||!e.reference||!validDate(e.at)))throw Error('Local receipt history is invalid.');
 return l;
}
export function localSnapshot(order){
 const money=order.currentTotalPriceSet?.shopMoney,currency=money?.currencyCode;
 if(!currency||!order.lineItems?.nodes?.length||order.lineItems.pageInfo?.hasNextPage)throw Error('Load the complete order before recording local payments.');
 const lines=order.lineItems.nodes.filter(l=>(l.currentQuantity??l.quantity)>0).map(l=>{
  const amount=l.discountedTotalSet?.shopMoney;
  if(!l.id||!l.variant?.id||!Number.isSafeInteger(l.currentQuantity??l.quantity)||amount?.currencyCode!==currency)throw Error('Order lines or currency need review.');
  return {id:l.id,variantId:l.variant.id,quantity:l.currentQuantity??l.quantity,amount:toMinor(amount.amount,currency)};
 }).sort((a,b)=>a.id.localeCompare(b.id));
 if(!lines.length)throw Error('This order has no active items.');
 return {currency,orderTotal:toMinor(money.amount,currency),lineSnapshot:lines};
}
export function localProof(order,ledger=localLedger(order)){
 if(!ledger||!order.tags?.includes(LOCAL_ORDER_TAG)||!order.tags?.includes('aura-preorder-order-v2'))return null;
 const snapshot=localSnapshot(order);
 if(snapshot.currency!==ledger.currency||snapshot.orderTotal!==ledger.orderTotal||JSON.stringify(snapshot.lineSnapshot)!==JSON.stringify(ledger.lineSnapshot))return null;
 const lines=order.lineItems.nodes.filter(l=>(l.currentQuantity??l.quantity)>0);
 if(lines.some(l=>l.sellingPlan||l.product&&!l.product.tags?.includes('aura-preorder-v2')))return null;
 return {lines,mixed:false,mode:'manual'};
}
export function ledgerTotals(ledger){
 let received=0,refunded=0;
 const refunds=new Map();
 for(const e of ledger.entries){if(e.kind==='receipt')received+=e.amount;else{refunded+=e.amount;refunds.set(e.receiptId,(refunds.get(e.receiptId)||0)+e.amount);}}
 if(!Number.isSafeInteger(received)||!Number.isSafeInteger(refunded))throw Error('Ledger totals exceed the safe range.');
 for(const [id,amount] of refunds){const receipt=ledger.entries.find(e=>e.id===id&&e.kind==='receipt');if(!receipt||amount>receipt.amount)throw Error('A refund exceeds its original receipt.');}
 const net=received-refunded;
 if(net<0||net>ledger.orderTotal)throw Error('Ledger balance needs review.');
 return {received,refunded,net,outstanding:ledger.orderTotal-net,advanceRemaining:Math.max(0,ledger.requiredAdvance-net)};
}
export function localFinancials(order,{allowDevelopmentTest=false,now=Date.now()}={}){
 const ledger=localLedger(order);if(!ledger)return null;
 const totals=ledgerTotals(ledger),native=order.netPaymentSet?.shopMoney;
 const nativeReceived=native?.currencyCode===ledger.currency?toMinor(native.amount,ledger.currency):null;
 const money=order.currentTotalPriceSet?.shopMoney,totalMatches=money?.currencyCode===ledger.currency&&toMinor(money.amount,ledger.currency)===ledger.orderTotal;
 const full=!!order.lineItems,proof=totalMatches&&order.tags?.includes(LOCAL_ORDER_TAG)&&order.tags?.includes('aura-preorder-order-v2')&&(!full||!!localProof(order,ledger));
 const reconciled=!!ledger.reconciliation&&nativeReceived===totals.net&&nativeReceived===ledger.orderTotal&&order.displayFinancialStatus==='PAID';
 const review=!proof||order.tags?.includes('aura-preorder-mixed')||nativeReceived===null||nativeReceived!==0&&!reconciled||order.displayFinancialStatus!=='PENDING'&&!reconciled||!!order.test&&!(allowDevelopmentTest&&order.developmentStore)||totals.net<0;
 return {...totals,ledger,review,verified:!review&&!order.cancelledAt&&totals.advanceRemaining===0,reconciled,overdue:!order.cancelledAt&&totals.advanceRemaining>0&&Date.parse(ledger.dueAt)<=now};
}
export function createLocalLedger(order,{rate,deadlineHours=24,now=new Date().toISOString()}={}){
 if(!Number.isInteger(rate)||rate<1||rate>99||!Number.isInteger(deadlineHours)||deadlineHours<1||deadlineHours>168||!validDate(now))throw Error('Choose a valid advance and payment period.');
 if(order.cancelledAt||order.test&&!order.developmentStore||order.displayFinancialStatus!=='PENDING'||order.paymentTerms?.id||toMinor(order.netPaymentSet.shopMoney.amount,order.netPaymentSet.shopMoney.currencyCode)!==0)throw Error('Enroll only an unpaid ordinary manual-payment order.');
 const snapshot=localSnapshot(order);
 if(snapshot.orderTotal<1||order.lineItems.nodes.some(l=>{let c;try{c=JSON.parse(l.product?.config?.value||'null');}catch{}return (l.currentQuantity??l.quantity)>0&&(l.sellingPlan||!l.product?.tags?.includes('aura-preorder-v2')||c?.version!==2||c.paymentMode!=='manual'||c.rate!==rate);}))throw Error('Every active item must be a dedicated local-payment preorder with the same advance rate.');
 return {version:1,mode:'manual',...snapshot,requiredAdvance:Math.max(1,Math.round(snapshot.orderTotal*rate/100)),rate,dueAt:new Date(Date.parse(order.createdAt)+deadlineHours*3600000).toISOString(),createdAt:now,revision:1,entries:[],events:[{id:'enrolled',kind:'enrolled',at:now,note:'Manual order enrolled; Shopify payment status unchanged.'}]};
}
export function applyLocalEntry(ledger,input,now=new Date().toISOString()){
 const id=String(input.id||''),reference=String(input.reference||'').trim().toUpperCase(),note=String(input.note||'').trim();
 if(!/^[a-zA-Z0-9_-]{8,80}$/.test(id)||!['receipt','refund'].includes(input.kind)||!LOCAL_METHODS.includes(input.method)||!/^[A-Z0-9][A-Z0-9 ._/-]{3,119}$/.test(reference)||!note||note.length>500||input.confirmed!==true||!validDate(now))throw Error('Confirm the actual transfer and provide its reference and review note.');
 const amount=toMinor(input.amount,ledger.currency);if(amount<1)throw Error('Enter a positive amount.');
 const previous=ledger.entries.find(e=>e.id===id);
 const fields={id,kind:input.kind,amount,reference,method:input.method,note,...(input.kind==='refund'?{receiptId:input.receiptId}:{})};
 if(previous){if(Object.keys(fields).every(k=>previous[k]===fields[k]))return ledger;throw Error('This operation identifier has already been used.');}
 if(ledger.reconciliation)throw Error('This ledger was reconciled to Shopify. Manage subsequent payments or refunds in Shopify.');
 if(ledger.entries.some(e=>e.method===input.method&&e.reference===reference))throw Error('This transfer reference is already recorded.');
 if(ledger.entries.length>=500)throw Error('The receipt limit is reached. Export and review this order.');
 const next={...ledger,revision:ledger.revision+1,entries:[...ledger.entries,{...fields,at:now}]};ledgerTotals(next);return next;
}
export function extendLocalDeadline(ledger,dueAt,note,now=new Date().toISOString()){
 const text=String(note||'').trim();
 if(!validDate(dueAt)||Date.parse(dueAt)<=Date.parse(ledger.dueAt)||Date.parse(dueAt)<=Date.parse(now)||Date.parse(dueAt)>Date.parse(now)+90*86400000||!text||text.length>500)throw Error('Choose a later deadline within 90 days and explain the extension.');
 if(ledgerTotals(ledger).advanceRemaining===0)throw Error('The advance has already been received.');
 return {...ledger,dueAt:new Date(dueAt).toISOString(),revision:ledger.revision+1,events:[...ledger.events,{id:'extension-'+(ledger.revision+1),kind:'deadline_extended',at:now,previousDueAt:ledger.dueAt,dueAt:new Date(dueAt).toISOString(),note:text}].slice(-200)};
}

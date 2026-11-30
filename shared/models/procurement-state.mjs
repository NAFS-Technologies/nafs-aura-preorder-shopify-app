import {recordIdPattern} from './suppliers.mjs';
export const ALLOCATIONS_KEY='procurement_allocations_v1',SHIPMENTS_KEY='procurement_shipments_v1';
export function registry(value,key){
 if(value===null)return {version:1,[key]:[]};
 if(value.version!==1||!Array.isArray(value[key])||value[key].some(x=>!recordIdPattern.test(x.id))||new Set(value[key].map(x=>x.id)).size!==value[key].length||value.revision!==undefined&&(!Number.isSafeInteger(value.revision)||value.revision<0))throw Error('Procurement records require review.');
 return value;
}
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;
export function allocationState(value){
 const state=registry(value,'allocations');
 if(state.allocations.some(a=>!recordIdPattern.test(a.purchaseId)||!/^gid:\/\/shopify\/Order\/\d+$/.test(a.orderId)||!/^gid:\/\/shopify\/LineItem\/\d+$/.test(a.lineId)||!/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(a.variantId)||!count(a.quantity)||!a.quantity||!count(a.received)||!count(a.failed||0)||a.received+(a.failed||0)>a.quantity))throw Error('Allocation records require review.');
 return state;
}
export function shipmentState(value){
 const state=registry(value,'shipments');
 if(state.shipments.some(s=>!Array.isArray(s.lines)||!s.lines.length||new Set(s.lines.map(l=>l.allocationId)).size!==s.lines.length||s.lines.some(l=>!recordIdPattern.test(l.allocationId)||![l.quantity,l.received,l.damaged,l.shortage].every(count)||!l.quantity||l.received+l.damaged+l.shortage>l.quantity)||!s.costs||['freight','duty','other'].some(k=>s.costs[k]!==null&&(!Number.isSafeInteger(s.costs[k])||s.costs[k]<0))))throw Error('Shipment records require review.');
 return state;
}
export const activeAllocations=state=>state.allocations.filter(a=>!a.releasedAt);
export function whole(value,label,min=0,max=1000000){
 const n=Number(value);
 if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(n)||n<min||n>max)throw Error(label+' must be a whole number from '+min+' to '+max+'.');
 return n;
}
export function requireDigest(field,expected){if((field.raw?.compareDigest??null)!==expected)throw Error('Procurement changed elsewhere. Refresh before continuing.');}
export const operationWrite=(order,state)=>({ownerId:order.id,namespace:'custom',key:'aura_preorder_operations_v1',type:'json',value:JSON.stringify(state),compareDigest:order.operations?.compareDigest??null});
export {localPaymentGuards} from './local-ledger.mjs';
export function touchRegistry(state){const revision=(state.revision||0)+1;if(!Number.isSafeInteger(revision))throw Error('Procurement revision requires review.');return {...state,revision};}
export function checkedShipmentGuards(guards){if(guards.length+2>25)throw Error('This shipment exceeds 25 atomic state checks. Split it into smaller shipments (at most 11 distinct manual-payment orders) before departure.');return guards;}
export function reservedQuantity(shipments,id){return shipments.filter(s=>!s.cancelledAt).reduce((sum,s)=>sum+s.lines.filter(l=>l.allocationId===id).reduce((n,l)=>n+l.quantity,0),0);}

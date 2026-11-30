import {recordIdPattern} from './suppliers.mjs';
export const ALLOCATIONS_KEY='procurement_allocations_v1',SHIPMENTS_KEY='procurement_shipments_v1';
export function registry(value,key){
 if(value===null)return {version:1,[key]:[]};
 if(value.version!==1||!Array.isArray(value[key])||value[key].some(x=>!recordIdPattern.test(x.id))||new Set(value[key].map(x=>x.id)).size!==value[key].length)throw Error('Procurement records require review.');
 return value;
}
export const allocationState=value=>registry(value,'allocations');
export const shipmentState=value=>registry(value,'shipments');
export const activeAllocations=state=>state.allocations.filter(a=>!a.releasedAt);
export function whole(value,label,min=0,max=1000000){
 const n=Number(value);
 if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(n)||n<min||n>max)throw Error(label+' must be a whole number from '+min+' to '+max+'.');
 return n;
}
export function requireDigest(field,expected){if((field.raw?.compareDigest??null)!==expected)throw Error('Procurement changed elsewhere. Refresh before continuing.');}
export const operationWrite=(order,state)=>({ownerId:order.id,namespace:'custom',key:'aura_preorder_operations_v1',type:'json',value:JSON.stringify(state),compareDigest:order.operations?.compareDigest??null});
export function reservedQuantity(shipments,id){return shipments.filter(s=>!s.cancelledAt).reduce((sum,s)=>sum+s.lines.filter(l=>l.allocationId===id).reduce((n,l)=>n+l.quantity-(s.closedAt?(l.shortage||0)+(l.damaged||0):0),0),0);}

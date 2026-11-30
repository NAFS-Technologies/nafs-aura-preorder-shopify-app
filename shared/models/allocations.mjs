import {admin} from './shopify.mjs';
import {atomicWrite,privateWrite,readPrivate} from './storage.mjs';
import {getOrder,financials} from './store-v2.mjs';
import {eligibleForReceiving,receivingLines,operationsState,hasOpenIssues} from './operations.mjs';
import {purchaseKey,purchaseState,purchaseStatus} from './purchase-orders.mjs';
import {recordIdPattern,cleanText} from './suppliers.mjs';
import {ALLOCATIONS_KEY,SHIPMENTS_KEY,allocationState,shipmentState,activeAllocations,whole,requireDigest,operationWrite,localPaymentGuards,reservedQuantity} from './procurement-state.mjs';

export async function allocations(api=admin){
 const {fields:[field]}=await readPrivate(api,[ALLOCATIONS_KEY]);
 return {...allocationState(field.value),digest:field.raw?.compareDigest??null};
}
export function allocationBalance(items,{orderId,lineId,purchaseId,variantId,required,received}){
 const matching=items.filter(a=>!a.releasedAt&&(orderId?a.orderId===orderId&&a.lineId===lineId:a.purchaseId===purchaseId&&a.variantId===variantId));
 const booked=matching.reduce((n,a)=>n+a.quantity-(orderId?(a.failed||0):0),0),applied=matching.reduce((n,a)=>n+a.received,0);
 if(applied>received)throw Error('Received quantities changed outside shipments. Reconcile the order before allocating.');
 const manual=received-applied;
 return {booked,applied,manual,available:Math.max(0,required-manual-booked),overbooked:Math.max(0,manual+booked-required)};
}
export async function changeAllocation(action,expected,api=admin){
 if(!recordIdPattern.test(action.id||'')||!recordIdPattern.test(action.purchaseId||''))throw Error('Invalid allocation or purchase order identifier.');
 const {owner,fields:[field,poField,shipmentField]}=await readPrivate(api,[ALLOCATIONS_KEY,purchaseKey(action.purchaseId),SHIPMENTS_KEY]);
 const state=allocationState(field.value),previous=state.allocations.find(a=>a.id===action.id),at=new Date().toISOString();
 if(previous&&previous.purchaseId!==action.purchaseId)throw Error('An allocation cannot move between purchase orders.');
 if(action.kind==='release'&&previous?.releasedAt)return previous;
 const amount=action.kind==='save'?whole(action.quantity,'Allocation quantity',1):0;
 if(action.kind==='save'&&previous&&!previous.releasedAt&&previous.quantity===amount&&previous.orderId===action.orderId&&previous.lineId===action.lineId&&previous.variantId===action.variantId)return previous;
 requireDigest(field,expected);
 const po=purchaseState(poField.value,action.purchaseId);
 if(!po)throw Error('Purchase order was not found.');
 const shipments=shipmentState(shipmentField.value).shipments;
 let next;
 if(action.kind==='release'){
  if(!previous)throw Error('Allocation was not found.');
  if(previous.received||reservedQuantity(shipments,previous.id))throw Error('Cancel unreceived shipments before releasing this allocation. Received allocations stay linked for cost reporting.');
  const note=cleanText(action.note);if(!note)throw Error('Add a reason for releasing this allocation.');
  next={...previous,releasedAt:at,releaseReason:note,updatedAt:at};
  await atomicWrite(api,[privateWrite(owner,field,{...state,allocations:state.allocations.map(a=>a.id===next.id?next:a)}),privateWrite(owner,poField,po),privateWrite(owner,shipmentField,shipmentState(shipmentField.value))]);
  return next;
 }
 if(action.kind!=='save')throw Error('Unsupported allocation action.');
 if(previous&&(previous.releasedAt||previous.orderId!==action.orderId||previous.lineId!==action.lineId||previous.variantId!==action.variantId))throw Error('Create a new allocation for a different order line.');
 if(!['Ordered','Partially received'].includes(purchaseStatus(po)))throw Error('Mark the purchase order as ordered before allocating its open quantities.');
 const poLine=po.lines.find(l=>l.id===action.variantId);if(!poLine)throw Error('Purchase order variant was not found.');
 if(!/^gid:\/\/shopify\/Order\/\d+$/.test(action.orderId)||!/^gid:\/\/shopify\/LineItem\/\d+$/.test(action.lineId))throw Error('Select a Shopify order line.');
 const order=await getOrder(action.orderId,api);
 if(!eligibleForReceiving(order)||hasOpenIssues(order))throw Error('Allocation requires a payment-verified preorder without open issues. Refresh the requirements.');
 const item=receivingLines(order).find(x=>x.line.id===action.lineId);
 if(!item||item.line.variant?.id!==poLine.id)throw Error('The order line no longer matches this purchase variant.');
 const active=activeAllocations(state),without=active.filter(a=>a.id!==action.id);
 // The edited allocation keeps its existing receipts in the manual baseline.
 const demand=allocationBalance(without,{orderId:order.id,lineId:item.line.id,required:item.required,received:item.received-(previous?.received||0)});
 const supply=allocationBalance(without,{purchaseId:po.id,variantId:poLine.id,required:poLine.quantity,received:poLine.received-(previous?.received||0)});
 if(demand.overbooked||amount-(previous?.failed||0)>demand.available)throw Error('Allocation exceeds the unallocated quantity on this order line.');
 if(supply.overbooked||amount>supply.available)throw Error('Allocation exceeds the unallocated quantity on this purchase order.');
 if(amount<(previous?.received||0)+(previous?.failed||0)||amount<reservedQuantity(shipments,action.id))throw Error('Allocation cannot be reduced below received or shipment quantities.');
 if(!previous&&state.allocations.length>=3000)throw Error('Allocation register is full. Export and reconcile before continuing.');
 next={id:action.id,purchaseId:po.id,variantId:poLine.id,orderId:order.id,lineId:item.line.id,quantity:amount,received:previous?.received||0,failed:previous?.failed||0,orderName:cleanText(order.name,60),title:cleanText(item.line.title,255),currency:financials(order).currency,createdAt:previous?.createdAt||at,updatedAt:at,releasedAt:null};
 // One CAS transaction locks global demand, PO supply, shipment reservations and order receipts.
 await atomicWrite(api,[privateWrite(owner,field,{...state,allocations:previous?state.allocations.map(a=>a.id===next.id?next:a):[...state.allocations,next]}),privateWrite(owner,poField,po),privateWrite(owner,shipmentField,shipmentState(shipmentField.value)),operationWrite(order,operationsState(order)),...localPaymentGuards(order)]);
 return next;
}

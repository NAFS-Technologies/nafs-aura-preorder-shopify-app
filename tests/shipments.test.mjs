import test from 'node:test';
import assert from 'node:assert/strict';
import {allocations,changeAllocation,allocationBalance} from '../shared/models/allocations.mjs';
import {ALLOCATIONS_KEY,SHIPMENTS_KEY,reservedQuantity} from '../shared/models/procurement-state.mjs';
import {saveShipment,changeShipment,receiveShipment,shipments,shipmentStatus,shipmentCosts} from '../shared/models/shipments.mjs';
import {savePurchase,getPurchase,changePurchase,purchaseKey} from '../shared/models/purchase-orders.mjs';
import {procurementStore,purchaseId,variantId,nativeOrder} from './helpers/procurement-store.mjs';
const allocationId='c'.repeat(32),shipmentId='d'.repeat(32);
async function fixture(){
 const s=procurementStore(),order=nativeOrder();s.orders.set(order.id,order);
 await savePurchase(purchaseId,{supplier:'Factory',currency:'BDT',destination:'Dhaka',lines:[{id:variantId,title:'Dress',quantity:3,unitCost:'20'}]},null,s.api);
 await changePurchase(purchaseId,{kind:'order'},(await getPurchase(purchaseId,s.api)).digest,s.api);
 const a={kind:'save',id:allocationId,purchaseId,variantId,orderId:order.id,lineId:order.lineItems.nodes[0].id,quantity:2};
 await changeAllocation(a,(await allocations(s.api)).digest,s.api);
 const input={reference:'SHIP-1',origin:'China',destination:'Dhaka',currency:'BDT',eta:'2026-12-20',costs:{freight:'12',duty:'0',other:'0'},lines:[{allocationId,quantity:2}]};
 await saveShipment(shipmentId,input,(await shipments(s.api)).digest,s.api);
 const change=async(kind,note='')=>changeShipment(shipmentId,{kind,note},(await shipments(s.api)).digest,s.api);
 const receive=async(received,damaged=0,shortage=0,note='')=>receiveShipment(shipmentId,allocationId,{received,damaged,shortage,note},(await shipments(s.api)).digest,s.api);
 return {s,order,input,change,receive,a};
}
test('shipment receiving updates PO, concrete order line and allocation in one idempotent transaction',async()=>{
 const {s,order,change,receive}=await fixture();
 await assert.rejects(receive(1),/open, departed/);await change('depart');
 const old=(await shipments(s.api)).digest;
 await receive(1);
 assert.equal(s.read(purchaseKey(purchaseId)).lines[0].received,1);
 assert.equal(s.read(ALLOCATIONS_KEY).allocations[0].received,1);
 assert.equal(JSON.parse(order.operations.value).receipts[0].quantity,1);
 assert.equal(shipmentStatus(s.read(SHIPMENTS_KEY).shipments[0]),'Partially received');
 const writes=s.writes();await receiveShipment(shipmentId,allocationId,{received:1,damaged:0,shortage:0},old,s.api);assert.equal(s.writes(),writes);
 await assert.rejects(receive(3),/exceed/);await assert.rejects(change('close'),/every unit/);
 await receive(2);await change('close');assert.equal(shipmentStatus(s.read(SHIPMENTS_KEY).shipments[0]),'Received');
 await assert.rejects(receive(1,0,0,'Correction'),/open, departed/);
});
test('damage and shortage remain exceptions; closing frees replacement demand but consumes original supply',async()=>{
 const {s,order,change,receive,a}=await fixture();await change('depart');
 await assert.rejects(receive(1,1),/details/);await receive(1,1,0,'One damaged carton');
 assert.equal(JSON.parse(order.operations.value).issues[0].status,'Open');await change('close');
 const state=s.read(ALLOCATIONS_KEY),allocation=state.allocations[0];assert.equal(allocation.failed,1);assert.equal(allocation.received,1);
 assert.equal(reservedQuantity(s.read(SHIPMENTS_KEY).shipments,allocation.id),2);
 assert.equal(allocationBalance(state.allocations,{orderId:order.id,lineId:a.lineId,required:2,received:1}).available,1);
 assert.equal(allocationBalance(state.allocations,{purchaseId,variantId,required:3,received:1}).available,1);
 await assert.rejects(changeAllocation({...a,id:'e'.repeat(32),quantity:1},(await allocations(s.api)).digest,s.api),/open issues/);
 const ops=JSON.parse(order.operations.value);ops.issues[0].status='Resolved';order.operations={value:JSON.stringify(ops),compareDigest:'resolved'};
 await changeAllocation({...a,id:'e'.repeat(32),quantity:1},(await allocations(s.api)).digest,s.api);
 assert.equal(s.read(ALLOCATIONS_KEY).allocations.length,2);
});
test('shipment reservation prevents double dispatch; cancelling unreceived shipment frees capacity',async()=>{
 const {s,input,change}=await fixture(),other='e'.repeat(32);
 await assert.rejects(saveShipment(other,{...input,reference:'Duplicate'},(await shipments(s.api)).digest,s.api),/remaining across shipments/);
 await assert.rejects(change('cancel'),/reason/);await change('cancel','Carrier booking voided');
 await saveShipment(other,{...input,reference:'Replacement booking'},(await shipments(s.api)).digest,s.api);
 assert.equal((await shipments(s.api)).shipments.length,2);
});
test('departure rereads native demand after quantity, variant or unlinked receipt changes',async()=>{
 for(const mutate of [
  order=>{order.lineItems.nodes[0].currentQuantity=1;},
  order=>{order.lineItems.nodes[0].variant.id='gid://shopify/ProductVariant/2';},
  order=>{order.operations={value:JSON.stringify({version:1,receipts:[{lineId:order.lineItems.nodes[0].id,quantity:1}],events:[],issues:[]}),compareDigest:'manual-receipt'};}
 ]){
  const {s,order,change}=await fixture();mutate(order);const before=s.writes();await assert.rejects(change('depart'),/Current order demand changed/);assert.equal(s.writes(),before);assert.equal(s.read(SHIPMENTS_KEY).shipments[0].departedAt,null);
 }
});
test('receipt conflict never partially persists and corrections require notes',async()=>{
 const {s,order,change,receive}=await fixture();await change('depart');await receive(1);
 const before=s.read(SHIPMENTS_KEY),po=s.read(purchaseKey(purchaseId)),old=(await shipments(s.api)).digest;
 const api=async(q,v)=>{if(q.startsWith('mutation Atomic'))order.operations={...order.operations,compareDigest:'concurrent'};return s.api(q,v);};
 await assert.rejects(receiveShipment(shipmentId,allocationId,{received:2,damaged:0,shortage:0},old,api),/conflict/);
 assert.deepEqual(s.read(SHIPMENTS_KEY),before);assert.deepEqual(s.read(purchaseKey(purchaseId)),po);
 await assert.rejects(receive(0),/correction/);await receive(0,0,0,'Count corrected before handoff');
 assert.equal(s.read(ALLOCATIONS_KEY).allocations[0].received,0);
 assert.equal(JSON.parse(order.operations.value).receipts.length,0);
});
test('final costs distinguish unknown from zero and never convert currencies',async()=>{
 const {s,input,change}=await fixture();
 await assert.rejects(saveShipment(shipmentId,{...input,currency:'USDX'},(await shipments(s.api)).digest,s.api),/valid shipment currency/);
 await assert.rejects(saveShipment(shipmentId,{...input,eta:'2026-12-20-extra'},(await shipments(s.api)).digest,s.api),/valid arrival date/);
 assert.deepEqual(shipmentCosts(s.read(SHIPMENTS_KEY).shipments[0]),{currency:'BDT',total:1200,final:false});
 await change('depart');
 await assert.rejects(saveShipment(shipmentId,{...input,costsFinal:true},(await shipments(s.api)).digest,s.api),/reason/);
 const result=await saveShipment(shipmentId,{...input,costsFinal:true,changeNote:'Carrier invoice received'},(await shipments(s.api)).digest,s.api);
 assert.equal(shipmentCosts(result).final,true);
 await assert.rejects(saveShipment(shipmentId,{...input,costs:{freight:'',duty:'0',other:'0'},costsFinal:true,changeNote:'Invoice'},(await shipments(s.api)).digest,s.api),/all final costs/);
 const po=await getPurchase(purchaseId,s.api);await changePurchase(purchaseId,{kind:'costs',lines:[{id:variantId,unitCost:'21'}],shipping:'0',tax:'0',note:'Supplier invoice'},po.digest,s.api);
 assert.ok(s.read(purchaseKey(purchaseId)).costsFinalAt);assert.equal(s.read(purchaseKey(purchaseId)).lines[0].unitCost,2100);
});

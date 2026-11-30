import test from 'node:test';
import assert from 'node:assert/strict';
import {allocations,changeAllocation,allocationBalance} from '../shared/models/allocations.mjs';
import {ALLOCATIONS_KEY} from '../shared/models/procurement-state.mjs';
import {savePurchase,getPurchase,changePurchase,purchaseKey} from '../shared/models/purchase-orders.mjs';
import {procurementStore,purchaseId,variantId,nativeOrder} from './helpers/procurement-store.mjs';
export async function allocationFixture(){
 const s=procurementStore(),order=nativeOrder();s.orders.set(order.id,order);
 await savePurchase(purchaseId,{supplier:'Factory',currency:'BDT',destination:'Dhaka',lines:[{id:variantId,title:'Dress',quantity:3,unitCost:'20'}]},null,s.api);
 await changePurchase(purchaseId,{kind:'order'},(await getPurchase(purchaseId,s.api)).digest,s.api);
 const action={kind:'save',id:'c'.repeat(32),purchaseId,variantId,orderId:order.id,lineId:order.lineItems.nodes[0].id,quantity:1};
 const save=async(a=action)=>changeAllocation(a,(await allocations(s.api)).digest,s.api);
 return {s,order,action,save};
}
test('allocation reserves concrete demand across POs and serializes stale writers',async()=>{
 const {s,action,save}=await allocationFixture();
 const first=await save(),old=(await allocations(s.api)).digest;
 assert.equal(first.quantity,1);assert.equal(first.lineId,action.lineId);
 await save({...action,quantity:2});
 await assert.rejects(changeAllocation({...action,quantity:1},old,s.api),/changed elsewhere/);
 const po2='d'.repeat(32),po=s.read(purchaseKey(purchaseId));s.values.set(purchaseKey(po2),{value:JSON.stringify({...po,id:po2}),compareDigest:'second'});
 await assert.rejects(save({...action,id:'e'.repeat(32),purchaseId:po2}),/unallocated quantity on this order/);
 assert.equal(s.read(ALLOCATIONS_KEY).allocations.length,1);
 const n=s.writes();await changeAllocation({...action,quantity:2},old,s.api);assert.equal(s.writes(),n,'lost response retry is idempotent');
});
test('allocation rejects payment issues, incorrect variants, over supply and cancelled orders',async()=>{
 const {s,order,action,save}=await allocationFixture();
 order.cancelledAt='2026-11-27';await assert.rejects(save(),/payment-verified/);order.cancelledAt=null;
 order.operations={value:JSON.stringify({version:1,receipts:[],events:[],issues:[{status:'Open'}]}),compareDigest:'issues'};
 await assert.rejects(save(),/without open issues/);order.operations=null;
 await assert.rejects(save({...action,variantId:'gid://shopify/ProductVariant/2'}),/variant/);
 const po=s.read(purchaseKey(purchaseId));po.lines[0].quantity=1;s.values.set(purchaseKey(purchaseId),{value:JSON.stringify(po),compareDigest:'smaller-supply'});
 await assert.rejects(save({...action,quantity:2}),/unallocated quantity on this purchase/);
});
test('manual receipts reduce allocatable demand and release protects purchase cancellation',async()=>{
 const {s,order,action,save}=await allocationFixture();
 order.operations={value:JSON.stringify({version:1,receipts:[{lineId:action.lineId,quantity:1}],events:[],issues:[]}),compareDigest:'manual'};
 await assert.rejects(save({...action,quantity:2}),/unallocated quantity on this order/);
 await save();
 const change=kind=>changePurchase(purchaseId,{kind,variantId,received:1},s.values.get(purchaseKey(purchaseId)).compareDigest,s.api);
 await assert.rejects(change('cancel'),/Release allocations/);await assert.rejects(change('receive'),/through their shipment/);
 await save({...action,kind:'release',note:'Supplier unable to supply'});await change('cancel');
 assert.ok(s.read(purchaseKey(purchaseId)).cancelledAt);
 assert.throws(()=>allocationBalance([{orderId:order.id,lineId:action.lineId,quantity:1,received:1}],{orderId:order.id,lineId:action.lineId,required:2,received:0}),/Reconcile/);
});
test('a concurrent manual receipt conflicts atomically without booking stale demand',async()=>{
 const {s,order,action}=await allocationFixture();let raced=false;
 const api=async(q,v)=>{if(q.startsWith('mutation Atomic')&&!raced){raced=true;order.operations={value:JSON.stringify({version:1,receipts:[{lineId:action.lineId,quantity:2}],events:[],issues:[]}),compareDigest:'racing-receipt'};}return s.api(q,v);};
 await assert.rejects(changeAllocation(action,(await allocations(s.api)).digest,api),/conflict/);
 assert.equal(s.read(ALLOCATIONS_KEY).allocations.length,0);
});

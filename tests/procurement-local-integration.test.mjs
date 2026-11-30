import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {nativeOrder,money,procurementStore,purchaseId,variantId} from './helpers/procurement-store.mjs';
import {createLocalLedger,applyLocalEntry,localPaymentGuards} from '../shared/models/local-ledger.mjs';
import {getOrder,financials,setOrderStatus} from '../shared/models/store-v2.mjs';
import {eligibleForReceiving,saveOperation} from '../shared/models/operations.mjs';
import {fulfillmentBlocker} from '../shared/models/order-fulfillment.mjs';
import {atomicWrite} from '../shared/models/storage.mjs';
import {savePurchase,getPurchase,changePurchase,purchaseKey} from '../shared/models/purchase-orders.mjs';
import {changeAllocation,allocations} from '../shared/models/allocations.mjs';
import {shipments,saveShipment,changeShipment,receiveShipment} from '../shared/models/shipments.mjs';
import {ALLOCATIONS_KEY,SHIPMENTS_KEY} from '../shared/models/procurement-state.mjs';
const aId='c'.repeat(32),sId='d'.repeat(32);
function manualOrder(id='1'){
 const o=nativeOrder(id,{tags:['aura-preorder-order-v2','aura-preorder-manual-v1'],displayFinancialStatus:'PENDING',paymentTerms:null,netPaymentSet:money('0'),totalOutstandingSet:money('100')});
 delete o.lineItems.nodes[0].sellingPlan;o.lineItems.nodes[0].product.config={value:JSON.stringify({version:2,paymentMode:'manual',rate:50})};
 const ledger=applyLocalEntry(createLocalLedger(o,{rate:50}),{id:'receipt_01',kind:'receipt',method:'bkash',amount:'50',reference:'RECEIPT01',note:'Bank settlement verified',confirmed:true});
 const value=JSON.stringify(ledger);o.localLedger={value,compareDigest:createHash('sha256').update(value).digest('hex')};return o;
}
async function fixture(){
 const s=procurementStore(),o=manualOrder();s.orders.set(o.id,o);
 await savePurchase(purchaseId,{supplier:'Factory',currency:'BDT',destination:'Dhaka',lines:[{id:variantId,title:'Dress',quantity:3,unitCost:'20'}]},null,s.api);
 await changePurchase(purchaseId,{kind:'order'},(await getPurchase(purchaseId,s.api)).digest,s.api);
 const action={kind:'save',id:aId,purchaseId,variantId,orderId:o.id,lineId:o.lineItems.nodes[0].id,quantity:1};
 const allocate=()=>changeAllocation(action,s.values.get(ALLOCATIONS_KEY).compareDigest,s.api);
 const manifest=()=>saveShipment(sId,{reference:'MANUAL-1',origin:'China',destination:'Dhaka',currency:'BDT',lines:[{allocationId:aId,quantity:1}],costs:{freight:'0',duty:'0',other:'0'}},s.values.get(SHIPMENTS_KEY)?.compareDigest??null,s.api);
 const depart=()=>changeShipment(sId,{kind:'depart'},s.values.get(SHIPMENTS_KEY).compareDigest,s.api);
 return {s,o,action,allocate,manifest,depart};
}
test('fresh manual advance permits sourcing with zero native cash but cannot permit fulfillment',async()=>{
 const {s,o,action,allocate,manifest,depart}=await fixture();
 const fresh=await getOrder(o.id,s.api),f=financials(fresh);assert.equal(f.received,0);assert.equal(f.localReceived,5000);assert.equal(f.verified,true);assert.equal(eligibleForReceiving(fresh),true);assert.match(fulfillmentBlocker(fresh),/full balance/);
 await allocate();await manifest();await depart();await receiveShipment(sId,aId,{received:1,damaged:0,shortage:0},(await shipments(s.api)).digest,s.api);
 assert.equal(s.read(purchaseKey(purchaseId)).lines[0].received,1);assert.equal(financials(await getOrder(o.id,s.api)).received,0);assert.match(fulfillmentBlocker(await getOrder(o.id,s.api)),/full balance/);
 o.lineItems.nodes[0].currentQuantity=1;
 assert.equal(eligibleForReceiving(await getOrder(o.id,s.api)),false);
 await assert.rejects(changeAllocation({...action,id:'e'.repeat(32)},(await allocations(s.api)).digest,s.api),/payment-verified/);
});
test('local refund racing the final procurement write invalidates every advance-dependent action',async t=>{
 for(const kind of ['allocate','depart','receive'])await t.test(kind,async()=>{
  const {s,o,action,allocate,manifest,depart}=await fixture();if(kind!=='allocate'){await allocate();await manifest();}if(kind==='receive')await depart();
  const before=[s.read(ALLOCATIONS_KEY),s.read(SHIPMENTS_KEY),s.read(purchaseKey(purchaseId)),structuredClone(o.operations)];let raced=false;
  const api=async(q,v)=>{
   if(q.startsWith('mutation Atomic')&&!raced){raced=true;const ledger=applyLocalEntry(JSON.parse(o.localLedger.value),{id:'refund_01',kind:'refund',method:'bkash',amount:'50',reference:'REFUND01',receiptId:'receipt_01',note:'Confirmed bank refund',confirmed:true});await atomicWrite(s.api,[{...localPaymentGuards(o)[0],value:JSON.stringify(ledger)}]);}
   return s.api(q,v);
  };
  const write=()=>kind==='allocate'?changeAllocation(action,s.values.get(ALLOCATIONS_KEY).compareDigest,api):kind==='depart'?changeShipment(sId,{kind:'depart'},s.values.get(SHIPMENTS_KEY).compareDigest,api):receiveShipment(sId,aId,{received:1,damaged:0,shortage:0},s.values.get(SHIPMENTS_KEY).compareDigest,api);
  await assert.rejects(write,/conflict/);assert.equal(financials(await getOrder(o.id,s.api)).verified,false);
  assert.deepEqual([s.read(ALLOCATIONS_KEY),s.read(SHIPMENTS_KEY),s.read(purchaseKey(purchaseId)),o.operations],before,'no partial procurement state persists');
 });
});
test('departure checks the atomic field limit before writing and retains native capacity',async()=>{
 async function make(count,manual){
  const allocations=[],lines=[],orders=[];
  for(let i=1;i<=count;i++){const o=manual?manualOrder(String(i)):nativeOrder(String(i)),id=i.toString(16).padStart(32,'0');orders.push(o);allocations.push({id,purchaseId,variantId,orderId:o.id,lineId:o.lineItems.nodes[0].id,quantity:1,received:0,failed:0});lines.push({allocationId:id,quantity:1,received:0,damaged:0,shortage:0});}
  const s=procurementStore({[ALLOCATIONS_KEY]:{version:1,allocations},[SHIPMENTS_KEY]:{version:1,shipments:[{id:sId,lines,costs:{freight:0,duty:0,other:0},currency:'BDT',departedAt:null}]}});for(const o of orders)s.orders.set(o.id,o);return s;
 }
 const tooMany=await make(12,true);await assert.rejects(changeShipment(sId,{kind:'depart'},tooMany.values.get(SHIPMENTS_KEY).compareDigest,tooMany.api),/25 atomic state checks/);assert.equal(tooMany.writes(),0);
 for(const [n,manual] of [[11,true],[20,false]]){const s=await make(n,manual);const result=await changeShipment(sId,{kind:'depart'},s.values.get(SHIPMENTS_KEY).compareDigest,s.api);assert.ok(result.departedAt);assert.ok(s.writes()<=25);}
});
test('local refund prevents a simultaneous receipt or customer-visible status transition',async t=>{
 for(const kind of ['receive','status'])await t.test(kind,async()=>{
  const s=procurementStore(),o=manualOrder();s.orders.set(o.id,o);let raced=false;
  const api=async(q,v)=>{
   if(q.startsWith('mutation Atomic')&&!raced){
    raced=true;
    const ledger=applyLocalEntry(JSON.parse(o.localLedger.value),{id:'refund_02',kind:'refund',method:'bkash',amount:'50',reference:'REFUND02',receiptId:'receipt_01',note:'Confirmed bank refund',confirmed:true});
    await atomicWrite(s.api,[{...localPaymentGuards(o)[0],value:JSON.stringify(ledger)}]);
   }
   return s.api(q,v);
  };
  await assert.rejects(kind==='receive'?saveOperation(o.id,{kind:'receive',lineId:o.lineItems.nodes[0].id,quantity:1},null,api):setOrderStatus(o.id,'Confirmed',api),/conflict/);
  assert.equal(o.operations,undefined);assert.equal(o.config,undefined);assert.equal(o.customerProgress,undefined);assert.equal(financials(await getOrder(o.id,s.api)).verified,false);
 });
});

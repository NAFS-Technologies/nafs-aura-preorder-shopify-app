import test from 'node:test';
import assert from 'node:assert/strict';
import {apportionMinor,cashBuckets,landedCosts,summarizeBusiness,businessAnalytics,BUSINESS_PRODUCTS_QUERY} from '../shared/models/advanced-analytics.mjs';
import {ALLOCATIONS_KEY,SHIPMENTS_KEY} from '../shared/models/procurement-state.mjs';
import {purchaseKey,changePurchase,getPurchase} from '../shared/models/purchase-orders.mjs';
import {procurementStore,purchaseId,variantId,nativeOrder,money} from './helpers/procurement-store.mjs';
const aId='c'.repeat(32),sId='d'.repeat(32),campaignId='gid://shopify/Collection/1';
function data(){
 const order=nativeOrder('1',{taxesIncluded:false,customer:{displayName:'PRIVATE CUSTOMER'}}),po={version:1,id:purchaseId,currency:'BDT',supplier:'Factory',supplierId:'b'.repeat(32),orderedAt:'2026-11-26T01:00:00Z',arrival:'2026-12-10',lastReceivedAt:null,shipping:100,tax:100,lines:[{id:variantId,title:'Dress',quantity:2,received:0,unitCost:2000}]};
 const allocation={id:aId,purchaseId,orderId:order.id,lineId:order.lineItems.nodes[0].id,variantId,quantity:2,received:0,failed:0};
 const shipment={id:sId,currency:'BDT',costs:{freight:300,duty:0,other:0},lines:[{allocationId:aId,quantity:2,received:0,damaged:0,shortage:0}],departedAt:'2026-11-27T00:00:00Z'};
 return {orders:[order],purchases:[po],allocations:[allocation],shipments:[shipment],campaigns:[{id:campaignId,title:'Winter'}],productCampaigns:new Map([['gid://shopify/Product/1',campaignId]]),from:'2026-11-01',to:'2026-11-30',asOf:'2026-11-30T00:00:00Z'};
}
test('landed cost allocations conserve exact minor units with large amounts and stable ties',()=>{
 assert.deepEqual([...apportionMinor(5,[{id:'b',quantity:1},{id:'a',quantity:1},{id:'c',quantity:1}])],[['a',2],['b',2],['c',1]]);
 const values=apportionMinor(10000000000000,[{id:'a',quantity:999999},{id:'b',quantity:1000000}]);assert.equal([...values.values()].reduce((a,b)=>a+b),10000000000000);
 assert.throws(()=>apportionMinor(100,[{id:'a',quantity:1},{id:'a',quantity:1}]),/Invalid/);
});
test('native cash and externally recorded receipts never double count reconciliation',()=>{
 const f={total:10000,received:0,outstanding:10000,mode:'manual',localReceived:5000,localOutstanding:5000,localReconciled:false};
 assert.deepEqual(cashBuckets(f),{orderValue:10000,nativeCash:0,nativeOutstanding:10000,externalCash:5000,externalInNative:0,operationalOutstanding:5000});
 const reconciled=cashBuckets({...f,received:10000,outstanding:0,localReceived:10000,localOutstanding:0,localReconciled:true});assert.equal(reconciled.externalCash,0);assert.equal(reconciled.externalInNative,10000);assert.equal(reconciled.nativeCash,10000);
});
test('contribution is estimated until all source costs, receipts, native payment and reported delivery qualify',()=>{
 const d=data(),first=summarizeBusiness(d),t=first.totals[0];
 assert.equal(t.orderValue,10000);assert.equal(t.nativeCash,5000);assert.equal(t.landedCost,4500);assert.equal(t.estimatedContribution,5500);assert.equal(t.realizedLines,0);
 assert.equal(first.campaigns[0].title,'Winter');assert.equal(first.products[0].units,2);assert.equal(first.coverage.costedUnits,2);
 const order=d.orders[0];order.displayFinancialStatus='PAID';order.netPaymentSet=money('100');order.totalOutstandingSet=money('0');order.config={value:JSON.stringify({version:2,stage:'Delivered',events:[{to:'Confirmed',at:'2026-11-26T00:00:00Z'},{to:'Arrived',at:'2026-11-28T00:00:00Z'},{to:'Delivered',at:'2026-11-29T00:00:00Z'}]})};
 d.purchases[0].costsFinalAt='2026-11-29';d.purchases[0].lines[0].received=2;d.purchases[0].lastReceivedAt='2026-11-28T00:00:00Z';d.allocations[0].received=2;d.shipments[0].lines[0].received=2;d.shipments[0].closedAt='2026-11-28T00:00:00Z';
 order.operations={value:JSON.stringify({version:1,receipts:[{lineId:order.lineItems.nodes[0].id,quantity:2}],events:[],issues:[]})};
 assert.equal(summarizeBusiness(d).totals[0].realizedLines,0,'uninvoiced carrier remains estimate');
 d.shipments[0].costsFinalAt='2026-11-29';const final=summarizeBusiness(d);
 assert.equal(final.totals[0].realizedContribution,5500);assert.equal(final.totals[0].estimatedLines,0);
 assert.deepEqual(final.cycles,{sourcing:{days:2,count:1},delivery:{days:3,count:1}});
 assert.equal(final.suppliers[0].onTime,1);assert.doesNotMatch(JSON.stringify(final),/PRIVATE CUSTOMER/);
});
test('unknown, cross-currency and edited line costs are visible exclusions instead of zero margin',()=>{
 const d=data();d.shipments[0].currency='USD';let report=summarizeBusiness(d);assert.equal(report.coverage.costedLines,0);assert.equal(report.coverage.missing['Different cost currencies'],1);
 d.shipments[0].currency='BDT';d.shipments[0].costs.freight=null;report=summarizeBusiness(d);assert.equal(report.coverage.missing['Incomplete carrier costs'],1);
 d.shipments[0].costs.freight=0;d.orders[0].lineItems.nodes[0].currentQuantity=1;report=summarizeBusiness(d);assert.equal(report.coverage.missing['Changed or unavailable line value'],1);assert.equal(report.products[0].unknownValueLines,1);
 d.orders[0].lineItems.nodes[0].currentQuantity=2;d.orders[0].taxesIncluded=true;assert.equal(summarizeBusiness(d).coverage.missing['Tax-inclusive or unavailable tax treatment'],1);
});
test('damaged source units remain in cost when replacement allocations satisfy the order',()=>{
 const d=data(),replacement='e'.repeat(32);d.purchases[0].lines[0].quantity=3;d.purchases[0].shipping=0;d.purchases[0].tax=0;
 d.allocations[0].received=1;d.allocations[0].failed=1;d.allocations.push({...d.allocations[0],id:replacement,quantity:1,received:1,failed:0});
 d.shipments[0].lines[0].received=1;d.shipments[0].lines[0].damaged=1;d.shipments[0].closedAt='2026-11-28';
 d.shipments.push({id:'f'.repeat(32),currency:'BDT',costs:{freight:100,duty:0,other:0},closedAt:'2026-11-29',lines:[{allocationId:replacement,quantity:1,received:1,damaged:0,shortage:0}]});
 d.orders[0].operations={value:JSON.stringify({version:1,receipts:[{lineId:d.orders[0].lineItems.nodes[0].id,quantity:2}],events:[],issues:[]})};
 const report=summarizeBusiness(d);assert.equal(report.coverage.costedUnits,2);assert.equal(report.totals[0].landedCost,6400);assert.equal(report.totals[0].estimatedContribution,3600);
 const cost=landedCosts(d.purchases,d.allocations,d.shipments);assert.equal(cost.get(aId).cost+cost.get(replacement).cost,6400);
});
test('cost coverage excludes customer receipts that disagree with shipment source receipts',()=>{
 const d=data();d.allocations[0].received=1;d.shipments[0].lines[0].received=1;
 assert.equal(summarizeBusiness(d).coverage.missing['Receipt totals require reconciliation'],1);
 d.orders[0].operations={value:JSON.stringify({version:1,receipts:[{lineId:d.orders[0].lineItems.nodes[0].id,quantity:1}],events:[],issues:[]})};
 assert.equal(summarizeBusiness(d).coverage.costedLines,1);
 d.orders[0].operations.value=JSON.stringify({version:1,receipts:[{lineId:d.orders[0].lineItems.nodes[0].id,quantity:2}],events:[],issues:[]});
 assert.equal(summarizeBusiness(d).coverage.missing['Receipt totals require reconciliation'],1);
});
test('business report loads complete source records and marks unreadable orders as excluded',async()=>{
 const d=data(),store=procurementStore({[purchaseKey(purchaseId)]:d.purchases[0],[ALLOCATIONS_KEY]:{version:1,allocations:d.allocations},[SHIPMENTS_KEY]:{version:1,shipments:d.shipments}});
 store.orders.set(d.orders[0].id,d.orders[0]);
 const api=async(q,v)=>{
  if(q.startsWith('query NativePreorders('))return {orders:{nodes:[d.orders[0],{...nativeOrder('2'),name:'#unavailable'}],pageInfo:{hasNextPage:false}}};
  if(q===BUSINESS_PRODUCTS_QUERY)return {nodes:[{id:'gid://shopify/Product/1',config:{value:JSON.stringify({version:2,campaignId:null})}}]};
  return store.api(q,v);
 };
 const report=await businessAnalytics(d.from,d.to,api);assert.equal(report.count,1);assert.equal(report.excluded.unavailable,1);assert.equal(report.coverage.costedLines,1);assert.equal(report.unavailable[0].name,'#unavailable');
});
test('a concurrent supplier invoice revision invalidates report source costs with content-hash CAS',async()=>{
 const d=data(),store=procurementStore({[purchaseKey(purchaseId)]:d.purchases[0],[ALLOCATIONS_KEY]:{version:1,allocations:d.allocations},[SHIPMENTS_KEY]:{version:1,shipments:d.shipments}});store.orders.set(d.orders[0].id,d.orders[0]);let changed=false;
 const api=async(q,v)=>{
  if(q.startsWith('query NativePreorders('))return {orders:{nodes:d.orders,pageInfo:{hasNextPage:false}}};
  if(q===BUSINESS_PRODUCTS_QUERY){if(!changed){changed=true;await changePurchase(purchaseId,{kind:'costs',lines:[{id:variantId,unitCost:'40'}],shipping:'1',tax:'1',note:'Invoice revised during analytics'},(await getPurchase(purchaseId,store.api)).digest,store.api);}return {nodes:[{id:'gid://shopify/Product/1',config:{value:JSON.stringify({version:2,campaignId:null})}}]};}
  return store.api(q,v);
 };
 await assert.rejects(businessAnalytics(d.from,d.to,api),/changed during the report/);
 assert.equal(store.read(purchaseKey(purchaseId)).lines[0].unitCost,4000);
});

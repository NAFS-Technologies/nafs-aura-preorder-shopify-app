import test from 'node:test';
import assert from 'node:assert/strict';
import {arrivalDate,customerSnapshot,customerUpdateRecord,progressRecord,readCustomerProgress} from '../shared/models/customer-progress.mjs';
import {customerOrder,readCustomerRequest,readCustomerResponse,requestCancellation,requestPending} from '../shared/models/customer-requests.mjs';
import {publishCustomerUpdate,respondToCustomerRequest} from '../shared/models/customer-updates.mjs';
import {ORDER_TAG,PRODUCT_TAG} from '../shared/models/store-v2.mjs';
const at='2026-11-30T12:00:00Z',id='gid://shopify/Order/1',input={expectedArrival:'2026-12-15',message:'Shipment is in transit',delayNote:''};
const meta=(value,digest='digest')=>({value:JSON.stringify(value),compareDigest:digest});
const req={version:1,id:'request_123',type:'cancellation',createdAt:at,reason:'I no longer need it'};
const money=n=>({shopMoney:{amount:String(n),currencyCode:'BDT'}});
const order=()=>({id,test:false,tags:[ORDER_TAG],displayFinancialStatus:'PARTIALLY_PAID',paymentTerms:{id:'terms'},totalPriceSet:money(100),currentTotalPriceSet:money(100),netPaymentSet:money(50),totalOutstandingSet:money(50),lineItems:{nodes:[{currentQuantity:1,quantity:1,product:{tags:[PRODUCT_TAG]},sellingPlan:{name:'Aura Preorder · 50% advance',sellingPlanId:'gid://shopify/SellingPlan/1'},discountedTotalSet:money(100)}],pageInfo:{hasNextPage:false}}});
test('customer publication is an allow-list with immutable checkout plan snapshot and bounded history',()=>{
 let value=customerUpdateRecord('Pending',input,null,['Aura Preorder · 50% advance'],at);
 value.privateNote='supplier secret';value.history[0].paymentReference='secret';value.originalTerms.cost=100;
 value=customerUpdateRecord('Confirmed',{...input,delayNote:'Port delay'},value,['Different current plan'],'2026-12-01T12:00:00Z');
 assert.deepEqual(value.originalTerms,{recordedAt:at,plans:['Aura Preorder · 50% advance']});
 assert.equal(JSON.stringify(value).includes('secret'),false);assert.equal(value.privateNote,undefined);
 assert.equal(value.history.length,2);assert.equal(value.delayNote,'Port delay');
 value=progressRecord('Arrived','2026-12-02T12:00:00Z',meta(value));
 assert.equal(value.expectedArrival,input.expectedArrival);assert.equal(value.history.at(-1).status,'arrived');
 assert.equal(readCustomerProgress(meta(value)).history.at(-1).label,'Arrived at merchant');
 for(let n=3;n<30;n++)value=customerUpdateRecord('Arrived',input,value,[],`2026-12-${String(n).padStart(2,'0')}T12:00:00Z`);
 assert.equal(value.history.length,24);
 assert.throws(()=>progressRecord('Confirmed',at,value),/older/);
});
test('calendar arrival rejects impossible days and malformed public snapshots',()=>{
 assert.throws(()=>arrivalDate('2026-02-30'),/valid/);assert.throws(()=>arrivalDate('tomorrow'),/valid/);
 assert.equal(customerSnapshot({version:2,status:'processing',updatedAt:at,expectedArrival:'2026-13-01'}),null);
 assert.throws(()=>customerUpdateRecord('Pending',{...input,message:'x'.repeat(1201)},null,[],at),/long/);
});
test('publishing uses current order proof and CAS, never private customer/payment fields',async()=>{
 const o={...order(),note:'secret',email:'private@example.test'};let writes=[];
 const api=async(q,v)=>q.startsWith('query NativePreorder')?{order:o}:{metafieldsSet:{metafields:(writes=v.input),userErrors:[]}};
 const value=await publishCustomerUpdate(id,input,null,api,at);
 assert.equal(writes.length,1);assert.equal(writes[0].compareDigest,null);assert.equal(value.status,'received');
 assert.equal(writes[0].value.includes('secret'),false);assert.equal(writes[0].value.includes('private@example'),false);
 o.customerProgress=meta(value);
 await assert.rejects(()=>publishCustomerUpdate(id,input,null,api,at),/changed/);
 o.customerProgress=null;o.test=true;
 await assert.rejects(()=>publishCustomerUpdate(id,input,null,api,at),/review/);
});
test('authenticated Customer API request persists only request data with an owner-bound CAS',async()=>{
 let saved,calls=0;const api=async(q,v)=>{calls++;if(q.startsWith('query'))return {order:{id,request:saved}};saved={...v.input[0],compareDigest:'new'};return {metafieldsSet:{metafields:[saved],userErrors:[]}};};
 const result=await requestCancellation(id,req.reason,null,api,at,req.id);
 assert.deepEqual(result,req);assert.equal(saved.ownerId,id);assert.equal(saved.key,'preorder_request');assert.equal(saved.compareDigest,'new');
 await assert.rejects(()=>requestCancellation(id,req.reason,'new',api,at,'request_456'),/already awaiting/);
 assert.equal(calls,3);assert.equal(readCustomerResponse(meta({...req,outcome:'approved'})),null);
 assert.equal(requestPending(readCustomerRequest(saved),null),true);
 await assert.rejects(()=>customerOrder(id,async()=>({order:{id:'gid://shopify/Order/2'}})),/unavailable/);
});
test('ambiguous request save is safe to refresh and cannot create a duplicate',async()=>{
 let saved;const api=async(q,v)=>{if(q.startsWith('query'))return {order:{id,request:saved}};saved={value:v.input[0].value,compareDigest:'new'};throw Error('Network lost');};
 await assert.rejects(()=>requestCancellation(id,req.reason,null,api,at,req.id),/Network/);
 await assert.rejects(()=>requestCancellation(id,req.reason,null,api,at,'request_456'),/changed/);
 await assert.rejects(()=>requestCancellation(id,req.reason,'new',api,at,'request_456'),/already/);
});
test('merchant response never cancels and checks both request and response versions',async()=>{
 let writes=[];const api=async(q,v)=>q.startsWith('query NativePreorder')?{order:order()}:q.startsWith('query PreorderCustomerRequests')?{order:{id,request:meta(req,'req-digest'),response:null}}:{metafieldsSet:{metafields:(writes=v.input),userErrors:[]}};
 await assert.rejects(()=>respondToCustomerRequest(id,req.id,{outcome:'reviewed',message:'Reviewing'},{request:'stale',response:null},api,at),/changed/);
 assert.equal(writes.length,0);
 const result=await respondToCustomerRequest(id,req.id,{outcome:'reviewed',message:'Please see the order cancellation status.'},{request:'req-digest',response:null},api,at);
 assert.equal(result.outcome,'reviewed');assert.equal(writes.length,2);assert.equal(writes[0].compareDigest,'req-digest');assert.equal(writes[1].key,'preorder_request_response');
 assert.equal(requestPending(req,result),false);
});

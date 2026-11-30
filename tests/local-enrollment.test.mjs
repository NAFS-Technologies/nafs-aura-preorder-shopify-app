import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareLocalEnrollment,enrollLocalOrder,recordLocalPayment} from '../shared/models/local-payments.mjs';
const money=amount=>({shopMoney:{amount,currencyCode:'BDT'}}),id='gid://shopify/Order/1';
const receipt={id:'receipt_01',kind:'receipt',method:'bank',amount:'500',reference:'BANK-123',note:'Checked the settled bank receipt.',confirmed:true};
function fixture(){
 const state={settings:{enabled:true,deadlineHours:24,instructions:'Verified manual bank instructions'},order:{id,name:'#1001',createdAt:'2026-11-30T00:00:00Z',updatedAt:'v1',tags:[],test:false,cancelledAt:null,displayFinancialStatus:'PENDING',paymentTerms:null,netPaymentSet:money('0'),currentTotalPriceSet:money('1000'),lineItems:{nodes:[{id:'gid://shopify/LineItem/1',quantity:1,currentQuantity:1,discountedTotalSet:money('1000'),variant:{id:'gid://shopify/ProductVariant/1'},product:{id:'gid://shopify/Product/1',tags:['aura-preorder-v2'],config:{value:'{"version":2,"paymentMode":"manual","rate":50}'}}}],pageInfo:{hasNextPage:false}}},transactions:[{id:'gid://shopify/OrderTransaction/1',kind:'SALE',status:'PENDING',manualPaymentGateway:true,amountSet:money('1000')}],tagFailure:false,casFailure:false,privateValues:{},writes:[],queries:[]};
 const api=async(q,v)=>{
  state.queries.push(q);
  if(q.includes('query PrivateState')){
   if(q.includes('local_payment_settings_v1'))return {currentAppInstallation:{id:'gid://shopify/AppInstallation/1',f0:{value:JSON.stringify(state.settings),compareDigest:'settings'}}};
   if(q.includes('local_ref_')){const key=q.match(/key:"(local_ref_[a-f0-9]+)"/)[1];return {currentAppInstallation:{id:'gid://shopify/AppInstallation/1',f0:state.privateValues[key]||null}};}
   return {currentAppInstallation:{id:'gid://shopify/AppInstallation/1',f0:null,f1:null,f2:null}};
  }
  if(q.includes('query EnrollLocalPreorder')||q.includes('query NativePreorder'))return {shop:{plan:{partnerDevelopment:true}},order:structuredClone(state.order)};
  if(q.includes('query LocalPaymentGuard'))return {order:{id,updatedAt:state.order.updatedAt,transactionsCount:{precision:'EXACT',count:state.transactions.length},transactions:structuredClone(state.transactions),paymentAction:null}};
  if(q.includes('mutation Atomic')){
   if(state.casFailure)return {metafieldsSet:{userErrors:[{message:'Concurrent ledger change'}]}};
   state.writes.push(v.input);
   for(const field of v.input){
    if(field.key==='preorder_local_payments_v1'){
     assert.equal(field.compareDigest,state.order.localLedger?.compareDigest??null);
     state.order.localLedger={value:field.value,compareDigest:'ledger-'+state.writes.length};
    }else state.privateValues[field.key]={value:field.value,compareDigest:'private-'+state.writes.length};
   }
   state.order.updatedAt='v'+(state.writes.length+1);
   return {metafieldsSet:{metafields:[],userErrors:[]}};
  }
  if(q.includes('mutation TagLocalPreorder')){
   if(state.tagFailure)return {tagsAdd:{userErrors:[{message:'Tag action interrupted'}]}};
   state.order.tags=[...new Set([...state.order.tags,...v.tags])];
   return {tagsAdd:{userErrors:[]}};
  }
  throw Error(q);
 };
 return {state,api};
}
const confirm=preview=>({revision:preview.revision,confirmed:true,note:'Verified the actual customer agreement for the displayed advance and deadline.'});
async function enrolled(){const f=fixture(),p=await prepareLocalEnrollment(id,f.api);await enrollLocalOrder(id,confirm(p),f.api);return f;}

test('enrollment first previews terms and only then persists explicit merchant confirmation',async()=>{
 const f=fixture(),preview=await prepareLocalEnrollment(id,f.api);
 assert.equal(f.state.writes.length,0);assert.equal(preview.requiredAdvance,50000);assert.equal(preview.rate,50);assert.equal(preview.dueAt,'2026-12-01T00:00:00.000Z');
 await enrollLocalOrder(id,confirm(preview),f.api);
 const ledger=JSON.parse(f.state.order.localLedger.value);
 assert.equal(ledger.terms.source,'merchant_confirmed_at_enrollment');assert.equal(ledger.terms.agreementNote,confirm(preview).note);
 assert.equal(f.state.order.displayFinancialStatus,'PENDING');assert.equal(f.state.order.netPaymentSet.shopMoney.amount,'0');
 assert.ok(f.state.order.tags.includes('aura-preorder-manual-v1'));
});
test('enrollment rejects an unreviewed agreement and stale catalog, deadline or order values',async()=>{
 const f=fixture(),preview=await prepareLocalEnrollment(id,f.api);
 await assert.rejects(()=>enrollLocalOrder(id,{...confirm(preview),confirmed:false},f.api),/confirm/);
 await assert.rejects(()=>enrollLocalOrder(id,{...confirm(preview),note:'short'},f.api),/agreement/);
 f.state.order.lineItems.nodes[0].product.config.value='{"version":2,"paymentMode":"manual","rate":40}';
 await assert.rejects(()=>enrollLocalOrder(id,confirm(preview),f.api),/terms changed/);
 const newer=await prepareLocalEnrollment(id,f.api);f.state.settings.deadlineHours=48;
 await assert.rejects(()=>enrollLocalOrder(id,confirm(newer),f.api),/terms changed/);
 const latest=await prepareLocalEnrollment(id,f.api);f.state.order.currentTotalPriceSet=money('1200');
 await assert.rejects(()=>enrollLocalOrder(id,confirm(latest),f.api),/terms changed/);
 assert.equal(f.state.writes.length,0);
});
test('manual pending sale is unconfirmed, while provider pending and native authorizations block enrollment',async()=>{
 const f=fixture();assert.equal((await prepareLocalEnrollment(id,f.api)).existing,false);
 for(const change of [{manualPaymentGateway:false},{status:'AWAITING_RESPONSE'},{status:'UNKNOWN'},{kind:'AUTHORIZATION',status:'SUCCESS'}]){
  const other=fixture();Object.assign(other.state.transactions[0],change);
  await assert.rejects(()=>prepareLocalEnrollment(id,other.api),/unresolved/);assert.equal(other.state.writes.length,0);
 }
});
test('a ledger saved before tag failure is recoverable without replacing money or terms',async()=>{
 const f=fixture(),preview=await prepareLocalEnrollment(id,f.api);f.state.tagFailure=true;
 await assert.rejects(()=>enrollLocalOrder(id,confirm(preview),f.api),/Tag action interrupted/);
 const original=f.state.order.localLedger.value;assert.equal(f.state.writes.length,1);
 f.state.tagFailure=false;f.state.settings.enabled=false;
 const repair=await prepareLocalEnrollment(id,f.api);assert.equal(repair.existing,true);
 await enrollLocalOrder(id,{revision:repair.revision,confirmed:true},f.api);
 assert.equal(f.state.order.localLedger.value,original);assert.equal(f.state.writes.length,1);assert.ok(f.state.order.tags.includes('aura-preorder-manual-v1'));
});
test('receipt write reserves its reference atomically and an exact retry survives the stale revision',async()=>{
 const f=await enrolled(),saved=await recordLocalPayment(id,1,receipt,f.api);
 assert.equal(saved.revision,2);assert.equal(f.state.writes[1].length,2);
 assert.equal(f.state.writes[1][0].namespace,'$app');assert.match(f.state.writes[1][1].key,/^local_ref_/);assert.equal(f.state.writes[1][1].compareDigest,null);
 const before=f.state.writes.length,result=await recordLocalPayment(id,1,receipt,f.api);
 assert.equal(result.entries.length,1);assert.equal(f.state.writes.length,before);
 await assert.rejects(()=>recordLocalPayment(id,1,{...receipt,amount:'400'},f.api),/identifier/);
 assert.equal(f.state.writes.length,before);
});
test('native authorizations block new local receipts and Shopify CAS errors remain visible',async()=>{
 const f=await enrolled();f.state.transactions.push({id:'auth',kind:'AUTHORIZATION',status:'SUCCESS',manualPaymentGateway:false,amountSet:money('1000')});
 await assert.rejects(()=>recordLocalPayment(id,1,receipt,f.api),/unresolved/);assert.equal(f.state.writes.length,1);
 f.state.transactions.pop();f.state.casFailure=true;
 await assert.rejects(()=>recordLocalPayment(id,1,receipt,f.api),/Concurrent ledger/);assert.equal(f.state.writes.length,1);
});

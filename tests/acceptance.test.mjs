import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptanceCases,acceptanceContext,acceptanceContextKey,acceptanceSummary,capabilityAssessment,getAcceptance,recordAcceptance} from '../shared/models/acceptance.mjs';

const shop={id:'gid://shopify/Shop/1',myshopifyDomain:'aura-test.myshopify.com',currencyCode:'BDT',ianaTimezone:'Asia/Dhaka',plan:{publicDisplayName:'Basic',partnerDevelopment:true}};
const scopes=['read_orders','write_orders','read_products','write_products','read_purchase_options','write_purchase_options','read_payment_terms','read_publications','write_publications'];
const configuration={provider:'shopify_payments',publicationId:'gid://shopify/Publication/1',defaultRate:50,dueInDays:30};
const context=acceptanceContext(shop,scopes,configuration);
const evidence={contextKey:acceptanceContextKey(context),result:'Passed',attested:true,reference:'#1001',note:'Verified in development checkout.',at:'2026-11-30T00:00:00.000Z'};
function fixture({saved=null,digest=null,config=configuration,store=shop,errors=[]}={}){
 const writes=[];
 const api=async(q,variables)=>{
  if(q.includes('query AcceptanceStore'))return {shop:store,currentAppInstallation:{accessScopes:scopes.map(handle=>({handle}))}};
  if(q.includes('query PrivateState'))return {currentAppInstallation:{id:'gid://shopify/AppInstallation/1',f0:q.includes('local_payment_settings_v1')?null:q.includes('store_v2_settings')?{value:JSON.stringify(config),compareDigest:'settings'}:saved?{value:JSON.stringify(saved),compareDigest:digest}:null}};
  if(q.includes('mutation Atomic')){writes.push(variables.input);return {metafieldsSet:{metafields:[],userErrors:errors}};}
  throw Error(q);
 };
 return {api,writes};
}
const input={caseId:'native-checkout',mode:'native',result:'Passed',reference:'#1001',note:'Verified the actual checkout payment.',attested:true,contextKey:acceptanceContextKey(context)};

test('gateway selection and scopes only produce Test required, never a verified gateway',()=>{
 assert.equal(capabilityAssessment(context)[0].status,'Test required');
 assert.equal(acceptanceSummary({results:{}},context).ready,false);
 for(const config of [{...configuration,provider:'bkash'},{...configuration,publicationId:''}])assert.equal(capabilityAssessment(acceptanceContext(shop,scopes,config))[0].status,'Setup required');
 assert.equal(capabilityAssessment(acceptanceContext(shop,[],configuration))[0].status,'Setup required');
 assert.match(capabilityAssessment(context).find(row=>row.id==='partial').status,/Plus/);
});
test('scope ordering does not invalidate evidence; store, plan, gateway, terms and timezone do',()=>{
 const record={results:{'native:native-checkout':evidence}};
 assert.equal(acceptanceSummary(record,acceptanceContext(shop,[...scopes].reverse(),configuration)).rows[0].state,'Passed');
 for(const next of [acceptanceContext({...shop,id:'gid://shopify/Shop/2'},scopes,configuration),acceptanceContext({...shop,plan:{publicDisplayName:'Advanced',partnerDevelopment:false}},scopes,configuration),acceptanceContext({...shop,ianaTimezone:'UTC'},scopes,configuration),acceptanceContext(shop,scopes,{...configuration,provider:'paypal_express'}),acceptanceContext(shop,scopes,{...configuration,dueInDays:15}),acceptanceContext(shop,[...scopes,'read_all_orders'],configuration)])assert.equal(acceptanceSummary(record,next).rows[0].state,'Recheck required');
 assert.equal(acceptanceSummary(record,context).environment,'Development-store evidence');
});
test('each payment journey requires its own attested evidence',()=>{
 const record={results:Object.fromEntries(acceptanceCases('native').map(row=>['native:'+row.id,evidence]))};
 assert.equal(acceptanceSummary(record,context,'native').ready,true);
 assert.equal(acceptanceSummary(record,context,'manual').passed,0);
 record.results['native:classification']={...evidence,attested:false};
 assert.equal(acceptanceSummary(record,context).ready,false);
 record.results['native:classification']={...evidence,result:'Failed'};
 assert.equal(acceptanceSummary(record,context).rows.find(row=>row.id==='classification').state,'Failed');
});
test('manual payment instructions and deadlines invalidate earlier evidence',()=>{
 const record={results:{'manual:manual-checkout':evidence}};
 for(const localPaymentSettings of [{enabled:true},{deadlineHours:48},{instructions:'Use the verified bank reference.'}]){
  const next=acceptanceContext(shop,scopes,{...configuration,localPaymentSettings});
  assert.equal(acceptanceSummary(record,next,'manual').rows[0].state,'Recheck required');
 }
});
test('saving an observation records attestation and uses Shopify compare-and-set',async()=>{
 const f=fixture(),initial=await getAcceptance(f.api);
 assert.equal(initial.digest,null);
 const saved=await recordAcceptance({...input,note:'  '+input.note+'  '},null,f.api);
 assert.equal(saved.results['native:native-checkout'].note,input.note);
 assert.equal(saved.results['native:native-checkout'].attested,true);
 assert.equal(f.writes.length,1);
 assert.equal(f.writes[0][0].compareDigest,null);
 assert.equal(f.writes[0][0].key,'release_acceptance_v1');
});
test('incomplete attestations and stale store or evidence cannot write',async()=>{
 const f=fixture();
 for(const bad of [{attested:false},{reference:''},{note:'brief'},{caseId:'manual-checkout'},{result:'Ready'}])await assert.rejects(()=>recordAcceptance({...input,...bad},null,f.api));
 await assert.rejects(()=>recordAcceptance(input,null,fixture({config:{...configuration,dueInDays:7}}).api),/configuration changed/);
 const other=fixture({saved:{version:1,results:{}},digest:'newer'});
 await assert.rejects(()=>recordAcceptance(input,'older',other.api),/changed elsewhere/);
 assert.equal(f.writes.length,0);assert.equal(other.writes.length,0);
});
test('a failed Shopify compare-and-set does not report a saved result',async()=>{
 const f=fixture({errors:[{message:'Stale compareDigest'}]});
 await assert.rejects(()=>recordAcceptance(input,null,f.api),/Stale compareDigest/);
});

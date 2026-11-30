import test from 'node:test';
import assert from 'node:assert/strict';
import {AUTOMATIONS,automationStatus,getAutomations,saveAutomation} from '../shared/models/automation.mjs';
import {acceptanceContext,acceptanceContextKey} from '../shared/models/acceptance.mjs';
const shop={id:'gid://shopify/Shop/1',myshopifyDomain:'aura-test.myshopify.com',currencyCode:'BDT',ianaTimezone:'Asia/Dhaka',plan:{publicDisplayName:'Basic',partnerDevelopment:true}};
const settings={defaultRate:50,dueInDays:30,provider:'',publicationId:''},context=acceptanceContext(shop,[],settings);
const input={id:'export',state:'verified',workflow:'Aura export',run:'run-123',note:'Checked receipt after all rows succeeded.',attested:true,contextKey:acceptanceContextKey(context)};
function fixture({record=null,digest=null,local=null,errors=[]}={}){
 const writes=[],api=async(q,v)=>{
  if(q.includes('query AcceptanceStore'))return {shop,currentAppInstallation:{accessScopes:[]}};
  if(q.includes('query PrivateState')){
   const value=q.includes('store_v2_settings')?settings:q.includes('local_payment_settings_v1')?local:record;
   return {currentAppInstallation:{id:'gid://shopify/AppInstallation/1',f0:value?{value:JSON.stringify(value),compareDigest:digest}:null}};
  }
  if(q.includes('mutation Atomic')){writes.push(v.input);return {metafieldsSet:{metafields:[],userErrors:errors}};}
  throw Error(q);
 };
 return {api,writes};
}
test('new automation configuration reports no active workflows',async()=>{
 const f=fixture(),result=await getAutomations(f.api),rows=automationStatus(result.record,result.context);
 assert.equal(rows.length,AUTOMATIONS.length);
 assert.ok(rows.every(row=>row.status==='Not configured'));
 assert.equal(f.writes.length,0);
});
test('successful run evidence is an attestation, never live activation status',async()=>{
 const f=fixture(),saved=await saveAutomation(input,null,f.api),row=automationStatus(saved,context).find(row=>row.id==='export');
 assert.equal(row.status,'Run checked by staff');assert.equal(row.evidence.run,'run-123');
 assert.equal(f.writes[0][0].key,'automation_setup_v1');assert.equal(f.writes[0][0].compareDigest,null);
 assert.equal(automationStatus(saved,{...context,timezone:'UTC'}).find(row=>row.id==='export').status,'Recheck required');
});
test('run verification needs reference and attestation; stale evidence never saves',async()=>{
 const f=fixture();
 for(const bad of [{run:''},{workflow:''},{attested:false},{state:'active'},{state:'toString'},{note:'brief'}])await assert.rejects(()=>saveAutomation({...input,...bad},null,f.api));
 await assert.rejects(()=>saveAutomation(input,null,fixture({local:{enabled:true,deadlineHours:12}}).api),/configuration changed/);
 await assert.rejects(()=>saveAutomation(input,'old',fixture({record:{version:1,workflows:{}},digest:'new'}).api),/changed elsewhere/);
 assert.equal(f.writes.length,0);
});
test('saving one workflow preserves others and propagates Shopify CAS failure',async()=>{
 const old={version:1,workflows:{classification:{state:'disabled',workflow:'Classification'}}};
 const f=fixture({record:old,digest:'d'}),saved=await saveAutomation(input,'d',f.api);
 assert.deepEqual(saved.workflows.classification,old.workflows.classification);
 assert.equal(f.writes[0][0].compareDigest,'d');
 await assert.rejects(()=>saveAutomation(input,null,fixture({errors:[{message:'Compare digest mismatch'}]}).api),/digest mismatch/);
});

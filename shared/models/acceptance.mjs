import {admin} from './shopify.mjs';
import {settings} from './store-v2.mjs';
import {atomicWrite,privateWrite,readPrivate} from './storage.mjs';

const KEY='release_acceptance_v1';
const modes=['native','manual'];
const gateways=['shopify_payments','paypal_express','adyen','stripe'];
const nativeScopes=['read_orders','write_orders','read_products','write_products','read_purchase_options','write_purchase_options','read_payment_terms','read_publications','write_publications'];
export const ACCEPTANCE_CASES=[
 {id:'native-checkout',mode:'native',title:'Advance checkout',detail:'Place a test preorder and verify the advance, shipping, tax, selling plan and remaining balance against the Shopify order.'},
 {id:'native-balance',mode:'native',title:'Balance and payment actions',detail:'Verify the balance invoice, eligible authorization capture and original-method refund with the actual gateway.'},
 {id:'manual-checkout',mode:'manual',title:'Local manual checkout',detail:'Place an ordinary order using the configured manual method. Verify full order value and the deposit instructions; Shopify must remain unpaid.'},
 {id:'manual-ledger',mode:'manual',title:'Deposit reconciliation',detail:'Verify a receipt against the provider statement, reject a duplicate reference, reverse an incorrect receipt and check the remaining amount.'},
 {id:'manual-settlement',mode:'manual',title:'Full settlement and expiry',detail:'Verify full settlement separately from deposits. Check that paid, disputed and externally pending orders cannot be cancelled as unpaid.'},
 {id:'classification',title:'Order classification',detail:'Test ordinary, preorder, mixed and test-payment orders. Regular orders must stay outside preorder-only operations.'},
 {id:'closure',title:'Campaign availability',detail:'Verify opening and closure in the store timezone, including a cached cart, direct checkout and a failed closure retry.'},
 {id:'export',title:'Export receipt and retry',detail:'Export selected lines, interrupt a run, retry it and verify the receipt token and spreadsheet deduplication.'},
 {id:'customer',title:'Customer progress',detail:'Use an authorized customer account. Verify published progress, cancellation and the absence of internal notes or supplier records.'},
 {id:'fulfillment',title:'Receiving and fulfillment',detail:'Test partial receipt, shortage and fully received orders. Verify that payment and receiving checks control fulfillment.'},
 {id:'recovery',title:'Concurrent edits and recovery',detail:'Open the same record twice, reject a stale write and resume an interrupted operation without duplicating its effects.'}
];
export const acceptanceCases=mode=>ACCEPTANCE_CASES.filter(item=>!item.mode||item.mode===mode);
export function acceptanceContext(shop,scopes,configuration){
 if(!shop?.id||!shop.myshopifyDomain||!Array.isArray(scopes))throw Error('The store context could not be verified.');
 const s=configuration||{},local=s.localPaymentSettings||{};
 return {storeId:shop.id,domain:shop.myshopifyDomain,development:shop.plan?.partnerDevelopment===true,
  plan:shop.plan?.publicDisplayName||'Unknown',currency:shop.currencyCode,timezone:shop.ianaTimezone,
  scopes:[...new Set(scopes)].sort(),configuration:{provider:s.provider||'',publicationId:s.publicationId||'',
   defaultRate:s.defaultRate,dueInDays:s.dueInDays,paymentMode:s.paymentMode||s.mode||'native',
   local:{enabled:local.enabled===true,deadlineHours:local.deadlineHours??24,instructions:local.instructions||''}}};
}
export const acceptanceContextKey=context=>JSON.stringify(context);
export function capabilityAssessment(context){
 const missing=nativeScopes.filter(scope=>!context.scopes.includes(scope));
 const supported=gateways.includes(context.configuration.provider),published=!!context.configuration.publicationId;
 return [
  {id:'native',title:'Native preorders',status:supported&&published&&!missing.length?'Test required':'Setup required',
   detail:!supported?'Select an eligible gateway. Local payment methods cannot use PRE_ORDER selling plans.':missing.length?'Missing access: '+missing.join(', '):!published?'Select the actual Online Store publication.':'Gateway selection and scopes are present. A real checkout test is still required.'},
  {id:'manual',title:'Local manual deposits',status:'Separate reconciliation',detail:'Ordinary manual-payment orders can use a merchant-verified deposit ledger. A ledger receipt does not change Shopify payment status.'},
  {id:'partial',title:'Native manual partial payments',status:'Shopify Plus required',detail:'Shopify restricts the amount field of orderCreateManualPayment to Plus stores. Standard-plan deposits must not be represented as native partial payments.'},
  {id:'history',title:'Older order access',status:context.scopes.includes('read_all_orders')?'Granted':'Access required',detail:'Orders older than Shopify’s default access window require read_all_orders approval.'},
  {id:'automation',title:'Background automation',status:'Configure in Flow',detail:'App Home runs while staff use it. Native Shopify Flow workflows run separately; setup evidence does not prove that a workflow is active.'}
 ];
}
function parseRecord(value){
 if(value===null)return {version:1,results:{}};
 if(value.version!==1||!value.results||typeof value.results!=='object'||Array.isArray(value.results))throw Error('Acceptance records need review.');
 return value;
}
export function acceptanceSummary(record,context,mode='native'){
 if(!modes.includes(mode))throw Error('Choose a payment journey.');
 const currentKey=acceptanceContextKey(context);
 const rows=acceptanceCases(mode).map(item=>{
  const evidence=record?.results?.[mode+':'+item.id];
  const current=evidence?.contextKey===currentKey&&evidence?.attested===true&&['Passed','Failed'].includes(evidence.result);
  return {...item,evidence,state:evidence?current?evidence.result:'Recheck required':'Not tested'};
 });
 return {rows,passed:rows.filter(row=>row.state==='Passed').length,total:rows.length,
  ready:rows.every(row=>row.state==='Passed'),environment:context.development?'Development-store evidence':'Live-store evidence'};
}
export async function loadAcceptanceContext(api=admin){
 const [s,data,local]=await Promise.all([settings(api),api('query AcceptanceStore{shop{id myshopifyDomain currencyCode ianaTimezone plan{publicDisplayName partnerDevelopment}} currentAppInstallation{accessScopes{handle}}}'),readPrivate(api,['local_payment_settings_v1'])]);
 return acceptanceContext(data.shop,data.currentAppInstallation?.accessScopes?.map(scope=>scope.handle),{...s,localPaymentSettings:local.fields[0].value});
}
export async function getAcceptance(api=admin){
 const [context,p]=await Promise.all([loadAcceptanceContext(api),readPrivate(api,[KEY])]);
 return {context,record:parseRecord(p.fields[0].value),digest:p.fields[0].raw?.compareDigest??null};
}
export async function recordAcceptance(input,expected,api=admin){
 const mode=input.mode;
 if(!modes.includes(mode)||!acceptanceCases(mode).some(item=>item.id===input.caseId))throw Error('Choose a valid acceptance scenario.');
 if(!['Passed','Failed'].includes(input.result)||input.attested!==true)throw Error('Record the result only after performing the test.');
 const note=String(input.note||'').trim(),reference=String(input.reference||'').trim();
 if(note.length<10||note.length>1500||reference.length<3||reference.length>200)throw Error('Enter a test reference and a 10–1500 character observation.');
 const [context,p]=await Promise.all([loadAcceptanceContext(api),readPrivate(api,[KEY])]);
 if(acceptanceContextKey(context)!==input.contextKey)throw Error('Store configuration changed. Refresh and repeat the test.');
 const field=p.fields[0];
 if((field.raw?.compareDigest??null)!==expected)throw Error('Acceptance evidence changed elsewhere. Refresh and try again.');
 const record=parseRecord(field.value),key=mode+':'+input.caseId;
 const evidence={contextKey:input.contextKey,result:input.result,reference,note,attested:true,at:new Date().toISOString()};
 const next={...record,results:{...record.results,[key]:evidence}};
 await atomicWrite(api,[privateWrite(p.owner,field,next)]);
 return next;
}

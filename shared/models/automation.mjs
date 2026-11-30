import {admin} from './shopify.mjs';
import {readPrivate,privateWrite,atomicWrite} from './storage.mjs';
import {acceptanceContextKey,loadAcceptanceContext} from './acceptance.mjs';

const KEY='automation_setup_v1';
export const AUTOMATIONS=[
 {id:'classification',title:'Order classification',trigger:'Order created',detail:'Identify native, manual and mixed orders; route unknown or test orders for review.'},
 {id:'payment-review',title:'Payment reminders and expiry review',trigger:'Scheduled time',detail:'Prepare staff reminder and expiry queues. Check the provider before customer contact or cancellation.'},
 {id:'export',title:'Selected-order export',trigger:'Scheduled time',detail:'Append the queued snapshot; write a matching receipt only after every row succeeds.'},
 {id:'closure',title:'Campaign closure',trigger:'Scheduled time',detail:'Unpublish explicitly selected prepared products at the verified store-local closing time. Opening remains a staff action.'}
];
const states={configured:'Configured by staff',verified:'Run checked by staff',disabled:'Disabled by staff'};
function parse(value){if(value===null)return {version:1,workflows:{}};if(value.version!==1||!value.workflows||typeof value.workflows!=='object'||Array.isArray(value.workflows))throw Error('Automation setup records need review.');return value;}
export function automationStatus(record,context){
 const key=acceptanceContextKey(context);
 return AUTOMATIONS.map(item=>{
  const evidence=record.workflows[item.id],current=evidence?.contextKey===key&&evidence.attested===true&&Object.hasOwn(states,evidence.state);
  return {...item,evidence,status:evidence?current?states[evidence.state]:'Recheck required':'Not configured'};
 });
}
export async function getAutomations(api=admin){
 const [context,p]=await Promise.all([loadAcceptanceContext(api),readPrivate(api,[KEY])]);
 return {context,record:parse(p.fields[0].value),digest:p.fields[0].raw?.compareDigest??null};
}
export async function saveAutomation(input,expected,api=admin){
 if(!AUTOMATIONS.some(item=>item.id===input.id)||!Object.hasOwn(states,input.state)||input.attested!==true)throw Error('Record only the workflow state you checked in Shopify Flow.');
 const workflow=String(input.workflow||'').trim(),run=String(input.run||'').trim(),note=String(input.note||'').trim();
 if(workflow.length<3||workflow.length>250||run.length>250||input.state==='verified'&&run.length<3||note.length<10||note.length>1500)throw Error('Enter a workflow reference, observation and a run reference for checked runs.');
 const [context,p]=await Promise.all([loadAcceptanceContext(api),readPrivate(api,[KEY])]),field=p.fields[0];
 if(input.contextKey!==acceptanceContextKey(context))throw Error('Store configuration changed. Refresh and check the workflow again.');
 if((field.raw?.compareDigest??null)!==expected)throw Error('Automation setup changed elsewhere. Refresh and try again.');
 const old=parse(field.value),evidence={state:input.state,workflow,run,note,attested:true,contextKey:input.contextKey,at:new Date().toISOString()};
 const next={...old,workflows:{...old.workflows,[input.id]:evidence}};
 await atomicWrite(api,[privateWrite(p.owner,field,next)]);return next;
}

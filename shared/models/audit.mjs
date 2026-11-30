import {admin} from './shopify.mjs';
import {readPrivate,privateWrite,atomicWrite} from './storage.mjs';
import {getOrder,orderConfig,exportStatus} from './store-v2.mjs';
import {localLedger} from './local-ledger.mjs';
const parse=field=>field?JSON.parse(field.value):null;
const suffix=id=>{if(!/^gid:\/\/shopify\/Order\/\d+$/.test(id))throw Error('Invalid order.');return id.split('/').at(-1);};
export function auditTimeline(order,records={}){
 const result=[],push=(source,event,label)=>result.push({id:source+':'+(event.id||result.length),source,at:event.at||event.updatedAt||event.createdAt||null,label,note:event.note||'',actor:event.actor||'Recorded merchant session; staff identity unavailable'});
 for(const e of orderConfig(order).events||[])push('Progress',e,'Marked '+e.to);
 const operations=parse(order.operations);for(const e of operations?.events||[])push('Operations',e,e.kind||e.type||'Operation recorded');
 const ledger=localLedger(order);
 for(const e of ledger?.entries||[])push('Local payment',e,(e.kind==='receipt'?'Receipt':'Refund')+' recorded');
 for(const e of ledger?.events||[])push('Payment terms',e,e.kind);
 if(ledger?.reconciliation)push('Reconciliation',ledger.reconciliation,'Linked to matching Shopify manual payment');
 for(const e of records.notes?.events||[])push('Audit note',e,'Merchant note');
 for(const [key,record] of Object.entries(records)){if(key==='notes'||!record)continue;push('Recovery',record,key+': '+(record.status||record.phase||(record.pending===false?'completed':'recorded')));}
 const seen=new Set();return result.filter(e=>{if(seen.has(e.id))return false;seen.add(e.id);return true;}).sort((a,b)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0));
}
export function recoveryItems(order,records){
 const rows=[],add=(kind,state,action)=>rows.push({kind,state,action});
 for(const [kind,r] of Object.entries(records)){
  if(kind==='notes'||!r)continue;
  const unresolved=kind==='payment'?!['completed','rejected'].includes(r.status):kind==='cancellation'?r.status!=='ready':kind==='return'?r.phase!=='idle':kind==='edit'?r.pending!==false:false;
  if(unresolved)add(kind,'Needs fresh native reconciliation','Open Aura order actions in the Shopify order. Reconcile the recorded attempt; never delete its lock or blindly repeat a charge/refund.');
 }
 const exp=exportStatus(order);if(exp==='Queued'||exp==='Update required')add('export',exp,'Review Flow run history and the receipt token/revision before queueing a new export.');
 const ledger=localLedger(order);if(ledger&&!ledger.reconciliation)add('local payment','Not reconciled to Shopify','Compare provider receipts with the local ledger and Shopify payment transactions. Partial local advances leave Shopify unpaid.');
 return rows;
}
export async function readOrderAudit(id,api=admin){
 const n=suffix(id),keys=['audit_order_'+n,'unpaid_cancel_'+n,'aura_return_write_'+n,'item_edit_'+n];
 const [order,p,payment]=await Promise.all([getOrder(id,api),readPrivate(api,keys),api('query AuditPaymentAttempt($id:ID!){order(id:$id){payment:metafield(namespace:"$app",key:"preorder_payment_action_v1"){value}}}',{id})]);
 const records={notes:p.fields[0].value,cancellation:p.fields[1].value,return:p.fields[2].value,edit:p.fields[3].value,payment:parse(payment.order?.payment)};
 return {order,timeline:auditTimeline(order,records),recovery:recoveryItems(order,records),noteDigest:p.fields[0].raw?.compareDigest??null,snapshot:{version:1,orderId:id,capturedAt:new Date().toISOString(),orderUpdatedAt:order.updatedAt,progress:orderConfig(order),operations:parse(order.operations),localLedger:localLedger(order),exportQueue:parse(order.exportQueue),exportReceipt:parse(order.exportReceipt),records}};
}
export async function appendAuditNote(id,{id:token,note,expectedDigest},api=admin){
 if(!/^[a-zA-Z0-9_-]{8,80}$/.test(token||'')||!String(note||'').trim()||note.length>1000)throw Error('Enter a note under 1,000 characters.');
 const p=await readPrivate(api,['audit_order_'+suffix(id)]),field=p.fields[0],old=field.value||{version:1,events:[]};
 if(old.version!==1||!Array.isArray(old.events))throw Error('Audit notes are unreadable.');
 const prior=old.events.find(e=>e.id===token);if(prior){if(prior.note!==note.trim())throw Error('This note identifier already exists.');return old;}
 if((field.raw?.compareDigest??null)!==expectedDigest)throw Error('Audit history changed. Refresh before adding the note.');
 if(old.events.length>=500)throw Error('Audit-note capacity reached. Preserve a snapshot before further review.');
 const value={version:1,events:[...old.events,{id:token,at:new Date().toISOString(),note:note.trim(),actor:'Recorded merchant session; staff identity unavailable'}]};
 await atomicWrite(api,[privateWrite(p.owner,field,value)]);return value;
}

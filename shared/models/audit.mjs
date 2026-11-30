import {admin} from './shopify.mjs';
import {readPrivate,privateWrite,atomicWrite} from './storage.mjs';
import {orderConfig,exportStatus,ORDER_TAG} from './store-v2.mjs';
import {localLedger} from './local-ledger.mjs';
const parse=field=>field?JSON.parse(field.value):null;
const readable=fn=>{try{return fn();}catch{return null;}};
const events=value=>Array.isArray(value)?value.filter(x=>x&&typeof x==='object').slice(-500):[];
const suffix=id=>{if(!/^gid:\/\/shopify\/Order\/\d+$/.test(id))throw Error('Invalid order.');return id.split('/').at(-1);};
export function auditTimeline(order,records={}){
 const result=[],push=(source,event,label)=>result.push({id:source+':'+(event.id||result.length),source,at:event.at||event.updatedAt||event.createdAt||null,label,note:event.note||'',actor:event.actor||'Recorded merchant session; staff identity unavailable'});
 for(const e of events(orderConfig(order).events))push('Progress',e,'Marked '+e.to);
 const operations=readable(()=>parse(order.operations));for(const e of events(operations?.events))push('Operations',e,e.kind||e.type||'Operation recorded');
 const ledger=readable(()=>localLedger(order));
 for(const e of ledger?.entries||[])push('Local payment',e,(e.kind==='receipt'?'Receipt':'Refund')+' recorded');
 for(const e of ledger?.events||[])push('Payment terms',e,e.kind);
 if(ledger?.reconciliation)push('Reconciliation',ledger.reconciliation,'Linked to matching Shopify manual payment');
 for(const e of events(records.notes?.events))push('Audit note',e,'Merchant note');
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
 const exp=readable(()=>exportStatus(order));if(!exp||exp==='Queued'||exp==='Update required')add('export',exp||'Unreadable export state','Review Flow run history and the receipt token/revision before queueing a new export.');
 const ledger=readable(()=>localLedger(order));if(ledger&&!ledger.reconciliation)add('local payment','Not reconciled to Shopify','Compare provider receipts with the local ledger and Shopify payment transactions. Partial local advances leave Shopify unpaid.');
 for(const [label,field] of [['progress',order.config],['operations',order.operations],['local ledger',order.localLedger]])if(field&&!readable(()=>label==='local ledger'?localLedger(order):parse(field)))add(label,'Unreadable record','Preserve the raw snapshot and compare the original record with current Shopify evidence. Other history remains visible.');
 return rows;
}
export async function readOrderAudit(id,api=admin){
 const n=suffix(id),keys=['audit_order_'+n,'unpaid_cancel_'+n,'aura_return_write_'+n,'item_edit_'+n];
 const fields=[['config','custom','aura_preorder_order_v2'],['operations','custom','aura_preorder_operations_v1'],['localLedger','$app','preorder_local_payments_v1'],['exportQueue','custom','aura_preorder_export_queue_v2'],['exportReceipt','custom','aura_preorder_export_receipt_v2'],['payment','$app','preorder_payment_action_v1']];
 const money='shopMoney{amount currencyCode}';
 const query='query AuditOrder($id:ID!){order(id:$id){id name tags updatedAt cancelledAt test displayFinancialStatus paymentTerms{id} '+['totalPriceSet','currentTotalPriceSet','netPaymentSet','totalOutstandingSet'].map(k=>k+'{'+money+'}').join(' ')+fields.map(([alias,namespace,key])=>alias+':metafield(namespace:'+JSON.stringify(namespace)+',key:'+JSON.stringify(key)+'){value compareDigest}').join(' ')+'} currentAppInstallation{'+keys.map((key,i)=>'f'+i+':metafield(namespace:"aura_preorders",key:'+JSON.stringify(key)+'){value compareDigest}').join(' ')+'}}';
 const {order,currentAppInstallation:p}=await api(query,{id});
 if(!order?.tags?.includes(ORDER_TAG))throw Error('Select an Aura preorder.');
 const raw={notes:p?.f0,cancellation:p?.f1,return:p?.f2,edit:p?.f3,payment:order.payment};
 const records=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,readable(()=>parse(v))]));
 const recovery=recoveryItems(order,records);
 for(const [name,field] of Object.entries(raw))if(field&&!records[name])recovery.push({kind:name,state:'Unreadable record',action:'Preserve the raw snapshot. Do not clear the record or repeat the original action.'});
 return {order,timeline:auditTimeline(order,records),recovery,noteDigest:p?.f0?.compareDigest??null,snapshot:{version:1,orderId:id,capturedAt:new Date().toISOString(),orderUpdatedAt:order.updatedAt,raw:Object.fromEntries([...fields.map(([k])=>[k,order[k]?.value??null]),...Object.entries(raw).map(([k,v])=>[k,v?.value??null])]),records}};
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

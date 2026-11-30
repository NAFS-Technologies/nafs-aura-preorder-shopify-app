import {useState} from 'preact/hooks';
import {readOrderAudit,appendAuditNote} from '../../../../shared/models/audit.mjs';
import {Area,Button,ErrorBanner,Loading,useTask,useReadList,formatDate} from '../ui/Native.jsx';
function AuditContent({data,reload}){
 const [note,setNote]=useState(''),[token]=useState(()=>crypto.randomUUID()),[show,setShow]=useState(false),task=useTask();
 return <s-stack gap="base"><ErrorBanner error={task.error}/>
  <s-section heading="Recovery review"><s-stack gap="base">{data.recovery.length?data.recovery.map(r=><s-box key={r.kind} padding="base" border="base"><s-heading>{r.kind+' · '+r.state}</s-heading><s-paragraph>{r.action}</s-paragraph></s-box>):<s-text>No unresolved attempts in the loaded records.</s-text>}<s-link href={'shopify:admin/orders/'+data.order.id.split('/').at(-1)}>Open Shopify order</s-link></s-stack></s-section>
  <s-section heading="Recorded history"><s-stack gap="base">{data.timeline.map(e=><s-box key={e.id} padding="small" border="base"><s-text type="strong">{e.label}</s-text><s-paragraph>{e.note}</s-paragraph><s-text color="subdued">{e.source+' · '+(e.at?formatDate(e.at):'Time not recorded')+' · '+e.actor}</s-text></s-box>)}<s-text color="subdued">This timeline combines the records retained by each workflow. It is not Shopify’s full staff activity log; historical records can have their own retention limits.</s-text></s-stack></s-section>
  <s-section heading="Add review note"><s-stack gap="base"><Area label="Review note" value={note} onChange={setNote}/><Button busy={task.busy} disabled={!note.trim()} onClick={()=>task.run(async()=>{await appendAuditNote(data.order.id,{id:token,note,expectedDigest:data.noteDigest});reload();})}>Add note</Button></s-stack></s-section>
  <s-section heading="Recovery snapshot"><Button slot="secondary-actions" onClick={()=>setShow(s=>!s)}>{show?'Hide':'Show JSON'}</Button>{show?<s-text-area label="Private recovery snapshot — select and copy to a secure file" readOnly rows={12} value={JSON.stringify(data.snapshot,null,2)}/>:<s-text>Includes private transfer references and internal notes. Snapshot inspection never resets records or retries money-moving actions.</s-text>}</s-section>
 </s-stack>;
}
export function AuditV2({id}){
 const res=useReadList(()=>readOrderAudit('gid://shopify/Order/'+id),'order-audit:'+id);
 return <s-page heading={(res.data?.order.name||'Preorder')+' · audit and recovery'}><s-link slot="breadcrumb-actions" href={'/orders/'+id}>Preorder</s-link><Button slot="secondary-actions" busy={res.loading} onClick={res.reload}>Refresh evidence</Button><ErrorBanner error={res.error}/>{res.data?<AuditContent key={res.data.noteDigest} data={res.data} reload={res.reload}/>:<Loading/>}</s-page>;
}
export function OrderAuditPanel({id}){
 const res=useReadList(()=>readOrderAudit(id),'native-order-audit:'+id);
 return <s-stack gap="base"><Button busy={res.loading} onClick={res.reload}>Refresh audit evidence</Button><ErrorBanner error={res.error}/>{res.data?<AuditContent key={res.data.noteDigest} data={res.data} reload={res.reload}/>:res.loading?<Loading/>:null}</s-stack>;
}

import {useState} from 'preact/hooks';
import {automationStatus,getAutomations,saveAutomation} from '../../../../shared/models/automation.mjs';
import {acceptanceContextKey} from '../../../../shared/models/acceptance.mjs';
import {listPaymentQueue} from '../../../../shared/models/payment-worklist.mjs';
import {Area,Button,Check,ErrorBanner,Field,Loading,LocalTable,Select,useReadList,formatDate,toast} from '../ui/Native.jsx';
import {ConfirmDialog} from './StoreCatalog.jsx';

function WorkflowEvidence({item,data,onClose,onSaved}){
 const [state,setState]=useState('configured'),[workflow,setWorkflow]=useState(item.evidence?.workflow||''),[run,setRun]=useState(''),[note,setNote]=useState(''),[attested,setAttested]=useState(false);
 return <ConfirmDialog title={item.title} description="Record what you checked in Shopify Flow. This changes the setup record only." confirmLabel="Save setup evidence" onClose={onClose} onConfirm={async()=>{
  await saveAutomation({id:item.id,state,workflow,run,note,attested,contextKey:acceptanceContextKey(data.context)},data.digest);
  toast('Automation evidence saved');onClose();onSaved();
 }}>
  <Select label="Observed state" value={state} onChange={setState} options={[{value:'configured',label:'Workflow configured'},{value:'verified',label:'Successful run checked'},{value:'disabled',label:'Workflow disabled'}]}/>
  <Field label="Workflow reference" value={workflow} onChange={setWorkflow} required/>
  <Field label="Flow run reference" value={run} onChange={setRun} required={state==='verified'}/>
  <Area label="What was checked" value={note} onChange={setNote} required details="Include schedule, timezone, query coverage and observed outcome. Do not enter customer details."/>
  <Check label="I checked this state in Shopify Flow in the displayed store." checked={attested} onChange={setAttested}/>
 </ConfirmDialog>;
}
export function AutomationCenterV2(){
 const res=useReadList(getAutomations,'automation-setup'),queue=useReadList(()=>listPaymentQueue(),'automation-payment-preview'),[selected,setSelected]=useState(null),data=res.data;
 const rows=data?automationStatus(data.record,data.context):[],item=rows.find(row=>row.id===selected);
 const preview=(queue.data?.nodes||[]).filter(row=>['Expiry review','Needs reconciliation','Unreadable ledger','Ledger fully received'].includes(row.status));
 return <s-page heading="Automation center" inlineSize="large">
  <s-link slot="breadcrumb-actions" href="/settings">Settings</s-link>
  <Button slot="secondary-actions" busy={res.loading||queue.loading} onClick={()=>{res.reload();queue.reload();}}>Refresh</Button>
  <s-stack gap="base"><ErrorBanner error={res.error||queue.error}/>
   <s-banner tone="info">Workflows run in Shopify Flow after configuration and activation there. These are staff setup records; the app does not read live workflow activation or run history.</s-banner>
   {!data&&res.loading?<Loading label="Reading automation setup"/>:null}
   {data?<s-section heading={data.context.domain}><s-stack gap="base">
    <s-text>Store timezone: {data.context.timezone}. {data.context.development?'Development store':'Live store'}.</s-text>
    <s-paragraph>Use the Flow configuration pack for input queries, output schemas, tested code and failure handling. A changed store configuration requires another check.</s-paragraph>
    <s-stack direction="inline" gap="base"><Button href="/settings/acceptance">Store acceptance</Button><Button href="/payments">Payment worklist</Button><s-link href="https://github.com/NAFS-Technologies/nafs-aura-preorder-shopify-app/blob/main/docs/flow-pack/README.md" target="_blank">Flow configuration pack</s-link></s-stack>
   </s-stack></s-section>:null}
   <LocalTable heading="Workflow setup" label="Workflow setup" busy={res.loading} error={!!res.error} columns={['Workflow','Trigger','Recorded state','Evidence','Action']} rows={rows.map(row=>({key:row.id,cells:[
    <s-stack gap="small"><s-text type="strong">{row.title}</s-text><s-text color="subdued">{row.detail}</s-text></s-stack>,row.trigger,
    <s-badge tone={row.status==='Recheck required'?'warning':'auto'}>{row.status}</s-badge>,row.evidence?<s-stack gap="small"><s-text>{row.evidence.workflow}</s-text><s-text color="subdued">{formatDate(row.evidence.at)}</s-text></s-stack>:'—',
    <Button disabled={!data||res.loading||!!res.error} onClick={()=>setSelected(row.id)}>Record setup</Button>
   ]}))}/>
   <LocalTable heading="Local payment review preview" label="Local payment review preview" busy={queue.loading} error={!!queue.error} empty="No review items among the loaded orders" columns={['Order','Review','Advance deadline']} rows={preview.map(row=>({key:row.orderId,cells:[<s-link href={'/payments/'+row.orderId.split('/').at(-1)}>{row.name}</s-link>,row.status,row.dueAt?formatDate(row.dueAt):'—']}))}
    footer={<s-box padding="base"><s-stack gap="small"><s-text color="subdued">Preview of the 25 newest local-payment orders. Open the payment worklist to page through every order. Re-read the current order and provider statement before taking action.</s-text><Button href="/payments">Open payment worklist</Button></s-stack></s-box>}/>
  </s-stack>
  {item?<WorkflowEvidence item={item} data={data} onClose={()=>setSelected(null)} onSaved={res.reload}/>:null}
 </s-page>;
}

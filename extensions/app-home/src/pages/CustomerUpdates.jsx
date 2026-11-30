import {useEffect,useState} from 'preact/hooks';
import {loadCustomerUpdates,publishCustomerUpdate,respondToCustomerRequest} from '../../../../shared/models/customer-updates.mjs';
import {requestPending} from '../../../../shared/models/customer-requests.mjs';
import {Button,Area,Select,ErrorBanner,Loading,useResource,useTask,formatDate,toast} from '../ui/Native.jsx';
export function CustomerUpdates({id}){
 const orderId='gid://shopify/Order/'+id,res=useResource(()=>loadCustomerUpdates(orderId),'customer-updates:'+id),task=useTask(),data=res.data;
 const [form,setForm]=useState({expectedArrival:'',message:'',delayNote:''}),[reply,setReply]=useState(''),[outcome,setOutcome]=useState('reviewed');
 useEffect(()=>{if(data)setForm({expectedArrival:data.progress?.expectedArrival||'',message:data.progress?.message||'',delayNote:data.progress?.delayNote||''});},[data]);
 const set=(key,value)=>setForm(old=>({...old,[key]:value})),locked=task.busy||res.loading||!!res.error;
 const publish=()=>task.run(async()=>{await publishCustomerUpdate(orderId,form,data.order.customerProgress?.compareDigest??null);res.reload();toast('Customer update published');});
 const respond=()=>task.run(async()=>{await respondToCustomerRequest(orderId,data.customerRequest.id,{outcome,message:reply},{request:data.request?.compareDigest??null,response:data.response?.compareDigest??null});setReply('');res.reload();toast('Customer response saved');});
 return <s-page heading={data?'Customer updates · '+data.order.name:'Customer updates'} inlineSize="base">
  <s-link slot="breadcrumb-actions" href={'/orders/'+id}>Order</s-link><Button slot="secondary-actions" busy={res.loading} disabled={task.busy} onClick={res.reload}>Refresh</Button>
  <ErrorBanner error={res.error||task.error}/>
  {!data?res.loading?<Loading/>:null:<s-stack gap="base">
   <s-section heading="Publish progress"><s-stack gap="base">
    <s-paragraph>These fields appear on the customer’s order page. Include only information the customer should see. Order status comes from the order workflow.</s-paragraph>
    <s-date-field label="Expected arrival at merchant" value={form.expectedArrival} onChange={e=>set('expectedArrival',e.currentTarget.value)} details="An estimate, not a delivery promise. Clear it if the date is unknown."/>
    <Area label="Public update" value={form.message} onChange={x=>set('message',x)} details="Up to 1,200 characters. No private supplier notes or payment references."/>
    <Area label="Delay explanation" value={form.delayNote} onChange={x=>set('delayNote',x)} details="Up to 600 characters. Clear when the delay is resolved."/>
    <Button primary busy={task.busy} disabled={locked} onClick={publish}>Publish customer update</Button>
   </s-stack></s-section>
   <s-section heading="Cancellation request"><s-stack gap="base">
    {data.customerRequest?<><s-text type="strong">{requestPending(data.customerRequest,data.customerResponse)?'Awaiting merchant review':'Reviewed'}</s-text><s-paragraph>{data.customerRequest.reason}</s-paragraph><s-text color="subdued">Customer submitted: {formatDate(data.customerRequest.createdAt)}</s-text>
     {requestPending(data.customerRequest,data.customerResponse)?<><s-paragraph>Review the order’s cancellation and refund actions separately. This response only updates the customer’s request; it does not cancel or refund the order.</s-paragraph><Select label="Response" value={outcome} onChange={setOutcome} options={[{value:'reviewed',label:'Reviewed — see message'},{value:'declined',label:'Request declined'}]}/><Area label="Public response" value={reply} onChange={setReply} details="Up to 800 characters."/><Button busy={task.busy} disabled={locked||!reply.trim()} onClick={respond}>Save response</Button></>:<s-paragraph>{data.customerResponse?.message}</s-paragraph>}
    </>:<s-paragraph>{data.request?'The customer request has an unsupported format. Review it in Shopify before taking action.':'No customer request submitted.'}</s-paragraph>}
   </s-stack></s-section>
   {data.progress?.history?.length?<s-section heading="Published history"><s-stack gap="base">{[...data.progress.history].reverse().map((h,i)=><s-box key={i}><s-stack gap="small"><s-text type="strong">{h.label} · {formatDate(h.at)}</s-text>{h.message?<s-paragraph>{h.message}</s-paragraph>:null}{h.delayNote?<s-text>{h.delayNote}</s-text>:null}{h.expectedArrival?<s-text>Expected arrival: {h.expectedArrival}</s-text>:null}</s-stack></s-box>)}</s-stack></s-section>:null}
  </s-stack>}
 </s-page>;
}

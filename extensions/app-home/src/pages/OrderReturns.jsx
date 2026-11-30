import {useState} from 'preact/hooks';
import {
 DECLINE_REASONS,changeOrderReturn,createOrderReturn,listOrderReturns,prepareReturnCreation,processOrderReturn,
 quoteOrderReturn,readOrderReturn,returnLocations
} from '../../../../shared/models/order-returns.mjs';
import {orderActionAccess} from '../../../../shared/models/order-fulfillment.mjs';
import {format} from '../../../../shared/models/shopify.mjs';
import {Area,Button,Check,ErrorBanner,Loading,LocalTable,Select,toast,useReadList,useTask} from '../ui/Native.jsx';
import {formatDate,shortId} from '../ui/presentation.mjs';

const statuses={REQUESTED:'Requested',OPEN:'Open',CLOSED:'Closed',DECLINED:'Declined',CANCELED:'Cancelled'};
const actionLabels={approve:'Approve request',decline:'Decline request',cancel:'Cancel return',close:'Close return'};
const stockChoices=[{value:'NOT_RESTOCKED',label:'Do not restock'},{value:'RESTOCKED',label:'Restock'}];
const option=(value,label)=>({value,label});
const itemsSelected=quantities=>Object.entries(quantities).filter(([,quantity])=>quantity!==''&&quantity!=='0').map(([id,quantity])=>({id,quantity}));
const titleFor=item=>[item?.title,item?.variant].filter(Boolean).join(' · ');
const safeLink=value=>typeof value==='string'&&/^https?:\/\/[^\s]+$/i.test(value);
const ReturnStatus=({value})=><s-badge tone={value==='REQUESTED'?'warning':value==='OPEN'?'info':value==='CLOSED'?'success':'neutral'}>{statuses[value]||value}</s-badge>;

function Buttons({label,confirm,onBack,task,disabled=false,critical=false}){
 return <s-stack direction="inline" gap="small" alignItems="center">
  <Button primary tone={critical?'critical':undefined} busy={task.busy} onClick={confirm} disabled={disabled}>{label}</Button>
  <Button onClick={onBack} disabled={task.busy}>Back</Button>
 </s-stack>;
}
function Quantities({items,quantities,change,disabled}){
 return <s-stack gap="small">
  {items.map(item=><s-number-field key={item.id} label={titleFor(item)} min={0} max={item.quantity} step={1}
   details={item.quantity+' available'} value={quantities[item.id]??''} disabled={disabled}
   onInput={event=>{const quantity=event.currentTarget.value;change(old=>({...old,[item.id]:quantity}));}}/>)}
 </s-stack>;
}
function ReadError({error,onRetry,onBack,original}){
 return <s-stack gap="small">
  <ErrorBanner error={error}/>
  <s-stack direction="inline" gap="small" alignItems="center">
   <Button onClick={onRetry}>Try again</Button><Button onClick={onBack}>Back</Button><s-link href={original}>Open order in Shopify</s-link>
  </s-stack>
 </s-stack>;
}

function CreateReturn({orderId,onBack,onSaved,disabled,original}){
 const preview=useReadList(()=>prepareReturnCreation(orderId),'returnable:'+orderId);
 const task=useTask(),[quantities,setQuantities]=useState({}),[reason,setReason]=useState(''),[note,setNote]=useState('');
 const [confirming,setConfirming]=useState(false);
 const lines=itemsSelected(quantities),data=preview.data;
 const create=()=>task.run(async()=>{
  const result=await createOrderReturn(orderId,{revision:data.revision,lines,reason,note});
  toast('Return created');onSaved(result.id);
 });
 if(preview.error)return <ReadError error={preview.error} onRetry={preview.reload} onBack={onBack} original={original}/>;
 if(preview.loading||!data)return <Loading label="Checking returnable items"/>;
 if(!data.items.length)return <s-stack gap="small">
  <s-text color="subdued">Shopify has no returnable quantities on this preorder.</s-text><Button onClick={onBack}>Back</Button>
 </s-stack>;
 return <s-section heading={confirming?'Confirm return':'Create return'}>
  <s-stack gap="base">
   <ErrorBanner error={task.error}/>
   {confirming?<>
    <s-text>This creates an approved return in Shopify. Receive items and issue any refund in a separate step.</s-text>
    {data.reopensOrder?<s-text>Shopify will reopen this archived order when you create the return.</s-text>:null}
    <s-unordered-list>{lines.map(line=><s-list-item key={line.id}>{titleFor(data.items.find(item=>item.id===line.id))} × {line.quantity}</s-list-item>)}</s-unordered-list>
    <Buttons label="Create return" confirm={create} onBack={()=>setConfirming(false)} task={task} disabled={disabled}/>
   </>:<>
    <Quantities items={data.items} quantities={quantities} change={setQuantities} disabled={disabled}/>
    <Select label="Return reason" value={reason} onChange={setReason}
     options={[option('','No reason selected'),...data.reasons.map(item=>option(item.id,item.name))]}/>
    <Area label="Reason note" value={note} onChange={setNote}/>
    <Buttons label="Review return" confirm={()=>setConfirming(true)} onBack={onBack} task={task}
     disabled={disabled||!lines.length||lines.some(line=>!/^\d+$/.test(String(line.quantity))||Number(line.quantity)>data.items.find(item=>item.id===line.id)?.quantity)}/>
   </>}
  </s-stack>
 </s-section>;
}

function ReturnLifecycleForm({kind,orderId,returnId,detail,onBack,onSaved,disabled}){
 const task=useTask(),[notify,setNotify]=useState(false),[reason,setReason]=useState(''),[note,setNote]=useState('');
 const action=actionLabels[kind];
 const confirm=()=>task.run(async()=>{
  await changeOrderReturn(orderId,returnId,kind,{revision:detail.revision,notifyCustomer:notify,reason,note});
  toast('Return updated');onSaved(returnId);
 });
 const descriptions={
  approve:'Approve this return request and open a return for the customer.',
  decline:'Decline the customer’s return request for these items.',
  cancel:'Cancel this open return and release its returnable quantities.',
  close:'Close this return in Shopify. Closing issues no refund.'
 };
 return <s-section heading={action}>
  <s-stack gap="base">
   <ErrorBanner error={task.error}/>
   <s-text>{descriptions[kind]}</s-text>
   {kind==='decline'?<>
    <Select label="Decline reason" value={reason} onChange={setReason} options={[option('','Select reason'),...DECLINE_REASONS]} disabled={task.busy}/>
    <Area label="Note to customer" value={note} onChange={setNote}/>
   </>:null}
   {['approve','decline'].includes(kind)?<Check label="Notify customer" checked={notify} onChange={setNotify} disabled={task.busy}/>:null}
   <Buttons label={action} confirm={confirm} onBack={onBack} task={task} critical={['cancel','decline'].includes(kind)} disabled={disabled||kind==='decline'&&!reason}/>
  </s-stack>
 </s-section>;
}

function ProcessReturn({orderId,returnId,detail,onBack,onSaved,disabled}){
 const task=useTask(),[quantities,setQuantities]=useState({}),[disposition,setDisposition]=useState('NOT_RESTOCKED');
 const [location,setLocation]=useState(''),[refund,setRefund]=useState(false),[notify,setNotify]=useState(false),[quote,setQuote]=useState(null);
 const restock=disposition==='RESTOCKED';
 const access=useReadList(()=>restock?orderActionAccess('read_locations'):Promise.resolve(null),'return-location-access:'+restock);
 const canReadLocations=restock&&access.data?.granted&&!access.error;
 const locations=useReadList(()=>canReadLocations?returnLocations():Promise.resolve(null),'return-locations:'+!!canReadLocations);
 const items=detail.items.filter(item=>item.processable>0).map(item=>({...item,quantity:item.processable}));
 const lines=itemsSelected(quantities);
 const review=()=>task.run(async()=>{
  const input={revision:detail.revision,lines,disposition,location,refund,notifyCustomer:notify};
  const result=await quoteOrderReturn(orderId,returnId,input);
  setQuote({...result,input});
 });
 const process=()=>task.run(async()=>{
  await processOrderReturn(orderId,returnId,{...quote.input,confirmation:quote.confirmation});
  toast('Return processed');onSaved(returnId);
 });
 return <s-section heading={quote?'Confirm receipt':'Receive returned items'}>
  <s-stack gap="base">
   <ErrorBanner error={task.error}/>
   {quote?<>
    <s-unordered-list>{quote.input.lines.map(line=><s-list-item key={line.id}>{titleFor(items.find(item=>item.id===line.id))} × {line.quantity}</s-list-item>)}</s-unordered-list>
    <s-text>{restock?'Restock at '+locations.data?.find(item=>item.id===location)?.name:'Do not restock received items'}</s-text>
    <s-text type="strong">{quote.total?'Refund '+format(quote.total,quote.currency)+' '+quote.currency+' to original payment methods':'Process receipt without a refund'}</s-text>
    {quote.input.notifyCustomer?<s-text>Notify customer</s-text>:null}
    <Buttons label={quote.total?'Process and issue refund':'Process return'} confirm={process} onBack={()=>{task.setError('');setQuote(null);}} task={task} disabled={disabled}/>
   </>:<>
    <Quantities items={items} quantities={quantities} change={setQuantities} disabled={disabled||task.busy}/>
    <Select label="Received stock" value={disposition} onChange={setDisposition} options={stockChoices} disabled={task.busy}/>
    {restock&&canReadLocations?<>
     {locations.error?<s-stack gap="small"><ErrorBanner error={locations.error}/><Button onClick={locations.reload}>Retry locations</Button></s-stack>:null}
     <Select label="Restock location" value={location} onChange={setLocation} disabled={locations.loading||task.busy}
      options={[option('','Select location'),...(locations.data||[]).map(item=>option(item.id,item.name))]}/>
    </>:restock?<s-stack gap="small">
     <ErrorBanner error={access.error}/>
     {access.data?.href?<s-link href={access.data.href} target="_blank">Authorize location access in Shopify</s-link>:null}
     <Button busy={access.loading} onClick={access.reload}>Check location access</Button>
    </s-stack>:null}
    <Check label="Refund these items to the original payment methods" checked={refund} onChange={setRefund} disabled={task.busy}/>
    <Check label="Notify customer" checked={notify} onChange={setNotify} disabled={task.busy}/>
    <Buttons label="Review receipt" confirm={review} onBack={onBack} task={task}
     disabled={disabled||!lines.length||restock&&(!canReadLocations||!location)}/>
   </>}
  </s-stack>
 </s-section>;
}

function ReturnDetails({orderId,returnId,original,disabled,onBack,onSaved}){
 const [action,setAction]=useState('');
 const res=useReadList(()=>readOrderReturn(orderId,returnId),'return:'+orderId+':'+returnId),detail=res.data;
 const change=async id=>{setAction('');res.reload();onSaved(id);};
 if(res.error)return <ReadError error={res.error} onRetry={res.reload} onBack={onBack} original={original}/>;
 if(res.loading||!detail)return <Loading label="Loading return"/>;
 const formProps={orderId,returnId,detail,onBack:()=>setAction(''),onSaved:change,disabled};
 if(action==='process')return <ProcessReturn {...formProps}/>;
 if(action)return <ReturnLifecycleForm {...formProps} kind={action}/>;
 return <s-section heading={detail.name}>
  <s-stack gap="base">
   <s-stack direction="inline" alignItems="center" gap="small"><ReturnStatus value={detail.status}/><Button onClick={onBack}>All returns</Button></s-stack>
   <LocalTable label="Items in return" columns={['Item',{label:'Quantity',format:'numeric'},{label:'Processed',format:'numeric'},{label:'Refunded',format:'numeric'}]}
    rows={detail.items.map(item=>({key:item.id,cells:[
     <s-stack gap="small-200"><s-text type="strong">{titleFor(item)}</s-text>{item.reason||item.note?<s-text color="subdued">{[item.reason,item.note].filter(Boolean).join(' · ')}</s-text>:null}</s-stack>,
     item.quantity,item.processed,item.refunded
    ]}))} empty="No return items available"/>
   {detail.deliveries.length?<s-stack gap="small">
    <s-heading>Return shipments</s-heading>
    {detail.deliveries.map(({id,deliverable})=>{
     const tracking=deliverable?.tracking,label=deliverable?.label,trackingText=[tracking?.carrierName,tracking?.number].filter(Boolean).join(' · ');
     return <s-stack key={id} gap="small">
      {safeLink(tracking?.url)?<s-link href={tracking.url} target="_blank">{trackingText||'Track return'}</s-link>:<s-text>{trackingText||'Tracking unavailable'}</s-text>}
      {safeLink(label?.publicFileUrl)?<s-link href={label.publicFileUrl} target="_blank">Open return label</s-link>:null}
     </s-stack>;
    })}
   </s-stack>:null}
   {detail.actions.length?<s-stack direction="inline" gap="small">
    {detail.actions.map(kind=><Button key={kind} primary={kind==='process'} disabled={disabled} onClick={()=>setAction(kind)}>{kind==='process'?'Receive items':actionLabels[kind]}</Button>)}
   </s-stack>:null}
   {!detail.simple?<s-text color="subdued">Manage exchanges and third-party return shipments in Shopify.</s-text>:null}
   <s-link href={original}>Manage return shipping or special refunds in Shopify</s-link>
  </s-stack>
 </s-section>;
}

export function OrderReturns({order,reload,disabled,onClose}){
 const [view,setView]=useState(null);
 const res=useReadList(()=>listOrderReturns(order.id),'returns:'+order.id),data=res.data;
 const original='shopify:admin/orders/'+shortId(order.id);
 const close=()=>setView(null);
 const saved=id=>{setView({id});res.reload();reload();};
 const locked=disabled||data?.locked||res.loading||!!res.error;
 if(view?.create)return <CreateReturn orderId={order.id} onBack={close} onSaved={saved} disabled={locked} original={original}/>;
 if(view?.id)return <ReturnDetails orderId={order.id} returnId={view.id} original={original} disabled={locked} onBack={close} onSaved={saved}/>;
 return <s-stack gap="base">
  <s-stack direction="inline" alignItems="center" gap="small">
   <Button primary disabled={locked} onClick={()=>setView({create:true})}>Create return</Button>
   <Button busy={res.loading} onClick={res.reload}>Refresh returns</Button>
   {onClose?<Button onClick={onClose}>Close</Button>:null}
  </s-stack>
  <ErrorBanner error={res.error}/>
  {data?.locked?<s-banner tone="warning"><s-stack gap="small">
   <s-text>Shopify did not confirm a previous return change. Review the return before making another change.</s-text>
   <s-link href={original}>Open order in Shopify</s-link>
  </s-stack></s-banner>:null}
  <LocalTable label="Order returns" columns={['Return','Created','Status',{label:'Items',format:'numeric'},'Actions']}
   rows={(data?.returns||[]).map(item=>({key:item.id,cells:[
    <s-text type="strong">{item.name}</s-text>,formatDate(item.createdAt),<ReturnStatus value={item.status}/>,item.totalQuantity,
    <Button accessibilityLabel={'View '+item.name} onClick={()=>setView({id:item.id})}>View</Button>
   ]}))} busy={res.loading} error={!!res.error} empty="No returns yet"
   footer={data?.hasMore?<s-text color="subdued">Showing the first 50 Shopify returns.</s-text>:null}/>
 </s-stack>;
}

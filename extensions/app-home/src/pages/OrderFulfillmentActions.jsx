import {t} from '../ui/i18n.mjs';
import {useState} from 'preact/hooks';
import {
 createOrderFulfillment,fulfillmentAccess,fulfillmentBlocker,listFulfillmentRoutes,prepareFulfillment,prepareTracking,
 releasablePreorderHold,releasePreorderHold,routeBlocker,TRACKING_LIMIT,updateOrderTracking
} from '../../../../shared/models/order-fulfillment.mjs';
import {Button,Check,ErrorBanner,Field,Loading,Select,toast,useReadList,useTask} from '../ui/Native.jsx';
import {shortId} from '../ui/presentation.mjs';
function ConfirmDialog({title,description,onClose,onConfirm,children=null,confirmLabel='Confirm'}){
 const task=useTask();
 return <s-section heading={title}><s-stack gap="base"><ErrorBanner error={task.error}/><s-paragraph>{description}</s-paragraph>{children}<s-stack direction="inline" gap="small"><Button primary busy={task.busy} onClick={()=>task.run(onConfirm)}>{confirmLabel}</Button><Button disabled={task.busy} onClick={onClose}>Cancel</Button></s-stack></s-stack></s-section>;
}

const blankPackage={number:'',url:''};
const fields={company:'',packages:[blankPackage]};
const accessKey='merchant-fulfillment-access';
function FulfillmentAccessStatus({access}){
 if(access.loading)return <s-text color="subdued">Checking fulfillment access…</s-text>;
 if(access.data?.granted&&!access.error)return <s-badge tone="success">Authorized</s-badge>;
 const grantLink=access.error?'':access.data?.href;
 return <s-stack gap="small">
  {access.error?<ErrorBanner error={access.error}/>:
   <s-text color="subdued">{t('fulfillment.authorizeAuraFulfill')}</s-text>}
  <s-stack direction="inline" gap="small" alignItems="center">
   {grantLink?<s-link href={grantLink} target="_blank">Authorize fulfillment in Shopify</s-link>:null}
   <Button onClick={access.reload}>Check access</Button>
  </s-stack>
 </s-stack>;
}
export function FulfillmentAccess(){
 const access=useReadList(()=>fulfillmentAccess(),accessKey);
 return <FulfillmentAccessStatus access={access}/>;
}

function TrackingFields({tracking,onChange,required,disabled}){
 const {packages}=tracking,multiple=packages.length>1;
 const setPackages=next=>onChange({...tracking,packages:next});
 const update=(index,field,value)=>setPackages(packages.map((entry,i)=>i===index?{...entry,[field]:value}:entry));
 return <s-stack gap="small">
  <Field label="Carrier" value={tracking.company} onChange={company=>onChange({...tracking,company})} disabled={disabled}/>
  {packages.map(({number,url},index)=>{
   const prefix=multiple?'Package '+(index+1)+' ':'';
   return <s-stack key={index} gap="small">
    {multiple?<s-divider/>:null}
    <Field label={prefix+(multiple?'tracking number':'Tracking number')} value={number} onChange={value=>update(index,'number',value)} required={required||multiple} disabled={disabled}/>
    <Field label={prefix+(multiple?'tracking URL':'Tracking URL')} value={url} onChange={value=>update(index,'url',value)} disabled={disabled}/>
    {multiple?<Button variant="tertiary" accessibilityLabel={'Remove package '+(index+1)} disabled={disabled} onClick={()=>setPackages(packages.filter((_,i)=>i!==index))}>Remove package</Button>:null}
   </s-stack>;
  })}
  <Button disabled={disabled||packages.length>=TRACKING_LIMIT} onClick={()=>setPackages([...packages,blankPackage])}>Add package</Button>
 </s-stack>;
}

function ShipmentForm({preview,trackingOnly,orderId,targetId,onSaved,onClose}){
 const [selected,setSelected]=useState(()=>trackingOnly?[]:preview.lines.filter(line=>line.available).map(line=>line.id));
 const [tracking,setTracking]=useState(()=>trackingOnly?preview.tracking:fields),[notify,setNotify]=useState(false);
 const trackingChanged=trackingOnly&&JSON.stringify(tracking)!==JSON.stringify(preview.tracking);
 const missingNumber=(trackingOnly||tracking.packages.length>1||tracking.company.trim()||tracking.packages[0].url.trim())&&tracking.packages.some(entry=>!entry.number.trim());
 const task=useTask();
 const submit=()=>task.run(async()=>{
  const request={revision:preview.revision,tracking,notifyCustomer:notify};
  if(trackingOnly)await updateOrderTracking(orderId,targetId,request);
  else await createOrderFulfillment(orderId,targetId,{...request,lineIds:selected});
  toast(trackingOnly?'Tracking updated':'Fulfillment created');
  onSaved();
 });
 const toggle=(id,value)=>setSelected(ids=>value?[...new Set([...ids,id])]:ids.filter(entry=>entry!==id));
 return <s-stack gap="base">
   <ErrorBanner error={task.error}/>
   {!trackingOnly?<>
    <s-text type="strong">{preview.location}</s-text>
    {preview.lines.length?<s-stack gap="small">
     {preview.lines.map(line=><Check key={line.id}
      label={[line.title,line.variant,line.quantity+' to fulfill'].filter(Boolean).join(' · ')}
      details={line.available?undefined:t('fulfillment.requiresFullReceipt')}
      disabled={!line.available||task.busy} checked={selected.includes(line.id)} onChange={checked=>toggle(line.id,checked)}/>)}
    </s-stack>:<s-text color="subdued">No items remain on this shipment.</s-text>}
    <s-divider/>
   </>:null}
   <TrackingFields tracking={tracking} onChange={setTracking} required={trackingOnly} disabled={task.busy}/>
   <Check label={trackingOnly?'Send tracking update to customer':'Send shipping confirmation to customer'}
    checked={notify} onChange={setNotify} disabled={task.busy}/>
   <s-stack direction="inline" gap="small">
    <Button primary busy={task.busy} disabled={!!missingNumber||(trackingOnly?!trackingChanged:!selected.length)} onClick={submit}>
     {trackingOnly?'Save tracking':'Fulfill selected items'}
    </Button>
    <Button disabled={task.busy} onClick={onClose}>Cancel</Button>
   </s-stack>
 </s-stack>;
}

function ShipmentEditor({orderId,target,original,onClose,onSaved}){
 const trackingOnly=target.kind==='tracking';
 const res=useReadList(
  ()=>trackingOnly?prepareTracking(orderId,target.id):prepareFulfillment(orderId,target.id),
  'shipment-editor:'+orderId+':'+target.id
 );
 const saved=()=>{onClose();onSaved();};
 return <s-section heading={trackingOnly?'Edit tracking':'Fulfill items'}>
  {res.error?<s-stack gap="base">
   <ErrorBanner error={res.error}/>
   <s-stack direction="inline" gap="small"><Button onClick={res.reload}>Try again</Button><Button onClick={onClose}>Cancel</Button><s-link href={original}>Open order in Shopify</s-link></s-stack>
  </s-stack>:res.loading||!res.data?<s-stack gap="base">
   <Loading label="Checking shipment details"/><s-stack direction="inline"><Button onClick={onClose}>Cancel</Button></s-stack>
  </s-stack>:
   <ShipmentForm preview={res.data} trackingOnly={trackingOnly} orderId={orderId} targetId={target.id} onSaved={saved} onClose={onClose}/>}
 </s-section>;
}

export function OrderFulfillmentActions({order,reload,busy}){
 const [target,setTarget]=useState(null),[shipmentId,setShipmentId]=useState('');
 const blocker=fulfillmentBlocker(order);
 const access=useReadList(()=>blocker?Promise.resolve(null):fulfillmentAccess(),blocker?'unavailable-'+accessKey:accessKey);
 const enabled=!blocker&&access.data?.granted&&!access.error;
 const routes=useReadList(()=>enabled?listFulfillmentRoutes(order.id):Promise.resolve(null),'fulfillment-routes:'+order.id+':'+!!enabled);
 const shipments=(order.fulfillments||[]).filter(shipment=>shipment.status==='SUCCESS');
 const shipment=shipments.find(item=>item.id===shipmentId)||shipments[0];
 const original='shopify:admin/orders/'+shortId(order.id);
 const refresh=()=>{routes.reload();reload();};
 const disabled=busy||!!target||access.loading;
 return <s-stack gap="base">
  <s-divider/>
  {blocker?<s-text color="subdued">{blocker}</s-text>:!enabled?<FulfillmentAccessStatus access={access}/>:<>
   {routes.loading&&!routes.data?<s-stack direction="inline" gap="small" alignItems="center"><s-spinner accessibilityLabel="Checking Shopify fulfillment"/><s-text color="subdued">Checking Shopify fulfillment…</s-text></s-stack>:null}
   {routes.error?<s-stack gap="small"><ErrorBanner error={routes.error}/><Button onClick={()=>{access.reload();routes.reload();}}>Check access and retry</Button></s-stack>:null}
   {!routes.error&&routes.data?<>
    {routes.data.routes.map(route=>{
     const reason=routeBlocker(route),label=route.assignedLocation?.name||'Shipping location';
     const holdId=releasablePreorderHold(route);
     return <s-stack key={route.id} direction="inline" justifyContent="space-between" alignItems="center" gap="small">
      <s-stack gap="small-200">
       <s-text type="strong">{label}</s-text>{reason?<s-text color="subdued">{reason}</s-text>:null}
      </s-stack>
      {holdId?<Button disabled={disabled||routes.loading} onClick={()=>setTarget({kind:'release',id:route.id,holdId})}>Release preorder hold</Button>:
       reason?<s-link href={original}>Open fulfillment in Shopify</s-link>:
       <Button disabled={disabled||routes.loading} accessibilityLabel={'Fulfill items from '+label}
        onClick={()=>setTarget({kind:'fulfill',id:route.id})}>Fulfill items</Button>}
     </s-stack>;
    })}
    {routes.data.hasMore||!routes.data.routes.length&&order.displayFulfillmentStatus!=='FULFILLED'?<s-text color="subdued">{t('fulfillment.openShopifyOrder')}</s-text>:null}
   </>:null}
   {shipment?<s-stack direction="inline" gap="small" alignItems="center">
    {shipments.length>1?<Select label="Shipment" value={shipment.id} onChange={setShipmentId} options={shipments.map(item=>({value:item.id,label:item.name}))}/>:null}
    <Button disabled={disabled} onClick={()=>setTarget({kind:'tracking',id:shipment.id})}>{shipment.trackingInfo.length?'Edit tracking':'Add tracking'}</Button>
   </s-stack>:null}
  </>}
  <s-link href={original}>Buy shipping label in Shopify</s-link>
  {target?.kind==='release'?<ConfirmDialog title="Release preorder hold" confirmLabel="Release hold"
   description="Release the unknown-delivery-date hold for this shipment. Fulfillment is a separate step."
   onClose={()=>setTarget(null)} onConfirm={async()=>{
    await releasePreorderHold(order.id,target.id,target.holdId);setTarget(null);toast('Preorder hold released');refresh();
   }}/>:target?<ShipmentEditor key={target.id} orderId={order.id} target={target} original={original} onClose={()=>setTarget(null)} onSaved={refresh}/>:null}
 </s-stack>;
}

import {useState} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {allocations,allocationBalance,changeAllocation} from '../../../../shared/models/allocations.mjs';
import {listPurchases,purchaseName,purchaseStatus} from '../../../../shared/models/purchase-orders.mjs';
import {operationalReport} from '../../../../shared/models/operations.mjs';
import {recentWindow} from '../../../../shared/models/native-report.mjs';
import {Button,Area,NumberField,Select,LocalTable,ErrorBanner,ResponsiveGrid,useReadList,toast} from '../ui/Native.jsx';
import {shortId} from '../ui/presentation.mjs';
import {ConfirmDialog} from './StoreCatalog.jsx';
const root='/procurement/allocations';
export function AllocationsV2(){
 const loc=useLocation(),[purchaseId,setPurchase]=useState(loc.query.purchase||''),[range,setRange]=useState(recentWindow),[applied,setApplied]=useState(recentWindow),[action,setAction]=useState(null);
 const ledger=useReadList(allocations,'allocations'),purchases=useReadList(listPurchases,'purchase-orders');
 const requirements=useReadList(()=>operationalReport(applied.from,applied.to),'allocation-requirements:'+JSON.stringify(applied));
 const list=ledger.data?.allocations||[],po=(purchases.data||[]).find(p=>p.id===purchaseId),linked=list.filter(a=>!a.releasedAt&&a.purchaseId===purchaseId);
 const excluded=new Set((requirements.data?.excluded||[]).map(x=>x.id)),candidates=[],review=[];
 for(const group of requirements.data?.groups||[]){
  const line=po?.lines.find(l=>l.id===group.key);if(!line)continue;
  for(const order of group.orders){
   if(excluded.has(order.id))continue;
   try{
    const demand=allocationBalance(list,{orderId:order.id,lineId:order.lineId,required:order.required,received:order.received});
    const supply=allocationBalance(list,{purchaseId:po.id,variantId:line.id,required:line.quantity,received:line.received});
    const available=Math.min(demand.available,supply.available);
    if(available)candidates.push({...order,title:group.title,variantId:line.id,available});
   }catch(e){review.push(order.name+': '+(e instanceof Error?e.message:'Review receipts.'));}
  }
 }
 const refresh=()=>{ledger.reload();purchases.reload();requirements.reload();};
 return <s-page heading="Procurement allocations" inlineSize="large"><s-link slot="breadcrumb-actions" href="/procurement">Purchase orders</s-link>
  <Button slot="secondary-actions" busy={ledger.loading||purchases.loading||requirements.loading} onClick={refresh}>Refresh</Button>
  <s-stack gap="base"><ErrorBanner error={ledger.error||purchases.error||requirements.error}/>{review.length?<s-banner tone="warning">{review.length} order lines require receipt reconciliation. {review[0]}</s-banner>:null}
   <s-section heading="Purchase order"><Select label="Purchase order" value={purchaseId} onChange={setPurchase} options={[{value:'',label:'Select an ordered purchase'},...(purchases.data||[]).filter(p=>p.id===purchaseId||['Ordered','Partially received'].includes(purchaseStatus(p))).map(p=>({value:p.id,label:purchaseName(p.id)+' · '+p.supplier}))]}/>
    {po?<s-paragraph><s-link href={'/procurement/'+po.id}>Open purchase order</s-link></s-paragraph>:null}</s-section>
   <LocalTable heading="Allocated order lines" label="Allocated lines" columns={['Order','Product','Allocated','Received','Closed losses','Actions']} busy={ledger.loading} error={!!ledger.error}
    rows={linked.map(a=>({key:a.id,cells:[<s-link href={'/orders/'+shortId(a.orderId)}>{a.orderName}</s-link>,a.title,a.quantity,a.received,a.failed||0,<s-stack direction="inline" gap="small"><Button onClick={()=>setAction({...a,kind:'save'})}>Edit quantity</Button>{!a.received?<Button onClick={()=>setAction({...a,kind:'release'})}>Release</Button>:null}</s-stack>]}))} empty="No allocated lines" emptyDescription="Link paid preorder lines to this purchase order before creating a shipment."/>
   {linked.length?<Button href="/procurement/shipments/new">Create shipment</Button>:null}
   <s-section heading="Find unallocated demand"><ResponsiveGrid columns="1fr 1fr auto"><s-date-field label="Orders from" value={range.from} onChange={e=>setRange({...range,from:e.currentTarget.value})}/><s-date-field label="Orders through" value={range.to} onChange={e=>setRange({...range,to:e.currentTarget.value})}/><Button disabled={requirements.loading} onClick={()=>setApplied({...range})}>Apply dates</Button></ResponsiveGrid>
    <s-paragraph color="subdued">Only payment-verified preorders without open issues are eligible. Current order quantities and all purchase allocations are checked again when you save.</s-paragraph>
    {requirements.data?<s-paragraph>{requirements.data.excluded.length} excluded requirements; {requirements.data.unavailable.length} orders unavailable. Review exceptions in purchase requirements.</s-paragraph>:null}</s-section>
   <LocalTable label="Available order lines" columns={['Order','Product','Available','Action']} busy={requirements.loading} error={!!requirements.error} rows={candidates.map(c=>({key:c.lineId,cells:[c.name,c.title,c.available,<Button disabled={!ledger.data||ledger.loading} onClick={()=>setAction({kind:'save',id:crypto.randomUUID().replace(/-/g,''),purchaseId:po.id,orderId:c.id,lineId:c.lineId,variantId:c.variantId,title:c.title,quantity:c.available})}>Allocate</Button>]}))} empty={po?'No unallocated eligible demand in this date range':'Select a purchase order'} resetKey={purchaseId+JSON.stringify(applied)}/>
  </s-stack>
  {action?<AllocationDialog action={action} digest={ledger.data.digest} onClose={()=>setAction(null)} onSaved={()=>{setAction(null);refresh();}}/>:null}
 </s-page>;
}
function AllocationDialog({action,digest,onClose,onSaved}){
 const [quantity,setQuantity]=useState(String(action.quantity)),[note,setNote]=useState('');
 const release=action.kind==='release';
 return <ConfirmDialog title={release?'Release allocation':'Allocate order quantity'} description={release?'The unreceived quantity becomes available for purchasing again. Cancel draft or unreceived shipments first.':action.title+' · Quantities are reserved against the concrete Shopify order line.'} onClose={onClose} onConfirm={async()=>{await changeAllocation({...action,quantity,note},digest);toast(release?'Allocation released':'Allocation saved');onSaved();}}>
  {release?<Area label="Release reason" value={note} onChange={setNote} required/>:<NumberField label="Allocated quantity" value={quantity} onChange={setQuantity} min={1} required/>}
 </ConfirmDialog>;
}

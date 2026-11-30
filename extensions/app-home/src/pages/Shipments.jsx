import {useState} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {shipments,saveShipment,changeShipment,receiveShipment,shipmentName,shipmentStatus,shipmentDraft,shipmentCosts,SHIPMENT_LINE_LIMIT} from '../../../../shared/models/shipments.mjs';
import {allocations} from '../../../../shared/models/allocations.mjs';
import {reservedQuantity} from '../../../../shared/models/procurement-state.mjs';
import {purchaseName} from '../../../../shared/models/purchase-orders.mjs';
import {format} from '../../../../shared/models/shopify.mjs';
import {Button,Field,Area,NumberField,Select,Check,LocalTable,ErrorBanner,Loading,Search,ViewGroup,IndexControls,ResponsiveGrid,Row,ResourceMenu,useReadList,useTask,toast} from '../ui/Native.jsx';
import {formatDate,formatCalendarDate,matchAny,shortId} from '../ui/presentation.mjs';
import {ConfirmDialog} from './StoreCatalog.jsx';
const root='/procurement/shipments';
export function ShipmentsV2(){
 const res=useReadList(shipments,'shipments'),[query,setQuery]=useState(''),[view,setView]=useState('Open');
 const rows=(res.data?.shipments||[]).filter(s=>(view==='All'||(view==='Closed'?!!s.closedAt||!!s.cancelledAt:!s.closedAt&&!s.cancelledAt))&&matchAny([s.reference,s.carrier,s.tracking,s.origin,s.destination],query)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
 return <s-page heading="Shipments" inlineSize="large"><s-link slot="breadcrumb-actions" href="/procurement">Purchase orders</s-link>
  <Button slot="primary-action" primary href={root+'/new'}>Create shipment</Button><Button slot="secondary-actions" busy={res.loading} onClick={res.reload}>Refresh</Button>
  <ErrorBanner error={res.error}/><LocalTable label="Shipments" columns={['Shipment','Status','Route','Expected arrival','Received','Exceptions','Costs']} busy={res.loading} error={!!res.error}
   rows={rows.map(s=>{const c=shipmentCosts(s);return {key:s.id,linkId:s.id,cells:[<s-link id={s.id} href={root+'/'+s.id}>{shipmentName(s)}</s-link>,<s-badge>{shipmentStatus(s)}</s-badge>,s.origin+' → '+s.destination,formatCalendarDate(s.eta),s.lines.reduce((n,l)=>n+l.received,0)+' / '+s.lines.reduce((n,l)=>n+l.quantity,0),s.lines.reduce((n,l)=>n+l.damaged+l.shortage,0),c.total===null?'Incomplete':format(c.total,c.currency)+(c.final?' · Final':' · Estimate')]};})}
   filters={<IndexControls views={<ViewGroup value={view} options={['Open','Closed','All']} onChange={setView}/>} search={<Search label="Search shipments" value={query} onChange={setQuery}/>}/>} resetKey={view+query} empty="No matching shipments" emptyDescription="Create a shipment from allocated purchase order lines."/>
 </s-page>;
}
export function ShipmentV2({id}){
 const res=useReadList(shipments,'shipments'),ledger=useReadList(allocations,'allocations');
 const reload=()=>{res.reload();ledger.reload();};
 if(!res.data||!ledger.data||res.error||ledger.error)return <s-page heading="Shipment"><ErrorBanner error={res.error||ledger.error}/>{res.error||ledger.error?<Button onClick={reload}>Try again</Button>:<Loading/>}</s-page>;
 const shipment=res.data.shipments.find(s=>s.id===id);
 if(id!=='new'&&!shipment)return <s-page heading="Shipment unavailable"><Button href={root}>View shipments</Button></s-page>;
 return <ShipmentEditor key={id+res.data.digest} shipment={shipment} all={res.data.shipments} allocations={ledger.data.allocations} digest={res.data.digest} reload={reload}/>;
}
function ShipmentEditor({shipment,all,allocations,digest,reload}){
 const loc=useLocation(),task=useTask(),[id]=useState(()=>shipment?.id||crypto.randomUUID().replace(/-/g,''));
 const initial=shipment?shipmentDraft(shipment):{reference:'',carrier:'',tracking:'',trackingUrl:'',origin:'',destination:'',eta:'',currency:'BDT',costs:{freight:'',duty:'',other:''},costsFinal:false,note:'',lines:Array.from([])};
 const [draft,setDraft]=useState(initial),[selected,setSelected]=useState(''),[action,setAction]=useState(''),[receipt,setReceipt]=useState(null),[changeNote,setChangeNote]=useState('');
 const dirty=JSON.stringify(draft)!==JSON.stringify(initial),editable=!shipment?.departedAt&&!shipment?.cancelledAt,open=shipment?.departedAt&&!shipment.closedAt&&!shipment.cancelledAt;
 const change=(key,value)=>setDraft(old=>({...old,[key]:value})),capacity=a=>a.quantity-reservedQuantity(all.filter(s=>s.id!==id),a.id);
 const options=allocations.filter(a=>!a.releasedAt&&!draft.lines.some(l=>l.allocationId===a.id)&&capacity(a)>0);
 const save=()=>task.run(async()=>{await saveShipment(id,{...draft,changeNote},digest);toast('Shipment saved');reload();if(!shipment)loc.route(root+'/'+id);});
 const source=id=>allocations.find(a=>a.id===id),unitTotal=draft.lines.reduce((n,l)=>n+Number(l.quantity||0),0);
 return <s-page heading={shipment?shipmentName(shipment):'Create shipment'} inlineSize="large"><s-link slot="breadcrumb-actions" href={root}>Shipments</s-link>
  {!shipment?.cancelledAt?<Button slot="primary-action" primary busy={task.busy} disabled={!!shipment&&!dirty} onClick={save}>Save</Button>:null}
  {shipment?<ResourceMenu slot="secondary-actions" id="shipment-actions" items={[
   {label:'Refresh',onClick:reload},
   !shipment.departedAt&&!shipment.cancelledAt?{label:'Mark as departed',disabled:dirty,onClick:()=>setAction('depart')}:null,
   open?{label:'Close receiving',disabled:dirty,onClick:()=>setAction('close')}:null,
   !shipment.closedAt&&!shipment.cancelledAt?{label:'Cancel shipment',disabled:dirty,onClick:()=>setAction('cancel')}:null
  ]}/>:null}
  <s-stack gap="base"><ErrorBanner error={task.error}/>{shipment?<s-badge>{shipmentStatus(shipment)}</s-badge>:null}
   <s-section heading="Route and tracking"><s-stack gap="base"><ResponsiveGrid columns="1fr 1fr"><Field label="Shipment reference" value={draft.reference} onChange={v=>change('reference',v)} required/><s-date-field label="Expected arrival" value={draft.eta} onChange={e=>change('eta',e.currentTarget.value)}/><Field label="Origin" value={draft.origin} onChange={v=>change('origin',v)} required/><Field label="Destination" value={draft.destination} onChange={v=>change('destination',v)} required/><Field label="Carrier" value={draft.carrier} onChange={v=>change('carrier',v)}/><Field label="Tracking number" value={draft.tracking} onChange={v=>change('tracking',v)}/></ResponsiveGrid>
    <Field label="HTTPS tracking link" value={draft.trackingUrl} onChange={v=>change('trackingUrl',v)}/>{shipment?.trackingUrl?<s-link href={shipment.trackingUrl} target="_blank">Track shipment</s-link>:null}<Area label="Shipment notes" value={draft.note} onChange={v=>change('note',v)}/></s-stack></s-section>
   <LocalTable heading={'Manifest · '+unitTotal+' units'} label="Shipment manifest" columns={['Order / purchase','Product','Units','Good','Damaged','Short','Actions']}
    rows={draft.lines.map(l=>{const a=source(l.allocationId);return {key:l.allocationId,cells:[a?<s-stack gap="small"><s-link href={'/orders/'+shortId(a.orderId)}>{a.orderName}</s-link><s-link href={'/procurement/'+a.purchaseId}>{purchaseName(a.purchaseId)}</s-link></s-stack>:'Unavailable allocation',a?.title||'—',editable?<NumberField label={'Units · '+(a?.title||'allocation')} value={l.quantity} min={1} max={a?capacity(a):0} onChange={quantity=>change('lines',draft.lines.map(x=>x===l?{...x,quantity}:x))}/>:l.quantity,l.received||0,l.damaged||0,l.shortage||0,editable?<Button onClick={()=>change('lines',draft.lines.filter(x=>x!==l))}>Remove</Button>:open?<Button disabled={dirty} onClick={()=>setReceipt(l)}>Record receipt</Button>:'—']};})}
    filters={editable?<ResponsiveGrid><Select label="Allocated order line" value={selected} onChange={setSelected} options={[{value:'',label:'Choose an allocation'},...options.map(a=>({value:a.id,label:a.orderName+' · '+a.title+' · '+capacity(a)+' available'}))]}/><Button disabled={!selected||draft.lines.length>=SHIPMENT_LINE_LIMIT} onClick={()=>{const a=source(selected);if(a)change('lines',[...draft.lines,{allocationId:a.id,quantity:capacity(a),received:0,damaged:0,shortage:0}]);setSelected('');}}>Add line</Button></ResponsiveGrid>:null}
    empty="No allocated lines" emptyDescription="Allocate paid demand to a purchase order, then add it to this manifest."/>
   <s-section heading="Shipment costs"><s-stack gap="base"><s-paragraph color="subdued">Record carrier freight, import duties and additional charges once. Supplier shipping and tax belong on the purchase order. Different currencies remain separate.</s-paragraph><ResponsiveGrid columns="1fr 1fr"><Field label="Currency code" value={draft.currency} onChange={v=>change('currency',v)}/>{['freight','duty','other'].map(k=><Field key={k} label={k==='freight'?'Carrier freight':k==='duty'?'Import duties':'Other charges'} value={draft.costs[k]} onChange={v=>change('costs',{...draft.costs,[k]:v})}/>)}</ResponsiveGrid><Check label="Costs are final and invoiced" checked={draft.costsFinal} onChange={v=>change('costsFinal',v)}/>{shipment?.departedAt?<Area label="Reason for cost changes" value={changeNote} onChange={setChangeNote}/>:null}</s-stack></s-section>
   {shipment?<LocalTable heading="Shipment history" label="Shipment events" columns={['When','Event','Note']} rows={[...(shipment.events||[])].reverse().map((e,i)=>({key:String(i),cells:[formatDate(e.at),e.kind,e.note||'—']}))} empty="No events"/>:null}
  </s-stack>
  {action?<ShipmentAction shipment={shipment} action={action} digest={digest} onClose={()=>setAction('')} onSaved={()=>{setAction('');reload();}}/>:null}
  {receipt?<ShipmentReceipt shipment={shipment} line={receipt} digest={digest} onClose={()=>setReceipt(null)} onSaved={()=>{setReceipt(null);reload();}}/>:null}
 </s-page>;
}
function ShipmentAction({shipment,action,digest,onClose,onSaved}){
 const [note,setNote]=useState('');
 const label=action==='depart'?'Mark as departed':action==='close'?'Close receiving':'Cancel shipment';
 return <ConfirmDialog title={label} description={action==='close'?'Every unit must be received, damaged or short. Closing makes receipt counts final and releases replacement demand for lost units. Resolve linked order issues before purchasing replacements.':action==='depart'?'Confirm this shipment has left its origin. Manifest quantities become fixed.':'Cancel only after confirming the carrier or supplier booking is void. Existing received shipments cannot be cancelled.'} onClose={onClose} onConfirm={async()=>{await changeShipment(shipment.id,{kind:action,note},digest);toast('Shipment updated');onSaved();}}><Area label="Reason or reference" value={note} onChange={setNote} required={action==='cancel'}/></ConfirmDialog>;
}
function ShipmentReceipt({shipment,line,digest,onClose,onSaved}){
 const [input,setInput]=useState({received:String(line.received),damaged:String(line.damaged),shortage:String(line.shortage),note:''});
 return <ConfirmDialog title="Record shipment receipt" description={'Enter cumulative totals for these '+line.quantity+' shipped units. Good units update both the purchase order and the customer order. Damaged or missing units open an order exception.'} onClose={onClose} onConfirm={async()=>{await receiveShipment(shipment.id,line.allocationId,input,digest);toast('Receipt recorded');onSaved();}}>
  {['received','damaged','shortage'].map(k=><NumberField key={k} label={k==='received'?'Good units received':k==='damaged'?'Damaged units':'Short or missing units'} value={input[k]} max={line.quantity} onChange={v=>setInput({...input,[k]:v})}/>)}<Area label="Damage, shortage or correction details" value={input.note} onChange={note=>setInput({...input,note})}/>
 </ConfirmDialog>;
}

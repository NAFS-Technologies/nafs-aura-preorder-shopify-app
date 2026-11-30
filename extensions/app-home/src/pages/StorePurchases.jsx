import {t} from '../ui/i18n.mjs';
import {useEffect,useRef,useState} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {admin,currencyDigits,format,toMinor} from '../../../../shared/models/shopify.mjs';
import {operationalReport} from '../../../../shared/models/operations.mjs';
import {
 PURCHASE_CURRENCY_QUERY,PURCHASE_LINE_LIMIT,changePurchase,getPurchase,listPurchases,listPurchaseVariants,purchaseDraft,
 purchaseName,purchaseOrderCsv,purchaseStatus,purchaseTotals,savePurchase,variantIdPattern
} from '../../../../shared/models/purchase-orders.mjs';
import {
 Area,Button,Check,ColumnOptions,Empty,ErrorBanner,Field,FilterChips,IndexControls,IndexPopover,Loading,LocalTable,
 NumberField,ResourceMenu,ResponsiveGrid,Row,Search,Select,ViewGroup,toast,usePagedList,useReadList,useTask
} from '../ui/Native.jsx';
import {formatCalendarDate,formatDate,matchAny} from '../ui/presentation.mjs';
import {ConfirmDialog} from './StoreCatalog.jsx';
import {suppliers} from '../../../../shared/models/suppliers.mjs';
import {allocations} from '../../../../shared/models/allocations.mjs';

const root='/procurement';
const views=['All','Draft','Ordered','Partially received','Received','Cancelled'];
const sorts=[
 {value:'newest',label:'Created, newest first'},{value:'oldest',label:'Created, oldest first'},
 {value:'supplier',label:'Supplier, A–Z'},{value:'destination',label:'Destination, A–Z'}
];
const optionalColumns=['Destination','Expected arrival','Items','Total'];
const number=new Intl.NumberFormat();
const orderHref=id=>root+'/'+id;
const labelFor=line=>[line.title,line.variant,line.sku].filter(Boolean).join(' · ');
const quantity=value=>number.format(value);
const toneFor={Draft:'neutral',Ordered:'info','Partially received':'warning',Received:'success',Cancelled:'critical'};
const PurchaseBadge=({order})=><s-badge tone={toneFor[purchaseStatus(order)]}>{purchaseStatus(order)}</s-badge>;
function filterOptions(orders,key,label){
 /** @type {Set<string>} */
 const values=new Set(orders.map(order=>String(order[key]||'')).filter(Boolean));
 return [{value:'',label},...[...values].sort((a,b)=>String(a).localeCompare(String(b)))];
}

export function PurchasesV2(){
 const res=useReadList(()=>listPurchases(),'purchase-orders');
 const [query,setQuery]=useState(''),[view,setView]=useState('All'),[supplier,setSupplier]=useState(''),[destination,setDestination]=useState('');
 const [sort,setSort]=useState('newest'),[hidden,setHidden]=useState([]);
 const orders=res.data||[];
 const rows=orders.filter(order=>(view==='All'||purchaseStatus(order)===view)
  &&(!supplier||order.supplier===supplier)&&(!destination||order.destination===destination)
  &&matchAny([purchaseName(order.id),order.supplier,order.destination,order.reference,...order.lines.map(labelFor)],query));
 rows.sort((a,b)=>{
  const created=b.createdAt.localeCompare(a.createdAt);
  if(sort==='supplier'||sort==='destination')return a[sort].localeCompare(b[sort])||created;
  return sort==='oldest'?-created:created;
 });
 const clear=()=>{setView('All');setQuery('');setSupplier('');setDestination('');};
 const filtered=!!(query.trim()||supplier||destination||view!=='All');
 const chips=[
  ...(supplier?[{key:'supplier',label:supplier,remove:()=>setSupplier('')}]:[]),
  ...(destination?[{key:'destination',label:destination,remove:()=>setDestination('')}]:[])
 ];
 return <s-page heading="Purchase orders" inlineSize="large">
  <Button slot="primary-action" primary href={root+'/new'}>Create purchase order</Button>
  <Button slot="secondary-actions" href={root+'/requirements'}>Purchase requirements</Button>
  <Button slot="secondary-actions" href={root+'/suppliers'}>Suppliers</Button>
  <Button slot="secondary-actions" href={root+'/allocations'}>Allocations</Button>
  <Button slot="secondary-actions" href={root+'/shipments'}>Shipments</Button>
  <Button slot="secondary-actions" busy={res.loading} onClick={res.reload}>Refresh</Button>
  <ErrorBanner error={res.error}/>
  <LocalTable label="Purchase orders" busy={res.loading} error={!!res.error} hiddenColumns={hidden} resetKey={JSON.stringify([view,query,supplier,destination,sort])}
   columns={[{label:'Purchase order',listSlot:'primary'},{label:'Status',listSlot:'inline'},{label:'Supplier',listSlot:'secondary'},
    'Destination','Created','Expected arrival',{label:'Items',format:'numeric'},{label:'Total',format:'currency'}]}
   rows={rows.map(order=>{
    const linkId='purchase-'+order.id,tr=purchaseTotals(order);
    return {key:order.id,linkId,cells:[
     <s-link id={linkId} href={orderHref(order.id)}>{purchaseName(order.id)}</s-link>,<PurchaseBadge order={order}/>,
     order.supplier||'—',order.destination||'—',formatDate(order.createdAt),formatCalendarDate(order.arrival),
     quantity(order.lines.reduce((sum,line)=>sum+line.quantity,0)),tr.complete&&order.lines.length?format(tr.total,order.currency):'—'
    ]};
   })}
   filters={<IndexControls
    views={<ViewGroup label="Purchase order views" value={view} options={views} onChange={setView}/>}
    search={<Search label="Search purchase orders" value={query} onChange={setQuery}/>}
    tools={<>
     <IndexPopover id="purchase-filters" label="Filter" icon="filter">
      <Select label="Supplier" value={supplier} onChange={setSupplier} options={filterOptions(orders,'supplier','All suppliers')}/>
      <Select label="Destination" value={destination} onChange={setDestination} options={filterOptions(orders,'destination','All destinations')}/>
     </IndexPopover>
     <IndexPopover id="purchase-display" label="Display options" icon="sort">
      <Select label="Sort purchase orders" value={sort} onChange={setSort} options={sorts}/>
      <s-divider/><ColumnOptions labels={optionalColumns} hidden={hidden} onChange={setHidden}/>
     </IndexPopover>
    </>}>
    <FilterChips items={chips} clear={clear}/>
   </IndexControls>}
   empty={filtered?'No matching purchase orders':'No purchase orders yet'}
   emptyDescription={filtered?t('purchases.changeSearchFilters'):t('purchases.createPurchaseOrderItems')}
   emptyAction={filtered?<Button onClick={clear}>Clear search and filters</Button>:<Button primary href={root+'/new'}>Create purchase order</Button>}
  />
 </s-page>;
}

function blankDraft(currency,requirement){
 return {currency,supplier:requirement?.vendor||'',destination:'',arrival:'',reference:'',terms:'',note:'',shipping:'',tax:'',
  lines:requirement?[{id:requirement.key,title:requirement.title,variant:requirement.variant,sku:requirement.sku,
   quantity:String(requirement.outstanding),unitCost:'',source:requirement.source}]:[]};
}
async function sourceRequirement({requirement,from,to}){
 if(!requirement)return null;
 if(!variantIdPattern.test(requirement))throw Error(t('purchases.requirementExistingVariant'));
 const report=await operationalReport(from,to);
 const group=report.groups.find(row=>row.key===requirement);
 if(report.excluded.length||report.unavailable.length||!group?.outstanding)throw Error(t('purchases.requirementNeedsReview'));
 return {...group,source:{from,to}};
}
export function NewPurchaseV2(){
 const {query}=useLocation();
 const request={requirement:query?.requirement,from:query?.from,to:query?.to};
 const currency=useReadList(async()=>(await admin(PURCHASE_CURRENCY_QUERY)).shop.currencyCode,'purchase-order-currency');
 const source=useReadList(()=>sourceRequirement(request),'purchase-source:'+JSON.stringify(request));
 const error=currency.error||source.error;
 if(currency.loading||source.loading||error)return <s-page heading="Create purchase order" inlineSize="base">
  <s-link slot="breadcrumb-actions" href={request.requirement?root+'/requirements':root}>{request.requirement?'Purchase requirements':'Purchase orders'}</s-link>
  {error?<s-stack gap="base"><ErrorBanner error={error}/><s-stack direction="inline" gap="base">
   <Button onClick={()=>{currency.reload();source.reload();}}>Try again</Button>{request.requirement?<Button href={root+'/new'}>Start a blank purchase order</Button>:null}
  </s-stack></s-stack>:<Loading label="Preparing draft purchase order"/>}
 </s-page>;
 return <PurchaseEditor key={JSON.stringify(request)} initial={blankDraft(currency.data,source.data)}/>;
}

function PurchaseLine({line,showSource=false}){
 const detail=[line.variant,line.sku].filter(Boolean).join(' · ');
 return <s-stack gap="small-200">
  <s-text type="strong">{line.title}</s-text>{detail?<s-text color="subdued">{detail}</s-text>:null}
  {showSource&&line.source?<s-link href={root+'/requirements?'+new URLSearchParams(line.source)}>View preorder demand</s-link>:null}
 </s-stack>;
}
function DraftPrices({draft,change}){
 const currency=draft.currency.trim().toUpperCase();
 let preview=null;
 if(/^[A-Z]{3}$/.test(currency)){
  try{
   const amount=value=>{
    if(!value.trim())return null;
    const minor=toMinor(value.trim(),currency);
    if(minor<0)throw Error('Negative cost.');
    return minor;
   };
   const lines=draft.lines.map(line=>({quantity:Number(line.quantity),unitCost:amount(line.unitCost)}));
   if(!lines.length||lines.some(line=>line.quantity<1||!Number.isInteger(line.quantity)))throw Error('Incomplete quantities.');
   preview=purchaseTotals({lines,shipping:amount(draft.shipping),tax:amount(draft.tax)});
  }catch{}
 }
 return <s-section heading="Cost summary">
  <s-stack gap="base">
   <Field label="Currency code" value={draft.currency} onChange={value=>change('currency',value)} details="Enter all purchase costs in this currency." required/>
   <Field label="Shipping cost" value={draft.shipping} onChange={value=>change('shipping',value)}/>
   <Field label="Tax" value={draft.tax} onChange={value=>change('tax',value)}/>
   <s-divider/>
   <Row label="Total">{preview?.complete?format(preview.total,currency):'—'}</Row>
  </s-stack>
 </s-section>;
}
export function PurchaseVariantPicker({existing,onAdd,onClose,limitOverride=PURCHASE_LINE_LIMIT}){
 const modal=useRef(null);
 const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[selected,setSelected]=useState([]);
 const list=usePagedList(after=>listPurchaseVariants(after,search),'purchase-variants:'+search);
 const limit=limitOverride-existing.length;
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 useEffect(()=>{const timer=setTimeout(()=>setSearch(query.trim()),300);return()=>clearTimeout(timer);},[query]);
 return <s-modal id="purchase-variant-picker" ref={modal} heading="Add preorder variants" size="large" onAfterHide={onClose}>
  <s-stack gap="base">
   <ErrorBanner error={list.error}/>
   <LocalTable label="Available variants" busy={list.loading} error={!!list.error} resetKey={search}
    nextPage={{hasNext:list.page?.hasNextPage,load:list.more}} columns={[
     {label:'Selection',listSlot:'kicker'},{label:'Product variant',listSlot:'primary'},'SKU'
    ]}
    rows={list.rows.map(item=>{
     const added=existing.includes(item.id),checked=selected.some(line=>line.id===item.id);
     const title=item.product.title,variant=item.title==='Default Title'?'':item.title;
     const image=item.media.nodes[0]?.preview?.image||item.product.featuredMedia?.preview?.image;
     const line={id:item.id,title,variant,sku:item.sku||'',quantity:'1',unitCost:''};
     return {key:item.id,cells:[
      <Check compact label={'Select '+labelFor(line)} checked={added||checked} disabled={added||!checked&&selected.length>=limit}
       onChange={include=>setSelected(current=>{
        if(!include)return current.filter(entry=>entry.id!==line.id);
        if(current.length>=limit||current.some(entry=>entry.id===line.id))return current;
        return [...current,line];
       })}/>,
      <s-stack direction="inline" gap="small" alignItems="center">
       <s-thumbnail size="small" src={image?.url} alt={image?.altText||title}/>
       <PurchaseLine line={line}/>
      </s-stack>,line.sku||'—'
     ]};
    })}
    filters={<Search label="Search preorder variants" placeholder="Search by name or SKU" value={query} onChange={setQuery}/>}
    empty={search?'No matching variants':'No preorder variants'} emptyDescription={search?'Try a different search.':'Add products to the preorder catalog first.'}
    footer={selected.length?<s-text>{selected.length} selected</s-text>:null}
   />
  </s-stack>
  <Button slot="primary-action" primary disabled={!selected.length} onClick={()=>{onAdd(selected);modal.current?.hideOverlay?.();}}>Add variants</Button>
  <Button slot="secondary-actions" commandFor="purchase-variant-picker" command="--hide">Cancel</Button>
 </s-modal>;
}
function PurchaseEditor({initial,record=null,onSaved=()=>{}}){
 const loc=useLocation(),task=useTask(),[draft,setDraft]=useState(initial),[action,setAction]=useState(null);
 const directory=useReadList(suppliers,'suppliers');
 const [browsing,setBrowsing]=useState(false);
 const [id]=useState(()=>record?.order.id||crypto.randomUUID().replace(/-/g,''));
 const isNew=!record,dirty=JSON.stringify(draft)!==JSON.stringify(initial);
 const change=(key,value)=>setDraft(old=>({...old,[key]:value}));
 const changeLine=(id,key,value)=>setDraft(old=>({...old,lines:old.lines.map(line=>line.id===id?{...line,[key]:value}:line)}));
 const save=()=>task.run(async()=>{
  await savePurchase(id,draft,record?.digest??null);
  toast(isNew?'Purchase order created':'Purchase order saved');
  if(isNew)loc.route(orderHref(id));else onSaved();
 });
 return <s-page heading={isNew?'Create purchase order':purchaseName(id)} inlineSize="base">
  <s-link slot="breadcrumb-actions" href={root}>Purchase orders</s-link>
  <Button slot="primary-action" primary busy={task.busy} disabled={!isNew&&!dirty} onClick={save}>{isNew?'Save as draft':'Save'}</Button>
  {isNew?<Button slot="secondary-actions" href={root} disabled={task.busy}>Cancel</Button>:
   dirty?<Button slot="secondary-actions" disabled={task.busy} onClick={()=>{setDraft(initial);task.setError('');}}>Discard changes</Button>:
    <ResourceMenu slot="secondary-actions" id="draft-purchase-actions" items={[
     {label:'Mark as ordered',onClick:()=>setAction('order'),disabled:task.busy},
     {label:'Copy supplier order',onClick:()=>setAction('copy'),disabled:task.busy||!draft.lines.length},
     {label:'Refresh order',onClick:onSaved,disabled:task.busy},
     {label:'Cancel purchase order',tone:'critical',onClick:()=>setAction('cancel'),disabled:task.busy}
    ]}/>}
  <ErrorBanner error={task.error}/>
  <s-stack gap="base">
   <ResponsiveGrid columns="1fr 1fr" breakpoint={450}>
    <s-section heading="Supplier"><s-stack gap="base"><ErrorBanner error={directory.error}/>
     <Select label="Saved supplier" value={draft.supplierId||''} disabled={directory.loading||!!directory.error||task.busy} options={[{value:'',label:'Enter supplier details'},...(directory.data?.suppliers||[]).filter(s=>!s.archivedAt||s.id===draft.supplierId).map(s=>({value:s.id,label:s.name}))]} onChange={supplierId=>{
      const supplier=directory.data?.suppliers.find(s=>s.id===supplierId);
      setDraft(old=>({...old,supplierId,supplier:supplier?.name||old.supplier,terms:supplier?.terms||old.terms}));
     }}/><Field label="Supplier name" value={draft.supplier} disabled={!!draft.supplierId} onChange={value=>change('supplier',value)}/>
     <s-link href="/procurement/suppliers">Manage suppliers</s-link></s-stack></s-section>
    <s-section heading="Destination"><Field label="Destination name or address" value={draft.destination} onChange={value=>change('destination',value)}/></s-section>
   </ResponsiveGrid>
   <s-stack gap="base">
    <s-section heading="Products">
     <Button slot="secondary-actions" disabled={task.busy||draft.lines.length>=PURCHASE_LINE_LIMIT} onClick={()=>setBrowsing(true)}>Browse variants</Button>
     {draft.lines.length?<s-stack gap="base">{draft.lines.map((line,index)=><s-stack key={line.id} gap="base">
      {index?<s-divider/>:null}
      <s-stack direction="inline" justifyContent="space-between" gap="small">
       <PurchaseLine line={line}/><Button variant="tertiary" disabled={task.busy} accessibilityLabel={'Remove '+labelFor(line)} onClick={()=>change('lines',draft.lines.filter(item=>item.id!==line.id))}>Remove</Button>
      </s-stack>
      <ResponsiveGrid columns="1fr 1fr" breakpoint={420}>
       <NumberField label="Quantity" name={'quantity-'+index} min={1} max={1000000} required value={line.quantity} onChange={value=>changeLine(line.id,'quantity',value)}/>
       <Field label="Unit cost" name={'cost-'+index} value={line.unitCost} onChange={value=>changeLine(line.id,'unitCost',value)}/>
      </ResponsiveGrid>
     </s-stack>)}</s-stack>:<Empty title="Add products" description={t('purchases.browseVariantsAdd')}/>}
    </s-section>
    <s-section heading="Purchase details">
     <s-stack gap="base">
      <ResponsiveGrid columns="1fr 1fr" breakpoint={450}>
       <s-date-field label="Expected arrival" value={draft.arrival} onChange={event=>change('arrival',event.currentTarget.value)}/>
       <Field label="Reference number" value={draft.reference} onChange={value=>change('reference',value)}/>
      </ResponsiveGrid>
      <Field label="Payment terms" value={draft.terms} onChange={value=>change('terms',value)}/>
      <Area label="Notes to supplier" value={draft.note} onChange={value=>change('note',value)}/>
     </s-stack>
    </s-section>
   </s-stack>
  </s-stack>
  <s-box slot="aside"><s-stack gap="base">
   <s-section heading="Status"><s-badge>Draft</s-badge></s-section>
   <DraftPrices draft={draft} change={change}/>
  </s-stack></s-box>
  {browsing?<PurchaseVariantPicker existing={draft.lines.map(line=>line.id)}
   onAdd={lines=>setDraft(old=>({...old,lines:[...old.lines,...lines.filter(line=>!old.lines.some(item=>item.id===line.id))].slice(0,PURCHASE_LINE_LIMIT)}))}
   onClose={()=>setBrowsing(false)}/>:null}
  {action?<PurchaseAction record={record} action={action} onClose={()=>setAction(null)} onSaved={onSaved}/>:null}
 </s-page>;
}

function CopySupplierOrder({order,onClose}){
 const modal=useRef(null);
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 return <s-modal id="supplier-purchase-order" ref={modal} size="large" heading="Copy supplier order" onAfterHide={onClose}>
  <s-stack gap="small">
   <s-paragraph>{t('purchases.copyCsvInto')}</s-paragraph>
   <s-text-area label="Purchase order CSV" value={purchaseOrderCsv(order)} rows={8} readOnly/>
  </s-stack>
  <Button slot="primary-action" primary commandFor="supplier-purchase-order" command="--hide">Done</Button>
 </s-modal>;
}
function PurchaseAction({record,action,onClose,onSaved}){
 if(action==='copy')return <CopySupplierOrder order={record.order} onClose={onClose}/>;
 if(action==='costs')return <PurchaseCosts record={record} onClose={onClose} onSaved={onSaved}/>;
 const ordering=action==='order';
 return <ConfirmDialog title={ordering?'Mark as ordered':'Cancel purchase order'}
  description={ordering?t('purchases.confirmAfterSubmitting'):t('purchases.confirmSupplierCancelling')}
  confirmLabel={ordering?'Mark as ordered':'Cancel purchase order'} critical={!ordering} onClose={onClose}
  onConfirm={async()=>{
   await changePurchase(record.order.id,{kind:action},record.digest);
   toast(ordering?'Purchase order marked as ordered':'Purchase order cancelled');
   onClose();onSaved();
  }}/>;
}
function PurchaseCosts({record,onClose,onSaved}){
 const [draft,setDraft]=useState(()=>({...purchaseDraft(record.order),note:''}));
 return <ConfirmDialog title="Confirm final purchase costs" description={'Enter invoiced supplier costs in '+record.order.currency+'. Carrier freight and import duties belong on the shipment. Keep each charge in one place.'} onClose={onClose} onConfirm={async()=>{await changePurchase(record.order.id,{kind:'costs',...draft},record.digest);toast('Final costs saved');onClose();onSaved();}}>
  {draft.lines.map((l,i)=><Field key={l.id} label={'Unit cost · '+l.title} value={l.unitCost} onChange={value=>setDraft({...draft,lines:draft.lines.map((x,n)=>n===i?{...x,unitCost:value}:x)})}/>)}
  <Field label="Supplier shipping" value={draft.shipping} onChange={shipping=>setDraft({...draft,shipping})}/><Field label="Supplier tax" value={draft.tax} onChange={tax=>setDraft({...draft,tax})}/><Area label="Invoice reference or cost correction reason" value={draft.note} onChange={note=>setDraft({...draft,note})} required/>
 </ConfirmDialog>;
}
function ReceivePurchase({record,line,onClose,onSaved}){
 const [received,setReceived]=useState(String(line.received));
 return <ConfirmDialog title="Record received quantity" confirmLabel="Record receipt" onClose={onClose}
  description={t('purchases.totalReceivedFar')}
  onConfirm={async()=>{
   await changePurchase(record.order.id,{kind:'receive',variantId:line.id,received},record.digest);
   toast('Purchase receipt recorded');
   onClose();onSaved();
  }}>
  <NumberField label={'Total received for '+labelFor(line)} value={received} onChange={setReceived} min={line.received} max={line.quantity} required/>
 </ConfirmDialog>;
}
function PurchaseSummary({record,onSaved}){
 const {order}=record,status=purchaseStatus(order),{complete,subtotal,total}=purchaseTotals(order);
 const [action,setAction]=useState(null),[receipt,setReceipt]=useState(null);
 const allocationRead=useReadList(allocations,'allocations');
 const hasAllocations=allocationRead.data?.allocations.some(a=>a.purchaseId===order.id&&!a.releasedAt);
 const canReceive=['Ordered','Partially received'].includes(status)&&allocationRead.data&&!allocationRead.error&&!hasAllocations;
 const money=value=>value===null?'—':format(value,order.currency);
 const events=[
  {at:order.createdAt,label:'Purchase order created'},
  {at:order.orderedAt,label:'Marked as ordered'},
  {at:order.lastReceivedAt,label:status==='Received'?'All items received':'Latest receipt recorded'},
  {at:order.cancelledAt,label:'Purchase order cancelled'}
 ].filter(event=>event.at).reverse();
 return <s-page heading={purchaseName(order.id)} inlineSize="base">
  <s-link slot="breadcrumb-actions" href={root}>Purchase orders</s-link>
  <Button slot="primary-action" primary disabled={!order.lines.length} onClick={()=>setAction('copy')}>Copy supplier order</Button>
  <Button slot="secondary-actions" href={root+'/allocations?purchase='+order.id}>Allocate to preorders</Button>
  <ResourceMenu slot="secondary-actions" id="purchase-actions" items={[
   {label:'Refresh order',onClick:onSaved},
   status!=='Cancelled'?{label:'Confirm final costs',onClick:()=>setAction('costs')}:null,
   status==='Ordered'?{label:'Cancel purchase order',tone:'critical',onClick:()=>setAction('cancel')}:null
  ]}/>
  <s-stack gap="base">
   <ErrorBanner error={allocationRead.error}/>{hasAllocations?<s-banner><s-link href={root+'/shipments'}>Receive allocated items through shipments</s-link> to update purchase and customer receipts together.</s-banner>:null}
   <ResponsiveGrid columns="1fr 1fr" breakpoint={450}>
    <s-section heading="Supplier"><s-text>{order.supplier||'—'}</s-text></s-section>
    <s-section heading="Destination"><s-text>{order.destination||'—'}</s-text></s-section>
   </ResponsiveGrid>
   <LocalTable heading="Products" label="Purchase order products"
    columns={['Product',{label:'Ordered',format:'numeric'},{label:'Received',format:'numeric'},
     {label:'Unit cost',format:'currency'},{label:'Line total',format:'currency'},...(canReceive?['Receiving']:[])]}
    rows={order.lines.map(line=>({key:line.id,cells:[
     <PurchaseLine line={line} showSource/>,quantity(line.quantity),quantity(line.received),money(line.unitCost),
     money(line.unitCost===null?null:line.unitCost*line.quantity),
     ...(canReceive?[line.received<line.quantity?<Button onClick={()=>setReceipt(line)} accessibilityLabel={'Record receipt for '+labelFor(line)}>Record receipt</Button>:<s-badge tone="success">Received</s-badge>]:[])
    ]}))} empty="No products on this purchase order"/>
   <s-section heading="Purchase details"><s-stack gap="small">
    <Row label="Expected arrival">{formatCalendarDate(order.arrival)}</Row>
    <Row label="Reference number">{order.reference||'—'}</Row>
    <Row label="Payment terms">{order.terms||'—'}</Row>
    {order.note?<><s-divider/><s-text type="strong">Notes to supplier</s-text><s-paragraph>{order.note}</s-paragraph></>:null}
   </s-stack></s-section>
   <s-section heading="Timeline">
    <s-stack gap="base">{events.map(({at,label})=><s-stack key={label} gap="small-200">
     <s-text type="strong">{label}</s-text><s-text color="subdued">{formatDate(at)}</s-text>
    </s-stack>)}</s-stack>
   </s-section>
  </s-stack>
  <s-box slot="aside"><s-stack gap="base">
   <s-section heading="Status"><PurchaseBadge order={order}/></s-section>
   <s-section heading="Cost summary"><s-stack gap="small">
    <Row label="Currency">{order.currency}</Row><Row label="Subtotal">{complete&&order.lines.length?money(subtotal):'—'}</Row>
    <Row label="Cost basis">{order.costsFinalAt?'Final invoice costs':'Estimate'}</Row>
    <Row label="Shipping">{money(order.shipping)}</Row><Row label="Tax">{money(order.tax)}</Row>
    <s-divider/><Row label="Total">{complete&&order.lines.length?money(total):'—'}</Row>
   </s-stack></s-section>
  </s-stack></s-box>
  {action?<PurchaseAction record={record} action={action} onClose={()=>setAction(null)} onSaved={onSaved}/>:null}
  {receipt?<ReceivePurchase record={record} line={receipt} onSaved={onSaved} onClose={()=>setReceipt(null)}/>:null}
 </s-page>;
}
export function PurchaseV2({id}){
 const res=useReadList(()=>getPurchase(id),'purchase-order:'+id);
 if(res.loading||res.error||!res.data)return <s-page heading="Purchase order" inlineSize="base">
  <s-link slot="breadcrumb-actions" href={root}>Purchase orders</s-link>
  {res.error?<s-stack gap="base"><ErrorBanner error={res.error}/><Button onClick={res.reload}>Try again</Button></s-stack>:<Loading label="Loading purchase order"/>}
 </s-page>;
 const {order,digest}=res.data,key=id+':'+digest;
 return purchaseStatus(order)==='Draft'?<PurchaseEditor key={key} record={res.data} initial={purchaseDraft(order)} onSaved={res.reload}/>:
  <PurchaseSummary key={key} record={res.data} onSaved={res.reload}/>;
}

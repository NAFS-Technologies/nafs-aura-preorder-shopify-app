import {useState,useEffect,useRef} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {ORDER_VIEWS,matchesWorklist,hasOpenIssues} from '../../../../shared/models/operations.mjs';
import {normalizeView,orderViewHref,savedViews,changeView} from '../../../../shared/models/worklists.mjs';
import {OrderOperations} from './StoreOperations.jsx';
import {OrderCustomer} from './OrderCustomer.jsx';
import {OrderPayments} from './OrderPayments.jsx';
import {OrderFulfillmentActions} from './OrderFulfillmentActions.jsx';
import {OrderCancellation} from './OrderCancellation.jsx';
import {OrderEdit} from './OrderEdit.jsx';
import {OrderReturns} from './OrderReturns.jsx';
import {orderActionAccess} from '../../../../shared/models/order-fulfillment.mjs';
import * as v from '../../../../shared/models/store-v2.mjs';
import {admin,format,toMinor} from '../../../../shared/models/shopify.mjs';
import {formatCalendarDate,formatDate,shortId} from '../ui/presentation.mjs';
import {BULK_LIMIT,FULFILLMENT_FILTERS,PAYMENT_FILTERS,RECORD_STATUS_FILTERS,reportWindow,toggleSelected} from '../../../../shared/models/native-report.mjs';
import {Button,Check,Select,Field,Area,Row,ErrorBanner,Empty,Loading,LocalTable,Search,ViewGroup,FilterChips,IndexControls,IndexPopover,ColumnOptions,SelectionActions,ResourceMenu,useTask,usePagedList,useReadList,toast} from '../ui/Native.jsx';
import {ConfirmDialog} from './StoreCatalog.jsx';
import {t} from '../ui/i18n.mjs';
const href=o=>'/orders/'+shortId(o.id),nextStage={'Request confirmed':'Confirmed','Confirmed':'Arrived','Arrived':'Delivered'};
const money=bag=>format(toMinor(bag.shopMoney.amount,bag.shopMoney.currencyCode),bag.shopMoney.currencyCode);
export function Status({value}){return <s-badge tone={['Delivered','Paid','Exported','Arrived'].includes(value)?'success':['Pending','Partially paid','Queued','Update required','Request confirmed'].includes(value)?'warning':['Cancelled','Refunded','Review required'].includes(value)?'critical':'neutral'}>{value}</s-badge>;}
const humanStatus=value=>String(value||'Unknown').toLowerCase().replace(/_/g,' ').replace(/^./,x=>x.toUpperCase());
const financialLabel=o=>humanStatus(o.displayFinancialStatus);
const options=ORDER_VIEWS.map(x=>({value:x,label:x}));
const quickViews={
 All:{},Unfulfilled:{fulfillment:'needs_fulfillment',recordStatus:'open'},Unpaid:{payment:'unpaid',recordStatus:'open'},
 Open:{recordStatus:'open'},Archived:{recordStatus:'closed'},'Needs review':{status:'Needs review'}
};
const paymentFilters=[{value:'',label:'All payment statuses'},...PAYMENT_FILTERS.map(value=>({value,label:humanStatus(value)}))];
const fulfillmentFilters=[{value:'',label:'All fulfillment statuses'},...FULFILLMENT_FILTERS.map(value=>({value,label:{partial:'Partially fulfilled',needs_fulfillment:'Needs fulfillment'}[value]||humanStatus(value)}))];
const recordStatusFilters=[{value:'',label:'All order statuses'},...RECORD_STATUS_FILTERS.map(value=>({value,label:value==='closed'?'Archived':humanStatus(value)}))];
const statusFilterDefaults={status:'All',payment:'',fulfillment:'',recordStatus:''};
const optionalColumns=['Date','Customer','Total','Fulfillment','Export'];
function OrderDateFilter({from,to,onApply}){
 const [first,setFirst]=useState(from),[last,setLast]=useState(to),[error,setError]=useState('');
 const apply=()=>{
  try{reportWindow(first,last);onApply(first,last);}
  catch(error){setError(error instanceof Error?error.message:'Choose a valid order date range.');}
 };
 return <s-stack gap="small">
  <s-date-field label="Order date from (UTC)" value={first} onChange={event=>{setFirst(event.currentTarget.value);setError('');}}/>
  <s-date-field label="Order date to (UTC)" value={last} onChange={event=>{setLast(event.currentTarget.value);setError('');}}/>
  <ErrorBanner error={error}/>
  <Button disabled={!first||!last||first===from&&last===to} onClick={apply}>Apply dates</Button>
 </s-stack>;
}
function BulkDialog({ids,kind,onClose,onDone}){
 const [target,setTarget]=useState('Confirmed'),task=useTask(),modal=useRef(null);
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 const apply=()=>task.run(async()=>{const result=await v.bulk(ids,kind==='export'?v.queueExport:(id,api)=>v.setOrderStatus(id,target,api));onDone(result);});
 return <s-modal ref={modal} heading={kind==='export'?'Export preorders':'Update status'} onHide={onClose}><s-stack gap="base"><ErrorBanner error={task.error}/><s-paragraph>{ids.length} selected {ids.length===1?'order':'orders'}.</s-paragraph>{kind==='export'?<s-paragraph>Send the selected orders to the configured Google Sheets workflow. The export status changes to Exported only after Shopify Flow records a successful receipt.</s-paragraph>:<Select label="Status" value={target} onChange={setTarget} options={['Confirmed','Arrived','Delivered']}/>}</s-stack><Button slot="primary-action" primary busy={task.busy} onClick={apply}>{kind==='export'?'Export':'Update status'}</Button><Button slot="secondary-actions" disabled={task.busy} onClick={onClose}>Cancel</Button></s-modal>;
}
export function OrdersV2(){
 const loc=useLocation(),currentView=normalizeView(loc.query||{}),{query:search,status,exported,payment,fulfillment,recordStatus,sort,from,to}=currentView;
 const [query,setQuery]=useState(search),[selected,setSelected]=useState([]),[action,setAction]=useState(null),[error,setError]=useState('');
 const [hiddenColumns,setHiddenColumns]=useState([]);
 const viewTask=useTask(),views=useReadList(()=>savedViews(),'saved-order-views'),[viewName,setViewName]=useState(''),[viewAction,setViewAction]=useState(null);
 const applyView=raw=>{const n=normalizeView(raw);setQuery(n.query);setSelected([]);loc.route(orderViewHref(n),true);};
 const patchView=patch=>applyView({...currentView,query:query.trim(),...patch});
 const setStatus=x=>patchView({status:x}),setExported=x=>patchView({exported:x}),setPayment=x=>patchView({payment:x}),setFulfillment=x=>patchView({fulfillment:x}),setSort=x=>patchView({sort:x});
 const setRecordStatus=x=>patchView({recordStatus:x});
 const setDates=(from,to)=>patchView({from,to});
 const clearFilters=()=>patchView({...statusFilterDefaults,exported:'All',from:'',to:''});
 const chooseQuickView=view=>patchView({...statusFilterDefaults,...quickViews[view]});
 const activeView=Object.keys(quickViews).find(view=>Object.keys(statusFilterDefaults).every(key=>currentView[key]===(quickViews[view][key]??statusFilterDefaults[key])));
 // URL is the single source of truth, including deep links and browser history.
 useEffect(()=>{setQuery(search);setSelected([]);},[search,status,exported,payment,fulfillment,recordStatus,sort,from,to]);
 useEffect(()=>{if(query.trim()===search)return;const timer=setTimeout(()=>patchView({query:query.trim()}),300);return()=>clearTimeout(timer);},[query,search,status,exported,payment,fulfillment,recordStatus,sort,from,to]);
 const saveView=async()=>{await changeView(viewAction==='save'?{kind:'save',name:viewName,filters:currentView}:{kind:'remove',name:viewName},views.data.digest);setViewAction(null);setViewName('');views.reload();toast('Saved views updated');};
 const sortOptions={newest:['CREATED_AT',true],oldest:['CREATED_AT',false],total:['CURRENT_TOTAL_PRICE',true],number:['ORDER_NUMBER',true]},[sortKey,reverse]=sortOptions[sort];
 const listKey=JSON.stringify([search,payment,fulfillment,recordStatus,sort,from,to]);
 const list=usePagedList(after=>v.listOrders(after,admin,{search,payment,fulfillment,recordStatus,sort:sortKey,reverse,from,to}),'store-orders:'+listKey);
 const rows=list.rows.filter(o=>matchesWorklist(o,status)&&(exported==='All'||v.exportStatus(o)===exported)),ids=selected.filter(id=>rows.some(o=>o.id===id)),selectable=rows.slice(0,BULK_LIMIT),all=selectable.length>0&&selectable.every(o=>ids.includes(o.id));
 const toggle=id=>setSelected(old=>toggleSelected(old,id));
 const done=result=>{setAction(null);setSelected([]);list.reload();const errors=result.filter(x=>!x.ok);setError(errors.map(x=>shortId(x.id)+': '+x.error).join('; '));toast((result.length-errors.length)+' orders updated');};
 const filtered=!!(search||payment||fulfillment||recordStatus||from||status!=='All'||exported!=='All');
 const nextPage={hasNext:list.page?.hasNextPage,load:list.more};
 const sharedViews=views.data?.views||[];
 const canEditViews=!!views.data&&!views.loading&&!views.error;
 const chips=[
  ...(status!=='All'?[{key:'status',label:status,remove:()=>setStatus('All')}]:[]),
  ...(payment?[{key:'payment',label:'Payment · '+humanStatus(payment),remove:()=>setPayment('')}]:[]),
  ...(fulfillment?[{key:'fulfillment',label:'Fulfillment · '+fulfillmentFilters.find(x=>x.value===fulfillment).label,remove:()=>setFulfillment('')}]:[]),
  ...(recordStatus?[{key:'order-status',label:recordStatusFilters.find(x=>x.value===recordStatus).label,remove:()=>setRecordStatus('')}]:[]),
  ...(from?[{key:'date',label:formatCalendarDate(from)+' – '+formatCalendarDate(to),remove:()=>setDates('','')}]:[]),
  ...(exported!=='All'?[{key:'export',label:'Export · '+exported,remove:()=>setExported('All')}]:[])
 ];
 return <s-page heading="Preorders" inlineSize="large">
  <Button slot="secondary-actions" busy={list.loading} onClick={list.reload}>Refresh</Button>
  <ErrorBanner error={list.error||error||views.error||viewTask.error}/>
  <LocalTable label="Preorders" hiddenColumns={hiddenColumns} busy={list.loading} error={!!list.error} nextPage={nextPage}
   resetKey={JSON.stringify([listKey,status,exported])}
   columns={[
    {label:'Selection',listSlot:'kicker',content:<Check compact label="Select up to 100 matching loaded orders" checked={all} indeterminate={!all&&!!ids.length} onChange={()=>setSelected(all?[]:selectable.map(x=>x.id))}/>},
    {label:'Order',listSlot:'primary'},'Date',{label:'Customer',listSlot:'secondary'},
    {label:'Total',format:'currency'},{label:'Payment',listSlot:'inline'},
    {label:'Preorder status',listSlot:'inline'},'Fulfillment','Export'
   ]}
   rows={rows.map(o=>({
    key:o.id,linkId:'order-'+shortId(o.id),
    cells:[
     <Check compact label={'Select '+o.name} checked={ids.includes(o.id)} disabled={!ids.includes(o.id)&&ids.length>=BULK_LIMIT} onChange={()=>toggle(o.id)}/>,
     <s-link id={'order-'+shortId(o.id)} href={href(o)}>{o.name}</s-link>,
     formatDate(o.createdAt),o.customer?.displayName||'Guest',money(o.currentTotalPriceSet),
     <Status value={financialLabel(o)}/>,
     <s-stack gap="small">
      <Status value={v.orderStatus(o)}/>
      {v.financials(o).review?<s-text color="subdued">Review payment</s-text>:null}
      {hasOpenIssues(o)?<s-badge tone="warning">Open issue</s-badge>:null}
     </s-stack>,
     <Status value={humanStatus(o.displayFulfillmentStatus)}/>,<Status value={v.exportStatus(o)}/>
    ]
   }))}
   filters={<IndexControls
    views={<ViewGroup label="Order views" value={activeView} options={Object.keys(quickViews)} onChange={chooseQuickView}/>}
    search={<Search label="Search preorders" placeholder="Search by order or customer" value={query} onChange={setQuery}/>}
    tools={<>
     <IndexPopover id="order-filters" label="Filter" icon="filter">
      <Select label="Order status" value={recordStatus} onChange={setRecordStatus} options={recordStatusFilters}/>
      <Select label="Preorder status" value={status} onChange={setStatus} options={options}/>
      <Select label="Payment status" value={payment} onChange={setPayment} options={paymentFilters}/>
      <Select label="Fulfillment status" value={fulfillment} onChange={setFulfillment} options={fulfillmentFilters}/>
      <Select label="Export status" value={exported} onChange={setExported}
       options={['All','Not exported','Queued','Exported','Update required'].map(value=>({value,label:value==='All'?'All export statuses':value}))}/>
     </IndexPopover>
     <IndexPopover id="order-date" label="Date" icon="calendar"><OrderDateFilter key={from+':'+to} from={from} to={to} onApply={setDates}/></IndexPopover>
     <IndexPopover id="order-sort" label="Display options" icon="sort">
      <Select label="Sort preorders by" value={sort} onChange={setSort}
       options={[{value:'newest',label:'Newest first'},{value:'oldest',label:'Oldest first'},{value:'total',label:'Highest total'},{value:'number',label:'Highest order number'}]}/>
      <s-divider/>
      <ColumnOptions labels={optionalColumns} hidden={hiddenColumns} onChange={setHiddenColumns}/>
     </IndexPopover>
     <IndexPopover id="order-saved-views" label="Saved views">
      {sharedViews.length?<Select label="Open a shared view" value="" onChange={name=>{
       const view=sharedViews.find(x=>x.name===name);
       if(view)applyView(view.filters);
      }} options={[{value:'',label:'Select a view'},...sharedViews.map(x=>({value:x.name,label:x.name}))]}/>:<s-text color="subdued">{views.loading?'Loading saved views…':'No shared views saved.'}</s-text>}
      <s-stack direction="inline" gap="small">
       <Button commandFor="order-saved-views" command="--hide" disabled={!canEditViews} onClick={()=>{setViewName('');setViewAction('save');}}>Save view</Button>
       <Button commandFor="order-saved-views" command="--hide" disabled={!canEditViews||!sharedViews.length} onClick={()=>{setViewName(sharedViews[0].name);setViewAction('remove');}}>Manage views</Button>
      </s-stack>
     </IndexPopover>
    </>}>
    <FilterChips items={chips} clear={clearFilters}/>
    <SelectionActions count={ids.length} onClear={()=>setSelected([])}>
     <Button onClick={()=>setAction('status')}>Update status</Button>
     <Button onClick={()=>setAction('export')}>Export</Button>
    </SelectionActions>
   </IndexControls>}
   empty={filtered?'No matching preorders':'No preorders yet'}
   emptyDescription={nextPage.hasNext?'More orders may match on later pages.':filtered?'Try a different search or clear your filters.':'Preorders appear after Shopify Flow classifies orders placed at checkout.'}
   emptyAction={filtered&&!nextPage.hasNext?<Button onClick={()=>applyView({sort})}>Clear search and filters</Button>:null}
   footer={list.loaded&&(rows.length>0||nextPage.hasNext)?<s-stack direction="inline" justifyContent="space-between" gap="small">
    <s-text color="subdued">{rows.length} {nextPage.hasNext?'matching preorders loaded':'matching preorders'}</s-text>
    {nextPage.hasNext&&!rows.length?<Button busy={list.loading} onClick={list.more}>Search more orders</Button>:null}
   </s-stack>:null}/>
 {action?<BulkDialog kind={action} ids={ids} onClose={()=>setAction(null)} onDone={done}/>:null}{viewAction?<ConfirmDialog title={viewAction==='save'?'Save shared view':'Remove shared view'} description={viewAction==='save'?'Save status, payment, export and sorting filters for staff. Customer search text is not stored.':'Remove a view from the shared saved views list.'} onClose={()=>setViewAction(null)} onConfirm={saveView} confirmLabel={viewAction==='save'?'Save':'Remove'} critical={viewAction==='remove'}>{viewAction==='save'?<Field label="View name" value={viewName} onChange={setViewName} required/>:<Select label="Saved view" value={viewName} onChange={setViewName} options={views.data.views.map(x=>({value:x.name,label:x.name}))}/>}</ConfirmDialog>:null}</s-page>;
}
function Fulfillments({order,manage,busy,open,reload}){
 const shipments=order.fulfillments||[];
 const methods=order.shippingLines?.nodes.map(line=>line.title).filter(Boolean)||[];
 return <s-section heading="Shipping and fulfillment">
  <Button slot="secondary-actions" disabled={busy} onClick={manage}>{open?'Hide fulfillment actions':'Manage fulfillment'}</Button>
  <s-stack gap="base">
   <s-stack direction="inline" alignItems="center" gap="small">
    <Status value={humanStatus(order.displayFulfillmentStatus)}/>
    {methods.length?<s-text color="subdued">{methods.join(' · ')}</s-text>:null}
   </s-stack>
   {shipments.length?shipments.map(shipment=><s-stack gap="small" key={shipment.id}>
    <s-divider/>
    <s-stack direction="inline" justifyContent="space-between" alignItems="center" gap="small">
     <s-text type="strong">{shipment.name}</s-text><Status value={humanStatus(shipment.displayStatus||shipment.status)}/>
    </s-stack>
    <s-text color="subdued">{shipment.totalQuantity} {shipment.totalQuantity===1?'item':'items'} · {formatDate(shipment.createdAt)}</s-text>
    {shipment.trackingInfo.map(({company,number,url},index)=>{
     const tracking=[company,number].filter(Boolean).join(' · ');
     return <s-stack key={index} direction="inline" gap="small">
      <s-text>{tracking||'Tracking details unavailable'}</s-text>
      {/^https?:\/\//i.test(url||'')?<s-link href={url} target="_blank">Open carrier tracking</s-link>:null}
     </s-stack>;
    })}
   </s-stack>):<s-text color="subdued">No shipments recorded.</s-text>}
   {order.fulfillmentsCount?.count>shipments.length?<s-text color="subdued">Showing {shipments.length} of {order.fulfillmentsCount.count} shipments.</s-text>:null}
   {open?<OrderFulfillmentActions order={order} reload={reload} busy={busy}/>:null}
  </s-stack>
 </s-section>;
}

function OrderMetadata({order,readOnly,reload}){
 const [editor,setEditor]=useState(null),[draft,setDraft]=useState(''),task=useTask();
 const expectedNote=useRef('');
 const edit=kind=>{expectedNote.current=order.note||'';setDraft(kind==='note'?expectedNote.current:'');setEditor(kind);task.setError('');};
 const cancel=()=>{setEditor(null);task.setError('');};
 const disabled=readOnly||task.busy;
 const save=()=>task.run(async()=>{
  if(editor==='note')await v.updateOrderNote(order.id,draft,expectedNote.current);
  else await v.updateOrderTag(order.id,draft,'add');
  setEditor(null);
  reload();
  toast(editor==='note'?'Order note saved':'Tag added');
 });
 const remove=tag=>task.run(async()=>{await v.updateOrderTag(order.id,tag,'remove');reload();toast('Tag removed');});
 const actions=<s-stack direction="inline" gap="small">
  <Button primary busy={task.busy} disabled={disabled||(editor==='note'?draft===expectedNote.current:!draft.trim())} onClick={save}>{editor==='note'?'Save note':'Add tag'}</Button>
  <Button variant="tertiary" disabled={task.busy} onClick={cancel}>Cancel</Button>
 </s-stack>;
 return <s-stack gap="base">
  <s-section heading="Order note">
   {editor!=='note'?<Button slot="secondary-actions" disabled={disabled||!!editor} onClick={()=>edit('note')}>Edit</Button>:null}
   {editor==='note'?<s-stack gap="small">
    <ErrorBanner error={task.error}/><Area label="Order note" value={draft} onChange={setDraft}/>{actions}
   </s-stack>:<s-text color={order.note?'base':'subdued'}>{order.note||'No note'}</s-text>}
  </s-section>
  <s-section heading="Tags">
   {editor!=='tag'?<Button slot="secondary-actions" disabled={disabled||!!editor} onClick={()=>edit('tag')}>Add tag</Button>:null}
   <s-stack gap="small">
    {editor!=='note'?<ErrorBanner error={task.error}/>:null}
    {order.tags.length?<s-stack direction="inline" gap="small" alignItems="center">
     {order.tags.map(tag=>disabled||editor||v.isWorkflowTag(tag)?<s-badge key={tag}>{tag}</s-badge>:
      <s-clickable-chip key={tag} removable accessibilityLabel={'Remove '+tag+' tag'} onRemove={()=>remove(tag)}>{tag}</s-clickable-chip>)}
    </s-stack>:<s-text color="subdued">No tags</s-text>}
    {editor==='tag'?<><Field label="New tag" value={draft} onChange={setDraft} disabled={disabled}/>{actions}</>:null}
   </s-stack>
  </s-section>
 </s-stack>;
}

export function OrderV2({id}){return <OrderDetail id={id} key={id}/>;}
function OrderActionPermission({scope,description,children}){
 const access=useReadList(()=>orderActionAccess(scope),'order-access:'+scope);
 if(access.loading)return <Loading label="Checking Shopify access"/>;
 if(access.data?.granted&&!access.error)return children;
 return <s-stack gap="small">
  <ErrorBanner error={access.error}/>
  <s-text>{description}</s-text>
  <s-stack direction="inline" gap="small" alignItems="center">
   {access.data?.href&&!access.error?<s-link href={access.data.href} target="_blank">Authorize in Shopify</s-link>:null}
   <Button onClick={access.reload}>Check access</Button>
  </s-stack>
 </s-stack>;
}
function OrderDetail({id}){
 const res=useReadList(()=>v.getOrder('gid://shopify/Order/'+id,admin,{display:true}),'store-order:'+id),order=res.data;
 const [action,setAction]=useState(null),[openPanel,setOpenPanel]=useState(''),task=useTask();
 const financials=order&&v.financials(order),status=order&&v.orderStatus(order);
 const next=order&&v.transitionAllowed(order,nextStage[status])?nextStage[status]:null;
 const shopifyOrder=order&&'shopify:admin/orders/'+shortId(order.id);
 const togglePanel=section=>setOpenPanel(current=>current===section?'':section);
 const actionsDisabled=res.loading||!!res.error||task.busy;
 const done=async()=>{
  if(action==='export')await v.queueExport(order.id);
  else await v.setOrderStatus(order.id,action);
  setAction(null);
  res.reload();
  toast(action==='export'?'Export queued':'Status updated');
 };
 const publishProgress=()=>task.run(async()=>{
  await v.publishCustomerProgress(order.id);
  res.reload();
  toast('Customer progress updated');
 });
 const history=order?[...(v.orderConfig(order).events||[])].reverse():[];
 return <s-page heading={order?.name||'Preorder'} inlineSize="base">
  <s-link slot="breadcrumb-actions" href="/">Preorders</s-link>
  {next?<Button slot="primary-action" primary disabled={actionsDisabled} onClick={()=>setAction(next)}>Mark as {next.toLowerCase()}</Button>:null}
  {order?<ResourceMenu slot="secondary-actions" id="preorder-actions" items={[
   {label:'Export preorder',onClick:()=>setAction('export'),disabled:actionsDisabled||financials.review},
   {label:'Refresh order',onClick:res.reload,disabled:res.loading},
   !order.cancelledAt?{label:'Edit order items',onClick:()=>togglePanel('items'),disabled:actionsDisabled}:null,
   {label:'Manage returns',onClick:()=>togglePanel('returns'),disabled:actionsDisabled},
   !order.cancelledAt?{label:'Cancel preorder',onClick:()=>togglePanel('cancellation'),disabled:actionsDisabled}:null,
  ]}/>:null}
  <ErrorBanner error={res.error||task.error}/>
  {res.loading&&!order?<Loading/>:order?<s-stack gap="base">
   <s-stack direction="inline" gap="small" alignItems="center">
    <Status value={status}/><Status value={financialLabel(order)}/><Status value={humanStatus(order.displayFulfillmentStatus)}/>
    <s-text color="subdued">{formatDate(order.createdAt)}</s-text>
   </s-stack>
   {v.isDevelopmentTestOrder(order)?<s-banner tone="info">Development test order</s-banner>:
    financials.review?<s-banner tone="warning">Review payment or order classification before processing this preorder.</s-banner>:null}
   {openPanel==='cancellation'?<s-section heading="Cancel preorder">
    <OrderCancellation order={order} reload={res.reload} disabled={actionsDisabled}/>
   </s-section>:null}
   {openPanel==='items'?<s-section heading="Edit order items">
    <OrderActionPermission scope="write_order_edits" description={t('edits.scope')}>
     <OrderEdit order={order} reload={res.reload} disabled={actionsDisabled} onClose={()=>setOpenPanel('')}/>
    </OrderActionPermission>
   </s-section>:null}
   {openPanel==='returns'?<s-section heading="Manage returns">
    <OrderActionPermission scope="write_returns" description="Authorize Aura to view and manage Shopify returns.">
     <OrderReturns order={order} reload={res.reload} disabled={actionsDisabled} onClose={()=>setOpenPanel('')}/>
    </OrderActionPermission>
   </s-section>:null}
   <s-section heading="Products" padding="none">
    <s-table>
     <s-table-header-row><s-table-header listSlot="primary">Product</s-table-header><s-table-header format="currency">Price</s-table-header><s-table-header format="numeric">Quantity</s-table-header><s-table-header format="currency">Total</s-table-header></s-table-header-row>
     <s-table-body>{order.lineItems.nodes.map(line=><s-table-row key={line.id}>
      <s-table-cell><s-stack direction="inline" alignItems="center" gap="base">
       <s-thumbnail size="small" src={line.variant?.image?.url||line.variant?.product?.featuredImage?.url} alt={line.title}/>
       <s-stack gap="small-200">
        {line.product?.tags?.includes(v.PRODUCT_TAG)?<s-link href={'/products/'+shortId(line.product.id)}>{line.title}</s-link>:<s-text>{line.title}</s-text>}
        {line.variantTitle||line.sku?<s-text color="subdued">{[line.variantTitle,line.sku].filter(Boolean).join(' · ')}</s-text>:null}
        {line.sellingPlan?<s-text color="subdued">{line.sellingPlan.name}</s-text>:null}
       </s-stack>
      </s-stack></s-table-cell>
      <s-table-cell>{money(line.originalUnitPriceSet)}</s-table-cell><s-table-cell>{line.currentQuantity??line.quantity}</s-table-cell>
      <s-table-cell>{money(line.discountedTotalSet)}</s-table-cell>
     </s-table-row>)}</s-table-body>
    </s-table>
   </s-section>
   <s-section heading="Payment">
    <Button slot="secondary-actions" disabled={actionsDisabled} onClick={()=>togglePanel('payment')}>{openPanel==='payment'?'Hide payment actions':'Manage payment'}</Button>
    <s-stack gap="base">
     {order.currentSubtotalPriceSet?<Row label={'Subtotal'+(order.currentSubtotalLineItemsQuantity?(' · '+order.currentSubtotalLineItemsQuantity+' items'):'')}>{money(order.currentSubtotalPriceSet)}</Row>:null}
     {order.currentShippingPriceSet?<Row label="Shipping">{money(order.currentShippingPriceSet)}</Row>:null}
     {order.currentTotalTaxSet?<Row label={order.taxesIncluded?'Taxes included':'Taxes'}>{money(order.currentTotalTaxSet)}</Row>:null}
     <s-divider/>
     <Row label="Order total">{format(financials.total,financials.currency)}</Row>
     <Row label="Net payment received">{format(financials.received,financials.currency)}</Row>
     {financials.required!==null?<Row label="Estimated line-item advance">{format(financials.required,financials.currency)}</Row>:null}
     <s-divider/>
     <Row label="Outstanding balance">{format(financials.outstanding,financials.currency)}</Row>
     {order.paymentTerms?.paymentSchedules?.nodes?.filter(schedule=>!schedule.completedAt&&schedule.dueAt).map((schedule,index)=><Row key={index} label="Balance due">{formatDate(schedule.dueAt)}</Row>)}
     {openPanel==='payment'?<OrderPayments order={order} reload={res.reload} disabled={actionsDisabled}/>:null}
     {openPanel==='payment'&&!order.test&&!order.cancelledAt&&financials.outstanding>0?<s-link href={shopifyOrder}>Manage saved-card collection in Shopify</s-link>:null}
    </s-stack>
   </s-section>
   <Fulfillments order={order} manage={()=>togglePanel('fulfillment')} reload={res.reload} busy={actionsDisabled} open={openPanel==='fulfillment'}/>
   <OrderOperations order={order} reload={res.reload} busy={actionsDisabled}/>
   <s-section heading="Customer progress">
    <Button slot="secondary-actions" disabled={actionsDisabled||financials.review||financials.mixed||order.test||!!order.cancelledAt} busy={task.busy} onClick={publishProgress}>Publish update</Button>
    <s-text color="subdued">{order.customerProgress?'A progress update is recorded for this order.':'No progress update published yet.'} Customers see published updates when the preorder block is enabled in their account.</s-text>
   </s-section>
   <s-section heading="Timeline">
    <s-stack gap="base">
     {history.map((event,index)=><s-stack key={index} gap="base">
      <s-grid gridTemplateColumns="auto minmax(0, 1fr)" gap="base">
       <s-icon type="clock"/>
       <s-stack gap="small-200"><s-text>Marked as {event.to.toLowerCase()}</s-text><s-text color="subdued">{formatDate(event.at)}</s-text></s-stack>
      </s-grid>
      <s-divider/>
     </s-stack>)}
     <s-grid gridTemplateColumns="auto minmax(0, 1fr)" gap="base">
      <s-icon type="order"/>
      <s-stack gap="small-200"><s-text>Order placed through Shopify checkout</s-text><s-text color="subdued">{formatDate(order.createdAt)}</s-text></s-stack>
     </s-grid>
    </s-stack>
   </s-section>
  </s-stack>:<Empty title="Order unavailable"/>}
  {order?<s-box slot="aside"><s-stack gap="base">
   <OrderCustomer order={order} reload={res.reload} disabled={actionsDisabled}/>
   <s-section heading="Preorder processing">
    <s-stack gap="small">
     <Row label="Advance verification">{financials.verified?'Verified':financials.review?'Review required':'Pending'}</Row>
     <Row label="Export">{v.exportStatus(order)}</Row>
    </s-stack>
   </s-section>
   <OrderMetadata key={order.id} order={order} reload={res.reload} readOnly={res.loading||!!res.error||order.test||!!order.cancelledAt||financials.mixed}/>
  </s-stack></s-box>:null}
  {action?<ConfirmDialog title={action==='export'?'Export order':'Update order status'}
   description={action==='export'?'Send this order to the configured Google Sheets workflow.':'Mark '+order.name+' as '+action.toLowerCase()+'. Handle fulfillment and payments separately.'}
   onClose={()=>setAction(null)} onConfirm={done} confirmLabel={action==='export'?'Export':'Update status'}/>:null}
 </s-page>;
}

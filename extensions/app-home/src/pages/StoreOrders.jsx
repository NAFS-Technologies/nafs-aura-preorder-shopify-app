import {useState,useEffect,useRef} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {ORDER_VIEWS,matchesWorklist,hasOpenIssues} from '../../../../shared/models/operations.mjs';
import {normalizeView,orderViewHref,savedViews,changeView} from '../../../../shared/models/worklists.mjs';
import {OrderOperations} from './StoreOperations.jsx';
import * as v from '../../../../shared/models/store-v2.mjs';
import {admin,format,toMinor} from '../../../../shared/models/shopify.mjs';
import {formatDate,shortId} from '../ui/presentation.mjs';
import {BULK_LIMIT,toggleSelected} from '../../../../shared/models/native-report.mjs';
import {Button,Check,Select,Field,Row,ErrorBanner,Empty,Loading,LocalTable,Search,ViewGroup,FilterChips,IndexControls,IndexPopover,SelectionActions,ResponsiveGrid,useTask,usePagedList,useReadList,useResource,toast} from '../ui/Native.jsx';
import {ConfirmDialog} from './StoreCatalog.jsx';
const href=o=>'/orders/'+shortId(o.id),nextStage={'Request confirmed':'Confirmed','Confirmed':'Arrived','Arrived':'Delivered'};
const money=bag=>format(toMinor(bag.shopMoney.amount,bag.shopMoney.currencyCode),bag.shopMoney.currencyCode);
export function Status({value}){return <s-badge tone={['Delivered','Paid','Exported','Arrived'].includes(value)?'success':['Pending','Partially paid','Queued','Update required','Request confirmed'].includes(value)?'attention':['Cancelled','Refunded','Review required'].includes(value)?'critical':'neutral'}>{value}</s-badge>;}
const humanStatus=value=>String(value||'Unknown').toLowerCase().replace(/_/g,' ').replace(/^./,x=>x.toUpperCase());
const financialLabel=o=>humanStatus(o.displayFinancialStatus);
const options=ORDER_VIEWS.map(x=>({value:x,label:x}));
function BulkDialog({ids,kind,onClose,onDone}){
 const [target,setTarget]=useState('Confirmed'),task=useTask(),modal=useRef(null);
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 const apply=()=>task.run(async()=>{const result=await v.bulk(ids,kind==='export'?v.queueExport:(id,api)=>v.setOrderStatus(id,target,api));onDone(result);});
 return <s-modal ref={modal} heading={kind==='export'?'Export preorders':'Update status'} onHide={onClose}><s-stack gap="base"><ErrorBanner error={task.error}/><s-paragraph>{ids.length} selected {ids.length===1?'order':'orders'}.</s-paragraph>{kind==='export'?<s-paragraph>Send the selected orders to the configured Google Sheets workflow. The export status changes to Exported only after Shopify Flow records a successful receipt.</s-paragraph>:<Select label="Status" value={target} onChange={setTarget} options={['Confirmed','Arrived','Delivered']}/>}</s-stack><Button slot="primary-action" primary busy={task.busy} onClick={apply}>{kind==='export'?'Export':'Update status'}</Button><Button slot="secondary-actions" disabled={task.busy} onClick={onClose}>Cancel</Button></s-modal>;
}
export function OrdersV2(){
 const loc=useLocation(),currentView=normalizeView(loc.query||{}),{query:search,status,exported,payment,sort}=currentView;
 const [query,setQuery]=useState(search),[selected,setSelected]=useState([]),[action,setAction]=useState(null),[error,setError]=useState('');
 const viewTask=useTask(),views=useReadList(()=>savedViews(),'saved-order-views'),[viewName,setViewName]=useState(''),[viewAction,setViewAction]=useState(null);
 const applyView=raw=>{const n=normalizeView(raw);setQuery(n.query);setSelected([]);loc.route(orderViewHref(n),true);};
 const patchView=patch=>applyView({...currentView,query:query.trim(),...patch});
 const setStatus=x=>patchView({status:x}),setExported=x=>patchView({exported:x}),setPayment=x=>patchView({payment:x}),setSort=x=>patchView({sort:x});
 // URL is the single source of truth, including deep links and browser history.
 useEffect(()=>{setQuery(search);setSelected([]);},[search,status,exported,payment,sort]);
 useEffect(()=>{if(query.trim()===search)return;const timer=setTimeout(()=>patchView({query:query.trim()}),300);return()=>clearTimeout(timer);},[query,search,status,exported,payment,sort]);
 const saveView=async()=>{await changeView(viewAction==='save'?{kind:'save',name:viewName,filters:currentView}:{kind:'remove',name:viewName},views.data.digest);setViewAction(null);setViewName('');views.reload();toast('Saved views updated');};
 const sortOptions={newest:['CREATED_AT',true],oldest:['CREATED_AT',false],total:['CURRENT_TOTAL_PRICE',true]},[sortKey,reverse]=sortOptions[sort];
 const list=usePagedList(after=>v.listOrders(after,admin,{search,payment,sort:sortKey,reverse}),'store-orders:'+search+':'+payment+':'+sort);
 const rows=list.rows.filter(o=>matchesWorklist(o,status)&&(exported==='All'||v.exportStatus(o)===exported)),ids=selected.filter(id=>rows.some(o=>o.id===id)),selectable=rows.slice(0,BULK_LIMIT),all=selectable.length>0&&selectable.every(o=>ids.includes(o.id));
 const toggle=id=>setSelected(old=>toggleSelected(old,id));
 const done=result=>{setAction(null);setSelected([]);list.reload();const errors=result.filter(x=>!x.ok);setError(errors.map(x=>shortId(x.id)+': '+x.error).join('; '));toast((result.length-errors.length)+' orders updated');};
 const filtered=!!(search||payment||status!=='All'||exported!=='All');
 const nextPage={hasNext:list.page?.hasNextPage,load:list.more};
 const sharedViews=views.data?.views||[];
 const canEditViews=!!views.data&&!views.loading&&!views.error;
 const chips=[
  ...(status!=='All'?[{key:'status',label:status,remove:()=>setStatus('All')}]:[]),
  ...(payment?[{key:'payment',label:'Payment · '+humanStatus(payment),remove:()=>setPayment('')}]:[]),
  ...(exported!=='All'?[{key:'export',label:'Export · '+exported,remove:()=>setExported('All')}]:[])
 ];
 return <s-page heading="Preorders" inlineSize="large">
  <Button slot="secondary-actions" busy={list.loading} onClick={list.reload}>Refresh</Button>
  <ErrorBanner error={list.error||error||views.error||viewTask.error}/>
  <LocalTable label="Preorders" busy={list.loading} error={!!list.error} nextPage={nextPage}
   resetKey={search+'|'+status+'|'+exported+'|'+payment+'|'+sort}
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
      {hasOpenIssues(o)?<s-badge tone="attention">Open issue</s-badge>:null}
     </s-stack>,
     <Status value={humanStatus(o.displayFulfillmentStatus)}/>,<Status value={v.exportStatus(o)}/>
    ]
   }))}
   filters={<IndexControls
    views={<ViewGroup label="Order views" value={status} options={['All','Pending','Needs review']} onChange={setStatus}/>}
    search={<Search label="Search preorders" value={query} onChange={setQuery}/>}
    tools={<>
     <IndexPopover id="order-filters" label="Filter" icon="filter">
      <Select label="Preorder status" value={status} onChange={setStatus} options={options}/>
      <Select label="Payment status" value={payment} onChange={setPayment}
       options={[{value:'',label:'All payments'},...['paid','partially_paid','pending','authorized','refunded','partially_refunded','voided'].map(x=>({value:x,label:humanStatus(x)}))]}/>
      <Select label="Export status" value={exported} onChange={setExported}
       options={['All','Not exported','Queued','Exported','Update required'].map(value=>({value,label:value==='All'?'All export statuses':value}))}/>
     </IndexPopover>
     <IndexPopover id="order-sort" label="Sort" icon="sort">
      <Select label="Sort preorders by" value={sort} onChange={setSort}
       options={[{value:'newest',label:'Newest first'},{value:'oldest',label:'Oldest first'},{value:'total',label:'Highest total'}]}/>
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
    <FilterChips items={chips} clear={()=>patchView({status:'All',payment:'',exported:'All'})}/>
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
function Address({title,a}){return <s-stack gap="small"><s-heading>{title}</s-heading>{a?<s-stack gap="none">{[a.name,a.address1,a.address2,[a.city,a.province,a.zip].filter(Boolean).join(' '),a.country,a.phone].filter(Boolean).map((t,i)=><s-text key={i}>{t}</s-text>)}</s-stack>:<s-text color="subdued">No address provided</s-text>}</s-stack>;}
export function OrderV2({id}){
 const res=useReadList(()=>v.getOrder('gid://shopify/Order/'+id),'store-order:'+id),[action,setAction]=useState(null),task=useTask(),o=res.data,f=o&&v.financials(o),status=o&&v.orderStatus(o),next=o&&v.transitionAllowed(o,nextStage[status])?nextStage[status]:null;
 const done=async()=>{if(action==='export')await v.queueExport(o.id);else await v.setOrderStatus(o.id,action);setAction(null);res.reload();toast(action==='export'?'Export queued':'Status updated');};
 const publishProgress=()=>task.run(async()=>{await v.publishCustomerProgress(o.id);res.reload();toast('Customer progress updated');});
 return <s-page heading={o?.name||'Preorder'} inlineSize="base"><s-link slot="breadcrumb-actions" href="/">Preorders</s-link>{next?<Button slot="primary-action" primary disabled={res.loading} onClick={()=>setAction(next)}>Mark as {next.toLowerCase()}</Button>:null}{o?<><Button slot="secondary-actions" href={'shopify:admin/orders/'+shortId(o.id)}>View Shopify order</Button><Button slot="secondary-actions" onClick={()=>setAction('export')} disabled={res.loading||f.review}>Export</Button><Button slot="secondary-actions" busy={res.loading} onClick={res.reload}>Refresh</Button></>:null}<ErrorBanner error={res.error||task.error}/>{res.loading&&!o?<Loading/>:o?<><s-stack direction="inline" gap="small" alignItems="center"><Status value={status}/><Status value={financialLabel(o)}/><Status value={humanStatus(o.displayFulfillmentStatus)}/><s-text color="subdued">{formatDate(o.createdAt)}</s-text></s-stack>{f.review?<s-banner tone="warning">This order requires payment or classification review. Open the actual Shopify order before processing it.</s-banner>:null}<s-section heading="Products" padding="none"><s-table><s-table-header-row><s-table-header listSlot="primary">Product</s-table-header><s-table-header format="currency">Price</s-table-header><s-table-header format="numeric">Quantity</s-table-header><s-table-header format="currency">Total</s-table-header></s-table-header-row><s-table-body>{o.lineItems.nodes.map(l=><s-table-row key={l.id}><s-table-cell><s-stack direction="inline" alignItems="center" gap="base"><s-thumbnail size="small" src={l.variant?.image?.url||l.variant?.product?.featuredImage?.url} alt={l.title}/><s-stack gap="none">{l.product?<s-link href={(l.product.tags?.includes(v.PRODUCT_TAG)?'/products/':'shopify:admin/products/')+shortId(l.product.id)}>{l.title}</s-link>:<s-text>{l.title}</s-text>}<s-text color="subdued">{[l.variantTitle,l.sku].filter(Boolean).join(' · ')}</s-text>{l.sellingPlan?<s-text color="subdued">{l.sellingPlan.name}</s-text>:null}</s-stack></s-stack></s-table-cell><s-table-cell>{money(l.originalUnitPriceSet)}</s-table-cell><s-table-cell>{l.currentQuantity??l.quantity}</s-table-cell><s-table-cell>{money(l.discountedTotalSet)}</s-table-cell></s-table-row>)}</s-table-body></s-table></s-section><s-section heading="Payment"><s-link slot="secondary-actions" href={'shopify:admin/orders/'+shortId(o.id)}>Manage payment in Shopify</s-link><s-stack gap="small"><Row label="Order total">{format(f.total,f.currency)}</Row><Row label="Net payment received">{format(f.received,f.currency)}</Row>{f.required!==null?<Row label="Estimated line-item advance">{format(f.required,f.currency)}</Row>:null}<s-divider/><Row label="Outstanding balance">{format(f.outstanding,f.currency)}</Row>{o.paymentTerms?.paymentSchedules?.nodes?.filter(s=>!s.completedAt&&s.dueAt).map((s,i)=><Row key={i} label="Balance due">{formatDate(s.dueAt)}</Row>)}</s-stack></s-section><s-section heading="Customer progress"><Button slot="secondary-actions" disabled={res.loading||f.review||f.mixed||o.test||!!o.cancelledAt} busy={task.busy} onClick={publishProgress}>Publish update</Button><s-text color="subdued">{o.customerProgress?'A merchant progress update is recorded for this order.':'No customer progress update published yet.'} Enable the customer-account block in Shopify to show it. Publishing does not send a message or change payments.</s-text></s-section><OrderOperations order={o} reload={res.reload} busy={res.loading}/><s-section heading="Preorder timeline"><s-link slot="secondary-actions" href={'shopify:admin/orders/'+shortId(o.id)}>View Shopify activity</s-link><s-stack gap="base">{[...(v.orderConfig(o).events||[])].reverse().map((e,i)=><s-box key={i}><s-text>Marked as {e.to.toLowerCase()}</s-text><s-text color="subdued">{formatDate(e.at)}</s-text><s-divider/></s-box>)}<s-text>Order placed through Shopify checkout</s-text><s-text color="subdued">{formatDate(o.createdAt)}</s-text></s-stack></s-section><s-box slot="aside"><s-stack gap="base"><s-section heading="Customer"><s-stack gap="base">{o.customer?<s-link href={'shopify:admin/customers/'+shortId(o.customer.id)}>{o.customer.displayName}</s-link>:<s-text>Guest</s-text>}<s-stack gap="small"><s-heading>Contact information</s-heading>{o.email?<s-text>{o.email}</s-text>:null}{o.phone?<s-text>{o.phone}</s-text>:null}</s-stack><s-divider/><Address title="Shipping address" a={o.shippingAddress}/><s-divider/><Address title="Billing address" a={o.billingAddress}/></s-stack></s-section><s-section heading="Preorder information"><s-stack gap="small"><Row label="Operational status">{status}</Row><Row label="Payment status">{financialLabel(o)}</Row><Row label="Fulfillment status">{humanStatus(o.displayFulfillmentStatus)}</Row><Row label="Advance verification">{f.verified?'Verified':f.review?'Review required':'Pending'}</Row></s-stack></s-section><s-section heading="Notes"><s-text>{o.note||'No notes'}</s-text><s-divider/><s-heading>Tags</s-heading><s-stack direction="inline" gap="small">{(o.tags||[]).map(tag=><s-badge key={tag}>{tag}</s-badge>)}</s-stack><s-link href={'shopify:admin/orders/'+shortId(o.id)}>Edit in Shopify</s-link></s-section><s-section heading="Export"><Status value={v.exportStatus(o)}/><s-paragraph>Export is independent of order status.</s-paragraph></s-section></s-stack></s-box></>:<Empty title="Order unavailable"/>}{action?<ConfirmDialog title={action==='export'?'Export order':'Update order status'} description={action==='export'?'Send this order to the configured Google Sheets workflow.':'Mark '+o.name+' as '+action.toLowerCase()+'. This does not create a fulfillment or charge the customer.'} onClose={()=>setAction(null)} onConfirm={done} confirmLabel={action==='export'?'Export':'Update status'}/>:null}</s-page>;
}

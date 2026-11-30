import {t} from '../ui/i18n.mjs';
import {useState} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {admin,format} from '../../../../shared/models/shopify.mjs';
import * as v from '../../../../shared/models/store-v2.mjs';
import {recentWindow,reportWindow,collectReport,summarizeReport} from '../../../../shared/models/native-report.mjs';
import {operationalReport,purchaseCsv,operationsState,receivingLines,eligibleForReceiving,saveOperation,ISSUE_TYPES,hasOpenIssues} from '../../../../shared/models/operations.mjs';
import {orderViewHref} from '../../../../shared/models/worklists.mjs';
import {Button,Field,Area,Select,NumberField,Row,ErrorBanner,Loading,LocalTable,ResponsiveGrid,NavRows,Metric,IndexControls,IndexPopover,ViewGroup,Search,FilterChips,useTask,useReadList,toast} from '../ui/Native.jsx';
import {formatDate,formatCalendarDate,shortId,matchAny} from '../ui/presentation.mjs';
import {ConfirmDialog} from './StoreCatalog.jsx';
export function OverviewV2(){
 const range=recentWindow(),w=reportWindow(range.from,range.to);
 const report=useReadList(async()=>{
  const all=await collectReport(cursor=>v.listOrders(cursor,admin,{from:range.from,to:range.to}),{limit:80});
  return {summary:summarizeReport(all,v.financials,v.orderStatus,w),review:all.filter(o=>!o.test&&!o.cancelledAt&&v.financials(o).review).length,issues:all.filter(o=>hasOpenIssues(o)).length};
 },'overview:'+range.to);
 const ready=useReadList(()=>v.checkoutReadiness(),'store-checkout-readiness');
 const campaigns=useReadList(()=>v.allCampaignsV2(),'store-campaigns');
 const products=useReadList(()=>v.listProducts(),'overview-products');
 const summary=report.data?.summary,checkout=ready.data;
 const setupLoaded=!!(checkout&&campaigns.data&&products.data);
 const setup=[
  {title:'Configure checkout',description:t('operations.supportedPaymentProvider'),href:'/settings/payments',icon:'credit-card',done:!!checkout?.configured},
  {title:'Verify checkout',description:t('operations.testAdvancePayment'),href:'/settings/payments',icon:'check-circle',done:!!checkout?.settings.approved},
  {title:'Create a campaign',description:t('operations.scheduleAdvanceGroup'),href:'/campaigns/new',icon:'calendar',done:!!campaigns.data?.length},
  {title:'Add a preorder product',description:t('operations.createDedicatedProduct'),href:'/products/new',icon:'product',done:!!products.data?.nodes?.length}
 ];
 const remaining=setup.filter(item=>!item.done);
 const work=summary?[
  {title:'Awaiting advance',count:summary.states.Pending||0,href:orderViewHref({status:'Pending'}),icon:'credit-card'},
  {title:'Payment or classification review',count:report.data.review,href:orderViewHref({status:'Needs review'}),icon:'alert-circle'},
  {title:'Ready for procurement',count:summary.states['Request confirmed']||0,href:'/procurement/requirements',icon:'product'},
  {title:'Open exceptions',count:report.data.issues,href:orderViewHref({status:'Open issues'}),icon:'flag'},
  {title:'Ready for handoff',count:summary.states.Arrived||0,href:orderViewHref({status:'Arrived'}),icon:'delivery'}
 ]:[];
 const refresh=()=>{report.reload();ready.reload();campaigns.reload();products.reload();};
 return <s-page heading="Overview" inlineSize="large">
  <Button slot="primary-action" primary href="/">Manage preorders</Button>
  <Button slot="secondary-actions" busy={report.loading||ready.loading||campaigns.loading||products.loading} onClick={refresh}>Refresh</Button>
  <s-stack gap="large">
   <ErrorBanner error={report.error||ready.error||campaigns.error||products.error}/>
   {report.loading&&!summary?<Loading label="Loading overview"/>:null}
   {summary&&!report.error?<>
    <s-stack gap="base">
     <s-stack direction="inline" justifyContent="space-between" alignItems="center" gap="small">
      <s-heading>Last 30 days</s-heading><s-link href="/analytics">View analytics</s-link>
     </s-stack>
     <ResponsiveGrid columns="1fr 1fr" breakpoint={420}>
      <Metric label="Eligible preorders" value={summary.count}/>
      <Metric label="Preorders with verified advances" value={summary.verified}/>
     </ResponsiveGrid>
     {Object.entries(summary.totals).map(([currency,total])=><s-section key={currency} heading={'Order balances · '+currency}>
      <ResponsiveGrid columns="1fr 1fr 1fr">
       {[['Order value',total.sales],['Net received',total.received],['Outstanding',total.outstanding]].map(([label,value])=><s-stack key={label} gap="small">
        <s-text color="subdued">{label}</s-text><s-text type="strong">{format(value,currency)}</s-text>
       </s-stack>)}
      </ResponsiveGrid>
     </s-section>)}
    </s-stack>
    <s-section heading="Needs attention" subheading={t('operations.countsCoverLast')} padding="none">
     <NavRows items={work.map(({count,...item})=>({...item,detail:<s-badge tone={count?'warning':'neutral'}>{count}</s-badge>}))}/>
    </s-section>
   </>:null}
   {setupLoaded&&remaining.length>0?<s-section heading="Set up preorders" subheading={(setup.length-remaining.length)+' of '+setup.length+' steps complete'} padding="none">
    <NavRows items={remaining}/>
    <s-divider/>
    <s-box padding="base"><s-link href="/settings/automations">Review theme and Flow verification</s-link></s-box>
   </s-section>:null}
  </s-stack>
 </s-page>;
}

const purchaseViews=[
 {value:'all',label:'All requirements'},
 {value:'outstanding',label:'Outstanding'},
 {value:'received',label:'Received'},
 {value:'review',label:'Needs review'}
];
const purchaseSorts=[
 {value:'vendor',label:'Vendor, A–Z'},
 {value:'product',label:'Product, A–Z'},
 {value:'outstanding',label:'Outstanding, highest first'}
];
const quantityColumns=[
 {label:'Required',format:'numeric'},
 {label:'Received',format:'numeric'},
 {label:'Outstanding',format:'numeric'}
];
const vendorKey=vendor=>'vendor:'+vendor;
const orderHref=id=>'/orders/'+shortId(id);

function RequirementStatus({group,needsReview}){
 if(needsReview)return <s-badge tone="warning">Needs review</s-badge>;
 if(!group.outstanding)return <s-badge tone="success">Received</s-badge>;
 return <s-badge tone="neutral">{group.received?'Partially received':'Outstanding'}</s-badge>;
}

function RequirementDetails({group,needsReview,orderLink,onClose}){
 return <s-modal id="procurement-requirement" heading={group?.title||'Purchase requirement'} size="large" onAfterHide={onClose}>
  {group?<s-stack gap="base">
   <s-section heading="Requirement details">
    <s-stack gap="base">
     <RequirementStatus group={group} needsReview={needsReview}/>
     <ResponsiveGrid columns="1fr 1fr">
      <s-stack gap="small">
       {group.variant?<Row label="Variant">{group.variant}</Row>:null}
       <Row label="Vendor">{group.vendor||'Unassigned'}</Row>
       <Row label="SKU">{group.sku||'—'}</Row>
      </s-stack>
      <s-stack gap="small">
       <Row label="Required">{group.required}</Row>
       <Row label="Received">{group.received}</Row>
       <Row label="Outstanding">{group.outstanding}</Row>
      </s-stack>
     </ResponsiveGrid>
     {group.overReceived?<s-banner tone="warning">{group.overReceived}{t('operations.unitsWereRecorded')}</s-banner>:null}
    </s-stack>
   </s-section>
   <LocalTable heading="Preorder lines" label="Preorder lines" columns={['Preorder',...quantityColumns]}
    rows={group.orders.map(order=>({key:order.lineId,cells:[
     <s-link href={orderHref(order.id)}>{order.name}</s-link>,order.required,order.received,Math.max(0,order.required-order.received)
    ]}))} resetKey={group.key}/>
  </s-stack>:null}
  {orderLink?<Button slot="primary-action" primary href={orderLink}>Create purchase order</Button>:
   <Button slot="primary-action" primary commandFor="procurement-requirement" command="--hide">Done</Button>}
  {orderLink?<Button slot="secondary-actions" commandFor="procurement-requirement" command="--hide">Done</Button>:null}
 </s-modal>;
}

export function ProcurementV2(){
 const {query:locationQuery}=useLocation();
 const [range,setRange]=useState(()=>{
  const {from,to}=locationQuery||{};
  if(from&&to)try{reportWindow(from,to);return {from,to};}catch{}
  return recentWindow();
 });
 const [draft,setDraft]=useState(range),[dateError,setDateError]=useState('');
 const [query,setQuery]=useState(''),[view,setView]=useState('all'),[vendor,setVendor]=useState(''),[sort,setSort]=useState('vendor');
 const [selected,setSelected]=useState(null);
 const reportKey='procurement:'+range.from+':'+range.to;
 const res=useReadList(()=>operationalReport(range.from,range.to),reportKey);
 const groups=res.data?.groups||[];
 const exceptions=new Map();
 for(const order of [...(res.data?.unavailable||[]),...(res.data?.excluded||[])]){
  if(!exceptions.has(order.id))exceptions.set(order.id,{name:order.name,reasons:new Set()});
  exceptions.get(order.id).reasons.add(order.reason);
 }
 const needsReview=group=>group.overReceived>0||group.orders.some(order=>exceptions.has(order.id));
 const vendorOptions=[{value:'',label:'All vendors'},...[...new Set(groups.map(group=>group.vendor))]
  .sort((a,b)=>a.localeCompare(b)).map(name=>({value:vendorKey(name),label:name||'Unassigned'}))];
 const rows=groups.filter(group=>{
  if(vendor&&vendorKey(group.vendor)!==vendor)return false;
  if(view==='outstanding'&&!group.outstanding)return false;
  if(view==='received'&&(group.outstanding||needsReview(group)))return false;
  if(view==='review'&&!needsReview(group))return false;
  return matchAny([group.title,group.variant,group.sku,group.vendor],query);
 });
 const byProduct=(a,b)=>a.title.localeCompare(b.title)||a.variant.localeCompare(b.variant);
 if(sort==='product')rows.sort(byProduct);
 if(sort==='outstanding')rows.sort((a,b)=>b.outstanding-a.outstanding||byProduct(a,b));
 const detail=groups.find(group=>group.key===selected);
 const filtered=!!(query.trim()||vendor||view!=='all');
 const canExport=rows.length>0&&!res.loading&&!res.error&&!exceptions.size;
 const orderLink=canExport&&detail?.outstanding&&detail.key.startsWith('gid://shopify/ProductVariant/')?
  '/procurement/new?'+new URLSearchParams({requirement:detail.key,from:range.from,to:range.to}):null;
 const period=formatCalendarDate(range.from)+' – '+formatCalendarDate(range.to);
 const clearFilters=()=>{setQuery('');setVendor('');setView('all');};
 const changeDate=(field,value)=>{
  setDraft(current=>({...current,[field]:value}));
  setDateError('');
 };
 const applyDates=()=>{
  try{
   reportWindow(draft.from,draft.to);
   setRange({...draft});
   setVendor('');
   setSelected(null);
   setDateError('');
  }catch(error){setDateError(error.message);}
 };

 return <s-page heading="Purchase requirements" inlineSize="large">
  <s-link slot="breadcrumb-actions" href="/procurement">Purchase orders</s-link>
  <Button slot="secondary-actions" busy={res.loading} onClick={res.reload}>Refresh</Button>
  <Button slot="primary-action" primary disabled={!canExport} commandFor="procurement-csv" command="--show">Purchase list CSV</Button>
  <s-stack gap="base">
   <s-section heading="Order period">
    <s-stack gap="base">
     <ResponsiveGrid columns="1fr 1fr">
      <s-date-field label="From (UTC)" value={draft.from} onChange={event=>changeDate('from',event.currentTarget.value)}/>
      <s-date-field label="To (UTC)" value={draft.to} onChange={event=>changeDate('to',event.currentTarget.value)}/>
     </ResponsiveGrid>
     <s-stack direction="inline" alignItems="center" gap="base">
      <Button disabled={draft.from===range.from&&draft.to===range.to} onClick={applyDates}>Apply dates</Button>
      <s-text color="subdued">{period} · UTC</s-text>
     </s-stack>
     <ErrorBanner error={dateError}/>
    </s-stack>
   </s-section>
   <ErrorBanner error={res.error}/>
   {res.loading&&!res.data?<Loading label="Reading preorder line items"/>:null}
   {res.data&&!res.error?<>
    {exceptions.size?<s-banner tone="warning" heading="Purchase list needs review">
     <s-stack gap="small">
      <s-text>Review {exceptions.size} flagged {exceptions.size===1?'preorder':'preorders'}{' before exporting this report.'}</s-text>
      <Button commandFor="procurement-exceptions" command="--show">Review preorders</Button>
     </s-stack>
    </s-banner>:null}
    <LocalTable heading="Purchase requirements" label="Purchase requirements"
     columns={['Product','Vendor','SKU',{label:'Status',listSlot:'inline'},...quantityColumns,{label:'Preorders',format:'numeric'}]}
     rows={rows.map(group=>({key:group.key,cells:[
      <s-stack gap="small-200" alignItems="start">
       <Button variant="tertiary" accessibilityLabel={'View purchase requirement for '+[group.title,group.variant].filter(Boolean).join(', ')}
        commandFor="procurement-requirement" command="--show" onClick={()=>setSelected(group.key)}>{group.title}</Button>
       {group.variant?<s-text color="subdued">{group.variant}</s-text>:null}
      </s-stack>,
      group.vendor||'—',group.sku||'—',<RequirementStatus group={group} needsReview={needsReview(group)}/>,
      group.required,group.received,group.outstanding,new Set(group.orders.map(order=>order.id)).size
     ]}))}
     filters={<IndexControls
      views={<ViewGroup label="Purchase views" value={view} options={purchaseViews} onChange={setView}/>}
      search={<Search label="Search products, variants, SKUs or vendors" placeholder="Search purchase requirements" value={query} onChange={setQuery}/>}
      tools={<>
       <IndexPopover id="procurement-vendor" label="Filter" icon="filter">
        <Select label="Vendor" value={vendor} options={vendorOptions} onChange={setVendor}/>
       </IndexPopover>
       <IndexPopover id="procurement-sort" label="Sort" icon="sort">
        <Select label="Sort purchase requirements" value={sort} options={purchaseSorts} onChange={setSort}/>
       </IndexPopover>
      </>}>
      <FilterChips items={vendor?[{key:'vendor',label:vendorOptions.find(option=>option.value===vendor)?.label||'Vendor',remove:()=>setVendor('')}]:[]} clear={clearFilters}/>
     </IndexControls>}
     empty={filtered?'No matching requirements':'No eligible purchase requirements'}
     emptyDescription={filtered?'Change the search, view or vendor filter.':t('operations.orderPeriodPayment')}
     emptyAction={filtered?<Button onClick={clearFilters}>Clear filters</Button>:null}
     footer={<s-text color="subdued">{rows.length} of {groups.length} requirements · {res.data.verifiedOrders}{' eligible preorders in this period'}</s-text>}
     resetKey={JSON.stringify([reportKey,query,view,vendor,sort])}/>
   </>:null}
  </s-stack>
  <RequirementDetails group={detail} needsReview={detail&&needsReview(detail)} orderLink={orderLink} onClose={()=>setSelected(null)}/>
  <s-modal id="procurement-exceptions" heading="Preorders requiring review" size="large">
   <LocalTable label="Preorders requiring review" columns={['Preorder','Reason']}
    rows={[...exceptions].map(([id,{name,reasons}])=>({key:id,cells:[
     <s-link href={orderHref(id)}>{name}</s-link>,
     <s-stack gap="small">{[...reasons].map(reason=><s-text key={reason}>{reason}</s-text>)}</s-stack>
    ]}))}
    empty="No flagged preorders" resetKey={reportKey}/>
   <Button slot="primary-action" primary commandFor="procurement-exceptions" command="--hide">Done</Button>
  </s-modal>
  <s-modal id="procurement-csv" heading="Purchase list CSV" size="large">
   {canExport?<s-stack gap="base">
    <s-text color="subdued">{period} · UTC · {rows.length} matching {rows.length===1?'requirement':'requirements'}</s-text>
    <s-paragraph>{t('operations.copyCsvSupplier')}</s-paragraph>
    <s-text-area label="CSV" value={purchaseCsv(rows)} readOnly/>
   </s-stack>:<s-paragraph>The purchase list is currently unavailable.</s-paragraph>}
   <Button slot="primary-action" primary commandFor="procurement-csv" command="--hide">Done</Button>
  </s-modal>
 </s-page>;
}
export function OrderOperations({order,reload,busy}){
 const state=operationsState(order),canReceive=eligibleForReceiving(order,{allowDevelopmentTest:true}),[modal,setModal]=useState(null),[note,setNote]=useState(''),[amount,setAmount]=useState(''),[type,setType]=useState(ISSUE_TYPES[0]);
 const editable=!order.test&&!order.cancelledAt,proof=v.orderProof(order),lines=proof&&!proof.mixed?receivingLines(order):[];
 const open=(kind,detail)=>{setNote('');setType(ISSUE_TYPES[0]);setAmount(detail?.received===undefined?'':String(detail.received));setModal({kind,detail,digest:order.operations?.compareDigest??null,id:'issue-'+Date.now()+'-'+Math.random().toString(36).slice(2,10)});};
 const save=async()=>{let input={kind:modal.kind,note};if(modal.kind==='receive')input={...input,lineId:modal.detail.line.id,quantity:amount};if(modal.kind==='issue')input={...input,id:modal.id,type};if(modal.kind==='resolve')input={...input,id:modal.detail.id};
  await saveOperation(order.id,input,modal.digest);setModal(null);reload();toast('Preorder operations updated');};
 return <>
  <s-section heading="Receiving"><s-stack gap="base">{!canReceive?<s-text color="subdued">{t('operations.receivingAvailableVerified')}</s-text>:null}{lines.map(item=><s-box key={item.line.id}><s-stack gap="small"><s-stack direction="inline" justifyContent="space-between" alignItems="center"><s-stack gap="small"><s-text type="strong">{item.line.title}</s-text><s-text color="subdued">{item.line.variantTitle||item.line.sku||''}</s-text></s-stack><Button disabled={!canReceive||busy} onClick={()=>open('receive',item)}>Record receipt</Button></s-stack><Row label="Received / required">{item.received} / {item.required}</Row>{item.overReceived?<s-banner tone="warning">{t('operations.receivedQuantityExceeds')}</s-banner>:null}<s-divider/></s-stack></s-box>)}<s-text color="subdued">{t('operations.receiptsOperationalRecords')}</s-text></s-stack></s-section>
  <s-section heading="Exceptions"><Button slot="secondary-actions" disabled={!editable||busy} onClick={()=>open('issue')}>Record issue</Button><s-stack gap="base">{state.issues.length?state.issues.map(issue=><s-box key={issue.id}><s-stack gap="small"><s-stack direction="inline" alignItems="center" justifyContent="space-between"><s-text type="strong">{issue.type}</s-text><s-badge tone={issue.status==='Open'?'warning':'success'}>{issue.status}</s-badge></s-stack><s-text>{issue.details}</s-text><s-text color="subdued">{formatDate(issue.createdAt)}</s-text>{issue.status==='Open'?<Button disabled={!editable||busy} onClick={()=>open('resolve',issue)}>Resolve issue</Button>:<s-text>{issue.resolution}</s-text>}<s-divider/></s-stack></s-box>):<s-text color="subdued">No recorded exceptions.</s-text>}</s-stack></s-section>
  <s-section heading="Internal activity"><Button slot="secondary-actions" disabled={!editable||busy} onClick={()=>open('note')}>Add note</Button><s-stack gap="base">{state.events.length?[...state.events].reverse().map((event,i)=><s-box key={event.at+i}><s-text type="strong">{event.label}{event.kind==='receive'?' · '+event.from+' → '+event.to:''}</s-text>{event.note?<s-text>{event.note}</s-text>:null}<s-text color="subdued">{formatDate(event.at)} · App activity</s-text><s-divider/></s-box>):<s-text color="subdued">No app activity recorded.</s-text>}{state.snapshot?<s-text color="subdued">{'Line snapshot captured '}{formatDate(state.snapshot.capturedAt)}{t('operations.shopifyRemainsSource')}</s-text>:null}<s-text color="subdued">{t('operations.mostRecentEvents')}</s-text></s-stack></s-section>
  {modal?<ConfirmDialog title={modal.kind==='receive'?'Record received quantity':modal.kind==='issue'?'Record issue':modal.kind==='resolve'?'Resolve issue':'Add internal note'} description={modal.kind==='receive'?t('operations.totalReceivedQuantity'):t('operations.internalOperationsPayment')} onClose={()=>setModal(null)} onConfirm={save} confirmLabel="Save">
   {modal.kind==='receive'?<NumberField label="Total received" min={0} max={modal.detail.required} value={amount} onChange={setAmount}/>:null}{modal.kind==='issue'?<Select label="Issue type" value={type} onChange={setType} options={ISSUE_TYPES}/>:null}<Area label={modal.kind==='resolve'?'Resolution':'Note'} value={note} onChange={setNote}/>
  </ConfirmDialog>:null}
 </>;
}

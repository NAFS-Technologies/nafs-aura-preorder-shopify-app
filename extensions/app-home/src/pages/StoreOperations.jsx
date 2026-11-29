import {useState} from 'preact/hooks';
import {admin,format} from '../../../../shared/models/shopify.mjs';
import * as v from '../../../../shared/models/store-v2.mjs';
import {recentWindow,reportWindow,collectReport,summarizeReport} from '../../../../shared/models/native-report.mjs';
import {operationalReport,purchaseCsv,operationsState,receivingLines,eligibleForReceiving,saveOperation,ISSUE_TYPES,hasOpenIssues} from '../../../../shared/models/operations.mjs';
import {orderViewHref} from '../../../../shared/models/worklists.mjs';
import {Button,Field,Area,Select,NumberField,Row,ErrorBanner,Loading,LocalTable,ResponsiveGrid,NavRows,Metric,useTask,useReadList,toast} from '../ui/Native.jsx';
import {formatDate,shortId,matchAny} from '../ui/presentation.mjs';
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
  {title:'Configure checkout',description:'Select a supported payment provider and the Online Store.',href:'/settings/payments',icon:'credit-card',done:!!checkout?.configured},
  {title:'Verify checkout',description:'Test an advance payment and record the result.',href:'/settings/payments',icon:'check-circle',done:!!checkout?.settings.approved},
  {title:'Create a campaign',description:'Set the schedule and advance for a group of products.',href:'/campaigns/new',icon:'calendar',done:!!campaigns.data?.length},
  {title:'Add a preorder product',description:'Create a dedicated product and assign it to a campaign.',href:'/products/new',icon:'product',done:!!products.data?.nodes?.length}
 ];
 const remaining=setup.filter(item=>!item.done);
 const work=summary?[
  {title:'Awaiting advance',count:summary.states.Pending||0,href:orderViewHref({status:'Pending'}),icon:'credit-card'},
  {title:'Payment or classification review',count:report.data.review,href:orderViewHref({status:'Needs review'}),icon:'alert-circle'},
  {title:'Ready for procurement',count:summary.states['Request confirmed']||0,href:'/procurement',icon:'product'},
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
    <s-section heading="Needs attention" subheading="Counts cover the last 30 days. Worklists show all matching orders." padding="none">
     <NavRows items={work.map(({count,...item})=>({...item,detail:<s-badge tone={count?'attention':'neutral'}>{count}</s-badge>}))}/>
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

export function ProcurementV2(){
 const [draft,setDraft]=useState(()=>recentWindow()),[range,setRange]=useState(()=>recentWindow()),[query,setQuery]=useState(''),[error,setError]=useState(''),[showCsv,setShowCsv]=useState(false);
 const res=useReadList(()=>operationalReport(range.from,range.to),'procurement:'+range.from+':'+range.to);
 const rows=(res.data?.groups||[]).filter(g=>matchAny([g.title,g.variant,g.sku,g.vendor],query));
 const apply=()=>{try{reportWindow(draft.from,draft.to);setRange({...draft});setError('');setShowCsv(false);}catch(e){setError(e.message);}};
 return <s-page heading="Procurement" inlineSize="large"><Button slot="secondary-actions" busy={res.loading} onClick={res.reload}>Refresh</Button><Button slot="primary-action" primary disabled={!rows.length||res.loading||!!res.error||!!res.data?.unavailable.length||!!res.data?.excluded.length} onClick={()=>setShowCsv(x=>!x)}>{showCsv?'Hide purchase list':'Purchase list CSV'}</Button><ErrorBanner error={error||res.error}/>
  <s-section><s-stack gap="base"><ResponsiveGrid columns="repeat(2, minmax(0, 1fr))"><s-date-field label="From (UTC)" value={draft.from} onChange={e=>setDraft(x=>({...x,from:e.currentTarget.value}))}/><s-date-field label="To (UTC)" value={draft.to} onChange={e=>setDraft(x=>({...x,to:e.currentTarget.value}))}/></ResponsiveGrid><Button onClick={apply}>Apply dates</Button><s-text color="subdued">Order creation dates: {range.from} – {range.to}. Only verified, eligible preorder lines are included. Existing arrival statuses are not treated as receiving records.</s-text></s-stack></s-section>
  {res.loading&&!res.data?<Loading label="Reading preorder line items"/>:res.data&&!res.error?<>{res.data.unavailable.length||res.data.excluded.length?<s-section heading="Requires review"><s-banner tone="warning">Resolve open issues or unavailable orders before exporting this purchase list.</s-banner>{[...res.data.unavailable,...res.data.excluded].map((r,i)=><s-box key={r.id+i}><s-link href={'/orders/'+shortId(r.id)}>{r.name}</s-link><s-text color="subdued">{r.reason}</s-text></s-box>)}</s-section>:null}
   <LocalTable label="Purchase requirements" columns={['Product','Vendor','SKU',{label:'Required',format:'numeric'},{label:'Received',format:'numeric'},{label:'Outstanding',format:'numeric'},'Orders']} rows={rows.map(g=>({key:g.key,cells:[<s-stack gap="small"><s-text type="strong">{g.title}</s-text><s-text color="subdued">{g.variant}</s-text>{g.overReceived?<s-badge tone="attention">Over received: {g.overReceived}</s-badge>:null}</s-stack>,g.vendor||'—',g.sku||'—',g.required,g.received,g.outstanding,<s-stack gap="small">{g.orders.map(o=><s-link key={o.lineId} href={'/orders/'+shortId(o.id)}>{o.name} · {o.received}/{o.required}</s-link>)}</s-stack>]}))} filters={<s-search-field label="Search products or SKU" value={query} onInput={e=>setQuery(e.currentTarget.value)}/>} empty="No eligible purchase requirements" resetKey={query+'|'+range.from+'|'+range.to}/>
   {showCsv&&!res.data.unavailable.length&&!res.data.excluded.length?<s-section heading="Purchase list CSV"><s-paragraph>Copy this CSV into your supplier purchase spreadsheet. Quantities represent the selected date range and search.</s-paragraph><s-text-area label="CSV" value={purchaseCsv(rows)} readOnly/></s-section>:null}
  </>:null}</s-page>;
}
export function OrderOperations({order,reload,busy}){
 const state=operationsState(order),canReceive=eligibleForReceiving(order),[modal,setModal]=useState(null),[note,setNote]=useState(''),[amount,setAmount]=useState(''),[type,setType]=useState(ISSUE_TYPES[0]);
 const editable=!order.test&&!order.cancelledAt,proof=v.orderProof(order),lines=proof&&!proof.mixed?receivingLines(order):[];
 const open=(kind,detail)=>{setNote('');setType(ISSUE_TYPES[0]);setAmount(detail?.received===undefined?'':String(detail.received));setModal({kind,detail,digest:order.operations?.compareDigest??null,id:'issue-'+Date.now()+'-'+Math.random().toString(36).slice(2,10)});};
 const save=async()=>{let input={kind:modal.kind,note};if(modal.kind==='receive')input={...input,lineId:modal.detail.line.id,quantity:amount};if(modal.kind==='issue')input={...input,id:modal.id,type};if(modal.kind==='resolve')input={...input,id:modal.detail.id};
  await saveOperation(order.id,input,modal.digest);setModal(null);reload();toast('Preorder operations updated');};
 return <>
  <s-section heading="Receiving"><s-stack gap="base">{!canReceive?<s-text color="subdued">Receiving is available only on verified active preorder orders.</s-text>:null}{lines.map(item=><s-box key={item.line.id}><s-stack gap="small"><s-stack direction="inline" justifyContent="space-between" alignItems="center"><s-stack gap="small"><s-text type="strong">{item.line.title}</s-text><s-text color="subdued">{item.line.variantTitle||item.line.sku||''}</s-text></s-stack><Button disabled={!canReceive||busy} onClick={()=>open('receive',item)}>Record receipt</Button></s-stack><Row label="Received / required">{item.received} / {item.required}</Row>{item.overReceived?<s-banner tone="warning">Received quantity exceeds current order quantity. Review before fulfillment.</s-banner>:null}<s-divider/></s-stack></s-box>)}<s-text color="subdued">Receipts are operational records only. They do not change Shopify inventory or fulfill orders.</s-text></s-stack></s-section>
  <s-section heading="Exceptions"><Button slot="secondary-actions" disabled={!editable||busy} onClick={()=>open('issue')}>Record issue</Button><s-stack gap="base">{state.issues.length?state.issues.map(issue=><s-box key={issue.id}><s-stack gap="small"><s-stack direction="inline" alignItems="center" justifyContent="space-between"><s-text type="strong">{issue.type}</s-text><s-badge tone={issue.status==='Open'?'attention':'success'}>{issue.status}</s-badge></s-stack><s-text>{issue.details}</s-text><s-text color="subdued">{formatDate(issue.createdAt)}</s-text>{issue.status==='Open'?<Button disabled={!editable||busy} onClick={()=>open('resolve',issue)}>Resolve issue</Button>:<s-text>{issue.resolution}</s-text>}<s-divider/></s-stack></s-box>):<s-text color="subdued">No recorded exceptions.</s-text>}<s-link href={'shopify:admin/orders/'+shortId(order.id)}>Manage refunds, changes and customer communication in Shopify</s-link></s-stack></s-section>
  <s-section heading="Internal activity"><Button slot="secondary-actions" disabled={!editable||busy} onClick={()=>open('note')}>Add note</Button><s-stack gap="base">{state.events.length?[...state.events].reverse().map((event,i)=><s-box key={event.at+i}><s-text type="strong">{event.label}{event.kind==='receive'?' · '+event.from+' → '+event.to:''}</s-text>{event.note?<s-text>{event.note}</s-text>:null}<s-text color="subdued">{formatDate(event.at)} · App activity</s-text><s-divider/></s-box>):<s-text color="subdued">No app activity recorded.</s-text>}{state.snapshot?<s-text color="subdued">Line snapshot captured {formatDate(state.snapshot.capturedAt)}. Shopify remains the source of purchase and payment terms.</s-text>:null}<s-text color="subdued">Most recent 100 events. Staff identity and message delivery are not inferred.</s-text></s-stack></s-section>
  {modal?<ConfirmDialog title={modal.kind==='receive'?'Record received quantity':modal.kind==='issue'?'Record issue':modal.kind==='resolve'?'Resolve issue':'Add internal note'} description={modal.kind==='receive'?'Enter the total received quantity for this order line, not an additional quantity.':'Internal operations only. No payment, refund or customer message is sent.'} onClose={()=>setModal(null)} onConfirm={save} confirmLabel="Save">
   {modal.kind==='receive'?<NumberField label="Total received" min={0} max={modal.detail.required} value={amount} onChange={setAmount}/>:null}{modal.kind==='issue'?<Select label="Issue type" value={type} onChange={setType} options={ISSUE_TYPES}/>:null}<Area label={modal.kind==='resolve'?'Resolution':'Note'} value={note} onChange={setNote}/>
  </ConfirmDialog>:null}
 </>;
}

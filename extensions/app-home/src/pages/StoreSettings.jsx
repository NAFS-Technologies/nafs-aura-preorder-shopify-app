import {useState,useEffect,useRef} from 'preact/hooks';
import * as v from '../../../../shared/models/store-v2.mjs';
import {admin,format} from '../../../../shared/models/shopify.mjs';
import {DEFAULT_FIELDS,CHECKOUT_FIELDS,PAYMENT_PROVIDERS,PAYMENT_DAYS,generalValues,checkoutValues,sameValues,validateGeneral,paymentLabel,setupLabel} from '../../../../shared/models/settings-view.mjs';
import {recentWindow,reportWindow,collectReport,summarizeReport} from '../../../../shared/models/native-report.mjs';
import {Button,Select,Check,ErrorBanner,Loading,LocalTable,Metric,useTask,useReadList,toast,ResponsiveGrid,NavRows,Field,Empty,Search,ViewGroup} from '../ui/Native.jsx';
import {formatCalendarDate,normalized} from '../ui/presentation.mjs';
import {activityPreset,orderActivity} from './analytics-series.mjs';
const PERIODS=[
 {value:'7',label:'Last 7 days'},
 {value:'30',label:'Last 30 days'},
 {value:'90',label:'Last 90 days'},
 {value:'custom',label:'Custom range'}
];
const dates=(from,to)=>from===to?formatCalendarDate(from):formatCalendarDate(from)+' – '+formatCalendarDate(to);
const number=new Intl.NumberFormat();

function OrderActivity({window,current,previous}){
 const [showData,setShowData]=useState(false);
 if(!current.count&&!previous?.count)return <s-section heading="Preorders over time">
  <Empty title="No eligible activity" description="Choose another period to see your preorder activity."/>
 </s-section>;
 const {interval,buckets}=orderActivity(window,current.daily,previous?.daily);
 const peak=Math.max(...buckets.flatMap(bucket=>[bucket.count,bucket.previousCount]));
 const size=count=>count?Math.max(2,Math.round(120*count/peak))+'px':'0px';
 const trackCount=buckets.map(()=>'minmax(0, 1fr)').join(' ');
 return <s-stack gap="base">
  <s-section heading="Preorders over time"
   subheading={interval===1?'Orders grouped by UTC date.':'Orders grouped in '+interval+'-day intervals from the start of each range.'}>
   <Button slot="secondary-actions" onClick={()=>setShowData(value=>!value)}>{showData?'Hide chart data':'Show chart data'}</Button>
   <s-stack gap="base">
    <s-stack direction="inline" gap="base" alignItems="center">
     <s-stack direction="inline" gap="small" alignItems="center">
      <s-box background="strong" borderRadius="small" inlineSize="12px" blockSize="12px"/>
      <s-text>Current period</s-text>
     </s-stack>
     {previous?<s-stack direction="inline" gap="small" alignItems="center">
      <s-box background="subdued" border="base" borderRadius="small" inlineSize="12px" blockSize="12px"/>
      <s-text>Previous period</s-text>
     </s-stack>:null}
    </s-stack>
    <s-box accessibilityVisibility="hidden">
     <s-stack gap="small-200">
      <s-text color="subdued">{number.format(peak)} orders</s-text>
      <s-grid gridTemplateColumns={trackCount} gap="small-200" alignItems="end" blockSize="120px">
       {buckets.map(bucket=><s-grid key={bucket.from} gridTemplateColumns={previous?'1fr 1fr':'1fr'} gap="small-200" alignItems="end">
        <s-box background="strong" borderRadius="small" blockSize={size(bucket.count)}/>
        {previous?<s-box background="subdued" border={bucket.previousCount?'base':'none'} borderRadius="small" blockSize={size(bucket.previousCount)}/>:null}
       </s-grid>)}
      </s-grid>
      <s-divider/>
      <s-stack direction="inline" justifyContent="space-between" gap="small">
       <s-text color="subdued">{formatCalendarDate(window.from)}</s-text>
       {window.from!==window.to?<s-text color="subdued">{formatCalendarDate(window.to)}</s-text>:null}
      </s-stack>
     </s-stack>
    </s-box>
   </s-stack>
  </s-section>
  {showData?<LocalTable heading="Order activity data" label="Order counts by period"
   columns={['Current interval',{label:'Orders',format:'numeric'},...(previous?['Previous interval',{label:'Previous orders',format:'numeric'}]:[])]}
   rows={buckets.map(bucket=>({key:bucket.from,cells:[
    dates(bucket.from,bucket.to),number.format(bucket.count),
    ...(previous?[dates(bucket.previousFrom,bucket.previousTo),number.format(bucket.previousCount)]:[])
   ]}))}/>:null}
 </s-stack>;
}

export function AnalyticsV2(){
 const [draft,setDraft]=useState(()=>({...recentWindow(),preset:'30',compare:false}));
 const [range,setRange]=useState(draft),[validation,setValidation]=useState('');
 const [activityPeriod,setActivityPeriod]=useState('current');
 const window=reportWindow(range.from,range.to);
 const key='complete-report:'+range.from+':'+range.to+':'+range.compare;
 const report=useReadList(async()=>{
  const load=async period=>summarizeReport(await collectReport(after=>v.listOrders(after,admin,{from:period.from,to:period.to})),v.financials,v.orderStatus,period);
  const current=await load(window);
  const previous=range.compare?await load(reportWindow(window.previous.from,window.previous.to)):null;
  return {current,previous};
 },key);
 const update=(field,value)=>{setDraft(old=>({...old,[field]:value}));setValidation('');};
 const choosePeriod=preset=>{
  setDraft(old=>({...old,...(preset==='custom'?{}:activityPreset(Number(preset))),preset}));
  setValidation('');
 };
 const dirty=draft.from!==range.from||draft.to!==range.to||draft.compare!==range.compare;
 const apply=()=>{
  try{reportWindow(draft.from,draft.to);setRange(draft);setValidation('');setActivityPeriod('current');}
  catch(error){setValidation(error.message);}
 };
 const current=report.data?.current,previous=report.data?.previous;
 const daily=(activityPeriod==='previous'?previous:current)?.daily||[];
 const currencies=current?[...new Set([...Object.keys(current.totals),...Object.keys(previous?.totals||{})])].sort():[];
 const statusCounts=current?v.STATES.map(status=>({status,count:current.states[status]||0,prior:previous?.states[status]||0})):[];
 return <s-page heading="Analytics" inlineSize="large">
  <Button slot="secondary-actions" icon="refresh" busy={report.loading} onClick={report.reload}>Refresh</Button>
  <s-stack gap="large">
   <s-section heading="Reporting period" subheading={'Showing '+dates(range.from,range.to)+' · UTC'}>
    <s-stack gap="base">
     <ResponsiveGrid columns="1fr 1fr" breakpoint={480}>
      <Select label="Date range" value={draft.preset} onChange={choosePeriod} options={PERIODS}/>
      <s-stack gap="small-200">
       <s-text>Selected dates</s-text>
       <s-text type="strong">{dates(draft.from,draft.to)}</s-text>
      </s-stack>
     </ResponsiveGrid>
     {draft.preset==='custom'?<ResponsiveGrid columns="1fr 1fr" breakpoint={400}>
      <s-date-field label="Start date (UTC)" value={draft.from} required onChange={e=>update('from',e.currentTarget.value)}/>
      <s-date-field label="End date (UTC)" value={draft.to} required onChange={e=>update('to',e.currentTarget.value)}/>
     </ResponsiveGrid>:null}
     <s-stack direction="inline" alignItems="center" justifyContent="space-between" gap="base">
      <Check label="Compare with the previous period" checked={draft.compare} onChange={value=>update('compare',value)}/>
      <Button primary disabled={!dirty} onClick={apply}>Apply</Button>
     </s-stack>
     <ErrorBanner error={validation}/>
    </s-stack>
   </s-section>
   {report.error?<s-section heading="Report unavailable">
    <s-stack gap="base"><ErrorBanner error={report.error}/><Button onClick={report.reload}>Try again</Button></s-stack>
   </s-section>:null}
   {report.loading&&!current?<Loading label="Loading preorder reports"/>:null}
   {current&&!report.error?<><s-stack gap="base">
    {previous?<s-text color="subdued">Compared with {dates(window.previous.from,window.previous.to)} · UTC</s-text>:null}
    <ResponsiveGrid columns="1fr 1fr" breakpoint={420}>
     <Metric label="Eligible preorders" value={number.format(current.count)} detail={previous?'Previous period '+number.format(previous.count):undefined}/>
     <Metric label="Preorders with verified advances" value={number.format(current.verified)} detail={previous?'Previous period '+number.format(previous.verified):undefined}/>
    </ResponsiveGrid>
   </s-stack>
   <OrderActivity window={window} current={current} previous={previous}/>
   {currencies.map(currency=>{
    const total=current.totals[currency],prior=previous?.totals[currency];
    return <s-section key={currency} heading={'Order balances · '+currency}>
     <ResponsiveGrid columns="1fr 1fr 1fr">
      {[['Order value','sales'],['Net received','received'],['Outstanding','outstanding']].map(([label,field])=><s-stack key={field} gap="small">
       <s-text color="subdued">{label}</s-text>
       <s-heading fontSize="large-200" accessibilityRole="presentation">{format(total?.[field]||0,currency)}</s-heading>
       {previous?<s-text color="subdued">Previous period {format(prior?.[field]||0,currency)}</s-text>:null}
      </s-stack>)}
     </ResponsiveGrid>
    </s-section>;
   })}
   {current.count||previous?.count?<s-section heading="Preorders by status">
    <s-stack gap="base">
     {statusCounts.filter(({count,prior})=>count||prior).map(({status,count,prior})=><s-stack key={status} gap="small">
      <s-stack direction="inline" justifyContent="space-between" gap="small">
       <s-text>{status}</s-text>
       <s-stack direction="inline" gap="base">
        <s-text type="strong">{number.format(count)}</s-text>
        {previous?<s-text color="subdued">Previous {number.format(prior)}</s-text>:null}
       </s-stack>
      </s-stack>
      <s-box background="subdued" borderRadius="base" overflow="hidden" accessibilityVisibility="hidden">
       <s-box background="strong" blockSize="6px" inlineSize={(current.count?count/current.count*100:0)+'%'}/>
      </s-box>
     </s-stack>)}
    </s-stack>
   </s-section>:null}
   <LocalTable heading="Daily activity" label="Daily preorder activity"
    filters={previous?<ViewGroup label="Activity period" value={activityPeriod} options={[{value:'current',label:'Current period'},{value:'previous',label:'Previous period'}]} onChange={setActivityPeriod}/>:null}
    columns={['Date (UTC)','Currency',{label:'Orders',format:'numeric'},{label:'Order value',format:'currency'},{label:'Net received',format:'currency'}]}
    rows={daily.map(day=>({key:day.date+day.currency,cells:[formatCalendarDate(day.date),day.currency,number.format(day.orders),format(day.sales,day.currency),format(day.received,day.currency)]}))}
    empty="No eligible preorders in this period" emptyDescription="Try a different date range." resetKey={key+':'+activityPeriod}/>
   <s-section heading="Report coverage">
    <s-stack gap="small">
     <s-paragraph>Balances reflect the current amounts on tagged orders created during the selected period.</s-paragraph>
     <s-text color="subdued">Excluded from the current period · {current.excluded.test} test · {current.excluded.cancelled} cancelled · {current.excluded.review} need review</s-text>
    </s-stack>
   </s-section></>:null}
  </s-stack>
 </s-page>;
}

const loadSettings=()=>v.settings();
const loadReadiness=()=>v.checkoutReadiness();
const loadPublications=()=>v.publications();
const nativePayments='shopify:admin/settings/payments';
const nativeNotifications='shopify:admin/settings/notifications';
const flow='shopify:admin/apps/flow';
function SummaryRow({label,description,value,children}){
 return <ResponsiveGrid columns="1fr 1fr" breakpoint={360} gap="small">
  <s-stack gap="small-200"><s-text type="strong">{label}</s-text>{description?<s-text color="subdued">{description}</s-text>:null}</s-stack>
  <s-box>{children||<s-text>{value}</s-text>}</s-box>
 </ResponsiveGrid>;
}
function ReadState({resource,label}){return resource.loading&&!resource.data?<s-stack direction="inline" gap="small" alignItems="center"><s-spinner accessibilityLabel={label}/><s-text color="subdued">Loading…</s-text></s-stack>:resource.error?<s-stack gap="small"><ErrorBanner error={resource.error}/><Button onClick={resource.reload}>Try again</Button></s-stack>:null;}
function DefaultsSection({resource,onEdit}){
 const data=resource.data;
 return <s-section heading="Preorder defaults" subheading="Set the advance and balance terms for new preorder campaigns.">
 <Button slot="secondary-actions" disabled={!data||resource.loading||!!resource.error} onClick={onEdit}>Edit</Button>
 {data?<s-stack gap="base"><SummaryRow label="Advance payment" description="Default percentage collected at checkout" value={data.defaultRate+'%'}/><s-divider/><SummaryRow label="Remaining balance" description="Due after checkout" value={data.dueInDays+' days'}/></s-stack>:<ReadState resource={resource} label="Loading preorder defaults"/>}
 {data&&resource.error?<ReadState resource={resource}/>:null}
 </s-section>;
}
function SettingsModal({title,children,onClose,onSave,disabled=false,saveLabel='Save',task}){
 const modal=useRef(null);
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 const close=()=>{if(modal.current?.hideOverlay)modal.current.hideOverlay();else onClose();};
 const submit=(propagate=false)=>task.run(async()=>{await onSave();close();},{propagate});
 const submitEvent=e=>{e?.preventDefault?.();if(disabled||task.busy)return;const result=submit(true);e?.waitUntil?.(result);return result;};
 return <s-modal ref={modal} heading={title} onAfterhide={onClose}><s-form onSubmit={submitEvent}><s-stack gap="base"><ErrorBanner error={task.error}/>{children}</s-stack></s-form><Button slot="primary-action" primary busy={task.busy} disabled={disabled} onClick={()=>submit()}>{saveLabel}</Button><Button slot="secondary-actions" disabled={task.busy} onClick={close}>Cancel</Button></s-modal>;
}
function GeneralEdit({initial,onClose,onSaved}){
 const [snapshot]=useState(()=>({...initial})),[values,setValues]=useState(()=>generalValues(snapshot)),[attempted,setAttempted]=useState(false),task=useTask();
 const errors=validateGeneral(values),dirty=!sameValues(values,generalValues(snapshot),DEFAULT_FIELDS);
 const save=async()=>{setAttempted(true);if(Object.keys(errors).length)throw Error('Review the highlighted fields.');const next=await v.saveSettingsGroup('general',values,snapshot);onSaved(next);toast('Preorder defaults saved');};
 return <SettingsModal title="Edit preorder defaults" task={task} onClose={onClose} onSave={save} disabled={!dirty}>
 <s-stack gap="base"><s-number-field label="Advance payment" name="defaultRate" min={1} max={99} step={1} suffix="%" required value={values.defaultRate} error={attempted?errors.defaultRate:undefined} onInput={e=>setValues(old=>({...old,defaultRate:e.currentTarget.value}))}/><Select label="Remaining balance due after checkout" name="dueInDays" value={values.dueInDays} onChange={x=>setValues(old=>({...old,dueInDays:x}))} options={PAYMENT_DAYS.map(n=>({value:String(n),label:n+' days'}))}/><s-text color="subdued">Existing orders keep their payment terms. Changing defaults requires checkout verification again.</s-text></s-stack>
 </SettingsModal>;
}
function GeneralContent({resource}){
 const [edit,setEdit]=useState(false);
 return <><DefaultsSection resource={resource} onEdit={()=>setEdit(true)}/>{edit&&resource.data?<GeneralEdit initial={resource.data} onClose={()=>setEdit(false)} onSaved={()=>resource.reload()}/>:null}</>;
}
function PaymentSummary({resource}){
 const s=resource.data;
 return <s-section heading="Payments" subheading="Manage how customers pay their preorder advance and remaining balance."><Button slot="secondary-actions" href="/settings/payments">Manage</Button>{s?<s-stack gap="base"><SummaryRow label="Payment provider" value={paymentLabel(s.provider)}/><s-divider/><SummaryRow label="Sales channel" value={s.publicationId?'Online Store selected':'Not selected'}/><s-divider/><SummaryRow label="Checkout approval" description="Saved merchant verification, not a live gateway health check."><s-badge tone={s.approved?'success':'neutral'}>{s.approved?'Approval recorded':'Not approved'}</s-badge></SummaryRow></s-stack>:<ReadState resource={resource} label="Loading payment settings"/>}</s-section>;
}
function OrderProcessingSection(){return <s-section heading="Order processing" subheading="Preorders progress separately from ready-stock fulfillment."><Button slot="secondary-actions" href="/">View preorders</Button><s-stack gap="base"><SummaryRow label="Advance received" description="Shopify payment confirmation updates the preorder automatically." value="Request confirmed"/><s-divider/><SummaryRow label="Order progress" description="Operators update the status as orders are sourced, arrive and are delivered." value="Manual"/><s-divider/><s-text color="subdued">Pending → Request confirmed → Confirmed → Arrived → Delivered</s-text></s-stack></s-section>;}
function NotificationsSection(){return <s-section heading="Notifications" subheading="Manage order confirmations and payment messages using Shopify's notification settings."><Button slot="secondary-actions" href={nativeNotifications}>Manage</Button><SummaryRow label="Customer notifications" value="Managed by Shopify"/></s-section>;}
const settingsLinks=[
 {title:'Order processing',description:'Preorder progress and fulfillment handoff',href:'/settings/order-processing',icon:'order'},
 {title:'Notifications',description:'Customer messages and payment reminders',href:'/settings/notifications',icon:'notification'},
 {title:'Storefront',description:'Sales channel, theme and customer account blocks',href:'/settings/storefront',icon:'store'}
];
const automationLinks=[
 {title:'Automations',description:'Order classification, campaign closure and Shopify Flow',href:'/settings/automations',icon:'automation'},
 {title:'Google Sheets export',description:'Export setup, receipts and campaign recovery',href:'/settings/export',icon:'export'}
];
const directory=[
 {title:'General',description:'Default advance payment percentage and remaining balance deadline',href:'/settings/general',icon:'settings'},
 {title:'Payments',description:'Checkout verification, provider, currency and sales channel',href:'/settings/payments',icon:'payment'},
 ...settingsLinks,...automationLinks
];
export function SettingsV2(){
 const settings=useReadList(loadSettings,'store-settings');
 const [search,setSearch]=useState('');
 const terms=normalized(search).split(/\s+/).filter(Boolean);
 const results=directory.filter(({title,description})=>terms.every(term=>normalized(title+' '+description).includes(term)));
 return <s-page heading="Settings" inlineSize="small">
  <s-stack gap="large">
   <s-section accessibilityLabel="Find a setting">
    <Search label="Search settings" value={search} onChange={setSearch}/>
   </s-section>
   {terms.length?<s-section heading="Search results" padding="none">
    {results.length?<NavRows items={results}/>:<Empty title="No settings found" description="Try a term like payment, storefront or export."><Button onClick={()=>setSearch('')}>Clear search</Button></Empty>}
   </s-section>:<>
   <GeneralContent resource={settings}/>
   <PaymentSummary resource={settings}/>
   <s-section heading="Store operations" padding="none"><NavRows items={settingsLinks}/></s-section>
   <s-section heading="Automations and integrations" padding="none"><NavRows items={automationLinks}/></s-section>
   </>}
  </s-stack>
 </s-page>;
}

function SettingsPage({title,children}){return <s-page heading={title} inlineSize="small"><s-link slot="breadcrumb-actions" href="/settings">Settings</s-link>{children}</s-page>;}
export function OrderProcessingV2(){return <SettingsPage title="Order processing"><OrderProcessingSection/><s-section heading="Manual fulfillment"><s-paragraph>Preorder progress is separate from Shopify fulfillment. Verify the actual payment and shipping details on the Shopify order before fulfillment.</s-paragraph><Button href="/">Manage preorders</Button></s-section></SettingsPage>;}
export function NotificationsV2(){return <SettingsPage title="Notifications"><NotificationsSection/><s-section heading="Payment reminders"><s-paragraph>Manage eligible customer payment reminders in Shopify and Shopify Flow. The extension does not send messages by itself or guarantee a 24-hour payment deadline.</s-paragraph><Button href={flow}>Manage in Shopify Flow</Button></s-section></SettingsPage>;}
export function StorefrontV2(){const readiness=useReadList(loadReadiness,'store-checkout-readiness');return <SettingsPage title="Storefront"><s-section heading="Online Store"><Button slot="secondary-actions" href="shopify:admin/themes">Manage themes</Button><ReadState resource={readiness} label="Checking publication"/>{readiness.data?<s-stack gap="small"><SummaryRow label="Publication" value={readiness.data.settings.publicationId?'Online Store selected':'Not selected'}/><SummaryRow label="Checkout" value={readiness.data.reason}/></s-stack>:null}<Button href="/settings/payments">Manage checkout setup</Button></s-section><s-section heading="Preorder catalog"><s-paragraph>Dedicated products use the aura-preorder-v2 template. Verify the matching theme, collection, cart and checkout on a development store before enabling the storefront.</s-paragraph><Button href="/products">Manage products</Button></s-section><s-section heading="Campaign availability"><s-paragraph>Theme dates do not enforce server-side checkout expiry. Pause or unpublish products when a campaign closes, and test cached carts and direct checkout links.</s-paragraph><Button href="/campaigns">Manage campaigns</Button></s-section><s-section heading="Customer account progress"><s-paragraph>Place the Preorder progress block on the order status page in Shopify's checkout and accounts editor. It displays only the last explicitly published merchant update; Shopify remains the source of payment and fulfillment details.</s-paragraph><Button href="shopify:admin/settings/checkout">Manage checkout and accounts</Button></s-section></SettingsPage>;}
export function AutomationsV2(){return <SettingsPage title="Automations"><s-section heading="Shopify Flow"><Button slot="secondary-actions" href={flow}>Open Shopify Flow</Button><s-stack gap="base"><SummaryRow label="Order classification" value="Managed in Flow"/><s-divider/><SummaryRow label="Export receipts" value="Managed in Flow"/><s-divider/><SummaryRow label="Campaign closure" value="Requires configured workflow"/><s-divider/><SummaryRow label="24-hour unpaid expiry" value="Not configured"/></s-stack><s-banner tone="info">Workflow configuration and execution are not verified by the app. Test each workflow in the actual store before enabling preorder sales.</s-banner></s-section><s-section heading="Required tests"><s-unordered-list><s-list-item>Classify ordinary, preorder and mixed orders correctly.</s-list-item><s-list-item>Exclude preorders from ready-stock fulfillment.</s-list-item><s-list-item>Verify export receipt and retry behavior.</s-list-item><s-list-item>Confirm reminders and unpaid cancellation with the real gateway.</s-list-item></s-unordered-list></s-section></SettingsPage>;}
export function GeneralV2(){
 const res=useReadList(loadSettings,'store-settings');
 return <s-page heading="General" inlineSize="small"><s-link slot="breadcrumb-actions" href="/settings">Settings</s-link><GeneralContent resource={res}/></s-page>;
}
function PaymentEdit({initial,onClose,onSaved}){
 const [snapshot]=useState(()=>({...initial})),[values,setValues]=useState(()=>checkoutValues(snapshot)),task=useTask(),publications=useReadList(loadPublications,'store-publications'),dirty=!sameValues(values,checkoutValues(snapshot),CHECKOUT_FIELDS);
 const options=[{value:'',label:'Select Online Store'},...(publications.data||[]).map(p=>({value:p.id,label:'Online Store'}))];
 if(values.publicationId&&!options.some(x=>x.value===values.publicationId))options.push({value:values.publicationId,label:'Previously selected publication'});
 const save=async()=>{await v.saveSettingsGroup('payments',values,snapshot);onSaved();toast('Payment settings saved');};
 return <SettingsModal title="Edit checkout settings" task={task} onClose={onClose} onSave={save} disabled={!dirty||publications.loading||!!publications.error}>
 <s-stack gap="base"><Select label="Payment provider" name="provider" value={values.provider} onChange={x=>setValues(old=>({...old,provider:x}))} options={PAYMENT_PROVIDERS}/><s-text color="subdued">Select the eligible provider already configured in Shopify. This does not install or activate a gateway.</s-text><Select label="Sales channel" name="publicationId" value={values.publicationId} onChange={x=>setValues(old=>({...old,publicationId:x}))} options={options}/><ReadState resource={publications} label="Loading sales channels"/><s-text color="subdued">Changes reset checkout approval.</s-text></s-stack>
 </SettingsModal>;
}
const ACCEPTANCE=[
 ['advance','A real preorder checkout collects only the expected advance.'],
 ['balance','The remaining balance and payment terms are correct.'],
 ['store','Ready-stock checkout and preorder storefront isolation work.'],
 ['orders','Order tagging, campaign closure and export were tested.']
];
function ApproveModal({initial,onClose,onSaved}){
 const [snapshot]=useState(()=>({...initial})),task=useTask(),[checked,setChecked]=useState({}),all=ACCEPTANCE.every(([id])=>checked[id]===true);
 return <SettingsModal title="Verify checkout" task={task} onClose={onClose} onSave={async()=>{await v.approveCheckout(all,snapshot);onSaved();toast('Checkout approval recorded');}} disabled={!all} saveLabel="Approve">
 <s-paragraph>Confirm only after testing the actual store and payment provider. This records your verification; it does not activate a payment provider.</s-paragraph>{ACCEPTANCE.map(([id,label])=><Check key={id} name={id} label={label} checked={!!checked[id]} onChange={x=>setChecked(old=>({...old,[id]:x}))}/>)}
 </SettingsModal>;
}
export function PaymentsV2(){
 const res=useReadList(loadSettings,'store-settings'),readiness=useReadList(loadReadiness,'store-checkout-readiness'),[modal,setModal]=useState(null),data=res.data,check=readiness.data,state=setupLabel(data||{},readiness.error||readiness.loading?null:check),busy=res.loading||readiness.loading;
 const refresh=()=>{res.reload();readiness.reload();};
 const afterSave=()=>refresh();
 return <SettingsPage title="Payments">
  <s-stack gap="large">
   <s-section heading="Checkout setup" subheading="Choose the provider and channel for preorder payments.">
    {data?<s-badge slot="supplemental" tone={data.provider&&data.publicationId?'neutral':'attention'}>{data.provider&&data.publicationId?'Selected':'Needs setup'}</s-badge>:null}
    <Button slot="secondary-actions" onClick={()=>setModal('payment')} disabled={!data||busy||!!res.error}>Edit</Button>
    <s-stack gap="base">
     <ReadState resource={res} label="Loading checkout settings"/>
     {data?<><SummaryRow label="Payment provider" value={paymentLabel(data.provider)}/>
      <s-divider/>
      <SummaryRow label="Sales channel" value={data.publicationId?'Online Store':'Not selected'}/></>:null}
     <s-link href={nativePayments}>Manage providers in Shopify</s-link>
    </s-stack>
   </s-section>
   <s-section heading="Checkout verification" subheading="Review payment access and test checkout before publishing preorder products.">
    <s-badge slot="supplemental" tone={state.tone}>{state.label}</s-badge>
    <Button slot="secondary-actions" busy={readiness.loading} onClick={refresh}>Check again</Button>
    <s-stack gap="base">
     <ReadState resource={readiness} label="Checking checkout setup"/>
     {check?<><SummaryRow label="Shopify plan" value={check.plan}/><s-divider/><SummaryRow label="Store currency" value={check.currency}/><s-divider/><s-text color="subdued">{check.reason}</s-text>{!data?.approved&&check.configured&&!busy&&!readiness.error?<Button onClick={()=>setModal('approve')}>Verify checkout</Button>:null}</>:null}
     <s-banner tone="warning">Deferred preorder payments require an eligible gateway. Keep preorder checkout disabled for unsupported local payment methods, including bKash, SSLCommerz and COD.</s-banner>
    </s-stack>
   </s-section>
   <s-section heading="Payment terms" subheading="Defaults for new campaigns.">
    <Button slot="secondary-actions" href="/settings/general">Manage</Button>
    {data?<s-stack gap="base"><SummaryRow label="Advance" value={data.defaultRate+'%'}/><s-divider/><SummaryRow label="Balance due after checkout" value={data.dueInDays+' days'}/></s-stack>:<ReadState resource={res} label="Loading terms"/>}
   </s-section>
  </s-stack>
  {modal==='payment'&&data?<PaymentEdit initial={data} onClose={()=>setModal(null)} onSaved={afterSave}/>:null}
  {modal==='approve'&&data?<ApproveModal initial={data} onClose={()=>setModal(null)} onSaved={afterSave}/>:null}
 </SettingsPage>;
}

export function ExportSettingsV2(){
 const [details,setDetails]=useState(false),[collection,setCollection]=useState(''),task=useTask();
 const recover=()=>task.run(async()=>{const id=collection.trim().replace(/^([0-9]+)$/,'gid://shopify/Collection/$1');await v.recoverCampaign(id);setCollection('');toast('Campaign recovered');});
 return <s-page heading="Export" inlineSize="small"><s-link slot="breadcrumb-actions" href="/settings">Settings</s-link><s-stack gap="large"><s-section heading="Google Sheets" subheading="Export selected preorder line items to your connected spreadsheet."><Button slot="secondary-actions" href={flow}>Manage in Shopify Flow</Button><s-stack gap="base"><SummaryRow label="Destination" value="Google Sheets"/><s-divider/><SummaryRow label="Connection" description="Manage the spreadsheet and automation in Shopify Flow." value="Managed in Flow"/></s-stack></s-section><s-section heading="Order export" subheading="Export is independent of the preorder's processing status."><Button slot="secondary-actions" href="/">View preorders</Button><s-stack gap="base"><SummaryRow label="Selection" description="Choose orders in the Preorders list, then select Export." value="Manual selection"/><s-divider/><SummaryRow label="Confirmation" description="The app displays Exported only after Flow records a matching successful receipt." value="Automatic receipt"/><s-divider/><s-section heading="Setup instructions" subheading="For the administrator configuring the Shopify Flow workflows."><Button slot="secondary-actions" onClick={()=>setDetails(x=>!x)}>{details?'Hide':'Show'}</Button>{details?<s-ordered-list><s-list-item>Install Shopify Flow and connect the Google Sheets connector.</s-list-item><s-list-item>Configure the Order created classification and scheduled export workflows using the installation runbook.</s-list-item><s-list-item>Test an export, verify its matching receipt and retry behavior before processing live orders.</s-list-item></s-ordered-list>:null}</s-section></s-stack></s-section><s-section heading="Recover campaign"><s-stack gap="base"><s-paragraph>Recover an existing app-owned Shopify collection if its campaign index could not be saved. Ordinary collections cannot be recovered.</s-paragraph><ErrorBanner error={task.error}/><Field label="Shopify collection ID" value={collection} onChange={setCollection}/><Button disabled={!collection.trim()} busy={task.busy} onClick={recover}>Recover campaign</Button></s-stack></s-section></s-stack></s-page>;
}

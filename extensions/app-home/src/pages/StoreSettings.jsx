import {useState,useEffect,useRef} from 'preact/hooks';
import * as v from '../../../../shared/models/store-v2.mjs';
import {admin,format} from '../../../../shared/models/shopify.mjs';
import {DEFAULT_FIELDS,CHECKOUT_FIELDS,PAYMENT_PROVIDERS,PAYMENT_DAYS,generalValues,checkoutValues,sameValues,validateGeneral,paymentLabel,setupLabel} from '../../../../shared/models/settings-view.mjs';
import {recentWindow,reportWindow,collectReport,summarizeReport} from '../../../../shared/models/native-report.mjs';
import {Button,Select,Check,Row,ErrorBanner,Loading,LocalTable,useTask,useReadList,usePagedList,toast,ResponsiveGrid,NavRows,Field} from '../ui/Native.jsx';
export function AnalyticsV2(){
 const [draft,setDraft]=useState(()=>recentWindow()),[range,setRange]=useState(()=>recentWindow()),[compare,setCompare]=useState(false),[validation,setValidation]=useState('');
 const window=reportWindow(range.from,range.to),key='complete-report:'+range.from+':'+range.to+':'+compare;
 const report=useReadList(async()=>{
  const load=async w=>summarizeReport(await collectReport(after=>v.listOrders(after,admin,{from:w.from,to:w.to})),v.financials,v.orderStatus,w);
  const current=await load(window);
  const previous=compare?await load(reportWindow(window.previous.from,window.previous.to)):null;
  return {current,previous};
 },key);
 const apply=()=>{try{reportWindow(draft.from,draft.to);setRange({...draft});setValidation('');}catch(e){setValidation(e.message);}};
 const current=report.data?.current,previous=report.data?.previous;
 const totals=current?Object.entries(current.totals):[];
 return <s-page heading="Analytics" inlineSize="large">
  <Button slot="secondary-actions" busy={report.loading} onClick={report.reload}>Refresh</Button>
  <ErrorBanner error={validation||report.error}/>
  <s-section><s-stack gap="base"><ResponsiveGrid columns="repeat(2, minmax(0, 1fr))"><s-date-field label="From date (UTC)" value={draft.from} onChange={e=>setDraft(x=>({...x,from:e.currentTarget.value}))}/><s-date-field label="To date (UTC)" value={draft.to} onChange={e=>setDraft(x=>({...x,to:e.currentTarget.value}))}/></ResponsiveGrid><s-stack direction="inline" alignItems="center" gap="base"><Button primary onClick={apply}>Apply</Button><Check label="Compare previous period" checked={compare} onChange={setCompare}/></s-stack><s-text color="subdued">Reporting period: {range.from} – {range.to} (UTC). All matching pages are read from Shopify. Test, cancelled and review-required orders are excluded.</s-text></s-stack></s-section>
  {report.loading&&!current?<Loading label="Loading complete report"/>:null}
  {current&&!report.error?<><s-section heading="Overview"><s-stack gap="base"><ResponsiveGrid columns="repeat(2, minmax(0, 1fr))"><s-box><s-text color="subdued">Preorders</s-text><s-heading>{current.count}</s-heading>{previous?<s-text color="subdued">Previous: {previous.count}</s-text>:null}</s-box><s-box><s-text color="subdued">Advance indicated by Shopify</s-text><s-heading>{current.verified}</s-heading>{previous?<s-text color="subdued">Previous: {previous.verified}</s-text>:null}</s-box></ResponsiveGrid><s-divider/>{totals.map(([currency,t])=><s-box key={currency}><s-stack gap="small"><s-text color="subdued">Order value ({currency})</s-text><s-heading>{format(t.sales,currency)}</s-heading><Row label="Net payment received">{format(t.received,currency)}</Row><Row label="Outstanding">{format(t.outstanding,currency)}</Row>{previous?<Row label="Previous order value">{format(previous.totals[currency]?.sales||0,currency)}</Row>:null}</s-stack></s-box>)}<s-text color="subdued">Excluded: {current.excluded.test} test, {current.excluded.cancelled} cancelled, {current.excluded.review} review required. Values are current balances of tagged orders created in the selected period, not cash-flow transactions. Verify individual orders before operational decisions.</s-text></s-stack></s-section>
  <s-heading>Order progression</s-heading><LocalTable label="Orders by status" columns={['Status',{label:'Orders',format:'numeric'},...(previous?[{label:'Previous',format:'numeric'}]:[])]} rows={v.STATES.map(status=>({key:status,cells:[status,current.states[status]||0,...(previous?[previous.states[status]||0]:[])]}))} empty="No orders"/>
  <LocalTable label="Daily preorder trend" columns={['Date','Currency',{label:'Orders',format:'numeric'},{label:'Order value',format:'currency'},{label:'Net received',format:'currency'}]} rows={current.daily.map(d=>({key:d.date+d.currency,cells:[d.date,d.currency,d.orders,format(d.sales,d.currency),format(d.received,d.currency)]}))} empty="No preorders in this period" resetKey={key}/>
  </>:null}
 </s-page>;
}

const loadSettings=()=>v.settings();
const loadReadiness=()=>v.checkoutReadiness();
const loadPublications=()=>v.publications();
const nativePayments='shopify:admin/settings/payments';
const nativeNotifications='shopify:admin/settings/notifications';
const flow='shopify:admin/apps/flow';
function SummaryRow({label,description,value,children}){return <s-stack direction="inline" alignItems="center" justifyContent="space-between" gap="base"><s-stack gap="small"><s-text type="strong">{label}</s-text>{description?<s-text color="subdued">{description}</s-text>:null}</s-stack>{children||<s-text>{value}</s-text>}</s-stack>;}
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
function PaymentOverview({resource}){
 const s=resource.data;
 return <s-section heading="Payments" subheading="Manage how customers pay their preorder advance and remaining balance."><Button slot="secondary-actions" href="/settings/payments">Manage</Button>{s?<s-stack gap="base"><SummaryRow label="Payment provider" value={paymentLabel(s.provider)}/><s-divider/><SummaryRow label="Sales channel" value={s.publicationId?'Online Store selected':'Not selected'}/><s-divider/><SummaryRow label="Checkout approval" description="Saved merchant verification, not a live gateway health check."><s-badge tone={s.approved?'success':'neutral'}>{s.approved?'Approval recorded':'Not approved'}</s-badge></SummaryRow></s-stack>:<ReadState resource={resource} label="Loading payment settings"/>}</s-section>;
}
function OrderProcessingSection(){return <s-section heading="Order processing" subheading="Preorders progress separately from ready-stock fulfillment."><Button slot="secondary-actions" href="/">View preorders</Button><s-stack gap="base"><SummaryRow label="Advance received" description="Shopify payment confirmation updates the preorder automatically." value="Request confirmed"/><s-divider/><SummaryRow label="Order progress" description="Operators update the status as orders are sourced, arrive and are delivered." value="Manual"/><s-divider/><s-text color="subdued">Pending → Request confirmed → Confirmed → Arrived → Delivered</s-text></s-stack></s-section>;}
function NotificationsSection(){return <s-section heading="Notifications" subheading="Manage order confirmations and payment messages using Shopify's notification settings."><Button slot="secondary-actions" href={nativeNotifications}>Manage</Button><SummaryRow label="Customer notifications" value="Managed by Shopify"/></s-section>;}
const settingsLinks=[
 {title:'General',description:'Default advance percentage and remaining balance terms',href:'/settings/general'},
 {title:'Payments',description:'Supported payment provider and checkout verification',href:'/settings/payments'},
 {title:'Order processing',description:'Preorder lifecycle, payment verification and manual fulfillment',href:'/settings/order-processing'},
 {title:'Notifications',description:'Order confirmations, payment messages and reminders',href:'/settings/notifications'},
 {title:'Storefront',description:'Theme integration, sales channel and campaign availability',href:'/settings/storefront'},
 {title:'Automations',description:'Shopify Flow classification, campaign closure and export',href:'/settings/automations'},
 {title:'Integrations',description:'Google Sheets and export receipts',href:'/settings/export'}
];
export function SettingsV2(){
 return <s-page heading="Settings" inlineSize="small"><s-section padding="none"><NavRows items={settingsLinks}/></s-section></s-page>;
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
 return <s-page heading="Payments" inlineSize="small"><s-link slot="breadcrumb-actions" href="/settings">Settings</s-link>
 <s-stack gap="large"><s-banner tone="warning">Native deferred purchase options require an eligible gateway. Do not enable with bKash, SSLCommerz, COD or another local payment method until Shopify supports the specific payment journey and it has been tested.</s-banner><s-section heading="Payment providers" subheading="Choose a supported Shopify provider for deferred preorder payments.">
 <Button slot="secondary-actions" href={nativePayments}>Manage in Shopify</Button>
 {data?<s-section heading={paymentLabel(data.provider)} subheading="Provider selected in Aura Preorders"><s-badge slot="supplemental" tone={data.provider?'neutral':'attention'}>{data.provider?'Selected':'Not selected'}</s-badge><Button slot="secondary-actions" onClick={()=>setModal('payment')} disabled={busy||!!res.error}>Edit</Button></s-section>:<ReadState resource={res} label="Loading provider"/>}
 {data?<s-section heading="Sales channel" subheading="Dedicated products are published to the selected Online Store."><s-text slot="supplemental">{data.publicationId?'Online Store':'Not selected'}</s-text><Button slot="secondary-actions" onClick={()=>setModal('payment')} disabled={busy||!!res.error}>Edit</Button></s-section>:null}
 {data&&res.error?<ReadState resource={res}/>:null}
 </s-section>
 <s-section heading="Checkout verification" subheading="Verify the purchase option, payment access and real checkout before publishing preorder products.">
 <s-badge slot="supplemental" tone={state.tone}>{state.label}</s-badge>
 <Button slot="secondary-actions" busy={readiness.loading} onClick={refresh}>Check again</Button>
 <s-stack gap="base"><ReadState resource={readiness} label="Checking checkout setup"/>{check?<><SummaryRow label="Shopify plan" value={check.plan}/><s-divider/><SummaryRow label="Store currency" value={check.currency}/><s-divider/><s-text color="subdued">{check.reason}</s-text>{!data?.approved&&check.configured&&!busy&&!readiness.error?<Button onClick={()=>setModal('approve')}>Verify checkout</Button>:null}</>:null}</s-stack></s-section>
 <s-section heading="Payment terms" subheading="Default settings used for new campaigns."><Button slot="secondary-actions" href="/settings/general">Manage</Button>{data?<s-stack gap="base"><SummaryRow label="Advance" value={data.defaultRate+'%'}/><s-divider/><SummaryRow label="Balance due after checkout" value={data.dueInDays+' days'}/></s-stack>:<ReadState resource={res} label="Loading terms"/>}</s-section>
 </s-stack>{modal==='payment'&&data?<PaymentEdit initial={data} onClose={()=>setModal(null)} onSaved={afterSave}/>:null}{modal==='approve'&&data?<ApproveModal initial={data} onClose={()=>setModal(null)} onSaved={afterSave}/>:null}</s-page>;
}
export function ExportSettingsV2(){
 const [details,setDetails]=useState(false),[collection,setCollection]=useState(''),task=useTask();
 const recover=()=>task.run(async()=>{const id=collection.trim().replace(/^([0-9]+)$/,'gid://shopify/Collection/$1');await v.recoverCampaign(id);setCollection('');toast('Campaign recovered');});
 return <s-page heading="Export" inlineSize="small"><s-link slot="breadcrumb-actions" href="/settings">Settings</s-link><s-stack gap="large"><s-section heading="Google Sheets" subheading="Export selected preorder line items to your connected spreadsheet."><Button slot="secondary-actions" href={flow}>Manage in Shopify Flow</Button><s-stack gap="base"><SummaryRow label="Destination" value="Google Sheets"/><s-divider/><SummaryRow label="Connection" description="Manage the spreadsheet and automation in Shopify Flow." value="Managed in Flow"/></s-stack></s-section><s-section heading="Order export" subheading="Export is independent of the preorder's processing status."><Button slot="secondary-actions" href="/">View preorders</Button><s-stack gap="base"><SummaryRow label="Selection" description="Choose orders in the Preorders list, then select Export." value="Manual selection"/><s-divider/><SummaryRow label="Confirmation" description="The app displays Exported only after Flow records a matching successful receipt." value="Automatic receipt"/><s-divider/><s-section heading="Setup instructions" subheading="For the administrator configuring the Shopify Flow workflows."><Button slot="secondary-actions" onClick={()=>setDetails(x=>!x)}>{details?'Hide':'Show'}</Button>{details?<s-ordered-list><s-list-item>Install Shopify Flow and connect the Google Sheets connector.</s-list-item><s-list-item>Configure the Order created classification and scheduled export workflows using the installation runbook.</s-list-item><s-list-item>Test an export, verify its matching receipt and retry behavior before processing live orders.</s-list-item></s-ordered-list>:null}</s-section></s-stack></s-section><s-section heading="Recover campaign"><s-stack gap="base"><s-paragraph>Recover an existing app-owned Shopify collection if its campaign index could not be saved. Ordinary collections cannot be recovered.</s-paragraph><ErrorBanner error={task.error}/><Field label="Shopify collection ID" value={collection} onChange={setCollection}/><Button disabled={!collection.trim()} busy={task.busy} onClick={recover}>Recover campaign</Button></s-stack></s-section></s-stack></s-page>;
}

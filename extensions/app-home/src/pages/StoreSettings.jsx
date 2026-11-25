import {useState,useEffect,useRef} from 'preact/hooks';
import * as v from '../../../../shared/models/store-v2.mjs';
import {admin,format} from '../../../../shared/models/shopify.mjs';
import {DEFAULT_FIELDS,CHECKOUT_FIELDS,PAYMENT_PROVIDERS,PAYMENT_DAYS,generalValues,checkoutValues,sameValues,validateGeneral,paymentLabel,setupLabel} from '../../../../shared/models/settings-view.mjs';
import {dateInRange} from '../ui/presentation.mjs';
import {Button,Select,Check,Row,ErrorBanner,Loading,LocalTable,useTask,useReadList,usePagedList,toast,ResponsiveGrid} from '../ui/Native.jsx';
export function AnalyticsV2(){
 const list=usePagedList(after=>v.listOrders(after,admin),'store-orders:'),[from,setFrom]=useState(''),[to,setTo]=useState('');const invalid=from&&to&&from>to;
 const orders=invalid?[]:list.rows.filter(o=>!o.test&&!o.cancelledAt&&dateInRange(o.createdAt,from,to));
 const currencies=[...new Set(orders.map(o=>v.financials(o).currency))];
 const total=(currency,key)=>orders.filter(o=>v.financials(o).currency===currency).reduce((n,o)=>n+v.financials(o)[key],0);
 const statuses=v.STATES.map(status=>({key:status,cells:[status,orders.filter(o=>v.orderStatus(o)===status).length]}));
 return <s-page heading="Analytics" inlineSize="large"><Button slot="secondary-actions" busy={list.loading} onClick={list.reload}>Refresh</Button><ErrorBanner error={list.error}/><s-section><ResponsiveGrid columns="repeat(2, minmax(0,1fr))"><s-date-field label="From date" value={from} onChange={e=>setFrom(e.currentTarget.value)}/><s-date-field label="To date" value={to} onChange={e=>setTo(e.currentTarget.value)}/></ResponsiveGrid><s-text color="subdued">{list.page?.hasNextPage?'Partial report · '+list.rows.length+' orders loaded':list.rows.length+' orders loaded'}</s-text>{list.page?.hasNextPage?<Button busy={list.loading} onClick={list.more}>Load more</Button>:null}</s-section>{invalid?<s-banner tone="critical">Select a valid date range.</s-banner>:list.loading&&!list.loaded?<Loading/>:<><s-section heading="Overview"><ResponsiveGrid columns="repeat(2,minmax(0,1fr))"><s-box><s-text color="subdued">Orders</s-text><s-heading>{orders.length}</s-heading></s-box><s-box><s-text color="subdued">Advance received / confirmed</s-text><s-heading>{orders.filter(o=>v.financials(o).verified).length}</s-heading></s-box>{currencies.map(currency=><s-box key={currency}><s-stack gap="small"><s-text color="subdued">Preorder sales ({currency})</s-text><s-heading>{format(total(currency,'total'),currency)}</s-heading><Row label="Received">{format(total(currency,'received'),currency)}</Row><Row label="Outstanding">{format(total(currency,'outstanding'),currency)}</Row></s-stack></s-box>)}</ResponsiveGrid></s-section><LocalTable label="Orders by status" columns={['Status',{label:'Orders',format:'numeric'}]} rows={statuses} empty="No orders"/></>}</s-page>;
}

const loadSettings=()=>v.settings();
const loadReadiness=()=>v.checkoutReadiness();
const loadPublications=()=>v.publications();
const nativePayments='shopify:admin/settings/payments';
const nativeNotifications='shopify:admin/settings/notifications';
const flow='shopify:admin/apps/flow';
function SettingsTitle({children}){return <s-box paddingBlock="small"><s-heading fontSize="large-200">{children}</s-heading></s-box>;}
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
function ExportOverview(){return <s-section heading="Export" subheading="Send selected preorders to Google Sheets."><Button slot="secondary-actions" href="/settings/export">Manage</Button><s-stack gap="base"><SummaryRow label="Export destination" value="Google Sheets"/><s-divider/><SummaryRow label="Automation" description="Connection and execution are managed in Shopify Flow."><s-text color="subdued">Managed in Flow</s-text></SummaryRow></s-stack></s-section>;}
function NotificationsSection(){return <s-section heading="Notifications" subheading="Manage order confirmations and payment messages using Shopify's notification settings."><Button slot="secondary-actions" href={nativeNotifications}>Manage</Button><SummaryRow label="Customer notifications" value="Managed by Shopify"/></s-section>;}
export function SettingsV2(){
 const res=useReadList(loadSettings,'store-settings');
 return <s-page heading="Settings" inlineSize="small"><SettingsTitle>Preorder settings</SettingsTitle><s-stack gap="large"><GeneralContent resource={res}/><PaymentOverview resource={res}/><OrderProcessingSection/><ExportOverview/><NotificationsSection/></s-stack></s-page>;
}
export function GeneralV2(){
 const res=useReadList(loadSettings,'store-settings');
 return <s-page heading="General" inlineSize="small"><s-link slot="breadcrumb-actions" href="/settings">Settings</s-link><SettingsTitle>General</SettingsTitle><GeneralContent resource={res}/></s-page>;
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
 return <s-page heading="Payments" inlineSize="small"><s-link slot="breadcrumb-actions" href="/settings">Settings</s-link><SettingsTitle>Payments</SettingsTitle>
 <s-stack gap="large"><s-section heading="Payment providers" subheading="Choose a supported Shopify provider for deferred preorder payments.">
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
 const [details,setDetails]=useState(false);
 return <s-page heading="Export" inlineSize="small"><s-link slot="breadcrumb-actions" href="/settings">Settings</s-link><SettingsTitle>Export</SettingsTitle><s-stack gap="large"><s-section heading="Google Sheets" subheading="Export selected preorder line items to your connected spreadsheet."><Button slot="secondary-actions" href={flow}>Manage in Shopify Flow</Button><s-stack gap="base"><SummaryRow label="Destination" value="Google Sheets"/><s-divider/><SummaryRow label="Connection" description="Manage the spreadsheet and automation in Shopify Flow." value="Managed in Flow"/></s-stack></s-section><s-section heading="Order export" subheading="Export is independent of the preorder's processing status."><Button slot="secondary-actions" href="/">View preorders</Button><s-stack gap="base"><SummaryRow label="Selection" description="Choose orders in the Preorders list, then select Export." value="Manual selection"/><s-divider/><SummaryRow label="Confirmation" description="The app displays Exported only after Flow records a matching successful receipt." value="Automatic receipt"/><s-divider/><s-section heading="Setup instructions" subheading="For the administrator configuring the Shopify Flow workflows."><Button slot="secondary-actions" onClick={()=>setDetails(x=>!x)}>{details?'Hide':'Show'}</Button>{details?<s-ordered-list><s-list-item>Install Shopify Flow and connect the Google Sheets connector.</s-list-item><s-list-item>Configure the Order created classification and scheduled export workflows using the installation runbook.</s-list-item><s-list-item>Test an export, verify its matching receipt and retry behavior before processing live orders.</s-list-item></s-ordered-list>:null}</s-section></s-stack></s-section></s-stack></s-page>;
}

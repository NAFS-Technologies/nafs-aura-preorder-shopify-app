import {t} from '../ui/i18n.mjs';
import {useState,useEffect,useRef} from 'preact/hooks';
import * as v from '../../../../shared/models/store-v2.mjs';
import {getStorefrontBlockStatus,getStorefrontCatalogStatus,getStorefrontContext} from '../../../../shared/models/storefront-status.mjs';
import {DEFAULT_FIELDS,CHECKOUT_FIELDS,PAYMENT_PROVIDERS,PAYMENT_DAYS,generalValues,checkoutValues,sameValues,validateGeneral,paymentLabel,setupLabel} from '../../../../shared/models/settings-view.mjs';
import {Button,Select,Check,ErrorBanner,useTask,useReadList,toast,ResponsiveGrid,NavRows,Field,Empty,Search} from '../ui/Native.jsx';
import {useLocation} from 'preact-iso';
import {normalized} from '../ui/presentation.mjs';
import {PreorderCod} from './PreorderCod.jsx';
import {FulfillmentAccess} from './OrderFulfillmentActions.jsx';
const loadSettings=()=>v.settings();
const loadReadiness=()=>v.checkoutReadiness();
const loadPublications=()=>v.publications();
const nativePayments='shopify:admin/settings/payments';
const nativeNotifications='shopify:admin/settings/notifications';
const flow='shopify:admin/apps/flow';
function SettingsEditors({editors}){
 const task=useTask(),[active,setActive]=useState('');
 const open=key=>task.run(async()=>{
  if(!shopify.intents?.invoke)throw Error(t('settings.shopifySettingsEditor'));
  setActive(key);
  try{
   const activity=await shopify.intents.invoke('edit:settings/'+key);
   const result=await activity.complete;
   if(result?.code==='error')throw Error(result.message||'Shopify couldn’t open the settings editor.');
  }finally{setActive('');}
 });
 return <s-stack gap="small">
  <ErrorBanner error={task.error}/>
  <s-stack direction="inline" gap="small">
   {editors.map(([key,label])=><Button key={key} busy={task.busy&&active===key} disabled={task.busy} onClick={()=>open(key)}>{label}</Button>)}
  </s-stack>
 </s-stack>;
}
function SummaryRow({label,description='',value='',children=null}){
 return <ResponsiveGrid columns="1fr 1fr" breakpoint={360} gap="small">
  <s-stack gap="small-200"><s-text type="strong">{label}</s-text>{description?<s-text color="subdued">{description}</s-text>:null}</s-stack>
  <s-box>{children||<s-text>{value}</s-text>}</s-box>
 </ResponsiveGrid>;
}
function ReadState({resource,label='Loading settings'}){return resource.loading&&!resource.data?<s-stack direction="inline" gap="small" alignItems="center"><s-spinner accessibilityLabel={label}/><s-text color="subdued">Loading…</s-text></s-stack>:resource.error?<s-stack gap="small"><ErrorBanner error={resource.error}/><Button onClick={resource.reload}>Try again</Button></s-stack>:null;}
function DefaultsSection({resource,onEdit}){
 const data=resource.data;
 return <s-section heading="Preorder defaults" subheading={t('settings.advanceBalanceTerms')}>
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
 return <s-modal ref={modal} heading={title} onAfterHide={onClose}><s-form onSubmit={submitEvent}><s-stack gap="base"><ErrorBanner error={task.error}/>{children}</s-stack></s-form><Button slot="primary-action" primary busy={task.busy} disabled={disabled} onClick={()=>submit()}>{saveLabel}</Button><Button slot="secondary-actions" disabled={task.busy} onClick={close}>Cancel</Button></s-modal>;
}
function GeneralEdit({initial,onClose,onSaved}){
 const [snapshot]=useState(()=>({...initial})),[values,setValues]=useState(()=>generalValues(snapshot)),[attempted,setAttempted]=useState(false),task=useTask();
 const errors=validateGeneral(values),dirty=!sameValues(values,generalValues(snapshot),DEFAULT_FIELDS);
 const save=async()=>{setAttempted(true);if(Object.keys(errors).length)throw Error('Review the highlighted fields.');const next=await v.saveSettingsGroup('general',values,snapshot);onSaved(next);toast('Preorder defaults saved');};
 return <SettingsModal title="Edit preorder defaults" task={task} onClose={onClose} onSave={save} disabled={!dirty}>
 <s-stack gap="base"><s-number-field label="Advance payment" name="defaultRate" min={1} max={99} step={1} suffix="%" required value={values.defaultRate} error={attempted?errors.defaultRate:undefined} onInput={e=>setValues(old=>({...old,defaultRate:e.currentTarget.value}))}/><Select label="Remaining balance due after checkout" name="dueInDays" value={values.dueInDays} onChange={x=>setValues(old=>({...old,dueInDays:x}))} options={PAYMENT_DAYS.map(n=>({value:String(n),label:n+' days'}))}/><s-text color="subdued">{t('settings.existingOrdersKeep')}</s-text></s-stack>
 </SettingsModal>;
}
function GeneralContent({resource}){
 const [edit,setEdit]=useState(false);
 return <><DefaultsSection resource={resource} onEdit={()=>setEdit(true)}/>{edit&&resource.data?<GeneralEdit initial={resource.data} onClose={()=>setEdit(false)} onSaved={()=>resource.reload()}/>:null}</>;
}
function PaymentSummary({resource}){
 const s=resource.data;
 return <s-section heading="Payments" subheading={t('settings.howCustomersPay')}><Button slot="secondary-actions" href="/settings/payments">Manage</Button>{s?<s-stack gap="base"><SummaryRow label="Payment provider" value={paymentLabel(s.provider)}/><s-divider/><SummaryRow label="Sales channel" value={s.publicationId?'Online Store selected':'Not selected'}/><s-divider/><SummaryRow label="Checkout approval" description={t('settings.savedMerchantVerification')}><s-badge tone={s.approved?'success':'neutral'}>{s.approved?'Approval recorded':'Not approved'}</s-badge></SummaryRow></s-stack>:<ReadState resource={resource} label="Loading payment settings"/>}</s-section>;
}
function OrderProcessingSection(){return <s-section heading="Order processing" subheading={t('settings.preordersProgressSeparately')}><Button slot="secondary-actions" href="/">View preorders</Button><s-stack gap="base"><SummaryRow label="Advance received" description={t('settings.shopifyPaymentConfirmation')} value="Request confirmed"/><s-divider/><SummaryRow label="Order progress" description={t('settings.operatorsUpdateStatus')} value="Manual"/><s-divider/><s-text color="subdued">{t('settings.pendingRequestConfirmed')}</s-text></s-stack></s-section>;}
function NotificationsSection(){
 return <s-section heading="Notification preferences">
  <s-stack gap="base">
   <SettingsEditors editors={[
    ['NotificationsSenderEmail','Edit sender email'],
    ['NotificationsStaff','Edit staff notifications']
   ]}/>
   <s-divider/>
   <SummaryRow label="Customer notification templates" description={t('settings.shopifySettingsEditorRequired')}>
    <s-link href={nativeNotifications}>Open notification templates in Shopify</s-link>
   </SummaryRow>
  </s-stack>
 </s-section>;
}
const settingsLinks=[
 {title:'Order processing',description:'Preorder progress and fulfillment handoff',href:'/settings/order-processing',icon:'order'},
 {title:'Notifications',description:'Customer messages and payment reminders',href:'/settings/notifications',icon:'notification'},
 {title:'Storefront',description:'Sales channel, theme and customer account blocks',href:'/settings/storefront',icon:'store'}
];
const automationLinks=[
 {title:'Acceptance checks',description:'Store-scoped capability checks and real checkout evidence',href:'/settings/acceptance',icon:'check-circle'},
 {title:'Local payments',description:'Manual checkout setup and external receipt verification',href:'/settings/local-payments',icon:'payment'},
 {title:'Automations',description:'Order classification, campaign closure and Shopify Flow',href:'/settings/automations',icon:'automation'},
 {title:'Google Sheets export',description:'Export setup, receipts and campaign recovery',href:'/settings/export',icon:'export'}
];
const directory=[
 {title:'General',description:'Default advance payment percentage and remaining balance deadline',href:'/settings/general',icon:'settings'},
 {title:'Payments',description:'Checkout verification, provider, currency and sales channel',href:'/settings/payments',icon:'payment'},
 ...settingsLinks,...automationLinks
];
const settingsNav=[{title:'Overview',href:'/settings',icon:'home'},...directory];

function SettingsNavigation(){
 const loc=useLocation(),[search,setSearch]=useState('');
 const terms=normalized(search).split(/\s+/).filter(Boolean);
 const results=directory.filter(({title,description})=>terms.every(term=>normalized(title+' '+description).includes(term)));
 return <s-stack gap="small">
  <s-section padding="none" accessibilityLabel="Settings navigation">
   <s-box padding="base">
    <Search label="Search settings" value={search} onChange={setSearch}/>
   </s-box>
   {terms.length?results.length?<NavRows items={results} currentHref={loc.path}/>:
    <Empty title="No settings found"><Button onClick={()=>setSearch('')}>Clear search</Button></Empty>:
    <>
     <s-box display="@container (inline-size > 720px) auto, none">
      <NavRows items={settingsNav.map(({title,href,icon})=>({title,href,icon}))} currentHref={loc.path}/>
     </s-box>
     <s-box padding="base" paddingBlockStart="none" display="@container (inline-size > 720px) none, auto">
      <Select label="Settings section" value={loc.path} onChange={path=>loc.route(path)}
       options={settingsNav.map(({title,href})=>({label:title,value:href}))}/>
     </s-box>
    </>}
  </s-section>
 </s-stack>;
}

function SettingsPage({title,children}){
 return <s-page heading={title} inlineSize="base">
  {title!=='Settings'?<s-link slot="breadcrumb-actions" href="/settings">Settings</s-link>:null}
  <ResponsiveGrid columns="1fr 3fr" breakpoint={720}>
   <SettingsNavigation/>
   <s-stack gap="base">{children}</s-stack>
  </ResponsiveGrid>
 </s-page>;
}

export function SettingsV2(){
 const settings=useReadList(loadSettings,'store-settings');
 return <SettingsPage title="Settings">
  <GeneralContent resource={settings}/>
  <PaymentSummary resource={settings}/>
 </SettingsPage>;
}
export function OrderProcessingV2(){
 return <SettingsPage title="Order processing">
  <OrderProcessingSection/>
  <s-section heading="Preorder fulfillment" subheading={t('settings.fulfillPaidFully')}>
   <FulfillmentAccess/>
  </s-section>
  <s-section heading="Store order processing">
   <s-stack gap="base">
    <s-paragraph>{t('settings.changeStoreWide')}</s-paragraph>
    <SettingsEditors editors={[[ 'OrderProcessing','Edit store order processing' ]]}/>
   </s-stack>
  </s-section>
 </SettingsPage>;
}
export function NotificationsV2(){
 return <SettingsPage title="Notifications">
  <NotificationsSection/>
  <s-section heading="Payment reminders">
   <s-stack gap="base">
    <s-paragraph>{t('settings.sendOneTime')}</s-paragraph>
    <s-stack direction="inline" gap="small">
     <Button href="/">Find a preorder</Button>
     <Button variant="tertiary" href="/settings/automations">View automation setup</Button>
    </s-stack>
   </s-stack>
  </s-section>
 </SettingsPage>;
}
export function StorefrontV2(){
 const readiness=useReadList(loadReadiness,'store-checkout-readiness');
 const context=useReadList(getStorefrontContext,'storefront-context');
 const placement=useReadList(()=>getStorefrontBlockStatus(shopify.app),'storefront-block-placement');
 const publicationId=readiness.data?.settings.publicationId||'';
 const catalog=useReadList(()=>publicationId?getStorefrontCatalogStatus(publicationId):null,'storefront-catalog:'+publicationId);
 const refresh=()=>{readiness.reload();context.reload();placement.reload();catalog.reload();};
 const themeStatus=placement.error?null:placement.data?.themeStatus;
 const progressStatus=placement.error?null:placement.data?.progressStatus;
 const accountVersion=context.error?null:context.data?.accountVersion;
 const addThemeBlock=themeStatus==='available'&&!context.error&&context.data?.addThemeBlock;
 const catalogStatus={published:'Published to the Online Store',unpublished:'Unpublished',missing:'Waiting for the first product activation',review:'Collection setup needs review'}[catalog.data];
 const themeLabel={installed:'Active on the preorder template',review:'Check placement on the preorder template',available:'Ready to add',unavailable:'Unavailable'}[themeStatus];
 const progressLabel={installed:'Active on Order status',available:'Ready to add',unavailable:'Unavailable'}[progressStatus];
 return <SettingsPage title="Storefront">
  <s-section heading="Online Store">
   <Button slot="secondary-actions" busy={readiness.loading||context.loading||placement.loading||catalog.loading} onClick={refresh}>Refresh status</Button>
   <s-stack gap="base">
    <ReadState resource={readiness} label="Checking the Online Store sales channel"/>
    {readiness.data?<>
     <SummaryRow label="Sales channel" value={publicationId?'Online Store selected':'Choose a sales channel'}/>
     <SummaryRow label="Checkout readiness" value={readiness.data.reason}/>
    </>:null}
    <Button href="/settings/payments">Manage checkout setup</Button>
   </s-stack>
  </s-section>
  <s-section heading="Preorder catalog">
   <Button slot="secondary-actions" href="/products">Manage products</Button>
   <s-stack gap="base">
    <ReadState resource={context} label="Loading storefront details"/>
    {publicationId?<ReadState resource={catalog} label="Checking the preorder collection"/>:null}
    <SummaryRow label="Collection" value={catalog.error?'Could not check publication':catalogStatus||(publicationId?'Checking publication…':'Select Online Store in Payments')}/>
    {catalog.data==='published'&&!catalog.error&&!context.error&&context.data?.catalogUrl?<Button href={context.data.catalogUrl}>View storefront collection</Button>:null}
   </s-stack>
  </s-section>
  <s-section heading="Product page block">
   <Button slot="secondary-actions" href={addThemeBlock||context.data?.themeEditor||'shopify:admin/themes'}>{addThemeBlock?'Add block in theme editor':'Open theme editor'}</Button>
   <s-stack gap="base">
    <ReadState resource={placement} label={t('settings.checkingPublishedTheme')}/>
    {themeLabel?<SummaryRow label="Preorder information"><s-badge tone={themeStatus==='installed'?'success':themeStatus==='review'?'caution':'neutral'}>{themeLabel}</s-badge></SummaryRow>:null}
    <SummaryRow label="Product template" value="aura-preorder-v2"/>
    <s-paragraph>{t('settings.themeEditorCreate')}<s-text type="strong">Preorder information</s-text> under Apps and save.</s-paragraph>
   </s-stack>
  </s-section>
  <s-section heading="Customer account progress">
   <Button slot="secondary-actions" href={accountVersion==='CLASSIC'?'shopify:admin/settings/customer_accounts':'shopify:admin/settings/checkout'}>{accountVersion==='CLASSIC'?'Open customer account settings':'Open checkout settings'}</Button>
   <s-stack gap="base">
    {accountVersion?<SummaryRow label="Customer accounts" value={accountVersion==='NEW_CUSTOMER_ACCOUNTS'?'Customer accounts':'Legacy customer accounts'}/>:null}
    {progressLabel?<SummaryRow label="Preorder progress"><s-badge tone={progressStatus==='installed'?'success':'neutral'}>{progressLabel}</s-badge></SummaryRow>:null}
    {accountVersion==='CLASSIC'?<s-paragraph>{t('settings.switchCustomerAccounts')}</s-paragraph>:null}
    <s-paragraph>{t('settings.checkoutSettingsCustomize')}<s-text type="strong">Order status</s-text>, then add <s-text type="strong">Preorder progress</s-text> under Apps and save.</s-paragraph>
   </s-stack>
  </s-section>
  <s-section heading="Campaign availability">
   <Button slot="secondary-actions" href="/campaigns">Manage campaigns</Button>
   <s-paragraph>{t('settings.closingCampaignPauses')}</s-paragraph>
  </s-section>
 </SettingsPage>;
}
export function AutomationsV2(){
 return <SettingsPage title="Automations">
  <s-section heading="Shopify Flow" subheading={t('settings.configureWorkflowTriggers')}>
   <Button slot="secondary-actions" href={flow}>Open Shopify Flow</Button>
   <s-stack gap="base">
    <SummaryRow label="Order classification" value="Managed in Flow"/>
    <s-divider/><SummaryRow label="Export receipts" value="Managed in Flow"/>
    <s-divider/><SummaryRow label="Campaign closure" value="Requires configured workflow"/>
    <s-divider/><SummaryRow label="24-hour unpaid expiry" value="Not configured"/>
   </s-stack>
  </s-section>
  <s-section heading="Required tests">
   <s-unordered-list>
    <s-list-item>{t('settings.classifyOrdinaryPreorder')}</s-list-item>
    <s-list-item>{t('settings.excludePreordersReady')}</s-list-item>
    <s-list-item>Verify export receipt and retry behavior.</s-list-item>
    <s-list-item>{t('settings.confirmRemindersUnpaid')}</s-list-item>
   </s-unordered-list>
  </s-section>
 </SettingsPage>;
}
export function GeneralV2(){
 const res=useReadList(loadSettings,'store-settings');
 return <SettingsPage title="General"><GeneralContent resource={res}/></SettingsPage>;
}
function PaymentEdit({initial,onClose,onSaved}){
 const [snapshot]=useState(()=>({...initial})),[values,setValues]=useState(()=>checkoutValues(snapshot)),task=useTask(),publications=useReadList(loadPublications,'store-publications'),dirty=!sameValues(values,checkoutValues(snapshot),CHECKOUT_FIELDS);
 const options=[{value:'',label:'Select Online Store'},...(publications.data||[]).map(p=>({value:p.id,label:'Online Store'}))];
 if(values.publicationId&&!options.some(x=>x.value===values.publicationId))options.push({value:values.publicationId,label:'Previously selected publication'});
 const save=async()=>{await v.saveSettingsGroup('payments',values,snapshot);onSaved();toast('Payment settings saved');};
 return <SettingsModal title="Edit checkout settings" task={task} onClose={onClose} onSave={save} disabled={!dirty||publications.loading||!!publications.error}>
 <s-stack gap="base"><Select label="Payment provider" name="provider" value={values.provider} onChange={x=>setValues(old=>({...old,provider:x}))} options={PAYMENT_PROVIDERS}/><s-text color="subdued">{t('settings.eligibleProviderAlready')}</s-text><Select label="Sales channel" name="publicationId" value={values.publicationId} onChange={x=>setValues(old=>({...old,publicationId:x}))} options={options}/><ReadState resource={publications} label="Loading sales channels"/><s-text color="subdued">Changes reset checkout approval.</s-text></s-stack>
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
 <s-paragraph>{t('settings.confirmAfterTesting')}</s-paragraph>{ACCEPTANCE.map(([id,label])=><Check key={id} name={id} label={label} checked={!!checked[id]} onChange={x=>setChecked(old=>({...old,[id]:x}))}/>)}
 </SettingsModal>;
}
export function PaymentsV2(){
 const res=useReadList(loadSettings,'store-settings'),readiness=useReadList(loadReadiness,'store-checkout-readiness'),[modal,setModal]=useState(null),data=res.data,check=readiness.data,state=setupLabel(data||{},readiness.error||readiness.loading?null:check),busy=res.loading||readiness.loading;
 const refresh=()=>{res.reload();readiness.reload();};
 const afterSave=()=>refresh();
 return <SettingsPage title="Payments">
  <s-stack gap="large">
   <s-section heading="Checkout setup" subheading={t('settings.providerChannelPreorder')}>
    {data?<s-badge slot="supplemental" tone={data.provider&&data.publicationId?'neutral':'warning'}>{data.provider&&data.publicationId?'Selected':'Needs setup'}</s-badge>:null}
    <Button slot="secondary-actions" onClick={()=>setModal('payment')} disabled={!data||busy||!!res.error}>Edit</Button>
    <s-stack gap="base">
     <ReadState resource={res} label="Loading checkout settings"/>
     {data?<><SummaryRow label="Payment provider" value={paymentLabel(data.provider)}/>
      <s-divider/>
      <SummaryRow label="Sales channel" value={data.publicationId?'Online Store':'Not selected'}/></>:null}
     <s-link href={nativePayments}>{t('settings.activatePaymentProviders')}</s-link>
    </s-stack>
   </s-section>
   <s-section heading="Checkout verification" subheading={t('settings.reviewPaymentAccess')}>
    <s-badge slot="supplemental" tone={state.tone}>{state.label}</s-badge>
    <Button slot="secondary-actions" busy={readiness.loading} onClick={refresh}>Check again</Button>
    <s-stack gap="base">
     <ReadState resource={readiness} label="Checking checkout setup"/>
     {check?<><SummaryRow label="Shopify plan" value={check.plan}/><s-divider/><SummaryRow label="Store currency" value={check.currency}/><s-divider/><s-text color="subdued">{check.reason}</s-text>{!data?.approved&&check.configured&&!busy&&!readiness.error?<Button onClick={()=>setModal('approve')}>Verify checkout</Button>:null}</>:null}
     <s-banner tone="warning">{t('settings.deferredPreorderPayments')}</s-banner>
    </s-stack>
   </s-section>
   <PreorderCod/>
   <s-section heading="Store payment capture">
    <s-stack gap="base">
     <s-paragraph>{t('settings.changeShopifyCaptures')}</s-paragraph>
     <SettingsEditors editors={[[ 'PaymentCaptureMethod','Edit payment capture method' ]]}/>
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
 return <SettingsPage title="Google Sheets export"><s-stack gap="large"><s-section heading="Google Sheets" subheading={t('settings.exportSelectedPreorder')}><Button slot="secondary-actions" href={flow}>Manage in Shopify Flow</Button><s-stack gap="base"><SummaryRow label="Destination" value="Google Sheets"/><s-divider/><SummaryRow label="Connection" description={t('settings.spreadsheetAutomationShopify')} value="Managed in Flow"/></s-stack></s-section><s-section heading="Order export" subheading={t('settings.exportIndependentPreorder')}><Button slot="secondary-actions" href="/">View preorders</Button><s-stack gap="base"><SummaryRow label="Selection" description={t('settings.ordersPreordersList')} value="Manual selection"/><s-divider/><SummaryRow label="Confirmation" description={t('settings.appDisplaysExported')} value="Automatic receipt"/><s-divider/><s-section heading="Setup instructions" subheading={t('settings.administratorConfiguringShopify')}><Button slot="secondary-actions" onClick={()=>setDetails(x=>!x)}>{details?'Hide':'Show'}</Button>{details?<s-ordered-list><s-list-item>{t('settings.installShopifyFlow')}</s-list-item><s-list-item>{t('settings.configureOrderCreated')}</s-list-item><s-list-item>{t('settings.testExportVerify')}</s-list-item></s-ordered-list>:null}</s-section></s-stack></s-section><s-section heading="Recover campaign"><s-stack gap="base"><s-paragraph>{t('settings.recoverExistingApp')}</s-paragraph><ErrorBanner error={task.error}/><Field label="Shopify collection ID" value={collection} onChange={setCollection}/><Button disabled={!collection.trim()} busy={task.busy} onClick={recover}>Recover campaign</Button></s-stack></s-section></s-stack></SettingsPage>;
}

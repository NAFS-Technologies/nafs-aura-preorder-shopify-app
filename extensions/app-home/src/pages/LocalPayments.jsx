import {useState} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {getOrder,productConfig} from '../../../../shared/models/store-v2.mjs';
import {format} from '../../../../shared/models/shopify.mjs';
import {localLedger,ledgerTotals,LOCAL_METHODS} from '../../../../shared/models/local-ledger.mjs';
import {localPaymentSettings,saveLocalPaymentSettings,setProductPaymentMode,prepareLocalEnrollment,enrollLocalOrder,recordLocalPayment,extendPaymentDeadline,reconcileLocalPayment} from '../../../../shared/models/local-payments.mjs';
import {Button,Field,Area,Select,Check,Row,ErrorBanner,Loading,useTask,useReadList,formatDate} from '../ui/Native.jsx';

function SettingsEditor({initial,reload}){
 const [values,setValues]=useState({...initial,confirmed:false}),task=useTask();
 const set=(k,v)=>setValues(s=>({...s,[k]:v}));
 return <s-stack gap="base"><ErrorBanner error={task.error}/>
  <s-paragraph>Local payment preorders use an ordinary checkout with the full order total. Customers transfer the agreed advance using your manual payment instructions. Staff verify transfers in Aura; Shopify remains unpaid until the full balance is recorded in Shopify.</s-paragraph>
  <Check label="Enable local payment workflow" checked={values.enabled} onChange={v=>set('enabled',v)}/>
  <Field label="Advance deadline in hours" value={values.deadlineHours} onChange={v=>set('deadlineHours',v)}/>
  <Area label="Staff payment instructions" value={values.instructions} onChange={v=>set('instructions',v)}/>
  <s-link href="shopify:admin/settings/payments">Configure customer-facing manual payment instructions in Shopify</s-link>
  <Check label="I tested ordinary checkout, the manual method, mixed-cart handling, and the exact instructions shown to customers" checked={values.confirmed} onChange={v=>set('confirmed',v)}/>
  <Button primary busy={task.busy} onClick={()=>task.run(async()=>{await saveLocalPaymentSettings(values,initial);reload();})}>Save local payment setup</Button>
 </s-stack>;
}
export function LocalPaymentSettingsV2(){
 const res=useReadList(()=>localPaymentSettings(),'local-payment-settings');
 return <s-page heading="Local payment setup"><s-link slot="breadcrumb-actions" href="/settings/payments">Payments</s-link><ErrorBanner error={res.error}/><s-section heading="bKash, Nagad, bank and cash receipts">{res.data?<SettingsEditor key={JSON.stringify(res.data)} initial={res.data} reload={res.reload}/>:<Loading/>}</s-section></s-page>;
}
export function LocalProductMode({product,reload}){
 const task=useTask(),mode=productConfig(product)?.paymentMode||'native';
 return <s-section heading="Payment mode"><s-stack gap="base"><ErrorBanner error={task.error}/><s-text>{mode==='manual'?'Ordinary checkout with local receipt reconciliation':'Native preorder selling plan'}</s-text><s-text color="subdued">Change mode only while the product is draft and has no selling plans. Customer checkout shows the full total for local payment orders.</s-text><Button disabled={product.status!=='DRAFT'} busy={task.busy} onClick={()=>task.run(async()=>{await setProductPaymentMode(product.id,mode==='manual'?'native':'manual');reload();})}>Use {mode==='manual'?'native preorder':'local payment'} mode</Button><s-link href="/settings/local-payments">Local payment setup</s-link></s-stack></s-section>;
}
export function EnrollLocalPayment(){
 const [id,setId]=useState(''),[preview,setPreview]=useState(null),[confirmed,setConfirmed]=useState(false),[note,setNote]=useState(''),task=useTask(),loc=useLocation();
 const clear=value=>{setId(value);setPreview(null);setConfirmed(false);setNote('');};
 return <s-section heading="Enroll an unpaid local preorder"><s-stack gap="base"><ErrorBanner error={task.error}/><Field label="Shopify order ID" value={id} onChange={clear} disabled={task.busy}/><s-text color="subdued">All active lines must be dedicated local-payment preorders. Enrollment does not collect money or change Shopify’s payment status.</s-text>
  <Button busy={task.busy} disabled={!id.trim()} onClick={()=>task.run(async()=>{setPreview(null);setConfirmed(false);setPreview(await prepareLocalEnrollment(id.trim().replace(/^(\d+)$/,'gid://shopify/Order/$1')));})}>Review proposed terms</Button>
  {preview?<s-stack gap="base">
   <s-heading>{preview.name+' · '+(preview.existing?'Existing ledger':'Proposed enrollment')}</s-heading>
   <Row label="Full order total">{format(preview.orderTotal,preview.currency)}</Row><Row label="Advance to confirm">{format(preview.requiredAdvance,preview.currency)}{preview.rate?' ('+preview.rate+'%)':''}</Row><Row label="Advance deadline">{formatDate(preview.dueAt)}</Row>
   <s-banner tone="info">{preview.existing?'This ledger already exists. Completing enrollment repairs its managed tags without replacing recorded terms or receipts.':'These proposed terms come from current product and store settings. Verify the actual customer agreement; they are not an immutable checkout snapshot.'}</s-banner>
   {!preview.existing?<Area label="Customer agreement confirmation" value={note} onChange={setNote} required details="Explain how you verified the agreed advance and deadline. Avoid customer contact details."/>:null}
   <Check label={preview.existing?'I checked that this existing ledger belongs to the displayed order':'I verified the ordinary manual payment method and the customer’s agreement to this advance and deadline'} checked={confirmed} onChange={setConfirmed}/>
   <Button primary busy={task.busy} disabled={!confirmed||!preview.existing&&note.trim().length<10} onClick={()=>task.run(async()=>{await enrollLocalOrder(preview.orderId,{revision:preview.revision,confirmed,note});loc.route('/payments/'+preview.orderId.split('/').at(-1));})}>{preview.existing?'Complete enrollment':'Confirm enrollment'}</Button>
  </s-stack>:null}
 </s-stack></s-section>;
}
export function LocalPaymentEditor({order,reload}){
 const ledger=localLedger(order),totals=ledgerTotals(ledger),task=useTask(),[form,setForm]=useState({id:crypto.randomUUID(),kind:'receipt',method:'bkash',amount:'',reference:'',note:'',receiptId:'',confirmed:false}),[dueAt,setDueAt]=useState(''),[reason,setReason]=useState(''),[same,setSame]=useState(false);
 const change=(key,value)=>setForm(x=>({...x,[key]:value}));
 const mutate=fn=>task.run(async()=>{await fn();reload();});
 return <s-stack gap="base"><ErrorBanner error={task.error}/>
  <s-section heading="Merchant receipt ledger"><s-stack gap="base">
   <s-banner tone="info">These are staff-verified external transfers. Recording a receipt or refund here does not move money or update Shopify’s financial status.</s-banner>
   <Row label="Required advance">{format(ledger.requiredAdvance,ledger.currency)}</Row><Row label="Local receipts less refunds">{format(totals.net,ledger.currency)}</Row><Row label="Local balance remaining">{format(totals.outstanding,ledger.currency)}</Row><Row label="Advance deadline">{formatDate(ledger.dueAt)}</Row>
   <s-text>Shopify payment status: {order.displayFinancialStatus}</s-text>
   {ledger.entries.map(e=><s-box key={e.id} padding="small" border="base"><s-text>{e.kind} · {format(e.amount,ledger.currency)} · {e.method} · {e.reference} · {formatDate(e.at)}</s-text><s-paragraph>{e.note}</s-paragraph></s-box>)}
  </s-stack></s-section>
  {!ledger.reconciliation?<s-section heading="Record a verified transfer"><s-stack gap="base">
   <Select label="Transfer type" value={form.kind} onChange={v=>change('kind',v)} options={[{value:'receipt',label:'Payment received'},{value:'refund',label:'Refund already sent'}]}/>
   <Select label="Method" value={form.method} onChange={v=>change('method',v)} options={LOCAL_METHODS}/>
   {form.kind==='refund'?<Select label="Original receipt" value={form.receiptId} onChange={v=>change('receiptId',v)} options={[{value:'',label:'Choose receipt'},...ledger.entries.filter(e=>e.kind==='receipt').map(e=>({value:e.id,label:e.reference+' · '+format(e.amount,ledger.currency)}))]}/>:null}
   <Field label={'Amount ('+ledger.currency+')'} value={form.amount} onChange={v=>change('amount',v)}/><Field label="Transfer reference" value={form.reference} onChange={v=>change('reference',v)}/><Area label="Verification note" value={form.note} onChange={v=>change('note',v)}/>
   <Check label="I verified this transfer in the payment provider or bank records" checked={form.confirmed} onChange={v=>change('confirmed',v)}/>
   <Button primary busy={task.busy} disabled={!form.confirmed} onClick={()=>mutate(()=>recordLocalPayment(order.id,ledger.revision,form))}>Record transfer</Button>
  </s-stack></s-section>:<s-banner tone="success">Linked to Shopify’s manual payment on {formatDate(ledger.reconciliation.at)}. Subsequent payments and refunds are managed in Shopify.</s-banner>}
  {totals.advanceRemaining>0?<s-section heading="Extend advance deadline"><s-stack gap="base"><Field label="New deadline (ISO date and timezone)" value={dueAt} onChange={setDueAt}/><Area label="Reason for extension" value={reason} onChange={setReason}/><Button busy={task.busy} onClick={()=>mutate(()=>extendPaymentDeadline(order.id,ledger.revision,dueAt,reason))}>Extend deadline</Button></s-stack></s-section>:null}
  {!ledger.reconciliation&&totals.outstanding===0?<s-section heading="Reconcile with Shopify"><s-stack gap="base"><s-paragraph>After confirming the full total was received, record that full manual payment in Shopify, then link it to this ledger. A partial local advance must remain unpaid in Shopify on a standard plan.</s-paragraph><s-link href={'shopify:admin/orders/'+order.id.split('/').at(-1)}>Open Shopify order</s-link><Check label="The Shopify manual payment represents these exact receipts, with no additional charge" checked={same} onChange={setSame}/><Button disabled={!same} busy={task.busy} onClick={()=>mutate(()=>reconcileLocalPayment(order.id,ledger.revision,same))}>Reconcile matching payment</Button></s-stack></s-section>:null}
 </s-stack>;
}
export function LocalPaymentV2({id}){
 const res=useReadList(()=>getOrder('gid://shopify/Order/'+id),'local-payment:'+id);
 return <s-page heading={res.data?.name+' · local payments'}><s-link slot="breadcrumb-actions" href="/payments">Payment worklist</s-link><ErrorBanner error={res.error}/>{res.data?.localLedger?<LocalPaymentEditor key={res.data.localLedger.compareDigest} order={res.data} reload={res.reload}/>:res.loading?<Loading/>:<s-section>This order has no local payment ledger.</s-section>}</s-page>;
}

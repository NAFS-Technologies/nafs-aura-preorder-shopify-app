import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useEffect,useRef,useState} from 'preact/hooks';
import {readCustomerProgress} from '../../../shared/models/customer-progress.mjs';
import {customerOrder,requestCancellation,readCustomerRequest,readCustomerResponse,requestPending} from '../../../shared/models/customer-requests.mjs';
export default async()=>{render(<Extension/>,document.body);};
const date=value=>new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const arrival=value=>new Date(value+'T12:00:00Z').toLocaleDateString(undefined,{dateStyle:'medium',timeZone:'UTC'});
const money=value=>value?new Intl.NumberFormat(undefined,{style:'currency',currency:value.currencyCode}).format(Number(value.amount)):'Unavailable';
function Extension(){
 const order=shopify.order.value,entries=shopify.appMetafields.value||[],authenticated=shopify.authenticationState.value==='fully_authenticated';
 const entry=entries.find(x=>x.target.type==='order'&&String(x.target.id).split('/').pop()===order?.id?.split('/').pop()&&x.metafield.key==='preorder_progress');
 const progress=readCustomerProgress(entry?.metafield);
 const [snapshot,setDetails]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[reason,setReason]=useState(''),[saved,setSaved]=useState(false),lock=useRef(false);
 useEffect(()=>{let live=true;setDetails(null);setError('');setSaved(false);if(authenticated&&order?.id&&progress)customerOrder(order.id).then(x=>{if(live)setDetails(x);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Order details are unavailable. Refresh or contact the store.');});return()=>{live=false;};},[order?.id,authenticated,!!progress]);
 const details=authenticated&&snapshot?.id===order?.id?snapshot:null;
 const request=readCustomerRequest(details?.request),response=readCustomerResponse(details?.response),pending=requestPending(request,response),payment=details?.paymentInformation;
 const canRequest=details&&!order?.cancelledAt&&!details.cancelledAt&&!pending&&!saved&&(!details.request||!!request);
 const refresh=async()=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{setDetails(await customerOrder(order.id));}catch(e){setError(e instanceof Error?e.message:'Order details are unavailable. Refresh or contact the store.');}finally{lock.current=false;setBusy(false);}};
 const submit=async()=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{if(shopify.authenticationState.value!=='fully_authenticated'){await shopify.requireLogin();return;}await requestCancellation(order.id,reason,details.request?.compareDigest??null);setSaved(true);setReason('');try{setDetails(await customerOrder(order.id));}catch{setError('Request saved. Refresh to see its latest status.');}}catch(e){setError(e instanceof Error?e.message:'Order details are unavailable. Refresh or contact the store.');}finally{lock.current=false;setBusy(false);}};
 if(!order||!progress)return null;
 return <s-box padding="base" border="base" borderRadius="base"><s-stack gap="base">
  <s-heading>Preorder progress</s-heading><s-text type="strong">{order.cancelledAt?'Cancelled':progress.label}</s-text>
  <s-text color="subdued">Last merchant update: {date(progress.updatedAt)}</s-text>
  {!order.cancelledAt?<>{progress.expectedArrival?<s-text>Expected arrival at the store: {arrival(progress.expectedArrival)}</s-text>:null}{progress.delayNote?<s-banner tone="warning" heading="Arrival update">{progress.delayNote}</s-banner>:null}{progress.message?<s-paragraph>{progress.message}</s-paragraph>:null}</>:null}
  {progress.history?.length?<s-details><s-summary>Update history</s-summary><s-stack gap="base">{[...progress.history].reverse().map((h,i)=><s-box key={i}><s-stack gap="small"><s-text type="strong">{h.label} · {date(h.at)}</s-text>{h.message?<s-paragraph>{h.message}</s-paragraph>:null}{h.expectedArrival?<s-text>Estimated arrival: {arrival(h.expectedArrival)}</s-text>:null}{h.delayNote?<s-paragraph>{h.delayNote}</s-paragraph>:null}</s-stack></s-box>)}</s-stack></s-details>:null}
  {progress.originalTerms?.plans?.length?<s-details><s-summary>Checkout plan terms</s-summary><s-stack gap="small">{progress.originalTerms.plans.map(p=><s-text key={p}>{p}</s-text>)}<s-text color="subdued">Copied from this order on {date(progress.originalTerms.recordedAt)}.</s-text></s-stack></s-details>:null}
  {payment?<s-stack gap="small"><s-heading>Shopify payment record</s-heading><s-text>Paid before refunds: {money(payment.totalPaidAmount)}</s-text><s-text>Outstanding: {money(payment.totalOutstandingAmount)}</s-text><s-text color="subdued">Manual payments awaiting reconciliation may not appear here. See your order details for refunds and shipping information.</s-text></s-stack>:<s-text>See your Shopify order details for payment and shipping information.</s-text>}
  {error?<s-banner tone="critical">{error}</s-banner>:null}
  {!authenticated?<s-button onClick={()=>shopify.requireLogin()}>Sign in for request options</s-button>:<>
   {details?<><s-heading>Cancellation requests</s-heading>{request?<><s-text>{pending?'Request awaiting merchant review':response?.outcome==='declined'?'Request declined':'Request reviewed'}</s-text>{response?.requestId===request.id?<s-paragraph>{response.message}</s-paragraph>:null}</>:null}
    {saved?<s-text>Cancellation request saved. The order remains active until the merchant cancels it.</s-text>:null}
    {canRequest?<s-stack gap="small"><s-text-area label="Reason for cancellation" value={reason} maxLength={800} onInput={e=>setReason(e.currentTarget['value'])}/><s-text>Do not include card numbers or payment references. This sends a request for merchant review. It does not cancel or refund your order.</s-text><s-button loading={busy} disabled={busy||!reason.trim()} onClick={submit}>Request cancellation</s-button></s-stack>:null}
   </>:null}<s-button loading={busy} disabled={busy} onClick={refresh}>Refresh request status</s-button>
  </>}
  <s-text color="subdued">For help, use the store’s contact details in your order confirmation.</s-text>
  {shopify.shop.storefrontUrl?<s-link href={shopify.shop.storefrontUrl}>Visit store</s-link>:null}
 </s-stack></s-box>;
}

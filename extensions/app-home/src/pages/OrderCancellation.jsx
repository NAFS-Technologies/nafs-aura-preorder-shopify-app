import {t} from '../ui/i18n.mjs';
import {useState} from 'preact/hooks';
import {cancellationReasons,cancelPreorder,isCancellationCandidate,readCancellation} from '../../../../shared/models/order-cancellation.mjs';
import {format} from '../../../../shared/models/shopify.mjs';
import {Button,Check,ErrorBanner,Select,submitForm,useReadList,useTask,toast} from '../ui/Native.jsx';

const reasonLabels=['Customer requested','Payment declined','Fraud','Inventory unavailable','Other','Staff error'];
const reasons=cancellationReasons.map((value,index)=>({value,label:reasonLabels[index]}));

export function OrderCancellation({order,disabled,reload}){
 const candidate=isCancellationCandidate(order);
 const status=useReadList(()=>candidate?readCancellation(order.id):Promise.resolve(null),
  'order-cancellation:'+order.id+':'+candidate+':'+order.updatedAt);
 const [selection,setSelection]=useState(null),[result,setResult]=useState('');
 const task=useTask();
 const state=order.cancelledAt?'cancelled':!candidate?'ineligible':
  status.data?.state==='eligible'?(result||'eligible'):status.data?.state||result;
 const currentQuote=status.data?.quote,quote=selection?.quote||currentQuote;
 const refresh=()=>{status.reload();reload();};
 const confirm=async()=>{
  const {quote,reason,restock,notifyCustomer}=selection;
  const next=await cancelPreorder(order.id,{snapshot:quote.snapshot,reason,restock,notifyCustomer});
  setResult(next);
  setSelection(null);
  refresh();
  toast(next==='cancelled'?'Preorder cancelled':next==='submitted'?'Cancellation requested':'Check cancellation status');
 };
 const change=(key,value)=>setSelection(previous=>({...previous,[key]:value}));
 const close=()=>{task.setError('');setSelection(null);};
 const pending=result||['unconfirmed','submitted','review','cancelled'].includes(state);
 return <s-section heading="Cancellation">
  <s-stack gap="small">
   <ErrorBanner error={task.error||status.error}/>
   {state==='review'?<s-banner tone="warning">{t('cancellation.shopifyFinishedProcessing')}</s-banner>:
    state==='unconfirmed'?<s-banner tone="warning">{t('cancellation.shopifyNotConfirmed')}</s-banner>:
    state==='submitted'?<s-text>Shopify is processing this cancellation.</s-text>:
    state==='cancelled'?<s-text>{t('cancellation.shopifyConfirmedPreorder')}</s-text>:
    state==='ineligible'?<s-text>{order.test?'Cancellation is disabled for test preorders.':'This order needs cancellation review in Shopify.'}</s-text>:null}
   {(pending&&state!=='cancelled')||status.error?<Button onClick={refresh} busy={status.loading}>Check cancellation status</Button>:null}
   {!pending&&!status.error&&state==='eligible'&&quote?<>
    {!selection?<Button tone="critical" disabled={disabled||status.loading} onClick={()=>setSelection({quote,reason:'OTHER',restock:quote.restock,notifyCustomer:false})}>Review cancellation</Button>:
     <s-form onSubmit={event=>submitForm(event,task,confirm)}>
      <s-stack gap="small">
       <s-banner tone="warning" heading="Confirm cancellation">
        <s-text>Cancelling {order.name} is permanent.</s-text>
       </s-banner>
       <s-text>{quote.kind==='refund'?'Shopify will refund '+format(quote.amount,quote.currency)+' to the original payment methods.':
        quote.kind==='void'?'Shopify will release the '+format(quote.amount,quote.currency)+' hold and refund any payment captured before cancellation.':
        'No payment was collected. No refund will be sent.'}</s-text>
       <Select label="Cancellation reason" options={reasons} value={selection.reason} disabled={task.busy} onChange={value=>change('reason',value)}/>
       <Check label="Restock items where Shopify permits" checked={selection.restock}
        disabled={task.busy||!quote.restock} onChange={value=>change('restock',value)}/>
       <Check label="Notify customer" checked={selection.notifyCustomer}
        disabled={task.busy||!quote.notifyCustomer} onChange={value=>change('notifyCustomer',value)}/>
       {currentQuote.snapshot!==quote.snapshot?<s-banner tone="warning">Order details changed. Keep the preorder, then review the latest cancellation details.</s-banner>:null}
       <s-stack direction="inline" gap="small">
        <Button primary tone="critical" type="submit" busy={task.busy}
         disabled={disabled||status.loading||currentQuote.snapshot!==quote.snapshot}>Cancel preorder</Button>
        <Button disabled={task.busy} onClick={close}>Keep preorder</Button>
       </s-stack>
      </s-stack>
     </s-form>}
   </>:null}
   {status.loading&&!state?<s-text color="subdued">Checking cancellation eligibility…</s-text>:null}
  </s-stack>
 </s-section>;
}

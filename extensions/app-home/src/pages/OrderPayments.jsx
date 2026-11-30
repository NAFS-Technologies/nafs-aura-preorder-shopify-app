import {t} from '../ui/i18n.mjs';
import {useState} from 'preact/hooks';
import {format} from '../../../../shared/models/shopify.mjs';
import {executeOrderPayment,readOrderPayments,refundAllocation} from '../../../../shared/models/order-payments.mjs';
import {Area,Button,Check,ErrorBanner,useReadList,useTask,toast} from '../ui/Native.jsx';
import {formatDate,shortId} from '../ui/presentation.mjs';

const labels={invoice:'Send balance invoice',capture:'Capture authorized payment',refund:'Refund payment'};
const name=tag=>tag.toLowerCase().replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase());
const complete={invoice:'Balance invoice sent',capture:'Payment captured',refund:'Payment refunded'};

function PaymentConfirmation({dialog,order,task,close,submit}){
 const [amounts,setAmounts]=useState({}),[note,setNote]=useState(''),[notify,setNotify]=useState(false);
 const {kind,quote}=dialog,limit=format(quote.amount,quote.currency);
 const refund=kind==='refund'?refundAllocation(quote,amounts):null;
 const split=quote.tenders?.length>1;
 return <s-section heading={labels[kind]}>
  <s-stack gap="base">
   <ErrorBanner error={task.error}/>
   {kind==='invoice'?<s-paragraph>{t('payments.shopifyWillEmail')}{limit} on {order.name} to {quote.recipient}.</s-paragraph>:null}
   {kind==='capture'?<s-paragraph>Capture {limit} from the existing {quote.gateway} authorization on {order.name}.</s-paragraph>:null}
   {refund?<>
    <s-paragraph>Refund up to {limit} to the original payments on {order.name}{t('payments.itemReturnsRestocking')}</s-paragraph>
    {quote.tenders.map(({parentId,gatewayName,amount})=><s-money-field key={parentId}
     label={split?gatewayName+' · '+shortId(parentId):'Refund amount'} currencyCode={quote.currency}
     details={'Available '+format(amount,quote.currency)} error={refund.errors[parentId]} value={amounts[parentId]||''} required={!split}
     onInput={event=>{const value=event.currentTarget.value;setAmounts(previous=>({...previous,[parentId]:value}));}}/>)}
    <s-text type="strong">Total refund {format(refund.amount,quote.currency)}</s-text>
    {refund.amount>quote.amount?<ErrorBanner error={t('orderMessages.payments.refundLimit')}/>:null}
    <Area label="Refund note" value={note} onChange={setNote}/>
    {order.email?<Check label={'Email '+order.email+' about this refund'} checked={notify} onChange={setNotify}/>:null}
   </>:null}
   <s-stack direction="inline" gap="small">
    <Button primary busy={task.busy} disabled={refund&&!refund.valid} tone={refund?'critical':undefined} onClick={()=>submit(dialog,{amounts,note,notify})}>{labels[kind]}</Button>
    <Button disabled={task.busy} onClick={close}>Cancel</Button>
   </s-stack>
  </s-stack>
 </s-section>;
}

export function OrderPayments({order,reload,disabled}){
 const resource=useReadList(()=>readOrderPayments(order),'order-payments:'+order.id+':'+order.updatedAt);
 const task=useTask(),[dialog,setDialog]=useState(null);
 const {attempt,actions={},transactions=[]}=resource.data||{};
 const retry=()=>{resource.reload();reload();};
 const submit=(dialog,values)=>task.run(async()=>{
  try{
   const result=await executeOrderPayment(order.id,dialog.kind,dialog.quote,values);
   if(result.status==='rejected')throw Error(result.error||'Shopify declined this payment action.');
   toast(result.status==='completed'?complete[result.kind]:result.status==='partial'?'Refund partially completed':'Waiting for Shopify confirmation');
   setDialog(null);
  }finally{retry();}
 });
 const shown=[...transactions].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,10);
 return <s-stack gap="base">
  {resource.loading&&!resource.data?<s-spinner accessibilityLabel="Checking payment actions"/>:null}
  <ErrorBanner error={resource.error}/>
  {attempt?.status==='pending'?<s-banner tone="warning" heading="Payment action awaiting confirmation">
   <s-stack gap="small">
    <s-text>{labels[attempt.kind]} · {format(attempt.amount,attempt.currency)} · {formatDate(attempt.createdAt)}</s-text>
    <s-text>{t('payments.checkResultSubmitting')}</s-text>
   </s-stack>
  </s-banner>:null}
  {attempt?.status==='completed'?<s-text color="subdued">{complete[attempt.kind]} · {formatDate(attempt.createdAt)}</s-text>:null}
  {attempt?.status==='partial'?<s-banner tone="warning" heading="Refund partially completed">
   <s-text>Refunded {format(attempt.refunded,attempt.currency)} · Failed {format(attempt.failed,attempt.currency)}</s-text>
  </s-banner>:null}
  {attempt?.status==='rejected'?<s-text color="subdued">{labels[attempt.kind]} did not complete · {formatDate(attempt.createdAt)}</s-text>:null}
  <s-stack direction="inline" gap="small" alignItems="center">
   {!dialog?Object.entries(actions).map(([kind,quote])=><Button key={kind} disabled={disabled||resource.loading||!!resource.error||task.busy} onClick={()=>{task.setError('');setDialog({kind,quote});}}>{kind==='invoice'&&attempt?.kind==='invoice'&&attempt.status==='completed'?'Resend balance invoice':labels[kind]}</Button>):null}
   {resource.error||attempt?.status==='pending'?<Button disabled={disabled} busy={resource.loading} onClick={retry}>Check payment status</Button>:null}
  </s-stack>
  {dialog?<PaymentConfirmation dialog={dialog} order={order} task={task} close={()=>setDialog(null)} submit={submit}/>:null}
  {shown.length?<s-stack gap="small">
   <s-text type="strong">Recent transactions</s-text>
   {shown.map(transaction=>{
    const gateway=transaction.formattedGateway||transaction.gateway,money=transaction.amountSet.presentmentMoney;
    return <s-stack key={transaction.id} gap="small-200">
     <s-stack direction="inline" justifyContent="space-between" gap="small">
      <s-text>{name(transaction.kind)}{gateway?' · '+gateway:''}</s-text>
      <s-text>{money.amount} {money.currencyCode}</s-text>
     </s-stack>
     <s-text color="subdued">{name(transaction.status)} · {formatDate(transaction.createdAt)}</s-text>
    </s-stack>;
   })}
  </s-stack>:null}
 </s-stack>;
}

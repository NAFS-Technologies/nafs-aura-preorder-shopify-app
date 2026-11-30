import {useState} from 'preact/hooks';
import {listPaymentQueue} from '../../../../shared/models/payment-worklist.mjs';
import {format} from '../../../../shared/models/shopify.mjs';
import {EnrollLocalPayment} from './LocalPayments.jsx';
import {Button,Select,Table,ErrorBanner,useReadList,formatDate} from '../ui/Native.jsx';
export function PaymentWorklistV2(){
 const [cursors,setCursors]=useState([null]),[filter,setFilter]=useState('All'),cursor=cursors[cursors.length-1],res=useReadList(()=>listPaymentQueue(cursor),'payment-queue:'+cursor),items=(res.data?.nodes||[]).filter(x=>filter==='All'||x.status===filter);
 return <s-page heading="Local payment worklist"><Button slot="secondary-actions" href="/settings/local-payments">Payment setup</Button><s-stack gap="base"><ErrorBanner error={res.error}/>
  <s-banner tone="info">Expiry review uses the persisted advance deadline and receipt ledger. Recheck the provider, current order and transfer history before deciding whether to cancel. This queue does not run a background cancellation job.</s-banner>
  <Table columns={['Order','State','Local received','Local balance','Advance deadline']} busy={res.loading} error={!!res.error} empty="No matching local preorders on this page" filters={<Select label="Payment state on this page" value={filter} onChange={setFilter} options={['All','Awaiting advance','Expiry review','Balance due','Ledger fully received','Needs reconciliation','Reconciled','Cancelled','Unreadable ledger']}/>} rows={items.map(x=>({key:x.orderId,cells:[<s-link href={'/payments/'+x.orderId.split('/').pop()}>{x.name}</s-link>,x.status,x.currency?format(x.net,x.currency):'—',x.currency?format(x.outstanding,x.currency):'—',x.dueAt?formatDate(x.dueAt):'—']}))} pagination={{hasPrevious:cursors.length>1,hasNext:!!res.data?.pageInfo.hasNextPage,previous:()=>setCursors(x=>x.slice(0,-1)),next:()=>setCursors(x=>[...x,res.data.pageInfo.endCursor])}}/>
  <EnrollLocalPayment/>
 </s-stack></s-page>;
}

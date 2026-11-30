import {render} from 'preact';
import {useState} from 'preact/hooks';
import {getOrder} from '../../../shared/models/store-v2.mjs';
import {orderActionAccess} from '../../../shared/models/order-fulfillment.mjs';
import {LocalPaymentEditor} from '../../app-home/src/pages/LocalPayments.jsx';
import {OrderAuditPanel} from '../../app-home/src/pages/Audit.jsx';
import {OrderPayments} from '../../app-home/src/pages/OrderPayments.jsx';
import {OrderCancellation} from '../../app-home/src/pages/OrderCancellation.jsx';
import {OrderEdit} from '../../app-home/src/pages/OrderEdit.jsx';
import {OrderReturns} from '../../app-home/src/pages/OrderReturns.jsx';
import {OrderFulfillmentActions} from '../../app-home/src/pages/OrderFulfillmentActions.jsx';
import {Select,Button,Loading,ErrorBanner,useReadList} from '../../app-home/src/ui/Native.jsx';
function Permission({scope,children}){
 const access=useReadList(()=>orderActionAccess(scope),'action-access:'+scope);
 if(access.loading)return <Loading label="Checking permission"/>;
 if(access.data?.granted&&!access.error)return children;
 return <s-stack gap="base"><ErrorBanner error={access.error}/>{access.data?.href?<s-link href={access.data.href} target="_blank">Authorize this operation in Shopify</s-link>:null}<Button onClick={access.reload}>Check access</Button></s-stack>;
}
function Actions(){
 const id=shopify.data?.selected?.[0]?.id,[panel,setPanel]=useState('payment'),res=useReadList(()=>id?getOrder(id,undefined,{display:true}):Promise.reject(Error('Select an Aura preorder.')),'native-order-action:'+id),order=res.data;
 const close=()=>shopify.close();
 return <s-admin-action heading={'Aura Preorders'+(order?' · '+order.name:'')}><s-stack gap="base">  <Select label="Order action" value={panel} onChange={setPanel} options={[{value:'payment',label:'Payment'},{value:'local',label:'Local payments'},{value:'audit',label:'Audit and recovery'},{value:'items',label:'Edit items'},{value:'cancellation',label:'Cancel preorder'},{value:'returns',label:'Returns'},{value:'fulfillment',label:'Fulfillment'}]}/><ErrorBanner error={res.error}/>{panel==='audit'?<OrderAuditPanel id={id}/>:!order?res.loading?<Loading/>:null:<>

  {panel==='payment'?order.localLedger?<s-stack gap="base"><s-paragraph>Review external transfers in the local receipt ledger. Record the full manual payment in Shopify only after the full amount is received.</s-paragraph><Button onClick={()=>setPanel('local')}>Open local payment ledger</Button></s-stack>:<OrderPayments order={order} reload={res.reload} disabled={res.loading}/>:null}
  {panel==='local'?order.localLedger?<LocalPaymentEditor key={order.localLedger.compareDigest} order={order} reload={res.reload}/>:<s-paragraph>This order has no local payment ledger. Enroll it from the payment worklist first.</s-paragraph>:null}
  {panel==='items'?<Permission scope="write_order_edits"><OrderEdit order={order} reload={res.reload} disabled={res.loading} onClose={close}/></Permission>:null}
  {panel==='cancellation'?<OrderCancellation order={order} reload={res.reload} disabled={res.loading}/>:null}
  {panel==='returns'?<Permission scope="write_returns"><OrderReturns order={order} reload={res.reload} disabled={res.loading} onClose={close}/></Permission>:null}
  {panel==='fulfillment'?<OrderFulfillmentActions order={order} reload={res.reload} busy={res.loading}/>:null}
 </>}</s-stack><Button slot="secondary-actions" onClick={close}>Close</Button></s-admin-action>;
}
export default async()=>{render(<Actions/>,document.body);};

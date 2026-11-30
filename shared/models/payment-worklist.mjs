import {admin} from './shopify.mjs';
import {localFinancials} from './local-ledger.mjs';
export function paymentQueueRow(order,now=Date.now()){
 try{
  const f=localFinancials(order,{now});if(!f)return null;
  const status=order.cancelledAt?'Cancelled':f.review?'Needs reconciliation':f.reconciled?'Reconciled':f.outstanding===0?'Ledger fully received':f.overdue?'Expiry review':f.verified?'Balance due':'Awaiting advance';
  return {orderId:order.id,name:order.name,createdAt:order.createdAt,currency:f.ledger.currency,net:f.net,outstanding:f.outstanding,advanceRemaining:f.advanceRemaining,dueAt:f.ledger.dueAt,revision:f.ledger.revision,status};
 }catch{return {orderId:order.id,name:order.name,status:'Unreadable ledger',currency:'',net:null,outstanding:null,dueAt:null};}
}
export async function listPaymentQueue(after=null,api=admin,now=Date.now()){
 const {orders}=await api('query LocalPaymentQueue($after:String){orders(first:25,after:$after,query:"tag:aura-preorder-manual-v1",sortKey:CREATED_AT,reverse:true){nodes{id name createdAt tags cancelledAt test displayFinancialStatus currentTotalPriceSet{shopMoney{amount currencyCode}} netPaymentSet{shopMoney{amount currencyCode}} localLedger:metafield(namespace:"$app",key:"preorder_local_payments_v1"){value compareDigest}} pageInfo{hasNextPage endCursor}}}',{after});
 return {nodes:orders.nodes.map(o=>paymentQueueRow(o,now)).filter(Boolean),pageInfo:orders.pageInfo};
}

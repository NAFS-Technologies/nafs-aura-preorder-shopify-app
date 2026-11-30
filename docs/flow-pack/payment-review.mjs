// Age is a review threshold, never the local ledger's payment deadline.
export default function main(input) {
 const at=Date.parse(input.scheduledAt),orders=input.getOrderData;
 if(!Number.isFinite(at)||!Array.isArray(orders)||orders.length>100)throw Error('Supply scheduledAt and at most 100 orders.');
 const reviewIds=[],reminderIds=[];
 for(const order of orders){
  if(!/^gid:\/\/shopify\/Order\/\d+$/.test(order.id||''))throw Error('Invalid order identifier.');
  if(order.cancelledAt||order.test||order.tags?.includes('aura-preorder-mixed')||['PAID','REFUNDED','VOIDED'].includes(order.displayFinancialStatus))continue;
  if(order.tags?.includes('aura-preorder-manual-v1')){
   const created=Date.parse(order.createdAt);
   if(!Number.isFinite(created))throw Error('Invalid order creation time.');
   if(at-created>=24*3600000)reviewIds.push(order.id);
   continue;
  }
  if(!order.tags?.includes('aura-preorder-order-v2'))continue;
  const schedules=order.paymentTerms?.paymentSchedules;
  if(!Array.isArray(schedules)||!schedules.length){reviewIds.push(order.id);continue;}
  const due=schedules.filter(schedule=>!schedule.completedAt).map(schedule=>Date.parse(schedule.dueAt));
  if(due.some(value=>!Number.isFinite(value))){reviewIds.push(order.id);continue;}
  if(due.some(value=>value<=at))reviewIds.push(order.id);
  else if(due.some(value=>value<=at+86400000))reminderIds.push(order.id);
 }
 // Exactly 100 may be a truncated query. The workflow must stop and partition it.
 return {reviewIds,reminderIds,scannedCount:orders.length,saturated:orders.length===100};
}

// Run once before For each; Flow forbids Run code inside a repeat branch.
export default function main(input) {
 const orders=input.getOrderData;
 if(!Array.isArray(orders)||orders.length>100)throw Error('Supply at most 100 queued orders.');
 const rows=[],receipts=[],alreadyAcknowledged=[],seen=new Set();
 const fields=['order','orderId','lineKey','revision','status','vendor','sku','product','variant','currency','unitPrice','lineTotal','advanceReceived','balance','createdAt'];
 const safe=value=>/^[\s]*[=+\-@]/.test(value)||/^[\t\r\n]/.test(value)?"'"+value:value;
 for(const order of orders){
  if(!/^gid:\/\/shopify\/Order\/\d+$/.test(order.id||'')||seen.has(order.id))throw Error('Invalid or duplicate order.');
  seen.add(order.id);
  let queue,receipt;
  try{queue=JSON.parse(order.exportQueue?.value||'null');receipt=JSON.parse(order.exportReceipt?.value||'null');}catch{throw Error('Unreadable export metadata.');}
  if(queue?.version!==2||!/[a-f0-9]{32}/.test(queue.token||'')||queue.token.length!==32||typeof queue.revision!=='string'||!Array.isArray(queue.rows)||!queue.rows.length)throw Error('Invalid export queue.');
  if(receipt?.token===queue.token){alreadyAcknowledged.push(order.id);continue;}
  if(order.test||order.cancelledAt||order.tags?.includes('aura-preorder-mixed')||!order.tags?.includes('aura-preorder-export-v2'))throw Error('Export order needs review.');
  const lineIds=new Set();
  for(const row of queue.rows){
   if(row.orderId!==order.id||row.revision!==queue.revision||!/^gid:\/\/shopify\/LineItem\/\d+$/.test(row.lineKey||'')||lineIds.has(row.lineKey)||!Number.isSafeInteger(row.quantity)||row.quantity<0||fields.some(key=>typeof row[key]!=='string'))throw Error('Export rows do not match the queued snapshot.');
   lineIds.add(row.lineKey);
   const item={quantity:row.quantity,token:queue.token,deduplicationKey:order.id+'|'+row.lineKey+'|'+queue.token};
   for(const field of fields)item[field]=safe(row[field]);
   rows.push(item);
  }
  receipts.push({orderId:order.id,token:queue.token,receiptJson:JSON.stringify({token:queue.token})});
 }
 const result={rows,receipts,alreadyAcknowledged,saturated:orders.length===100};
 // Three UTF-8 bytes per UTF-16 unit is a conservative upper bound.
 if(JSON.stringify(result).length*3>48000)throw Error('Export output is too large. Reduce the Get order data batch; keep each order complete.');
 return result;
}

// UTC calendar windows are explicit; never depend on the browser's time zone.
const DAY=86400000;
function utcDay(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))throw Error('Choose a valid date.');
 const ms=Date.parse(value+'T00:00:00Z');
 if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value)throw Error('Choose a valid date.');
 return ms;
}
const day=ms=>new Date(ms).toISOString().slice(0,10);
export function reportWindow(from,to){
 const start=utcDay(from),end=utcDay(to)+DAY;
 if(end<=start)throw Error('End date must not precede start date.');
 if((end-start)/DAY>366)throw Error('Choose a date range of at most 366 days.');
 return {from,to,start:new Date(start).toISOString(),end:new Date(end).toISOString(),previous:{from:day(start-(end-start)),to:day(start-DAY)}};
}
export function recentWindow(now=Date.now()){return {from:day(now-29*DAY),to:day(now)};}
export const ORDER_SORTS=['CREATED_AT','CURRENT_TOTAL_PRICE','ORDER_NUMBER'];
export const PRODUCT_SORTS=['UPDATED_AT','TITLE','INVENTORY_TOTAL','VENDOR'];
export const PAYMENT_FILTERS=['paid','partially_paid','pending','authorized','refunded','partially_refunded','voided','expired','unpaid'];
export const FULFILLMENT_FILTERS=['unfulfilled','partial','fulfilled','on_hold','scheduled','unshipped','shipped','request_declined','needs_fulfillment'];
export const RECORD_STATUS_FILTERS=['open','closed','cancelled'];
export function orderQuery(tag,{search='',payment='',fulfillment='',recordStatus='',from='',to='',sort='CREATED_AT',reverse=true}={}){
 if(!ORDER_SORTS.includes(sort))throw Error('Unsupported order sort.');
 if(payment&&!PAYMENT_FILTERS.includes(payment))throw Error('Unsupported payment filter.');
 if(fulfillment&&!FULFILLMENT_FILTERS.includes(fulfillment))throw Error('Unsupported fulfillment filter.');
 if(recordStatus&&!RECORD_STATUS_FILTERS.includes(recordStatus))throw Error('Unsupported order status filter.');
 const terms=['tag:'+tag];
 if(search.trim())terms.push(JSON.stringify(search.trim().slice(0,120)));
 if(payment)terms.push(payment==='unpaid'?'(financial_status:authorized OR financial_status:pending OR financial_status:partially_paid)':'financial_status:'+payment);
 if(fulfillment)terms.push(fulfillment==='needs_fulfillment'?'(fulfillment_status:unfulfilled OR fulfillment_status:partial)':'fulfillment_status:'+fulfillment);
 if(recordStatus)terms.push('status:'+recordStatus);
 if(from||to){const w=reportWindow(from,to);terms.push("created_at:>='"+w.start+"'","created_at:<'"+w.end+"'");}
 return {q:terms.join(' '),sort,reverse:!!reverse};
}
export function productSort(sort='UPDATED_AT',reverse=true){
 if(!PRODUCT_SORTS.includes(sort))throw Error('Unsupported product sort.');
 return {sort,reverse:!!reverse};
}
// A complete report is never derived from the merchant's current list page.
export async function collectReport(load,{limit=400}={}){
 const rows=new Map(),cursors=new Set();let cursor=null;
 for(let i=0;i<limit;i++){
  const page=await load(cursor);
  if(page?.warning||!Array.isArray(page?.nodes)||!page?.pageInfo)throw Error('Incomplete Shopify response.');
  for(const row of page.nodes)if(row?.id)rows.set(row.id,row);
  if(!page.pageInfo.hasNextPage)return [...rows.values()];
  cursor=page.pageInfo.endCursor;
  if(!cursor||cursors.has(cursor))throw Error('Shopify returned a repeated report cursor.');
  cursors.add(cursor);
 }
 throw Error('Report exceeds the safe interactive limit. Choose a shorter date range.');
}
export function summarizeReport(orders,financials,statusOf,window){
 const totals={},states={},daily={},excluded={test:0,cancelled:0,review:0};let count=0,verified=0;
 for(const order of orders){
  const time=Date.parse(order.createdAt||'');
  if(!Number.isFinite(time))throw Error('An order has an invalid creation date.');
  if(time<Date.parse(window.start)||time>=Date.parse(window.end))continue;
  const stamp=new Date(time).toISOString();
  if(order.test){excluded.test++;continue;}
  if(order.cancelledAt){excluded.cancelled++;continue;}
  const f=financials(order);
  if(f.review||f.mixed){excluded.review++;continue;}
  count++;if(f.verified)verified++;
  const t=totals[f.currency]??={sales:0,received:0,outstanding:0,orders:0};
  t.sales+=f.total;t.received+=f.received;t.outstanding+=f.outstanding;t.orders++;
  const status=statusOf(order);states[status]=(states[status]||0)+1;
  const key=stamp.slice(0,10)+'|'+f.currency;
  const d=daily[key]??={date:stamp.slice(0,10),currency:f.currency,orders:0,verified:0,sales:0,received:0,outstanding:0};
  d.orders++;
  if(f.verified)d.verified++;
  d.sales+=f.total;d.received+=f.received;d.outstanding+=f.outstanding;
 }
 return {count,verified,totals,states,daily:Object.values(daily).sort((a,b)=>b.date.localeCompare(a.date)||a.currency.localeCompare(b.currency)),excluded};
}
export function plainDescription(value=''){
 const escaped=String(value).trim().slice(0,20000).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 return escaped?'<p>'+escaped.replace(/\r?\n/g,'<br>')+'</p>':'';
}

// Selection is intentionally limited to the mutation's supported batch size.
export const BULK_LIMIT=100;
export function toggleSelected(ids,id){
 return ids.includes(id)?ids.filter(x=>x!==id):ids.length<BULK_LIMIT?[...ids,id]:ids;
}
export function campaignScheduleState(cfg,day){
 if(cfg?.closingAt)return 'Closing';
 if(cfg?.closedAt)return 'Closed';
 if(!cfg?.opens||!cfg?.closes)return 'Not configured';
 if(!day)return 'Checking';
 return day<cfg.opens?'Scheduled':day>cfg.closes?'Closed':'Open';
}

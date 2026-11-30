import {admin,csvCell,currencyDigits,toMinor} from './shopify.mjs';
import {atomicWrite,privateWrite,readPrivate} from './storage.mjs';
import {collectReport,reportWindow} from './native-report.mjs';
import {PRODUCT_TAG} from './store-v2.mjs';
import {SUPPLIERS_KEY,supplierState,recordIdPattern} from './suppliers.mjs';
import {ALLOCATIONS_KEY,allocationState,activeAllocations,touchRegistry} from './procurement-state.mjs';

const prefix='purchase_order_v1_';
const idPattern=/^[a-f0-9]{32}$/;
export const PURCHASE_LINE_LIMIT=50;
export const variantIdPattern=/^gid:\/\/shopify\/ProductVariant\/[0-9]+$/;
export const purchaseName=id=>'PO-'+id.slice(0,12).toUpperCase();
export const purchaseKey=id=>{
 if(!idPattern.test(id))throw Error('Invalid purchase order identifier.');
 return prefix+id;
};
const clean=(value,limit)=>String(value??'').trim().slice(0,limit);
const dateOnly=value=>{
 if(!value)return '';
 const ms=Date.parse(value+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value)throw Error('Select a valid expected arrival date.');
 return value;
};
function quantity(value,label,min,max){
 const n=Number(value);
 if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(n)||n<min||n>max)throw Error(label+' must be a whole number from '+min+' to '+max+'.');
 return n;
}
function cost(value,currency,label){
 const amount=String(value??'').trim();
 if(amount==='')return null;
 try{
  const minor=toMinor(amount,currency);
  if(minor>=0&&minor<=100000000000)return minor;
 }catch{}
 throw Error('Enter a valid nonnegative '+label.toLowerCase()+' in '+currency+'.');
}
const decimal=(amount,currency)=>amount===null?'':(amount/10**currencyDigits(currency)).toFixed(currencyDigits(currency));

export function purchaseDraft(order){
 const {currency,supplier,destination,arrival,reference,terms,note,shipping,tax,lines}=order;
 return {currency,supplier,...(order.supplierId?{supplierId:order.supplierId}:{}),destination,arrival,reference,terms,note,shipping:decimal(shipping,currency),tax:decimal(tax,currency),
  lines:lines.map(({id,title,variant,sku,quantity,unitCost,source})=>({
   id,title,variant,sku,quantity:String(quantity),unitCost:decimal(unitCost,currency),...(source?{source}:{})
  }))};
}
function normalizeDraft(input){
 const currency=clean(input.currency,4).toUpperCase();
 if(!/^[A-Z]{3}$/.test(currency)||!Intl.supportedValuesOf('currency').includes(currency))throw Error('Enter a valid three-letter currency code, such as BDT or USD.');
 if(!Array.isArray(input.lines)||input.lines.length>PURCHASE_LINE_LIMIT)throw Error('A purchase order can contain up to '+PURCHASE_LINE_LIMIT+' variants.');
 const ids=new Set();
 const lines=input.lines.map(line=>{
  if(!variantIdPattern.test(line.id)||ids.has(line.id))throw Error('Select each Shopify variant only once.');
  ids.add(line.id);
  const title=clean(line.title,255),variant=clean(line.variant,255),sku=clean(line.sku,120);
  if(!title)throw Error('A purchase order item needs a product title.');
  const label=[title,variant].filter(Boolean).join(' · ');
  const source=line.source?reportWindow(line.source.from,line.source.to):null;
  return {id:line.id,title,variant,sku,quantity:quantity(line.quantity,'Quantity for '+label,1,1000000),
   unitCost:cost(line.unitCost,currency,'unit cost for '+label),received:0,...(source?{source:{from:source.from,to:source.to}}:{})};
 });
 if(input.supplierId&&!recordIdPattern.test(input.supplierId))throw Error('Choose a saved supplier.');
 return {currency,lines,...(input.supplierId?{supplierId:input.supplierId}:{}),supplier:clean(input.supplier,160),destination:clean(input.destination,300),arrival:dateOnly(input.arrival),
  reference:clean(input.reference,120),terms:clean(input.terms,500),note:clean(input.note,1000),
  shipping:cost(input.shipping,currency,'shipping cost'),tax:cost(input.tax,currency,'tax')};
}
export function purchaseTotals(order){
 const subtotal=order.lines.reduce((sum,line)=>sum+(line.unitCost??0)*line.quantity,0);
 const total=subtotal+(order.shipping??0)+(order.tax??0);
 if(!Number.isSafeInteger(total)||total>10000000000000)throw Error('Purchase order total exceeds the supported amount.');
 return {subtotal,total,complete:order.lines.every(line=>line.unitCost!==null)};
}
export function purchaseStatus(order){
 if(order.cancelledAt)return 'Cancelled';
 if(!order.orderedAt)return 'Draft';
 if(order.lines.every(line=>line.received===line.quantity))return 'Received';
 return order.lines.some(line=>line.received>0)?'Partially received':'Ordered';
}
export function purchaseState(value,id){
 if(value===null)return null;
 if(value.version!==1||value.id!==id||!Array.isArray(value.lines))throw Error('Invalid purchase order record.');
 return value;
}

export const PURCHASE_LIST_QUERY='query PurchaseOrderRecords($after:String){currentAppInstallation{metafields(first:50,after:$after,namespace:"aura_preorders"){nodes{key value} pageInfo{hasNextPage endCursor}}}}';
export const PURCHASE_CURRENCY_QUERY='query PurchaseOrderCurrency{shop{currencyCode}}';
export const PURCHASE_VARIANTS_QUERY='query PurchaseOrderVariants($after:String,$q:String!){productVariants(first:25,after:$after,query:$q){nodes{id title sku media(first:1){nodes{preview{image{url altText}}}} product{title featuredMedia{preview{image{url altText}}}}} pageInfo{hasNextPage endCursor}}}';
export async function listPurchaseVariants(after,search,api=admin){
 const term=clean(search,120);
 const q='tag:'+PRODUCT_TAG+' product_status:ACTIVE,DRAFT'+(term?' '+JSON.stringify(term):'');
 return (await api(PURCHASE_VARIANTS_QUERY,{after,q})).productVariants;
}

export async function listPurchases(api=admin){
 return collectReport(async after=>{
  const {currentAppInstallation}=await api(PURCHASE_LIST_QUERY,{after});
  const page=currentAppInstallation?.metafields;
  if(!page)throw Error('Purchase order records are unavailable.');
  return {...page,nodes:page.nodes.filter(field=>field.key.startsWith(prefix)).map(field=>{
   const id=field.key.slice(prefix.length);
   return purchaseState(JSON.parse(field.value),id);
  })};
 });
}
async function purchaseRecord(id,api){
 const {owner,fields:[field]}=await readPrivate(api,[purchaseKey(id)]);
 return {owner,field,order:purchaseState(field.value,id),digest:field.raw?.compareDigest??null};
}
export async function getPurchase(id,api=admin){
 const {order,digest}=await purchaseRecord(id,api);
 if(!order)throw Error('Purchase order was not found.');
 return {order,digest};
}
export async function savePurchase(id,input,expected=null,api=admin){
 const draft=normalizeDraft(input);
 purchaseTotals(draft);
 const {owner,field,order,digest}=await purchaseRecord(id,api);
 if(order&&purchaseStatus(order)!=='Draft')throw Error('Only draft purchase orders can be edited.');
 if(order&&JSON.stringify(purchaseDraft(order))===JSON.stringify(purchaseDraft(draft)))return order;
 if(digest!==expected)throw Error('This purchase order changed elsewhere. Refresh before saving.');
 let supplierField=null;
 if(draft.supplierId){
  const result=await readPrivate(api,[SUPPLIERS_KEY]);supplierField=result.fields[0];
  const supplier=supplierState(supplierField.value).suppliers.find(s=>s.id===draft.supplierId);
  if(!supplier||supplier.archivedAt)throw Error('Choose an active supplier.');
  draft.supplier=supplier.name;
 }
 const now=new Date().toISOString();
 const saved={version:1,id,...draft,createdAt:order?.createdAt||now,updatedAt:now,orderedAt:null,lastReceivedAt:null,cancelledAt:null};
 await atomicWrite(api,[privateWrite(owner,field,saved),...(supplierField?[privateWrite(owner,supplierField,supplierField.value)]:[])]);
 return saved;
}
export async function changePurchase(id,action,expected,api=admin){
 const {owner,field,order,digest}=await purchaseRecord(id,api);
 if(!order)throw Error('Purchase order was not found.');
 if(digest!==expected)throw Error('This purchase order changed elsewhere. Refresh before continuing.');
 const status=purchaseStatus(order),now=new Date().toISOString();
 const {fields:[allocationField]}=await readPrivate(api,[ALLOCATIONS_KEY]);
 const linked=activeAllocations(allocationState(allocationField.value)).filter(a=>a.purchaseId===id);
 if(action.kind==='cancel'&&linked.length)throw Error('Release allocations before cancelling this purchase order.');
 if(action.kind==='receive'&&linked.length)throw Error('Receive allocated items through their shipment to keep customer receipts in sync.');
 let next;
 if(action.kind==='order'){
  if(status!=='Draft')throw Error('Only a draft purchase order can be marked as ordered.');
  if(!order.supplier||!order.destination||!order.lines.length||!purchaseTotals(order).complete)throw Error('Enter a supplier, destination and unit cost for every item before ordering.');
  next={...order,orderedAt:now};
 }else if(action.kind==='receive'){
  if(!['Ordered','Partially received'].includes(status))throw Error('This purchase order cannot receive items.');
  const index=order.lines.findIndex(line=>line.id===action.variantId),line=order.lines[index];
  if(!line)throw Error('Purchase order item was not found.');
  const received=quantity(action.received,'Received quantity',line.received,line.quantity);
  if(received===line.received)return order;
  const lines=[...order.lines];
  lines[index]={...line,received};
  next={...order,lines,lastReceivedAt:now};
 }else if(action.kind==='costs'){
  if(!order.orderedAt||order.cancelledAt)throw Error('Confirm costs on an ordered purchase order.');
  if(!clean(action.note,500))throw Error('Add the invoice reference or reason for confirming costs.');
  if(!Array.isArray(action.lines)||action.lines.length!==order.lines.length||new Set(action.lines.map(l=>l.id)).size!==order.lines.length)throw Error('Enter final unit costs for every purchase line.');
  const lines=order.lines.map(line=>{const input=action.lines.find(l=>l.id===line.id);if(!input)throw Error('Purchase cost line is missing.');return {...line,unitCost:cost(input.unitCost,order.currency,'unit cost')};});
  const shipping=cost(action.shipping,order.currency,'supplier shipping'),tax=cost(action.tax,order.currency,'supplier tax');
  if(shipping===null||tax===null||lines.some(l=>l.unitCost===null))throw Error('Enter all final costs, including zero where none applies.');
  next={...order,lines,shipping,tax,costsFinalAt:now,costEvents:[...(order.costEvents||[]),{at:now,note:clean(action.note,500),before:{lines:order.lines.map(l=>({id:l.id,unitCost:l.unitCost})),shipping:order.shipping,tax:order.tax}}].slice(-50)};
  purchaseTotals(next);
 }else if(action.kind==='cancel'){
  if(!['Draft','Ordered'].includes(status))throw Error('A purchase order with received items cannot be cancelled.');
  next={...order,cancelledAt:now};
 }else throw Error('Unknown purchase order action.');
 next.updatedAt=now;
 // compareDigest hashes content: changing a PO must change this report guard,
 // not merely rewrite an identical allocation value.
 await atomicWrite(api,[privateWrite(owner,field,next),privateWrite(owner,allocationField,touchRegistry(allocationState(allocationField.value)))]);
 return next;
}
export function purchaseOrderCsv(order){
 const {subtotal,total,complete}=purchaseTotals(order);
 const d=amount=>decimal(amount,order.currency);
 const rows=[
  ['Purchase order',purchaseName(order.id)],['Supplier',order.supplier],['Destination',order.destination],
  ['Expected arrival',order.arrival],['Reference',order.reference],['Payment terms',order.terms],['Currency',order.currency],['Supplier note',order.note],
  [],['Product','Variant','SKU','Quantity','Unit cost','Line total'],
  ...order.lines.map(line=>[line.title,line.variant,line.sku,line.quantity,d(line.unitCost),d(line.unitCost===null?null:line.unitCost*line.quantity)]),
  [],['Subtotal',d(complete?subtotal:null)],['Shipping',d(order.shipping)],['Tax',d(order.tax)],['Total',d(complete?total:null)]
 ];
 return rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
}

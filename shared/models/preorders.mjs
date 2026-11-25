export const TAG = "aura-preorder";
export const PAYMENT_TAG = "aura-preorder-payment";
export const REQUEST_TAG = "aura-preorder-request";
export const NS = "custom";
export const RECORD = "aura_preorder_record";
export const API_VERSION = "2026-07";
const moneyFields = "shopMoney { amount currencyCode }";
const variantFields = "id title sku price inventoryPolicy inventoryQuantity inventoryItem { tracked } product { id title vendor status fulfillment: metafield(namespace:\"custom\",key:\"fulfillment_type\") { value } } fulfillment: metafield(namespace:\"custom\",key:\"fulfillment_type\") { value compareDigest } campaign: metafield(namespace:\"custom\",key:\"aura_preorder_campaign\") { value compareDigest }";
const draftFields = "id name createdAt status invoiceSentAt tags email shippingAddress { name address1 address2 city phone } totalPriceSet { "+moneyFields+" } amountDueNowSet { "+moneyFields+" } record: metafield(namespace:\"custom\",key:\"aura_preorder_record\") { value compareDigest }";
export async function admin(query, variables = {}) {
  const res = await fetch("shopify:admin/api/"+API_VERSION+"/graphql.json", {method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify({query,variables})});
  const body = await res.json();
  if (!res.ok || body.errors?.length || !body.data) throw new Error(body.errors?.map(e=>e.message).join("; ") || "Shopify API request failed.");
  return body.data;
}
export function mutation(data, key) {
  const payload = data[key];
  if (!payload || payload.userErrors?.length) throw new Error(payload?.userErrors?.map(e=>e.message).join("; ") || "Shopify did not return a result.");
  return payload;
}
export function cents(value) {
  if (!/^\d+(\.\d{1,2})?$/.test(String(value))) throw new Error("Invalid BDT amount.");
  const [a,b=""]=String(value).split(".");
  const result=Number(a)*100+Number(b.padEnd(2,"0"));
  if (!Number.isSafeInteger(result) || result>100000000000) throw new Error("Amount exceeds allowed range.");
  return result;
}
export const format = (n) => "৳"+(n/100).toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
export function rateOf(value) { const n=Number(value); if(!Number.isInteger(n)||n<1||n>99)throw new Error("Deposit must be 1–99%.");return n; }
export function eligible(v) {
  const state=(v?.fulfillment?.value || v?.product?.fulfillment?.value || "").trim().toLowerCase().replace(/[_ ]/g,"-");
  return ["pre-order","preorder"].includes(state) && v.product.status==="ACTIVE" && v.inventoryItem?.tracked===true && v.inventoryPolicy==="DENY" && Number.isInteger(v.inventoryQuantity) && v.inventoryQuantity<=0;
}
export function parseIntake(text) {
  let p;try{p=JSON.parse(text);}catch{throw new Error("Paste a valid Aura request JSON from the storefront email.");}
  if(p.version!==1||!/^AA-PO-[A-F0-9]{24}$/i.test(p.reference||""))throw new Error("Invalid request reference.");
  if(!Array.isArray(p.items)||p.items.length<1||p.items.length>25)throw new Error("Select 1–25 variants.");
  const seen=new Set();
  const items=p.items.map(x=>{
    const id=String(x.variantId);
    if(!/^\d{1,20}$/.test(id)||seen.has(id)||!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>10)throw new Error("Invalid or duplicate variant or quantity.");
    seen.add(id);return {variantId:"gid://shopify/ProductVariant/"+id,quantity:x.quantity};
  });
  const clean=(v,max)=>typeof v==="string"?v.trim().slice(0,max):"";
  const email=clean(p.email,254),name=clean(p.name,100),phone=clean(p.phone,32),address=clean(p.address,250),city=clean(p.city,100);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!name||!phone||!address||!city||p.accepted!==true)throw new Error("Contact details and consent are required.");
  return {reference:p.reference.toUpperCase(),email,name,phone,address,city,items};
}
export async function getVariants(ids, api=admin) {
  const data=await api("query Variants($ids:[ID!]!){nodes(ids:$ids){... on ProductVariant {"+variantFields+"}}}",{ids});
  if(data.nodes.some(v=>!v)||data.nodes.length!==ids.length)throw new Error("A selected variant no longer exists.");
  const byId=new Map(data.nodes.map(v=>[v.id,v]));return ids.map(id=>{if(!byId.has(id))throw new Error("Variant no longer exists.");return byId.get(id);});
}
export async function shopInfo(api=admin) {return (await api("query Shop{shop { currencyCode plan {shopifyPlus publicDisplayName}}}")).shop;}
export async function searchVariants(q,after=null) {
  return (await admin("query Products($q:String!,$after:String){productVariants(first:25,query:$q,after:$after){nodes{"+variantFields+"} pageInfo{hasNextPage endCursor}}}",{q,after})).productVariants;
}
export async function configureVariant(v,enabled,campaign) {
  if(enabled&&(!v.inventoryItem?.tracked||v.inventoryPolicy!=="DENY"||!Number.isInteger(v.inventoryQuantity)||v.inventoryQuantity>0||v.product.status!=="ACTIVE"))throw new Error("Use an active, tracked, zero-stock DENY variant before enabling preorder. No inventory changes were made.");
  if(enabled&&!campaign)throw new Error("Select an active campaign.");
  if(!enabled&&(!["pre-order","preorder"].includes(v.fulfillment?.value)||!v.campaign?.value||v.campaign.value==="none"))throw new Error("This variant was not explicitly configured for preorder.");
  const fields=[{ownerId:v.id,namespace:NS,key:"fulfillment_type",type:"single_line_text_field",value:enabled?"pre-order":"temporarily-unavailable",compareDigest:v.fulfillment?.compareDigest??null},{ownerId:v.id,namespace:NS,key:"aura_preorder_campaign",type:"single_line_text_field",value:enabled?campaign:"none",compareDigest:v.campaign?.compareDigest??null}];
  mutation(await admin("mutation Configure($input:[MetafieldsSetInput!]!){metafieldsSet(metafields:$input){metafields{id} userErrors{message field}}}",{input:fields}),"metafieldsSet");
}
export async function listCampaigns(after=null, api=admin) {
  const {metaobjects}=await api("query Campaigns($after:String){metaobjects(type:\"$app:campaign\",first:50,after:$after){nodes{id handle fields{key value}} pageInfo{hasNextPage endCursor}}}",{after});
  return {...metaobjects,nodes:metaobjects.nodes.map(n=>({id:n.id,handle:n.handle,...Object.fromEntries(n.fields.map(f=>[f.key,f.value]))}))};
}
export async function allCampaigns(api=admin) {
  const all=[];let after=null;do{const p=await listCampaigns(after,api);all.push(...p.nodes);after=p.pageInfo.hasNextPage?p.pageInfo.endCursor:null;}while(after);return all;
}
export function campaignOpen(c,now=Date.now()) {return c?.state==="active"&&Date.parse(c.opens_at)<=now&&now<Date.parse(c.closes_at);}
export async function saveCampaign(c) {
  const rate=rateOf(c.rate);
  if(!c.name?.trim()||!Number.isFinite(Date.parse(c.opens_at))||!Number.isFinite(Date.parse(c.closes_at))||Date.parse(c.opens_at)>=Date.parse(c.closes_at)||!["draft","active","closed"].includes(c.state))throw new Error("Campaign name, valid dates and status are required.");
  if(!c.arrival?.trim())throw new Error("Add an approved arrival estimate.");
  const fields=Object.entries({name:c.name.trim(),opens_at:new Date(c.opens_at).toISOString(),closes_at:new Date(c.closes_at).toISOString(),arrival:c.arrival.trim(),rate:String(rate),state:c.state,terms:c.terms?.trim()||"",preapproved:String(c.preapproved===true||c.preapproved==="true")}).map(([key,value])=>({key,value}));
  if(c.id)return mutation(await admin("mutation EditCampaign($id:ID!,$input:MetaobjectUpdateInput!){metaobjectUpdate(id:$id,metaobject:$input){metaobject{id} userErrors{message field}}}",{id:c.id,input:{fields}}),"metaobjectUpdate").metaobject;
  return mutation(await admin("mutation NewCampaign($input:MetaobjectCreateInput!){metaobjectCreate(metaobject:$input){metaobject{id} userErrors{message field}}}",{input:{type:"$app:campaign",fields}}),"metaobjectCreate").metaobject;
}
export function recordOf(d) {try {const r=JSON.parse(d?.record?.value);return r?.version===1&&r?.reference&&Array.isArray(r.items)?r:null;}catch{return null;}}
export async function listRequests(after=null,api=admin) {
  const {draftOrders}=await api("query Requests($after:String,$q:String!){draftOrders(first:25,after:$after,query:$q,reverse:true){nodes{"+draftFields+"} pageInfo{hasNextPage endCursor}}}",{after,q:"tag:"+REQUEST_TAG});
  return {...draftOrders,nodes:draftOrders.nodes.filter(d=>d.tags.includes(TAG)&&recordOf(d))};
}
export async function getRequest(id,api=admin) {
  const {draftOrder:d}=await api("query Request($id:ID!){draftOrder(id:$id){"+draftFields+" order{id name}}}",{id});
  if(!d?.tags.includes(REQUEST_TAG)||!recordOf(d))throw new Error("Preorder not found.");
  const r=recordOf(d);
  if(r.paymentDraftId){
    const {draftOrder:payment}=await api("query Payment($id:ID!){draftOrder(id:$id){id name status tags invoiceUrl invoiceSentAt totalPriceSet{"+moneyFields+"} amountDueNowSet{"+moneyFields+"} order{id name cancelledAt test displayFinancialStatus netPaymentSet{"+moneyFields+"} transactions(first:50){id kind status processedAt test manualPaymentGateway amountSet{"+moneyFields+"}}}}}",{id:r.paymentDraftId});
    if(payment&&(!payment.tags.includes(PAYMENT_TAG)||!payment.tags.includes(r.reference)))throw new Error("Linked payment record mismatch.");
    d.payment=payment;
  }
  return d;
}
export function statusOf(d,now=Date.now()) {
  const r=recordOf(d);if(!r)return "Review required";
  if(d.order||d.status==="COMPLETED")return "Payment review";
  if(r.status==="confirmed"){
    if(r.mode==="native"&&d.payment!==undefined&&(!d.payment?.order||d.payment.order.cancelledAt||d.payment.order.test||d.payment.order.netPaymentSet?.shopMoney?.currencyCode!=="BDT"||cents(d.payment.order.netPaymentSet.shopMoney.amount)<r.depositCents))return "Payment review";
    return "Confirmed";
  }
  if(r.status==="payment_setup")return "Payment review";
  if(d.payment?.order)return "Payment review";
  if(r.status==="expiry_review")return "Expiry review";
  if(r.status==="cancelled")return "Cancelled";
  if(r.status==="expired")return "Expired";
  if(r.deadline&&Date.parse(r.deadline)<=now)return "Expiry review";
  return r.status==="awaiting_deposit"?"Awaiting deposit":"Awaiting review";
}
export async function createRequest(text,api=admin) {
  const p=parseIntake(text),shop=await shopInfo(api);
  if(shop.currencyCode!=="BDT")throw new Error("Only BDT requests are supported.");
  const existing=await api("query Duplicate($q:String!){draftOrders(first:10,query:$q){nodes{id tags record:metafield(namespace:\"custom\",key:\"aura_preorder_record\"){value}}}}",{q:"tag:"+p.reference});
  const found=existing.draftOrders.nodes.find(d=>d.tags.includes(TAG)&&d.tags.includes(p.reference));
  if(found)throw new Error("Request already exists; refresh the worklist instead of creating a duplicate.");
  const variants=await getVariants(p.items.map(i=>i.variantId),api);
  const campaigns=await allCampaigns(api);
  const lines=p.items.map((i,index)=>{
    const v=variants[index],c=campaigns.find(c=>c.handle===v.campaign?.value);
    if(!eligible(v)||!campaignOpen(c))throw new Error("A variant is not currently eligible for preorder: "+v.product.title+" / "+v.title);
    const price=cents(v.price),rate=rateOf(c.rate);
    if(price<=0)throw new Error("A variant has no valid price.");
    return {id:i.variantId,quantity:i.quantity,title:v.product.title,variant:v.title,vendor:v.product.vendor,sku:v.sku||"",unitCents:price,rate,campaign:c.handle,arrival:c.arrival,terms:c.terms||"",directApproval:c.preapproved==="true"};
  });
  const totalCents=lines.reduce((s,l)=>s+l.unitCents*l.quantity,0);
  const depositCents=lines.reduce((s,l)=>s+Math.round(l.unitCents*l.quantity*l.rate/100),0);
  const r={version:1,reference:p.reference,items:lines,totalCents,depositCents,receivedCents:0,status:"review",deadline:null,exportedAt:null,events:[{action:"Request received",at:new Date().toISOString()}]};
  const [firstName,...last]=p.name.split(/\s+/);
  const input={email:p.email,shippingAddress:{firstName,lastName:last.join(" "),address1:p.address,city:p.city,countryCode:"BD",phone:p.phone},lineItems:lines.map(l=>({variantId:l.id,quantity:l.quantity})),tags:[TAG,REQUEST_TAG,p.reference,"aura-preorder-review"],note:"PREORDER REQUEST — do not fulfil. "+p.reference,acceptAutomaticDiscounts:false,allowDiscountCodesInCheckout:false,metafields:[{namespace:NS,key:RECORD,type:"json",value:JSON.stringify(r)}]};
  return mutation(await api("mutation CreateRequest($input:DraftOrderInput!){draftOrderCreate(input:$input){draftOrder{id name} userErrors{message field}}}",{input}),"draftOrderCreate").draftOrder;
}
export async function updateRecord(d,changes,action,api=admin) {
  const r=recordOf(d);
  if(!r)throw new Error("No preorder record.");
  const next={...r,...changes,events:[...r.events.slice(-49),{action,at:new Date().toISOString()}]};
  mutation(await api("mutation Save($input:[MetafieldsSetInput!]!){metafieldsSet(metafields:$input){metafields{id} userErrors{message field}}}",{input:[{ownerId:d.id,namespace:NS,key:RECORD,type:"json",value:JSON.stringify(next),compareDigest:d.record.compareDigest??null}]}),"metafieldsSet");
  return next;
}
export async function openManual(d,reason="") {
  d=await getRequest(d.id);const r=recordOf(d);
  if(d.order||d.status==="COMPLETED"||r.status!=="review")throw new Error("Only new requests can be opened.");
  await updateRecord(d,{status:"awaiting_deposit",deadline:new Date(Date.now()+86400000).toISOString(),mode:"manual"},"Approved for manual deposit"+(reason?": "+reason:""));
}
export async function setException(d,amount,reason) {
  d=await getRequest(d.id);const r=recordOf(d);const depositCents=cents(amount);
  if(r.status!=="review"||d.order||d.invoiceSentAt||!reason.trim()||depositCents>=r.depositCents)throw new Error("A lower deposit and an approval reason are required before opening payment.");
  await updateRecord(d,{depositCents,exceptionReason:reason.trim().slice(0,250)},"Deposit exception approved");
}
// Actual merchandise stays in a separate unpaid draft, never invoiced.
export async function openNative(d,api=admin) {
  d=await getRequest(d.id,api);const r=recordOf(d);
  if(d.order||d.status==="COMPLETED"||r.status!=="review"||r.paymentDraftId||r.depositCents<=0)throw new Error("Only new requests with a positive deposit are eligible.");
  if((await shopInfo(api)).currencyCode!=="BDT")throw new Error("Deposit invoices require BDT.");
  const total=d.totalPriceSet.shopMoney;
  if(total.currencyCode!=="BDT"||cents(total.amount)!==r.totalCents)throw new Error("Merchandise draft total differs from the quoted merchandise amount. Review taxes and shipping first.");
  const deadline=new Date(Date.now()+86400000).toISOString();
  await updateRecord(d,{status:"payment_setup",mode:"native",deadline},"Deposit invoice setup started",api);
  const payment=mutation(await api("mutation DepositInvoice($input:DraftOrderInput!){draftOrderCreate(input:$input){draftOrder{id name amountDueNowSet{shopMoney{amount currencyCode}} totalPriceSet{shopMoney{amount currencyCode}}} userErrors{message field}}}",{input:{
    email:d.email, tags:[TAG,PAYMENT_TAG,r.reference],note:"Advance deposit only. No merchandise dispatch. Preorder "+r.reference,
    customAttributes:[{key:"Aura preorder",value:r.reference},{key:"Aura request draft",value:d.id}],
    acceptAutomaticDiscounts:false,allowDiscountCodesInCheckout:false,
    lineItems:[{title:"Advance deposit — "+r.reference,quantity:1,originalUnitPriceWithCurrency:{amount:(r.depositCents/100).toFixed(2),currencyCode:"BDT"},requiresShipping:false,taxable:false}]
  }}),"draftOrderCreate").draftOrder;
  d=await getRequest(d.id,api);
  const amounts=[payment.amountDueNowSet.shopMoney,payment.totalPriceSet.shopMoney];
  const exact=amounts.every(p=>p.currencyCode==="BDT"&&cents(p.amount)===r.depositCents);
  await updateRecord(d,{paymentDraftId:payment.id,status:exact?"awaiting_deposit":"payment_setup"},"Deposit invoice created"+(exact?"":" — amount mismatch, invoice blocked"),api);
  if(!exact)throw new Error("Native deposit-only invoice does not match the amount. Invoice NOT sent.");
}
export async function sendInvoice(d,api=admin) {
  d=await getRequest(d.id,api);const r=recordOf(d),payment=d.payment;
  if(d.order||!payment||payment.order||payment.status==="COMPLETED"||r.mode!=="native"||r.status!=="awaiting_deposit"||Date.parse(r.deadline)<=Date.now()||payment.amountDueNowSet.shopMoney.currencyCode!=="BDT"||cents(payment.amountDueNowSet.shopMoney.amount)!==r.depositCents||payment.totalPriceSet.shopMoney.currencyCode!=="BDT"||cents(payment.totalPriceSet.shopMoney.amount)!==r.depositCents)throw new Error("Invoice cannot be sent safely.");
  mutation(await api("mutation Invoice($id:ID!,$email:EmailInput!){draftOrderInvoiceSend(id:$id,email:$email){draftOrder{id invoiceSentAt} userErrors{message field}}}",{id:payment.id,email:{subject:"Aura preorder "+r.reference+" — deposit due",customMessage:"Complete your advance deposit before "+new Date(r.deadline).toLocaleString("en-GB",{timeZone:"Asia/Dhaka"})+" Bangladesh time. This is a deposit only, not an order for immediate dispatch. Remaining merchandise balance: "+format(r.totalCents-r.depositCents)+" plus approved delivery charges."}}),"draftOrderInvoiceSend");
}
export async function verifyManual(d,amount,reference) {
  d=await getRequest(d.id);const r=recordOf(d);const received=cents(amount);
  if(d.order||d.status==="COMPLETED"||r.status!=="awaiting_deposit"||r.mode!=="manual"||!reference.trim()||Date.parse(r.deadline)<=Date.now()||received<r.depositCents||received>r.totalCents)throw new Error("Verify the deadline, amount and settlement reference. Late payments require reconciliation.");
  await updateRecord(d,{receivedCents:received,paymentReference:reference.trim().slice(0,100),status:"confirmed",confirmedAt:new Date().toISOString()},"Manual settlement verified by staff; no Shopify paid status changed");
}
export function settledOnTime(order,r) {
  if(!order||order.test||order.cancelledAt||order.displayFinancialStatus!=="PAID"||order.netPaymentSet?.shopMoney?.currencyCode!=="BDT"||cents(order.netPaymentSet.shopMoney.amount)!==r.depositCents||!r.deadline)return false;
  const deadline=Date.parse(r.deadline);if(!Number.isFinite(deadline))return false;
  const receipts=(order.transactions||[]).filter(t=>!t.test&&!t.manualPaymentGateway&&t.status==="SUCCESS"&&["SALE","CAPTURE"].includes(t.kind)&&t.amountSet?.shopMoney?.currencyCode==="BDT"&&Number.isFinite(Date.parse(t.processedAt))&&Date.parse(t.processedAt)<=deadline);
  return receipts.reduce((sum,t)=>sum+cents(t.amountSet.shopMoney.amount),0)>=r.depositCents;
}
export async function reconcileNative(d,api=admin) {
  d=await getRequest(d.id,api);const r=recordOf(d),order=d.payment?.order;
  if(d.order||r.mode!=="native"||!["awaiting_deposit","expiry_review"].includes(r.status)||!settledOnTime(order,r))throw new Error("No exact, on-time verified deposit transaction. Review gateway settlement or refund manually.");
  await updateRecord(d,{status:"confirmed",receivedCents:r.depositCents,confirmedAt:new Date().toISOString(),paymentOrderId:order.id},"Shopify deposit-only order verified; merchandise request remains separate",api);
}
export async function closeRequest(d,status,reason) {
  d=await getRequest(d.id);const r=recordOf(d);
  if(!["expired","cancelled"].includes(status)||!reason.trim()||d.order||d.status==="COMPLETED"||r.status==="confirmed"||["expired","cancelled"].includes(r.status)||r.receivedCents>0||r.mode==="native"||d.invoiceSentAt||status==="expired"&&(!r.deadline||Date.parse(r.deadline)>Date.now()))throw new Error("Cannot close an active invoice, paid request or unexpired request. Reconcile in Shopify first.");
  await updateRecord(d,{status,closeReason:reason.trim().slice(0,250)},"Request "+status);
}
export function csvCell(v) {let s=String(v??"");if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
export function exportRows(drafts) {
  const rows=[["Reference","Line key","Designer","SKU","Variant","Product","Quantity","Unit BDT","Line BDT","Request deposit BDT","Request received BDT","Request balance BDT","Campaign","Arrival","Confirmation date"]];
  for(const d of drafts){const r=recordOf(d);if(!r||r.status!=="confirmed"||!r.confirmedAt||r.receivedCents<r.depositCents||d.order||d.status==="COMPLETED"||statusOf(d)!=="Confirmed")continue;
    for(const [index,l] of r.items.entries())rows.push([r.reference,r.reference+"-"+(index+1),l.vendor,l.sku,l.variant,l.title,l.quantity,(l.unitCents/100).toFixed(2),(l.unitCents*l.quantity/100).toFixed(2),...(index===0?[(r.depositCents/100).toFixed(2),(r.receivedCents/100).toFixed(2),((r.totalCents-r.receivedCents)/100).toFixed(2)]:["","",""]),l.campaign,l.arrival,r.confirmedAt]);
  }
  return rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
}

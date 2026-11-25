import * as storage from "./storage.mjs";
import {remainingQuantity,payableTotal,netReceived,balanceDue,creditDue,procurementChange,cancelLine,financialEntry,completeRequest,progressOf} from "./lifecycle.mjs";
export const TAG = "aura-preorder";
export const PAYMENT_TAG = "aura-preorder-payment";
export const REQUEST_TAG = "aura-preorder-request";
export const NS = "custom";
export const RECORD = "aura_preorder_record";
export const API_VERSION = "2026-07";
const moneyFields = "shopMoney { amount currencyCode }";
const transactionFields="id name cancelledAt test tags customAttributes{key value} displayFinancialStatus netPaymentSet{"+moneyFields+"} transactions(first:50){id kind status processedAt test manualPaymentGateway amountSet{"+moneyFields+"}}";
const variantFields = "id title sku price image { url altText } inventoryPolicy inventoryQuantity inventoryItem { tracked } product { id title vendor handle status hasOnlyDefaultVariant featuredImage { url altText } fulfillment: metafield(namespace:\"custom\",key:\"fulfillment_type\") { value } } fulfillment: metafield(namespace:\"custom\",key:\"fulfillment_type\") { value compareDigest } campaign: metafield(namespace:\"custom\",key:\"aura_preorder_campaign\") { value compareDigest } display: metafield(namespace:\"custom\",key:\"aura_preorder_display\") {value compareDigest} rate: metafield(namespace:\"custom\",key:\"aura_preorder_rate\"){value compareDigest} productRate: product { rate: metafield(namespace:\"custom\",key:\"aura_preorder_rate\"){value} }";
const draftFields = "id name createdAt status invoiceSentAt tags email customer {id} shippingAddress { name address1 address2 city phone } totalPriceSet { "+moneyFields+" } amountDueNowSet { "+moneyFields+" } record: metafield(namespace:\"custom\",key:\"aura_preorder_record\") { value compareDigest }";
const adminWriteListeners=new Set();
export function subscribeAdminWrites(listener){adminWriteListeners.add(listener);return ()=>adminWriteListeners.delete(listener);}
export async function admin(query, variables = {}) {
  const writes=/^\s*mutation\b/.test(query);
  try{
    const res = await fetch("shopify:admin/api/"+API_VERSION+"/graphql.json", {method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify({query,variables})});
    const body = await res.json();
    if (!res.ok || body.errors?.length || !body.data) throw new Error(body.errors?.map(e=>e.message).join("; ") || "Shopify API request failed.");
    return body.data;
  }finally{if(writes)for(const listener of adminWriteListeners){try{listener();}catch{}}}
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
export function rateOf(value) { const n=Number(value); if(!Number.isInteger(n)||n<1||n>100)throw new Error("Deposit must be 1–100%.");return n; }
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
export async function configureVariant(v,enabled,campaign,options={},api=admin) {
  if(enabled&&(!v.inventoryItem?.tracked||v.inventoryPolicy!=="DENY"||!Number.isInteger(v.inventoryQuantity)||v.inventoryQuantity>0||v.product.status!=="ACTIVE"))throw new Error("Use an active, tracked, zero-stock DENY variant before enabling preorder. No inventory changes were made.");
  if(enabled&&!campaign)throw new Error("Select a campaign.");
  const c=enabled?(await allCampaigns(api)).find(c=>c.handle===campaign):null;
  if(enabled&&(!c||c.state==="closed"))throw Error("Select an existing non-closed campaign.");
  const override=options.rate===undefined?(v.rate?.value||"0"):String(options.rate||"0");
  if(override!=="0")rateOf(override);
  const limit=storage.boundedInt(options.limit??(safeDisplay(v).limit||0));
  const cfg=enabled?{campaign:c.handle,state:c.state,opensAt:c.opens_at,closesAt:c.closes_at,arrival:c.arrival,visibility:c.visibility==="private"?"private":"public",rate:resolveRate({...v,rate:{value:override}},c,await storage.getSettings(api)),limit}:null;
  if(!enabled&&(!["pre-order","preorder"].includes(v.fulfillment?.value)||!v.campaign?.value||v.campaign.value==="none"))throw new Error("This variant was not explicitly configured for preorder.");
  const fields=[{ownerId:v.id,namespace:NS,key:"fulfillment_type",type:"single_line_text_field",value:enabled?"pre-order":"temporarily-unavailable",compareDigest:v.fulfillment?.compareDigest??null},{ownerId:v.id,namespace:NS,key:"aura_preorder_campaign",type:"single_line_text_field",value:enabled?campaign:"none",compareDigest:v.campaign?.compareDigest??null}];
  fields.push({ownerId:v.id,namespace:NS,key:"aura_preorder_display",type:"json",value:JSON.stringify(cfg||{state:"closed"}),compareDigest:v.display?.compareDigest??null},{ownerId:v.id,namespace:NS,key:"aura_preorder_rate",type:"number_integer",value:override,compareDigest:v.rate?.compareDigest??null});
  const index=await storage.readPrivate(api,["catalog_index_v1"]),f=index.fields[0],current=f.value;
  const ids=new Set(Array.isArray(current?.ids)?current.ids:[]),assignments={...(current?.assignments||{})};if(enabled){ids.add(v.id);assignments[v.id]=campaign;}else{ids.delete(v.id);delete assignments[v.id];}
  fields.push(storage.privateWrite(index.owner,f,{version:1,complete:catalogIndexValid(current),ids:[...ids],assignments,builtAt:current?.builtAt||null,updatedAt:new Date().toISOString()}));
  await storage.atomicWrite(api,fields);
}
export async function setProductRate(productId,rate,api=admin){const value=Number(rate||0);if(value)rateOf(value);const {product}=await api("query ProductRate($id:ID!){product(id:$id){id rate:metafield(namespace:\"custom\",key:\"aura_preorder_rate\"){value compareDigest}}}",{id:productId});if(!product)throw Error("Product unavailable.");await storage.atomicWrite(api,[{ownerId:product.id,namespace:NS,key:"aura_preorder_rate",type:"number_integer",value:String(value),compareDigest:product.rate?.compareDigest??null}]);}
export async function variantsForProducts(ids,api=admin){const all=[];for(const id of ids){if(!/^gid:\/\/shopify\/Product\/\d+$/.test(id))throw Error("Invalid product ID.");let after=null;do{const {product}=await api("query ProductVariants($id:ID!,$after:String){product(id:$id){variants(first:50,after:$after){nodes{"+variantFields+"} pageInfo{hasNextPage endCursor}}}}",{id,after});if(!product)throw Error("Product unavailable.");all.push(...product.variants.nodes);if(all.length>500)throw Error("Select at most 500 variants per bulk operation.");after=product.variants.pageInfo.hasNextPage?product.variants.pageInfo.endCursor:null;}while(after);}return all;}
export async function configureBulk(ids,campaign,enabled,options={},api=admin){if(!ids.length||ids.length>500)throw Error("Select 1–500 variants.");const results=[];for(let i=0;i<ids.length;i+=50){const variants=await getVariants(ids.slice(i,i+50),api);for(const v of variants){try{await configureVariant(v,enabled,campaign,options,api);results.push({id:v.id,title:v.product.title+" / "+v.title,ok:true});}catch(e){results.push({id:v.id,title:v.product.title+" / "+v.title,ok:false,message:e.message});}}}return results;}
export async function campaignVariants(handle,api=admin){const selected=[];let after=null;do{const p=(await api("query CampaignVariants($after:String){productVariants(first:100,after:$after){nodes{"+variantFields+"} pageInfo{hasNextPage endCursor}}}",{after})).productVariants;selected.push(...p.nodes.filter(v=>v.campaign?.value===handle));after=p.pageInfo.hasNextPage?p.pageInfo.endCursor:null;}while(after);return selected;}
export async function refreshCampaignDisplay(c,api=admin){const variants=await campaignVariants(c.handle,api),settings=await storage.getSettings(api);let updated=0,failed=[];for(const v of variants){try{const config={campaign:c.handle,state:c.state,opensAt:c.opens_at,closesAt:c.closes_at,arrival:c.arrival,rate:resolveRate(v,c,settings),limit:storage.boundedInt(safeDisplay(v).limit),visibility:c.visibility==="private"?"private":"public"};await storage.atomicWrite(api,[{ownerId:v.id,namespace:NS,key:"aura_preorder_display",type:"json",value:JSON.stringify(config),compareDigest:v.display?.compareDigest??null}]);updated++;}catch(e){failed.push({id:v.id,message:e.message});}}return {updated,failed};}
export function safeDisplay(v){try{return JSON.parse(v.display?.value||"{}")||{};}catch{return {};}}
export function resolveRate(v,c,settings){return rateOf(Number(v.rate?.value)||Number(v.productRate?.rate?.value)||Number(c.rate)||settings.defaultRate);}
export async function listCampaigns(after=null, api=admin) {
  const {metaobjects}=await api("query Campaigns($after:String){metaobjects(type:\"$app:campaign\",first:50,after:$after){nodes{id handle fields{key value}} pageInfo{hasNextPage endCursor}}}",{after});
  return {...metaobjects,nodes:metaobjects.nodes.map(n=>({id:n.id,handle:n.handle,...Object.fromEntries(n.fields.map(f=>[f.key,f.value]))}))};
}
export async function allCampaigns(api=admin) {
  const all=[];let after=null;do{const p=await listCampaigns(after,api);all.push(...p.nodes);after=p.pageInfo.hasNextPage?p.pageInfo.endCursor:null;}while(after);return all;
}
export function campaignOpen(c,now=Date.now()) {return c?.state==="active"&&Date.parse(c.opens_at)<=now&&now<Date.parse(c.closes_at);}
export async function saveCampaign(c) {
  const rate=Number(c.rate||0);if(rate)rateOf(rate);
  if(!c.name?.trim()||!Number.isFinite(Date.parse(c.opens_at))||!Number.isFinite(Date.parse(c.closes_at))||Date.parse(c.opens_at)>=Date.parse(c.closes_at)||!["draft","active","closed"].includes(c.state))throw new Error("Campaign name, valid dates and status are required.");
  if(!c.arrival?.trim())throw new Error("Add an approved arrival estimate.");
  const fields=Object.entries({name:c.name.trim(),opens_at:new Date(c.opens_at).toISOString(),closes_at:new Date(c.closes_at).toISOString(),arrival:c.arrival.trim(),rate:String(rate),state:c.state,terms:c.terms?.trim()||"",preapproved:String(c.preapproved===true||c.preapproved==="true"),capacity:String(storage.boundedInt(c.capacity)),customer_limit:String(storage.boundedInt(c.customer_limit)),variant_limit:String(storage.boundedInt(c.variant_limit)),visibility:c.visibility==="private"?"private":"public"}).map(([key,value])=>({key,value}));
  if(c.id)return mutation(await admin("mutation EditCampaign($id:ID!,$input:MetaobjectUpdateInput!){metaobjectUpdate(id:$id,metaobject:$input){metaobject{id} userErrors{message field}}}",{id:c.id,input:{fields}}),"metaobjectUpdate").metaobject;
  return mutation(await admin("mutation NewCampaign($input:MetaobjectCreateInput!){metaobjectCreate(metaobject:$input){metaobject{id} userErrors{message field}}}",{input:{type:"$app:campaign",fields}}),"metaobjectCreate").metaobject;
}
export function recordOf(d) {try {const r=JSON.parse(d?.record?.value);return r?.version===1&&r?.reference&&Array.isArray(r.items)?r:null;}catch{return null;}}
export async function listRequests(after=null,api=admin,customerId=null) {
  const {draftOrders}=await api("query Requests($after:String,$q:String!){draftOrders(first:25,after:$after,query:$q,reverse:true){nodes{"+draftFields+"} pageInfo{hasNextPage endCursor}}}",{after,q:"tag:"+REQUEST_TAG+(customerId?" customer_id:"+customerId.split("/").pop():"")});
  return {...draftOrders,nodes:draftOrders.nodes.filter(d=>d.tags.includes(REQUEST_TAG)&&recordOf(d)&&(!customerId||d.customer?.id===customerId))};
}
export async function getRequest(id,api=admin,{withEntities=false}={}) {
  const entities=withEntities?" lineItems(first:25){nodes{variant{id image{url altText} product{id title featuredImage{url altText}}}}}":"";
  const {draftOrder:d}=await api("query Request($id:ID!){draftOrder(id:$id){"+draftFields+" order{id name}"+entities+"}}",{id});
  if(!d?.tags.includes(REQUEST_TAG)||!recordOf(d))throw new Error("Preorder not found.");
  const r=recordOf(d);
  if(r.paymentDraftId){
    const {draftOrder:payment}=await api("query Payment($id:ID!){draftOrder(id:$id){id name status tags invoiceUrl invoiceSentAt totalPriceSet{"+moneyFields+"} amountDueNowSet{"+moneyFields+"} order{"+transactionFields+"}}}",{id:r.paymentDraftId});
    if(payment&&(!payment.tags.includes(PAYMENT_TAG)||!payment.tags.includes(r.reference)))throw new Error("Linked payment record mismatch.");
    d.payment=payment;
    if(!payment){const {orders}=await api("query FindDeposit($q:String!){orders(first:10,query:$q){nodes{"+transactionFields+"}}}",{q:"tag:"+PAYMENT_TAG+" tag:"+r.reference});const matches=orders.nodes.filter(o=>o.tags.includes(PAYMENT_TAG)&&o.tags.includes(r.reference)&&o.customAttributes.some(a=>a.key==="Aura request draft"&&a.value===d.id));if(matches.length>1)throw Error("Multiple deposit orders match this request.");if(matches.length===1)d.payment={order:matches[0],status:"COMPLETED",tags:[PAYMENT_TAG,r.reference]};}
  }
  return d;
}
export async function requestCancellation(id,reason,api=admin){const d=await getRequest(id,api),r=recordOf(d);if(!["review","awaiting_deposit","confirmed","expiry_review"].includes(r.status)||r.customerCancellationRequestedAt)throw Error("Cancellation is unavailable or already requested.");if(typeof reason!=="string"||!reason.trim())throw Error("Cancellation reason required.");return updateRecord(d,{customerCancellationRequestedAt:new Date().toISOString(),customerCancellationReason:reason.trim().slice(0,250)},"Customer requested cancellation; staff review required",api);}
export function statusOf(d,now=Date.now()) {
  const r=recordOf(d);if(!r)return "Review required";
  if(d.order||d.status==="COMPLETED")return "Payment review";
  if(["confirmed","completed"].includes(r.status)){
    if(r.mode==="native"&&d.payment!==undefined&&(!d.payment?.order||d.payment.order.cancelledAt||d.payment.order.test||d.payment.order.netPaymentSet?.shopMoney?.currencyCode!=="BDT"||cents(d.payment.order.netPaymentSet.shopMoney.amount)!==(r.nativeDepositCents||r.depositCents)-(r.nativeRefundedCents||0)))return "Payment review";
    return r.status==="completed"?"Completed":"Confirmed";
  }
  if(r.status==="payment_setup")return "Payment review";
  if(d.payment?.order)return "Payment review";
  if(r.status==="expiry_review")return "Expiry review";
  if(r.status==="cancelled")return "Cancelled";
  if(r.status==="expired")return "Expired";
  if(r.deadline&&Date.parse(r.deadline)<=now)return "Expiry review";
  return r.status==="awaiting_deposit"?"Awaiting deposit":"Awaiting review";
}
export async function quoteRequest(p,api=admin,options={}){
  const shop=await shopInfo(api);if(shop.currencyCode!=="BDT")throw Error("Preorders require BDT shop currency.");const settings=await storage.getSettings(api);if(p.items.length>settings.maxPerRequest)throw Error("Too many variants for the current request limit.");
  const variants=await getVariants(p.items.map(i=>i.variantId),api);
  const campaigns=await allCampaigns(api);
  const lines=p.items.map((i,index)=>{
    const v=variants[index],c=campaigns.find(c=>c.handle===v.campaign?.value);
    if(!eligible(v)||!campaignOpen(c)||options.guest&&c.visibility==="private")throw new Error("A variant is not currently eligible for preorder: "+v.product.title+" / "+v.title);
    const price=cents(v.price),rate=resolveRate(v,c,settings);
    if(price<=0)throw new Error("A variant has no valid price.");
    return {id:i.variantId,quantity:i.quantity,title:v.product.title,handle:v.product.handle,variant:v.title,vendor:v.product.vendor,sku:v.sku||"",unitCents:price,rate,campaign:c.handle,campaignId:c.id,limit:storage.boundedInt(safeDisplay(v).limit),arrival:c.arrival,terms:c.terms||"",directApproval:c.preapproved==="true"};
  });
  if(new Set(lines.map(l=>l.campaignId)).size>23)throw Error("Limit each request to 23 campaigns.");
  const totalCents=lines.reduce((s,l)=>s+l.unitCents*l.quantity,0);
  const depositCents=lines.reduce((s,l)=>s+Math.round(l.unitCents*l.quantity*l.rate/100),0);
  return {lines,campaigns,totalCents,depositCents};
}
export async function createRequest(text,api=admin,options={}) {
  const p=parseIntake(text),shop=await shopInfo(api);
  if(shop.currencyCode!=="BDT")throw new Error("Only BDT requests are supported.");
  const existing=await api("query Duplicate($q:String!){draftOrders(first:10,query:$q){nodes{id tags record:metafield(namespace:\"custom\",key:\"aura_preorder_record\"){value}}}}",{q:"tag:"+p.reference});
  const found=existing.draftOrders.nodes.find(d=>d.tags.includes(TAG)&&d.tags.includes(p.reference));
  if(found)throw new Error("Request already exists; refresh the worklist instead of creating a duplicate.");
  const {lines,campaigns,totalCents,depositCents}=await quoteRequest(p,api,options);
  if(options.validateQuote&&!options.validateQuote({lines,totalCents,depositCents}))throw Error("Quote changed or expired; review the current deposit before submitting.");
  const customerId=options.customerId;
  if(customerId&&!/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId))throw Error("Invalid customer ID.");
  if(customerId){const {customer}=await api("query Customer($id:ID!){customer(id:$id){id defaultEmailAddress{emailAddress}}}",{id:customerId});if(!customer||customer.defaultEmailAddress?.emailAddress?.toLowerCase()!==p.email.toLowerCase())throw Error("Use the verified account email for account-linked preorders.");}
  const createdAt=new Date().toISOString();
  const r={version:1,reference:p.reference,source:["Showroom","WhatsApp","Facebook","Phone","Other"].includes(options.source)?options.source:"Online Store",items:lines,totalCents,depositCents,receivedCents:0,refundedCents:0,status:"review",deadline:null,exportedAt:null,procurementRevision:0,ledger:[],events:[{action:"Request received",at:createdAt}]};
  await storage.claimRequest(api,r,createdAt);
  await storage.reserveCapacity(api,campaigns,lines,p.reference,p.email);
  const [firstName,...last]=p.name.split(/\s+/);
  const input={email:p.email,...(customerId?{purchasingEntity:{customerId}}:{}),shippingAddress:{firstName,lastName:last.join(" "),address1:p.address,city:p.city,countryCode:"BD",phone:p.phone},lineItems:lines.map(l=>({variantId:l.id,quantity:l.quantity})),tags:[TAG,REQUEST_TAG,p.reference,"aura-preorder-review"],note:"PREORDER REQUEST — do not fulfil. "+p.reference,acceptAutomaticDiscounts:false,allowDiscountCodesInCheckout:false,metafields:[{namespace:NS,key:RECORD,type:"json",value:JSON.stringify(r)}]};
  const draft=mutation(await api("mutation CreateRequest($input:DraftOrderInput!){draftOrderCreate(input:$input){draftOrder{id name} userErrors{message field}}}",{input}),"draftOrderCreate").draftOrder;
  await storage.linkRequest(api,r.reference,draft.id,customerId);return draft;
}
export async function updateRecord(d,changes,action,api=admin,extraWrites=[]) {
  const r=recordOf(d);
  if(!r)throw new Error("No preorder record.");
  if(r.events.length>=500)throw Error("Activity history is full; reconcile/archive before updating.");
  const next={...r,...changes,events:[...r.events,{action,at:new Date().toISOString()}]};
  const durable=await storage.recordWrite(api,d,next);
  await storage.atomicWrite(api,[{ownerId:d.id,namespace:NS,key:RECORD,type:"json",value:JSON.stringify(next),compareDigest:d.record.compareDigest??null},durable,...extraWrites]);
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
  if(d.order||d.status==="COMPLETED"||r.status!=="review"||r.paymentDraftId||r.depositCents<=0||r.customerCancellationRequestedAt)throw new Error("Only new requests with a positive deposit are eligible.");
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
export async function sendInvoice(d,api=admin,options={}) {
  d=await getRequest(d.id,api);const r=recordOf(d),payment=d.payment;
  if(d.order||!payment||payment.order||payment.status==="COMPLETED"||r.customerCancellationRequestedAt||r.mode!=="native"||r.status!=="awaiting_deposit"||Date.parse(r.deadline)<=Date.now()||payment.amountDueNowSet.shopMoney.currencyCode!=="BDT"||cents(payment.amountDueNowSet.shopMoney.amount)!==r.depositCents||payment.totalPriceSet.shopMoney.currencyCode!=="BDT"||cents(payment.totalPriceSet.shopMoney.amount)!==r.depositCents)throw new Error("Invoice cannot be sent safely.");
  mutation(await api("mutation Invoice($id:ID!,$email:EmailInput!){draftOrderInvoiceSend(id:$id,email:$email){draftOrder{id invoiceSentAt} userErrors{message field}}}",{id:payment.id,email:{subject:"Aura preorder "+r.reference+" — deposit due",customMessage:"Complete your advance deposit before "+new Date(r.deadline).toLocaleString("en-GB",{timeZone:"Asia/Dhaka"})+" Bangladesh time. This is a deposit only, not an order for immediate dispatch. Remaining merchandise balance: "+format(r.totalCents-r.depositCents)+" plus approved delivery charges."+(options.recoveryUrl?"\nView your preorder: "+options.recoveryUrl:"")}}),"draftOrderInvoiceSend");
}
export async function verifyManual(d,amount,reference) {
  d=await getRequest(d.id);const r=recordOf(d);const received=cents(amount);
  if(d.order||d.status==="COMPLETED"||r.status!=="awaiting_deposit"||r.mode!=="manual"||!reference.trim()||Date.parse(r.deadline)<=Date.now()||received<r.depositCents||received>r.totalCents)throw new Error("Verify the deadline, amount and settlement reference. Late payments require reconciliation.");
  await updateRecord(d,{receivedCents:received,paymentReference:reference.trim().slice(0,100),status:"confirmed",confirmedAt:new Date().toISOString()},"Manual settlement verified by staff; no Shopify paid status changed",admin,[await storage.transactionWrite(admin,reference.trim().slice(0,100),"manual",r.reference)]);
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
  await updateRecord(d,{status:"confirmed",receivedCents:r.depositCents,confirmedAt:new Date().toISOString(),paymentOrderId:order.id,nativeDepositCents:r.depositCents},"Shopify deposit-only order verified; merchandise request remains separate",api,[await storage.transactionWrite(api,order.id,"shopify_order",r.reference)]);
}
export async function closeRequest(d,status,reason) {
  d=await getRequest(d.id);const r=recordOf(d);
  if(!["expired","cancelled"].includes(status)||!reason.trim()||d.order||d.status==="COMPLETED"||r.status==="confirmed"||["expired","cancelled"].includes(r.status)||r.receivedCents>0||r.mode==="native"||d.invoiceSentAt||status==="expired"&&(!r.deadline||Date.parse(r.deadline)>Date.now()))throw new Error("Cannot close an active invoice, paid request or unexpired request. Reconcile in Shopify first.");
  await updateRecord(d,{status,closeReason:reason.trim().slice(0,250)},"Request "+status,admin,await storage.capacityReleaseWrites(admin,r,[]));
}
export async function changeProcurement(id,line,ordered,received,reason,api=admin){const d=await getRequest(id,api),r=recordOf(d);if(d.order)throw Error("Unexpected merchandise order.");return updateRecord(d,procurementChange(r,line,ordered,received,reason),"Procurement quantities updated",api);}
export async function cancelItem(id,line,quantity,reason,api=admin){const d=await getRequest(id,api),r=recordOf(d);if(d.order)throw Error("Unexpected merchandise order.");const changes=cancelLine(r,line,quantity,reason);return updateRecord(d,changes,"Uncommitted units cancelled; review outstanding refund",api,await storage.capacityReleaseWrites(api,r,changes.items));}
export async function recordSettlement(id,input,api=admin){const d=await getRequest(id,api),r=recordOf(d);if(d.order)throw Error("Unexpected merchandise order.");if(input.kind==="refund"&&r.mode==="native"){const t=d.payment?.order?.transactions?.find(t=>t.id===input.reference);if(!t||t.test||t.status!=="SUCCESS"||t.kind!=="REFUND"||t.amountSet?.shopMoney?.currencyCode!=="BDT"||cents(t.amountSet.shopMoney.amount)!==cents(input.amount))throw Error("Provide the exact successful native Shopify refund transaction ID and amount.");input={...input,source:"shopify"};}else input={...input,source:"manual"};const changes=financialEntry(r,input);return updateRecord(d,changes,"Verified "+input.kind+" recorded; no new charge/refund initiated",api,[await storage.transactionWrite(api,String(input.reference).trim().slice(0,250),input.source,r.reference)]);}
export async function finishRequest(id,reason,api=admin){const d=await getRequest(id,api),r=recordOf(d);if(d.order||statusOf(d)!=="Confirmed")throw Error("Reconcile payment before closing.");return updateRecord(d,completeRequest(r,reason),"Manual handoff and final settlement completed",api);}
export async function finalizeExpiry(id,reason,api=admin){const d=await getRequest(id,api),r=recordOf(d);if(d.order||d.payment?.order||r.status!=="expiry_review"||!r.deadline||Date.parse(r.deadline)>Date.now()||r.receivedCents||!reason?.trim()||r.mode==="native"&&(!r.invoiceClosedAt||d.payment))throw Error("Verify payment and invoice closure before final expiry.");return updateRecord(d,{status:"expired",closeReason:reason.trim().slice(0,250)},"Expiry reconciled",api,await storage.capacityReleaseWrites(api,r,[]));}
export function csvCell(v) {let s=String(v??"");if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
export function exportRows(drafts) {
  const rows=[["Reference","Line key","Designer","SKU","Variant","Product","Quantity","Unit BDT","Line BDT","Request deposit BDT","Request received BDT","Request balance BDT","Campaign","Arrival","Confirmation date","Revision","Ordered","Received","Cancelled"]];
  for(const d of drafts){const r=recordOf(d);if(!r||!["confirmed","completed"].includes(r.status)||!r.confirmedAt||r.receivedCents<r.depositCents||d.order||d.status==="COMPLETED"||!["Confirmed","Completed"].includes(statusOf(d)))continue;
    for(const [index,l] of r.items.entries())rows.push([r.reference,r.reference+"-"+(index+1),l.vendor,l.sku,l.variant,l.title,remainingQuantity(l),(l.unitCents/100).toFixed(2),(l.unitCents*remainingQuantity(l)/100).toFixed(2),...(index===0?[(r.depositCents/100).toFixed(2),(netReceived(r)/100).toFixed(2),(balanceDue(r)/100).toFixed(2)]:["","",""]),l.campaign,l.arrival,r.confirmedAt,r.procurementRevision||0,l.orderedQuantity||0,l.receivedQuantity||0,l.cancelledQuantity||0]);
  }
  return rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
}

// Read only: scan lightweight assignment data once, then fetch full data only for assigned/explicit preorder variants.
// Does not rely on merchant-enabled metafield filtering, which can otherwise silently return unfiltered results.
export async function configuredVariants(api=admin,{onProgress}={}){
  let after=null,ids=[],seen=new Set(),pages=0,checked=0;
  do{
    if(++pages>250)throw Error("Catalog exceeds the supported 25,000-variant scan limit. Contact support.");
    const {productVariants:p}=await api('query ConfiguredVariants($after:String){productVariants(first:100,after:$after,reverse:true){nodes{id campaign:metafield(namespace:"custom",key:"aura_preorder_campaign"){value} fulfillment:metafield(namespace:"custom",key:"fulfillment_type"){value} product{fulfillment:metafield(namespace:"custom",key:"fulfillment_type"){value}}} pageInfo{hasNextPage endCursor}}}',{after});
    for(const v of p.nodes){const state=String(v.fulfillment?.value||v.product?.fulfillment?.value||"").trim().toLowerCase().replace(/[_ ]/g,"-");if((v.campaign?.value&&v.campaign.value!=="none"||["preorder","pre-order"].includes(state))&&!seen.has(v.id)){ids.push(v.id);seen.add(v.id);}}
    checked+=p.nodes.length;onProgress?.({checked,found:ids.length});
    const next=p.pageInfo.hasNextPage?p.pageInfo.endCursor:null;
    if(p.pageInfo.hasNextPage&&(!next||next===after))throw Error("Shopify catalog pagination could not continue.");
    after=next;
  }while(after);
  const rows=[];for(let i=0;i<ids.length;i+=50)rows.push(...await getVariants(ids.slice(i,i+50),api));
  return rows;
}

// Compact admin index projection. Full getRequest remains the authority for actions.
export async function listAdminRequests(after=null,api=admin,customerId=null){
 if(customerId&&!/^gid:\/\/shopify\/Customer\/\d+$/.test(customerId))throw Error("Invalid customer resource.");
 const {draftOrders:p}=await api('query AdminRequests($after:String,$q:String!){draftOrders(first:25,after:$after,query:$q,reverse:true){nodes{id name createdAt status tags email customer{id} shippingAddress{name} order{id name} record:metafield(namespace:"custom",key:"aura_preorder_record"){value}} pageInfo{hasNextPage endCursor}}}',{after,q:"tag:"+REQUEST_TAG+(customerId?" customer_id:"+customerId.split("/").pop():"")});
 return {...p,nodes:p.nodes.filter(d=>d.tags.includes(REQUEST_TAG)&&recordOf(d)&&(!customerId||d.customer?.id===customerId))};
}

const CATALOG_KEY="catalog_index_v1";
const gidPattern=/^gid:\/\/shopify\/ProductVariant\/\d+$/;
function isConfigured(v){const state=String(v.fulfillment?.value||v.product?.fulfillment?.value||"").trim().toLowerCase().replace(/[_ ]/g,"-");return (v.campaign?.value&&v.campaign.value!=="none")||["preorder","pre-order"].includes(state);}
export function catalogIndexValid(value){return value?.version===1&&value.complete===true&&Array.isArray(value.ids)&&value.ids.length<=25000&&value.assignments&&typeof value.assignments==="object"&&value.ids.every(id=>gidPattern.test(id)&&Object.hasOwn(value.assignments,id));}
export async function getIndexedVariants(ids,api=admin){
 const rows=[];
 for(let i=0;i<ids.length;i+=50){const batch=ids.slice(i,i+50),data=await api("query IndexedVariants($ids:[ID!]!){nodes(ids:$ids){... on ProductVariant{"+variantFields+"}}}",{ids:batch});const found=new Map(data.nodes.filter(v=>v?.id).map(v=>[v.id,v]));rows.push(...batch.flatMap(id=>found.has(id)&&isConfigured(found.get(id))?[found.get(id)]:[]));}
 return rows;
}
const indexState=async api=>storage.readPrivate(api,[CATALOG_KEY]);
const temporaryCatalog=new WeakMap();
export async function reconcileCatalogIndex(api=admin,{onProgress,allowUnpersisted=false}={}){
 const p=await indexState(api);
 const variants=(await configuredVariants(api,{onProgress})).filter(isConfigured),ids=[...new Set(variants.map(v=>v.id))],assignments=Object.fromEntries(variants.map(v=>[v.id,v.campaign?.value&&v.campaign.value!=="none"?v.campaign.value:null]));
 const now=new Date().toISOString(),index={version:1,complete:true,ids,assignments,builtAt:now,updatedAt:now};
 try{await storage.atomicWrite(api,[storage.privateWrite(p.owner,p.fields[0],index)]);temporaryCatalog.delete(api);return {variants,indexed:true,index,builtAt:now,warning:null};}
 catch(e){if(!allowUnpersisted)throw e;const result={variants,indexed:false,index,builtAt:now,warning:"The catalog was read, but its lookup could not be saved. Reconcile the catalog to improve subsequent loads."};temporaryCatalog.set(api,{result,at:Date.now()});return result;}
}
export async function catalogIndexInfo(api=admin){const {fields}=await indexState(api),index=fields[0].value;return catalogIndexValid(index)?index:null;}
// An existing merchant is bootstrapped automatically on the first catalog visit. The only write
// is a private app-owned index of variant IDs/campaign handles. Concurrent configuration wins
// through CAS; if saving the index fails, the freshly scanned variants are still displayed.
export async function catalogPage(after=null,api=admin,{campaign="",onProgress}={}){
 let index=await catalogIndexInfo(api),scanned=null,indexed=!!index,warning=null;
 if(!index){const previous=temporaryCatalog.get(api);const result=after&&previous&&Date.now()-previous.at<60000?previous.result:await reconcileCatalogIndex(api,{onProgress,allowUnpersisted:true});index=result.index;scanned=result.variants;indexed=result.indexed;warning=result.warning;}
 const parts=after===null?[]:String(after).split("|"),offset=after===null?0:Number(parts[1]);if(after!==null&&parts[0]!==index.updatedAt)throw Error("The catalog changed. Refresh to continue.");if(!Number.isSafeInteger(offset)||offset<0)throw Error("Invalid catalog cursor.");
 const ids=index.ids.filter(id=>!campaign||index.assignments[id]===campaign);
 const selected=ids.slice(offset,offset+25);
 const variants=(scanned?selected.flatMap(id=>{const v=scanned.find(x=>x.id===id);return v?[v]:[];}):await getIndexedVariants(selected,api)).filter(v=>!campaign||v.campaign?.value===campaign);
 const next=offset+selected.length;
 return {nodes:variants,pageInfo:{hasNextPage:next<ids.length,endCursor:next<ids.length?index.updatedAt+"|"+next:null},indexed,builtAt:index.builtAt,total:ids.length,missing:selected.length-variants.length,warning};
}
export async function readConfiguredCatalog(api=admin){const index=await catalogIndexInfo(api);if(!index)return {variants:[],indexed:false,builtAt:null,missing:0};const variants=await getIndexedVariants(index.ids,api);return {variants,indexed:true,builtAt:index.builtAt,missing:index.ids.length-variants.length};}
export async function campaignVariantsForDisplay(handle,api=admin){const index=await catalogIndexInfo(api);if(!index)return {indexed:false,count:null};return {indexed:true,count:index.ids.filter(id=>index.assignments[id]===handle).length};}
// Batch verification for read-only procurement lists. Full financial reconciliation and exports
// still call getRequest() and verify all required evidence at the point of action.
export async function procurementPage(after=null,api=admin){
 const page=await listAdminRequests(after,api),candidates=page.nodes.filter(d=>["confirmed","completed"].includes(recordOf(d).status));
 const ids=[...new Set(candidates.map(d=>recordOf(d).paymentDraftId).filter(Boolean))],payments=new Map();
 if(ids.length){
  const result=await api('query PaymentSummaries($ids:[ID!]!){nodes(ids:$ids){... on DraftOrder{id tags status order{id name cancelledAt test displayFinancialStatus netPaymentSet{shopMoney{amount currencyCode}}}}}}',{ids});
  for(const payment of result.nodes)if(payment?.id)payments.set(payment.id,payment);
 }
 const missing=candidates.filter(d=>{const r=recordOf(d);return r.mode==="native"&&r.paymentDraftId&&!payments.has(r.paymentDraftId);});
 for(let i=0;i<missing.length;i+=5){const batch=missing.slice(i,i+5),variables=Object.fromEntries(batch.map((d,j)=>["q"+j,"tag:"+PAYMENT_TAG+" tag:"+recordOf(d).reference]));const defs=batch.map((_,j)=>"$q"+j+":String!").join(",");const fields=batch.map((_,j)=>"p"+j+":orders(first:10,query:$q"+j+"){nodes{id name tags cancelledAt test displayFinancialStatus customAttributes{key value} netPaymentSet{shopMoney{amount currencyCode}}}}").join(" ");const response=await api("query MissingDepositSummaries("+defs+"){"+fields+"}",variables);for(const [j,d] of batch.entries()){const r=recordOf(d),matches=(response["p"+j]?.nodes||[]).filter(o=>o.tags.includes(PAYMENT_TAG)&&o.tags.includes(r.reference)&&o.customAttributes.some(a=>a.key==="Aura request draft"&&a.value===d.id));if(matches.length===1)payments.set(r.paymentDraftId,{id:r.paymentDraftId,tags:[PAYMENT_TAG,r.reference],status:"COMPLETED",order:matches[0]});}}
 const records=[],failures=[];
 for(const draft of candidates){const r=recordOf(draft);let d=draft;
  if(r.mode==="native"){const payment=payments.get(r.paymentDraftId);if(!payment||!payment.tags.includes(PAYMENT_TAG)||!payment.tags.includes(r.reference)){failures.push(r.reference);continue;}d={...draft,payment};}
  const status=statusOf(d);
  if(["Confirmed","Completed"].includes(status))records.push(d);else failures.push(r.reference);
 }
 return {nodes:records,pageInfo:page.pageInfo,failures,scanned:page.nodes.length};
}

// Read-only projection of actual linked refund transactions. Settlement writes still perform
// their original live transaction checks and global idempotency validation.
export function eligibleRefundTransactions(d){
 const r=recordOf(d);if(!r||r.mode!=="native"||r.status!=="confirmed"||!d.payment?.order||d.order)return [];
 const seen=new Set((r.ledger||[]).map(e=>e.reference));
 return (d.payment.order.transactions||[]).filter(t=>t?.id&&t.kind==="REFUND"&&t.status==="SUCCESS"&&!t.test&&!seen.has(t.id)&&t.amountSet?.shopMoney?.currencyCode==="BDT"&&Number(t.amountSet.shopMoney.amount)>0).map(t=>({id:t.id,amount:t.amountSet.shopMoney.amount,processedAt:t.processedAt}));
}

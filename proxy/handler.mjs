import {createHmac,createHash,timingSafeEqual} from "node:crypto";
import {API_VERSION,parseIntake,createRequest,recordOf,getRequest,updateRecord,openNative,sendInvoice,reconcileNative,settledOnTime,statusOf,cents,mutation,REQUEST_TAG,PAYMENT_TAG,quoteRequest,allCampaigns,campaignOpen,eligible,getVariants,requestCancellation,finalizeExpiry,listRequests} from "../shared/models/preorders.mjs";
import * as storage from "../shared/models/storage.mjs";
import {remainingQuantity,payableTotal,netReceived,balanceDue,creditDue,progressOf} from "../shared/models/lifecycle.mjs";
const REF=/^AA-PO-[A-F0-9]{24}$/;
const PROOF=/^[a-f0-9]{64}$/i;
const DRAFT=/^gid:\/\/shopify\/DraftOrder\/\d+$/;
const SHOP=/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;
const PREFIX=/^\/(?:apps|a|community|tools)\/[a-zA-Z0-9_-]{1,30}$/;
const hash=v=>createHash("sha256").update(v).digest("hex");
export function equal(a,b){if(typeof a!=="string"||typeof b!=="string")return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
export function verifyProxy(url,secret,shop,now=Date.now()){
  if(!secret||!SHOP.test(shop))return false;
  const p=url.searchParams;
  for(const key of ["shop","timestamp","signature","path_prefix"])if(p.getAll(key).length!==1)return false;
  const signature=p.get("signature"),stamp=p.get("timestamp");
  if(!/^[a-f0-9]{64}$/.test(signature||"")||! /^\d{10}$/.test(stamp||"")||p.get("shop")!==shop||!PREFIX.test(p.get("path_prefix")||"")||Math.abs(now-Number(stamp)*1000)>300000)return false;
  const keys=[...new Set(p.keys())].filter(k=>k!=="signature");
  const data=keys.map(k=>k+"="+p.getAll(k).join(",")).sort().join("");
  return equal(createHmac("sha256",secret).update(data).digest("hex"),signature);
}
const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff"}});
const error=(status,message)=>response(status,{ok:false,message});
async function bodyOf(req){if(!(req.headers.get("content-type")||"").startsWith("application/json"))throw Error("JSON required.");const reader=req.body?.getReader();if(!reader)throw Error("Missing body.");let size=0,chunks=[];try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();throw Error("Request too large.");}chunks.push(value);}}finally{reader.releaseLock();}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}
const fields="id handle fields{key value}";
const from=n=>n&&({id:n.id,...Object.fromEntries(n.fields.map(x=>[x.key,x.value]))});
async function findLock(api,reference){const x=await api("query Intake($handle:MetaobjectHandleInput!){metaobjectByHandle(handle:$handle){"+fields+"}}",{handle:{type:"$app:intake",handle:reference.toLowerCase()}});return from(x.metaobjectByHandle);}
async function claim(api,reference,proof){
  let lock=await findLock(api,reference);
  if(lock)return {lock,created:false};
  try {
    const x=mutation(await api("mutation Claim($input:MetaobjectCreateInput!){metaobjectCreate(metaobject:$input){metaobject{"+fields+"} userErrors{message field}}}",{input:{type:"$app:intake",handle:reference.toLowerCase(),fields:[{key:"proof_hash",value:hash(proof)},{key:"created_at",value:new Date().toISOString()}]}}),"metaobjectCreate");
    return {lock:from(x.metaobject),created:true};
  } catch(e){lock=await findLock(api,reference);if(lock)return {lock,created:false};throw e;}
}
async function saveLock(api,lock,draft){mutation(await api("mutation Link($id:ID!,$input:MetaobjectUpdateInput!){metaobjectUpdate(id:$id,metaobject:$input){metaobject{id} userErrors{message field}}}",{id:lock.id,input:{fields:[{key:"draft_gid",value:draft}]}}),"metaobjectUpdate");}
async function resolveDraft(api,lock,reference){
  if(DRAFT.test(lock.draft_gid||""))return lock.draft_gid;
  const {draftOrders}=await api("query Lookup($q:String!){draftOrders(first:10,query:$q){nodes{id tags}}}",{q:"tag:"+reference});
  const matches=draftOrders.nodes.filter(x=>x.tags.includes(REQUEST_TAG)&&x.tags.includes(reference));
  if(matches.length===1){await saveLock(api,lock,matches[0].id);return matches[0].id;}
  return null;
}
export function publicStatus(d,allowPayment=true){
  const r=recordOf(d),status=statusOf(d),p=d.payment;
  let paymentUrl=null;
  if(allowPayment&&!r.customerCancellationRequestedAt&&status==="Awaiting deposit"&&r.mode==="native"&&p?.invoiceSentAt&&p.invoiceUrl&&Date.parse(r.deadline)>Date.now()&&p.amountDueNowSet?.shopMoney?.currencyCode==="BDT"&&cents(p.amountDueNowSet.shopMoney.amount)===r.depositCents&&p.totalPriceSet?.shopMoney?.currencyCode==="BDT"&&cents(p.totalPriceSet.shopMoney.amount)===r.depositCents){
    try{const u=new URL(p.invoiceUrl);if(u.protocol==="https:"&&!u.username&&!u.password)paymentUrl=u.href;}catch{}
  }
  return {ok:true,reference:r.reference,status,totalCents:payableTotal(r),originalTotalCents:r.totalCents,depositCents:r.depositCents,receivedCents:netReceived(r),balanceCents:balanceDue(r),creditCents:creditDue(r),deadline:r.deadline,paymentUrl,progress:["confirmed","completed"].includes(r.status)?progressOf(r):null,cancellationRequested:!!r.customerCancellationRequestedAt,archived:!allowPayment,items:r.items.map(l=>({id:l.id,title:l.title,handle:l.handle,variant:l.variant,vendor:l.vendor,quantity:l.quantity,cancelled:l.cancelledQuantity||0,ordered:l.orderedQuantity||0,received:l.receivedQuantity||0,arrival:l.arrival}))};
}
export const quoteFingerprint=q=>hash(JSON.stringify({totalCents:q.totalCents,depositCents:q.depositCents,lines:q.lines.map(l=>[l.id,l.quantity,l.unitCents,l.rate,l.campaign,l.arrival,l.terms])}));
const sign=(secret,scope,parts)=>createHmac("sha256",secret).update(JSON.stringify([scope,...parts])).digest("hex");
export function makeToken(secret,scope,parts,expires){return String(expires)+"."+sign(secret,scope,[...parts,expires]);}
export function verifyToken(secret,scope,parts,token,now=Date.now()){if(typeof token!=="string"||!/^\d{13}\.[a-f0-9]{64}$/.test(token))return false;const expires=Number(token.split(".")[0]);return expires>now&&expires-now<=31*86400000&&equal(token,makeToken(secret,scope,parts,expires));}
function recoveryUrl(origin,shop,secret,r,now=Date.now()){if(!origin)return undefined;const u=new URL("/pages/my-preorders",origin);if(u.protocol!=="https:")return undefined;u.hash="aura-request="+r.reference+"&access="+makeToken(secret,"recovery",[shop,r.reference],now+30*86400000);return u.href;}
export function dueStage(r,now=Date.now()){
  if(r.status!=="awaiting_deposit"||!r.deadline)return null;
  const end=Date.parse(r.deadline),elapsed=now-(end-86400000);
  if(!Number.isFinite(end))return null;
  if(now>=end)return "expiry";
  if(r.customerCancellationRequestedAt)return null;
  if(elapsed>=21*3600000&&!r.reminder21)return "reminder21";
  if(elapsed>=6*3600000&&elapsed<21*3600000&&!r.reminder6)return "reminder6";
  return null;
}
function exportData(r){
  return r.items.map((l,i)=>({reference:r.reference,lineKey:r.reference+"-"+(i+1),revision:r.procurementRevision||0,vendor:l.vendor,sku:l.sku,variant:l.variant,title:l.title,quantity:remainingQuantity(l),ordered:l.orderedQuantity||0,received:l.receivedQuantity||0,cancelled:l.cancelledQuantity||0,unitBDT:(l.unitCents/100).toFixed(2),lineBDT:(l.unitCents*remainingQuantity(l)/100).toFixed(2),depositBDT:i===0?(r.depositCents/100).toFixed(2):"",receivedBDT:i===0?(netReceived(r)/100).toFixed(2):"",balanceBDT:i===0?(balanceDue(r)/100).toFixed(2):"",campaign:l.campaign,arrival:l.arrival,confirmedAt:r.confirmedAt})).map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==="string"&&/^[\s]*[=+\-@]/.test(v)?"'"+v:v])));
}
export async function tick(api,id,{expireInvoices=false,recovery=()=>undefined}={}){
  let d=await getRequest(id,api),r=recordOf(d);
  if(d.order||d.status==="COMPLETED")return {status:"Payment review",rows:[]};
  if(["awaiting_deposit","expiry_review"].includes(r.status)&&r.mode==="native"&&settledOnTime(d.payment?.order,r)){await reconcileNative(d,api);d=await getRequest(id,api);r=recordOf(d);}
  if(["confirmed","completed"].includes(r.status))return {status:statusOf(d),revision:r.procurementRevision||0,rows:!r.exportedAt&&["Confirmed","Completed"].includes(statusOf(d))?exportData(r):[]};
  if(expireInvoices&&r.status==="expiry_review"&&r.mode==="native"&&r.invoiceClosedAt&&!d.payment&&Date.now()-Date.parse(r.invoiceClosedAt)>=1800000){await finalizeExpiry(id,"Verified invoice removal, no linked payment after reconciliation grace; check late settlements in Shopify",api);return {status:"Expired",rows:[]};}
  if(r.status!=="awaiting_deposit"||d.payment?.order)return {status:statusOf(d),rows:[]};
  const stage=dueStage(r);
  if(stage==="expiry"){
    // Record expiration before attempting anything destructive; a paid/in-flight invoice is never assumed unpaid.
    await updateRecord(d,{status:"expiry_review"},"Payment deadline reached; reconciliation required",api);
    if(expireInvoices&&r.mode==="native"&&r.paymentDraftId){
      d=await getRequest(id,api);r=recordOf(d);
      if(d.payment&&!d.payment.order&&d.payment.status!=="COMPLETED"){
        const removedId=d.payment.id;
        const removed=mutation(await api("mutation RemoveUnpaidInvoice($input:DraftOrderDeleteInput!){draftOrderDelete(input:$input){deletedId userErrors{message field}}}",{input:{id:removedId}}),"draftOrderDelete");
        if(removed.deletedId!==removedId)throw new Error("Invoice deletion not verified; review required.");
        d=await getRequest(id,api);
        await updateRecord(d,{invoiceClosedAt:new Date().toISOString()},"Unpaid deposit invoice removed; verify no late settlement before final expiry",api);
      }
    }
    return {status:"Expiry review",rows:[]};
  }
  if(stage&&r.mode==="native"&&d.payment?.invoiceSentAt&&!d.payment.order){
    await updateRecord(d,{[stage]:"attempted"},"Payment reminder claimed: "+stage,api);
    await sendInvoice(d,api,{recoveryUrl:recovery(r)});
    d=await getRequest(id,api);
    await updateRecord(d,{[stage]:"sent"},"Payment reminder sent: "+stage,api);
  }
  return {status:statusOf(d),rows:[]};
}
export function createHandler({shop,secret,allowedOrigins,api,flowSecret="",directEnabled=false,autoDeposit=false,expireInvoices=false,now=()=>Date.now()}){
  if(!SHOP.test(shop)||!secret||!Array.isArray(allowedOrigins)||!allowedOrigins.length||typeof api!=="function")throw Error("Shop-specific configuration is required.");
  // In-process ceiling is defense in depth only. Production also requires ingress/WAF rate limiting.
  let minute=0,count=0;
  const recovery=r=>recoveryUrl(allowedOrigins[0],shop,secret,r,now());
  const tickOptions={expireInvoices,recovery};
  const owned=async(reference,customerId,proof,token)=>{const snapshot=(await storage.getStored(api,reference)).snapshot;const lock=proof&&PROOF.test(proof)?await findLock(api,reference):null;const permitted=!!(lock&&equal(lock.proof_hash,hash(proof)))||verifyToken(secret,"recovery",[shop,reference],token,now())||!!(customerId&&snapshot?.customerId===customerId);if(!permitted)return null;let id=snapshot?.draftId||lock?.draft_gid;if(!id&&lock)id=await resolveDraft(api,lock,reference);return {id,snapshot};};
  const view=async(entry,reference)=>{if(entry.id){try{return publicStatus(await getRequest(entry.id,api));}catch(e){/* Preserve history, never expose a checkout link from archived state. */if(entry.snapshot?.record)return {...publicStatus({record:{value:JSON.stringify(entry.snapshot.record)}},false),liveUnavailable:true};throw e;}}if(entry.snapshot?.record?.status==="cancelled")return publicStatus({record:{value:JSON.stringify(entry.snapshot.record)}},false);return {ok:true,reference,status:"Intake review"};};
  return async req=>{
    try {
      const url=new URL(req.url),path=url.pathname;
      if(req.method!=="POST")return error(405,"Method not allowed.");
      if(path==="/flow/tick"||path==="/flow/exported"||path==="/flow/sweep"){
        if(!flowSecret||!equal(req.headers.get("authorization"),"Bearer "+flowSecret))return error(401,"Unauthorized.");
        const data=await bodyOf(req);
        if(path==="/flow/sweep"){
          const cp=await storage.readPrivate(api,["flow_cursor"]);const after=cp.fields[0].value?.cursor||null;
          const page=await storage.listHistory(api,after);const results=[];
          for(const x of page.nodes){if(!x.draftId||["expired","cancelled"].includes(x.record?.status))continue;try{const out=await tick(api,x.draftId,tickOptions);results.push({id:x.draftId,reference:x.reference,...out});}catch{results.push({id:x.draftId,reference:x.reference,status:"Review required",rows:[]});}}
          await storage.atomicWrite(api,[storage.privateWrite(cp.owner,cp.fields[0],{cursor:page.pageInfo.hasNextPage?page.pageInfo.endCursor:null,lastRunAt:new Date().toISOString(),processed:results.length,errors:results.filter(r=>r.status==="Review required").length})]);
          return response(200,{ok:true,results,hasMore:page.pageInfo.hasNextPage});
        }
        if(!DRAFT.test(data.id||""))return error(400,"Invalid request.");
        if(path==="/flow/tick")return response(200,{ok:true,...await tick(api,data.id,tickOptions)});
        const d=await getRequest(data.id,api),r=recordOf(d);
        if(!["Confirmed","Completed"].includes(statusOf(d))||!Number.isInteger(data.revision)||data.revision!==(r.procurementRevision||0))return error(409,"Export revision no longer current.");
        if(!r.exportedAt)await updateRecord(d,{exportedAt:new Date().toISOString()},"Google Sheets connector reported successful export",api);
        return response(200,{ok:true});
      }
      if(!directEnabled||!verifyProxy(url,secret,shop,now()))return error(401,"Request unavailable.");
      const origin=req.headers.get("origin");if(origin&&!allowedOrigins.includes(origin))return error(403,"Request unavailable.");
      const bucket=Math.floor(now()/60000);if(bucket!==minute){minute=bucket;count=0;}if(++count>60)return error(429,"Please retry shortly.");
      const rawCustomer=url.searchParams.get("logged_in_customer_id")||"";
      if(url.searchParams.getAll("logged_in_customer_id").length>1||rawCustomer&&!/^\d{1,20}$/.test(rawCustomer))return error(401,"Invalid account.");
      const customerId=rawCustomer?"gid://shopify/Customer/"+rawCustomer:null;
      const input=await bodyOf(req);
      if(path==="/proxy/campaigns"){
        const campaigns=(await allCampaigns(api)).filter(c=>c.visibility!=="private"&&c.state==="active"&&Date.parse(c.closes_at)>now()).map(c=>({name:c.name,handle:c.handle,opensAt:c.opens_at,closesAt:c.closes_at,arrival:c.arrival,state:campaignOpen(c,now())?"open":"upcoming"}));
        return response(200,{ok:true,campaigns});
      }
      if(path==="/proxy/history"){
        if(!customerId)return error(401,"Sign in to view account-linked preorders.");
        // Filter by verified Shopify customer ID, never by a submitted email or arbitrary customer ID.
        const page=await storage.listHistory(api,typeof input.after==="string"?input.after:null);
        const rows=[];
        for(const entry of page.nodes){if(entry.customerId!==customerId||!entry.record)continue;rows.push(await view({id:entry.draftId,snapshot:entry},entry.reference));}
        return response(200,{ok:true,requests:rows,pageInfo:page.pageInfo});
      }
      if(path==="/proxy/quote"){
        let payload;try{payload=parseIntake(JSON.stringify(input.payload));}catch{return error(400,"Check contact details and selected variants.");}
        if(!PROOF.test(input.proof||""))return error(400,"Invalid proof.");
        const quote=await quoteRequest(payload,api,{guest:true});
        const quoteToken=makeToken(secret,"quote",[shop,payload.reference,hash(input.proof),quoteFingerprint(quote)],now()+900000);
        return response(200,{ok:true,quoteToken,totalCents:quote.totalCents,depositCents:quote.depositCents,items:quote.lines.map(l=>({id:l.id,title:l.title,variant:l.variant,vendor:l.vendor,quantity:l.quantity,unitCents:l.unitCents,rate:l.rate,arrival:l.arrival,terms:l.terms}))});
      }
      if(["/proxy/status","/proxy/cancel","/proxy/reorder"].includes(path)){
        const reference=input.reference;
        if(!REF.test(reference||""))return error(400,"Invalid reference.");
        const entry=await owned(reference,customerId,input.proof,input.token);if(!entry)return error(404,"Request not found.");
        if(path==="/proxy/status")return response(200,await view(entry,reference));
        if(!entry.id)return error(409,"Request is under review.");
        const d=await getRequest(entry.id,api),r=recordOf(d);
        if(path==="/proxy/cancel"){
          await requestCancellation(d.id,input.reason,api);return response(200,publicStatus(await getRequest(d.id,api)));
        }
        if(!["expired","cancelled"].includes(r.status)||d.payment?.order)return error(409,"Only unpaid expired/cancelled requests can be reordered.");
        const variants=await getVariants(r.items.map(l=>l.id),api),campaigns=await allCampaigns(api);
        const items=variants.flatMap(v=>{const l=r.items.find(x=>x.id===v.id),c=campaigns.find(c=>c.handle===v.campaign?.value);return eligible(v)&&campaignOpen(c)&&c.visibility!=="private"?[{id:v.id.split("/").pop(),title:v.product.title,vendor:v.product.vendor,variant:v.title,quantity:l.quantity,price:cents(v.price),url:"/products/"+v.product.handle}]:[];});
        return response(200,{ok:true,items});
      }
      if(path!=="/proxy/request")return error(404,"Not found.");
      const reference=input.payload?.reference;
      if(!REF.test(reference||"")||!PROOF.test(input.proof||""))return error(400,"Invalid request.");
      let parsed;try{parsed=parseIntake(JSON.stringify(input.payload));}catch{return error(400,"Check your selected products, contact details and consent.");}
      // Validate a fresh customer-approved quote before creating even an intake claim.
      const previous=await owned(reference,null,input.proof,null);
      if(previous)return response(200,await view(previous,reference));
      const validateQuote=quote=>verifyToken(secret,"quote",[shop,reference,hash(input.proof),quoteFingerprint(quote)],input.quoteToken,now());
      const quote=await quoteRequest(parsed,api,{guest:true});
      if(!validateQuote(quote))return error(409,"The quote changed or expired. Review the deposit again.");
      const {lock,created}=await claim(api,reference,input.proof);
      if(!equal(lock.proof_hash,hash(input.proof)))return error(409,"Request conflict.");
      if(!created){const id=await resolveDraft(api,lock,reference);return id?response(200,publicStatus(await getRequest(id,api))):response(202,{ok:true,reference,status:"Intake review"});}
      const draft=await createRequest(JSON.stringify(input.payload),api,{guest:true,customerId,validateQuote});
      await saveLock(api,lock,draft.id);
      let d=await getRequest(draft.id,api);
      if(autoDeposit&&recordOf(d).items.every(l=>l.directApproval===true)){
        try{await openNative(d,api);d=await getRequest(draft.id,api);await sendInvoice(d,api,{recoveryUrl:recovery(recordOf(d))});}catch{/* Persisted claim remains for staff reconciliation. */}
        d=await getRequest(draft.id,api);
      }
      return response(201,publicStatus(d));
    }catch{return error(503,"Unable to complete this request. Retry with the same reference or contact customer care; do not submit a duplicate.");}
  };
}
export function clientCredentialsApi({shop,clientId,clientSecret,fetcher=fetch}){
  if(!SHOP.test(shop)||!clientId||!clientSecret)throw Error("Missing merchant-owned app credentials.");
  let token=null,expires=0,pending=null;
  async function access(){
    if(token&&Date.now()<expires-60000)return token;
    if(!pending)pending=(async()=>{const res=await fetcher("https://"+shop+"/admin/oauth/access_token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"client_credentials",client_id:clientId,client_secret:clientSecret})});const x=await res.json();if(!res.ok||!x.access_token||!Number.isFinite(Number(x.expires_in)))throw Error("Shopify authorization unavailable.");token=x.access_token;expires=Date.now()+Number(x.expires_in)*1000;return token;})().finally(()=>{pending=null;});
    return pending;
  }
  return async (query,variables={})=>{
    const res=await fetcher("https://"+shop+"/admin/api/"+API_VERSION+"/graphql.json",{method:"POST",headers:{"Content-Type":"application/json","X-Shopify-Access-Token":await access()},body:JSON.stringify({query,variables})});
    const x=await res.json();if(!res.ok||x.errors?.length||!x.data)throw Error("Shopify request unavailable.");return x.data;
  };
}

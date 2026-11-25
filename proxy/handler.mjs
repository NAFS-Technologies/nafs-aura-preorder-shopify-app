import {createHmac,createHash,timingSafeEqual} from "node:crypto";
import {API_VERSION,parseIntake,createRequest,recordOf,getRequest,updateRecord,openNative,sendInvoice,reconcileNative,settledOnTime,statusOf,cents,mutation,REQUEST_TAG,PAYMENT_TAG} from "../shared/models/preorders.mjs";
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
function publicStatus(d){
  const r=recordOf(d),status=statusOf(d),p=d.payment;
  let paymentUrl=null;
  if(status==="Awaiting deposit"&&r.mode==="native"&&p?.invoiceSentAt&&p.invoiceUrl&&Date.parse(r.deadline)>Date.now()&&p.amountDueNowSet?.shopMoney?.currencyCode==="BDT"&&cents(p.amountDueNowSet.shopMoney.amount)===r.depositCents&&p.totalPriceSet?.shopMoney?.currencyCode==="BDT"&&cents(p.totalPriceSet.shopMoney.amount)===r.depositCents){
    try{const u=new URL(p.invoiceUrl);if(u.protocol==="https:"&&!u.username&&!u.password)paymentUrl=u.href;}catch{}
  }
  return {ok:true,reference:r.reference,status,totalCents:r.totalCents,depositCents:r.depositCents,receivedCents:r.receivedCents,deadline:r.deadline,paymentUrl};
}
export function dueStage(r,now=Date.now()){
  if(r.status!=="awaiting_deposit"||!r.deadline)return null;
  const end=Date.parse(r.deadline),elapsed=now-(end-86400000);
  if(!Number.isFinite(end))return null;
  if(now>=end)return "expiry";
  if(elapsed>=21*3600000&&!r.reminder21)return "reminder21";
  if(elapsed>=6*3600000&&elapsed<21*3600000&&!r.reminder6)return "reminder6";
  return null;
}
function exportData(r){
  return r.items.map((l,i)=>({reference:r.reference,lineKey:r.reference+"-"+(i+1),vendor:l.vendor,sku:l.sku,variant:l.variant,title:l.title,quantity:l.quantity,unitBDT:(l.unitCents/100).toFixed(2),lineBDT:(l.unitCents*l.quantity/100).toFixed(2),depositBDT:i===0?(r.depositCents/100).toFixed(2):"",receivedBDT:i===0?(r.receivedCents/100).toFixed(2):"",balanceBDT:i===0?((r.totalCents-r.receivedCents)/100).toFixed(2):"",campaign:l.campaign,arrival:l.arrival,confirmedAt:r.confirmedAt})).map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==="string"&&/^[\s]*[=+\-@]/.test(v)?"'"+v:v])));
}
export async function tick(api,id,{expireInvoices=false}={}){
  let d=await getRequest(id,api),r=recordOf(d);
  if(d.order||d.status==="COMPLETED")return {status:"Payment review",rows:[]};
  if(["awaiting_deposit","expiry_review"].includes(r.status)&&r.mode==="native"&&settledOnTime(d.payment?.order,r)){await reconcileNative(d,api);d=await getRequest(id,api);r=recordOf(d);}
  if(r.status==="confirmed")return {status:statusOf(d),rows:!r.exportedAt&&statusOf(d)==="Confirmed"?exportData(r):[]};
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
    await sendInvoice(d,api);
    d=await getRequest(id,api);
    await updateRecord(d,{[stage]:"sent"},"Payment reminder sent: "+stage,api);
  }
  return {status:statusOf(d),rows:[]};
}
export function createHandler({shop,secret,allowedOrigins,api,flowSecret="",directEnabled=false,autoDeposit=false,expireInvoices=false,now=()=>Date.now()}){
  if(!SHOP.test(shop)||!secret||!Array.isArray(allowedOrigins)||!allowedOrigins.length||typeof api!=="function")throw Error("Shop-specific configuration is required.");
  // In-process ceiling is defense in depth only. Production also requires ingress/WAF rate limiting.
  let minute=0,count=0;
  return async req=>{
    try {
      const url=new URL(req.url),path=url.pathname;
      if(req.method!=="POST")return error(405,"Method not allowed.");
      if(path==="/flow/tick"||path==="/flow/exported"){
        if(!flowSecret||!equal(req.headers.get("authorization"),"Bearer "+flowSecret))return error(401,"Unauthorized.");
        const data=await bodyOf(req);if(!DRAFT.test(data.id||""))return error(400,"Invalid request.");
        if(path==="/flow/tick")return response(200,{ok:true,...await tick(api,data.id,{expireInvoices})});
        const d=await getRequest(data.id,api),r=recordOf(d);
        if(statusOf(d)!=="Confirmed")return error(409,"Not confirmed.");
        if(!r.exportedAt)await updateRecord(d,{exportedAt:new Date().toISOString()},"Google Sheets connector reported successful export",api);
        return response(200,{ok:true});
      }
      if(!directEnabled||!verifyProxy(url,secret,shop,now()))return error(401,"Request unavailable.");
      const origin=req.headers.get("origin");if(origin&&!allowedOrigins.includes(origin))return error(403,"Request unavailable.");
      const bucket=Math.floor(now()/60000);if(bucket!==minute){minute=bucket;count=0;}if(++count>60)return error(429,"Please retry shortly.");
      if(path!=="/proxy/request"&&path!=="/proxy/status")return error(404,"Not found.");
      const input=await bodyOf(req);
      const reference=path.endsWith("/request")?input.payload?.reference:input.reference;
      if(!REF.test(reference||"")||!PROOF.test(input.proof||""))return error(400,"Invalid request.");
      if(path.endsWith("/status")){
        const lock=await findLock(api,reference);if(!lock||!equal(lock.proof_hash,hash(input.proof)))return error(404,"Request not found.");
        const id=await resolveDraft(api,lock,reference);return id?response(200,publicStatus(await getRequest(id,api))):response(202,{ok:true,reference,status:"Intake review"});
      }
      try{parseIntake(JSON.stringify(input.payload));}catch{return error(400,"Check your selected products, contact details and consent.");}
      const {lock,created}=await claim(api,reference,input.proof);
      if(!equal(lock.proof_hash,hash(input.proof)))return error(409,"Request conflict.");
      if(!created){const id=await resolveDraft(api,lock,reference);return id?response(200,publicStatus(await getRequest(id,api))):response(202,{ok:true,reference,status:"Intake review"});}
      // No retries after ambiguous Shopify creation; the durable lock permits staff reconciliation.
      const draft=await createRequest(JSON.stringify(input.payload),api);
      await saveLock(api,lock,draft.id);
      let d=await getRequest(draft.id,api);
      if(autoDeposit&&recordOf(d).items.every(l=>l.directApproval===true)){
        try{await openNative(d,api);await sendInvoice(d,api);}catch{/* Return persisted state; never create a second invoice. */}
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

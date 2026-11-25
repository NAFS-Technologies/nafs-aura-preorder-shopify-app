// Shopify-only persistence. The app installation metafields are not storefront data.
// Index metaobjects contain reference and draft pointer only; no customer contact data.
const NS="aura_preorders";
const refPattern=/^AA-PO-[A-F0-9]{24}$/;
const draftPattern=/^gid:\/\/shopify\/DraftOrder\/\d+$/;
function check(data,key){const p=data[key];if(!p||p.userErrors?.length)throw Error(p?.userErrors?.map(e=>e.message).join("; ")||"Shopify persistence failed.");return p;}
export const keyOf=ref=>{if(!refPattern.test(ref))throw Error("Invalid preorder reference.");return "request_"+ref.slice(6).toLowerCase();};
const capKey=c=>{const id=c.id?.split("/").pop();if(!/^\d+$/.test(id||""))throw Error("Invalid campaign ID.");return "cap_"+id;};
const decode=m=>m?JSON.parse(m.value):null;
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
export async function readPrivate(api,keys){
  if(!keys.length||keys.length>25||keys.some(k=>!/^[a-z0-9_]{3,64}$/.test(k)))throw Error("Invalid private keys.");
  const q=keys.map((key,i)=>"f"+i+":metafield(namespace:"+JSON.stringify(NS)+",key:"+JSON.stringify(key)+"){value compareDigest}").join(" ");
  const {currentAppInstallation:a}=await api("query PrivateState{currentAppInstallation{id "+q+"}}");
  if(!a?.id)throw Error("App installation is unavailable.");
  return {owner:a.id,fields:keys.map((key,i)=>({key,raw:a["f"+i]||null,value:decode(a["f"+i])}))};
}
export function privateWrite(owner,field,value){const json=JSON.stringify(value);if(new TextEncoder().encode(json).length>1800000)throw Error("Shopify record is approaching its safe storage size. Archive/reconcile before continuing.");return {ownerId:owner,namespace:NS,key:field.key,type:"json",value:json,compareDigest:field.raw?.compareDigest??null};}
export async function atomicWrite(api,fields){
  if(!fields.length||fields.length>25)throw Error("Invalid atomic write.");
  return check(await api("mutation Atomic($input:[MetafieldsSetInput!]!){metafieldsSet(metafields:$input){metafields{id compareDigest} userErrors{field message code}}}",{input:fields}),"metafieldsSet");
}
export async function getStored(api,reference){const key=keyOf(reference);const p=await readPrivate(api,[key]);return {...p,field:p.fields[0],snapshot:p.fields[0].value};}
export async function getSettings(api){const {fields}=await readPrivate(api,["settings"]);return {defaultRate:50,maxPerRequest:25,defaultWindowHours:24,reminderHours:[6,21],...fields[0].value};}
export async function saveSettings(api,settings){
  const rate=Number(settings.defaultRate),max=Number(settings.maxPerRequest);
  if(!Number.isInteger(rate)||rate<1||rate>100||!Number.isInteger(max)||max<1||max>25)throw Error("Use deposit 1–100% and a maximum of 1–25 variants.");
  const p=await readPrivate(api,["settings"]);await atomicWrite(api,[privateWrite(p.owner,p.fields[0],{defaultRate:rate,maxPerRequest:max,defaultWindowHours:24,reminderHours:[6,21]})]);
}
async function indexOf(api,reference){const {metaobjectByHandle:m}=await api("query Index($handle:MetaobjectHandleInput!){metaobjectByHandle(handle:$handle){id handle fields{key value}}}",{handle:{type:"$app:request_index",handle:reference.toLowerCase()}});return m;}
export async function claimRequest(api,record,createdAt){
  // Unique metaobject handle is a durable claim before any draft is created.
  const reference=record.reference;keyOf(reference);
  const p=await getStored(api,reference);
  if(p.snapshot||await indexOf(api,reference))throw Error("Reference already claimed; reconcile the existing request instead of creating another.");
  const fields=[{key:"reference",value:reference},{key:"created_at",value:createdAt}];
  const index=check(await api("mutation ClaimRequest($input:MetaobjectCreateInput!){metaobjectCreate(metaobject:$input){metaobject{id} userErrors{field message}}}",{input:{type:"$app:request_index",handle:reference.toLowerCase(),fields}}),"metaobjectCreate").metaobject;
  await atomicWrite(api,[privateWrite(p.owner,p.field,{record,draftId:null,createdAt,updatedAt:createdAt,indexId:index.id})]);
}
export async function linkRequest(api,reference,draftId,customerId){
  if(!draftPattern.test(draftId))throw Error("Invalid draft.");
  const p=await getStored(api,reference);
  if(!p.snapshot||p.snapshot.draftId&&p.snapshot.draftId!==draftId)throw Error("Request link conflict.");
  await atomicWrite(api,[privateWrite(p.owner,p.field,{...p.snapshot,draftId,...(customerId?{customerId}:{}),updatedAt:new Date().toISOString()})]);
}
export async function recordWrite(api,d,next){
  const p=await getStored(api,next.reference);
  if(p.snapshot?.draftId&&p.snapshot.draftId!==d.id)throw Error("Private record belongs to a different draft.");
  // Migrate legacy drafts without duplicating the index.
  let indexId=p.snapshot?.indexId;
  if(!indexId){const existing=await indexOf(api,next.reference);indexId=existing?.id;
    if(!indexId)indexId=check(await api("mutation IndexLegacy($input:MetaobjectCreateInput!){metaobjectCreate(metaobject:$input){metaobject{id} userErrors{field message}}}",{input:{type:"$app:request_index",handle:next.reference.toLowerCase(),fields:[{key:"reference",value:next.reference},{key:"created_at",value:d.createdAt||new Date().toISOString()}]}}),"metaobjectCreate").metaobject.id;
  }
  const current=JSON.parse(d.record.value);
  if(p.snapshot?.record&&!same(p.snapshot.record,current))throw Error("Private and draft snapshots differ. Review the record before changing it.");
  return privateWrite(p.owner,p.field,{record:next,draftId:d.id,createdAt:p.snapshot?.createdAt||d.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString(),indexId,customerId:p.snapshot?.customerId||d.customer?.id||null});
}
export async function listHistory(api,after=null,{newestFirst=false}={}){
  const {metaobjects:p}=await api("query History($after:String,$reverse:Boolean!){metaobjects(type:\"$app:request_index\",first:25,after:$after,sortKey:\"id\",reverse:$reverse){nodes{id fields{key value}} pageInfo{hasNextPage endCursor}}}",{after,reverse:newestFirst});
  const items=p.nodes.map(n=>Object.fromEntries(n.fields.map(f=>[f.key,f.value]))).filter(n=>refPattern.test(n.reference));
  if(!items.length)return {nodes:[],pageInfo:p.pageInfo};
  const state=await readPrivate(api,items.map(i=>keyOf(i.reference)));
  return {nodes:items.map((i,j)=>({reference:i.reference,createdAt:i.created_at,...state.fields[j].value})),pageInfo:p.pageInfo};
}
export async function backfill(api,d){
  const record=JSON.parse(d.record.value),p=await getStored(api,record.reference);
  if(p.snapshot){if(p.snapshot.draftId===d.id&&same(p.snapshot.record,record))return;throw Error("Existing private record differs; review manually.");}
  const write=await recordWrite(api,d,record);await atomicWrite(api,[write]);
}
export const boundedInt=(v,max=5000)=>{const n=Number(v||0);if(!Number.isInteger(n)||n<0||n>max)throw Error("Limit must be a non-negative whole number up to "+max+".");return n;};
async function digestCustomer(email,shopId){
  // Pseudonymous email key scoped to this app installation. It is not proof of identity.
  const data=new TextEncoder().encode(shopId+"|"+email.trim().toLowerCase());
  const digest=await globalThis.crypto.subtle.digest("SHA-256",data);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
export function checkCapacity(ledger,c,lines,customerKey,reference){
  const old=ledger?.reservations||{},active=Object.entries(old).filter(([ref])=>ref!==reference).map(([,v])=>v);
  const units=lines.reduce((n,l)=>n+l.quantity,0);
  const total=active.reduce((n,r)=>n+Object.values(r.items).reduce((a,b)=>a+b,0),0);
  const cap=boundedInt(c.capacity),perCustomer=boundedInt(c.customer_limit),perVariant=boundedInt(c.variant_limit);
  if(cap&&total+units>cap)throw Error("Campaign reservation capacity reached.");
  if(perCustomer&&active.filter(r=>r.customerKey===customerKey).reduce((n,r)=>n+Object.values(r.items).reduce((a,b)=>a+b,0),0)+units>perCustomer)throw Error("Customer reservation limit reached.");
  for(const l of lines){const cap=boundedInt(l.limit||perVariant);const used=active.reduce((n,r)=>n+(r.items[l.id]||0),0);if(cap&&used+l.quantity>cap)throw Error("Variant reservation limit reached.");}
  if(active.length>=500)throw Error("Campaign reservation ledger reached the safe 500-request limit; create a new campaign.");
  return {...ledger,reservations:{...old,[reference]:{customerKey,items:Object.fromEntries(lines.map(l=>[l.id,l.quantity]))}}};
}
export async function reserveCapacity(api,campaigns,lines,reference,email){
  const groups=campaigns.filter(c=>lines.some(l=>l.campaign===c.handle));
  if(!groups.length)return;
  const state=await readPrivate(api,groups.map(capKey));
  const customerKey=await digestCustomer(email,state.owner);
  const writes=groups.map((c,i)=>privateWrite(state.owner,state.fields[i],checkCapacity(state.fields[i].value,c,lines.filter(l=>l.campaign===c.handle),customerKey,reference)));
  await atomicWrite(api,writes);
}
export async function capacityReleaseWrites(api,record,lines){
  const groups=[...new Set(record.items.map(l=>l.campaignId).filter(Boolean))].map(id=>({id}));
  if(!groups.length)return [];
  const p=await readPrivate(api,groups.map(capKey));
  return groups.flatMap((c,i)=>{const f=p.fields[i],old=f.value?.reservations?.[record.reference];if(!old)return [];
    const items=Object.fromEntries(lines.filter(l=>l.campaignId===c.id&&l.quantity>(l.cancelledQuantity||0)).map(l=>[l.id,l.quantity-(l.cancelledQuantity||0)]));
    const reservations={...f.value.reservations};
    if(Object.keys(items).length)reservations[record.reference]={...old,items};else delete reservations[record.reference];
    return [privateWrite(p.owner,f,{...f.value,reservations})];
  });
}
export async function capacitySummary(api,c){const p=await readPrivate(api,[capKey(c)]);const reservations=p.fields[0].value?.reservations||{};return {references:Object.keys(reservations),units:Object.values(reservations).reduce((n,r)=>n+Object.values(r.items).reduce((a,b)=>a+b,0),0)};}

export async function releaseUnlinkedClaim(api,reference,reason){
  if(!reason?.trim())throw Error("Reconciliation reason required.");
  const p=await getStored(api,reference),s=p.snapshot;
  if(!s||s.draftId||s.record.status!=="review")throw Error("Only an unlinked intake claim can be released.");
  const {draftOrders}=await api("query LookupClaim($q:String!){draftOrders(first:10,query:$q){nodes{id tags}}}",{q:"tag:"+reference});
  if(draftOrders.nodes.some(d=>d.tags.includes(reference)))throw Error("A matching Shopify draft exists; do not release.");
  const record={...s.record,status:"cancelled",closeReason:reason.trim().slice(0,250),events:[...s.record.events,{action:"Unlinked claim reconciled and released",at:new Date().toISOString()}]};
  await atomicWrite(api,[privateWrite(p.owner,p.field,{...s,record,updatedAt:new Date().toISOString()}),...await capacityReleaseWrites(api,s.record,[])]);
}
export async function repairLink(api,d){
  const record=JSON.parse(d.record.value),p=await getStored(api,record.reference);
  if(!p.snapshot)return backfill(api,d);
  if(p.snapshot.draftId&&p.snapshot.draftId!==d.id||!same(p.snapshot.record,record))throw Error("Private record and draft differ; no overwrite performed.");
  if(!p.snapshot.draftId)await linkRequest(api,record.reference,d.id,d.customer?.id);
}

export async function transactionWrite(api,reference,source,request){const ref=String(reference||"").trim().slice(0,250);if(!ref)throw Error("Settlement reference is required.");const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(source+"\n"+ref));const key="pay_"+Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("").slice(0,60);const p=await readPrivate(api,[key]);if(p.fields[0].value)throw Error("Settlement reference already recorded. Reconcile the existing entry.");return privateWrite(p.owner,p.fields[0],{request,source,recordedAt:new Date().toISOString()});}

export async function savedViews(api){const {fields}=await readPrivate(api,["saved_views"]);return Array.isArray(fields[0].value)?fields[0].value:[];}
export async function saveView(api,view){const name=String(view.name||"").trim().slice(0,60);if(!name)throw Error("Name the saved view.");const p=await readPrivate(api,["saved_views"]),old=Array.isArray(p.fields[0].value)?p.fields[0].value:[];const clean={name,status:String(view.status||"All").slice(0,30),campaign:String(view.campaign||"").slice(0,100),designer:String(view.designer||"").slice(0,100),exportState:String(view.exportState||"All"),deadline:String(view.deadline||"All")};const next=[...old.filter(v=>v.name!==name),clean];if(next.length>30)throw Error("Limit is 30 shared views.");await atomicWrite(api,[privateWrite(p.owner,p.fields[0],next)]);return next;}
export async function deleteView(api,name){const p=await readPrivate(api,["saved_views"]),next=(p.fields[0].value||[]).filter(v=>v.name!==name);await atomicWrite(api,[privateWrite(p.owner,p.fields[0],next)]);return next;}

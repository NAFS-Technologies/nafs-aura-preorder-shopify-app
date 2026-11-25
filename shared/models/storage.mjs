// Shopify-only private settings and compare-and-set writes.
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

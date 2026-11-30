// Shopify-only private settings and compare-and-set writes.
const NS="aura_preorders";
// New apps on 2026-04+ have a 128 KiB JSON limit. Never assume grandfathered 2 MiB access.
export const JSON_SAFE_BYTES=120000;
function checkSize(value){if(new TextEncoder().encode(value).length>JSON_SAFE_BYTES)throw Error("Shopify record is approaching the 128 KiB JSON limit. Preserve a snapshot and arrange a storage migration before adding records.");}
function check(data,key){const p=data[key];if(!p||p.userErrors?.length)throw Error(p?.userErrors?.map(e=>e.message).join("; ")||"Shopify persistence failed.");return p;}
const decode=m=>m?JSON.parse(m.value):null;
export async function readPrivate(api,keys){
  if(!keys.length||keys.length>25||keys.some(k=>!/^[a-z0-9_]{3,64}$/.test(k)))throw Error("Invalid private keys.");
  const q=keys.map((key,i)=>"f"+i+":metafield(namespace:"+JSON.stringify(NS)+",key:"+JSON.stringify(key)+"){value compareDigest}").join(" ");
  const {currentAppInstallation:a}=await api("query PrivateState{currentAppInstallation{id "+q+"}}");
  if(!a?.id)throw Error("App installation is unavailable.");
  return {owner:a.id,fields:keys.map((key,i)=>({key,raw:a["f"+i]||null,value:decode(a["f"+i])}))};
}
export function privateWrite(owner,field,value){const json=JSON.stringify(value);checkSize(json);return {ownerId:owner,namespace:NS,key:field.key,type:"json",value:json,compareDigest:field.raw?.compareDigest??null};}
export async function atomicWrite(api,fields){
  if(!fields.length||fields.length>25)throw Error("Invalid atomic write.");
  for(const field of fields)if(field.type==='json')checkSize(field.value);
  return check(await api("mutation Atomic($input:[MetafieldsSetInput!]!){metafieldsSet(metafields:$input){metafields{id compareDigest} userErrors{field message code}}}",{input:fields}),"metafieldsSet");
}

export const API_VERSION='2026-07';
const adminWriteListeners=new Set();
export function subscribeAdminWrites(listener){adminWriteListeners.add(listener);return ()=>adminWriteListeners.delete(listener);}
export function createAdminClient({request=(...args)=>fetch(...args),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){return async function(query, variables = {}) {
  const writes=/^\s*mutation\b/.test(query);
  const reads=/^\s*query\b/.test(query);
  try{
    for(let attempt=0;attempt<3;attempt++){
      const res = await request("shopify:admin/api/"+API_VERSION+"/graphql.json", {method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify({query,variables})});
      const body = await res.json();
      const throttled=res.status===429||body.errors?.some(e=>e.extensions?.code==='THROTTLED');
      if(reads&&throttled&&attempt<2){await wait(500*2**attempt);continue;}
      if (!res.ok || body.errors?.length || !body.data) throw new Error(body.errors?.map(e=>e.message).join("; ") || "Shopify API request failed.");
      return body.data;
    }
  }finally{if(writes)for(const listener of adminWriteListeners){try{listener();}catch{}}}
};}
export const admin=createAdminClient();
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
export function currencyDigits(currency='BDT'){return new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits;}
export function toMinor(amount,currency='BDT'){const d=currencyDigits(currency),s=String(amount),match=/^(-?)(\d+)(?:\.(\d+))?$/.exec(s);if(!match)throw Error('Invalid Shopify money.');const tail=match[3]||'';if(tail.slice(d).replace(/0/g,''))throw Error('Invalid currency precision.');const n=Number(match[2])*10**d+Number(tail.slice(0,d).padEnd(d,'0')||0);if(!Number.isSafeInteger(n))throw Error('Amount exceeds safe range.');return match[1]?-n:n;}
export const format=(n,currency='BDT')=>new Intl.NumberFormat('en-BD',{style:'currency',currency,currencyDisplay:'narrowSymbol'}).format(n/10**currencyDigits(currency));
export function csvCell(v) {let s=String(v??"");if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}

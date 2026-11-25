export const API_VERSION='2026-07';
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
export function csvCell(v) {let s=String(v??"");if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}

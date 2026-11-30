// Customer Account API only. No Admin API credentials, payment writes or cancellation mutation.
export const REQUEST_KEY='preorder_request',RESPONSE_KEY='preorder_request_response';
const parse=entry=>{try{return JSON.parse(entry?.value||'null');}catch{return null;}};
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{8,64}$/.test(id);
const stamp=at=>typeof at==='string'&&Number.isFinite(Date.parse(at));
export function readCustomerRequest(entry){
 const d=parse(entry);
 return d?.version===1&&d.type==='cancellation'&&validId(d.id)&&stamp(d.createdAt)&&typeof d.reason==='string'&&d.reason.length<=800?{version:1,id:d.id,type:'cancellation',reason:d.reason,createdAt:d.createdAt}:null;
}
export function readCustomerResponse(entry){
 const d=parse(entry);
 return d?.version===1&&validId(d.requestId)&&['reviewed','declined'].includes(d.outcome)&&stamp(d.updatedAt)&&typeof d.message==='string'&&d.message.length<=800?{version:1,requestId:d.requestId,outcome:d.outcome,message:d.message,updatedAt:d.updatedAt}:null;
}
export const requestPending=(request,response)=>!!request&&request.id!==response?.requestId;
export const CUSTOMER_ORDER_QUERY='query CustomerPreorder($id:ID!){order(id:$id){id cancelledAt request:metafield(namespace:"$app",key:"preorder_request"){value compareDigest} response:metafield(namespace:"$app",key:"preorder_request_response"){value compareDigest} paymentInformation{paymentStatus totalPaidAmount{amount currencyCode} totalOutstandingAmount{amount currencyCode}}}}';
export const CUSTOMER_REQUEST_MUTATION='mutation CustomerPreorderRequest($input:[MetafieldsSetInput!]!){metafieldsSet(metafields:$input){metafields{value compareDigest} userErrors{message code}}}';
export async function customerAccount(query,variables){
 const r=await fetch('shopify://customer-account/api/2026-10/graphql.json',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables})});
 const body=await r.json();
 if(!r.ok||body.errors?.length||!body.data)throw Error('Your order details are unavailable. Sign in and try again, or contact the store.');
 return body.data;
}
export async function customerOrder(id,api=customerAccount){
 if(!/^gid:\/\/shopify\/Order\/\d+$/.test(id||''))throw Error('Order is unavailable.');
 const {order}=await api(CUSTOMER_ORDER_QUERY,{id});
 if(order?.id!==id)throw Error('Your order is unavailable.');
 return order;
}
export async function requestCancellation(id,reason,expectedDigest,api=customerAccount,at=new Date().toISOString(),requestId=globalThis.crypto.randomUUID()){
 if(typeof reason!=='string'||!reason.trim()||reason.length>800||!stamp(at)||!validId(requestId))throw Error('Enter a reason of 1–800 characters.');
 const o=await customerOrder(id,api),request=readCustomerRequest(o.request),response=readCustomerResponse(o.response);
 if(o.cancelledAt)throw Error('This order has already been cancelled.');
 if((o.request?.compareDigest??null)!==expectedDigest)throw Error('Your request changed. Refresh before submitting again.');
 if(o.request&&!request)throw Error('Your previous request needs merchant review. Contact the store.');
 if(requestPending(request,response))throw Error('A cancellation request is already awaiting merchant review.');
 const value={version:1,id:requestId,type:'cancellation',createdAt:at,reason:reason.trim()};
 const {metafieldsSet:p}=await api(CUSTOMER_REQUEST_MUTATION,{input:[{ownerId:id,namespace:'$app',key:REQUEST_KEY,type:'json',value:JSON.stringify(value),compareDigest:expectedDigest}]});
 if(!p||p.userErrors?.length)throw Error(p?.userErrors?.map(e=>e.message).join('; ')||'Request was not saved. Refresh before retrying.');
 return value;
}

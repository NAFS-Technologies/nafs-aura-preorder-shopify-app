import {admin} from './shopify.mjs';
import {getOrder,financials,orderStatus,orderProof} from './store-v2.mjs';
import {atomicWrite} from './storage.mjs';
import {customerUpdateRecord,readCustomerProgress} from './customer-progress.mjs';
import {REQUEST_KEY,RESPONSE_KEY,readCustomerRequest,readCustomerResponse,requestPending} from './customer-requests.mjs';
export const CUSTOMER_REQUEST_ADMIN_QUERY='query PreorderCustomerRequests($id:ID!){order(id:$id){id request:metafield(namespace:"$app",key:"preorder_request"){value compareDigest} response:metafield(namespace:"$app",key:"preorder_request_response"){value compareDigest}}}';
export async function loadCustomerUpdates(id,api=admin){
 const order=await getOrder(id,api),{order:fields}=await api(CUSTOMER_REQUEST_ADMIN_QUERY,{id});
 if(fields?.id!==id)throw Error('Customer updates are unavailable.');
 return {order,...fields,progress:readCustomerProgress(order.customerProgress),customerRequest:readCustomerRequest(fields.request),customerResponse:readCustomerResponse(fields.response)};
}
export async function publishCustomerUpdate(id,input,expectedDigest,api=admin,at=new Date().toISOString()){
 const o=await getOrder(id,api),f=financials(o);
 if(o.test||o.cancelledAt||f.mixed||f.review)throw Error('Resolve this order’s review state before publishing a customer update.');
 if((o.customerProgress?.compareDigest??null)!==expectedDigest)throw Error('Customer progress changed. Refresh before publishing.');
 if(o.customerProgress&&!readCustomerProgress(o.customerProgress))throw Error('Published customer progress is invalid; review it before replacing it.');
 const plans=orderProof(o).lines.map(l=>l.sellingPlan?.name).filter(Boolean);
 const next=customerUpdateRecord(orderStatus(o),input,o.customerProgress,plans,at);
 await atomicWrite(api,[{ownerId:id,namespace:'$app',key:'preorder_progress',type:'json',value:JSON.stringify(next),compareDigest:expectedDigest}]);
 return next;
}
export async function respondToCustomerRequest(id,requestId,input,expectedDigests,api=admin,at=new Date().toISOString()){
 const data=await loadCustomerUpdates(id,api),r=data.customerRequest;
 if(!r||r.id!==requestId||!requestPending(r,data.customerResponse))throw Error('The customer request changed or was already reviewed. Refresh.');
 if(data.order.test||(data.response?.compareDigest??null)!==expectedDigests.response||(data.request?.compareDigest??null)!==expectedDigests.request)throw Error('Customer response changed or this is a test order. Refresh.');
 if(!['reviewed','declined'].includes(input.outcome)||typeof input.message!=='string'||!input.message.trim()||input.message.length>800)throw Error('Choose a response and enter a public message of 1–800 characters.');
 const response={version:1,requestId:r.id,outcome:input.outcome,message:input.message.trim(),updatedAt:at};
 // The same-value request CAS prevents a reply being attached to a concurrent customer edit.
 await atomicWrite(api,[{ownerId:id,namespace:'$app',key:REQUEST_KEY,type:'json',value:data.request.value,compareDigest:data.request.compareDigest},{ownerId:id,namespace:'$app',key:RESPONSE_KEY,type:'json',value:JSON.stringify(response),compareDigest:expectedDigests.response}]);
 return response;
}

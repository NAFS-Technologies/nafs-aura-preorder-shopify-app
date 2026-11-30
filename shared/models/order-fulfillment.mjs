import {t} from './i18n.mjs';
import {admin,mutation} from './shopify.mjs';
import {financials,getOrder} from './store-v2.mjs';
import {hasOpenIssues,receivingLines} from './operations.mjs';

const routeOwner='location{id isFulfillmentService}';
const routeFields='id orderId status requestStatus updatedAt supportedActions{action} assignedLocation{name '+routeOwner+'} deliveryMethod{methodType}';
const fulfillmentScope='write_merchant_managed_fulfillment_orders';
export const FULFILLMENT_ACCESS_QUERY='query PreorderFulfillmentAccess{currentAppInstallation{app{apiKey} accessScopes{handle}} shop{myshopifyDomain}}';
export const FULFILLMENT_ROUTES_QUERY='query PreorderFulfillmentRoutes($id:ID!){order(id:$id){id fulfillmentOrders(first:50){nodes{'+routeFields+'} pageInfo{hasNextPage}}}}';
export const FULFILLMENT_ROUTE_QUERY='query PreorderFulfillmentRoute($id:ID!){fulfillmentOrder(id:$id){'+routeFields+' lineItems(first:100){nodes{id remainingQuantity requiresShipping lineItem{id}} pageInfo{hasNextPage}}}}';
export const FULFILLMENT_TRACKING_QUERY='query PreorderTracking($id:ID!){fulfillment(id:$id){id status updatedAt requiresShipping order{id} trackingInfo{company number url} fulfillmentOrders(first:25){nodes{id requestStatus assignedLocation{'+routeOwner+'} deliveryMethod{methodType}} pageInfo{hasNextPage}}}}';
export const FULFILLMENT_CREATE='mutation CreatePreorderFulfillment($fulfillment:FulfillmentInput!){fulfillmentCreate(fulfillment:$fulfillment){fulfillment{id} userErrors{field message}}}';
export const FULFILLMENT_TRACKING_UPDATE='mutation UpdatePreorderTracking($id:ID!,$trackingInfoInput:FulfillmentTrackingInput!,$notifyCustomer:Boolean!){fulfillmentTrackingInfoUpdate(fulfillmentId:$id,trackingInfoInput:$trackingInfoInput,notifyCustomer:$notifyCustomer){fulfillment{id} userErrors{field message}}}';
const validId=(value,type)=>new RegExp('^gid://shopify/'+type+'/[0-9]+$').test(value||'');
export const TRACKING_LIMIT=250;
const merchantRoute=route=>route.assignedLocation?.location?.isFulfillmentService===false&&route.requestStatus==='UNSUBMITTED';

export async function fulfillmentAccess(api=admin){
 return orderActionAccess(fulfillmentScope,api);
}
export async function orderActionAccess(scope,api=admin){
 const {currentAppInstallation:installation,shop}=await api(FULFILLMENT_ACCESS_QUERY);
 if(!Array.isArray(installation?.accessScopes))throw Error(t('orderMessages.fulfillment.access'));
 if(installation.accessScopes.some(item=>item.handle===scope))return {granted:true,href:''};
 const handle=/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.myshopify\.com$/i.exec(shop?.myshopifyDomain||'')?.[1];
 const client=installation.app?.apiKey;
 if(!handle||!client||!(/^[a-z0-9_-]+$/i).test(client))throw Error(t('orderMessages.fulfillment.authorization'));
 const href='https://admin.shopify.com/store/'+encodeURIComponent(handle)+'/oauth/install?client_id='+encodeURIComponent(client)+'&optional_scopes='+encodeURIComponent(scope);
 return {granted:false,href};
}

export function fulfillmentBlocker(order){
 const proof=financials(order);
 if(order.test||order.cancelledAt||proof.mixed||proof.review)return 'Review this preorder before managing fulfillment.';
 if(!proof.verified||proof.outstanding!==0||order.displayFinancialStatus!=='PAID')return 'Collect the full balance before shipping this preorder.';
 if(hasOpenIssues(order))return 'Resolve open preorder exceptions before shipping.';
 return '';
}
export function routeBlocker(route){
 if(route.status==='ON_HOLD')return 'On hold in Shopify';
 if(route.status==='SCHEDULED')return 'Scheduled in Shopify';
 if(!merchantRoute(route))return 'Managed through another fulfillment workflow';
 if(route.deliveryMethod?.methodType!=='SHIPPING')return 'Uses a different delivery workflow';
 if(!['OPEN','IN_PROGRESS'].includes(route.status)||!route.supportedActions.some(item=>item.action==='CREATE_FULFILLMENT'))return 'Shopify has not enabled fulfillment for this shipment';
 return '';
}

export async function listFulfillmentRoutes(id,api=admin){
 if(!validId(id,'Order'))throw Error(t('orderMessages.fulfillment.invalidOrder'));
 const {order}=await api(FULFILLMENT_ROUTES_QUERY,{id});
 if(order?.id!==id||!order.fulfillmentOrders?.nodes)throw Error(t('orderMessages.fulfillment.unavailable'));
 return {routes:order.fulfillmentOrders.nodes.filter(route=>!['CANCELLED','CLOSED'].includes(route.status)),hasMore:order.fulfillmentOrders.pageInfo.hasNextPage};
}

export async function prepareFulfillment(orderId,routeId,api=admin){
 if(!validId(routeId,'FulfillmentOrder'))throw Error(t('orderMessages.fulfillment.invalidRoute'));
 const [order,{fulfillmentOrder:route}]=await Promise.all([getOrder(orderId,api),api(FULFILLMENT_ROUTE_QUERY,{id:routeId})]);
 const blocker=fulfillmentBlocker(order);
 if(blocker)throw Error(blocker);
 if(route?.orderId!==orderId||route.id!==routeId)throw Error(t('orderMessages.fulfillment.routeMismatch'));
 const reason=routeBlocker(route);
 if(reason)throw Error(reason+'. Open the Shopify order for the available fulfillment actions.');
 if(!route.lineItems?.nodes||route.lineItems.pageInfo.hasNextPage)throw Error(t('orderMessages.fulfillment.tooManyLines'));
 const receipts=new Map(receivingLines(order).map(item=>[item.line.id,item]));
 const lines=route.lineItems.nodes.filter(line=>line.remainingQuantity>0).map(line=>{
  const receipt=receipts.get(line.lineItem.id);
  if(!receipt||!Number.isSafeInteger(line.remainingQuantity)||line.remainingQuantity>receipt.required)throw Error(t('orderMessages.fulfillment.quantities'));
  return {id:line.id,title:receipt.line.title,variant:receipt.line.variantTitle||'',quantity:line.remainingQuantity,
   available:line.requiresShipping&&receipt.received===receipt.required};
 });
 const revision=JSON.stringify([order.updatedAt,route.updatedAt,route.assignedLocation?.location?.id,lines.map(line=>[line.id,line.quantity,line.available])]);
 return {location:route.assignedLocation?.name||'Shipping location',lines,revision};
}

function trackingPackage(value,required){
 const number=String(value?.number||'').trim(),url=String(value?.url||'').trim();
 if(!number){
  if(required||url)throw Error(t('orderMessages.fulfillment.numberRequired'));
  return null;
 }
 if(number.length>255||/[\u0000-\u001f\u007f]/.test(number))throw Error(t('orderMessages.fulfillment.numberInvalid'));
 if(url){
  try{
   const parsed=new URL(url);
   if(!['https:','http:'].includes(parsed.protocol)||!parsed.hostname||parsed.username||parsed.password||/\s/.test(url)||url.length>2048)throw Error();
  }catch{throw Error(t('orderMessages.fulfillment.url'));}
 }
 return {number,url};
}
function trackingInput(value,required=false){
 const company=String(value?.company||'').trim();
 if(company.length>255||/[\u0000-\u001f\u007f]/.test(company))throw Error(t('orderMessages.fulfillment.numberInvalid'));
 const rows=value?.packages??[value];
 if(!Array.isArray(rows)||!rows.length||rows.length>TRACKING_LIMIT)throw Error('Enter 1–250 tracking numbers.');
 const packages=rows.map(row=>trackingPackage(row,required||!!company||rows.length>1));
 if(!packages[0])return null;
 const carrier=company?{company}:{};
 if(packages.length===1){
  const [{number,url}]=packages;
  return {number,...carrier,...(url?{url}:{})};
 }
 const numbers=packages.map(row=>row.number),urls=packages.map(row=>row.url);
 if(urls.some(Boolean)&&!urls.every(Boolean))throw Error('Enter a tracking URL for every package or leave all URLs blank.');
 return {numbers,...carrier,...(urls[0]?{urls}:{})};
}

async function writeFulfillment(api,query,variables,key){
 let data;
 try{data=await api(query,variables);}
 catch(error){throw Error((error instanceof Error?error.message+' ':'')+'Refresh the order and check its shipments before retrying.');}
 const {fulfillment}=mutation(data,key);
 if(!fulfillment?.id)throw Error(t('orderMessages.fulfillment.unconfirmed'));
 return fulfillment.id;
}

export async function createOrderFulfillment(orderId,routeId,input,api=admin){
 const trackingInfo=trackingInput(input.tracking);
 const selected=input.lineIds;
 if(!Array.isArray(selected)||!selected.length||selected.length!==new Set(selected).size||selected.some(id=>!validId(id,'FulfillmentOrderLineItem')))throw Error(t('orderMessages.fulfillment.selectItems'));
 const preview=await prepareFulfillment(orderId,routeId,api);
 if(preview.revision!==input.revision)throw Error(t('orderMessages.fulfillment.stale'));
 const lines=selected.map(id=>preview.lines.find(line=>line.id===id));
 if(lines.some(line=>!line?.available))throw Error(t('orderMessages.fulfillment.receipt'));
 // Submit each selected line's exact remaining quantity so Shopify can reject a repeated fulfillment.
 const fulfillmentLineItems=lines.map(line=>({id:line.id,quantity:line.quantity}));
 const fulfillment={lineItemsByFulfillmentOrder:[{fulfillmentOrderId:routeId,fulfillmentOrderLineItems:fulfillmentLineItems}],
  notifyCustomer:input.notifyCustomer===true,...(trackingInfo?{trackingInfo}:{})};
 return writeFulfillment(api,FULFILLMENT_CREATE,{fulfillment},'fulfillmentCreate');
}

export async function prepareTracking(orderId,shipmentId,api=admin){
 if(!validId(shipmentId,'Fulfillment'))throw Error(t('orderMessages.fulfillment.invalidShipment'));
 const [order,{fulfillment:shipment}]=await Promise.all([getOrder(orderId,api),api(FULFILLMENT_TRACKING_QUERY,{id:shipmentId})]);
 const blocker=fulfillmentBlocker(order);
 if(blocker)throw Error(blocker);
 if(shipment?.order?.id!==orderId||shipment.id!==shipmentId||shipment.status!=='SUCCESS'||!shipment.requiresShipping)throw Error(t('orderMessages.fulfillment.trackingUnavailable'));
 const routes=shipment.fulfillmentOrders;
 if(!routes?.nodes.length||routes.pageInfo.hasNextPage||routes.nodes.some(route=>!merchantRoute(route)||route.deliveryMethod?.methodType!=='SHIPPING'))throw Error(t('orderMessages.fulfillment.trackingWorkflow'));
 const entries=shipment.trackingInfo;
 if(entries.length>TRACKING_LIMIT)throw Error('This shipment exceeds Shopify’s tracking update limit.');
 const company=entries[0]?.company||'';
 if(entries.some(entry=>(entry.company||'')!==company))throw Error('Edit this shipment in Shopify to keep its different carriers.');
 const tracking={company,packages:entries.length?entries.map(({number,url})=>({number:number||'',url:url||''})):[{number:'',url:''}]};
 return {tracking,revision:JSON.stringify([shipment.updatedAt,tracking])};
}

export async function updateOrderTracking(orderId,shipmentId,input,api=admin){
 const trackingInfoInput=trackingInput(input.tracking,true);
 const preview=await prepareTracking(orderId,shipmentId,api);
 const {company,packages}=preview.tracking;
 const numbers=trackingInfoInput.numbers||[trackingInfoInput.number],urls=trackingInfoInput.urls||numbers.map(()=>trackingInfoInput.url||'');
 if(company===(trackingInfoInput.company||'')&&packages.length===numbers.length&&packages.every(({number,url},i)=>number===numbers[i]&&url===urls[i]))return shipmentId;
 if(preview.revision!==input.revision)throw Error(t('orderMessages.fulfillment.staleTracking'));
 return writeFulfillment(api,FULFILLMENT_TRACKING_UPDATE,{id:shipmentId,trackingInfoInput,notifyCustomer:input.notifyCustomer===true},'fulfillmentTrackingInfoUpdate');
}

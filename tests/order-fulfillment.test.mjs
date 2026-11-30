import './helpers/aura-locale.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {ORDER_TAG,PRODUCT_TAG} from '../shared/models/store-v2.mjs';
import {
 FULFILLMENT_ACCESS_QUERY,FULFILLMENT_CREATE,FULFILLMENT_ROUTES_QUERY,FULFILLMENT_ROUTE_QUERY,
 FULFILLMENT_TRACKING_QUERY,FULFILLMENT_TRACKING_UPDATE,RELEASE_PREORDER_HOLD,createOrderFulfillment,fulfillmentAccess,
 listFulfillmentRoutes,prepareFulfillment,prepareTracking,releasablePreorderHold,releasePreorderHold,updateOrderTracking
} from '../shared/models/order-fulfillment.mjs';

const gid=(type,id=1)=>'gid://shopify/'+type+'/'+id;
const orderId=gid('Order'),routeId=gid('FulfillmentOrder'),shipmentId=gid('Fulfillment');
const lineId=gid('LineItem'),itemId=gid('FulfillmentOrderLineItem');
const at='2026-11-29T00:00:00Z';
const money=amount=>({shopMoney:{amount,currencyCode:'BDT'}});
const connection=nodes=>({nodes,pageInfo:{hasNextPage:false}});
const receipt=(quantity=2,issues=[])=>({value:JSON.stringify({version:1,receipts:[{lineId,quantity}],issues,events:[]})});
const order={
 id:orderId,updatedAt:at,tags:[ORDER_TAG],test:false,displayFinancialStatus:'PAID',paymentTerms:{id:gid('PaymentTerms')},
 totalPriceSet:money('100.00'),currentTotalPriceSet:money('100.00'),netPaymentSet:money('100.00'),totalOutstandingSet:money('0.00'),
 lineItems:connection([{id:lineId,title:'Dress',quantity:2,currentQuantity:2,discountedTotalSet:money('100.00'),
  product:{tags:[PRODUCT_TAG]},sellingPlan:{sellingPlanId:gid('SellingPlan'),name:'Aura Preorder · 50% advance'}}]),
 operations:receipt()
};
const route={
 id:routeId,orderId,status:'OPEN',requestStatus:'UNSUBMITTED',updatedAt:at,supportedActions:[{action:'CREATE_FULFILLMENT'}],
 assignedLocation:{name:'Main warehouse',location:{id:gid('Location'),isFulfillmentService:false}},deliveryMethod:{methodType:'SHIPPING'},
 lineItems:connection([{id:itemId,remainingQuantity:2,requiresShipping:true,lineItem:{id:lineId}}])
};
const shipment={
 id:shipmentId,status:'SUCCESS',updatedAt:at,requiresShipping:true,order:{id:orderId},
 fulfillmentOrders:connection([route]),trackingInfo:[{company:'DHL',number:'ABC',url:'https://example.com/ABC'}]
};
function fakeShop(initial={}){
 const state={order,route,shipment,...initial},writes=[];
 const api=async(query,variables)=>{
  if(query===FULFILLMENT_ROUTES_QUERY)return {order:{id:orderId,fulfillmentOrders:connection([state.route])}};
  if(query===FULFILLMENT_ROUTE_QUERY)return {fulfillmentOrder:state.route};
  if(query===FULFILLMENT_TRACKING_QUERY)return {fulfillment:state.shipment};
  if(query.startsWith('query NativePreorder'))return {order:state.order,shop:state.shop};
  writes.push({query,variables});
  if(state.writeError)throw Error(state.writeError);
  if(query===RELEASE_PREORDER_HOLD)return {fulfillmentOrderReleaseHold:{
   fulfillmentOrder:{id:routeId,fulfillmentHolds:state.remainingHolds??[]},userErrors:[]
  }};
  const key=query===FULFILLMENT_CREATE?'fulfillmentCreate':'fulfillmentTrackingInfoUpdate';
  return {[key]:{fulfillment:{id:shipmentId},userErrors:[]}};
 };
 return {state,writes,api};
}

test('merchant fulfillment sends only the explicitly selected current Shopify quantities',async()=>{
 const {api,writes,state}=fakeShop();
 assert.equal((await listFulfillmentRoutes(orderId,api)).routes[0].id,routeId);
 const preview=await prepareFulfillment(orderId,routeId,api);
 assert.deepEqual(preview.lines,[{id:itemId,title:'Dress',variant:'',quantity:2,available:true}]);
 const input={revision:preview.revision,lineIds:[itemId],tracking:{company:' DHL ',number:' 123 '},notifyCustomer:true};
 assert.equal(await createOrderFulfillment(orderId,routeId,input,api),shipmentId);
 assert.deepEqual(writes,[{query:FULFILLMENT_CREATE,variables:{fulfillment:{
  lineItemsByFulfillmentOrder:[{fulfillmentOrderId:routeId,fulfillmentOrderLineItems:[{id:itemId,quantity:2}]}],
  trackingInfo:{company:'DHL',number:'123'},notifyCustomer:true
 }}}]);
 state.route={...route,lineItems:connection([{...route.lineItems.nodes[0],remainingQuantity:1}])};
 await assert.rejects(createOrderFulfillment(orderId,routeId,input,api),/changed/);
 assert.equal(writes.length,1);
});

test('fulfillment denies partial payment, unreceived items, exceptions and unsupported Shopify routes',async()=>{
 const {api,writes,state}=fakeShop();
 state.order={...order,displayFinancialStatus:'PARTIALLY_PAID',netPaymentSet:money('50.00'),totalOutstandingSet:money('50.00')};
 await assert.rejects(prepareFulfillment(orderId,routeId,api),/full balance/);
 state.order={...order,operations:receipt(1)};
 const preview=await prepareFulfillment(orderId,routeId,api);
 assert.equal(preview.lines[0].available,false);
 await assert.rejects(createOrderFulfillment(orderId,routeId,{revision:preview.revision,lineIds:[itemId]},api),/full receipt/);
 state.order={...order,operations:receipt(2,[{status:'Open'}])};
 await assert.rejects(prepareFulfillment(orderId,routeId,api),/open preorder exceptions/);
 state.order=order;
 state.route={...route,status:'ON_HOLD'};
 await assert.rejects(prepareFulfillment(orderId,routeId,api),/On hold/);
 state.route={...route,assignedLocation:{location:{isFulfillmentService:true}}};
 await assert.rejects(prepareFulfillment(orderId,routeId,api),/another fulfillment workflow/);
 state.route={...route,id:gid('FulfillmentOrder',2),orderId:gid('Order',2)};
 await assert.rejects(prepareFulfillment(orderId,routeId,api),/did not expose/);
 assert.equal(writes.length,0);
});

test('release checks a single unknown-delivery-date hold and sends only its exact ID',async()=>{
 const hold={id:gid('FulfillmentHold'),reason:'UNKNOWN_DELIVERY_DATE',reasonNotes:null,heldByRequestingApp:false};
 const otherHold={...hold,id:gid('FulfillmentHold',2),reason:'HIGH_RISK_OF_FRAUD'};
 const heldRoute={...route,status:'ON_HOLD',fulfillmentHolds:[hold],supportedActions:[{action:'RELEASE_HOLD'}]};
 const {api,writes,state}=fakeShop({route:heldRoute,remainingHolds:[otherHold]});
 assert.equal(releasablePreorderHold(heldRoute),hold.id);
 for(const disallowed of [
  {...heldRoute,fulfillmentHolds:[hold,otherHold]},
  {...heldRoute,fulfillmentHolds:[otherHold]},
  {...heldRoute,fulfillmentHolds:[{...hold,reasonNotes:'Merchant instruction'}]},
  {...heldRoute,fulfillmentHolds:[{...hold,heldByRequestingApp:true}]},
  {...heldRoute,supportedActions:[]},
  {...heldRoute,deliveryMethod:{methodType:'PICK_UP'}}
 ]){
  state.route=disallowed;
  assert.equal(releasablePreorderHold(disallowed),'');
  await assert.rejects(releasePreorderHold(orderId,routeId,hold.id,api),/hold changed/);
 }
 state.route=heldRoute;
 await assert.rejects(releasePreorderHold(orderId,routeId,otherHold.id,api),/hold changed/);
 state.order={...order,operations:receipt(1)};
 await assert.rejects(releasePreorderHold(orderId,routeId,hold.id,api),/full receipt/);
 state.order={...order,operations:receipt(2,[{status:'Open'}])};
 await assert.rejects(releasePreorderHold(orderId,routeId,hold.id,api),/open preorder exceptions/);
 state.order={...order,displayFinancialStatus:'PARTIALLY_PAID',netPaymentSet:money('50.00'),totalOutstandingSet:money('50.00')};
 await assert.rejects(releasePreorderHold(orderId,routeId,hold.id,api),/full balance/);
 assert.equal(writes.length,0);
 state.order=order;
 await releasePreorderHold(orderId,routeId,hold.id,api);
 assert.deepEqual(writes,[{query:RELEASE_PREORDER_HOLD,variables:{id:routeId,holdIds:[hold.id]}}]);
});

test('test fulfillment and tracking require Shopify to identify the store as a development store',async()=>{
 const {api,writes,state}=fakeShop({order:{...order,test:true,developmentStore:true}});
 await assert.rejects(prepareFulfillment(orderId,routeId,api),/Review this preorder/);
 state.shop={plan:{partnerDevelopment:false}};
 await assert.rejects(prepareTracking(orderId,shipmentId,api),/Review this preorder/);
 assert.equal(writes.length,0);

 state.shop={plan:{partnerDevelopment:true}};
 const preview=await prepareFulfillment(orderId,routeId,api);
 assert.equal(preview.lines[0].available,true);
 await createOrderFulfillment(orderId,routeId,{revision:preview.revision,lineIds:[itemId]},api);
 const tracking=await prepareTracking(orderId,shipmentId,api);
 await updateOrderTracking(orderId,shipmentId,{revision:tracking.revision,tracking:{number:'DEV-TEST'}},api);
 assert.deepEqual(writes.map(write=>write.query),[FULFILLMENT_CREATE,FULFILLMENT_TRACKING_UPDATE]);
});

test('tracking protects ownership and prior package data, and identical retries do not resend updates',async()=>{
 const {api,writes,state}=fakeShop();
 const preview=await prepareTracking(orderId,shipmentId,api);
 const request={revision:preview.revision,tracking:{number:'NEW',company:'UPS',url:'https://example.com/NEW'}};
 await assert.rejects(updateOrderTracking(orderId,shipmentId,{...request,tracking:{number:'NEW',url:'javascript:alert(1)'}},api),/HTTP or HTTPS/);
 await updateOrderTracking(orderId,shipmentId,request,api);
 assert.deepEqual(writes,[{query:FULFILLMENT_TRACKING_UPDATE,variables:{id:shipmentId,trackingInfoInput:request.tracking,notifyCustomer:false}}]);
 state.shipment={...shipment,updatedAt:'later',trackingInfo:[request.tracking]};
 await updateOrderTracking(orderId,shipmentId,{...request,notifyCustomer:true},api);
 await assert.rejects(updateOrderTracking(orderId,shipmentId,{...request,tracking:{number:'STALE'}},api),/changed elsewhere/);
 state.shipment={...shipment,trackingInfo:[...shipment.trackingInfo,request.tracking]};
 await assert.rejects(prepareTracking(orderId,shipmentId,api),/different carriers/);
 state.shipment={...shipment,fulfillmentOrders:connection([])};
 await assert.rejects(prepareTracking(orderId,shipmentId,api),/tracking in Shopify/);
 assert.equal(writes.length,1);
});

test('tracking preserves every package, pairs URLs by position, and rejects changed package snapshots',async()=>{
 const second={company:'DHL',number:'DEF',url:'https://example.com/DEF'};
 const {state,api,writes}=fakeShop({shipment:{...shipment,trackingInfo:[...shipment.trackingInfo,second]}});
 const preview=await prepareTracking(orderId,shipmentId,api);
 assert.deepEqual(preview.tracking,{company:'DHL',packages:[{number:'ABC',url:'https://example.com/ABC'},{number:'DEF',url:second.url}]});
 const {revision}=preview;
 const packages=[{number:'NEW',url:'https://example.com/NEW'},{number:'DEF',url:second.url}];
 const tracking={company:'DHL',packages};
 await assert.rejects(updateOrderTracking(orderId,shipmentId,{revision,tracking:{...tracking,packages:[packages[0],{number:'DEF'}]}},api),/every package/);
 await assert.rejects(updateOrderTracking(orderId,shipmentId,{revision,tracking:{...tracking,packages:Array(251).fill(packages[0])}},api),/250/);
 await updateOrderTracking(orderId,shipmentId,{revision,tracking,notifyCustomer:true},api);
 assert.deepEqual(writes[0].variables,{id:shipmentId,trackingInfoInput:{company:'DHL',numbers:['NEW','DEF'],urls:['https://example.com/NEW',second.url]},notifyCustomer:true});
 state.shipment={...shipment,trackingInfo:packages.map(item=>({...item,company:'DHL'}))};
 await updateOrderTracking(orderId,shipmentId,{revision,tracking,notifyCustomer:true},api);
 await assert.rejects(updateOrderTracking(orderId,shipmentId,{revision,tracking:{...tracking,packages:[packages[0]]}},api),/changed elsewhere/);
 assert.equal(writes.length,1);

 const create=await prepareFulfillment(orderId,routeId,api);
 await createOrderFulfillment(orderId,routeId,{revision:create.revision,lineIds:[itemId],tracking:{company:'DHL',packages:[{number:'AB'},{number:'CD'}]}},api);
 assert.deepEqual(writes[1].variables.fulfillment.trackingInfo,{company:'DHL',numbers:['AB','CD']});

 state.shipment={...shipment,fulfillmentOrders:connection([{...route,requestStatus:'ACCEPTED'}])};
 await assert.rejects(prepareTracking(orderId,shipmentId,api),/tracking in Shopify/);
});

test('ambiguous fulfillment writes tell the merchant to reconcile before retrying',async()=>{
 const {api}=fakeShop({writeError:'Connection dropped.'});
 const {revision}=await prepareFulfillment(orderId,routeId,api);
 await assert.rejects(createOrderFulfillment(orderId,routeId,{revision,lineIds:[itemId]},api),/check its shipments before retrying/);
});

test('optional fulfillment authorization links only to the current Shopify shop and app',async()=>{
 const client='abc123',scope='write_merchant_managed_fulfillment_orders';
 const installation={app:{apiKey:client},accessScopes:[]};
 const api=async query=>{
  assert.equal(query,FULFILLMENT_ACCESS_QUERY);
  return {currentAppInstallation:installation,shop:{myshopifyDomain:'fixture-shop.myshopify.com'}};
 };
 const grant='https://admin.shopify.com/store/fixture-shop/oauth/install?client_id='+client+'&optional_scopes=';
 assert.deepEqual(await fulfillmentAccess(api),{granted:false,href:grant+encodeURIComponent(scope+',read_locations')});
 installation.accessScopes=[{handle:scope}];
 assert.deepEqual(await fulfillmentAccess(api),{granted:false,href:grant+'read_locations'});
 installation.accessScopes.push({handle:'read_locations'});
 assert.deepEqual(await fulfillmentAccess(api),{granted:true,href:''});
 await assert.rejects(fulfillmentAccess(async()=>({
  currentAppInstallation:{...installation,accessScopes:[]},shop:{myshopifyDomain:'fixture-shop.myshopify.com.attacker.test'}
 })),/could not open/);
});

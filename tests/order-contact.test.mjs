import './helpers/aura-locale.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {canEditOrderContact,saveOrderContact} from '../shared/models/order-contact.mjs';
import {ORDER_TAG,PRODUCT_TAG} from '../shared/models/store-v2.mjs';

const order={
 id:'gid://shopify/Order/1',tags:[ORDER_TAG],displayFulfillmentStatus:'UNFULFILLED',email:'buyer@example.com',phone:'',
 lineItems:{nodes:[{product:{tags:[PRODUCT_TAG]},sellingPlan:{sellingPlanId:'gid://shopify/SellingPlan/1',name:'Aura Preorder · 30% advance'}}]},
 shippingAddress:{firstName:'Buyer',address1:'Main Road',address2:'Suite A',city:'Dhaka',zip:'1200',countryCodeV2:'BD',provinceCode:'C'}
};

function mock(latest=order){
 const writes=[];
 const api=async(query,variables)=>{
  if(query.startsWith('query'))return {order:latest};
  writes.push(variables.input);
  return {orderUpdate:{order:{id:order.id}}};
 };
 return {api,writes};
}

test('edit order contact patches only changed fields and blocks stale writes',async()=>{
 const {api,writes}=mock();
 await saveOrderContact(order,'contact',{email:'updated@example.com',phone:''},api);
 assert.deepEqual(writes,[{id:order.id,email:'updated@example.com'}]);
 const stale=mock({...order,email:'another@example.com'});
 await assert.rejects(()=>saveOrderContact(order,'contact',{email:'updated@example.com'},stale.api),/changed elsewhere/);
 assert.equal(stale.writes.length,0);
});

test('shipping edits preserve the Shopify country, region and untouched address fields',async()=>{
 const {api,writes}=mock();
 await saveOrderContact(order,'shipping',{address1:'New Road',address2:''},api);
 assert.deepEqual(writes[0].shippingAddress,{
  firstName:'Buyer',lastName:null,company:null,address1:'New Road',address2:null,city:'Dhaka',zip:'1200',
  phone:null,countryCode:'BD',provinceCode:'C'
 });
 const shipped=mock({...order,displayFulfillmentStatus:'FULFILLED'});
 await assert.rejects(()=>saveOrderContact(order,'shipping',{address1:'New Road'},shipped.api),/order state changed/);
 assert.equal(shipped.writes.length,0);
});

test('contact editor refuses test, cancelled, mixed and unrelated orders',()=>{
 for(const patch of [{test:true},{cancelledAt:'2026-11-30'},{tags:[ORDER_TAG,'aura-preorder-mixed']},{tags:[]}])
  assert.equal(canEditOrderContact({...order,...patch},'contact'),false);
});

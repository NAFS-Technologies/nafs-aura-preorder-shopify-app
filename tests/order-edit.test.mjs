import './helpers/aura-locale.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {beginItemEdit,previewItemEdit,saveItemEdit,editBegin,editDetails,editQuantity,editCommit} from '../shared/models/order-edit.mjs';
import {ORDER_TAG,PRODUCT_TAG} from '../shared/models/store-v2.mjs';

function setup(){
 const id='gid://shopify/Order/1',revision='2026-10-01T00:00:00Z';
 const id1='gid://shopify/CalculatedLineItem/1',id2='gid://shopify/CalculatedLineItem/2';
 const money=amount=>({presentmentMoney:{amount,currencyCode:'USD'}});
 const order={id,updatedAt:revision,test:false,merchantEditable:true,presentmentCurrencyCode:'USD',tags:[ORDER_TAG],
  lineItems:{nodes:[{currentQuantity:2,sellingPlan:{name:'Aura Preorder · 20% advance',sellingPlanId:'gid://shopify/SellingPlan/1'},product:{tags:[PRODUCT_TAG]}}]}};
 const draft={id:'gid://shopify/CalculatedOrder/1',originalOrder:{id,updatedAt:revision},lineItems:{pageInfo:{hasNextPage:false},nodes:[
  {id:id1,title:'Top',quantity:2,editableQuantity:1,restockable:true,restocking:false},
  {id:id2,title:'Skirt',quantity:1,editableQuantity:1,restockable:true,restocking:false}
 ]},stagedChanges:{nodes:[],pageInfo:{hasNextPage:false}},totalPriceSet:money('20'),totalOutstandingSet:money('0')};
 const writes=[];
 let field=null,digest=0,commitError=false;
 const api=async(query,variables)=>{
  if(query===editBegin)return {orderEditBegin:{calculatedOrder:structuredClone(draft)}};
  if(query===editDetails)return {node:structuredClone(draft)};
  if(query===editQuantity){
   writes.push(variables);
   const line=draft.lineItems.nodes.find(item=>item.id===variables.line);
   line.quantity=variables.quantity;line.restocking=variables.restock;
   draft.totalPriceSet=money('15');draft.totalOutstandingSet=money('-5');
   draft.stagedChanges.nodes.push({__typename:'OrderStagedChangeDecrementItem'});
   return {orderEditSetQuantity:{calculatedLineItem:line}};
  }
  if(query===editCommit){
   writes.push(variables);
   if(commitError)throw Error('Connection was interrupted');
   draft.committed=true;
   return {orderEditCommit:{order:{id}}};
  }
  if(query.includes('NativePreorder'))return {order};
  if(query.includes('PrivateState'))return {currentAppInstallation:{id:'owner',f0:query.includes('item_edit_')?field:null}};
  if(query.includes('metafieldsSet')){
   const input=variables.input[0];
   assert.equal(input.compareDigest,field?.compareDigest??null);
   field={value:input.value,compareDigest:String(++digest)};
   return {metafieldsSet:{metafields:[field]}};
  }
  throw Error('Unexpected request');
 };
 return {api,id,id1,id2,order,writes,draft,timeout:()=>{commitError=true;}};
}

test('item edits preserve fulfilled units and preview the native total before committing',async()=>{
 const {api,id,id1,id2,writes}=setup();
 const session=await beginItemEdit(id,api);
 await assert.rejects(previewItemEdit(id,session,{[id1]:'0'},true,api),/whole quantity/);
 assert.equal(writes.length,0);
 const preview=await previewItemEdit(id,session,{[id2]:'0'},true,api);
 assert.equal(preview.total,1500);
 assert.equal(preview.outstanding,-500);
 assert.deepEqual(writes,[{id:session.id,line:id2,quantity:0,restock:true}]);
 await saveItemEdit(id,session,preview,{notify:true,note:' Correct quantity '},api);
 assert.deepEqual(writes.at(-1),{id:session.id,notify:true,note:'Correct quantity'});
});

test('changed quote and unknown commit results prevent a second edit submission',async()=>{
 const {api,id,id2,draft,writes,timeout}=setup();
 const session=await beginItemEdit(id,api);
 const preview=await previewItemEdit(id,session,{[id2]:2},false,api);
 draft.totalPriceSet.presentmentMoney.amount='21';
 await assert.rejects(saveItemEdit(id,session,preview,{},api),/edit session changed/);
 draft.totalPriceSet.presentmentMoney.amount='15';
 timeout();
 await assert.rejects(saveItemEdit(id,session,preview,{},api),/did not confirm/);
 await assert.rejects(saveItemEdit(id,session,preview,{},api),/did not confirm/);
 assert.equal(writes.length,2);
});

test('item editing is unavailable while a payment outcome is uncertain',async()=>{
 const {id,api,order}=setup();order.paymentAction={value:'{"status":"partial"}'};
 await assert.rejects(beginItemEdit(id,api),/cannot edit/);
});

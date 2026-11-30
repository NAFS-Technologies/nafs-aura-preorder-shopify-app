import test from 'node:test';
import assert from 'node:assert/strict';
import {
 PURCHASE_LIST_QUERY,PURCHASE_VARIANTS_QUERY,changePurchase,getPurchase,listPurchases,listPurchaseVariants,
 purchaseDraft,purchaseOrderCsv,purchaseStatus,purchaseTotals,savePurchase
} from '../shared/models/purchase-orders.mjs';

const id='c9e74121070b4280a605b933d012875c';
const otherId='d9e74121070b4280a605b933d012875c';
const variant='gid://shopify/ProductVariant/12';
const draft={
 currency:'BDT',supplier:'Supplier',destination:'Warehouse',arrival:'2026-12-12',
 reference:'R-01',terms:'Net 30',note:'=HYPERLINK("example")',shipping:'20.25',tax:'5.05',
 lines:[{id:variant,title:'Preorder product',variant:'Medium',sku:'SKU-12',quantity:'3',unitCost:'100.50'}]
};
function fakeStore(){
 const current=new Map();
 let writes=0;
 const api=async(query,variables)=>{
  if(query===PURCHASE_LIST_QUERY){
   return {currentAppInstallation:{metafields:variables.after?
    {nodes:[...current].map(([key,record])=>({key,value:record.value})),pageInfo:{hasNextPage:false}}:
    {nodes:[{key:'settings_v1',value:'{}'}],pageInfo:{hasNextPage:true,endCursor:'next'}}}};
  }
  if(query.startsWith('query PrivateState')){
   const key=query.match(/key:"([^"]+)"/)[1];
   return {currentAppInstallation:{id:'gid://shopify/AppInstallation/1',f0:current.get(key)||null}};
  }
  assert.match(query,/^mutation Atomic/);
  const [field]=variables.input;
  assert.equal(field.compareDigest,current.get(field.key)?.compareDigest??null);
  const next={value:field.value,compareDigest:String(++writes)};
  current.set(field.key,next);
  return {metafieldsSet:{metafields:[next],userErrors:[]}};
 };
 return {api,writes:()=>writes};
}

test('purchase drafts are idempotent and concurrent edits are rejected',async()=>{
 const {api,writes}=fakeStore();
 const created=await savePurchase(id,draft,null,api);
 assert.equal(purchaseStatus(created),'Draft');
 assert.deepEqual(purchaseTotals(created),{subtotal:30150,total:32680,complete:true});
 assert.deepEqual(purchaseDraft(created),draft);
 assert.match(purchaseOrderCsv(created),/"'=HYPERLINK\(""example""\)"/);
 await savePurchase(id,draft,null,api);
 assert.equal(writes(),1);
 const read=await getPurchase(id,api);
 await savePurchase(id,{...draft,terms:'Prepaid'},read.digest,api);
 await assert.rejects(savePurchase(id,{...draft,terms:'Net 60'},read.digest,api),/changed elsewhere/);
 assert.equal((await listPurchases(api))[0].terms,'Prepaid');
});

test('ordering validates terms and receiving cannot exceed or lower recorded quantities',async()=>{
 const {api}=fakeStore();
 const action=async(kind,extra={})=>changePurchase(id,{kind,...extra},(await getPurchase(id,api)).digest,api);
 await savePurchase(id,{...draft,lines:[{...draft.lines[0],unitCost:''}]},null,api);
 await assert.rejects(action('order'),/supplier, destination and unit cost/);
 await savePurchase(id,draft,(await getPurchase(id,api)).digest,api);
 assert.equal(purchaseStatus(await action('order')),'Ordered');
 const old=(await getPurchase(id,api)).digest;
 const receive=received=>action('receive',{variantId:variant,received});
 await assert.rejects(receive('4'),/whole number from 0 to 3/);
 assert.equal(purchaseStatus(await receive('2')),'Partially received');
 await assert.rejects(changePurchase(id,{kind:'receive',variantId:variant,received:3},old,api),/changed elsewhere/);
 await assert.rejects(receive('1'),/whole number from 2 to 3/);
 await assert.rejects(action('cancel'),/cannot be cancelled/);
 assert.equal(purchaseStatus(await receive('3')),'Received');

 await savePurchase(otherId,draft,null,api);
 const cancelled=await changePurchase(otherId,{kind:'cancel'},(await getPurchase(otherId,api)).digest,api);
 assert.equal(purchaseStatus(cancelled),'Cancelled');
});

test('purchase validation handles ISO currency precision, duplicate variants and dates',async()=>{
 const {api}=fakeStore();
 await assert.rejects(savePurchase(id,{...draft,currency:'XYZ'},null,api),/valid three-letter currency/);
 await assert.rejects(savePurchase(id,{...draft,currency:'JPY'},null,api),/unit cost/);
 await assert.rejects(savePurchase(id,{...draft,arrival:'2026-02-30'},null,api),/valid expected arrival/);
 await assert.rejects(savePurchase(id,{...draft,lines:[draft.lines[0],draft.lines[0]]},null,api),/only once/);
});

test('purchase requirements retain their source dates and variant search stays scoped',async()=>{
 const {api}=fakeStore();
 const source={from:'2026-11-01',to:'2026-11-30'};
 const line={...draft.lines[0],source};
 const order=await savePurchase(id,{...draft,lines:[line]},null,api);
 assert.deepEqual(purchaseDraft(order).lines[0].source,source);
 const response={nodes:[],pageInfo:{hasNextPage:false}};
 const search='x" OR tag:other';
 assert.equal(await listPurchaseVariants('next',search,async(query,variables)=>{
  assert.equal(query,PURCHASE_VARIANTS_QUERY);
  assert.equal(variables.after,'next');
  assert.equal(variables.q,'tag:aura-preorder-v2 product_status:ACTIVE,DRAFT '+JSON.stringify(search));
  return {productVariants:response};
 }),response);
});

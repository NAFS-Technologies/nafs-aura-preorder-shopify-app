import assert from 'node:assert/strict';
import test from 'node:test';
import {createProductOption,createProductVariant,editProductOption,readProductVariants,removeProductOption,removeProductVariant,saveVariantEdits,variantDraft} from '../shared/models/product-variants.mjs';
import {PRODUCT_TAG} from '../shared/models/store-v2.mjs';

const productId='gid://shopify/Product/123';
const variantId='gid://shopify/ProductVariant/456';
const imageId='gid://shopify/MediaImage/789';
const optionId='gid://shopify/ProductOption/1';
const smallId='gid://shopify/ProductOptionValue/1';
const largeId='gid://shopify/ProductOptionValue/2';
const variant={
 id:variantId,title:'Small',price:'15.00',compareAtPrice:'18.00',sku:'OLD',barcode:null,
 inventoryItem:{sku:'OLD',tracked:false,requiresShipping:true},inventoryQuantity:0,
 inventoryPolicy:'DENY',selectedOptions:[{name:'Size',value:'Small'}],media:{nodes:[]}
};
const option={
 id:optionId,name:'Size',linkedMetafield:null,
 optionValues:[{id:smallId,name:'Small',hasVariants:true},{id:largeId,name:'Large',hasVariants:false}]
};
const product={
 id:productId,tags:[PRODUCT_TAG],status:'DRAFT',config:{value:'{"version":2,"enabled":false}'},
 hasOnlyDefaultVariant:false,options:[option],
 media:{nodes:[{id:imageId,status:'READY',image:{url:'https://cdn.shopify.com/image.png'}}]},
 variants:{nodes:[variant],pageInfo:{hasNextPage:false,endCursor:null}}
};

function harness(initial=product){
 let current=initial;
 const calls=[];
 return {
  calls,
  replace(next){current=next;},
  api:async(query,variables)=>{
   if(query.includes('query AuraVariantEditor'))return {shop:{currencyCode:'USD'},product:current};
   const mutation=query.match(/\s+(product\w+)\(/)?.[1];
   calls.push({mutation,variables});
   return {[mutation]:{product:{id:productId},productVariants:[{id:variantId}],userErrors:[]}};
  }
 };
}

test('variant edits patch only edited fields and refuse cross-product media',async()=>{
 const {api,calls}=harness();
 const snapshot=await readProductVariants(productId,api);
 await assert.rejects(saveVariantEdits(snapshot,[{id:variantId,changes:{mediaId:'gid://shopify/MediaImage/999'}}],api),/from this product/);
 assert.equal(calls.length,0);
 await saveVariantEdits(snapshot,[{id:variantId,changes:{price:'16.00',sku:'NEW',mediaId:imageId}}],api);
 assert.deepEqual(calls[0],{
  mutation:'productVariantsBulkUpdate',
  variables:{id:productId,variants:[{id:variantId,price:'16.00',mediaId:imageId,inventoryItem:{sku:'NEW'}}]}
 });
});

test('variant writes recheck stale fields and active preorder inventory safeguards',async()=>{
 const live={...product,status:'ACTIVE',config:{value:'{"version":2,"enabled":true}'}};
 const {api,calls,replace}=harness(live);
 const snapshot=await readProductVariants(productId,api);
 await assert.rejects(saveVariantEdits(snapshot,[{id:variantId,changes:{price:'0'}}],api),/positive price/);
 await assert.rejects(saveVariantEdits(snapshot,[{id:variantId,changes:{requiresShipping:false}}],api),/draft preorder/);
 await assert.rejects(createProductOption(snapshot,'Color',['Blue'],api),/draft/);
 replace({...live,variants:{...product.variants,nodes:[{...variant,price:'17.00'}]}});
 await assert.rejects(saveVariantEdits(snapshot,[{id:variantId,changes:{price:'16.00'}}],api),/changed while/);
 assert.equal(calls.length,0);
});

test('add variant checks duplicate combinations and retains the existing variant',async()=>{
 const {api,calls}=harness();
 const snapshot=await readProductVariants(productId,api);
 const draft={...variantDraft(null,snapshot.options),price:'12.50'};
 await assert.rejects(createProductVariant(snapshot,{...draft,optionValues:{[optionId]:smallId}},api),/already uses/);
 await createProductVariant(snapshot,{...draft,optionValues:{[optionId]:largeId}},api);
 assert.equal(calls[0].mutation,'productVariantsBulkCreate');
 assert.deepEqual(calls[0].variables.variants[0].optionValues,[{id:largeId,optionId}]);
 assert.equal(calls[0].variables.variants[0].inventoryItem.requiresShipping,true);
});

test('option editing preserves active values and option removal uses a guarded mutation',async()=>{
 const {api,calls}=harness();
 const snapshot=await readProductVariants(productId,api);
 await createProductOption(snapshot,'Color',['Sand','Blue'],api);
 await assert.rejects(editProductOption(snapshot,optionId,'Size',[option.optionValues[1]],[],api),/reassigning/);
 await editProductOption(snapshot,optionId,'Fit',[option.optionValues[0]],['Medium'],api);
 assert.deepEqual(calls[1].variables,{id:productId,option:{id:optionId,name:'Fit'},add:[{name:'Medium'}],update:[],remove:[largeId]});
 await removeProductOption(snapshot,optionId,api);
 assert.equal(calls[2].mutation,'productOptionsDelete');
});

test('variant deletion requires an untracked, unstocked nonfinal draft variant without a purchase plan',async()=>{
 const other={...variant,id:'gid://shopify/ProductVariant/457',title:'Large'};
 const draft={...product,variants:{...product.variants,nodes:[variant,other]}};
 const {api,calls,replace}=harness(draft);
 const snapshot=await readProductVariants(productId,api);
 replace({...draft,config:{value:'{"version":2,"enabled":false,"planId":"gid://shopify/SellingPlan/1"}'}});
 await assert.rejects(removeProductVariant(snapshot,variantId,api),/without a purchase plan/);
 replace({...draft,variants:{...draft.variants,nodes:[{...variant,inventoryItem:{...variant.inventoryItem,tracked:true}},other]}});
 const trackedSnapshot=await readProductVariants(productId,api);
 await assert.rejects(removeProductVariant(trackedSnapshot,variantId,api),/untracked/);
 replace(draft);
 await removeProductVariant(snapshot,variantId,api);
 assert.deepEqual(calls,[{mutation:'productVariantsBulkDelete',variables:{id:productId,variants:[variantId]}}]);
});

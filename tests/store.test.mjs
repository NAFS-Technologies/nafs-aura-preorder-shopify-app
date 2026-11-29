import test from 'node:test';import assert from 'node:assert/strict';import {nativePlanInput,orderStatus,financials,transitionAllowed,exportStatus,exportSummary,exportRevision,exportRowsV2,PRODUCT_TAG,ORDER_TAG,listProducts,ensureLandingCollection,updateCatalogDetails} from '../shared/models/store-v2.mjs';
const money=amount=>({shopMoney:{amount:String(amount),currencyCode:'USD'}});
const record=(patch={})=>({id:'gid://shopify/Order/1',name:'#1001',createdAt:'2026-11-26T00:00:00Z',tags:[ORDER_TAG],test:false,cancelledAt:null,displayFinancialStatus:'PARTIALLY_PAID',paymentTerms:{id:'gid://shopify/PaymentTerms/1'},totalPriceSet:money('100.00'),currentTotalPriceSet:money('100.00'),netPaymentSet:money('50.00'),totalOutstandingSet:money('50.00'),lineItems:{nodes:[{id:'gid://shopify/LineItem/1',title:'Dress',sku:'D-1',quantity:1,currentQuantity:1,product:{tags:[PRODUCT_TAG]},sellingPlan:{sellingPlanId:'gid://shopify/SellingPlan/1',name:'Aura Preorder · 50% advance'},originalUnitPriceSet:money('100.00'),discountedTotalSet:money('100.00')}],pageInfo:{hasNextPage:false}},...patch});
test('native preorder plan charges advance',()=>{const p=nativePlanInput(50,30).sellingPlansToCreate[0];assert.equal(p.category,'PRE_ORDER');assert.deepEqual(p.billingPolicy.fixed.checkoutCharge,{type:'PERCENTAGE',value:{percentage:50}});assert.equal(p.billingPolicy.fixed.remainingBalanceChargeTimeAfterCheckout,'P30D');assert.throws(()=>nativePlanInput(0,30));});
test('deposit auto-confirms; unpaid stays pending',()=>{assert.equal(orderStatus(record()),'Request confirmed');assert.equal(orderStatus(record({netPaymentSet:money('0.00'),displayFinancialStatus:'PENDING'})),'Pending');assert.equal(financials(record()).required,5000);});
test('operator transitions in order',()=>{assert.equal(transitionAllowed(record(),'Confirmed'),true);assert.equal(transitionAllowed(record(),'Delivered'),false);const o=record({config:{value:JSON.stringify({version:2,stage:'Arrived'})}});assert.equal(transitionAllowed(o,'Delivered'),true);assert.equal(transitionAllowed(o,undefined),false);assert.equal(orderStatus(record({cancelledAt:'2026-11-26'})),'Cancelled');});
test('mixed and test orders cannot be processed',()=>{const o=record();o.lineItems.nodes.push({id:'ordinary',product:{tags:[]}});assert.equal(financials(o).review,true);assert.equal(transitionAllowed(o,'Confirmed'),false);assert.throws(()=>exportRowsV2(o));assert.equal(transitionAllowed(record({test:true}),'Confirmed'),false);});
test('export receipt is independent and revision sensitive',()=>{const o=record();assert.equal(exportStatus(o),'Not exported');o.exportQueue={value:JSON.stringify({token:'a',revision:exportRevision(o),summary:exportSummary(o)})};assert.equal(exportStatus(o),'Queued');o.exportReceipt={value:'{"token":"a"}'};assert.equal(exportStatus(o),'Exported');assert.equal(orderStatus(o),'Request confirmed');o.config={value:'{"version":2,"stage":"Confirmed"}'};assert.equal(exportStatus(o),'Update required');assert.equal(exportRowsV2(o)[0].advanceReceived,'50.00');});
test('dedicated catalog includes drafts and rejects ordinary products',async()=>{let query;const result=await listProducts(null,async(q,v)=>{query=v.q;return {products:{nodes:[{id:'1',tags:[PRODUCT_TAG],config:{value:'{"version":2}'}},{id:'2',tags:[]}],pageInfo:{hasNextPage:false}}};});assert.match(query,/status:active,draft,archived/);assert.deepEqual(result.nodes.map(p=>p.id),['1']);});
test('aggregate collection rejects unrelated handle collision',async()=>{await assert.rejects(()=>ensureLandingCollection(async()=>({collectionByIdentifier:{id:'x',templateSuffix:'',metafield:null}})),/already in use/);});

test('catalog details only write edited fields and refuse stale or unrelated records',async()=>{
 const product={id:'gid://shopify/Product/1',title:'Draft',description:'Details',descriptionHtml:'<p><strong>Details</strong></p>',vendor:'Maker',productType:'Clothes',tags:[PRODUCT_TAG],config:{value:'{"version":2}'}};
 let current=product,writes=[];
 const api=async(query,variables)=>{
  if(query.includes('query StoreProduct'))return {product:current,shop:{currencyCode:'USD'}};
  writes.push(variables.product);
  return {productUpdate:{product:{id:product.id,title:'New title'},userErrors:[]}};
 };
 await updateCatalogDetails('product',product.id,{...product,title:'New title'},product,api);
 assert.deepEqual(writes,[{id:product.id,title:'New title'}]);
 current={...product,descriptionHtml:'<p><em>Details</em></p>'};
 await assert.rejects(()=>updateCatalogDetails('product',product.id,{...product,description:'Changed'},product,api),/changed elsewhere/);
 current={...product,tags:[]};
 await assert.rejects(()=>updateCatalogDetails('product',product.id,{...product,title:'Another title'},product,api),/not a dedicated preorder product/);
 assert.equal(writes.length,1);
});
test('campaign details save plain text without changing scheduling or product membership',async()=>{
 const collection={id:'gid://shopify/Collection/1',title:'December',description:'',descriptionHtml:'',config:{value:'{"version":2,"rate":40}'}};
 let input;
 const api=async(query,variables)=>{
  if(query.includes('query StoreCollection'))return {collection};
  input=variables.collection;
  return {collectionUpdate:{collection,userErrors:[]}};
 };
 await updateCatalogDetails('campaign',collection.id,{...collection,description:'<b>New</b>'},collection,api);
 assert.deepEqual(input,{id:collection.id,descriptionHtml:'<p>&lt;b&gt;New&lt;/b&gt;</p>'});
});

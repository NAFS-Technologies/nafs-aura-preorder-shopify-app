import test from 'node:test';
import assert from 'node:assert/strict';
import {startCampaignClone,advanceCampaignClone,loadCampaignOperations,saveCampaignTargets,normalizeCampaignTargets,skipPendingCloneProduct,bulkCampaignDrafts,summarizeCampaignDemand,campaignDemandReport} from '../shared/models/campaign-operations.mjs';
import {PRODUCT_TAG,ORDER_TAG,PRODUCT_KEY,COLLECTION_KEY} from '../shared/models/store-v2.mjs';
import {reportWindow} from '../shared/models/native-report.mjs';
const cid='gid://shopify/Collection/1',pid='gid://shopify/Product/10',copyId='gid://shopify/Product/20',newCid='gid://shopify/Collection/2',token='1234567890abcdef1234567890abcdef',at='2026-11-30T12:00:00Z';
const meta=(value,digest='old')=>({value:JSON.stringify(value),compareDigest:digest});
const page=nodes=>({nodes,pageInfo:{hasNextPage:false,endCursor:null}});
function harness(options={}){
 const privateFields=new Map(),collections=new Map(),products=new Map(),calls=[];let serial=0,collectionCreates=0,productCreates=0;
 const source={id:pid,title:'Winter coat',status:'ACTIVE',tags:[PRODUCT_TAG],requiresSellingPlan:false,variantsCount:{count:1},config:meta({version:2,enabled:true,paymentMode:'manual',rate:50,dueInDays:30,campaignId:cid,planGroupId:'original-plan',planId:'original-plan-id',cloneJobId:'previous-job',overrides:{rate:40}}),sellingPlanGroups:page([{id:'gid://shopify/SellingPlanGroup/1',sellingPlans:page([])}]),variants:page([{id:'gid://shopify/ProductVariant/11',sellingPlanGroups:page([{id:'gid://shopify/SellingPlanGroup/2'}])}])};
 products.set(pid,source);collections.set(cid,{id:cid,title:'Winter',descriptionHtml:'<p>Winter collection</p>',config:meta({version:2,rate:50,arrival:'December',opens:'2026-12-01',closes:'2026-12-31',closedAt:at}),products:page([source])});
 const api=async(q,v={})=>{
  calls.push({q,v});
  if(q.startsWith('query PrivateState')){const a={id:'gid://shopify/AppInstallation/1'};for(const m of q.matchAll(/(f\d+):metafield\(namespace:"aura_preorders",key:"([^"]+)"\)/g))a[m[1]]=privateFields.get(m[2])||null;return {currentAppInstallation:structuredClone(a)};}
  if(q.startsWith('mutation Atomic')){
   for(const f of v.input){const current=f.namespace==='aura_preorders'?privateFields.get(f.key):f.ownerId.startsWith('gid://shopify/Product/')?products.get(f.ownerId)?.config:collections.get(f.ownerId)?.config;if((current?.compareDigest??null)!==f.compareDigest)return {metafieldsSet:{userErrors:[{message:'Digest changed'}]}};}
   for(const f of v.input){const raw={value:f.value,compareDigest:'d'+(++serial)};if(f.namespace==='aura_preorders')privateFields.set(f.key,raw);else if(f.key===PRODUCT_KEY)products.get(f.ownerId).config=raw;else if(f.key===COLLECTION_KEY)collections.get(f.ownerId).config=raw;else throw Error('Unexpected metafield');}
   return {metafieldsSet:{metafields:[],userErrors:[]}};
  }
  if(q.startsWith('query StoreCollection'))return {collection:structuredClone(collections.get(v.id))};
  if(q.startsWith('query StoreProduct'))return {product:structuredClone(products.get(v.id)),shop:{currencyCode:'BDT'}};
  if(q.startsWith('query CampaignCurrency'))return {shop:{currencyCode:'BDT'}};
  if(q.startsWith('query FindCampaignClone'))return {collectionByIdentifier:structuredClone([...collections.values()].find(c=>c.handle===v.handle)||null)};
  if(q.startsWith('mutation CreateCampaignClone')){collectionCreates++;const c={id:newCid,title:v.input.title,handle:v.input.handle,config:meta(JSON.parse(v.input.metafields[0].value),'new-collection'),products:page([])};collections.set(newCid,c);if(options.loseCollection){options.loseCollection=false;throw Error('Collection response lost');}return {collectionCreate:{collection:{id:newCid},userErrors:[]}};}
  if(q.startsWith('mutation CloneCampaignProduct')){productCreates++;const p=structuredClone(source);p.id=copyId;p.title=v.title;p.status='DRAFT';p.variants.nodes[0].id='gid://shopify/ProductVariant/21';products.set(copyId,p);if(options.loseProduct){options.loseProduct=false;throw Error('Product response lost');}return {productDuplicate:{newProduct:options.async?null:{id:copyId},productDuplicateOperation:options.async?{id:'gid://shopify/ProductDuplicateOperation/1'}:null,userErrors:[]}};}
  if(q.startsWith('query CheckCampaignClone'))return {productOperation:{status:'COMPLETE',newProduct:{id:copyId},userErrors:[]}};
  if(q.startsWith('query FindClonedDraft'))return {products:page([...products.values()].filter(p=>p.title===JSON.parse(v.query.split(' title:')[1])).map(p=>structuredClone(p)))};
  if(q.startsWith('query ClonedPlanMembership'))return {product:{variants:structuredClone(products.get(v.id).variants)}};
  if(q.startsWith('mutation RemoveClonedPlanProduct')){for(const id of v.ids){const p=products.get(id);p.sellingPlanGroups.nodes=p.sellingPlanGroups.nodes.filter(g=>g.id!==v.id);}return {sellingPlanGroupRemoveProducts:{removedProductIds:v.ids,userErrors:[]}};}
  if(q.startsWith('mutation RemoveClonedPlanVariants')){for(const p of products.values())for(const variant of p.variants.nodes)if(v.ids.includes(variant.id))variant.sellingPlanGroups.nodes=variant.sellingPlanGroups.nodes.filter(g=>g.id!==v.id);return {sellingPlanGroupRemoveProductVariants:{removedProductVariantIds:v.ids,userErrors:[]}};}
  if(q.startsWith('mutation FinishClonedDraft')){Object.assign(products.get(v.input.id),v.input);return {productUpdate:{product:{id:v.input.id,status:'DRAFT'},userErrors:[]}};}
  if(q.startsWith('mutation CampaignAdd')){const c=collections.get(v.id);for(const id of v.products)if(!c.products.nodes.some(x=>x.id===id))c.products.nodes.push(products.get(id));return {collectionAddProducts:{collection:{id:v.id},userErrors:[]}};}
  throw Error('Unexpected query: '+q);
 };
 return {api,products,collections,privateFields,calls,get collectionCreates(){return collectionCreates;},get productCreates(){return productCreates;}};
}
const begin=async h=>startCampaignClone(cid,{title:'Spring copy',copyProducts:true,includeImages:true,copyTerms:true},null,h.api,at,token);
const advance=async h=>advanceCampaignClone(cid,(await loadCampaignOperations(cid,h.api)).digest,h.api);
async function finish(h){for(let i=0;i<15;i++){const result=await advance(h);if(result.complete)return;}throw Error('Did not complete');}
test('campaign clone is durable, resumable and drafts preserve manual mode while clearing old plan identity',async()=>{
 const h=harness({async:true});await begin(h);assert.equal(h.collectionCreates,0);assert.equal(h.productCreates,0);
 await finish(h);
 const data=await loadCampaignOperations(cid,h.api),copy=h.products.get(copyId),cfg=JSON.parse(copy.config.value);
 assert.ok(data.clone.completedAt);assert.equal(data.clone.items[0].state,'done');assert.equal(h.collectionCreates,1);assert.equal(h.productCreates,1);
 assert.equal(copy.status,'DRAFT');assert.equal(copy.requiresSellingPlan,false);assert.equal(cfg.enabled,false);assert.equal(cfg.paymentMode,'manual');assert.equal(cfg.planId,undefined);assert.equal(cfg.planGroupId,undefined);assert.equal(cfg.campaignId,newCid);assert.deepEqual(cfg.overrides,{rate:40});
 assert.equal(copy.sellingPlanGroups.nodes.length,0);assert.equal(copy.variants.nodes[0].sellingPlanGroups.nodes.length,0);
 assert.equal(h.products.get(pid).sellingPlanGroups.nodes.length,1);assert.equal(h.products.get(pid).variants.nodes[0].sellingPlanGroups.nodes.length,1);
 assert.equal(JSON.parse(h.collections.get(newCid).config.value).closedAt,undefined);
 await advance(h);assert.equal(h.productCreates,1);
});
test('lost collection and product responses are recovered without repeating either create',async()=>{
 const h=harness({loseCollection:true,loseProduct:true});await begin(h);
 await assert.rejects(()=>advance(h),/Collection response lost/);
 assert.equal(h.collectionCreates,1);await advance(h);await advance(h);
 await assert.rejects(()=>advance(h),/Product response lost/);
 assert.equal(h.productCreates,1);await finish(h);assert.equal(h.collectionCreates,1);assert.equal(h.productCreates,1);
});
test('unknown create outcomes remain reserved even when Shopify lookup returns no copy',async()=>{
 const h=harness();await begin(h);const raw=h.privateFields.get('campaign_ops_v1_1'),value=JSON.parse(raw.value);value.clone.collectionState='creating';h.privateFields.set('campaign_ops_v1_1',meta(value,'reserved'));
 const result=await advance(h);assert.equal(result.waiting,true);assert.equal(h.collectionCreates,0);
 await assert.rejects(()=>startCampaignClone(cid,{title:'Again'},'reserved',h.api,at,'abcdef1234567890'),/existing clone/);
});
test('concurrent workers cannot issue the same native create twice',async()=>{
 const h=harness();await begin(h);const d=(await loadCampaignOperations(cid,h.api)).digest;
 const results=await Promise.allSettled([advanceCampaignClone(cid,d,h.api),advanceCampaignClone(cid,d,h.api)]);
 assert.equal(h.collectionCreates,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);
});
test('changed source terms stop a pending product, and only unstarted products may be skipped',async()=>{
 const h=harness();await begin(h);await advance(h);await advance(h);h.products.get(pid).config.compareDigest='changed';
 await assert.rejects(()=>advance(h),/Source product terms changed/);assert.equal(h.productCreates,0);
 const state=await loadCampaignOperations(cid,h.api);await skipPendingCloneProduct(cid,pid,state.digest,h.api);await finish(h);assert.equal(h.productCreates,0);
 await assert.rejects(async()=>skipPendingCloneProduct(cid,pid,(await loadCampaignOperations(cid,h.api)).digest,h.api),/unstarted/);
});
test('targets use currency minor units and compare-and-set without limiting sales',async()=>{
 assert.deepEqual(normalizeCampaignTargets({units:'25',sales:'1000'},'JPY'),{units:25,sales:1000,currency:'JPY'});
 assert.equal(normalizeCampaignTargets({units:5,sales:'1.234'},'KWD').sales,1234);
 assert.throws(()=>normalizeCampaignTargets({units:1.5,sales:'1'},'BDT'),/nonnegative/);
 assert.throws(()=>normalizeCampaignTargets({units:1,sales:'1.1'},'JPY'),/precision/);
 const h=harness();await saveCampaignTargets(cid,{units:3,sales:'200.50'},null,h.api);
 await assert.rejects(()=>saveCampaignTargets(cid,{units:2,sales:'1'},null,h.api),/changed/);
 const data=await loadCampaignOperations(cid,h.api);assert.equal(data.targets.sales,20050);assert.equal(h.products.get(pid).status,'ACTIVE');
});
test('bulk term edits return per-product failures and never change active or stale products',async()=>{
 const h=harness(),draft=structuredClone(h.products.get(pid));draft.id=copyId;draft.status='DRAFT';draft.config=meta({...JSON.parse(draft.config.value),enabled:false},'draft');h.products.set(copyId,draft);
 const result=await bulkCampaignDrafts([{id:pid,digest:'old'},{id:copyId,digest:'draft'}],{kind:'terms',terms:{rate:'35',arrival:'March'}},h.api);
 assert.deepEqual(result.map(r=>r.ok),[false,true]);assert.match(result[0].error,/drafts/);assert.equal(JSON.parse(h.products.get(pid).config.value).overrides.rate,40);assert.equal(JSON.parse(h.products.get(copyId).config.value).overrides.rate,35);
 const stale=await bulkCampaignDrafts([{id:copyId,digest:'draft'}],{kind:'terms',terms:{}},h.api);assert.equal(stale[0].ok,false);assert.match(stale[0].error,/changed/);
});
const line=(currency='BDT',amount='100',currentQuantity=2)=>({id:'line1',quantity:2,currentQuantity,product:{id:pid,tags:[PRODUCT_TAG]},variant:{id:'gid://shopify/ProductVariant/11'},sellingPlan:{name:'Aura Preorder · 50% advance',sellingPlanId:'gid://shopify/SellingPlan/1'},discountedTotalSet:{shopMoney:{amount,currencyCode:currency}}});
const order=(patch={})=>({id:'gid://shopify/Order/1',createdAt:at,tags:[ORDER_TAG],lineItems:page([line()]),...patch});
test('demand totals use complete current membership lines and separate currencies, not receipts',()=>{
 const window=reportWindow('2026-11-01','2026-11-30');
 const report=summarizeCampaignDemand([order(),order({id:'2',lineItems:page([line('USD','10',1)])}),order({test:true}),order({cancelledAt:at}),order({tags:[]}),order({createdAt:'2026-10-30T00:00:00Z'})],[pid],window);
 assert.equal(report.units,3);assert.deepEqual(report.sales,{BDT:10000,USD:500});assert.equal(report.count,2);assert.deepEqual(report.excluded,{test:1,cancelled:1,unclassified:1});
 assert.equal(summarizeCampaignDemand([order()],[copyId],window).units,0);
 assert.throws(()=>summarizeCampaignDemand([order({lineItems:{nodes:[line()],pageInfo:{hasNextPage:true}}})],[pid],window),/line limit/);
 assert.throws(()=>summarizeCampaignDemand([order({lineItems:page([line('BDT','100',3)])})],[pid],window),/review/);
 assert.throws(()=>summarizeCampaignDemand([order({lineItems:page([line('BDT','90071992547409.90')])}),order({lineItems:page([line('BDT','90071992547409.90')])})],[pid],window),/safe range/);
});
test('report refuses repeated cursors instead of presenting partial demand as complete',async()=>{
 const h=harness();const api=async(q,v)=>q.startsWith('query CampaignDemand')?{orders:{nodes:[order()],pageInfo:{hasNextPage:true,endCursor:'same'}}}:h.api(q,v);
 await assert.rejects(()=>campaignDemandReport(cid,'2026-11-01','2026-11-30',api),/repeated/);
});

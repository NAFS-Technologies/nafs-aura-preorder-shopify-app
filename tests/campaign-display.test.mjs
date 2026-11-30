import test from 'node:test';
import assert from 'node:assert/strict';
import {campaignProducts,moveCampaignProduct,updateCampaignDisplay} from '../shared/models/campaign-display.mjs';
import {assignCampaign,listProducts,PRODUCT_TAG} from '../shared/models/store-v2.mjs';

const id='gid://shopify/Collection/1';
const product=(number,campaignId=id)=>({id:'gid://shopify/Product/'+number,tags:[PRODUCT_TAG],config:{value:JSON.stringify({version:2,campaignId})}});
const collection={id,sortOrder:'MANUAL',config:{value:'{"version":2}'},image:{id:'image',url:'https://cdn.shopify.com/cover.png',altText:'Cover'},products:{nodes:[product(1),product(2)],pageInfo:{hasNextPage:false}}};

test('catalog filters preserve the preorder boundary and quote vendor and type terms',async()=>{
 const api=async(_,variables)=>{
  assert.match(variables.q,/tag:aura-preorder-v2 status:draft/);
  assert.match(variables.q,/collection_id:1/);
  assert.ok(variables.q.includes('vendor:'+JSON.stringify('Makers "North"')));
  assert.ok(variables.q.includes('product_type:"Outerwear and coats"'));
  return {products:{nodes:[product(1),product(2,null),{id:'standard'}],pageInfo:{hasNextPage:false}}};
 };
 const result=await listProducts(null,api,{status:'Draft',vendor:'Makers "North"',productType:'Outerwear and coats',campaignId:id});
 assert.deepEqual(result.nodes.map(row=>row.id),[product(1).id]);
});

test('campaign member paging retains Shopify’s collection order',async()=>{
 const first={...collection,products:{nodes:[product(1)],pageInfo:{hasNextPage:true,endCursor:'page-1'}}};
 const api=async(_,variables)=>{
  assert.deepEqual(variables,{id,after:'page-1'});
  return {collection:{...collection,products:{nodes:[product(2)],pageInfo:{hasNextPage:false}}}};
 };
 assert.deepEqual((await campaignProducts(first,api)).map(row=>row.id),[product(1).id,product(2).id]);
});

test('collection image and sort writes only change the requested field and refuse stale snapshots',async()=>{
 let current=collection;
 const writes=[];
 const api=async(query,variables)=>{
  if(query.startsWith('query'))return {collection:current};
  writes.push(variables.collection);
  return {collectionUpdate:{collection:current,userErrors:[]}};
 };
 await updateCampaignDisplay(id,{kind:'sort',sortOrder:'ALPHA_ASC'},collection,api);
 await updateCampaignDisplay(id,{kind:'alt',alt:' Sea view '},collection,api);
 current={...collection,image:{...collection.image,altText:'Different'}};
 await assert.rejects(()=>updateCampaignDisplay(id,{kind:'remove'},collection,api),/changed elsewhere/);
 await assert.rejects(()=>updateCampaignDisplay(id,{kind:'url',source:'https://off-site.test/cover.png'},current,api),/Shopify Files CDN/);
 assert.deepEqual(writes,[{id,sortOrder:'ALPHA_ASC'},{id,image:{id:'image',altText:'Sea view'}}]);
});

test('manual reorder checks the displayed sequence before queueing a single move',async()=>{
 const writes=[];
 const api=async(query,variables)=>{
  if(query.startsWith('query'))return {collection};
  writes.push(variables);
  return {collectionReorderProducts:{job:{id:'job',done:false},userErrors:[]}};
 };
 const expected=collection.products.nodes.map(row=>row.id);
 await assert.rejects(()=>moveCampaignProduct(id,product(1).id,1,[...expected].reverse(),api),/changed elsewhere/);
 assert.deepEqual(await moveCampaignProduct(id,product(1).id,1,expected,api),{id:'job',done:false});
 assert.deepEqual(writes,[{id,moves:[{id:product(1).id,newPosition:'1'}]}]);
});

test('staged upload rechecks the current collection image before attaching',async()=>{
 let uploaded=false;
 const file=new File(['image bytes'],'banner.png',{type:'image/png'});
 const api=async(query,variables)=>{
  if(query.startsWith('query'))return {collection:uploaded?{...collection,image:null}:collection};
  assert.match(query,/StageCampaignImage/);
  assert.equal(variables.input[0].resource,'COLLECTION_IMAGE');
  return {stagedUploadsCreate:{stagedTargets:[{url:'https://uploads.test',resourceUrl:'https://files.test/new',parameters:[{name:'key',value:'signed'}]}],userErrors:[]}};
 };
 const upload=async(url,options)=>{
  assert.equal(url,'https://uploads.test/');
  assert.equal(options.credentials,'omit');
  assert.equal(options.body.get('key'),'signed');
  assert.equal(options.body.get('file').name,'banner.png');
  uploaded=true;
  return {ok:true};
 };
 await assert.rejects(()=>updateCampaignDisplay(id,{kind:'upload',file},collection,api,upload),/changed elsewhere/);
 assert.equal(uploaded,true);
});

test('campaign assignment checks the merchant’s starting collection membership',async()=>{
 const api=async query=>{
  assert.match(query,/query StoreProduct/);
  return {product:product(1)};
 };
 await assert.rejects(()=>assignCampaign(product(1).id,id,api,null),/assigned campaign changed/);
});

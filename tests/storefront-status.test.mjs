import './helpers/aura-locale.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {getStorefrontBlockStatus,getStorefrontCatalogStatus,getStorefrontContext} from '../shared/models/storefront-status.mjs';

const publicationId='gid://shopify/Publication/1';
const target='customer-account.order-status.block.render';
const extensionFixture=(themeTarget,progressTarget=target)=>[
 {type:'theme_app_extension',handle:'aura-preorder-info',activations:[
  {handle:'preorder-information',status:themeTarget?'active':'available',activations:themeTarget?[{target:themeTarget}]:[]}
 ]},
 {type:'ui_extension',handle:'preorder-customer-progress',activations:[{target:progressTarget}]}
];

test('storefront setup verifies placement on the assigned preorder template and Order status target',async()=>{
 const read=(theme,progress)=>getStorefrontBlockStatus({extensions:async()=>extensionFixture(theme,progress)});
 assert.deepEqual(await read('template--product.aura-preorder-v2/main/block'),{themeStatus:'installed',progressStatus:'installed'});
 assert.deepEqual(await read('template--product.default/main/block','customer-account.profile.block.render'),{themeStatus:'review',progressStatus:'available'});
 assert.deepEqual(await read(null),{themeStatus:'available',progressStatus:'installed'});
 assert.deepEqual(await getStorefrontBlockStatus({extensions:async()=>[]}),{themeStatus:'unavailable',progressStatus:'unavailable'});
});

test('theme editor deep link targets the app’s block and dedicated product template',async()=>{
 const context=await getStorefrontContext(async()=>({
  shop:{myshopifyDomain:'aura-store.myshopify.com',primaryDomain:{url:'https://public.example'},customerAccountsV2:{customerAccountsVersion:'CLASSIC'}},
  currentAppInstallation:{app:{apiKey:'test-shopify-client'}}
 }));
 const editor=new URL(context.addThemeBlock);
 assert.equal(editor.origin,'https://aura-store.myshopify.com');
 assert.equal(editor.pathname,'/admin/themes/current/editor');
 assert.equal(editor.searchParams.get('template'),'product.aura-preorder-v2');
 assert.equal(editor.searchParams.get('addAppBlockId'),'test-shopify-client/preorder-information');
 assert.equal(editor.searchParams.get('target'),'newAppsSection');
 assert.equal(new URL(context.themeEditor).searchParams.has('addAppBlockId'),false);
 assert.equal(context.catalogUrl,'https://public.example/collections/aura-preorders');
 assert.equal(context.accountVersion,'CLASSIC');
});

test('catalog preview requires an app-owned collection published to the selected channel',async()=>{
 const collection={templateSuffix:'aura-preorder-v2',metafield:{value:'{"version":2}'},publishedOnPublication:true};
 const read=value=>getStorefrontCatalogStatus(publicationId,async(query,variables)=>{
  assert.match(query,/publishedOnPublication\(publicationId:\$publicationId\)/);
  assert.deepEqual(variables,{publicationId});
  return {collectionByIdentifier:value};
 });
 assert.equal(await read(collection),'published');
 assert.equal(await read({...collection,publishedOnPublication:false}),'unpublished');
 assert.equal(await read({...collection,metafield:null}),'review');
 assert.equal(await read(null),'missing');
});

import {t} from './i18n.mjs';
import {admin} from './shopify.mjs';

const productTemplate='product.aura-preorder-v2';
const themeBlockHandle='preorder-information';
const progressHandle='preorder-customer-progress';
const progressTarget='customer-account.order-status.block.render';
const catalogPath='/collections/aura-preorders';

export async function getStorefrontContext(api=admin){
 const {shop,currentAppInstallation}=await api(`query AuraStorefrontContext{
  shop{myshopifyDomain primaryDomain{url} customerAccountsV2{customerAccountsVersion}}
  currentAppInstallation{app{apiKey}}
 }`);
 const domain=shop.myshopifyDomain,clientId=currentAppInstallation?.app?.apiKey;
 let themeEditor='shopify:admin/themes',addThemeBlock='';
 if(/^[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?\.myshopify\.com$/i.test(domain)){
  const editor=new URL('/admin/themes/current/editor','https://'+domain);
  editor.searchParams.set('template',productTemplate);
  themeEditor=editor.href;
  if(/^[a-z0-9_-]{8,128}$/i.test(clientId||'')){
   editor.searchParams.set('addAppBlockId',clientId+'/'+themeBlockHandle);
   editor.searchParams.set('target','newAppsSection');
   addThemeBlock=editor.href;
  }
 }
 const storefront=new URL(shop.primaryDomain.url);
 return {themeEditor,addThemeBlock,
  catalogUrl:storefront.protocol==='https:'&&!storefront.username&&!storefront.password?new URL(catalogPath,storefront).href:'',
  accountVersion:shop.customerAccountsV2.customerAccountsVersion};
}

export async function getStorefrontCatalogStatus(publicationId,api=admin){
 if(!/^gid:\/\/shopify\/Publication\/\d+$/.test(publicationId))throw Error(t('orderMessages.storefront.channel'));
 const {collectionByIdentifier:collection}=await api(`query AuraStorefrontCatalog($publicationId:ID!){
  collectionByIdentifier(identifier:{handle:"aura-preorders"}){
   templateSuffix publishedOnPublication(publicationId:$publicationId) metafield(namespace:"custom",key:"aura_preorder_catalog_v2"){value}
  }
 }`,{publicationId});
 if(!collection)return 'missing';
 let appOwned=false;
 try{appOwned=JSON.parse(collection.metafield?.value||'null')?.version===2;}catch{}
 if(!appOwned||collection.templateSuffix!=='aura-preorder-v2')return 'review';
 return collection.publishedOnPublication?'published':'unpublished';
}

export async function getStorefrontBlockStatus(app){
 if(typeof app?.extensions!=='function')throw Error(t('orderMessages.storefront.blocks'));
 const extensions=await app.extensions();
 const theme=extensions.filter(extension=>extension.type==='theme_app_extension')
  .flatMap(extension=>extension.activations||[]).find(block=>block.handle===themeBlockHandle);
 const placements=theme?.activations||[];
 const onPreorderTemplate=placements.some(({target})=>typeof target==='string'&&(target.startsWith('template--'+productTemplate+'/')||target.startsWith('template--'+productTemplate+'.json/')));
 const themeStatus=onPreorderTemplate?'installed':theme?.status==='active'||placements.length?'review':theme?.status==='available'?'available':'unavailable';
 const progress=extensions.find(extension=>extension.type==='ui_extension'&&extension.handle===progressHandle);
 return {themeStatus,progressStatus:progress?.activations?.some(activation=>activation.target===progressTarget)?'installed':progress?'available':'unavailable'};
}

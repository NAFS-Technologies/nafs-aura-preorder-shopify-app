import {admin,mutation,toMinor} from './shopify.mjs';
import {readPrivate,privateWrite,atomicWrite} from './storage.mjs';
import {getCampaign,getProduct,campaignConfig,productConfig,isProduct,recoverCampaign,assignCampaign,updateProductTerms,orderProof,ORDER_TAG,NS,PRODUCT_KEY,COLLECTION_KEY} from './store-v2.mjs';
import {campaignProducts} from './campaign-display.mjs';
import {collectReport,reportWindow} from './native-report.mjs';
const key=id=>{if(!/^gid:\/\/shopify\/Collection\/\d+$/.test(id||''))throw Error('Invalid campaign.');return 'campaign_ops_v1_'+id.split('/').pop();};
const field=(ownerId,k,value,raw)=>({ownerId,namespace:NS,key:k,type:'json',value:JSON.stringify(value),compareDigest:raw?.compareDigest??null});
const jobId=()=>globalThis.crypto.randomUUID().replace(/-/g,'');
export const CAMPAIGN_CLONE_QUERY='query FindCampaignClone($handle:String!){collectionByIdentifier(identifier:{handle:$handle}){id config:metafield(namespace:"custom",key:"aura_preorder_campaign_v2"){value}}}';
export const CAMPAIGN_CLONE_CREATE='mutation CreateCampaignClone($input:CollectionCreateInput!){collectionCreate(collection:$input){collection{id} userErrors{message}}}';
export const PRODUCT_CLONE_MUTATION='mutation CloneCampaignProduct($id:ID!,$title:String!,$images:Boolean!){productDuplicate(productId:$id,newTitle:$title,newStatus:DRAFT,includeImages:$images,synchronous:false){newProduct{id} productDuplicateOperation{id} userErrors{message}}}';
export const PRODUCT_CLONE_QUERY='query CheckCampaignClone($id:ID!){productOperation(id:$id){... on ProductDuplicateOperation{status newProduct{id} userErrors{message}}}}';
export const PRODUCT_CLONE_FIND='query FindClonedDraft($query:String!){products(first:20,query:$query){nodes{id title status config:metafield(namespace:"custom",key:"aura_preorder_v2"){value}} pageInfo{hasNextPage}}}';
export const CLONE_VARIANTS_QUERY='query ClonedPlanMembership($id:ID!){product(id:$id){variants(first:100){nodes{id sellingPlanGroups(first:10){nodes{id} pageInfo{hasNextPage}}} pageInfo{hasNextPage}}}}';
export const CLONE_REMOVE_PRODUCTS='mutation RemoveClonedPlanProduct($id:ID!,$ids:[ID!]!){sellingPlanGroupRemoveProducts(id:$id,productIds:$ids){removedProductIds userErrors{message}}}';
export const CLONE_REMOVE_VARIANTS='mutation RemoveClonedPlanVariants($id:ID!,$ids:[ID!]!){sellingPlanGroupRemoveProductVariants(id:$id,productVariantIds:$ids){removedProductVariantIds userErrors{message}}}';
export const CLONE_PRODUCT_UPDATE='mutation FinishClonedDraft($input:ProductUpdateInput!){productUpdate(product:$input){product{id status} userErrors{message}}}';
async function stored(id,api){
 const p=await readPrivate(api,[key(id)]),value=p.fields[0].value;
 if(value&&value.version!==1)throw Error('Campaign operations need a version review.');
 return {...p,value:value||{version:1,targets:null,clone:null}};
}
const save=(state,value,api)=>atomicWrite(api,[privateWrite(state.owner,state.fields[0],value)]);
export async function loadCampaignOperations(id,api=admin){
 const collection=await getCampaign(id,api),state=await stored(id,api),products=await campaignProducts(collection,api),{shop}=await api('query CampaignCurrency{shop{currencyCode}}');
 return {collection,products,currency:shop.currencyCode,...state.value,digest:state.fields[0].raw?.compareDigest??null};
}
export function normalizeCampaignTargets(input,currency){
 const units=Number(input.units||0),sales=toMinor(String(input.sales||'0'),currency);
 if(!/^[A-Z]{3}$/.test(currency)||!Number.isSafeInteger(units)||units<0||units>1000000000||sales<0||!Number.isSafeInteger(sales))throw Error('Enter nonnegative targets in the shop currency.');
 return {units,sales,currency};
}
export async function saveCampaignTargets(id,input,expectedDigest,api=admin){
 await getCampaign(id,api);const state=await stored(id,api),{shop}=await api('query CampaignCurrency{shop{currencyCode}}');
 if((state.fields[0].raw?.compareDigest??null)!==expectedDigest)throw Error('Campaign operations changed. Refresh.');
 const targets=normalizeCampaignTargets(input,shop.currencyCode);
 await save(state,{...state.value,targets},api);return targets;
}
export async function startCampaignClone(id,input,expectedDigest,api=admin,at=new Date().toISOString(),token=jobId()){
 const collection=await getCampaign(id,api),products=await campaignProducts(collection,api),state=await stored(id,api),title=String(input.title||'').trim();
 if(!title||title.length>255||!/^[a-z0-9]{16,40}$/.test(token)||!Number.isFinite(Date.parse(at)))throw Error('Enter a valid title for the new campaign.');
 if((state.fields[0].raw?.compareDigest??null)!==expectedDigest)throw Error('Campaign operations changed. Refresh.');
 if(state.value.clone&&!state.value.clone.completedAt)throw Error('Finish or review the existing clone before starting another.');
 if(input.copyProducts&&(products.length>100||products.some(p=>!isProduct(p)||productConfig(p).campaignId!==id||p.variantsCount?.count>100)))throw Error('Clone supports up to 100 correctly assigned preorder products with up to 100 variants each. Resolve membership first.');
 const cc=campaignConfig(collection),copyTerms=!!input.copyTerms;
 const clone={id:token,createdAt:at,title,handle:'aura-copy-'+token,collectionState:'pending',newCampaignId:null,includeImages:!!input.includeImages,copyTerms,
  campaign:{descriptionHtml:collection.descriptionHtml||'',rate:cc.rate,arrival:copyTerms?cc.arrival||'':'',opens:copyTerms?cc.opens||'':'',closes:copyTerms?cc.closes||'':''},
  items:input.copyProducts?products.map(p=>({sourceId:p.id,sourceTitle:p.title,sourceDigest:p.config?.compareDigest??null,title:p.title.slice(0,170)+' (copy '+token+'-'+p.id.split('/').pop()+')',state:'pending',config:productConfig(p)})):[]};
 await save(state,{...state.value,clone},api);return clone;
}
// Each native create is preceded by a durable CAS reservation. Unknown outcomes are
// discovered by deterministic identifiers; they are NEVER retried as create mutations.
export async function advanceCampaignClone(id,expectedDigest,api=admin){
 const state=await stored(id,api),clone=state.value.clone;
 if((state.fields[0].raw?.compareDigest??null)!==expectedDigest)throw Error('Clone changed in another session. Refresh.');
 if(!clone||clone.completedAt)return {complete:true};
 const persist=()=>save(state,{...state.value,clone},api);
 if(!clone.newCampaignId){
  const {collectionByIdentifier:existing}=await api(CAMPAIGN_CLONE_QUERY,{handle:clone.handle});
  if(existing){
   const cfg=campaignConfig(existing);
   if(cfg?.version!==2||cfg.cloneJobId!==clone.id||cfg.cloneSourceId!==id)throw Error('The reserved collection handle belongs to another resource. Review it in Shopify.');
   clone.newCampaignId=existing.id;
  }else if(clone.collectionState==='pending'){
   clone.collectionState='creating';await persist();
   const input={title:clone.title,descriptionHtml:clone.campaign.descriptionHtml,handle:clone.handle,templateSuffix:'aura-preorder-v2',metafields:[{namespace:NS,key:COLLECTION_KEY,type:'json',value:JSON.stringify({version:2,...clone.campaign,descriptionHtml:undefined,cloneJobId:clone.id,cloneSourceId:id})}]};
   const result=mutation(await api(CAMPAIGN_CLONE_CREATE,{input}),'collectionCreate');
   if(!result.collection?.id)throw Error('Shopify did not return the collection. Refresh to recover it.');
   // The reservation consumed the old digest. Re-read before persisting its result.
   return recordCloneResult(id,clone.id,c=>{if(!c.newCampaignId){c.newCampaignId=result.collection.id;c.collectionState='ready';}},api);
  }else return {waiting:true,message:'The collection create outcome is unknown. Check again; Aura will not create a second copy.'};
  await recoverCampaign(clone.newCampaignId,api);clone.collectionState='ready';await persist();return {progress:true};
 }
 // Recover the private campaign index even when its previous write failed.
 if(!clone.indexed){await recoverCampaign(clone.newCampaignId,api);clone.indexed=true;await persist();return {progress:true};}
 const index=clone.items.findIndex(item=>!['done','skipped'].includes(item.state));
 if(index<0){clone.completedAt=new Date().toISOString();await persist();return {complete:true,id:clone.newCampaignId};}
 const item=clone.items[index];
 if(item.state==='pending'){
  const source=await getProduct(item.sourceId,api);
  if((source.config?.compareDigest??null)!==item.sourceDigest)throw Error('Source product terms changed. Skip this pending product or start again after this clone is reviewed.');
  item.state='creating';await persist();
  const result=mutation(await api(PRODUCT_CLONE_MUTATION,{id:item.sourceId,title:item.title,images:clone.includeImages}),'productDuplicate');
  if(!result.newProduct?.id&&!result.productDuplicateOperation?.id)throw Error('Shopify did not return the duplicate operation. Check again to recover by its reserved title.');
  return recordCloneResult(id,clone.id,c=>{const i=c.items[index];if(i.state==='creating'){i.newProductId=result.newProduct?.id||null;i.operationId=result.productDuplicateOperation?.id||null;i.state=i.newProductId?'sanitizing':'waiting';}},api);
 }
 if(item.state==='waiting'){
  const {productOperation:op}=await api(PRODUCT_CLONE_QUERY,{id:item.operationId});
  if(!op)throw Error('The Shopify duplicate operation is unavailable. Keep this clone for review.');
  if(op.status!=='COMPLETE')return {waiting:true,message:'Shopify is duplicating product variants. Check again shortly.'};
  if(op.userErrors?.length||!op.newProduct?.id)throw Error(op.userErrors?.map(e=>e.message).join('; ')||'Shopify finished without a product. Review this clone in Shopify.');
  item.newProductId=op.newProduct.id;item.state='sanitizing';await persist();return {progress:true};
 }
 if(item.state==='creating'){
  const {products}=await api(PRODUCT_CLONE_FIND,{query:'status:active,draft,archived title:'+JSON.stringify(item.title)});
  const matches=products.nodes.filter(p=>p.title===item.title&&p.id!==item.sourceId);
  if(products.pageInfo.hasNextPage||matches.length>1)throw Error('More than one possible copy exists. Review the reserved product title in Shopify.');
  if(!matches.length)return {waiting:true,message:'The product create outcome is unknown. Check again; Aura will not duplicate it again.'};
  item.newProductId=matches[0].id;item.state='sanitizing';await persist();return {progress:true};
 }
 if(item.state==='sanitizing'){
  await prepareClonedDraft(item,clone,api);
  item.state='done';await persist();return {progress:true};
 }
 throw Error('Unsupported clone step. Review the job before continuing.');
}
async function recordCloneResult(id,token,apply,api){
 const current=await stored(id,api);
 if(current.value.clone?.id!==token)throw Error('Clone changed while Shopify was processing it. Refresh.');
 apply(current.value.clone);await save(current,current.value,api);return {progress:true};
}
async function prepareClonedDraft(item,clone,api){
 let p=await getProduct(item.newProductId,api),cfg=productConfig(p);
 if(p.id===item.sourceId||p.status!=='DRAFT'||p.title!==item.title&&cfg.cloneJobId!==clone.id)throw Error('The duplicate is not the expected draft. Review it in Shopify.');
 if(cfg.cloneJobId!==clone.id){
  const source=item.config,manual=source.paymentMode==='manual';
  const clean={version:2,enabled:false,rate:source.rate,dueInDays:source.dueInDays,paymentMode:manual?'manual':'native',campaignId:null,arrival:'',opens:'',closes:'',cloneJobId:clone.id,cloneSourceId:item.sourceId,...(clone.copyTerms&&source.overrides?{overrides:source.overrides}:{})};
  await atomicWrite(api,[field(p.id,PRODUCT_KEY,clean,p.config)]);
 }
 if(p.sellingPlanGroups.pageInfo.hasNextPage)throw Error('Review the duplicate’s purchase options in Shopify. It remains a draft.');
 const {product}=await api(CLONE_VARIANTS_QUERY,{id:p.id}),variants=product?.variants;
 if(!variants||variants.pageInfo.hasNextPage||variants.nodes.some(v=>v.sellingPlanGroups.pageInfo.hasNextPage))throw Error('Review the duplicate’s variant purchase options. It remains a draft.');
 for(const group of p.sellingPlanGroups.nodes)mutation(await api(CLONE_REMOVE_PRODUCTS,{id:group.id,ids:[p.id]}),'sellingPlanGroupRemoveProducts');
 const groups=new Map();for(const v of variants.nodes)for(const g of v.sellingPlanGroups.nodes)groups.set(g.id,[...(groups.get(g.id)||[]),v.id]);
 for(const [group,ids] of groups)mutation(await api(CLONE_REMOVE_VARIANTS,{id:group,ids}),'sellingPlanGroupRemoveProductVariants');
 p=await getProduct(p.id,api);cfg=productConfig(p);
 if(p.status!=='DRAFT'||cfg.enabled||cfg.cloneJobId!==clone.id)throw Error('The duplicate changed during preparation. Refresh and review it.');
 mutation(await api(CLONE_PRODUCT_UPDATE,{input:{id:p.id,status:'DRAFT',requiresSellingPlan:cfg.paymentMode!=='manual',templateSuffix:'aura-preorder-v2'}}),'productUpdate');
 await assignCampaign(p.id,clone.newCampaignId,api,cfg.campaignId||null);
}
export async function skipPendingCloneProduct(id,sourceId,expectedDigest,api=admin){
 const state=await stored(id,api),item=state.value.clone?.items.find(x=>x.sourceId===sourceId);
 if((state.fields[0].raw?.compareDigest??null)!==expectedDigest||item?.state!=='pending')throw Error('Only an unchanged, unstarted clone item can be skipped. Refresh.');
 item.state='skipped';await save(state,state.value,api);
}
export async function bulkCampaignDrafts(items,change,api=admin){
 if(!items.length||items.length>100||new Set(items.map(x=>x.id)).size!==items.length||!['terms','assign'].includes(change.kind))throw Error('Choose 1–100 draft products and a supported action.');
 const results=[];
 for(const item of items){
  try{
   const p=await getProduct(item.id,api),cfg=productConfig(p);
   if(p.status!=='DRAFT'||cfg.enabled)throw Error('Only inactive drafts can be changed.');
   if((p.config?.compareDigest??null)!==item.digest)throw Error('Product terms changed. Refresh this product.');
   if(change.kind==='terms')await updateProductTerms(p.id,change.terms,item.digest,api);
   else await assignCampaign(p.id,change.campaignId,api,cfg.campaignId||null);
   results.push({id:item.id,ok:true});
  }catch(error){results.push({id:item.id,ok:false,error:error instanceof Error?error.message:'The product could not be updated.'});}
 }
 return results;
}
const reportFields='id createdAt test cancelledAt tags currentTotalPriceSet{shopMoney{amount currencyCode}} config:metafield(namespace:"custom",key:"aura_preorder_order_v2"){value} localLedger:metafield(namespace:"$app",key:"preorder_local_payments_v1"){value compareDigest} lineItems(first:100){nodes{id quantity currentQuantity customAttributes{key value} product{id tags} variant{id} sellingPlan{name sellingPlanId} discountedTotalSet{shopMoney{amount currencyCode}}} pageInfo{hasNextPage}}';
export const CAMPAIGN_REPORT_QUERY='query CampaignDemand($after:String,$query:String!){orders(first:25,after:$after,query:$query,sortKey:CREATED_AT){nodes{'+reportFields+'} pageInfo{hasNextPage endCursor}}}';
export function summarizeCampaignDemand(orders,productIds,window){
 const members=new Set(productIds),sales={},excluded={test:0,cancelled:0,unclassified:0};let units=0,count=0;
 for(const o of orders){
  const created=Date.parse(o.createdAt);if(!Number.isFinite(created))throw Error('An order has an invalid creation date.');
  if(created<Date.parse(window.start)||created>=Date.parse(window.end))continue;
  if(o.test){excluded.test++;continue;}if(o.cancelledAt){excluded.cancelled++;continue;}
  if(o.lineItems?.pageInfo?.hasNextPage)throw Error('An order exceeds the interactive line limit. Shorten the report window or use the advanced report.');
  const proof=orderProof(o);if(!proof){excluded.unclassified++;continue;}
  let included=false;
  for(const line of proof.lines){
   if(!members.has(line.product?.id))continue;
   const quantity=line.currentQuantity??line.quantity,original=line.quantity,m=line.discountedTotalSet?.shopMoney;
   if(!Number.isSafeInteger(quantity)||quantity<0||!Number.isSafeInteger(original)||original<=0||quantity>original||!m)throw Error('Order line totals require review.');
   if(!quantity)continue;
   const originalValue=toMinor(m.amount,m.currencyCode);
   if(originalValue<0)throw Error('Order line value requires review.');
   const amount=Number((BigInt(originalValue)*BigInt(quantity)+BigInt(original)/2n)/BigInt(original));
   units+=quantity;sales[m.currencyCode]=(sales[m.currencyCode]||0)+amount;
   if(!Number.isSafeInteger(units)||!Number.isSafeInteger(sales[m.currencyCode]))throw Error('Report totals exceed the safe range. Choose a smaller period.');
   included=true;
  }
  if(included)count++;
 }
 return {units,sales,count,excluded};
}
export async function campaignDemandReport(id,from,to,api=admin){
 const window=reportWindow(from,to),c=await getCampaign(id,api),products=await campaignProducts(c,api);
 const query='tag:'+ORDER_TAG+" created_at:>='"+window.start+"' created_at:<'"+window.end+"'";
 const orders=await collectReport(async after=>(await api(CAMPAIGN_REPORT_QUERY,{after,query})).orders,{limit:80});
 return {...summarizeCampaignDemand(orders,products.map(p=>p.id),window),from,to};
}

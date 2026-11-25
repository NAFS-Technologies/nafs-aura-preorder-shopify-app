import {admin,mutation,cents,format,csvCell} from './preorders.mjs';
import {atomicWrite,readPrivate,privateWrite} from './storage.mjs';
export const PRODUCT_TAG='aura-preorder-v2',ORDER_TAG='aura-preorder-order-v2',EXPORT_TAG='aura-preorder-export-v2',NS='custom',PRODUCT_KEY='aura_preorder_v2',COLLECTION_KEY='aura_preorder_campaign_v2',ORDER_KEY='aura_preorder_order_v2';
const SETTINGS='store_v2_settings',COLLECTIONS='store_v2_collections';
export const STATES=['Pending','Request confirmed','Confirmed','Arrived','Delivered','Cancelled'];
const gid=(value,type)=>{if(!new RegExp('^gid://shopify/'+type+'/[0-9]+$').test(value||''))throw Error('Invalid '+type);return value;};
const readJson=f=>{try{return f?JSON.parse(f.value):null}catch{return null}};
const moneyFields='shopMoney{amount currencyCode}';
const minor=bag=>{const m=bag?.shopMoney;if(!m||m.currencyCode!=='BDT')throw Error('Expected BDT shop money.');const amount=String(m.amount);return amount.startsWith('-')?-cents(amount.slice(1)):cents(amount);};
const positiveRate=value=>{const n=Number(value);if(!Number.isInteger(n)||n<1||n>99)throw Error('Advance must be an integer from 1 to 99%.');return n;};
const dateOnly=value=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value||'')||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw Error('Choose a valid calendar date.');return value;};
const jsonField=(ownerId,key,value,field)=>({ownerId,namespace:NS,key,type:'json',value:JSON.stringify(value),compareDigest:field?.compareDigest??null});
const productFields='id title handle status vendor productType tags templateSuffix descriptionHtml featuredImage{url altText} variantsCount{count} totalInventory config:metafield(namespace:"custom",key:"aura_preorder_v2"){value compareDigest}';
const collectionFields='id title handle descriptionHtml image{url altText} productsCount{count} config:metafield(namespace:"custom",key:"aura_preorder_campaign_v2"){value compareDigest}';
const pageInfo='pageInfo{hasNextPage endCursor}';
export function isProduct(p){return p?.tags?.includes(PRODUCT_TAG)&&readJson(p.config)?.version===2;}
export function isCampaign(c){return readJson(c?.config)?.version===2;}
export const productConfig=p=>readJson(p?.config);
export const campaignConfig=c=>readJson(c?.config);
export async function settings(api=admin){const p=await readPrivate(api,[SETTINGS]);return {defaultRate:50,dueInDays:30,publicationId:'',paymentId:'',validationId:'',approved:false,...p.fields[0].value};}
export async function saveSettings(input,api=admin){
 const p=await readPrivate(api,[SETTINGS]),old=p.fields[0].value||{};
 const due=Number(input.dueInDays);if(![7,15,30,45,60,90].includes(due))throw Error('Choose a supported net payment period.');
 const value={...old,defaultRate:positiveRate(input.defaultRate),dueInDays:due,publicationId:input.publicationId?gid(input.publicationId,'Publication'):'',paymentId:input.paymentId?gid(input.paymentId,'PaymentCustomization'):'',validationId:input.validationId?gid(input.validationId,'Validation'):'',approved:false};
 await atomicWrite(api,[privateWrite(p.owner,p.fields[0],value)]);return value;
}
// Require the actual, active Shopify functions, not just a merchant checkbox.
export async function checkoutReadiness(api=admin){
 const s=await settings(api);if(!s.paymentId||!s.validationId||!s.publicationId)return {ready:false,reason:'Select the Online Store publication and configure the checkout functions.',settings:s};
 const {shop,paymentCustomization:p,validation:v,publication}=await api('query CheckoutReadiness($p:ID!,$v:ID!,$publication:ID!){shop{currencyCode plan{shopifyPlus}} paymentCustomization(id:$p){id enabled shopifyFunction{handle} config:metafield(namespace:"$app",key:"aura_checkout"){value}} validation(id:$v){id enabled blockOnFailure shopifyFunction{handle} config:metafield(namespace:"$app",key:"aura_checkout"){value}} publication(id:$publication){id channels(first:10){nodes{name}}}}',{p:s.paymentId,v:s.validationId,publication:s.publicationId});
 const correct=shop?.plan?.shopifyPlus&&shop.currencyCode==='BDT'&&p?.enabled&&p.shopifyFunction?.handle==='aura-preorder-deposit-v2'&&v?.enabled&&v.blockOnFailure&&v.shopifyFunction?.handle==='aura-preorder-validation-v2'&&readJson(p.config)?.version===2&&readJson(v.config)?.version===2&&readJson(v.config)?.ready===true&&publication?.channels?.nodes?.some(c=>c.name==='Online Store');
 return {ready:!!(correct&&s.approved),reason:correct?s.approved?'Ready':'Complete the live checkout acceptance checklist.':'Native checkout functions or Online Store publication are not configured correctly.',settings:s,configured:!!correct};
}
export async function approveCheckout(ack,api=admin){
 if(!ack)throw Error('Complete the actual gateway, regular checkout and order capture tests first.');
 const check=await checkoutReadiness(api);if(!check.configured)throw Error(check.reason);
 const p=await readPrivate(api,[SETTINGS]);await atomicWrite(api,[privateWrite(p.owner,p.fields[0],{...check.settings,approved:true,approvedAt:new Date().toISOString()})]);return true;
}
export async function listProducts(after=null,api=admin,{search='',status='All'}={}){
 const q='tag:'+PRODUCT_TAG+(status==='All'?'':' status:'+status.toLowerCase())+(search.trim()?' '+JSON.stringify(search.trim().slice(0,120)):'');
 const {products:p}=await api('query StoreProducts($after:String,$q:String!){products(first:25,after:$after,query:$q,sortKey:UPDATED_AT,reverse:true){nodes{'+productFields+'} '+pageInfo+'}}',{after,q});return {...p,nodes:p.nodes.filter(isProduct)};
}
export async function getProduct(id,api=admin){gid(id,'Product');const {product:p}=await api('query StoreProduct($id:ID!){product(id:$id){'+productFields+' variants(first:100){nodes{id title sku price inventoryPolicy inventoryItem{tracked requiresShipping} image{url altText}} '+pageInfo+'}}}',{id});if(!isProduct(p))throw Error('This is not a dedicated preorder product.');return p;}
export async function createProduct(title,api=admin){
 title=String(title||'').trim();if(!title||title.length>255)throw Error('Enter a product title.');
 const s=await settings(api);
 const input={title,status:'DRAFT',tags:[PRODUCT_TAG],templateSuffix:'aura-preorder-v2',metafields:[{namespace:NS,key:PRODUCT_KEY,type:'json',value:JSON.stringify({version:2,enabled:false,rate:s.defaultRate,campaignId:null,arrival:'',opens:'',closes:'',dueInDays:s.dueInDays})},{namespace:'seo',key:'hidden',type:'number_integer',value:'1'}]};
 return mutation(await api('mutation StoreProductCreate($product:ProductCreateInput!){productCreate(product:$product){product{id title} userErrors{field message}}}',{product:input}),'productCreate').product;
}
export async function listCampaigns(after=null,api=admin){
 const p=await readPrivate(api,[COLLECTIONS]),ids=p.fields[0].value?.ids||[];
 const offset=after?Number(after):0;if(!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid collection cursor.');
 const selected=ids.slice(offset,offset+25);
 if(!selected.length)return {nodes:[],pageInfo:{hasNextPage:false,endCursor:null}};
 const {nodes}=await api('query StoreCollections($ids:[ID!]!){nodes(ids:$ids){... on Collection{'+collectionFields+'}}}',{ids:selected});
 return {nodes:nodes.filter(isCampaign),pageInfo:{hasNextPage:offset+selected.length<ids.length,endCursor:String(offset+selected.length)}};
}
export async function allCampaignsV2(api=admin){let after=null,out=[];do{const p=await listCampaigns(after,api);out.push(...p.nodes);after=p.pageInfo.hasNextPage?p.pageInfo.endCursor:null;}while(after);return out;}
export async function getCampaign(id,api=admin){gid(id,'Collection');const {collection:c}=await api('query StoreCollection($id:ID!){collection(id:$id){'+collectionFields+' products(first:100){nodes{'+productFields+'} '+pageInfo+'}}}',{id});if(!isCampaign(c))throw Error('This is not a preorder campaign.');return c;}
export async function createCampaign(title,api=admin){
 title=String(title||'').trim();if(!title||title.length>255)throw Error('Enter a campaign title.');
 const p=await readPrivate(api,[COLLECTIONS]),s=await settings(api),ids=p.fields[0].value?.ids||[];
 const input={title,handle:'aura-preorder-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),templateSuffix:'aura-preorder-v2',metafields:[{namespace:NS,key:COLLECTION_KEY,type:'json',value:JSON.stringify({version:2,rate:s.defaultRate,opens:'',closes:'',arrival:''})}]};
 const c=mutation(await api('mutation StoreCollectionCreate($input:CollectionInput!){collectionCreate(input:$input){collection{id title} userErrors{field message}}}',{input}),'collectionCreate').collection;
 try{await atomicWrite(api,[privateWrite(p.owner,p.fields[0],{ids:[...new Set([c.id,...ids])]})]);}catch(e){throw Error('Campaign created in Shopify as '+c.id+'; index update failed. Use Recover campaign in Settings.');}
 return c;
}
export async function recoverCampaign(id,api=admin){const c=await getCampaign(id,api),p=await readPrivate(api,[COLLECTIONS]);await atomicWrite(api,[privateWrite(p.owner,p.fields[0],{ids:[...new Set([c.id,...(p.fields[0].value?.ids||[])])]})]);return c;}
export async function updateCampaign(id,input,api=admin){
 const c=await getCampaign(id,api),opens=dateOnly(input.opens),closes=dateOnly(input.closes);if(closes<opens)throw Error('Closing date must not precede opening date.');
 if(!String(input.arrival||'').trim())throw Error('Enter the expected arrival.');
 const config={version:2,rate:positiveRate(input.rate),opens,closes,arrival:String(input.arrival).trim().slice(0,150)};
 // Disable unsafe publication when a live product depends on the old campaign policy.
 if(c.products.pageInfo.hasNextPage||c.products.nodes.some(p=>!isProduct(p)||productConfig(p)?.enabled))throw Error('Pause all assigned preorder products before changing campaign rules. Remove ordinary products from this collection.');
 await atomicWrite(api,[jsonField(c.id,COLLECTION_KEY,config,c.config)]);return config;
}
export async function assignCampaign(productId,campaignId,api=admin){
 const p=await getProduct(productId,api),cfg=productConfig(p);if(cfg.enabled)throw Error('Pause the product before changing campaign.');
 const c=campaignId?await getCampaign(campaignId,api):null;
 if(c&&c.products.nodes.some(p=>!isProduct(p)))throw Error('This campaign contains ordinary products. Remove them first.');
 if(c&&c.products.pageInfo.hasNextPage)throw Error('Campaign exceeds current supported membership review size.');
 // Add new membership first. A failure never enables the product.
 if(c&&!c.products.nodes.some(x=>x.id===p.id))mutation(await api('mutation CampaignAdd($id:ID!,$products:[ID!]!){collectionAddProducts(id:$id,productIds:$products){collection{id} userErrors{field message}}}',{id:c.id,products:[p.id]}),'collectionAddProducts');
 if(cfg.campaignId&&cfg.campaignId!==c?.id){const old=await getCampaign(cfg.campaignId,api);if(old.products.nodes.some(x=>x.id===p.id))mutation(await api('mutation CampaignRemove($id:ID!,$products:[ID!]!){collectionRemoveProducts(id:$id,productIds:$products){job{id} userErrors{field message}}}',{id:old.id,products:[p.id]}),'collectionRemoveProducts');}
 await atomicWrite(api,[jsonField(p.id,PRODUCT_KEY,{...cfg,campaignId:c?.id||null},p.config)]);return true;
}
export async function publishProduct(id,api=admin){
 const p=await getProduct(id,api),cfg=productConfig(p),ready=await checkoutReadiness(api);
 if(!ready.ready)throw Error(ready.reason);if(p.status==='ARCHIVED')throw Error('Restore the product to Draft in Shopify first.');
 if(!p.featuredImage||!p.variants.nodes.length||p.variants.pageInfo.hasNextPage||p.variants.nodes.some(v=>!v.inventoryItem?.requiresShipping||cents(v.price)<=0))throw Error('Add media and a positive price to all physical variants (maximum 100).');
 if(!cfg.campaignId)throw Error('Assign a preorder campaign.');
 const c=await getCampaign(cfg.campaignId,api),cc=campaignConfig(c);if(!c.products.nodes.some(x=>x.id===p.id)||c.products.pageInfo.hasNextPage||c.products.nodes.some(x=>!isProduct(x)))throw Error('Review campaign membership.');
 const opens=dateOnly(cc.opens),closes=dateOnly(cc.closes);if(closes<opens||!cc.arrival)throw Error('Complete the campaign schedule and expected arrival.');
 const value={version:2,enabled:true,rate:positiveRate(cc.rate),campaignId:c.id,arrival:cc.arrival,opens,closes,dueInDays:ready.settings.dueInDays};
 // Only explicitly app-created products are affected. Never change ready-stock variants.
 mutation(await api('mutation PreorderInventoryPolicy($id:ID!,$variants:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$id,variants:$variants){product{id} userErrors{field message}}}',{id:p.id,variants:p.variants.nodes.map(v=>({id:v.id,inventoryPolicy:'CONTINUE'}))}),'productVariantsBulkUpdate');
 // Set the marker while still gated by the validation Function. Re-read CAS before writing.
 await atomicWrite(api,[jsonField(p.id,PRODUCT_KEY,value,p.config)]);
 try{
 mutation(await api('mutation PreorderActivate($product:ProductUpdateInput!){productUpdate(product:$product){product{id status} userErrors{field message}}}',{product:{id:p.id,status:'ACTIVE',templateSuffix:'aura-preorder-v2'}}),'productUpdate');
 for(const resource of [c.id,p.id])mutation(await api('mutation PublishPreorder($id:ID!,$input:[PublicationInput!]!){publishablePublish(id:$id,input:$input){userErrors{field message}}}',{id:resource,input:[{publicationId:ready.settings.publicationId}]}),'publishablePublish');
 }catch(e){try{const current=await getProduct(p.id,api);await atomicWrite(api,[jsonField(p.id,PRODUCT_KEY,{...productConfig(current),enabled:false},current.config)]);}catch{}throw e;}
 return true;
}
export async function pauseProduct(id,api=admin){const p=await getProduct(id,api);await atomicWrite(api,[jsonField(id,PRODUCT_KEY,{...productConfig(p),enabled:false},p.config)]);mutation(await api('mutation PausePreorder($product:ProductUpdateInput!){productUpdate(product:$product){product{id status} userErrors{field message}}}',{product:{id,status:'DRAFT'}}),'productUpdate');}
export async function archiveProduct(id,api=admin){await pauseProduct(id,api);mutation(await api('mutation ArchivePreorder($product:ProductUpdateInput!){productUpdate(product:$product){product{id status} userErrors{field message}}}',{product:{id,status:'ARCHIVED'}}),'productUpdate');}

const orderFields='id name createdAt updatedAt cancelledAt test tags displayFinancialStatus email phone customer{id displayName} shippingAddress{name address1 address2 city province zip country phone} billingAddress{name address1 address2 city province zip country phone} totalPriceSet{'+moneyFields+'} currentTotalPriceSet{'+moneyFields+'} netPaymentSet{'+moneyFields+'} totalOutstandingSet{'+moneyFields+'} paymentTerms{id paymentTermsType paymentSchedules(first:10){nodes{totalBalance{amount currencyCode} balanceDue{amount currencyCode} completedAt dueAt}}} config:metafield(namespace:"custom",key:"aura_preorder_order_v2"){value compareDigest} lineItems(first:100){nodes{id title name variantTitle sku vendor quantity currentQuantity originalUnitPriceSet{'+moneyFields+'} discountedTotalSet{'+moneyFields+'} customAttributes{key value} product{id tags} variant{id image{url altText} product{featuredImage{url altText}}}} '+pageInfo+'}';
export function orderConfig(o){const c=readJson(o.config);return c?.version===2?c:{version:2,stage:null,events:[],export:null};}
function attr(l,key){return l.customAttributes?.find(a=>a.key===key)?.value;}
export function orderProof(o){
 if(!o?.tags?.includes(ORDER_TAG)||!o.lineItems?.nodes?.length||o.lineItems.pageInfo?.hasNextPage)return null;
 const lines=o.lineItems.nodes;
 if(lines.some(l=>attr(l,'_aura_preorder_v2')!=='1'||l.product&&!l.product.tags?.includes(PRODUCT_TAG)))return null;
 const rates=[...new Set(lines.map(l=>attr(l,'_aura_preorder_rate')))];
 if(rates.length!==1||!(/^[1-9]\d?$/.test(rates[0])))return null;
 return {rate:Number(rates[0]),lines};
}
export function financials(o){
 const proof=orderProof(o);if(!proof)throw Error('Order is not a validated preorder checkout.');
 const original=minor(o.totalPriceSet),total=minor(o.currentTotalPriceSet),received=minor(o.netPaymentSet),outstanding=minor(o.totalOutstandingSet);
 const required=Math.round(original*proof.rate/100);
 const verified=!!o.paymentTerms?.id&&!o.test&&!o.cancelledAt&&received>=required&&required>0&&['PARTIALLY_PAID','PAID'].includes(o.displayFinancialStatus);
 return {rate:proof.rate,original,total,received,outstanding,required,verified,review:!o.paymentTerms?.id||o.test||received>original||received<0};
}
export function orderStatus(o){
 if(o.cancelledAt)return 'Cancelled';const c=orderConfig(o),f=financials(o);
 if(['Confirmed','Arrived','Delivered'].includes(c.stage))return c.stage;
 return f.verified?'Request confirmed':'Pending';
}
export async function listOrders(after=null,api=admin,{search=''}={}){
 const q='tag:'+ORDER_TAG+(search.trim()?' '+JSON.stringify(search.trim().slice(0,120)):'');
 const {orders:p}=await api('query NativePreorders($after:String,$q:String!){orders(first:25,after:$after,query:$q,sortKey:CREATED_AT,reverse:true){nodes{'+orderFields+'} '+pageInfo+'}}',{after,q});
 const invalid=p.nodes.filter(o=>!orderProof(o));return {...p,nodes:p.nodes.filter(orderProof),invalid:invalid.length};
}
export async function getOrder(id,api=admin){gid(id,'Order');const {order}=await api('query NativePreorder($id:ID!){order(id:$id){'+orderFields+'}}',{id});if(!orderProof(order))throw Error('Preorder order is missing or its classification requires review.');return order;}
export function transitionAllowed(o,target){const from=orderStatus(o);return financials(o).verified&&({'Request confirmed':'Confirmed','Confirmed':'Arrived','Arrived':'Delivered'}[from]===target);}
export async function setOrderStatus(id,target,api=admin){
 const o=await getOrder(id,api),old=orderConfig(o);if(!transitionAllowed(o,target))throw Error('Only the next operational status is allowed after advance verification.');
 const at=new Date().toISOString(),next={...old,version:2,stage:target,events:[...(old.events||[]),{from:orderStatus(o),to:target,at}].slice(-100)};
 await atomicWrite(api,[jsonField(o.id,ORDER_KEY,next,o.config)]);return target;
}
export function exportRevision(o){
 const f=financials(o);return JSON.stringify([o.id,orderStatus(o),o.cancelledAt,f.total,f.received,f.outstanding,o.lineItems.nodes.map(l=>[l.id,l.currentQuantity,l.sku,l.vendor,l.discountedTotalSet?.shopMoney?.amount])]);
}
export function exportRowsV2(o){
 const f=financials(o),s=orderStatus(o),revision=exportRevision(o);
 return o.lineItems.nodes.map((l,i)=>({order:o.name,orderId:o.id,lineKey:l.id,revision,status:s,vendor:l.vendor||'',sku:l.sku||'',product:l.title,variant:l.variantTitle||'',quantity:l.currentQuantity??l.quantity,unitBDT:(minor(l.originalUnitPriceSet)/100).toFixed(2),lineBDT:(minor(l.discountedTotalSet)/100).toFixed(2),advanceBDT:i===0?(f.received/100).toFixed(2):'',balanceBDT:i===0?(f.outstanding/100).toFixed(2):'',createdAt:o.createdAt}));
}
export function csvV2(orders){const rows=orders.flatMap(exportRowsV2);if(!rows.length)return '';return [Object.keys(rows[0]).map(csvCell).join(','),...rows.map(r=>Object.values(r).map(csvCell).join(','))].join('\r\n');}
export function exportStatus(o){const e=orderConfig(o).export;if(!e)return 'Not exported';if(e.revision!==exportRevision(o))return 'Update required';return e.state==='done'?'Exported':'Queued';}
export async function queueExport(id,api=admin){
 const o=await getOrder(id,api),c=orderConfig(o),revision=exportRevision(o);if(c.export?.state==='done'&&c.export.revision===revision)return 'Exported';
 await atomicWrite(api,[jsonField(id,ORDER_KEY,{...c,export:{state:'queued',revision,queuedAt:new Date().toISOString()}},o.config)]);
 // Adding a tag starts the merchant's Shopify Flow. Never mark exported before acknowledgement.
 if(o.tags.includes(EXPORT_TAG))mutation(await api('mutation ExportRetry($id:ID!,$tags:[String!]!){tagsRemove(id:$id,tags:$tags){userErrors{message field}}}',{id,tags:[EXPORT_TAG]}),'tagsRemove');
 mutation(await api('mutation ExportQueue($id:ID!,$tags:[String!]!){tagsAdd(id:$id,tags:$tags){userErrors{message field}}}',{id,tags:[EXPORT_TAG]}),'tagsAdd');return 'Queued';
}
export async function pendingExport(id,api=admin){const o=await getOrder(id,api),e=orderConfig(o).export;if(e?.state!=='queued'||e.revision!==exportRevision(o))throw Error('Export selection changed; queue again.');return {id,revision:e.revision,rows:exportRowsV2(o)};}
export async function acknowledgeExport(id,revision,api=admin){const o=await getOrder(id,api),c=orderConfig(o),e=c.export;if(e?.revision!==revision||revision!==exportRevision(o))throw Error('Export revision changed; queue again.');if(e.state==='done')return true;if(e.state!=='queued')throw Error('Not queued.');await atomicWrite(api,[jsonField(id,ORDER_KEY,{...c,export:{...e,state:'done',exportedAt:new Date().toISOString()}},o.config)]);return true;}
export async function bulk(ids,action,api=admin){if(!Array.isArray(ids)||!ids.length||ids.length>100)throw Error('Select 1–100 records.');const results=[];for(const id of [...new Set(ids)]){try{await action(id,api);results.push({id,ok:true});}catch(e){results.push({id,ok:false,error:e.message});}}return results;}

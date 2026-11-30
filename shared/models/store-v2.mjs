import {admin,mutation,cents,format,csvCell,toMinor,currencyDigits} from './shopify.mjs';
import {atomicWrite,readPrivate,privateWrite} from './storage.mjs';
import {orderQuery,productSort,plainDescription} from './native-report.mjs';
import {progressRecord} from './customer-progress.mjs';
import {localProof,localFinancials,localPaymentGuards,LOCAL_ORDER_TAG} from './local-ledger.mjs';
export const PRODUCT_TAG='aura-preorder-v2',ORDER_TAG='aura-preorder-order-v2',EXPORT_TAG='aura-preorder-export-v2',NS='custom',PRODUCT_KEY='aura_preorder_v2',COLLECTION_KEY='aura_preorder_campaign_v2',ORDER_KEY='aura_preorder_order_v2';
const SETTINGS='store_v2_settings',COLLECTIONS='store_v2_collections';
export const STATES=['Pending','Request confirmed','Confirmed','Arrived','Delivered','Cancelled'];
const gid=(value,type)=>{if(!new RegExp('^gid://shopify/'+type+'/[0-9]+$').test(value||''))throw Error('Invalid '+type);return value;};
const readJson=f=>{try{return f?JSON.parse(f.value):null}catch{return null}};
const moneyFields='shopMoney{amount currencyCode}';
const minor=bag=>{const m=bag?.shopMoney;if(!m?.currencyCode)throw Error('Expected Shopify shop money.');return toMinor(m.amount,m.currencyCode);};
const positiveRate=value=>{const n=Number(value);if(!Number.isInteger(n)||n<1||n>99)throw Error('Advance must be an integer from 1 to 99%.');return n;};
const dateOnly=value=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value||'')||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw Error('Choose a valid calendar date.');return value;};
const jsonField=(ownerId,key,value,field)=>({ownerId,namespace:NS,key,type:'json',value:JSON.stringify(value),compareDigest:field?.compareDigest??null});
const productFields='id title handle status vendor productType tags requiresSellingPlan templateSuffix description descriptionHtml featuredImage{url altText} variantsCount{count} totalInventory config:metafield(namespace:"custom",key:"aura_preorder_v2"){value compareDigest}';
const collectionFields='id title handle description descriptionHtml image{id url altText} sortOrder productsCount{count} config:metafield(namespace:"custom",key:"aura_preorder_campaign_v2"){value compareDigest}';
const pageInfo='pageInfo{hasNextPage endCursor}';
export function isProduct(p){return p?.tags?.includes(PRODUCT_TAG)&&readJson(p.config)?.version===2;}
export function isCampaign(c){return readJson(c?.config)?.version===2;}
export const productConfig=p=>readJson(p?.config);
export const campaignConfig=c=>readJson(c?.config);
export async function settings(api=admin){const p=await readPrivate(api,[SETTINGS]);return {defaultRate:50,dueInDays:30,publicationId:'',approved:false,provider:'',...p.fields[0].value};}
// Save only the edited settings group. Compare the editor snapshot before writing;
// unrelated values and a concurrently saved group are never overwritten.
export async function saveSettingsGroup(group,input,expected,api=admin){
 if(!['general','payments'].includes(group))throw Error('Invalid settings group.');
 const p=await readPrivate(api,[SETTINGS]),saved=p.fields[0].value||{},old={defaultRate:50,dueInDays:30,publicationId:'',approved:false,provider:'',...saved};
 const keys=group==='general'?['defaultRate','dueInDays']:['provider','publicationId'];
 if(!expected||keys.some(k=>String(expected[k]??'')!==String(old[k]??'')))throw Error('These settings changed elsewhere. Close, refresh and try again.');
 let patch;
 if(group==='general'){
  const due=Number(input.dueInDays);if(![7,15,30,45,60,90].includes(due))throw Error('Choose a supported payment period.');
  patch={defaultRate:positiveRate(input.defaultRate),dueInDays:due};
 }else{
  if(input.publicationId&&!(await publications(api)).some(x=>x.id===input.publicationId))throw Error('Select the actual Online Store publication.');
  const provider=input.provider||'';if(provider&&!['shopify_payments','paypal_express','adyen','stripe'].includes(provider))throw Error('Select a supported provider.');
  patch={publicationId:input.publicationId?gid(input.publicationId,'Publication'):'',provider};
 }
 if(keys.every(k=>String(patch[k])===String(old[k])))return old;
 const value={...old,...patch,approved:false};delete value.approvedAt;
 await atomicWrite(api,[privateWrite(p.owner,p.fields[0],value)]);return value;
}
// Native purchase options require approval and a supported gateway, not Shopify Plus.
export async function checkoutReadiness(api=admin){
 const s=await settings(api),{shop,currentAppInstallation}=await api('query PurchaseOptionReadiness{shop{currencyCode ianaTimezone plan{publicDisplayName partnerDevelopment}} currentAppInstallation{accessScopes{handle}}}');
 const scopes=currentAppInstallation.accessScopes.map(x=>x.handle),configured=!!s.publicationId&&['shopify_payments','paypal_express','adyen','stripe'].includes(s.provider)&&['read_purchase_options','write_purchase_options','read_publications','write_publications','read_orders','read_all_orders','write_orders','read_payment_terms'].every(x=>scopes.includes(x));
 return {ready:configured&&(s.approved===true||shop.plan.partnerDevelopment),configured,development:shop.plan.partnerDevelopment,timezone:shop.ianaTimezone,reason:configured?s.approved?'Ready':shop.plan.partnerDevelopment?'Development store: test checkout only.':'Complete gateway, order tagging and checkout acceptance.':'Configure a supported payment provider, Online Store publication and purchase-option API access.',settings:s,currency:shop.currencyCode,plan:shop.plan.publicDisplayName};
}
export async function approveCheckout(ack,expected,api=admin){
 if(!ack)throw Error('Complete the real gateway, order tagging, regular checkout and order capture tests first.');
 const check=await checkoutReadiness(api);if(!check.configured)throw Error(check.reason);
 const keys=['provider','publicationId','defaultRate','dueInDays'];
 const p=await readPrivate(api,[SETTINGS]),old={defaultRate:50,dueInDays:30,publicationId:'',provider:'',approved:false,...p.fields[0].value};
 if(!expected||keys.some(k=>String(expected[k]??'')!==String(check.settings[k]??'')||String(expected[k]??'')!==String(old[k]??'')))throw Error('Checkout settings changed. Refresh and verify again.');
 await atomicWrite(api,[privateWrite(p.owner,p.fields[0],{...old,approved:true,approvedAt:new Date().toISOString()})]);return true;
}
export async function publications(api=admin){const {publications:p}=await api('query StorePublications{publications(first:50){nodes{id channels(first:10){nodes{name}}}}}');return p.nodes.filter(x=>x.channels?.nodes?.some(c=>c.name==='Online Store'));}
export const PLAN_PREFIX='Aura Preorder · ';
export function planRate(line){const plan=line?.sellingPlan;if(!/^gid:\/\/shopify\/SellingPlan\/\d+$/.test(plan?.sellingPlanId||''))return null;const match=/^Aura Preorder · ([1-9]\d?)% advance$/.exec(plan.name||'');return match?Number(match[1]):null;}
export function nativePlanInput(rate,dueInDays){rate=positiveRate(rate);if(![7,15,30,45,60,90].includes(Number(dueInDays)))throw Error('Invalid payment period.');return {name:'Preorder',merchantCode:'aura-preorder-v2',options:['Advance payment'],sellingPlansToCreate:[{name:PLAN_PREFIX+rate+'% advance',category:'PRE_ORDER',options:[rate+'% advance'],billingPolicy:{fixed:{checkoutCharge:{type:'PERCENTAGE',value:{percentage:rate}},remainingBalanceChargeTrigger:'TIME_AFTER_CHECKOUT',remainingBalanceChargeTimeAfterCheckout:'P'+dueInDays+'D'}},deliveryPolicy:{fixed:{fulfillmentTrigger:'UNKNOWN'}},inventoryPolicy:{reserve:'ON_FULFILLMENT'}}]};}
async function ensureSellingPlan(p,rate,dueInDays,api){
 const cfg=productConfig(p),existing=p.sellingPlanGroups.nodes;
 if(p.sellingPlanGroups.pageInfo.hasNextPage||existing.some(g=>g.id!==cfg.planGroupId))throw Error('Remove unrelated purchase options from this dedicated product before activation.');
 if(cfg.planGroupId&&existing.length){const group=existing[0],plan=group.sellingPlans.nodes[0];if(group.sellingPlans.nodes.length!==1||!plan||plan.category!=='PRE_ORDER')throw Error('Review this product’s purchase option.');if(plan.name!==PLAN_PREFIX+rate+'% advance'||cfg.dueInDays!==dueInDays){if(p.status!=='DRAFT'||cfg.enabled)throw Error('Set this product to Draft before changing advance terms.');const input={sellingPlansToUpdate:[{...nativePlanInput(rate,dueInDays).sellingPlansToCreate[0],id:plan.id}]};mutation(await api('mutation UpdatePreorderPlan($id:ID!,$input:SellingPlanGroupInput!){sellingPlanGroupUpdate(id:$id,input:$input){sellingPlanGroup{id} userErrors{field message}}}',{id:group.id,input}),'sellingPlanGroupUpdate');}return {planGroupId:group.id,planId:plan.id};}
 const group=mutation(await api('mutation NativePreorderPlan($input:SellingPlanGroupInput!,$resources:SellingPlanGroupResourceInput!){sellingPlanGroupCreate(input:$input,resources:$resources){sellingPlanGroup{id sellingPlans(first:1){nodes{id}}} userErrors{field message}}}',{input:nativePlanInput(rate,dueInDays),resources:{productIds:[p.id]}}),'sellingPlanGroupCreate').sellingPlanGroup;
 const planId=group.sellingPlans.nodes[0]?.id;if(!planId)throw Error('Shopify did not return the selling plan. Keep the product in draft.');
 return {planGroupId:group.id,planId};
}
export async function listProducts(after=null,api=admin,{search='',status='All',sort='UPDATED_AT',reverse=true,vendor='',productType='',campaignId=''}={}){
 if(!['All','Active','Draft','Archived'].includes(status))throw Error('Choose a supported product status.');
 const terms=['tag:'+PRODUCT_TAG,status==='All'?'status:active,draft,archived':'status:'+status.toLowerCase()];
 if(search.trim())terms.push(JSON.stringify(search.trim().slice(0,120)));
 if(campaignId)terms.push('collection_id:'+gid(campaignId,'Collection').split('/').at(-1));
 if(vendor.trim())terms.push('vendor:'+JSON.stringify(vendor.trim().slice(0,255)));
 if(productType.trim())terms.push('product_type:'+JSON.stringify(productType.trim().slice(0,255)));
 const {products:p}=await api('query StoreProducts($after:String,$q:String!,$sort:ProductSortKeys!,$reverse:Boolean!){products(first:25,after:$after,query:$q,sortKey:$sort,reverse:$reverse){nodes{'+productFields+'} '+pageInfo+'}}',{after,q:terms.join(' '),...productSort(sort,reverse)});
 return {...p,nodes:p.nodes.filter(product=>isProduct(product)&&(!campaignId||productConfig(product).campaignId===campaignId))};
}
export async function getProduct(id,api=admin){gid(id,'Product');const {product:p,shop}=await api('query StoreProduct($id:ID!){shop{currencyCode} product(id:$id){'+productFields+' sellingPlanGroups(first:10){nodes{id sellingPlans(first:5){nodes{id name category}}} '+pageInfo+'} variants(first:100){nodes{id title sku price inventoryPolicy inventoryItem{tracked requiresShipping} image{url altText}} '+pageInfo+'}}}',{id});if(!isProduct(p))throw Error('This is not a dedicated preorder product.');return {...p,currency:shop?.currencyCode||'BDT'};}
export async function createProduct(title,api=admin,details={}){
 title=String(title||'').trim();if(!title||title.length>255)throw Error('Enter a product title.');
 const s=await settings(api);
 const input={title,descriptionHtml:plainDescription(details.description),vendor:String(details.vendor||'').trim().slice(0,255),productType:String(details.productType||'').trim().slice(0,255),status:'DRAFT',requiresSellingPlan:true,tags:[PRODUCT_TAG],templateSuffix:'aura-preorder-v2',metafields:[{namespace:NS,key:PRODUCT_KEY,type:'json',value:JSON.stringify({version:2,enabled:false,rate:s.defaultRate,campaignId:null,arrival:'',opens:'',closes:'',dueInDays:s.dueInDays})},{namespace:'seo',key:'hidden',type:'number_integer',value:'1'}]};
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
export async function getCampaign(id,api=admin,after=null){gid(id,'Collection');const {collection:c}=await api('query StoreCollection($id:ID!,$after:String){collection(id:$id){'+collectionFields+' products(first:100,after:$after){nodes{'+productFields+'} '+pageInfo+'}}}',{id,after});if(!isCampaign(c))throw Error('This is not a preorder campaign.');return c;}
export async function createCampaign(title,api=admin,details={}){
 title=String(title||'').trim();if(!title||title.length>255)throw Error('Enter a campaign title.');
 const p=await readPrivate(api,[COLLECTIONS]),s=await settings(api),ids=p.fields[0].value?.ids||[];
 const input={title,descriptionHtml:plainDescription(details.description),handle:'aura-preorder-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),templateSuffix:'aura-preorder-v2',metafields:[{namespace:NS,key:COLLECTION_KEY,type:'json',value:JSON.stringify({version:2,rate:s.defaultRate,opens:'',closes:'',arrival:''})}]};
 const c=mutation(await api('mutation StoreCollectionCreate($input:CollectionInput!){collectionCreate(input:$input){collection{id title} userErrors{field message}}}',{input}),'collectionCreate').collection;
 try{await atomicWrite(api,[privateWrite(p.owner,p.fields[0],{ids:[...new Set([c.id,...ids])]})]);}catch(e){throw Error('Campaign created in Shopify as '+c.id+'; index update failed. Use Recover campaign in Settings.');}
 return c;
}
export async function recoverCampaign(id,api=admin){const c=await getCampaign(id,api),p=await readPrivate(api,[COLLECTIONS]);await atomicWrite(api,[privateWrite(p.owner,p.fields[0],{ids:[...new Set([c.id,...(p.fields[0].value?.ids||[])])]})]);return c;}
export async function updateCatalogDetails(kind,id,input,original,api=admin){
 const product=kind==='product';
 if(!product&&kind!=='campaign')throw Error('Unknown catalog resource.');
 const current=await (product?getProduct(id,api):getCampaign(id,api));
 const fields=product?['title','description','vendor','productType']:['title','description'];
 const patch={id:current.id};
 for(const field of fields){
  const value=String(input[field]??'').trim();
  if(value===String(original[field]??'').trim())continue;
  if(current[field]!==original[field]||field==='description'&&current.descriptionHtml!==original.descriptionHtml)throw Error('These details changed elsewhere. Refresh and try again.');
  if(field==='title'&&(!value||value.length>255))throw Error('Enter a title of 1–255 characters.');
  if(field==='description')patch.descriptionHtml=plainDescription(value);
  else patch[field]=value.slice(0,255);
 }
 if(Object.keys(patch).length===1)return current;
 if(product)return mutation(await api('mutation EditPreorderProduct($product:ProductUpdateInput!){productUpdate(product:$product){product{id title} userErrors{field message}}}',{product:patch}),'productUpdate').product;
 return mutation(await api('mutation EditPreorderCampaign($collection:CollectionUpdateInput!){collectionUpdate(collection:$collection){collection{id title} userErrors{field message}}}',{collection:patch}),'collectionUpdate').collection;
}
export async function updateCampaign(id,input,api=admin,expectedDigest){
 const c=await getCampaign(id,api);
 if(expectedDigest!==undefined&&(c.config?.compareDigest??null)!==expectedDigest)throw Error('This campaign changed elsewhere. Refresh before editing.');
 if(campaignConfig(c).closingAt)throw Error('Finish closing the campaign before editing its schedule.');
 const opens=dateOnly(input.opens),closes=dateOnly(input.closes);if(closes<opens)throw Error('Closing date must not precede opening date.');
 if(!String(input.arrival||'').trim())throw Error('Enter the expected arrival.');
 const config={...campaignConfig(c),version:2,rate:positiveRate(input.rate),opens,closes,arrival:String(input.arrival).trim().slice(0,150)};
 // Disable unsafe publication when a live product depends on the old campaign policy.
 if(c.products.pageInfo.hasNextPage||c.products.nodes.some(p=>!isProduct(p)||productConfig(p)?.enabled))throw Error('Pause all assigned preorder products before changing campaign rules. Remove ordinary products from this collection.');
 await atomicWrite(api,[jsonField(c.id,COLLECTION_KEY,config,c.config)]);return config;
}
export async function assignCampaign(productId,campaignId,api=admin,expectedCampaignId){
 const p=await getProduct(productId,api),cfg=productConfig(p);if(cfg.enabled)throw Error('Pause the product before changing campaign.');
 if(expectedCampaignId!==undefined&&(cfg.campaignId||null)!==expectedCampaignId)throw Error('The assigned campaign changed. Refresh before trying again.');
 const c=campaignId?await getCampaign(campaignId,api):null;
 if(c&&campaignConfig(c).closingAt)throw Error('Finish closing the campaign before assigning products.');
 if(c&&c.products.nodes.some(p=>!isProduct(p)))throw Error('This campaign contains ordinary products. Remove them first.');
 if(c&&c.products.pageInfo.hasNextPage)throw Error('Campaign exceeds current supported membership review size.');
 // Add new membership first. A failure never enables the product.
 if(c&&!c.products.nodes.some(x=>x.id===p.id))mutation(await api('mutation CampaignAdd($id:ID!,$products:[ID!]!){collectionAddProducts(id:$id,productIds:$products){collection{id} userErrors{field message}}}',{id:c.id,products:[p.id]}),'collectionAddProducts');
 if(cfg.campaignId&&cfg.campaignId!==c?.id){const old=await getCampaign(cfg.campaignId,api);if(old.products.nodes.some(x=>x.id===p.id))mutation(await api('mutation CampaignRemove($id:ID!,$products:[ID!]!){collectionRemoveProducts(id:$id,productIds:$products){job{id} userErrors{field message}}}',{id:old.id,products:[p.id]}),'collectionRemoveProducts');}
 await atomicWrite(api,[jsonField(p.id,PRODUCT_KEY,{...cfg,campaignId:c?.id||null},p.config)]);return true;
}
export function shopDay(timeZone,now=new Date()){const p=new Intl.DateTimeFormat('en-CA',{timeZone:timeZone||'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);return ['year','month','day'].map(t=>p.find(x=>x.type===t).value).join('-');}
export async function ensureLandingCollection(api=admin){
 const {collectionByIdentifier:existing}=await api('query PreorderCatalog {collectionByIdentifier(identifier:{handle:"aura-preorders"}){id templateSuffix metafield(namespace:"custom",key:"aura_preorder_catalog_v2"){value}}}');
 if(existing){if(readJson(existing.metafield)?.version!==2||existing.templateSuffix!=='aura-preorder-v2')throw Error('The aura-preorders collection handle is already in use. Rename that collection before activation.');return existing.id;}
 const input={title:'Preorders',handle:'aura-preorders',templateSuffix:'aura-preorder-v2',ruleSet:{appliedDisjunctively:false,rules:[{column:'TAG',relation:'EQUALS',condition:PRODUCT_TAG}]},metafields:[{namespace:NS,key:'aura_preorder_catalog_v2',type:'json',value:JSON.stringify({version:2})}]};
 return mutation(await api('mutation CreatePreorderCatalog($input:CollectionInput!){collectionCreate(input:$input){collection{id} userErrors{field message}}}',{input}),'collectionCreate').collection.id;
}
export async function publishProduct(id,api=admin){
 const p=await getProduct(id,api),cfg=productConfig(p),ready=await checkoutReadiness(api);
 const manual=cfg.paymentMode==='manual';
 if(manual){
  const local=await readPrivate(api,['local_payment_settings_v1']);
  if(!local.fields[0].value?.enabled||!ready.settings.publicationId)throw Error('Verify local payment settings and select the Online Store publication.');
  if(p.sellingPlanGroups.pageInfo.hasNextPage||p.sellingPlanGroups.nodes.length)throw Error('A local-payment product must not contain selling plans.');
 }else if(!ready.ready)throw Error(ready.reason);
 if(p.status!=='DRAFT'&&!(p.status==='ACTIVE'&&cfg.enabled))throw Error('Set the product to Draft before activation.');
 if(!p.featuredImage||!p.variants.nodes.length||p.variants.pageInfo.hasNextPage||p.variants.nodes.some(v=>!v.inventoryItem?.requiresShipping||toMinor(v.price,p.currency)<=0))throw Error('Add media and a positive price to all physical variants (maximum 100).');
 if(!cfg.campaignId)throw Error('Assign a preorder campaign.');
 const c=await getCampaign(cfg.campaignId,api),cc=campaignConfig(c);if(!c.products.nodes.some(x=>x.id===p.id)||c.products.pageInfo.hasNextPage||c.products.nodes.some(x=>!isProduct(x)))throw Error('Review campaign membership.');
 if(cc.closedAt||cc.closingAt)throw Error('This campaign is closing or closed. Complete closure and reopen it explicitly before activation.');
 const {opens,closes}=effectiveProductWindow(cfg,cc),today=shopDay(ready.timezone),effective=effectiveProductTerms(cfg,cc);
 if(today<opens||today>closes)throw Error('Activate products during the configured window. Pause them in Shopify when the window ends.');
 if(!effective.arrival)throw Error('Complete the expected arrival.');
 const verifyCampaign=async()=>{
  const fresh=await getCampaign(c.id,api),policy=campaignConfig(fresh);
  if(policy.closedAt||policy.closingAt||fresh.config?.compareDigest!==c.config?.compareDigest||fresh.products.pageInfo.hasNextPage||!fresh.products.nodes.some(x=>x.id===p.id)||fresh.products.nodes.some(x=>!isProduct(x)))throw Error('Campaign changed during activation. Review its status and retry.');
 };
 if(p.status==='ACTIVE'&&cfg.enabled){await verifyCampaign();return true;}
 const catalogId=await ensureLandingCollection(api);
 const plan=manual?{}:await ensureSellingPlan(p,effective.rate,ready.settings.dueInDays,api);
 // Record the plan ID while still draft, so a failed activation never creates duplicate plans.
 const planCfg={...cfg,...plan,rate:effective.rate,dueInDays:ready.settings.dueInDays,enabled:false};
 await atomicWrite(api,[jsonField(p.id,PRODUCT_KEY,planCfg,p.config)]);
 const fresh=await getProduct(p.id,api),value={...cfg,version:2,enabled:true,rate:effective.rate,campaignId:c.id,arrival:effective.arrival,opens,closes,dueInDays:ready.settings.dueInDays,...plan};
 // Only explicitly app-created products are affected. Never change ready-stock variants.
 mutation(await api('mutation PreorderInventoryPolicy($id:ID!,$variants:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$id,variants:$variants){product{id} userErrors{field message}}}',{id:p.id,variants:p.variants.nodes.map(v=>({id:v.id,inventoryPolicy:'CONTINUE'}))}),'productVariantsBulkUpdate');
 // Require the real purchase option; direct add-to-cart without it cannot buy the product.
 await verifyCampaign();
 await atomicWrite(api,[jsonField(p.id,PRODUCT_KEY,value,fresh.config)]);
 try{
 await verifyCampaign();
 mutation(await api('mutation PreorderActivate($product:ProductUpdateInput!){productUpdate(product:$product){product{id status} userErrors{field message}}}',{product:{id:p.id,status:'ACTIVE',requiresSellingPlan:!manual,templateSuffix:'aura-preorder-v2'}}),'productUpdate');
 for(const resource of [catalogId,c.id,p.id])mutation(await api('mutation PublishPreorder($id:ID!,$input:[PublicationInput!]!){publishablePublish(id:$id,input:$input){userErrors{field message}}}',{id:resource,input:[{publicationId:ready.settings.publicationId}]}),'publishablePublish');
 await verifyCampaign();
 }catch(e){try{await pauseProduct(p.id,api);}catch(rollback){throw Error('Activation failed: '+e.message+'. Recovery also failed: '+rollback.message+'. Check the product status in Shopify immediately.');}throw e;}
 return true;
}
export async function pauseProduct(id,api=admin){
 const p=await getProduct(id,api);
 // Stop sales in Shopify before changing descriptive metadata; failure must not leave an active product disguised as paused.
 if(p.status!=='DRAFT'&&p.status!=='ARCHIVED')mutation(await api('mutation PausePreorder($product:ProductUpdateInput!){productUpdate(product:$product){product{id status} userErrors{field message}}}',{product:{id,status:'DRAFT'}}),'productUpdate');
 const fresh=await getProduct(id,api),cfg=productConfig(fresh);
 if(fresh.status!=='DRAFT'&&fresh.status!=='ARCHIVED')throw Error('Shopify did not confirm the product is paused.');
 if(cfg.enabled)await atomicWrite(api,[jsonField(id,PRODUCT_KEY,{...cfg,enabled:false},fresh.config)]);
}
export async function archiveProduct(id,api=admin){const p=await getProduct(id,api);if(p.status==='ARCHIVED')return true;await pauseProduct(id,api);mutation(await api('mutation ArchivePreorder($product:ProductUpdateInput!){productUpdate(product:$product){product{id status} userErrors{field message}}}',{product:{id,status:'ARCHIVED'}}),'productUpdate');}

const operationField=' operations:metafield(namespace:"custom",key:"aura_preorder_operations_v1"){value compareDigest} ';
const localField=' localLedger:metafield(namespace:"$app",key:"preorder_local_payments_v1"){value compareDigest} ';
const customerField=' customerProgress:metafield(namespace:"$app",key:"preorder_progress"){value compareDigest} ';
const detailOrderFields='id name createdAt updatedAt cancelledAt test tags displayFinancialStatus displayFulfillmentStatus note email phone customer{id displayName} shippingAddress{name firstName lastName company address1 address2 city province provinceCode zip country countryCodeV2 phone} billingAddress{name address1 address2 city province zip country phone} totalPriceSet{'+moneyFields+'} currentTotalPriceSet{'+moneyFields+'} netPaymentSet{'+moneyFields+'} totalOutstandingSet{'+moneyFields+'} paymentTerms{id dueInDays paymentSchedules(first:10){nodes{totalBalance{amount currencyCode} balanceDue{amount currencyCode} completedAt dueAt}}} config:metafield(namespace:"custom",key:"aura_preorder_order_v2"){value compareDigest} exportQueue:metafield(namespace:"custom",key:"aura_preorder_export_queue_v2"){value compareDigest} exportReceipt:metafield(namespace:"custom",key:"aura_preorder_export_receipt_v2"){value compareDigest} '+operationField+customerField+localField+' lineItems(first:100){nodes{id title name variantTitle sku vendor quantity currentQuantity originalUnitPriceSet{'+moneyFields+'} discountedTotalSet{'+moneyFields+'} sellingPlan{name sellingPlanId} product{id tags} variant{id image{url altText} product{featuredImage{url altText}}}} '+pageInfo+'}';
// List uses Shopify's tag from the Order created Flow and its native financial status.
// Full line-level evidence is fetched only for detail, mutations and export.
const summaryOrderFields='id name createdAt updatedAt cancelledAt test tags displayFinancialStatus displayFulfillmentStatus customer{id displayName} totalPriceSet{'+moneyFields+'} currentTotalPriceSet{'+moneyFields+'} netPaymentSet{'+moneyFields+'} totalOutstandingSet{'+moneyFields+'} paymentTerms{id} config:metafield(namespace:"custom",key:"aura_preorder_order_v2"){value compareDigest} exportQueue:metafield(namespace:"custom",key:"aura_preorder_export_queue_v2"){value compareDigest} exportReceipt:metafield(namespace:"custom",key:"aura_preorder_export_receipt_v2"){value compareDigest} '+operationField+localField;
export function orderConfig(o){const c=readJson(o.config);return c?.version===2?c:{version:2,stage:null,events:[]};}
export function orderProof(o){
 if(o?.tags?.includes(LOCAL_ORDER_TAG)&&o.localLedger)return localProof(o);
 if(!o?.tags?.includes(ORDER_TAG)||!o.lineItems?.nodes?.length||o.lineItems.pageInfo?.hasNextPage)return null;
 const active=o.lineItems.nodes.filter(l=>l.currentQuantity!==0),lines=active.length?active:o.lineItems.nodes;
 const preorders=lines.filter(l=>planRate(l)!==null&&(!l.product||l.product.tags?.includes(PRODUCT_TAG)));
 if(!preorders.length)return null;
 return {lines:preorders,mixed:preorders.length!==lines.length};
}
export function isDevelopmentTestOrder(order){return order?.test===true&&order.developmentStore===true;}
export function financials(o,{allowDevelopmentTest=false}={}){
 const proof=o.lineItems?orderProof(o):null;
 const local=o.localLedger?localFinancials(o,{allowDevelopmentTest}):null;
 if(!o.tags?.includes(ORDER_TAG)||o.lineItems&&!proof&&!local)throw Error('Order is not a verified preorder.');
 const original=minor(o.totalPriceSet),total=minor(o.currentTotalPriceSet),received=minor(o.netPaymentSet),outstanding=minor(o.totalOutstandingSet),currency=o.totalPriceSet.shopMoney.currencyCode;
 const mixed=!!proof?.mixed||o.tags.includes('aura-preorder-mixed');
 if(local)return {currency,original,total,received,outstanding,required:local.ledger.requiredAdvance,verified:local.verified,mixed,review:local.review||(['Confirmed','Arrived','Delivered'].includes(orderConfig(o).stage)&&!local.verified),mode:'manual',localReceived:local.net,localOutstanding:local.outstanding,localReconciled:local.reconciled,overdue:local.overdue};
 const required=proof?proof.lines.reduce((n,l)=>n+Math.round(minor(l.discountedTotalSet)*(l.currentQuantity??l.quantity??1)/(l.quantity||1)*planRate(l)/100),0):null;
 // Shopify's financial status confirms the checkout result. The line estimate is not
 // a replacement for Shopify's tax, shipping or native payment schedules.
 const blockedTest=o.test&&!(allowDevelopmentTest&&isDevelopmentTestOrder(o));
 const verified=!!o.paymentTerms?.id&&!mixed&&!blockedTest&&!o.cancelledAt&&received>0&&(required===null||received>=required)&&['PARTIALLY_PAID','PAID'].includes(o.displayFinancialStatus);
 return {currency,original,total,received,outstanding,required,verified,mixed,review:mixed||blockedTest||!o.paymentTerms?.id||received>original||received<0||(['Confirmed','Arrived','Delivered'].includes(orderConfig(o).stage)&&!verified)};
}
export function orderStatus(o){
 if(o.cancelledAt)return 'Cancelled';const c=orderConfig(o),f=financials(o);
 if(['Confirmed','Arrived','Delivered'].includes(c.stage))return c.stage;
 return f.verified?'Request confirmed':'Pending';
}
export async function listOrders(after=null,api=admin,options={}){
 const query=orderQuery(ORDER_TAG,options);
 const {orders:p}=await api('query NativePreorders($after:String,$q:String!,$sort:OrderSortKeys!,$reverse:Boolean!){orders(first:25,after:$after,query:$q,sortKey:$sort,reverse:$reverse){nodes{'+summaryOrderFields+'} '+pageInfo+'}}',{after,...query});
 return {...p,nodes:p.nodes.filter(o=>o.tags.includes(ORDER_TAG))};
}
const orderDisplayFields=[
 ...['currentSubtotalPriceSet','currentShippingPriceSet','currentTotalTaxSet'].map(field=>field+'{'+moneyFields+'}'),
 'shippingLines(first:10){nodes{id title}}',
 'fulfillments(first:25){id name status displayStatus createdAt totalQuantity trackingInfo(first:10){company number url}}',
 'fulfillmentsCount{count}',
 'taxesIncluded','currentSubtotalLineItemsQuantity'
].join(' ');
export async function getOrder(id,api=admin,{display=false,editing=false}={}){
 gid(id,'Order');
 const {order,shop}=await api('query NativePreorder($id:ID!){shop{plan{partnerDevelopment}} order(id:$id){'+detailOrderFields+(display?' '+orderDisplayFields:'')+(editing?' closedAt merchantEditable merchantEditableErrors presentmentCurrencyCode paymentAction:metafield(namespace:"$app",key:"preorder_payment_action_v1"){value}':'')+'}}',{id});
 if(!orderProof(order)&&!(order?.tags?.includes(ORDER_TAG)&&order.tags.includes(LOCAL_ORDER_TAG)&&order.localLedger))throw Error('Preorder order is missing or its classification requires review.');
 return order.test?{...order,developmentStore:shop?.plan?.partnerDevelopment===true}:order;
}
export const isWorkflowTag=tag=>/^aura-preorder(?:[-_]|$)/i.test(tag);
export async function updateOrderNote(id,note,expected,api=admin){
 if(typeof note!=='string')throw Error('Enter an order note.');
 const order=await getOrder(id,api),previous=order.note||'';
 if(order.test||order.cancelledAt||financials(order).mixed)throw Error('This order is read-only in Preorders.');
 if(previous===note)return;
 if(previous!==expected)throw Error('The order note changed elsewhere. Close, refresh and try again.');
 mutation(await api('mutation UpdatePreorderNote($input:OrderInput!){orderUpdate(input:$input){order{id} userErrors{field message}}}',{input:{id,note}}),'orderUpdate');
}
export async function updateOrderTag(id,value,action,api=admin){
 const tag=String(value||'').trim();
 if(!tag||tag.length>255||/[,\u0000-\u001f\u007f]/.test(tag))throw Error('Enter one tag, up to 255 characters, without commas.');
 if(!['add','remove'].includes(action))throw Error('Unsupported tag action.');
 if(isWorkflowTag(tag))throw Error('Preorder workflow tags are managed by the app.');
 const order=await getOrder(id,api),existing=order.tags.find(item=>item.toLowerCase()===tag.toLowerCase());
 if(order.test||order.cancelledAt||financials(order).mixed)throw Error('This order is read-only in Preorders.');
 if(action==='add'&&!existing)mutation(await api('mutation AddPreorderTag($id:ID!,$tags:[String!]!){tagsAdd(id:$id,tags:$tags){userErrors{field message}}}',{id,tags:[tag]}),'tagsAdd');
 else if(action==='remove'&&existing)mutation(await api('mutation RemovePreorderTag($id:ID!,$tags:[String!]!){tagsRemove(id:$id,tags:$tags){userErrors{field message}}}',{id,tags:[existing]}),'tagsRemove');
}
export function transitionAllowed(o,target){const from=orderStatus(o);return ['Confirmed','Arrived','Delivered'].includes(target)&&!financials(o).review&&financials(o).verified&&({'Request confirmed':'Confirmed','Confirmed':'Arrived','Arrived':'Delivered'}[from]===target);}
export async function setOrderStatus(id,target,api=admin){
 const o=await getOrder(id,api),old=orderConfig(o);if(!transitionAllowed(o,target))throw Error('Only the next operational status is allowed after advance verification.');
 const at=new Date().toISOString(),next={...old,version:2,stage:target,events:[...(old.events||[]),{from:orderStatus(o),to:target,at}].slice(-100)};
 await atomicWrite(api,[jsonField(o.id,ORDER_KEY,next,o.config),customerProgressField(o,target,at),...localPaymentGuards(o)]);return target;
}
export function exportSummary(o){const f=financials(o),base=[o.id,orderStatus(o),o.cancelledAt,f.total,f.received,f.outstanding];return JSON.stringify(f.mode==='manual'?[...base,f.mode,f.localReceived,f.localOutstanding,readJson(o.localLedger)?.revision]:base);}
export function exportRevision(o){return JSON.stringify([exportSummary(o),o.lineItems.nodes.map(l=>[l.id,l.currentQuantity,l.sku,l.vendor,l.discountedTotalSet?.shopMoney?.amount])]);}
export function exportRowsV2(o){
 const f=financials(o),s=orderStatus(o),revision=exportRevision(o);
 const proof=orderProof(o);if(!proof||proof.mixed||f.review)throw Error('Review preorder classification and payment before export.');const digits=currencyDigits(f.currency);return proof.lines.map((l,i)=>({order:o.name,orderId:o.id,lineKey:l.id,revision,status:s,vendor:l.vendor||'',sku:l.sku||'',product:l.title,variant:l.variantTitle||'',quantity:l.currentQuantity??l.quantity,currency:f.currency,unitPrice:l.originalUnitPriceSet.shopMoney.amount,lineTotal:l.discountedTotalSet.shopMoney.amount,advanceReceived:i===0?o.netPaymentSet.shopMoney.amount:'',balance:i===0?o.totalOutstandingSet.shopMoney.amount:'',paymentMode:f.mode||'native',localReceived:i===0&&f.mode==='manual'?(f.localReceived/10**digits).toFixed(digits):'',localBalance:i===0&&f.mode==='manual'?(f.localOutstanding/10**digits).toFixed(digits):'',localReconciled:i===0&&f.mode==='manual'?String(f.localReconciled):'',createdAt:o.createdAt}));
}
export function csvV2(orders){const rows=orders.flatMap(exportRowsV2);if(!rows.length)return '';return [Object.keys(rows[0]).map(csvCell).join(','),...rows.map(r=>Object.values(r).map(csvCell).join(','))].join('\r\n');}
// Export is orthogonal to lifecycle. Flow receives a compact immutable snapshot, then
// writes a separate receipt and removes the queue tag after Google Sheets succeeds.
// Native scheduled Flow is available on ordinary plans; no HTTP action or external DB.
export function exportStatus(o){const e=readJson(o.exportQueue),receipt=readJson(o.exportReceipt);if(!e)return 'Not exported';if(o.lineItems?e.revision!==exportRevision(o):e.summary!==exportSummary(o))return 'Update required';return receipt?.token===e.token?'Exported':'Queued';}
export async function queueExport(id,api=admin){
 const o=await getOrder(id,api),f=financials(o);if(f.mixed||f.review)throw Error('Order payment or classification requires review.');
 const revision=exportRevision(o),old=readJson(o.exportQueue);
 if(old&&readJson(o.exportReceipt)?.token!==old.token){if(!o.tags.includes(EXPORT_TAG)&&old.revision===revision){mutation(await api('mutation ExportQueueRetry($id:ID!,$tags:[String!]!){tagsAdd(id:$id,tags:$tags){userErrors{message field}}}',{id,tags:[EXPORT_TAG]}),'tagsAdd');return 'Queued';}throw Error('An export is already queued. Check Shopify Flow before retrying.');}
 if(old&&exportStatus(o)==='Exported')return 'Exported';
 if(o.tags.includes(EXPORT_TAG))throw Error('Wait for Shopify Flow to finish the previous export before starting another.');
 const token=Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''),rows=exportRowsV2(o).map(row=>Object.fromEntries(Object.entries(row).map(([k,val])=>[k,typeof val==='string'&&/^[\s]*[=+\-@]/.test(val)?"'"+val:val])));
 await atomicWrite(api,[jsonField(id,'aura_preorder_export_queue_v2',{version:2,token,revision,summary:exportSummary(o),rows,queuedAt:new Date().toISOString()},o.exportQueue)]);
 mutation(await api('mutation ExportQueue($id:ID!,$tags:[String!]!){tagsAdd(id:$id,tags:$tags){userErrors{message field}}}',{id,tags:[EXPORT_TAG]}),'tagsAdd');
 return 'Queued';
}
export async function bulk(ids,action,api=admin){if(!Array.isArray(ids)||!ids.length||ids.length>100)throw Error('Select 1–100 records.');const results=[];for(const id of [...new Set(ids)]){try{await action(id,api);results.push({id,ok:true});}catch(e){results.push({id,ok:false,error:e.message});}}return results;}

// Product overrides are opt-in and only editable while the dedicated product is safely draft.
export function effectiveProductTerms(cfg,campaign){
 const override=cfg?.overrides||{};
 return {rate:positiveRate(override.rate??campaign.rate),arrival:String(override.arrival||campaign.arrival||'').trim().slice(0,150)};
}
export function effectiveProductWindow(cfg,campaign){
 const start=dateOnly(campaign.opens),end=dateOnly(campaign.closes),opens=cfg?.overrides?.opens?dateOnly(cfg.overrides.opens):start,closes=cfg?.overrides?.closes?dateOnly(cfg.overrides.closes):end;
 if(start>end||opens<start||closes>end||opens>closes)throw Error('Product dates must fall within the campaign window.');
 return {opens,closes};
}
export async function updateProductTerms(id,input,expectedDigest,api=admin){
 const p=await getProduct(id,api),cfg=productConfig(p);
 if(p.status!=='DRAFT'||cfg.enabled)throw Error('Set this preorder product to Draft before editing its terms.');
 if((p.config?.compareDigest??null)!==expectedDigest)throw Error('Product terms changed elsewhere. Refresh before editing.');
 const overrides={};
 if(String(input.rate??'').trim())overrides.rate=positiveRate(input.rate);
 if(String(input.arrival??'').trim())overrides.arrival=String(input.arrival).trim().slice(0,150);
 if(input.opens)overrides.opens=dateOnly(input.opens);
 if(input.closes)overrides.closes=dateOnly(input.closes);
 if(overrides.opens||overrides.closes){if(!cfg.campaignId)throw Error('Assign a configured campaign before setting product dates.');const campaign=await getCampaign(cfg.campaignId,api);effectiveProductWindow({overrides},campaignConfig(campaign));}
 await atomicWrite(api,[jsonField(p.id,PRODUCT_KEY,{...cfg,overrides},p.config)]);
 return overrides;
}
export async function duplicateDraft(id,kind,api=admin){
 if(kind==='product'){
  const p=await getProduct(id,api);
  return createProduct((p.title.slice(0,245)+' (copy)'),api,{description:p.description||'',vendor:p.vendor,productType:p.productType});
 }
 if(kind==='campaign'){
  const c=await getCampaign(id,api);
  return createCampaign(c.title.slice(0,245)+' (copy)',api,{description:c.description||''});
 }
 throw Error('Unsupported resource type.');
}
export async function closeCampaign(id,expectedDigest,api=admin){
 let c=await getCampaign(id,api),cfg=campaignConfig(c);
 if((c.config?.compareDigest??null)!==expectedDigest)throw Error('Campaign changed elsewhere. Refresh before closing.');
 const validateMembers=x=>{if(x.products.pageInfo.hasNextPage||x.products.nodes.some(p=>!isProduct(p)||productConfig(p).campaignId!==id))throw Error('Review campaign membership before closing.');};
 validateMembers(c);
 if(cfg.closedAt)return {paused:0};
 // Record the intent first so a failed batch blocks new activation until closure is retried.
 if(!cfg.closingAt){
  await atomicWrite(api,[jsonField(id,COLLECTION_KEY,{...cfg,closingAt:new Date().toISOString()},c.config)]);
  c=await getCampaign(id,api);cfg=campaignConfig(c);
  if(!cfg.closingAt||cfg.closedAt)throw Error('Campaign closure changed elsewhere. Refresh.');
  validateMembers(c);
 }
 let paused=0;
 for(const p of c.products.nodes){
  try{const fresh=await getProduct(p.id,api);if(productConfig(fresh).campaignId!==id)throw Error('Product changed campaign.');await pauseProduct(p.id,api);paused++;}
  catch(e){throw Error(paused+' products reviewed; closure incomplete: '+e.message+'. Activation remains blocked. Refresh and retry.');}
 }
 const fresh=await getCampaign(id,api);validateMembers(fresh);
 if(fresh.config?.compareDigest!==c.config?.compareDigest||fresh.products.nodes.some(p=>productConfig(p).enabled||!['DRAFT','ARCHIVED'].includes(p.status)))throw Error('Campaign changed while closing. Activation remains blocked; review remaining products.');
 const next={...cfg,closedAt:new Date().toISOString()};delete next.closingAt;
 await atomicWrite(api,[jsonField(id,COLLECTION_KEY,next,fresh.config)]);
 return {paused};
}
export async function reopenCampaign(id,expectedDigest,api=admin){
 const c=await getCampaign(id,api),cfg=campaignConfig(c);
 if((c.config?.compareDigest??null)!==expectedDigest)throw Error('Campaign changed elsewhere. Refresh before reopening.');
 if(cfg.closingAt)throw Error('Finish closing the campaign before reopening.');
 if(!cfg.closedAt)return;
 const next={...cfg};delete next.closedAt;
 await atomicWrite(api,[jsonField(id,COLLECTION_KEY,next,c.config)]);
}

function customerProgressField(order,stage,at){
 return {ownerId:order.id,namespace:'$app',key:'preorder_progress',type:'json',value:JSON.stringify(progressRecord(stage,at,order.customerProgress)),compareDigest:order.customerProgress?.compareDigest??null};
}
export async function publishCustomerProgress(id,api=admin){
 const o=await getOrder(id,api),f=financials(o);
 if(o.test||o.cancelledAt||f.review||f.mixed)throw Error('Review order eligibility before publishing customer progress.');
 const stage=orderStatus(o);
 await atomicWrite(api,[customerProgressField(o,stage,new Date().toISOString())]);return true;
}

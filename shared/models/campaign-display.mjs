import {admin,mutation} from './shopify.mjs';
import {collectReport} from './native-report.mjs';
import {getCampaign} from './store-v2.mjs';

export const COLLECTION_SORTS={
 MOST_RELEVANT:'Most relevant',BEST_SELLING:'Best selling',ALPHA_ASC:'Product title, A–Z',ALPHA_DESC:'Product title, Z–A',
 PRICE_ASC:'Price, low to high',PRICE_DESC:'Price, high to low',CREATED_DESC:'Newest first',CREATED:'Oldest first',MANUAL:'Manual'
};
export const CAMPAIGN_IMAGE_TYPES={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif'};
const staging=`mutation StageCampaignImage($input:[StagedUploadInput!]!){stagedUploadsCreate(input:$input){stagedTargets{url resourceUrl parameters{name value}} userErrors{field message}}}`;
const update=`mutation UpdateCampaignDisplay($collection:CollectionUpdateInput!){collectionUpdate(collection:$collection){collection{id sortOrder image{id url altText}} userErrors{field message}}}`;
const reorder=`mutation MoveCampaignProduct($id:ID!,$moves:[MoveInput!]!){collectionReorderProducts(id:$id,moves:$moves){job{id done} userErrors{field message}}}`;
const jobQuery=`query CheckCampaignOrder($id:ID!){job(id:$id){done}}`;

export async function campaignProducts(collection,api=admin){
 return collectReport(async cursor=>cursor?(await getCampaign(collection.id,api,cursor)).products:collection.products,{limit:40});
}

function httpsUrl(value){
 let url;
 try{url=new URL(String(value||'').trim());}catch{}
 if(url?.protocol!=='https:'||url.username||url.password)throw Error('Enter a valid HTTPS image URL.');
 return url;
}

async function stageImage(file,api,upload){
 const filename=String(file?.name||''),extension=filename.split('.').at(-1).toLowerCase();
 const mimeType=Object.hasOwn(CAMPAIGN_IMAGE_TYPES,extension)?CAMPAIGN_IMAGE_TYPES[extension]:null;
 if(!filename||!mimeType||file.type&&file.type!==mimeType)throw Error('Choose a JPG, PNG, WebP, or GIF image.');
 if(!(file.size>0&&file.size<=20*1024*1024))throw Error('Choose an image up to 20 MB.');
 const {stagedTargets}=mutation(await api(staging,{input:[{filename,mimeType,resource:'COLLECTION_IMAGE',httpMethod:'POST'}]}),'stagedUploadsCreate');
 const target=stagedTargets?.[0];
 if(!target?.url||!target.resourceUrl)throw Error('Shopify could not prepare the image upload.');
 const body=new FormData();
 for(const {name,value} of target.parameters)body.append(name,value);
 body.append('file',file,filename);
 const response=await upload(httpsUrl(target.url).href,{method:'POST',body,credentials:'omit'});
 if(!response.ok)throw Error('The Shopify image upload failed. Try again.');
 return httpsUrl(target.resourceUrl).href;
}

export async function updateCampaignDisplay(id,change,expected,api=admin,upload=fetch){
 const current=await getCampaign(id,api),collection={id};
 if(change.kind==='sort'){
  if(!expected||current.sortOrder!==expected.sortOrder)throw Error('The collection sort changed elsewhere. Refresh and try again.');
  if(!Object.hasOwn(COLLECTION_SORTS,change.sortOrder))throw Error('Choose a valid collection sort order.');
  if(current.sortOrder===change.sortOrder)return current;
  collection.sortOrder=change.sortOrder;
 }else{
  const checkImage=fresh=>{
   if(!expected||['id','url','altText'].some(key=>fresh.image?.[key]!==expected.image?.[key]))throw Error('The collection image changed elsewhere. Refresh and try again.');
  };
  checkImage(current);
  const altText=String(change.alt||'').trim();
  if(altText.length>512)throw Error('Use 512 characters or fewer for the image alt text.');
  switch(change.kind){
   case 'remove': if(!current.image)return current;collection.image=null;break;
   case 'alt':
    if(!current.image)throw Error('The collection has no image.');
    collection.image={...(current.image.id?{id:current.image.id}:{src:current.image.url}),altText};break;
   case 'upload':
    collection.image={src:await stageImage(change.file,api,upload),altText};
    checkImage(await getCampaign(id,api));break;
   case 'url': {
    const url=httpsUrl(change.source);
    if(url.hostname!=='cdn.shopify.com')throw Error('Use a Shopify Files CDN URL or upload an image.');
    collection.image={src:url.href,altText};break;
   }
   default:throw Error('Choose a valid collection display change.');
  }
 }
 const result=mutation(await api(update,{collection}),'collectionUpdate').collection;
 if(result?.id!==id)throw Error('Shopify did not confirm the collection update. Refresh before trying again.');
 return result;
}

export async function moveCampaignProduct(id,productId,position,expectedIds,api=admin){
 const current=await getCampaign(id,api);
 if(current.sortOrder!=='MANUAL')throw Error('Set the collection sort order to Manual first.');
 const products=await campaignProducts(current,api);
 if(products.length!==expectedIds.length||products.some((product,index)=>product.id!==expectedIds[index]))throw Error('Collection products changed elsewhere. Refresh and try again.');
 const from=products.findIndex(product=>product.id===productId);
 if(from<0||!Number.isInteger(position)||position<0||position>=products.length)throw Error('Choose a valid product position.');
 if(from===position)return {done:true};
 const result=mutation(await api(reorder,{id,moves:[{id:productId,newPosition:String(position)}]}),'collectionReorderProducts');
 if(!result.job?.id)throw Error('Shopify did not confirm the new product order. Refresh before trying again.');
 return result.job;
}

export async function campaignOrderDone(id,api=admin){
 const {job}=await api(jobQuery,{id});
 return job?.done===true;
}

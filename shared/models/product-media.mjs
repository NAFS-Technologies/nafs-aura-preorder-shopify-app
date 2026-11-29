import {admin,mutation} from './shopify.mjs';
import {isProduct,productConfig} from './store-v2.mjs';

const EXTERNAL_VIDEO_HOSTS=new Set(['youtube.com','www.youtube.com','m.youtube.com','youtu.be','vimeo.com','www.vimeo.com','player.vimeo.com']);
const MEDIA_LIMIT=250;
const PRODUCT_ID=/^gid:\/\/shopify\/Product\/\d+$/;
export const PRODUCT_MEDIA_FILE_TYPES=['MediaImage','Video','Model3d','ExternalVideo'];
const PRODUCT_MEDIA_FILE_ID=/^gid:\/\/shopify\/(MediaImage|Video|Model3d|ExternalVideo)\/\d+$/;

const galleryQuery=`query AuraProductMedia($id:ID!,$after:String){
 product(id:$id){
  id status tags config:metafield(namespace:"custom",key:"aura_preorder_v2"){value}
  media(first:100,after:$after){
   nodes{id alt mediaContentType status preview{image{url}} ... on MediaImage{image{url}}}
   pageInfo{hasNextPage endCursor}
  }
 }
}`;
const attachMutation=`mutation AuraAttachProductMedia($product:ProductUpdateInput!,$media:[CreateMediaInput!]!){
 productUpdate(product:$product,media:$media){product{id} userErrors{field message}}
}`;
const altMutation=`mutation AuraProductMediaAlt($productId:ID!,$media:[UpdateMediaInput!]!){
 productUpdateMedia(productId:$productId,media:$media){media{id} mediaUserErrors{field message}}
}`;
const reorderMutation=`mutation AuraReorderProductMedia($id:ID!,$moves:[MoveInput!]!){
 productReorderMedia(id:$id,moves:$moves){job{id done} mediaUserErrors{field message}}
}`;
const filesMutation=`mutation AuraSetProductMedia($identifier:ProductSetIdentifiers!,$input:ProductSetInput!){
 productSet(identifier:$identifier,input:$input,synchronous:true){product{id} userErrors{field message}}
}`;
const jobQuery=`query AuraProductMediaJob($id:ID!){job(id:$id){done}}`;

export async function getProductMedia(productId,api=admin){
 if(!PRODUCT_ID.test(productId))throw Error('Choose a preorder product.');
 let after=null;
 const media=[];
 const cursors=new Set();
 const ids=new Set();
 while(true){
  const {product}=await api(galleryQuery,{id:productId,after});
  if(!isProduct(product))throw Error('This product is outside Aura’s preorder catalog.');
  const {nodes,pageInfo}=product.media;
  for(const item of nodes){
   if(!item?.id||ids.has(item.id))throw Error('Shopify returned an incomplete media list. Refresh the product.');
   ids.add(item.id);
   media.push(item);
  }
  if(!pageInfo.hasNextPage)return {product,media};
  if(!pageInfo.endCursor||cursors.has(pageInfo.endCursor))throw Error('Shopify returned an incomplete media list. Refresh the product.');
  cursors.add(pageInfo.endCursor);
  after=pageInfo.endCursor;
 }
}

function httpsUrl(value){
 let url;
 try{url=new URL(String(value??'').trim());}catch{}
 if(url?.protocol!=='https:'||url.username||url.password)throw Error('Enter an HTTPS media URL.');
 return url;
}
function altValue(value){
 const alt=String(value??'').trim();
 if(alt.length>512)throw Error('Keep the alt text to 512 characters or fewer.');
 return alt;
}
function mediaResult(response,key){
 return mutation({[key]:response[key]&&{...response[key],userErrors:response[key].mediaUserErrors}},key);
}
function checkOrder(current,expected){
 if(current.length!==expected.length||current.some((item,index)=>item.id!==expected[index])){
  throw Error('Product media changed elsewhere. Refresh the gallery and try again.');
 }
}
async function attach(productId,items,api){
 const response=await api(attachMutation,{product:{id:productId},media:items});
 const result=mutation(response,'productUpdate');
 if(result.product?.id!==productId)throw Error('Shopify did not confirm the media change. Refresh the gallery before retrying.');
}

function checkGalleryCapacity(current,additional){
 if(current.length+additional>MEDIA_LIMIT)throw Error('Shopify allows up to 250 media items per product.');
}
export async function addProductMediaUrl(productId,source,mediaContentType,alt,api=admin){
 const url=httpsUrl(source);
 if(mediaContentType==='EXTERNAL_VIDEO'&&!EXTERNAL_VIDEO_HOSTS.has(url.hostname))throw Error('Enter a YouTube or Vimeo video URL.');
 if(!['IMAGE','EXTERNAL_VIDEO'].includes(mediaContentType))throw Error('Choose an image or an external video.');
 const item={mediaContentType,originalSource:url.href,alt:altValue(alt)};
 const {media}=await getProductMedia(productId,api);
 checkGalleryCapacity(media,1);
 await attach(productId,[item],api);
}

async function setFiles(productId,ids,api){
 const files=ids.map(id=>({id}));
 const result=mutation(await api(filesMutation,{identifier:{id:productId},input:{files}}),'productSet');
 if(result.product?.id!==productId)throw Error('Shopify did not confirm the media change. Refresh the gallery before retrying.');
}

export async function addProductMediaFiles(productId,ids,api=admin){
 if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!PRODUCT_MEDIA_FILE_ID.test(id))){
  throw Error('Choose images, videos, or 3D models from Shopify Files.');
 }
 const {media}=await getProductMedia(productId,api);
 const current=media.map(item=>item.id);
 const existing=new Set(current);
 const additions=[...new Set(ids)].filter(id=>!existing.has(id));
 if(!additions.length)return false;
 checkGalleryCapacity(media,additions.length);
 await setFiles(productId,[...current,...additions],api);
 return true;
}

export async function updateProductMediaAlt(productId,mediaId,alt,originalAlt,api=admin){
 const {media}=await getProductMedia(productId,api);
 const target=media.find(item=>item.id===mediaId);
 if(!target||target.status!=='READY'||String(target.alt??'')!==String(originalAlt??'')){
  throw Error('This media item changed elsewhere. Refresh the gallery and try again.');
 }
 const value=altValue(alt);
 if(value===String(target.alt??''))return;
 mediaResult(await api(altMutation,{productId,media:[{id:mediaId,alt:value}]}),'productUpdateMedia');
}

export async function moveProductMedia(productId,mediaId,position,expectedOrder,api=admin){
 const {media}=await getProductMedia(productId,api);
 checkOrder(media,expectedOrder);
 const from=media.findIndex(item=>item.id===mediaId);
 if(from<0||!Number.isInteger(position)||position<0||position>=media.length)throw Error('Choose a valid position in the gallery.');
 if(from===position)return {done:true};
 if(media[from].status!=='READY')throw Error('Wait for Shopify to finish processing this item.');
 const result=mediaResult(await api(reorderMutation,{id:productId,moves:[{id:mediaId,newPosition:String(position)}]}),'productReorderMedia');
 if(!result.job?.id)throw Error('Shopify did not confirm the new image order. Refresh the gallery before retrying.');
 return result.job;
}

export async function productMediaJobDone(id,api=admin){
 const {job}=await api(jobQuery,{id});
 return job?.done===true;
}

export function removingRequiredImage(product,media,target){
 return (product.status==='ACTIVE'||productConfig(product)?.enabled)&&target.mediaContentType==='IMAGE'
  &&!media.some(item=>item.id!==target.id&&item.mediaContentType==='IMAGE'&&item.status==='READY');
}

export async function removeProductMedia(productId,mediaId,expectedOrder,api=admin){
 const {product,media}=await getProductMedia(productId,api);
 checkOrder(media,expectedOrder);
 const target=media.find(item=>item.id===mediaId);
 if(!target)throw Error('This media item is no longer attached to the product.');
 if(removingRequiredImage(product,media,target))throw Error('An active preorder needs at least one ready image.');
 // Set only this product's associations. Shopify keeps the underlying files in the library.
 await setFiles(productId,media.filter(item=>item.id!==mediaId).map(item=>item.id),api);
}

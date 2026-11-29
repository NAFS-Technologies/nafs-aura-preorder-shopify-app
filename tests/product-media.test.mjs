import assert from 'node:assert/strict';
import test from 'node:test';
import {addProductMediaFiles,addProductMediaUrl,getProductMedia,moveProductMedia,removeProductMedia,updateProductMediaAlt} from '../shared/models/product-media.mjs';

const id='gid://shopify/Product/1';
const photo={id:'gid://shopify/MediaImage/2',alt:'Front view',mediaContentType:'IMAGE',status:'READY'};
const another={id:'gid://shopify/MediaImage/3',alt:'Back view',mediaContentType:'IMAGE',status:'READY'};
const video={id:'gid://shopify/Video/4',mediaContentType:'VIDEO',status:'READY'};
const product={
 id,status:'DRAFT',tags:['aura-preorder-v2'],config:{value:'{"version":2,"enabled":false}'}
};
const gallery=(media,props={})=>({product:{...product,...props,media:{nodes:media,pageInfo:{hasNextPage:false}}}});

test('media writes require an Aura preorder product and reject unsafe external video links',async()=>{
 const calls=[];
 const api=async(operation)=>{
  calls.push(operation);
  return gallery([],{tags:['unrelated']});
 };
 await assert.rejects(()=>addProductMediaUrl(id,'http://example.com/photo.png','IMAGE','',api),/HTTPS/);
 await assert.rejects(()=>addProductMediaUrl(id,'https://youtube.example/video','EXTERNAL_VIDEO','',api),/YouTube or Vimeo/);
 await assert.rejects(()=>addProductMediaUrl(id,'https://example.com/photo.png','IMAGE','',api),/outside Aura/);
 assert.equal(calls.length,1);
 assert.match(calls[0],/^query/);
});

test('adding Shopify Files preserves attached media and skips duplicates',async()=>{
 const writes=[];
 const api=async(operation,variables)=>{
  if(operation.includes('query AuraProductMedia'))return gallery([photo,video]);
  writes.push(variables);
  return {productSet:{product:{id},userErrors:[]}};
 };
 await assert.rejects(()=>addProductMediaFiles(id,['gid://shopify/GenericFile/5'],api),/Choose images/);
 assert.equal(await addProductMediaFiles(id,[photo.id],api),false);
 assert.equal(await addProductMediaFiles(id,[photo.id,another.id,another.id],api),true);
 assert.deepEqual(writes,[{identifier:{id},input:{files:[{id:photo.id},{id:video.id},{id:another.id}]}}]);
});

test('media edits refuse stale media and preserve the last ready image on an active preorder',async()=>{
 const operations=[];
 const api=async(operation,variables)=>{
  if(operation.includes('query AuraProductMedia'))return gallery([photo,video],{status:'ACTIVE'});
  operations.push(variables);
 };
 await assert.rejects(()=>updateProductMediaAlt(id,photo.id,'New label','Stale label',api),/changed elsewhere/);
 await assert.rejects(()=>moveProductMedia(id,photo.id,1,[video.id,photo.id],api),/changed elsewhere/);
 await assert.rejects(()=>removeProductMedia(id,photo.id,[photo.id,video.id],api),/at least one ready image/);
 assert.deepEqual(operations,[]);
});

test('media removal changes only product file associations and keeps existing order',async()=>{
 const calls=[];
 const api=async(operation,variables)=>{
  if(operation.includes('query AuraProductMedia'))return gallery([photo,video,another]);
  calls.push({operation,variables});
  return {productSet:{product:{id},userErrors:[]}};
 };
 await removeProductMedia(id,photo.id,[photo.id,video.id,another.id],api);
 assert.equal(calls.length,1);
 assert.match(calls[0].operation,/productSet/);
 assert.deepEqual(calls[0].variables,{identifier:{id},input:{files:[{id:video.id},{id:another.id}]}});
});

test('media gallery follows cursors before permitting changes',async()=>{
 const calls=[];
 const api=async(_operation,{after})=>{
  calls.push(after);
  return after?gallery([another]):{product:{...product,media:{nodes:[photo],pageInfo:{hasNextPage:true,endCursor:'next'}}}};
 };
 const result=await getProductMedia(id,api);
 assert.deepEqual(calls,[null,'next']);
 assert.deepEqual(result.media,[photo,another]);
});

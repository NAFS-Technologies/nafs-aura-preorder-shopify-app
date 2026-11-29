import {admin,mutation,toMinor} from './shopify.mjs';
import {isProduct,productConfig} from './store-v2.mjs';

export const PREORDER_VARIANT_LIMIT = 100;
const OPTION_LIMIT = 3;
const priceFields = ['price','compareAtPrice'];
const inventoryFields = ['sku','tracked','requiresShipping'];
const variantFields = [...priceFields,'barcode','inventoryPolicy','mediaId',...inventoryFields];

const readQuery = `
 query AuraVariantEditor($id: ID!, $after: String, $images: Boolean!) {
  shop { currencyCode }
  product(id: $id) {
   id tags status hasOnlyDefaultVariant
   config: metafield(namespace: "custom", key: "aura_preorder_v2") { value }
   options { id name linkedMetafield { namespace key } optionValues { id name hasVariants } }
   media(first: 250) @include(if: $images) {
    nodes { id status ... on MediaImage { image { url altText } } }
   }
   variants(first: 50, after: $after) {
    nodes {
     id title sku barcode price compareAtPrice inventoryPolicy inventoryQuantity
     inventoryItem { sku tracked requiresShipping }
     selectedOptions { name value }
     media(first: 1) { nodes { id ... on MediaImage { image { url altText } } } }
    }
    pageInfo { hasNextPage endCursor }
   }
  }
 }
`;

const updatesMutation = `
 mutation EditAuraVariants($id: ID!, $variants: [ProductVariantsBulkInput!]!) {
  productVariantsBulkUpdate(productId: $id, variants: $variants, allowPartialUpdates: false) {
   productVariants { id }
   userErrors { field message }
  }
 }
`;

const createMutation = `
 mutation AddAuraVariant($id: ID!, $variants: [ProductVariantsBulkInput!]!) {
  productVariantsBulkCreate(productId: $id, variants: $variants, strategy: PRESERVE_STANDALONE_VARIANT) {
   productVariants { id }
   userErrors { field message }
  }
 }
`;

const deleteMutation = `
 mutation RemoveAuraVariant($id: ID!, $variants: [ID!]!) {
  productVariantsBulkDelete(productId: $id, variantsIds: $variants) {
   product { id }
   userErrors { field message }
  }
 }
`;

const addOptionMutation = `
 mutation AddAuraProductOption($id: ID!, $options: [OptionCreateInput!]!) {
  productOptionsCreate(productId: $id, options: $options, variantStrategy: LEAVE_AS_IS) {
   product { id }
   userErrors { field message }
  }
 }
`;

const updateOptionMutation = `
 mutation EditAuraProductOption($id: ID!, $option: OptionUpdateInput!, $add: [OptionValueCreateInput!], $update: [OptionValueUpdateInput!], $remove: [ID!]) {
  productOptionUpdate(productId: $id, option: $option, optionValuesToAdd: $add, optionValuesToUpdate: $update, optionValuesToDelete: $remove, variantStrategy: LEAVE_AS_IS) {
   product { id }
   userErrors { field message }
  }
 }
`;

const deleteOptionMutation = `
 mutation RemoveAuraProductOption($id: ID!, $options: [ID!]!) {
  productOptionsDelete(productId: $id, options: $options, strategy: NON_DESTRUCTIVE) {
   product { id }
   userErrors { field message }
  }
 }
`;

const draftProduct = product => product.status === 'DRAFT' && !productConfig(product)?.enabled;
const editableProduct = product => product.status === 'DRAFT' || product.status === 'ACTIVE';
const key = value => value.trim().toLowerCase();
const equal = (left,right) => JSON.stringify(left) === JSON.stringify(right);
const text = value => String(value ?? '').trim();
const fieldError = 'The product changed while you were editing. Close the editor and refresh variants.';

export async function readProductVariants(id,api=admin){
 if(!/^gid:\/\/shopify\/Product\/\d+$/.test(id))throw Error('Invalid preorder product.');
 const variants=[],cursors=new Set(),variantIds=new Set();
 let after=null,snapshot=null;
 do{
  const {shop,product}=await api(readQuery,{id,after,images:after===null});
  if(!isProduct(product)||product.id!==id)throw Error('This is not a dedicated preorder product.');
  if(!snapshot){
   snapshot={
    id, status:product.status, draft:draftProduct(product), editable:editableProduct(product),
    hasPurchasePlan:!!(productConfig(product)?.planId||productConfig(product)?.planGroupId),
    currency:shop.currencyCode, options:product.hasOnlyDefaultVariant?[]:product.options,
    images:product.media.nodes.filter(media=>media.status==='READY'&&media.image?.url)
   };
  }else if(snapshot.status!==product.status||snapshot.draft!==draftProduct(product)||!equal(snapshot.options,product.hasOnlyDefaultVariant?[]:product.options)){
   throw Error(fieldError);
  }
  for(const variant of product.variants.nodes){
   if(variantIds.has(variant.id))throw Error(fieldError);
   variantIds.add(variant.id);
   variants.push(variant);
  }
  const page=product.variants.pageInfo;
  if(page.hasNextPage&&(!page.endCursor||cursors.has(page.endCursor)))throw Error('Shopify returned an incomplete variant list. Refresh and try again.');
  after=page.hasNextPage?page.endCursor:null;
  if(after)cursors.add(after);
 }while(after);
 return {...snapshot,variants};
}

export function variantDraft(variant,options){
 const selected=variant?.selectedOptions||[];
 const optionValues=Object.fromEntries(options.map(option=>{
  const value=selected.find(item=>item.name===option.name)?.value;
  return [option.id,option.optionValues.find(item=>item.name===value)?.id||''];
 }));
 return {
  price:variant?.price??'',
  compareAtPrice:variant?.compareAtPrice??'',
  sku:variant?.inventoryItem?.sku??variant?.sku??'',
  barcode:variant?.barcode??'',
  tracked:variant?.inventoryItem?.tracked??false,
  requiresShipping:variant?.inventoryItem?.requiresShipping??true,
  inventoryPolicy:variant?.inventoryPolicy??'DENY',
  mediaId:variant?.media?.nodes?.[0]?.id??'',
  optionValues
 };
}

function money(value,currency,label){
 const normalized=text(value);
 try{
  if(toMinor(normalized,currency)<0)throw Error();
 }catch{
  throw Error('Enter a valid '+label+' in '+currency+'.');
 }
 return normalized;
}

function optionSelection(data,values,except){
 if(data.options.some(option=>option.linkedMetafield))throw Error('Options linked to Shopify metafields retain their existing values.');
 const choice=data.options.map(option=>{
  const value=option.optionValues.find(item=>item.id===values?.[option.id]);
  if(!value)throw Error('Choose a value for '+option.name+'.');
  return {id:value.id,optionId:option.id};
 });
 const combination=Object.fromEntries(choice.map(value=>[value.optionId,value.id]));
 if(data.variants.some(variant=>variant.id!==except&&equal(variantDraft(variant,data.options).optionValues,combination))){
  throw Error('A variant already uses this option combination.');
 }
 return choice;
}

function inputFields(patch,data,baseline){
 const result={};
 for(const field of priceFields){
  if(!Object.hasOwn(patch,field))continue;
  result[field]=field==='compareAtPrice'&&!text(patch[field])?null:money(patch[field],data.currency,field==='price'?'price':'compare-at price');
 }
 if(Object.hasOwn(result,'price')&&!data.draft&&toMinor(result.price,data.currency)===0)throw Error('Active preorders require a positive price.');
 if(Object.hasOwn(result,'price')||Object.hasOwn(result,'compareAtPrice')){
  const compare=Object.hasOwn(result,'compareAtPrice')?result.compareAtPrice:baseline.compareAtPrice;
  const price=result.price??baseline.price;
  if(compare&&toMinor(compare,data.currency)<=toMinor(price,data.currency))throw Error('The compare-at price must be greater than the price. Update or clear it.');
 }
 if(Object.hasOwn(patch,'barcode'))result.barcode=text(patch.barcode)||null;
 if(Object.hasOwn(patch,'mediaId')){
  if(!data.images.some(image=>image.id===patch.mediaId))throw Error('Choose a ready image from this product’s media.');
  result.mediaId=patch.mediaId;
 }
 const inventoryItem={};
 for(const field of inventoryFields){
  if(!Object.hasOwn(patch,field))continue;
  if(field==='sku'){inventoryItem.sku=text(patch.sku)||null;continue;}
  if(!data.draft||typeof patch[field]!=='boolean')throw Error('Edit inventory and shipping settings on a draft preorder.');
  inventoryItem[field]=patch[field];
 }
 if(Object.keys(inventoryItem).length)result.inventoryItem=inventoryItem;
 if(Object.hasOwn(patch,'inventoryPolicy')){
  if(!data.draft||!['DENY','CONTINUE'].includes(patch.inventoryPolicy))throw Error('Edit the inventory policy on a draft preorder.');
  result.inventoryPolicy=patch.inventoryPolicy;
 }
 return result;
}

export async function saveVariantEdits(snapshot,edits,api=admin){
 if(!Array.isArray(edits)||!edits.length||edits.length>PREORDER_VARIANT_LIMIT)throw Error('Select up to 100 variants.');
 if(new Set(edits.map(edit=>edit.id)).size!==edits.length)throw Error('Select each variant once.');
 const data=await readProductVariants(snapshot.id,api);
 if(!data.editable)throw Error('Archived preorder variants cannot be edited.');
 const variants=[];
 for(const {id,changes} of edits){
  const original=snapshot.variants.find(variant=>variant.id===id);
  const current=data.variants.find(variant=>variant.id===id);
  if(!original||!current)throw Error(fieldError);
  const before=variantDraft(original,snapshot.options),fresh=variantDraft(current,data.options);
  const patch={};
  for(const field of [...variantFields,'optionValues']){
   if(!Object.hasOwn(changes,field)||equal(changes[field],before[field]))continue;
   if(!equal(fresh[field],before[field]))throw Error(fieldError);
   patch[field]=changes[field];
  }
  const input=inputFields(patch,data,fresh);
  if(patch.optionValues){
   if(edits.length!==1||!data.draft)throw Error('Change option combinations one at a time on a draft preorder.');
   if(!equal(snapshot.options,data.options))throw Error(fieldError);
   input.optionValues=optionSelection(data,patch.optionValues,id);
  }
  if(Object.keys(input).length)variants.push({id,...input});
 }
 if(!variants.length)return false;
 mutation(await api(updatesMutation,{id:data.id,variants}),'productVariantsBulkUpdate');
 return true;
}

export async function createProductVariant(snapshot,draft,api=admin){
 const data=await readProductVariants(snapshot.id,api);
 if(!data.draft)throw Error('Set this preorder product to draft before adding a variant.');
 if(!data.options.length)throw Error('Add a product option before creating variants.');
 if(data.variants.length>=PREORDER_VARIANT_LIMIT)throw Error('Aura supports up to 100 variants per preorder product.');
 if(!equal(snapshot.options,data.options))throw Error(fieldError);
 const fields={
  price:draft.price,compareAtPrice:draft.compareAtPrice,sku:draft.sku,barcode:draft.barcode,
  tracked:draft.tracked,requiresShipping:draft.requiresShipping,inventoryPolicy:draft.inventoryPolicy
 };
 if(draft.mediaId)fields.mediaId=draft.mediaId;
 const input=inputFields(fields,data,draft);
 input.optionValues=optionSelection(data,draft.optionValues);
 return mutation(await api(createMutation,{id:data.id,variants:[input]}),'productVariantsBulkCreate').productVariants[0];
}

export function mayRemoveVariant(data,variant){
 return data.draft&&!data.hasPurchasePlan&&data.variants.length>1&&
  variant.inventoryItem?.tracked===false&&(variant.inventoryQuantity===0||variant.inventoryQuantity===null);
}

export async function removeProductVariant(snapshot,id,api=admin){
 const data=await readProductVariants(snapshot.id,api);
 const original=snapshot.variants.find(variant=>variant.id===id);
 const current=data.variants.find(variant=>variant.id===id);
 if(!original||!current||!equal(original,current))throw Error(fieldError);
 if(!mayRemoveVariant(data,current))throw Error('Only untracked, unstocked variants on a draft preorder without a purchase plan can be deleted. Keep at least one variant.');
 mutation(await api(deleteMutation,{id:data.id,variants:[id]}),'productVariantsBulkDelete');
}

async function editableOptions(snapshot,api){
 const data=await readProductVariants(snapshot.id,api);
 if(!data.draft)throw Error('Set this preorder product to draft before editing options.');
 if(!equal(snapshot.options,data.options))throw Error(fieldError);
 return data;
}

function optionName(data,name,except){
 const normalized=text(name);
 if(!normalized||normalized.length>255)throw Error('Enter an option name between 1 and 255 characters.');
 if(data.options.some(option=>option.id!==except&&key(option.name)===key(normalized)))throw Error('An option with this name already exists.');
 return normalized;
}

function optionNames(values){
 const used=new Set();
 return values.map(value=>{
  const name=text(value);
  if(!name||name.length>255)throw Error('Enter option values between 1 and 255 characters.');
  if(used.has(key(name)))throw Error('Each option value must be unique.');
  used.add(key(name));
  return name;
 });
}

export async function createProductOption(snapshot,name,values,api=admin){
 const data=await editableOptions(snapshot,api);
 if(data.options.length>=OPTION_LIMIT)throw Error('Shopify supports up to three product options.');
 if(!values.length)throw Error('Enter at least one option value.');
 const options=[{name:optionName(data,name),values:optionNames(values).map(name=>({name}))}];
 mutation(await api(addOptionMutation,{id:data.id,options}),'productOptionsCreate');
}

export async function editProductOption(snapshot,optionId,name,values,newValues,api=admin){
 const data=await editableOptions(snapshot,api),option=data.options.find(item=>item.id===optionId);
 if(!option||option.linkedMetafield)throw Error('Choose an editable product option.');
 if(!values.length&&!newValues.length)throw Error('Keep at least one option value.');
 optionNames([...values.map(value=>value.name),...newValues]);
 const currentValues=new Map(option.optionValues.map(value=>[value.id,value]));
 if(new Set(values.map(value=>value.id)).size!==values.length||values.some(value=>!currentValues.has(value.id)))throw Error(fieldError);
 const remove=option.optionValues.filter(value=>!values.some(item=>item.id===value.id));
 if(remove.some(value=>value.hasVariants))throw Error('Remove an option value only after reassigning all its variants.');
 const update=values.filter(value=>text(value.name)!==currentValues.get(value.id).name).map(({id,name})=>({id,name:text(name)}));
 const cleanName=optionName(data,name,optionId);
 if(!newValues.length&&!remove.length&&!update.length&&cleanName===option.name)return false;
 mutation(await api(updateOptionMutation,{
  id:data.id,option:{id:optionId,name:cleanName},
  add:newValues.map(name=>({name:text(name)})),update,remove:remove.map(value=>value.id)
 }), 'productOptionUpdate');
 return true;
}

export async function removeProductOption(snapshot,optionId,api=admin){
 const data=await editableOptions(snapshot,api),option=data.options.find(item=>item.id===optionId);
 if(!option||option.linkedMetafield)throw Error('Choose an editable product option.');
 mutation(await api(deleteOptionMutation,{id:data.id,options:[optionId]}),'productOptionsDelete');
}

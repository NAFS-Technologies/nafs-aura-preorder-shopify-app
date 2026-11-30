import {admin} from './shopify.mjs';
import {readPrivate,privateWrite,atomicWrite} from './storage.mjs';
export const SUPPLIERS_KEY='supplier_directory_v1';
export const recordIdPattern=/^[a-f0-9]{32}$/;
export const cleanText=(value,max=500)=>String(value??'').trim().slice(0,max);
export function supplierState(value){
 if(value===null)return {version:1,suppliers:[]};
 if(value.version!==1||!Array.isArray(value.suppliers)||value.suppliers.some(s=>!recordIdPattern.test(s.id)))throw Error('Supplier records require review.');
 return value;
}
export function supplierInput(input){
 const name=cleanText(input.name,160),email=cleanText(input.email,254),currency=cleanText(input.currency,3).toUpperCase();
 if(!name)throw Error('Enter a supplier name.');
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter a valid supplier email.');
 if(!Intl.supportedValuesOf('currency').includes(currency))throw Error('Select a valid supplier currency.');
 const leadDays=Number(input.leadDays);
 if(!Number.isInteger(leadDays)||leadDays<0||leadDays>730)throw Error('Lead time must be 0–730 days.');
 const variants=input.variants||[];
 if(!Array.isArray(variants)||variants.length>200||variants.some(v=>!/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(v.id)))throw Error('Select up to 200 product variants.');
 const seen=new Set();
 return {name,email,phone:cleanText(input.phone,60),contact:cleanText(input.contact,160),country:cleanText(input.country,80),
  currency,leadDays,terms:cleanText(input.terms,500),notes:cleanText(input.notes,1000),
  variants:variants.filter(v=>!seen.has(v.id)&&seen.add(v.id)).map(v=>({id:v.id,title:cleanText(v.title,255),variant:cleanText(v.variant,255),sku:cleanText(v.sku,120)}))};
}
export async function suppliers(api=admin){
 const {fields:[field]}=await readPrivate(api,[SUPPLIERS_KEY]);
 return {...supplierState(field.value),digest:field.raw?.compareDigest??null};
}
export async function changeSupplier(action,expected,api=admin){
 if(!recordIdPattern.test(action.id||''))throw Error('Invalid supplier identifier.');
 const {owner,fields:[field]}=await readPrivate(api,[SUPPLIERS_KEY]),state=supplierState(field.value);
 if((field.raw?.compareDigest??null)!==expected)throw Error('Suppliers changed elsewhere. Refresh before saving.');
 const previous=state.suppliers.find(s=>s.id===action.id),at=new Date().toISOString();
 let next;
 if(action.kind==='save'){
  const input=supplierInput(action.input);
  if(state.suppliers.some(s=>s.id!==action.id&&s.name.toLocaleLowerCase()===input.name.toLocaleLowerCase()))throw Error('A supplier with this name already exists.');
  if(!previous&&state.suppliers.length>=200)throw Error('The supplier directory is full (200 records).');
  next={...previous,...input,id:action.id,createdAt:previous?.createdAt||at,updatedAt:at,archivedAt:previous?.archivedAt||null};
 }else if(['archive','restore'].includes(action.kind)&&previous)next={...previous,archivedAt:action.kind==='archive'?at:null,updatedAt:at};
 else throw Error('Supplier action is unavailable.');
 const all=previous?state.suppliers.map(s=>s.id===next.id?next:s):[...state.suppliers,next];
 await atomicWrite(api,[privateWrite(owner,field,{version:1,suppliers:all})]);return next;
}

import {t} from './i18n.mjs';
import {admin,mutation} from './shopify.mjs';
import {getOrder,orderProof} from './store-v2.mjs';

const contactFields=['email','phone'];
export const SHIPPING_FIELDS=[
 ['firstName','First name'],['lastName','Last name'],['company','Company'],
 ['address1','Address'],['address2','Apartment, suite, etc.'],['city','City'],
 ['zip','Postal code'],['phone','Shipping phone']
];
const addressFields=SHIPPING_FIELDS.map(([key])=>key);
const clean=value=>String(value??'').trim();

export function orderContactFields(order,kind){
 return Object.fromEntries((kind==='shipping'?addressFields:contactFields).map(key=>[
  key,clean(kind==='shipping'?order.shippingAddress?.[key]:order[key])
 ]));
}

export function canEditOrderContact(order,kind){
 const proof=orderProof(order);
 if(!proof||proof.mixed||order.tags.includes('aura-preorder-mixed')||order.test||order.cancelledAt)return false;
 if(kind==='contact')return true;
 return kind==='shipping'&&order.displayFulfillmentStatus==='UNFULFILLED'&&!!order.shippingAddress?.countryCodeV2;
}

export const ORDER_CONTACT_UPDATE=`mutation UpdateAuraOrderContact($input:OrderInput!){
 orderUpdate(input:$input){order{id} userErrors{field message}}
}`;

export async function saveOrderContact(order,kind,draft,api=admin){
 const latest=await getOrder(order.id,api);
 if(!canEditOrderContact(latest,kind))throw Error(t('orderMessages.contact.changed'));
 const before=orderContactFields(order,kind),fresh=orderContactFields(latest,kind);
 const fields=Object.keys(before);
 if(kind==='shipping'){
  fields.push('countryCodeV2','provinceCode');
  for(const key of ['countryCodeV2','provinceCode']){
   before[key]=clean(order.shippingAddress?.[key]);
   fresh[key]=clean(latest.shippingAddress?.[key]);
  }
 }
 const edits=fields.filter(key=>Object.hasOwn(draft,key)&&clean(draft[key])!==before[key]&&
  (kind==='contact'||addressFields.includes(key)));
 if(!edits.length)return;
 if(fields.some(key=>before[key]!==fresh[key]))throw Error(t('orderMessages.contact.stale'));
 const patch={};
 for(const key of edits){
  const value=clean(draft[key]);
  if(value.length>254)throw Error(t('orderMessages.contact.length'));
  if(key==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))throw Error(t('orderMessages.contact.email'));
  if(key==='phone'&&value&&!/^\+[1-9]\d{6,14}$/.test(value))throw Error(t('orderMessages.contact.phone'));
  if(kind==='contact'&&!value)throw Error(t('orderMessages.contact.replacement'));
  patch[key]=value;
 }
 const input={id:order.id};
 if(kind==='shipping'){
  const {countryCodeV2,provinceCode,...address}=fresh;
  const shipping={...address,...patch};
  if(!shipping.address1||!shipping.city)throw Error(t('orderMessages.contact.address'));
  for(const key of ['firstName','lastName','company','phone','address2','zip'])if(!shipping[key])shipping[key]=null;
  input.shippingAddress={...shipping,countryCode:countryCodeV2,provinceCode:provinceCode||null};
 }else Object.assign(input,patch);
 const {order:updated}=mutation(await api(ORDER_CONTACT_UPDATE,{input}),'orderUpdate');
 if(updated?.id!==order.id)throw Error(t('orderMessages.contact.unconfirmed'));
}

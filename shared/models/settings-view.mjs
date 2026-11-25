// Pure settings presentation/validation; no API or UI runtime dependency.
export const PAYMENT_PROVIDERS=Object.freeze([
 {value:'',label:'Select a provider'},
 {value:'shopify_payments',label:'Shopify Payments'},
 {value:'paypal_express',label:'PayPal Express'},
 {value:'adyen',label:'Adyen on Shopify'},
 {value:'stripe',label:'Eligible Stripe integration'}
]);
export const PAYMENT_DAYS=Object.freeze([7,15,30,45,60,90]);
export const DEFAULT_FIELDS=Object.freeze(['defaultRate','dueInDays']);
export const CHECKOUT_FIELDS=Object.freeze(['provider','publicationId']);
export function generalValues(s){return {defaultRate:String(s.defaultRate),dueInDays:String(s.dueInDays)};}
export function checkoutValues(s){return {provider:s.provider||'',publicationId:s.publicationId||''};}
export function sameValues(a,b,fields){return fields.every(k=>String(a[k]??'')===String(b[k]??''));}
export function validateGeneral(values){
 const n=Number(values.defaultRate),d=Number(values.dueInDays),errors={};
 if(!String(values.defaultRate??'').trim()||!Number.isInteger(n)||n<1||n>99)errors.defaultRate='Enter a whole percentage between 1 and 99.';
 if(!PAYMENT_DAYS.includes(d))errors.dueInDays='Select a supported payment period.';
 return errors;
}
export function paymentLabel(provider){return PAYMENT_PROVIDERS.find(x=>x.value===provider&&provider)?.label||'Not selected';}
export function setupLabel(s,readiness){
 if(readiness?.ready){return s.approved?{label:'Approved',tone:'success'}:readiness.development?{label:'Development only',tone:'attention'}:{label:'Review required',tone:'attention'};}
 if(readiness?.configured)return {label:'Verification required',tone:'attention'};
 if(readiness)return {label:'Setup required',tone:'attention'};
 return {label:'Not checked',tone:'neutral'};
}

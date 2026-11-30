import {admin} from './shopify.mjs';
import {readPrivate,privateWrite,atomicWrite} from './storage.mjs';
import {PAYMENT_FILTERS,FULFILLMENT_FILTERS,RECORD_STATUS_FILTERS,reportWindow} from './native-report.mjs';
import {ORDER_VIEWS} from './operations.mjs';
const key='saved_order_views_v1';
const EXPORTS=['All','Not exported','Queued','Exported','Update required'];
const SORTS=['newest','oldest','total','number'];
export function normalizeView(input={}){
 let from='',to='';
 if(input.from||input.to){try{({from,to}=reportWindow(input.from,input.to));}catch{}}
 return {
  query:String(input.query||'').trim().slice(0,120),
  status:ORDER_VIEWS.includes(input.status)?input.status:'All',
  payment:PAYMENT_FILTERS.includes(input.payment)?input.payment:'',
  fulfillment:FULFILLMENT_FILTERS.includes(input.fulfillment)?input.fulfillment:'',
  recordStatus:RECORD_STATUS_FILTERS.includes(input.recordStatus)?input.recordStatus:'',
  exported:EXPORTS.includes(input.exported)?input.exported:'All',
  sort:SORTS.includes(input.sort)?input.sort:'newest',from,to
 };
}
export function orderViewHref(input={}){
 const defaults=normalizeView(),v=normalizeView(input),pairs=Object.entries(v).filter(([k,val])=>val!==defaults[k]);
 return '/'+(pairs.length?'?'+pairs.map(([k,val])=>encodeURIComponent(k)+'='+encodeURIComponent(val)).join('&'):'');
}
function parseViews(field){const value=field.value;if(!value)return [];if(value.version!==1||!Array.isArray(value.views))throw Error('Invalid saved views.');return value.views;}
export async function savedViews(api=admin){const p=await readPrivate(api,[key]);return {views:parseViews(p.fields[0]),digest:p.fields[0].raw?.compareDigest??null};}
export async function changeView(action,expected,api=admin){
 const p=await readPrivate(api,[key]),field=p.fields[0];
 if((field.raw?.compareDigest??null)!==expected)throw Error('Saved views changed elsewhere. Refresh and try again.');
 let views=parseViews(field);
 if(action.kind==='save'){
  const name=String(action.name||'').trim().slice(0,60);if(!name)throw Error('Enter a view name.');
  if(views.some(v=>v.name.toLowerCase()===name.toLowerCase()))throw Error('A view with this name already exists.');
  if(views.length>=20)throw Error('Remove a saved view before creating another (maximum 20).');
  views=[...views,{name,filters:normalizeView({...action.filters,query:''})}]; // Do not retain customer search terms in shared views.
 }else if(action.kind==='remove'){
  views=views.filter(v=>v.name!==action.name);
 }else throw Error('Unknown view action.');
 await atomicWrite(api,[privateWrite(p.owner,field,{version:1,views})]);return views;
}

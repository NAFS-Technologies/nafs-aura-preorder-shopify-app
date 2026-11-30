import {admin,toMinor} from './shopify.mjs';
import {getOrder,listOrders,financials,orderProof,orderStatus,orderConfig,allCampaignsV2} from './store-v2.mjs';
import {reportWindow,collectReport} from './native-report.mjs';
import {listPurchases,purchaseTotals} from './purchase-orders.mjs';
import {readPrivate} from './storage.mjs';
import {SUPPLIERS_KEY,supplierState} from './suppliers.mjs';
import {ALLOCATIONS_KEY,SHIPMENTS_KEY,allocationState,shipmentState} from './procurement-state.mjs';
import {shipmentCosts} from './shipments.mjs';
import {operationsState} from './operations.mjs';
export const BUSINESS_PRODUCTS_QUERY='query BusinessProductCampaigns($ids:[ID!]!){nodes(ids:$ids){... on Product{id config:metafield(namespace:"custom",key:"aura_preorder_v2"){value}}}}';
const DAY=86400000;
const safe=n=>{if(!Number.isSafeInteger(n))throw Error('Reporting amount exceeds the safe numeric range.');return n;};
const inWindow=(date,w)=>Date.parse(date)>=Date.parse(w.start)&&Date.parse(date)<Date.parse(w.end);
// Largest-remainder allocation preserves every minor unit across all source units.
export function apportionMinor(amount,parts){
 if(!Number.isSafeInteger(amount)||amount<0||parts.some(p=>!Number.isSafeInteger(p.quantity)||p.quantity<0)||new Set(parts.map(p=>p.id)).size!==parts.length)throw Error('Invalid cost allocation.');
 const total=parts.reduce((n,p)=>n+BigInt(p.quantity),0n);if(!total)return new Map();
 const rows=parts.map(p=>{const n=BigInt(amount)*BigInt(p.quantity);return {...p,amount:Number(n/total),remainder:n%total};});
 let remaining=amount-rows.reduce((n,p)=>n+p.amount,0);
 rows.sort((a,b)=>a.remainder===b.remainder?a.id.localeCompare(b.id):a.remainder>b.remainder?-1:1);
 for(const row of rows)if(remaining-->0)row.amount++;
 return new Map(rows.map(p=>[p.id,p.amount]));
}
export function cashBuckets(f){
 return {orderValue:f.total,nativeCash:f.received,nativeOutstanding:f.outstanding,externalCash:f.mode==='manual'&&!f.localReconciled?f.localReceived:0,externalInNative:f.mode==='manual'&&f.localReconciled?f.localReceived:0,operationalOutstanding:f.mode==='manual'?f.localOutstanding:f.outstanding};
}
export function landedCosts(purchases,allocations,shipments){
 const active=allocations.filter(a=>!a.releasedAt),poMap=new Map(purchases.map(p=>[p.id,p])),poShares=new Map(),shippingShares=new Map();
 for(const p of purchases){
  const units=p.lines.reduce((n,l)=>n+l.quantity,0),links=active.filter(a=>a.purchaseId===p.id),booked=links.reduce((n,a)=>n+a.quantity,0);
  if(p.shipping===null||p.tax===null||booked>units||links.some(a=>links.filter(x=>x.variantId===a.variantId).reduce((n,x)=>n+x.quantity,0)>(p.lines.find(l=>l.id===a.variantId)?.quantity??0)))continue;
  poShares.set(p.id,apportionMinor(safe(p.shipping+p.tax),[...links.map(a=>({id:a.id,quantity:a.quantity})),{id:'unallocated',quantity:units-booked}]));
 }
 for(const s of shipments.filter(s=>!s.cancelledAt)){const c=shipmentCosts(s);if(c.total!==null)shippingShares.set(s.id,apportionMinor(c.total,s.lines.map(l=>({id:l.allocationId,quantity:l.quantity}))));}
 const result=new Map();
 for(const a of active){
  const po=poMap.get(a.purchaseId),line=po?.lines.find(l=>l.id===a.variantId),legs=shipments.filter(s=>!s.cancelledAt&&s.lines.some(l=>l.allocationId===a.id));
  const fail=reason=>result.set(a.id,{cost:null,reason});
  if(!po||po.cancelledAt||!po.orderedAt||!line){fail('Missing purchase source');continue;}
  if(line.unitCost===null||!poShares.has(po.id)){fail('Incomplete supplier costs');continue;}
  if(legs.reduce((n,s)=>n+s.lines.find(l=>l.allocationId===a.id).quantity,0)!==a.quantity){fail('Unassigned shipment costs');continue;}
  if(legs.some(s=>s.currency!==po.currency)){fail('Different cost currencies');continue;}
  if(legs.some(s=>!shippingShares.has(s.id))){fail('Incomplete carrier costs');continue;}
  const cost=safe(line.unitCost*a.quantity+(poShares.get(po.id).get(a.id)||0)+legs.reduce((n,s)=>n+(shippingShares.get(s.id).get(a.id)||0),0));
  result.set(a.id,{cost,currency:po.currency,final:!!po.costsFinalAt&&legs.every(s=>!!s.costsFinalAt),received:a.received,failed:a.failed||0,closed:legs.every(s=>!!s.closedAt)&&a.received+(a.failed||0)===a.quantity});
 }
 return result;
}
function metricRow(id,title,currency){return {id,title,currency,orders:new Set(),verifiedOrders:new Set(),units:0,lineValue:0,unknownValueLines:0,estimatedContribution:0,realizedContribution:0,costedUnits:0,estimatedLines:0,realizedLines:0};}
function currentLineValue(line,currency){
 const amount=line.discountedTotalSet?.shopMoney;
 if(amount?.currencyCode!==currency||(line.currentQuantity??line.quantity)!==line.quantity)return null;
 try{return toMinor(amount.amount,currency);}catch{return null;}
}
const days=(from,to)=>{const n=(Date.parse(to)-Date.parse(from))/DAY;return Number.isFinite(n)&&n>=0?n:null;};
function addCycle(metric,from,to){const n=days(from,to);if(n!==null){metric.days+=n;metric.count++;}}
function supplierPerformance(purchases,allocations,shipments,suppliers,window,asOf){
 const rows=new Map(),names=new Map(suppliers.map(s=>[s.id,s.name]));
 for(const po of purchases.filter(p=>p.orderedAt&&!p.cancelledAt&&inWindow(p.orderedAt,window))){
  const key=(po.supplierId||'legacy:'+po.supplier)+'|'+po.currency;
  if(!rows.has(key))rows.set(key,{id:key,supplierId:po.supplierId||null,name:names.get(po.supplierId)||po.supplier,currency:po.currency,purchases:0,ordered:0,received:0,lost:0,knownCost:0,unknownCostOrders:0,finalCostOrders:0,completed:0,lateOpen:0,onTime:0,datedCompleted:0,leadDays:0,leadCount:0});
  const r=rows.get(key),links=allocations.filter(a=>!a.releasedAt&&a.purchaseId===po.id),ids=new Set(links.map(a=>a.id)),units=po.lines.reduce((n,l)=>n+l.quantity,0),received=po.lines.reduce((n,l)=>n+l.received,0),lost=links.reduce((n,a)=>n+(a.failed||0),0);
  r.purchases++;r.ordered+=units;r.received+=received;r.lost+=lost;
  const totals=purchaseTotals(po);if(totals.complete&&po.shipping!==null&&po.tax!==null){r.knownCost=safe(r.knownCost+totals.total);if(po.costsFinalAt)r.finalCostOrders++;}else r.unknownCostOrders++;
  const completed=received+lost===units,closed=shipments.filter(s=>s.closedAt&&!s.cancelledAt&&s.lines.some(l=>ids.has(l.allocationId))).map(s=>s.closedAt),end=[po.lastReceivedAt,...closed].filter(Boolean).sort().at(-1);
  if(completed){r.completed++;const d=days(po.orderedAt,end);if(d!==null){r.leadDays+=d;r.leadCount++;}if(po.arrival&&end){r.datedCompleted++;if(end.slice(0,10)<=po.arrival)r.onTime++;}}
  else if(po.arrival&&po.arrival<asOf.slice(0,10))r.lateOpen++;
 }
 return [...rows.values()].sort((a,b)=>b.purchases-a.purchases||a.name.localeCompare(b.name));
}
export function summarizeBusiness({orders,purchases,allocations,shipments,suppliers=[],productCampaigns=new Map(),campaigns=[],from,to,asOf=new Date().toISOString(),excluded:initial={}}){
 const window=reportWindow(from,to),costs=landedCosts(purchases,allocations,shipments),totals=new Map(),products=new Map(),campaignRows=new Map(),campaignNames=new Map(campaigns.map(c=>[c.id,c.title]));
 const excluded={test:0,cancelled:0,review:0,unavailable:0,...initial},coverage={lines:0,units:0,costedLines:0,costedUnits:0,realizedLines:0,missing:{}},cycles={sourcing:{days:0,count:0},delivery:{days:0,count:0}};
 let count=0,verified=0;
 for(const order of orders){
  if(!Number.isFinite(Date.parse(order.createdAt)))throw Error('An order has an invalid creation date.');
  if(!inWindow(order.createdAt,window))continue;
  if(order.test){excluded.test++;continue;}if(order.cancelledAt){excluded.cancelled++;continue;}
  const f=financials(order),proof=orderProof(order);if(f.review||f.mixed||!proof){excluded.review++;continue;}
  count++;if(f.verified)verified++;
  if(!totals.has(f.currency))totals.set(f.currency,{currency:f.currency,orders:0,orderValue:0,nativeCash:0,nativeOutstanding:0,externalCash:0,externalInNative:0,operationalOutstanding:0,estimatedContribution:0,realizedContribution:0,costedValue:0,landedCost:0,costedLines:0,estimatedLines:0,realizedLines:0});
  const t=totals.get(f.currency);t.orders++;for(const [k,v] of Object.entries(cashBuckets(f)))t[k]=safe(t[k]+v);
  const events=orderConfig(order).events||[],arrived=events.find(e=>e.to==='Arrived')?.at,delivered=events.find(e=>e.to==='Delivered')?.at;
  addCycle(cycles.sourcing,events.find(e=>e.to==='Confirmed')?.at,arrived);addCycle(cycles.delivery,order.createdAt,delivered);
  for(const line of proof.lines){
   const units=line.currentQuantity??line.quantity;if(!units)continue;coverage.lines++;coverage.units+=units;
   const productId=line.variant?.id||line.id,productKey=productId+'|'+f.currency;
   if(!products.has(productKey))products.set(productKey,{...metricRow(productId,[line.title,line.variantTitle].filter(Boolean).join(' · '),f.currency),sku:line.sku||''});
   const current=productCampaigns.get(line.product?.id),campaignId=current===undefined?'unavailable':current||'unassigned',campaignKey=campaignId+'|'+f.currency;
   if(!campaignRows.has(campaignKey))campaignRows.set(campaignKey,metricRow(campaignId,campaignNames.get(campaignId)||(campaignId==='unassigned'?'Unassigned':campaignId==='unavailable'?'Assignment unavailable':'Campaign unavailable'),f.currency));
   const groups=[products.get(productKey),campaignRows.get(campaignKey)],value=currentLineValue(line,f.currency),links=allocations.filter(a=>!a.releasedAt&&a.orderId===order.id&&a.lineId===line.id),sources=links.map(a=>costs.get(a.id));
   for(const row of groups){row.orders.add(order.id);if(f.verified)row.verifiedOrders.add(order.id);row.units+=units;if(value===null)row.unknownValueLines++;else row.lineValue=safe(row.lineValue+value);}
   let missing=value===null?'Changed or unavailable line value':order.taxesIncluded!==false?'Tax-inclusive or unavailable tax treatment':f.original!==f.total||['REFUNDED','PARTIALLY_REFUNDED'].includes(order.displayFinancialStatus)?'Edited or refunded order':null;
   if(!missing&&(links.some(a=>a.variantId!==line.variant?.id)||links.reduce((n,a)=>n+a.quantity-(a.failed||0),0)!==units))missing='Incomplete allocation coverage';
   if(!missing&&links.reduce((n,a)=>n+a.received,0)!==(operationsState(order).receipts.find(r=>r.lineId===line.id)?.quantity||0))missing='Receipt totals require reconciliation';
   if(!missing&&sources.some(s=>!s||s.cost===null))missing=sources.find(s=>!s||s.cost===null)?.reason||'Missing cost source';
   if(!missing&&sources.some(s=>s.currency!==f.currency))missing='Different sales and cost currencies';
   if(missing){coverage.missing[missing]=(coverage.missing[missing]||0)+1;continue;}
   const cost=safe(sources.reduce((n,s)=>n+s.cost,0)),contribution=safe(value-cost),realized=orderStatus(order)==='Delivered'&&f.received>=f.total&&f.outstanding===0&&order.displayFinancialStatus==='PAID'&&sources.every(s=>s.final&&s.closed)&&sources.reduce((n,s)=>n+s.received,0)===units;
   const bucket=realized?'realizedContribution':'estimatedContribution',lineBucket=realized?'realizedLines':'estimatedLines';t[bucket]=safe(t[bucket]+contribution);t.costedValue=safe(t.costedValue+value);t.landedCost=safe(t.landedCost+cost);t.costedLines++;t[lineBucket]++;
   coverage.costedLines++;coverage.costedUnits+=units;if(realized)coverage.realizedLines++;
   for(const row of groups){row.costedUnits+=units;row[bucket]=safe(row[bucket]+contribution);row[lineBucket]++;}
  }
 }
 const flatten=map=>[...map.values()].map(r=>({...r,orders:r.orders.size,verifiedOrders:r.verifiedOrders.size})).sort((a,b)=>b.units-a.units||a.title.localeCompare(b.title));
 return {window,asOf,count,verified,excluded,coverage,cycles,totals:[...totals.values()].sort((a,b)=>a.currency.localeCompare(b.currency)),products:flatten(products),campaigns:flatten(campaignRows),suppliers:supplierPerformance(purchases,allocations,shipments,suppliers,window,asOf)};
}
export async function businessAnalytics(from,to,api=admin){
 const window=reportWindow(from,to),asOf=new Date().toISOString(),keys=[ALLOCATIONS_KEY,SHIPMENTS_KEY,SUPPLIERS_KEY];
 const [rows,purchases,privateData,campaigns]=await Promise.all([collectReport(cursor=>listOrders(cursor,api,{from,to}),{limit:80}),listPurchases(api),readPrivate(api,keys),allCampaignsV2(api)]);
 const cohort=rows.filter(o=>inWindow(o.createdAt,window)),candidates=cohort.filter(o=>!o.test&&!o.cancelledAt);
 if(candidates.length>150)throw Error('Business analytics supports 150 detailed orders at a time. Choose a shorter date range.');
 const orders=[],unavailable=[];
 for(let i=0;i<candidates.length;i+=4){const results=await Promise.all(candidates.slice(i,i+4).map(async row=>{try{return {order:await getOrder(row.id,api,{display:true})};}catch(e){return {error:{id:row.id,name:row.name,reason:e instanceof Error?e.message:'Order details unavailable'}};}}));for(const r of results)if(r.order)orders.push(r.order);else unavailable.push(r.error);}
 const ids=[...new Set(orders.flatMap(o=>o.lineItems.nodes.map(l=>l.product?.id).filter(Boolean)))],productCampaigns=new Map();
 for(let i=0;i<ids.length;i+=100){const {nodes}=await api(BUSINESS_PRODUCTS_QUERY,{ids:ids.slice(i,i+100)});if(!Array.isArray(nodes)||nodes.length!==ids.slice(i,i+100).length)throw Error('Product campaign classification is incomplete.');for(const p of nodes){if(!p)continue;try{const cfg=JSON.parse(p.config?.value||'null');if(cfg?.version===2)productCampaigns.set(p.id,cfg.campaignId||null);}catch{}}}
 const fresh=await readPrivate(api,keys);if(fresh.fields.some((f,i)=>f.raw?.compareDigest!==privateData.fields[i].raw?.compareDigest))throw Error('Procurement changed during the report. Refresh for a consistent view.');
 const [a,s,d]=privateData.fields;
 return {...summarizeBusiness({orders,purchases,allocations:allocationState(a.value).allocations,shipments:shipmentState(s.value).shipments,suppliers:supplierState(d.value).suppliers,campaigns,productCampaigns,from,to,asOf,excluded:{test:cohort.filter(o=>o.test).length,cancelled:cohort.filter(o=>!o.test&&o.cancelledAt).length,unavailable:unavailable.length}}),unavailable};
}

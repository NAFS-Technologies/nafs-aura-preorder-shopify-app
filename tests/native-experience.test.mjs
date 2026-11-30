import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reportWindow,recentWindow,orderQuery,productSort,collectReport,summarizeReport,plainDescription,toggleSelected,campaignScheduleState} from '../shared/models/native-report.mjs';
import {listOrders,ORDER_TAG} from '../shared/models/store-v2.mjs';
import {activityPreset,orderActivity,reportRange,analyticsHref} from '../extensions/app-home/src/pages/analytics-series.mjs';
test('date windows include entire final UTC day and adjacent equal comparison',()=>{
 const w=reportWindow('2026-11-01','2026-11-30');
 assert.equal(w.end,'2026-12-01T00:00:00.000Z');assert.deepEqual(w.previous,{from:'2026-10-02',to:'2026-10-31'});
 assert.throws(()=>reportWindow('2026-02-30','2026-03-01'));assert.throws(()=>reportWindow('2026-11-02','2026-11-01'));
 assert.deepEqual(recentWindow(Date.parse('2026-11-30T01:00:00Z')),{from:'2026-11-01',to:'2026-11-30'});
});
test('order filters and sort are validated and preserve the dedicated preorder tag',async()=>{
 const p=orderQuery(ORDER_TAG,{from:'2026-11-01',to:'2026-11-30',payment:'partially_paid',sort:'CURRENT_TOTAL_PRICE',reverse:false});
 assert.match(p.q,/tag:aura-preorder-order-v2/);assert.match(p.q,/financial_status:partially_paid/);assert.match(p.q,/created_at:<'2026-12-01/);
 assert.throws(()=>orderQuery(ORDER_TAG,{payment:'invalid'}));assert.throws(()=>productSort('invalid'));
 let variables;
 await listOrders('cursor',async(q,v)=>{variables=v;assert.match(q,/sortKey:\$sort/);return {orders:{nodes:[],pageInfo:{hasNextPage:false}}};},{payment:'paid',sort:'ORDER_NUMBER'});
 assert.equal(variables.after,'cursor');assert.equal(variables.sort,'ORDER_NUMBER');
});
test('report walks every page, deduplicates, and refuses partial data',async()=>{
 const all=await collectReport(async cursor=>cursor?{nodes:[{id:'a'},{id:'b'}],pageInfo:{hasNextPage:false}}:{nodes:[{id:'a'}],pageInfo:{hasNextPage:true,endCursor:'next'}});
 assert.deepEqual(all.map(x=>x.id),['a','b']);
 await assert.rejects(()=>collectReport(async()=>({nodes:[],pageInfo:{hasNextPage:true,endCursor:'same'}})),/repeated/);
 await assert.rejects(()=>collectReport(async()=>({nodes:[],pageInfo:{hasNextPage:true,endCursor:'next'}}),{limit:1}),/shorter/);
});
test('analytics separates currencies and excludes test, cancelled and review orders',()=>{
 const w=reportWindow('2026-11-01','2026-11-30'),order={createdAt:'2026-11-30T23:59:59Z'},f={total:100,received:40,outstanding:60,verified:true};
 const rows=[{...order,id:'a',f:{...f,currency:'BDT'}},{...order,id:'b',f:{...f,currency:'USD'}},{...order,test:true},{...order,cancelledAt:'x'},{...order,f:{review:true}},{...order,createdAt:'2026-12-01T00:00:00Z'}];
 const report=summarizeReport(rows,o=>o.f,()=> 'Confirmed',w);
 assert.equal(report.count,2);assert.equal(report.verified,2);assert.equal(report.totals.BDT.sales,100);assert.equal(report.totals.USD.sales,100);assert.deepEqual(report.excluded,{test:1,cancelled:1,review:1});
 assert.deepEqual(report.daily[0],{date:'2026-11-30',currency:'BDT',orders:1,verified:1,sales:100,received:40,outstanding:60});
});
test('analytics dates and comparison survive navigation between dashboard and reports',()=>{
 const now=Date.parse('2026-11-30T17:00:00Z');
 const range=reportRange({period:'7',compare:'previous'},now);
 assert.deepEqual(range,{from:'2026-11-24',to:'2026-11-30',preset:'7',compare:true});
 assert.equal(analyticsHref('/analytics/reports',range),'/analytics/reports?period=7&compare=previous');
 const custom=reportRange({from:'2026-11-03',to:'2026-11-05'},now);
 assert.equal(analyticsHref('/analytics/reports/preorders-by-status',custom),'/analytics/reports/preorders-by-status?from=2026-11-03&to=2026-11-05');
 assert.equal(reportRange({from:'2026-11-31',to:'2026-11-30',period:'bad'},now).preset,'30');
});
test('analytics aligns matching intervals and includes dates with zero orders',()=>{
 const window=reportWindow('2026-11-01','2026-11-03');
 const {interval,buckets}=orderActivity(window,[{date:'2026-11-01',orders:2},{date:'2026-11-01',orders:1}],undefined);
 assert.equal(interval,1);
 assert.deepEqual(buckets.map(x=>x.count),[3,0,0]);
 const compared=orderActivity(window,[],[{date:window.previous.to,orders:4}]);
 assert.deepEqual(compared.buckets.map(x=>x.previousCount),[0,0,4]);
 assert.deepEqual(activityPreset(7,Date.parse('2026-11-30T17:00:00Z')),{from:'2026-11-24',to:'2026-11-30'});
});
test('plain creation descriptions cannot inject HTML',()=>assert.equal(plainDescription('<script>\n&'),'<p>&lt;script&gt;<br>&amp;</p>'));
test('native creation, settings and analytics routes are wired',()=>{
 const src=p=>readFileSync(new URL('../extensions/app-home/src/'+p,import.meta.url),'utf8');
 const home=src('AppHome.jsx'),catalog=src('pages/StoreCatalog.jsx'),analytics=src('pages/StoreAnalytics.jsx');
 for(const path of ['/products/new','/campaigns/new','/procurement/new','/procurement/requirements','/procurement/:id','/analytics/reports','/analytics/reports/:id','/settings/order-processing','/settings/notifications','/settings/storefront','/settings/automations'])assert.ok(home.includes("'"+path+"':"),path);
 assert.doesNotMatch(catalog,/function CreateDialog/);assert.match(catalog,/<s-form/);assert.match(analytics,/collectReport/);assert.doesNotMatch(analytics,/Load more/);
});

test('bulk selection cannot exceed the mutation limit and campaign status uses the supplied shop day',()=>{const ids=Array.from({length:100},(_,i)=>String(i));assert.equal(toggleSelected(ids,'100').length,100);assert.equal(toggleSelected(ids,'0').length,99);assert.equal(campaignScheduleState({opens:'2026-11-29',closes:'2026-11-30'},'2026-11-29'),'Open');assert.equal(campaignScheduleState({opens:'2026-11-29',closes:'2026-11-30'},'2026-12-01'),'Closed');assert.equal(campaignScheduleState({opens:'2026-11-29',closes:'2026-11-30'},null),'Checking');});

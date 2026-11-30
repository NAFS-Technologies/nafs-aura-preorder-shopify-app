import {t} from '../ui/i18n.mjs';
import {useState} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import * as v from '../../../../shared/models/store-v2.mjs';
import {admin,format} from '../../../../shared/models/shopify.mjs';
import {reportWindow,collectReport,summarizeReport} from '../../../../shared/models/native-report.mjs';
import {Button,Select,Check,ErrorBanner,Loading,LocalTable,Metric,useReadList,ResponsiveGrid,Empty,Search,ViewGroup,IndexControls,IndexPopover,FilterChips} from '../ui/Native.jsx';
import {formatCalendarDate,matchAny} from '../ui/presentation.mjs';
import {activityPreset,orderActivity,reportRange,analyticsHref} from './analytics-series.mjs';
const PERIODS=[
 {value:'7',label:'Last 7 days'},
 {value:'30',label:'Last 30 days'},
 {value:'90',label:'Last 90 days'},
 {value:'custom',label:'Custom range'}
];
const dates=(from,to)=>from===to?formatCalendarDate(from):formatCalendarDate(from)+' – '+formatCalendarDate(to);
const number=new Intl.NumberFormat();

function OrderActivity({window,current,previous,href}){
 const [showData,setShowData]=useState(false);
 if(!current.count&&!previous?.count)return <s-section heading="Preorders over time">
  <Empty title="No eligible activity" description={t('analytics.anotherPeriodSee')}/>
 </s-section>;
 const {interval,buckets}=orderActivity(window,current.daily,previous?.daily);
 const peak=Math.max(...buckets.flatMap(bucket=>[bucket.count,bucket.previousCount]));
 const size=count=>count?Math.max(2,Math.round(120*count/peak)):0;
 const trackCount=buckets.map(()=>'minmax(0, 1fr)').join(' ');
 return <s-stack gap="base">
  <s-section heading="Preorders over time"
   subheading={interval===1?'Orders grouped by UTC date.':'Orders grouped in '+interval+'-day intervals from the start of each range.'}>
   {href?<Button slot="secondary-actions" href={href}>View report</Button>:
    <Button slot="secondary-actions" onClick={()=>setShowData(value=>!value)}>{showData?'Hide chart data':'Show chart data'}</Button>}
   <s-stack gap="base">
    <s-stack direction="inline" gap="base" alignItems="center">
     <s-stack direction="inline" gap="small" alignItems="center">
      <s-box background="strong" borderRadius="small" inlineSize="12px" blockSize="12px"/>
      <s-text>Current period</s-text>
     </s-stack>
     {previous?<s-stack direction="inline" gap="small" alignItems="center">
      <s-box background="subdued" border="base" borderRadius="small" inlineSize="12px" blockSize="12px"/>
      <s-text>Previous period</s-text>
     </s-stack>:null}
    </s-stack>
    <s-box accessibilityVisibility="hidden">
     <s-stack gap="small-200">
      <s-text color="subdued">{number.format(peak)} {peak===1?'order':'orders'}</s-text>
      <s-grid gridTemplateColumns={trackCount} gap="small-200" alignItems="end" blockSize="120px">
       {buckets.map(bucket=><s-grid key={bucket.from} gridTemplateColumns={previous?'1fr 1fr':'1fr'} gap="small-200" alignItems="end">
        <s-box background="strong" borderRadius="small" blockSize={`${size(bucket.count)}px`}/>
        {previous?<s-box background="subdued" border={bucket.previousCount?'base':'none'} borderRadius="small" blockSize={`${size(bucket.previousCount)}px`}/>:null}
       </s-grid>)}
      </s-grid>
      <s-divider/>
      <s-stack direction="inline" justifyContent="space-between" gap="small">
       <s-text color="subdued">{formatCalendarDate(window.from)}</s-text>
       {window.from!==window.to?<s-text color="subdued">{formatCalendarDate(window.to)}</s-text>:null}
      </s-stack>
     </s-stack>
    </s-box>
   </s-stack>
  </s-section>
  {showData?<LocalTable heading="Order activity data" label="Order counts by period"
   columns={['Current interval',{label:'Orders',format:'numeric'},...(previous?['Previous interval',{label:'Previous orders',format:'numeric'}]:[])]}
   rows={buckets.map(bucket=>({key:bucket.from,cells:[
    dates(bucket.from,bucket.to),number.format(bucket.count),
    ...(previous?[dates(bucket.previousFrom,bucket.previousTo),number.format(bucket.previousCount)]:[])
   ]}))}/>:null}
 </s-stack>;
}


const reports=[
 {id:'orders-over-time',title:'Preorders over time',category:'Orders',description:'Order counts and verified advances by date.'},
 {id:'preorder-balances',title:'Preorder balances',category:'Payments',description:'Order value, net payments and outstanding balances by currency.'},
 {id:'preorders-by-status',title:'Preorders by status',category:'Orders',description:'Eligible preorders grouped by processing status.'}
];
const reportRoot='/analytics/reports';
const balanceFields=[['Order value','sales'],['Net received','received'],['Outstanding','outstanding']];

function PeriodControls({range,window,onApply}){
 const [draft,setDraft]=useState(range),[validation,setValidation]=useState('');
 const update=(field,value)=>{setDraft(old=>({...old,[field]:value}));setValidation('');};
 const choosePeriod=preset=>{
  setDraft(old=>({...old,...(preset==='custom'?{}:activityPreset(Number(preset))),preset}));
  setValidation('');
 };
 const dirty=draft.from!==range.from||draft.to!==range.to||draft.compare!==range.compare||draft.preset!==range.preset;
 const apply=()=>{
  try{reportWindow(draft.from,draft.to);onApply(draft);}
  catch(error){setValidation(error instanceof Error?error.message:'Choose a valid date range.');}
 };
 return <s-section accessibilityLabel="Reporting period">
  <s-stack direction="inline" alignItems="center" gap="base">
   <IndexPopover id="analytics-period" label={dates(range.from,range.to)} icon="calendar">
    <Select label="Date range" value={draft.preset} onChange={choosePeriod} options={PERIODS}/>
    {draft.preset==='custom'?<>
     <s-date-field label="Start date (UTC)" value={draft.from} required onChange={e=>update('from',e.currentTarget.value)}/>
     <s-date-field label="End date (UTC)" value={draft.to} required onChange={e=>update('to',e.currentTarget.value)}/>
    </>:null}
    <Check label="Compare with previous period" checked={draft.compare} onChange={value=>update('compare',value)}/>
    <ErrorBanner error={validation}/>
    <Button primary disabled={!dirty} onClick={apply}>Apply</Button>
   </IndexPopover>
   <s-text color="subdued">{range.compare?'Compared with '+dates(window.previous.from,window.previous.to)+' · UTC':'UTC'}</s-text>
  </s-stack>
 </s-section>;
}

function useAnalytics(range){
 const window=reportWindow(range.from,range.to);
 const key='complete-report:'+range.from+':'+range.to+':'+range.compare;
 const report=useReadList(async()=>{
  const load=async period=>summarizeReport(await collectReport(after=>v.listOrders(after,admin,{from:period.from,to:period.to})),v.financials,v.orderStatus,period);
  const current=await load(window);
  const previous=range.compare?await load(reportWindow(window.previous.from,window.previous.to)):null;
  return {current,previous};
 },key);
 return {key,window,report};
}

function BalanceTable({current,previous,href}){
 const currencies=[...new Set([...Object.keys(current.totals),...Object.keys(previous?.totals||{})])].sort();
 return <LocalTable heading="Preorder balances" label="Preorder balances by currency"
  columns={['Currency',...balanceFields.map(([label])=>({label,format:'currency'}))]}
  rows={currencies.map(currency=>({key:currency,cells:[currency,...balanceFields.map(([label,field])=><s-stack key={label} gap="small-200">
   <s-text>{format(current.totals[currency]?.[field]||0,currency)}</s-text>
   {previous?<s-text color="subdued">Previous {format(previous.totals[currency]?.[field]||0,currency)}</s-text>:null}
  </s-stack>)]}))}
  empty="No balances in this period"
  footer={href?<s-link href={href}>View balance report</s-link>:null}/>;
}

function StatusTable({current,previous,href}){
 const rows=v.STATES.map(status=>({status,count:current.states[status]||0,prior:previous?.states[status]||0}))
  .filter(({count,prior})=>count||prior);
 return <LocalTable heading="Preorders by status" label="Preorders by status"
  columns={['Status',{label:'Preorders',format:'numeric'},...(previous?[{label:'Previous period',format:'numeric'}]:[])]}
  rows={rows.map(({status,count,prior})=>({key:status,cells:[status,number.format(count),...(previous?[number.format(prior)]:[])]}))}
  empty="No preorders in this period"
  footer={href?<s-link href={href}>View status report</s-link>:null}/>;
}

function DailyTable({current,previous,balances,reportKey}){
 const [period,setPeriod]=useState('current');
 const daily=period==='previous'&&previous?previous.daily:current.daily;
 const amount=(label)=>({label,format:'currency'});
 const quantity=(label)=>({label,format:'numeric'});
 return <LocalTable heading={balances?'Daily balances':'Daily orders'} label="Daily preorder activity"
  filters={previous?<ViewGroup label="Activity period" value={period} options={[{value:'current',label:'Current period'},{value:'previous',label:'Previous period'}]} onChange={setPeriod}/>:null}
  columns={['Date (UTC)','Currency',...(balances?balanceFields.map(([label])=>amount(label)):[quantity('Preorders'),quantity('Verified advances')])]}
  rows={daily.map(day=>({key:day.date+day.currency,cells:[formatCalendarDate(day.date),day.currency,...(balances?
   balanceFields.map(([,field])=>format(day[field],day.currency)):[number.format(day.orders),number.format(day.verified)])]}))}
  empty="No eligible preorders in this period" resetKey={reportKey+':'+period}/>;
}

function OrderMetrics({current,previous,href}){
 return <ResponsiveGrid columns="1fr 1fr" breakpoint={420}>
  <Metric label="Eligible preorders" value={number.format(current.count)} href={href} detail={previous?'Previous period '+number.format(previous.count):undefined}/>
  <Metric label="Verified advances" value={number.format(current.verified)} href={href} detail={previous?'Previous period '+number.format(previous.verified):undefined}/>
 </ResponsiveGrid>;
}

function AnalyticsPage({definition=null}){
 const loc=useLocation(),range=reportRange(loc.query);
 const {report,window,key}=useAnalytics(range);
 const {current,previous}=report.data||{};
 const isDashboard=!definition,href=id=>analyticsHref(reportRoot+'/'+id,range);
 const path=isDashboard?'/analytics':reportRoot+'/'+definition.id;
 const showOrders=isDashboard||definition.id==='orders-over-time';
 const showBalances=isDashboard||definition.id==='preorder-balances';
 const showStatus=isDashboard||definition.id==='preorders-by-status';
 return <s-page heading={definition?.title||'Analytics'} inlineSize="large">
  {definition?<s-link slot="breadcrumb-actions" href={analyticsHref(reportRoot,range)}>Reports</s-link>:null}
  {isDashboard?<Button slot="primary-action" primary href={analyticsHref(reportRoot,range)}>Reports</Button>:null}
  {isDashboard?<Button slot="secondary-actions" href="/analytics/business">Business analytics</Button>:null}
  <Button slot="secondary-actions" icon="refresh" busy={report.loading} onClick={report.reload}>Refresh</Button>
  <s-stack gap="base">
   <PeriodControls key={key+':'+range.preset} range={range} window={window} onApply={draft=>loc.route(analyticsHref(path,draft))}/>
   {report.error?<s-banner tone="critical" heading="Report unavailable">
    <s-stack gap="small"><s-text>{report.error}</s-text><Button onClick={report.reload}>Try again</Button></s-stack>
   </s-banner>:null}
   {report.loading&&!current?<Loading label="Loading preorder analytics"/>:null}
   {current&&!report.error?<>
    {showOrders?<>
     <OrderMetrics current={current} previous={previous} href={isDashboard?href('orders-over-time'):undefined}/>
     <OrderActivity window={window} current={current} previous={previous} href={isDashboard?href('orders-over-time'):undefined}/>
    </>:null}
    {showBalances?<BalanceTable current={current} previous={previous} href={isDashboard?href('preorder-balances'):undefined}/>:null}
    {showStatus?<StatusTable current={current} previous={previous} href={isDashboard?href('preorders-by-status'):undefined}/>:null}
    {!isDashboard&&(showOrders||showBalances)?<DailyTable key={key+':'+definition.id} current={current} previous={previous} balances={showBalances} reportKey={key}/>:null}
    <s-text color="subdued">{t('analytics.taggedPreordersCreated')}{current.excluded.test} test, {current.excluded.cancelled} cancelled, {current.excluded.review} requiring review.</s-text>
   </>:null}
  </s-stack>
 </s-page>;
}

export function AnalyticsV2(){return <AnalyticsPage/>;}

export function ReportsV2(){
 const {query:locationQuery}=useLocation(),range=reportRange(locationQuery);
 const [query,setQuery]=useState(''),[category,setCategory]=useState('All');
 const rows=reports.filter(report=>(category==='All'||report.category===category)&&matchAny([report.title,report.description,report.category],query));
 const clear=()=>{setQuery('');setCategory('All');};
 return <s-page heading="Reports" inlineSize="large">
  <s-link slot="breadcrumb-actions" href={analyticsHref('/analytics',range)}>Analytics</s-link>
  <LocalTable label="Preorder reports" columns={['Report','Category','Description']}
   rows={rows.map(report=>({key:report.id,linkId:'report-'+report.id,cells:[
    <s-link id={'report-'+report.id} href={analyticsHref(reportRoot+'/'+report.id,range)}>{report.title}</s-link>,
    report.category,report.description
   ]}))}
   filters={<IndexControls search={<Search label="Search reports" value={query} onChange={setQuery}/>}
    tools={<IndexPopover id="report-filters" label="Filter" icon="filter">
     <Select label="Category" value={category} onChange={setCategory} options={['All','Orders','Payments']}/>
    </IndexPopover>}>
    <FilterChips items={category==='All'?[]:[{key:'category',label:category,remove:()=>setCategory('All')}]} clear={clear}/>
   </IndexControls>}
   empty="No matching reports" emptyAction={<Button onClick={clear}>Clear search and filters</Button>}/>
 </s-page>;
}

export function ReportV2({id}){
 const definition=reports.find(report=>report.id===id);
 if(definition)return <AnalyticsPage key={id} definition={definition}/>;
 return <s-page heading="Report unavailable"><s-link slot="breadcrumb-actions" href={reportRoot}>Reports</s-link>
  <s-section><Empty title="Report unavailable"><Button href={reportRoot}>View reports</Button></Empty></s-section>
 </s-page>;
}

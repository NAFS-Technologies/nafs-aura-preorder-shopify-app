import {useState,useEffect,useRef} from 'preact/hooks';
import {formatDate,pageSlice} from './presentation.mjs';
import {createReadCache,createLoadingController} from './read-cache.mjs';
import {subscribeAdminWrites} from '../../../../shared/models/shopify.mjs';
const readCache=createReadCache();
const hostLoading=createLoadingController(value=>shopify.loading?.(value));
subscribeAdminWrites(()=>readCache.invalidate());
export const cachedRead=(key,load,options={})=>readCache.read(key,load,options);
export const refreshReads=()=>readCache.invalidate();
export {formatDate};
export const Field=({label,value,onChange,details,required=false,name,disabled=false})=><s-text-field label={label} name={name||label} value={String(value??'')} details={details} required={required} disabled={disabled} onInput={e=>onChange(e.currentTarget.value)}/>;
export const NumberField=({label,value,onChange,details,min=0,max,required=false,step=1,name,compact=false})=><s-number-field label={label} labelAccessibilityVisibility={compact?'exclusive':'visible'} name={name||label} value={String(value??'')} details={details} min={min} max={max} step={step} required={required} onInput={e=>onChange(e.currentTarget.value)}/>;
export const MoneyField=({label,value,onChange,required=false,name,min=0})=><s-money-field label={label} name={name||label} currencyCode="BDT" min={min} value={String(value??'')} required={required} onInput={e=>onChange(e.currentTarget.value)}/>;
export const EmailField=({label,value,onChange,required=false,name,error})=><s-email-field label={label} name={name||label} autocomplete="email" value={String(value??'')} required={required} error={error} onInput={e=>onChange(e.currentTarget.value)}/>;
export const Area=({label,value,onChange,details,required=false,name})=><s-text-area label={label} name={name||label} value={String(value??'')} details={details} required={required} onInput={e=>onChange(e.currentTarget.value)}/>;
export const Select=({label,value,onChange,options,name,details,compact=false,disabled=false})=><s-select label={label} labelAccessibilityVisibility={compact?'exclusive':'visible'} name={name||label} value={value} details={details} disabled={disabled} onChange={e=>onChange(e.currentTarget.value)}>{options.map(o=>{const x=typeof o==='string'?{value:o,label:o}:o;return <s-option key={x.value} value={x.value} selected={value===x.value}>{x.label}</s-option>;})}</s-select>;
export const Choice=({label,value,onChange,options,name,details,disabled=false})=><s-choice-list label={label} name={name||label} details={details} values={[value]} disabled={disabled} onChange={e=>{const v=e.currentTarget.values?.[0];if(v!==undefined)onChange(v);}}>{options.map(x=><s-choice key={x.value} value={x.value}>{x.label}{x.details?<s-text slot="details" color="subdued">{x.details}</s-text>:null}</s-choice>)}</s-choice-list>;
/** @param {{children: import('preact').ComponentChildren, columns?: string, breakpoint?: number, gap?: import('preact').JSX.IntrinsicElements['s-grid']['gap']}} props */
export const ResponsiveGrid=({children,columns='1fr auto',breakpoint=560,gap='base'})=><s-query-container><s-grid gridTemplateColumns={'@container (inline-size > '+breakpoint+'px) '+columns+', 1fr'} gap={gap}>{children}</s-grid></s-query-container>;
export const Check=({label,checked,onChange,details='',name='',compact=false,indeterminate=false,disabled=false})=><s-checkbox label={label} labelAccessibilityVisibility={compact?'exclusive':'visible'} indeterminate={indeterminate} disabled={disabled} name={name||label} checked={checked} details={details} onChange={e=>onChange(e.currentTarget.checked)}/>;
/** @param {import('preact').JSX.IntrinsicElements['s-button'] & {primary?: boolean, busy?: boolean}} props */
export const Button=({children,primary=false,busy=false,disabled=false,slot,href,onClick,tone,variant,type='button',commandFor,command,icon,accessibilityLabel})=><s-button icon={icon} accessibilityLabel={accessibilityLabel} type={type} slot={slot} href={href} variant={variant||(primary?'primary':'secondary')} tone={tone} loading={busy} disabled={busy||disabled} onClick={onClick} commandFor={commandFor} command={command}>{children}</s-button>;
export const Badge=({status})=><s-badge tone={['Open','Confirmed','Completed','Synced','Exported','Received','Connected','Ready for manual handoff'].includes(status)?'success':['Awaiting review','Awaiting deposit','Payment review','Expiry review','Review required','Scheduled','Pending','Cancelled request','Needs setup','Cancellation requested','Partially received','Needs attention'].includes(status)?'warning':'neutral'}>{status}</s-badge>;
export const Row=({label,children})=><s-stack direction="inline" justifyContent="space-between" gap="base"><s-text color="subdued">{label}</s-text><s-text>{children}</s-text></s-stack>;
export const ErrorBanner=({error})=>error?<s-banner tone="critical">{error}</s-banner>:null;
export const Empty=({title,description,children})=><s-box padding="large"><s-grid gap="base" justifyItems="center"><s-heading>{title}</s-heading>{description?<s-paragraph color="subdued">{description}</s-paragraph>:null}{children}</s-grid></s-box>;
export const Loading=({label="Loading details"})=> <s-section><s-box minBlockSize="160px" padding="large"><s-stack gap="base" alignItems="center" justifyContent="center"><s-spinner accessibilityLabel={label}/><s-text color="subdued">{label}…</s-text></s-stack></s-box></s-section>;
export function useTask(){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');const lock=useRef(false);
 const run=async(fn,{propagate=false}={})=>{if(lock.current){if(propagate)throw Error('Another operation is in progress.');return false;}lock.current=true;setBusy(true);setError('');const endLoading=hostLoading.begin();try{await fn();return true;}catch(e){setError(e instanceof Error?e.message:'Shopify could not complete this action. Refresh before retrying.');if(propagate)throw e;return false;}finally{endLoading();lock.current=false;setBusy(false);}};
 return {busy,error,run,setError};
}
export const toast=message=>{try{shopify.toast?.show?.(message);}catch{}};
export function submitForm(e,task,fn){e?.preventDefault?.();const p=task.run(fn,{propagate:true});e?.waitUntil?.(p);return p;}
// Keep same-resource content mounted during refresh; isolate detail caches by type and ID.
export function useResource(load,key){return useReadList(load,'detail:'+key);}
export function Table({columns,rows,filters,busy=false,pagination,empty,emptyDescription,emptyAction,footer,error=false,label='Records',heading,hiddenColumns=[]}){
 const headers=columns.map((column,index)=>({
  ...(typeof column==='string'?{label:column,listSlot:index===0?'primary':index===1?'secondary':'labeled'}:column),
  index
 })).filter(header=>!hiddenColumns.includes(header.label));
 const cold=busy&&!rows.length;
 const showTable=rows.length>0||cold||!!pagination;
 return <s-section padding="none" accessibilityLabel={label} heading={heading}>
 {showTable||filters?<s-table loading={cold} paginate={!!pagination} hasNextPage={!!pagination?.hasNext&&!busy} hasPreviousPage={!!pagination?.hasPrevious&&!busy} onNextPage={pagination?.next} onPreviousPage={pagination?.previous}>
  {filters?<s-box slot="filters" padding="base">{filters}</s-box>:null}
  {showTable?<s-table-header-row>{headers.map(h=><s-table-header key={h.index} listSlot={h.listSlot||'labeled'} format={h.format||'base'}>{h.content??h.label}</s-table-header>)}</s-table-header-row>:null}
  {showTable?<s-table-body>{rows.map((r,i)=><s-table-row key={r.key||i} clickDelegate={r.linkId}>{headers.map(h=><s-table-cell key={h.index}>{r.cells[h.index]}</s-table-cell>)}</s-table-row>)}</s-table-body>:null}
 </s-table>:null}
 {!cold&&!rows.length&&!error?<Empty title={empty||'No results'} description={emptyDescription}>{emptyAction}</Empty>:null}
 {footer?<><s-divider/><s-box padding="base">{footer}</s-box></>:null}</s-section>;
}
export function LocalTable({columns,rows,filters,busy,empty,emptyDescription,emptyAction,resetKey='',nextPage,footer,error,label,heading,hiddenColumns}){
 const [selection,setSelection]=useState({key:resetKey,index:0});
 const p=pageSlice(rows,selection.key===resetKey?selection.index:0);
 const go=index=>setSelection({key:resetKey,index});
 const next=async()=>{if(p.hasNext){go(p.index+1);return;}if(nextPage?.hasNext&&!busy){const added=await nextPage.load();if(added&&p.rows.length>=25)go(p.index+1);}};
 return <Table columns={columns} hiddenColumns={hiddenColumns} rows={p.rows} filters={filters} busy={busy} error={error} label={label} heading={heading} empty={empty} emptyDescription={emptyDescription} emptyAction={emptyAction} footer={footer} pagination={rows.length>25||nextPage?.hasNext?{hasNext:p.hasNext||nextPage?.hasNext,hasPrevious:p.hasPrevious,next,previous:()=>go(p.index-1)}:null}/>;
}
export function NavRows({items,currentHref=''}){
 return <s-stack gap="none">{items.map(({key,href,title,description,icon,detail},index)=><s-box key={key||title}>
  {index>0?<s-divider/>:null}
  <s-clickable href={href} padding="base" background={currentHref===href?'subdued':undefined}
   accessibilityLabel={currentHref===href?title+', current page':title}>
   <s-grid gridTemplateColumns={icon?'auto minmax(0, 1fr) auto':'minmax(0, 1fr) auto'} gap="base" alignItems="center">
    {icon?<s-icon type={icon} tone="neutral"/>:null}
    <s-stack gap="small-200"><s-text type="strong">{title}</s-text>{description?<s-text color="subdued">{description}</s-text>:null}</s-stack>
    <s-stack direction="inline" gap="small" alignItems="center">{detail}<s-icon type="chevron-right" tone="neutral"/></s-stack>
   </s-grid>
  </s-clickable>
 </s-box>)}</s-stack>;
}

export const Search=({label,placeholder,value,onChange,disabled=false})=><s-search-field label={label} labelAccessibilityVisibility="exclusive" placeholder={placeholder||label} value={value} disabled={disabled} onInput={e=>onChange(e.currentTarget.value)}/>;
export function ViewGroup({value,options,onChange,label='Views'}){
 return <s-stack direction="inline" gap="small" accessibilityLabel={label}>{options.map(o=>{const x=typeof o==='string'?{value:o,label:o}:o;return <Button key={x.value} variant={value===x.value?'secondary':'tertiary'} onClick={()=>onChange(x.value)} accessibilityLabel={x.label+(value===x.value?', selected':'')}>{x.label}</Button>;})}</s-stack>;
}
export function FilterChips({items,clear}){return items.length?<s-stack direction="inline" gap="small" alignItems="center">{items.map(i=><s-clickable-chip key={i.key} removable accessibilityLabel={'Remove '+i.label+' filter'} onRemove={i.remove}>{i.label}</s-clickable-chip>)}<Button variant="tertiary" onClick={clear}>Clear filters</Button></s-stack>:null;}
export function IndexControls({views,search,tools,children}){
 return <s-stack gap="base">
  {views?<>{views}<s-divider/></>:null}
  {tools?<ResponsiveGrid breakpoint={420} gap="small">
   {search}<s-stack direction="inline" gap="small" alignItems="center">{tools}</s-stack>
  </ResponsiveGrid>:search}
  {children}
 </s-stack>;
}
export function IndexPopover({id,label,icon,children}){
 return <><Button icon={icon} commandFor={id}>{label}</Button><s-popover id={id} inlineSize="260px">
  <s-box padding="base"><s-stack gap="base">{children}</s-stack></s-box>
 </s-popover></>;
}
export function ColumnOptions({labels,hidden,onChange}){
 return <s-stack gap="small">
  <s-heading>Columns</s-heading>
  {labels.map(label=><Check key={label} label={label} checked={!hidden.includes(label)}
   onChange={visible=>onChange(visible?hidden.filter(value=>value!==label):[...hidden,label])}/>)}
  {hidden.length?<Button variant="tertiary" onClick={()=>onChange([])}>Restore columns</Button>:null}
 </s-stack>;
}
export function SelectionActions({count,onClear,children}){
 if(!count)return null;
 return <s-box background="subdued" padding="small" borderRadius="base"><s-stack direction="inline" gap="small" alignItems="center">
  <s-text type="strong">{count} selected</s-text>{children}<Button variant="tertiary" onClick={onClear}>Clear selection</Button>
 </s-stack></s-box>;
}
export function Metric({label,value,detail,href=''}){
 return <s-section accessibilityLabel={label}><s-stack gap="small">
  {href?<s-link href={href}>{label}</s-link>:<s-text type="strong">{label}</s-text>}
  <s-heading fontSize="large-300" accessibilityRole="presentation">{value}</s-heading>
  {detail?<s-text color="subdued">{detail}</s-text>:null}
 </s-stack></s-section>;
}
export function useReadList(load,key){
 const initial=()=>{const x=readCache.peek(key);return {key,data:x?.value??null,loading:!x?.fresh,error:''};};
 const [snapshot,setSnapshot]=useState(initial),[revision,setRevision]=useState(0);
 const force=useRef(false);
 useEffect(()=>{let alive=true;const cached=readCache.peek(key),must=force.current;force.current=false;
  if(cached?.fresh&&!must){setSnapshot({key,data:cached.value,loading:false,error:''});return;}
  const endLoading=hostLoading.begin();
  setSnapshot(old=>({key,data:old.key===key?old.data??cached?.value??null:cached?.value??null,loading:true,error:''}));
  readCache.read(key,load,{force:must}).then(data=>{if(alive)setSnapshot({key,data,loading:false,error:''});}).catch(e=>{if(alive)setSnapshot(old=>({key,data:old.key===key?old.data:null,loading:false,error:e?.message||'Unable to load records.'}));}).finally(endLoading);
  return()=>{alive=false;endLoading();};
 },[key,revision]);
 return {...(snapshot.key===key?snapshot:initial()),reload:()=>{force.current=true;setRevision(v=>v+1);}};
}
// Cursor pages are read on demand. Reopening a list within the same extension session
// reuses its first page without blocking the screen on reference data.
export function usePagedList(load,key){
 const task=useTask(),first=useReadList(()=>load(null),key+':first');
 const [extra,setExtra]=useState({key:null,pages:[]});
 const pages=extra.key===key?extra.pages:[];
 const data=first.data;
 const all=[...(data?.nodes||[]),...pages.flatMap(p=>p.nodes||[])];
 const seen=new Set(),rows=all.filter(r=>{const id=r.id||r.reference;if(seen.has(id))return false;seen.add(id);return true;});
 const last=pages.at(-1)||data,page=last?.pageInfo||null;
 useEffect(()=>{if(first.loading||!page?.hasNextPage||!page.endCursor||data?.warning)return;const cursor=page.endCursor;const timer=setTimeout(()=>{cachedRead(key+':'+cursor,()=>load(cursor)).catch(()=>{});},250);return()=>clearTimeout(timer);},[key,first.loading,page?.endCursor,page?.hasNextPage]);
 const more=async()=>{if(first.loading||task.busy||!page?.hasNextPage)return false;let count=0;const ok=await task.run(async()=>{const p=await cachedRead(key+':'+page.endCursor,()=>load(page.endCursor));count=p.nodes?.length||0;setExtra(old=>({key,pages:[...(old.key===key?old.pages:[]),p]}));});return ok&&count>0;};
 const reload=()=>{readCache.invalidate();setExtra({key,pages:[]});first.reload();};
 return {rows,page,more,reload,loading:first.loading||task.busy,loaded:!!data,error:first.error||task.error,pages:[...(data?[data]:[]),...pages]};
}

export function ResourceMenu({id,label='More actions',items,slot}){return <><Button slot={slot} commandFor={id}>{label}</Button><s-menu id={id} accessibilityLabel={label}>{items.filter(Boolean).map((item,i)=><s-button key={i} href={item.href} onClick={item.onClick} tone={item.tone} disabled={item.disabled}>{item.label}</s-button>)}</s-menu></>;}

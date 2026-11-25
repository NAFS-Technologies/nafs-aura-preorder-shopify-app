import {useState,useEffect,useRef} from 'preact/hooks';
import {formatDate,pageSlice} from './presentation.mjs';
export {formatDate};
export const Field=({label,value,onChange,details,required=false,name,disabled=false})=><s-text-field label={label} name={name||label} value={String(value??'')} details={details} required={required} disabled={disabled} onInput={e=>onChange(e.currentTarget.value)}/>;
export const NumberField=({label,value,onChange,details,min=0,max,required=false,step=1,name,compact=false})=><s-number-field label={label} labelAccessibilityVisibility={compact?'exclusive':'visible'} name={name||label} value={String(value??'')} details={details} min={min} max={max} step={step} required={required} onInput={e=>onChange(e.currentTarget.value)}/>;
export const Area=({label,value,onChange,details,required=false,name})=><s-text-area label={label} name={name||label} value={String(value??'')} details={details} required={required} onInput={e=>onChange(e.currentTarget.value)}/>;
export const Select=({label,value,onChange,options,name,details,compact=false})=><s-select label={label} labelAccessibilityVisibility={compact?'exclusive':'visible'} name={name||label} value={value} details={details} onChange={e=>onChange(e.currentTarget.value)}>{options.map(o=>{const x=typeof o==='string'?{value:o,label:o}:o;return <s-option key={x.value} value={x.value} selected={value===x.value}>{x.label}</s-option>;})}</s-select>;
export const Check=({label,checked,onChange,details,name,compact=false,indeterminate=false,disabled=false})=><s-checkbox label={label} labelAccessibilityVisibility={compact?'exclusive':'visible'} indeterminate={indeterminate} disabled={disabled} name={name||label} checked={checked} details={details} onChange={e=>onChange(e.currentTarget.checked)}/>;
export const Button=({children,primary=false,busy=false,disabled=false,slot,href,onClick,tone,variant,type='button',commandFor,command,icon,accessibilityLabel})=><s-button icon={icon} accessibilityLabel={accessibilityLabel} type={type} slot={slot} href={href} variant={variant||(primary?'primary':'secondary')} tone={tone} loading={busy} disabled={busy||disabled} onClick={onClick} commandFor={commandFor} command={command}>{children}</s-button>;
export const Badge=({status})=><s-badge tone={['Open','Confirmed','Completed','Synced','Exported','Received','Connected','Ready for manual handoff'].includes(status)?'success':['Awaiting review','Awaiting deposit','Payment review','Expiry review','Review required','Scheduled','Pending','Cancelled request','Needs setup','Cancellation requested','Partially received','Needs attention'].includes(status)?'attention':'neutral'}>{status}</s-badge>;
export const Row=({label,children})=><s-stack direction="inline" justifyContent="space-between" gap="base"><s-text color="subdued">{label}</s-text><s-text>{children}</s-text></s-stack>;
export const ErrorBanner=({error})=>error?<s-banner tone="critical">{error}</s-banner>:null;
export const Empty=({title,description,children})=><s-box padding="large"><s-stack gap="base" alignItems="center"><s-heading>{title}</s-heading>{description?<s-paragraph>{description}</s-paragraph>:null}{children}</s-stack></s-box>;
export const Loading=()=> <s-box padding="large"><s-stack direction="inline" gap="small" alignItems="center"><s-spinner accessibilityLabel="Loading"/><s-text color="subdued">Loading…</s-text></s-stack></s-box>;
export function useTask(){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');const lock=useRef(false);
 const run=async(fn,{propagate=false}={})=>{if(lock.current){if(propagate)throw Error('Another operation is in progress.');return false;}lock.current=true;setBusy(true);setError('');try{await fn();return true;}catch(e){setError(e?.message||'Shopify could not complete this action. Refresh before retrying.');if(propagate)throw e;return false;}finally{lock.current=false;setBusy(false);}};
 return {busy,error,run,setError};
}
export const toast=message=>{try{shopify.toast?.show?.(message);}catch{}};
export function submitForm(e,task,fn){e?.preventDefault?.();const p=task.run(fn,{propagate:true});e?.waitUntil?.(p);return p;}
export function useResource(load,key){
 const [snapshot,setSnapshot]=useState({key:null,data:null,loading:true,error:''}),[revision,setRevision]=useState(0);
 const activeKey=String(key)+'|'+revision;
 useEffect(()=>{let alive=true;setSnapshot({key:activeKey,data:null,loading:true,error:''});Promise.resolve().then(load).then(data=>{if(alive)setSnapshot({key:activeKey,data,loading:false,error:''});}).catch(e=>{if(alive)setSnapshot({key:activeKey,data:null,loading:false,error:e?.message||'Unable to load this resource.'});});return()=>{alive=false;};},[activeKey]);
 const state=snapshot.key===activeKey?snapshot:{data:null,loading:true,error:''};
 return {...state,reload:()=>setRevision(x=>x+1),setData:data=>setSnapshot({key:activeKey,data,loading:false,error:''})};
}
export function Table({columns,rows,filters,busy=false,pagination,empty,emptyDescription,emptyAction}){
 const headers=columns.map((c,i)=>typeof c==='string'?{label:c,listSlot:i===0?'primary':i===1?'secondary':'labeled'}:c);
 return <s-section padding="none"><s-table loading={busy} paginate={!!pagination} hasNextPage={pagination?.hasNext||false} hasPreviousPage={pagination?.hasPrevious||false} onNextpage={pagination?.next} onPreviouspage={pagination?.previous}>
 {filters?<s-box slot="filters" padding="base">{filters}</s-box>:null}
 <s-table-header-row>{headers.map((h,i)=><s-table-header key={i} listSlot={h.listSlot||'labeled'} format={h.format}>{h.content??h.label}</s-table-header>)}</s-table-header-row><s-table-body>{rows.map((r,i)=><s-table-row key={r.key||i}>{r.cells.map((v,j)=><s-table-cell key={j}>{v}</s-table-cell>)}</s-table-row>)}</s-table-body>
 </s-table>{!rows.length&&!busy?<Empty title={empty||'No results'} description={emptyDescription}>{emptyAction}</Empty>:null}</s-section>;
}
export function LocalTable({columns,rows,filters,busy,empty,emptyDescription,emptyAction,resetKey=''}){const [page,setPage]=useState(0);useEffect(()=>setPage(0),[resetKey]);const p=pageSlice(rows,page);return <Table columns={columns} rows={p.rows} filters={filters} busy={busy} empty={empty} emptyDescription={emptyDescription} emptyAction={emptyAction} pagination={rows.length>25?{hasNext:p.hasNext,hasPrevious:p.hasPrevious,next:()=>setPage(p.index+1),previous:()=>setPage(p.index-1)}:null}/>;}
export function NavRows({items}){return <s-stack gap="none">{items.map((v,i)=><s-box key={v.href}>{i?<s-divider/>:null}<s-clickable href={v.href} padding="base"><s-stack direction="inline" alignItems="center" justifyContent="space-between" gap="base"><s-stack gap="small"><s-text type="strong">{v.title}</s-text><s-text color="subdued">{v.description}</s-text></s-stack><s-icon type="chevron-right" accessibilityLabel="Open"/></s-stack></s-clickable></s-box>)}</s-stack>;}

export const Search=({label,placeholder,value,onChange,disabled=false})=><s-search-field label={label} labelAccessibilityVisibility="exclusive" placeholder={placeholder||label} value={value} disabled={disabled} onInput={e=>onChange(e.currentTarget.value)}/>;
export function ViewGroup({value,options,onChange,label='Views'}){
 return <s-button-group gap="none" accessibilityLabel={label}>{options.map(o=>{const x=typeof o==='string'?{value:o,label:o}:o;return <Button key={x.value} variant={value===x.value?'primary':'secondary'} onClick={()=>onChange(x.value)} accessibilityLabel={x.label+(value===x.value?', selected':'')}>{x.label}</Button>;})}</s-button-group>;
}
export function FilterChips({items,clear}){return items.length?<s-stack direction="inline" gap="small" alignItems="center">{items.map(i=><s-clickable-chip key={i.key} removable accessibilityLabel={'Remove '+i.label+' filter'} onRemove={i.remove}>{i.label}</s-clickable-chip>)}<Button variant="tertiary" onClick={clear}>Clear all</Button></s-stack>:null;}
export function useReadList(load,key){
 const [snapshot,setSnapshot]=useState({key:null,data:null,loading:true,error:''}),[revision,setRevision]=useState(0);
 useEffect(()=>{let alive=true;setSnapshot(old=>({key,data:old.key===key?old.data:null,loading:true,error:''}));Promise.resolve().then(load).then(data=>{if(alive)setSnapshot({key,data,loading:false,error:''});}).catch(e=>{if(alive)setSnapshot(old=>({key,data:old.key===key?old.data:null,loading:false,error:e?.message||'Unable to load records.'}));});return()=>{alive=false;};},[key,revision]);
 return {...(snapshot.key===key?snapshot:{data:null,loading:true,error:''}),reload:()=>setRevision(v=>v+1)};
}

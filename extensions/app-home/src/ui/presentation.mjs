export const shortId=id=>String(id||'').split('/').pop();
export const formatDate=iso=>iso?new Date(iso).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'—';
export function formatCalendarDate(iso){
 if(!iso)return '—';
 const date=new Date(iso+'T00:00:00Z');
 return Number.isNaN(date.getTime())?iso:date.toLocaleDateString(undefined,{dateStyle:'medium',timeZone:'UTC'});
}
export const normalized=v=>String(v||'').trim().toLowerCase();
export const matchAny=(values,q)=>!normalized(q)||values.some(v=>normalized(v).includes(normalized(q)));
export function pageSlice(rows,page,size=25){const last=Math.max(0,Math.ceil(rows.length/size)-1),index=Math.max(0,Math.min(last,page));return {rows:rows.slice(index*size,(index+1)*size),index,hasNext:index<last,hasPrevious:index>0};}
export const dateInRange=(iso,from,to)=>{const d=new Date(iso);if(!iso||!Number.isFinite(d.getTime()))return false;const day=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');return (!from||day>=from)&&(!to||day<=to);};

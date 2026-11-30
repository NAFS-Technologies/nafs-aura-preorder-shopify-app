import {reportWindow} from '../../../../shared/models/native-report.mjs';

const DAY = 24 * 60 * 60 * 1000;
const utcStart = date => Date.parse(date + 'T00:00:00Z');
const dateAt = (start, offset) => new Date(start + offset * DAY).toISOString().slice(0,10);

// Each comparison interval uses the same offsets in the preceding window.
export function orderActivity(window, current, previous){
 const start = Date.parse(window.start);
 const previousStart = utcStart(window.previous.from);
 const days = Math.round((Date.parse(window.end) - start) / DAY);
 const interval = days <= 14 ? 1 : days <= 98 ? 7 : 28;
 const buckets = Array.from({length:Math.ceil(days / interval)}, (_, index) => {
  const first = index * interval;
  const last = Math.min(first + interval, days) - 1;
  return {
   from:dateAt(start, first),to:dateAt(start, last),
   previousFrom:dateAt(previousStart, first),previousTo:dateAt(previousStart, last),
   count:0,previousCount:0
  };
 });
 const add = (rows, start, field) => {
  for(const row of rows){
   const offset = (utcStart(row.date) - start) / DAY;
   if(offset >= 0 && offset < days) buckets[Math.floor(offset / interval)][field] += row.orders;
  }
 };
 add(current, start, 'count');
 if(previous) add(previous, previousStart, 'previousCount');
 return {interval,buckets};
}

export function activityPreset(days, now = Date.now()){
 return {from:dateAt(now, 1 - days),to:dateAt(now, 0)};
}

export function reportRange(query = {}, now = Date.now()){
 const compare = query.compare === 'previous';
 if(query.from && query.to){
  try{
   const {from,to} = reportWindow(query.from,query.to);
   return {from,to,preset:'custom',compare};
  }catch{}
 }
 const preset = ['7','30','90'].includes(query.period) ? query.period : '30';
 return {...activityPreset(Number(preset),now),preset,compare};
}

export function analyticsHref(path, range){
 const params = new URLSearchParams();
 if(range.preset === 'custom'){
  params.set('from',range.from);
  params.set('to',range.to);
 }else if(range.preset !== '30')params.set('period',range.preset);
 if(range.compare)params.set('compare','previous');
 const query = params.toString();
 return path + (query ? '?' + query : '');
}

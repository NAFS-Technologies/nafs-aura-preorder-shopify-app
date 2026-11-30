const LABELS={received:'Preorder received',processing:'Being sourced',arrived:'Arrived at merchant',reported_delivered:'Merchant reported delivered'};
const stamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const text=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
export function arrivalDate(value){
 if(!value)return '';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T12:00:00Z'))||new Date(value+'T12:00:00Z').toISOString().slice(0,10)!==value)throw Error('Enter a valid expected arrival date.');
 return value;
}
// Explicit projection: private order metadata must never enter this public field.
export function customerSnapshot(entry){
 try{
  const data=typeof entry?.value==='string'?JSON.parse(entry.value):entry;
  if(![1,2].includes(data?.version)||!Object.hasOwn(LABELS,data.status)||!stamp(data.updatedAt))return null;
  const base={version:data.version,status:data.status,updatedAt:data.updatedAt};
  if(data.version===1)return base;
  const originalTerms=stamp(data.originalTerms?.recordedAt)?{recordedAt:data.originalTerms.recordedAt,plans:[...new Set((data.originalTerms.plans||[]).filter(p=>typeof p==='string').map(p=>text(p,160)))].filter(Boolean).slice(0,25)}:null;
  return {...base,expectedArrival:arrivalDate(data.expectedArrival),delayNote:text(data.delayNote,600),message:text(data.message,1200),originalTerms,history:(Array.isArray(data.history)?data.history:[]).filter(h=>Object.hasOwn(LABELS,h?.status)&&stamp(h.at)).slice(-24).map(h=>({status:h.status,at:h.at,message:text(h.message,1200),expectedArrival:arrivalDate(h.expectedArrival),delayNote:text(h.delayNote,600)}))};
 }catch{return null;}
}
export function progressRecord(stage,at=new Date().toISOString(),previous=null){
 const status=({'Pending':'received','Request confirmed':'received','Confirmed':'processing','Arrived':'arrived','Delivered':'reported_delivered'})[stage];
 if(!status||!stamp(at))throw Error('Unsupported customer progress.');
 const prior=customerSnapshot(previous);
 if(prior?.version===2){
  if(Date.parse(at)<Date.parse(prior.updatedAt))throw Error('Customer update is older than the published update.');
  return {...prior,status,updatedAt:at,history:prior.status===status?prior.history:[...prior.history,{status,at,message:'',expectedArrival:prior.expectedArrival,delayNote:prior.delayNote}].slice(-24)};
 }
 return {version:1,status,updatedAt:at};
}
export function customerUpdateRecord(stage,input,previous,plans=[],at=new Date().toISOString()){
 const prior=customerSnapshot(previous),base=progressRecord(stage,at,prior),expectedArrival=arrivalDate(input.expectedArrival||'');
 for(const [key,max] of [['message',1200],['delayNote',600]])if(typeof input[key]!=='string'||input[key].length>max)throw Error('Public message is too long or invalid.');
 const originalTerms=prior?.version===2?prior.originalTerms:{recordedAt:at,plans:[...new Set(plans.filter(p=>typeof p==='string').map(p=>text(p,160)))].filter(Boolean).slice(0,25)};
 const event={status:base.status,at,message:text(input.message,1200),expectedArrival,delayNote:text(input.delayNote,600)};
 const history=prior?.version===2?prior.history:prior?[{status:prior.status,at:prior.updatedAt,message:'',expectedArrival:'',delayNote:''}]:[];
 return {...base,version:2,expectedArrival,delayNote:event.delayNote,message:event.message,originalTerms,history:[...history,event].slice(-24)};
}
export function readCustomerProgress(entry){
 const data=customerSnapshot(entry);
 if(!data)return null;
 return data.version===1?{label:LABELS[data.status],updatedAt:data.updatedAt}:{...data,label:LABELS[data.status],history:data.history.map(h=>({...h,label:LABELS[h.status]}))};
}

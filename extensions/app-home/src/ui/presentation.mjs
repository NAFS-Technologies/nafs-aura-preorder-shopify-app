// Pure presentation helpers. No financial state or Shopify records are modified here.
export const shortId=id=>String(id||"").split("/").pop();
export const formatDate=(v,includeTime=true)=>{const d=new Date(v);return v&&Number.isFinite(d.getTime())?new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Dhaka",day:"numeric",month:"short",year:"numeric",...(includeTime?{hour:"2-digit",minute:"2-digit",hourCycle:"h23"}:{})}).format(d):"—";};
export const displayReference=ref=>/^AA-PO-[A-F0-9]{24}$/.test(ref||"")?"PO-"+ref.slice(-8):String(ref||"—");
export const localSchedule=iso=>{const d=new Date(iso);if(!iso||!Number.isFinite(d.getTime()))return {date:"",time:"09:00"};const v=new Date(d.getTime()+21600000).toISOString();return {date:v.slice(0,10),time:v.slice(11,19)};};
export function toSchedule(date,time){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||"")||!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time||""))throw Error("Choose a valid date and enter time as HH:mm (Bangladesh time).");
  const full=time.length===5?time+":00":time, d=new Date(date+"T"+full+"+06:00");
  if(!Number.isFinite(d.getTime())||localSchedule(d.toISOString()).date!==date)throw Error("Choose a valid calendar date.");
  return d.toISOString();
}
export function campaignState(c,now=Date.now()){
 if(c.state==="draft")return "Draft";
 if(c.state==="closed"||Date.parse(c.closes_at)<=now)return "Closed";
 if(c.state==="active"&&Date.parse(c.opens_at)>now)return "Scheduled";
 if(c.state==="active"&&Date.parse(c.opens_at)<=now&&now<Date.parse(c.closes_at))return "Open";
 return "Review required";
}
export function actionFor(d,r,status){
 if(d.order||d.status==="COMPLETED"||r.status==="payment_setup")return "integrity";
 if(status==="Payment review"||status==="Expiry review")return "payment";
 if(r.status==="review")return r.customerCancellationRequestedAt?"close":"approve";
 if(r.status==="awaiting_deposit")return "payment";
 if(r.status==="confirmed")return "procurement";
 return null;
}
export const normalized=v=>String(v||"").trim().toLowerCase();
export const matchAny=(values,q)=>!normalized(q)||values.some(v=>normalized(v).includes(normalized(q)));
export function pageSlice(rows,page,size=25){const last=Math.max(0,Math.ceil(rows.length/size)-1),index=Math.max(0,Math.min(last,page));return {rows:rows.slice(index*size,(index+1)*size),index,hasNext:index<last,hasPrevious:index>0};}

export const CLOSED_REQUESTS=['Cancelled','Expired','Completed'];
export const ATTENTION_REQUESTS=['Payment review','Expiry review','Review required'];
export function matchesRequestStatus(status,filter,r){
  if(filter==='All')return true;
  if(filter==='Needs attention')return ATTENTION_REQUESTS.includes(status)||!!r.customerCancellationRequestedAt&&!CLOSED_REQUESTS.includes(status);
  return status===filter;
}
export function paymentDisplay(r,status){
  const recorded=(r.receivedCents||0)-(r.refundedCents||0);
  if(ATTENTION_REQUESTS.includes(status))return {label:'Review payment',cents:null,detail:recorded?'Receipt recorded; reconcile':'Verification required'};
  if(status==='Cancelled'||status==='Expired')return {label:recorded?'Recorded net receipts':'Closed',cents:recorded||null,detail:'No new payment request'};
  if(status==='Confirmed'||status==='Completed')return {label:'Net received',cents:recorded,detail:null};
  if(status==='Awaiting review')return {label:'Proposed deposit',cents:r.depositCents,detail:'Not yet due'};
  if(status==='Awaiting deposit')return {label:'Deposit due',cents:Math.max(0,r.depositCents-recorded),detail:r.customerCancellationRequestedAt?'Cancellation requested':null};
  return {label:'Review payment',cents:null,detail:null};
}
export function deadlineDisplay(r,status,now=Date.now()){
  if(CLOSED_REQUESTS.includes(status)||status==='Confirmed'||status==='Awaiting review'||!r.deadline||!Number.isFinite(Date.parse(r.deadline)))return null;
  const hours=(Date.parse(r.deadline)-now)/3600000;
  return {date:formatDate(r.deadline),detail:hours<=0?'Deadline passed':hours<1?'Due in less than 1 hour':'Due in '+Math.ceil(hours)+'h',overdue:hours<=0};
}
export function productConfigured(v){const state=normalized(v.fulfillment?.value||v.product?.fulfillment?.value).replace(/[_ ]/g,'-');return !!(v.campaign?.value&&v.campaign.value!=='none')||['pre-order','preorder'].includes(state);}
export function productStatus(v,c,eligible,now=Date.now()){
  if(!productConfigured(v))return 'Not configured';
  if(!eligible||!v.campaign?.value||v.campaign.value==='none'||!c)return 'Needs setup';
  const status=campaignState(c,now);
  if(status!=='Open')return status;
  if(c.visibility==='private')return 'Staff only';
  return 'Open';
}
export function campaignName(handle,campaigns){return campaigns.find(c=>c.handle===handle)?.name||handle||'—';}
export function dhakaDay(iso){const d=new Date(iso);return iso&&Number.isFinite(d.getTime())?new Date(d.getTime()+21600000).toISOString().slice(0,10):'';}
export const dateInRange=(iso,from,to)=>{const day=dhakaDay(iso);return !!day&&(!from||day>=from)&&(!to||day<=to);};

// Supplier quantities are distinct from Shopify fulfillment and financial settlement.
export function procurementQuantities(r){return r.items.reduce((t,l)=>{const required=Math.max(0,l.quantity-(l.cancelledQuantity||0)),ordered=l.orderedQuantity||0,received=l.receivedQuantity||0;return {required:t.required+required,toOrder:t.toOrder+Math.max(0,required-ordered),toReceive:t.toReceive+Math.max(0,ordered-received),received:t.received+received};},{required:0,toOrder:0,toReceive:0,received:0});}

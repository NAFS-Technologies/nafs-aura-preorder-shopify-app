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

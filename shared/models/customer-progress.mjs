const LABELS={received:'Preorder received',processing:'Being sourced',arrived:'Arrived at merchant',reported_delivered:'Merchant reported delivered'};
export function progressRecord(stage,at=new Date().toISOString()){
 const status=({'Pending':'received','Request confirmed':'received','Confirmed':'processing','Arrived':'arrived','Delivered':'reported_delivered'})[stage];
 if(!status)throw Error('Unsupported customer progress.');
 return {version:1,status,updatedAt:at};
}
export function readCustomerProgress(entry){
 try{const data=JSON.parse(entry?.value||'null');if(data?.version!==1||!Object.hasOwn(LABELS,data.status)||!Number.isFinite(Date.parse(data.updatedAt)))return null;return {label:LABELS[data.status],updatedAt:data.updatedAt};}catch{return null;}
}

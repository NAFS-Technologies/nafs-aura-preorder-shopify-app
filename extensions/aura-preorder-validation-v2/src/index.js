export function classify(input){
 const lines=input.cart?.lines||[],marked=lines.filter(l=>l.merchandise?.product?.hasAnyTag||l.merchandise?.product?.rule?.jsonValue?.version===2);
 if(!marked.length)return {preorder:false};
 if(marked.length!==lines.length)return {preorder:true,error:"Preorder and ready-stock products must be checked out separately."};
 if(input.cart.cost?.totalAmount?.currencyCode!=="BDT")return {preorder:true,error:"Preorders require BDT checkout."};
 const day=input.shop?.localTime?.date,first=marked[0].merchandise.product.rule?.jsonValue;
 if(!day||!first||first.version!==2||!Number.isInteger(first.rate)||first.rate<1||first.rate>99||![7,15,30,45,60,90].includes(first.dueInDays))return {preorder:true,error:"Preorder payment rules are unavailable."};
 for(const l of marked){
  const product=l.merchandise.product,r=product.rule?.jsonValue;
  if(!product.hasAnyTag||!r||r.version!==2||r.enabled!==true||!r.opens||!r.closes||day<r.opens||day>r.closes)return {preorder:true,error:"One or more preorder products are no longer available."};
  if(r.rate!==first.rate||r.dueInDays!==first.dueInDays)return {preorder:true,error:"Products with different advance terms must be checked out separately."};
  if(l.marker?.value!=="1"||l.rate?.value!==String(r.rate))return {preorder:true,error:"Preorder payment terms changed. Remove the item and add it again."};
  if(!Number.isInteger(l.quantity)||l.quantity<1||l.quantity>10)return {preorder:true,error:"Choose up to 10 units of each preorder variant."};
 }
 return {preorder:true,rate:first.rate,dueInDays:first.dueInDays};
}

export function cartValidationsGenerateRun(input){const x=classify(input);if(!x.preorder)return {operations:[]};const cfg=input.validation?.config?.jsonValue;const message=x.error||(cfg?.version!==2||cfg.ready!==true?"Preorder checkout is temporarily unavailable.":null);return {operations:message?[{validationAdd:{errors:[{message,target:"$.cart"}]}}]:[]};}

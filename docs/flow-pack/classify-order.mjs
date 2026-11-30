// Shopify Flow Run code: synchronous ECMA2020. Register the product metafield alias first.
export default function main(input) {
 const order=input.order;
 if(!order||!Array.isArray(order.lineItems))throw Error('Order lines were not supplied.');
 if(order.cancelledAt)return {nativeOrder:false,manualOrder:false,mixed:false,needsReview:false,classification:'Cancelled'};
 let native=0,manual=0,ordinary=0,unknown=0;
 for(const line of order.lineItems){
  if((line.currentQuantity??line.quantity)===0)continue;
  if(!Number.isSafeInteger(line.currentQuantity??line.quantity)||(line.currentQuantity??line.quantity)<0)throw Error('Line quantity needs review.');
  const dedicated=line.product?.tags?.includes('aura-preorder-v2');
  if(dedicated&&/^gid:\/\/shopify\/SellingPlan\/\d+$/.test(line.sellingPlan?.sellingPlanId||'')&&/^Aura Preorder · ([1-9]\d?)% advance$/.test(line.sellingPlan?.name||'')){native++;continue;}
  if(!dedicated){if(!line.product&&/^Aura Preorder · /.test(line.sellingPlan?.name||''))unknown++;else ordinary++;continue;}
  let config;try{config=JSON.parse(line.product?.auraPreorderV2?.value||'null');}catch{}
  if(config?.version===2&&config.paymentMode==='manual'&&!line.sellingPlan)manual++;else unknown++;
 }
 const mixed=!!((native+manual)&&ordinary||native&&manual||unknown&&(native+manual));
 const needsReview=!!(unknown||mixed||order.test);
 return {nativeOrder:native>0,manualOrder:manual>0,mixed,needsReview,
  classification:needsReview?'Review required':native?'Native preorder':manual?'Manual preorder':'Ordinary order'};
}

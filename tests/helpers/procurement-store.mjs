export const money=amount=>({shopMoney:{amount:String(amount),currencyCode:'BDT'}});
export const purchaseId='a'.repeat(32),supplierId='b'.repeat(32),variantId='gid://shopify/ProductVariant/1';
export const nativeOrder=(id='1',patch={})=>({id:'gid://shopify/Order/'+id,name:'#100'+id,createdAt:'2026-11-26T00:00:00Z',tags:['aura-preorder-order-v2'],test:false,cancelledAt:null,displayFinancialStatus:'PARTIALLY_PAID',paymentTerms:{id:'gid://shopify/PaymentTerms/1'},totalPriceSet:money('100.00'),currentTotalPriceSet:money('100.00'),netPaymentSet:money('50.00'),totalOutstandingSet:money('50.00'),lineItems:{nodes:[{id:'gid://shopify/LineItem/'+id,title:'Dress',sku:'D-1',quantity:2,currentQuantity:2,product:{id:'gid://shopify/Product/1',tags:['aura-preorder-v2']},variant:{id:variantId},sellingPlan:{sellingPlanId:'gid://shopify/SellingPlan/1',name:'Aura Preorder · 50% advance'},originalUnitPriceSet:money('50.00'),discountedTotalSet:money('100.00')}],pageInfo:{hasNextPage:false}},...patch});
export function procurementStore(initial={}){
 const values=new Map(Object.entries(initial).map(([key,value])=>[key,{value:JSON.stringify(value),compareDigest:'seed:'+key}]));
 const orders=new Map();let writes=0;
 const api=async(query,variables={})=>{
  if(query.includes('query NativePreorder('))return {order:orders.get(variables.id),shop:{plan:{partnerDevelopment:false}}};
  if(query.startsWith('query PrivateState')){
   const fields=[...query.matchAll(/f(\d+):metafield\(namespace:"[^"]+",key:"([^"]+)"/g)];
   return {currentAppInstallation:{id:'gid://shopify/AppInstallation/1',...Object.fromEntries(fields.map(([,index,key])=>['f'+index,values.get(key)||null]))}};
  }
  if(query.startsWith('query PurchaseOrderRecords'))return {currentAppInstallation:{metafields:{nodes:[...values].map(([key,v])=>({key,value:v.value})),pageInfo:{hasNextPage:false}}}};
  if(!query.startsWith('mutation Atomic'))throw Error('Unexpected query: '+query);
  for(const field of variables.input){
   const old=field.ownerId.includes('/Order/')?orders.get(field.ownerId)?.operations:values.get(field.key);
   if((old?.compareDigest??null)!==field.compareDigest)return {metafieldsSet:{userErrors:[{message:'Compare digest conflict'}]}};
  }
  for(const field of variables.input){
   const next={value:field.value,compareDigest:'write:'+ ++writes};
   if(field.ownerId.includes('/Order/'))orders.get(field.ownerId).operations=next;else values.set(field.key,next);
  }
  return {metafieldsSet:{metafields:[],userErrors:[]}};
 };
 return {api,orders,values,writes:()=>writes,read:key=>JSON.parse(values.get(key)?.value||'null')};
}

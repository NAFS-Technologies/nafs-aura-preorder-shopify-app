import {admin,mutation,toMinor} from './shopify.mjs';
import {readPrivate,privateWrite,atomicWrite} from './storage.mjs';
import {getOrder,ORDER_TAG,getProduct,productConfig,NS,PRODUCT_KEY} from './store-v2.mjs';
import {LOCAL_LEDGER_KEY,LOCAL_ORDER_TAG,localLedger,localProof,ledgerTotals,localFinancials,createLocalLedger,applyLocalEntry,extendLocalDeadline} from './local-ledger.mjs';
import {paymentInProgress,cancellationInProgress,returnInProgress,editInProgress} from './order-action-locks.mjs';
export const LOCAL_SETTINGS_KEY='local_payment_settings_v1';
const defaults={version:1,enabled:false,deadlineHours:24,instructions:'',verifiedAt:null};
export async function localPaymentSettings(api=admin){const p=await readPrivate(api,[LOCAL_SETTINGS_KEY]);return {...defaults,...p.fields[0].value};}
export async function saveLocalPaymentSettings(input,expected,api=admin){
 const p=await readPrivate(api,[LOCAL_SETTINGS_KEY]),old={...defaults,...p.fields[0].value};
 if(JSON.stringify(old)!==JSON.stringify(expected))throw Error('Local payment settings changed. Refresh and try again.');
 const hours=Number(input.deadlineHours),instructions=String(input.instructions||'').trim();
 if(!Number.isInteger(hours)||hours<1||hours>168||instructions.length>1500)throw Error('Use a deadline from 1 to 168 hours and instructions under 1,500 characters.');
 if(input.enabled&&(!instructions||input.confirmed!==true))throw Error('Confirm a real ordinary checkout with the manual method and your payment instructions.');
 const value={version:1,enabled:!!input.enabled,deadlineHours:hours,instructions,verifiedAt:input.enabled?new Date().toISOString():null};
 await atomicWrite(api,[privateWrite(p.owner,p.fields[0],value)]);return value;
}
export async function setProductPaymentMode(id,mode,api=admin){
 if(!['native','manual'].includes(mode))throw Error('Choose a payment mode.');
 const p=await getProduct(id,api),config=productConfig(p);
 if(p.status!=='DRAFT'||config.enabled||p.sellingPlanGroups.pageInfo.hasNextPage||p.sellingPlanGroups.nodes.length)throw Error('Change payment mode only on a draft without selling plans. Existing checkout contracts keep their terms.');
 if(mode==='manual'&&!(await localPaymentSettings(api)).enabled)throw Error('Verify local payment settings first.');
 // Change Shopify purchase-option requirements only while the product is draft.
 mutation(await api('mutation LocalProductMode($product:ProductUpdateInput!){productUpdate(product:$product){product{id status} userErrors{field message}}}',{product:{id,requiresSellingPlan:mode!=='manual'}}),'productUpdate');
 await atomicWrite(api,[{ownerId:id,namespace:NS,key:PRODUCT_KEY,type:'json',value:JSON.stringify({...config,paymentMode:mode}),compareDigest:p.config.compareDigest}]);
}
const ledgerField=(order,value)=>({ownerId:order.id,namespace:'$app',key:LOCAL_LEDGER_KEY,type:'json',value:JSON.stringify(value),compareDigest:order.localLedger?.compareDigest??null});
async function paymentGuard(id,api){
 const suffix=id.split('/').at(-1),keys=['unpaid_cancel_'+suffix,'aura_return_write_'+suffix,'item_edit_'+suffix];
 const [result,p]=await Promise.all([api('query LocalPaymentGuard($id:ID!){order(id:$id){id updatedAt transactionsCount{count precision} transactions(first:50){id kind status manualPaymentGateway amountSet{shopMoney{amount currencyCode}}} paymentAction:metafield(namespace:"$app",key:"preorder_payment_action_v1"){value}}}',{id}),readPrivate(api,keys)]);
 const o=result.order;
 const unsafe=t=>['PENDING','AWAITING_RESPONSE','UNKNOWN'].includes(t.status)&&!(t.status==='PENDING'&&t.kind==='SALE'&&t.manualPaymentGateway===true)||t.status==='SUCCESS'&&(t.kind==='AUTHORIZATION'||['SALE','CAPTURE'].includes(t.kind)&&t.manualPaymentGateway!==true);
 if(!o||o.transactionsCount?.precision!=='EXACT'||o.transactions.length!==o.transactionsCount.count||o.transactions.some(unsafe)||paymentInProgress(o.paymentAction)||cancellationInProgress(p.fields[0].raw)||returnInProgress(p.fields[1].raw)||editInProgress(p.fields[2].raw))throw Error('A payment authorization, provider transaction, cancellation, return, or edit is unresolved. Review it before recording local payments.');
 return o;
}
async function enrollment(id,api){
 if(!/^gid:\/\/shopify\/Order\/\d+$/.test(id))throw Error('Enter a Shopify order ID.');
 const [s,{order,shop}]=await Promise.all([localPaymentSettings(api),api('query EnrollLocalPreorder($id:ID!){shop{plan{partnerDevelopment}} order(id:$id){id name createdAt updatedAt tags cancelledAt test displayFinancialStatus paymentTerms{id} currentTotalPriceSet{shopMoney{amount currencyCode}} netPaymentSet{shopMoney{amount currencyCode}} localLedger:metafield(namespace:"$app",key:"preorder_local_payments_v1"){value compareDigest} lineItems(first:100){nodes{id quantity currentQuantity discountedTotalSet{shopMoney{amount currencyCode}} sellingPlan{name} variant{id} product{id tags config:metafield(namespace:"custom",key:"aura_preorder_v2"){value}}} pageInfo{hasNextPage}}}}',{id})]);
 if(!order)throw Error('The order is unavailable.');order.developmentStore=shop?.plan.partnerDevelopment;
 let ledger,transactions=null;
 if(order.localLedger){
  ledger=localLedger(order);
  if(!localProof({...order,tags:[...order.tags,ORDER_TAG,LOCAL_ORDER_TAG]},ledger))throw Error('The existing local ledger does not match the order.');
 }
 else{
  if(!s.enabled)throw Error('Verify local payment setup first.');
  const guard=await paymentGuard(id,api);if(guard.updatedAt!==order.updatedAt||guard.transactions.some(t=>t.status==='SUCCESS'&&['SALE','CAPTURE'].includes(t.kind)))throw Error('The payment or order changed. Refresh and review it.');
  transactions=guard.transactions;
  const first=order.lineItems.nodes.find(l=>(l.currentQuantity??l.quantity)>0);let config;try{config=JSON.parse(first?.product?.config?.value||'null');}catch{}
  ledger=createLocalLedger(order,{rate:config?.rate,deadlineHours:s.deadlineHours});
 }
 const existing=!!order.localLedger,preview={orderId:id,name:order.name,currency:ledger.currency,orderTotal:ledger.orderTotal,requiredAdvance:ledger.requiredAdvance,rate:ledger.rate,dueAt:ledger.dueAt,existing};
 preview.revision=JSON.stringify([order.updatedAt,order.localLedger?.compareDigest??null,preview,ledger.lineSnapshot,existing?null:[s.enabled,s.deadlineHours,s.instructions,transactions]]);
 return {order,ledger,preview};
}
export async function prepareLocalEnrollment(id,api=admin){return (await enrollment(id,api)).preview;}
export async function enrollLocalOrder(id,input,api=admin){
 if(input?.confirmed!==true||typeof input.revision!=='string')throw Error('Review the proposed terms and confirm the customer agreement first.');
 const {order,ledger,preview}=await enrollment(id,api);
 if(input.revision!==preview.revision)throw Error('The order, payment state or proposed terms changed. Review the enrollment again.');
 if(!preview.existing){
  const note=String(input.note||'').trim();if(note.length<10||note.length>1000)throw Error('Explain the verified customer agreement in 10–1,000 characters.');
  const terms={source:'merchant_confirmed_at_enrollment',confirmedAt:new Date().toISOString(),agreementNote:note};
  await atomicWrite(api,[ledgerField(order,{...ledger,terms})]);
 }
 // Idempotent tag repair after the ledger CAS. Never erase pre-existing tags.
 mutation(await api('mutation TagLocalPreorder($id:ID!,$tags:[String!]!){tagsAdd(id:$id,tags:$tags){userErrors{field message}}}',{id,tags:[ORDER_TAG,LOCAL_ORDER_TAG]}),'tagsAdd');return id;
}
async function editableOrder(id,revision,api,retry){
 const order=await getOrder(id,api),ledger=localLedger(order);
 // A response lost after the atomic write can confirm the exact saved operation
 // without creating a new receipt or requiring the old ledger revision.
 if(retry&&ledger?.entries.some(entry=>entry.id===retry.id)&&applyLocalEntry(ledger,retry)===ledger)return {order,ledger,alreadyRecorded:true};
 const state=localFinancials(order,{allowDevelopmentTest:true}),guard=await paymentGuard(id,api);
 if(!ledger||ledger.revision!==revision||!localProof(order)||state.review||order.cancelledAt||guard.updatedAt!==order.updatedAt)throw Error('The order or local ledger changed. Refresh before continuing.');
 return {order,ledger,guard};
}
async function referenceKey(method,reference){
 const bytes=new TextEncoder().encode(method+'\0'+reference),digest=await crypto.subtle.digest('SHA-256',bytes);
 return 'local_ref_'+Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,48);
}
export async function recordLocalPayment(id,revision,input,api=admin){
 const {order,ledger,alreadyRecorded}=await editableOrder(id,revision,api,input);if(alreadyRecorded)return ledger;
 const next=applyLocalEntry(ledger,input);
 if(next===ledger)return ledger;
 const entry=next.entries.at(-1),key=await referenceKey(entry.method,entry.reference),p=await readPrivate(api,[key]),previous=p.fields[0].value;
 if(previous)throw Error('That transfer reference is already assigned to an order. Check the receipt before recording it again.');
 await atomicWrite(api,[ledgerField(order,next),privateWrite(p.owner,p.fields[0],{version:1,orderId:id,entryId:entry.id,method:entry.method,reference:entry.reference,at:entry.at})]);return next;
}
export async function extendPaymentDeadline(id,revision,dueAt,note,api=admin){const {order,ledger}=await editableOrder(id,revision,api),next=extendLocalDeadline(ledger,dueAt,note);await atomicWrite(api,[ledgerField(order,next)]);return next;}
export async function reconcileLocalPayment(id,revision,confirmed,api=admin){
 if(confirmed!==true)throw Error('Confirm that Shopify’s manual payment represents these same receipts.');
 const order=await getOrder(id,api),ledger=localLedger(order),guard=await paymentGuard(id,api);
 if(!ledger||ledger.revision!==revision||!localProof(order)||guard.updatedAt!==order.updatedAt||order.cancelledAt||order.test&&!order.developmentStore)throw Error('The order changed. Refresh and review it.');
 const total=ledgerTotals(ledger),money=order.netPaymentSet.shopMoney,payments=guard.transactions.filter(t=>t.status==='SUCCESS'&&['SALE','CAPTURE'].includes(t.kind));
 if(total.outstanding!==0||money.currencyCode!==ledger.currency||toMinor(money.amount,ledger.currency)!==total.net||order.displayFinancialStatus!=='PAID'||!payments.length||payments.some(t=>!t.manualPaymentGateway)||guard.transactions.some(t=>t.status==='SUCCESS'&&t.kind==='REFUND'))throw Error('Reconcile only a fully received ledger against the matching fully paid manual Shopify order.');
 const next={...ledger,revision:ledger.revision+1,reconciliation:{at:new Date().toISOString(),transactionIds:payments.map(t=>t.id),amount:total.net}};
 await atomicWrite(api,[ledgerField(order,next)]);return next;
}

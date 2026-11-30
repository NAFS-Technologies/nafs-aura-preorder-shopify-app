import {admin,mutation,toMinor} from './shopify.mjs';
import {getOrder,orderProof} from './store-v2.mjs';
import {operationsState} from './operations.mjs';
import {atomicWrite,privateWrite,readPrivate} from './storage.mjs';
import {t} from './i18n.mjs';
import {paymentInProgress,cancellationInProgress,returnInProgress} from './order-action-locks.mjs';

const editLines='{nodes{id title variantTitle sku quantity editableQuantity restockable restocking variant{id}} pageInfo{hasNextPage}}';
const fields='id committed originalOrder{id updatedAt} lineItems(first:100)'+editLines+' addedLineItems(first:25)'+editLines+' stagedChanges(first:100){nodes{__typename} pageInfo{hasNextPage}} totalPriceSet{presentmentMoney{amount currencyCode}} totalOutstandingSet{presentmentMoney{amount currencyCode}}';
export const editBegin='mutation AuraEditBegin($id:ID!){orderEditBegin(id:$id){calculatedOrder{'+fields+'} userErrors{message}}}';
export const editDetails='query AuraEditDetails($id:ID!){node(id:$id){... on CalculatedOrder{'+fields+'}}}';
export const editQuantity='mutation AuraEditQuantity($id:ID!,$line:ID!,$quantity:Int!,$restock:Boolean!){orderEditSetQuantity(id:$id,lineItemId:$line,quantity:$quantity,restock:$restock){calculatedLineItem{id quantity} userErrors{message}}}';
export const editAdd='mutation AuraEditAddVariant($id:ID!,$variant:ID!,$quantity:Int!){orderEditAddVariant(id:$id,variantId:$variant,quantity:$quantity){calculatedLineItem{id quantity variant{id}} userErrors{message}}}';
export const editCommit='mutation AuraEditCommit($id:ID!,$notify:Boolean!,$note:String){orderEditCommit(id:$id,notifyCustomer:$notify,staffNote:$note){order{id} userErrors{message}}}';
const variantFields='id title sku product{title status requiresSellingPlan}';
export const findEditVariants='query AuraFindEditVariants($query:String!){productVariants(first:25,query:$query){nodes{'+variantFields+'}}}';
export const verifyEditVariant='query AuraVerifyEditVariant($id:ID!){productVariant(id:$id){'+variantFields+'}}';

const canAdd=variant=>variant?.product?.status==='ACTIVE'&&!variant.product.requiresSellingPlan;
export async function getEditVariants(term,api=admin){
 if(term.trim().length<2)return [];
 const {productVariants}=await api(findEditVariants,{query:'product_status:ACTIVE '+JSON.stringify(term.trim().slice(0,120))});
 return productVariants.nodes.filter(canAdd).map(({id,title,sku,product})=>({value:id,label:[product.title,title,sku].filter(Boolean).join(' · ')}));
}

async function editOrder(id,api){
 const order=await getOrder(id,api,{editing:true});
 if(order.test||order.cancelledAt||order.closedAt||orderProof(order).mixed||paymentInProgress(order.paymentAction)||!order.merchantEditable)throw Error(order.merchantEditableErrors?.join(' · ')||t('edits.unavailable'));
 const ops=operationsState(order);
 if(ops.receipts.length)throw Error(t('edits.receipts'));
 return order;
}
function revision(order){
 return JSON.stringify([order.updatedAt,order.operations?.compareDigest]);
}
function validateSession(draft,order){
 if(draft?.originalOrder?.id!==order.id||draft.committed||draft.originalOrder.updatedAt!==order.updatedAt||draft.addedLineItems?.pageInfo?.hasNextPage||
  draft.lineItems?.pageInfo?.hasNextPage!==false||draft.stagedChanges?.pageInfo?.hasNextPage!==false)throw Error(t('edits.stale'));
 return draft;
}
function readSession(id,api){
 return api(editDetails,{id}).then(({node})=>node);
}
function money(bag,currency){
 const value=bag?.presentmentMoney;
 if(!value||value.currencyCode!==currency)throw Error(t('edits.currency'));
 return toMinor(value.amount,currency);
}
function preview(draft,currency){
 return {
  id:draft.id,
  currency,
  total:money(draft.totalPriceSet,currency),
  outstanding:money(draft.totalOutstandingSet,currency),
  items:[...draft.lineItems.nodes,...(draft.addedLineItems?.nodes||[])].map(({id,title,variantTitle,quantity,restocking})=>({id,title,variantTitle,quantity,restocking})),
  changes:draft.stagedChanges.nodes.map(change=>change.__typename),
 };
}

export async function beginItemEdit(id,api=admin){
 const order=await editOrder(id,api);
 const {calculatedOrder}=mutation(await api(editBegin,{id}),'orderEditBegin');
 const draft=validateSession(calculatedOrder,order);
 if(draft.stagedChanges.nodes.length)throw Error(t('edits.stale'));
 return {id:draft.id,revision:revision(order),items:draft.lineItems.nodes,currency:order.presentmentCurrencyCode};
}

export async function previewItemEdit(id,session,quantities,restock,api=admin,addition=null){
 const order=await editOrder(id,api);
 if(revision(order)!==session.revision)throw Error(t('edits.stale'));
 const draft=validateSession(await readSession(session.id,api),order);
 if(draft.stagedChanges.nodes.length)throw Error(t('edits.stale'));
 const lines=draft.lineItems.nodes;
 const changes=lines.filter(line=>Object.hasOwn(quantities,line.id)&&Number(quantities[line.id])!==line.quantity);
 if((!changes.length&&!addition)||changes.some(line=>{
  const raw=String(quantities[line.id]),quantity=Number(raw);
  return !/^\d+$/.test(raw)||quantity>2147483647||line.editableQuantity<=0||quantity<line.quantity-line.editableQuantity;
 }))throw Error(t('edits.quantity'));
 if(!lines.some(line=>Number(quantities[line.id]??line.quantity)>0))throw Error(t('edits.lastItem'));
 let newQuantity;
 if(addition){
  const {productVariant}=await api(verifyEditVariant,{id:addition.id});
  newQuantity=Number(addition.quantity);
  if(!canAdd(productVariant)||productVariant.id!==addition.id||lines.some(line=>line.variant?.id===addition.id)||
   !/^\d+$/.test(String(addition.quantity))||newQuantity<1||newQuantity>2147483647)throw Error(t('edits.variantInvalid'));
 }
 for(const line of changes){
  const quantity=Number(quantities[line.id]);
  const result=mutation(await api(editQuantity,{
   id:session.id,line:line.id,quantity,restock:restock===true&&line.restockable&&quantity<line.quantity,
  }),'orderEditSetQuantity');
  if(result.calculatedLineItem?.id!==line.id||result.calculatedLineItem.quantity!==quantity)throw Error(t('edits.stale'));
 }
 if(addition){
  const result=mutation(await api(editAdd,{id:session.id,variant:addition.id,quantity:newQuantity}),'orderEditAddVariant');
  if(result.calculatedLineItem?.variant?.id!==addition.id||result.calculatedLineItem.quantity!==newQuantity)throw Error(t('edits.stale'));
 }
 return preview(validateSession(await readSession(session.id,api),order),order.presentmentCurrencyCode);
}

export async function saveItemEdit(id,session,expected,{notify=false,note=''}={},api=admin){
 const suffix=id.split('/').at(-1),key='item_edit_'+suffix,cancelKey='unpaid_cancel_'+suffix,returnKey='aura_return_write_'+suffix;
 const {owner,fields:[field,cancellation,returnWrite]}=await readPrivate(api,[key,cancelKey,returnKey]);
 const conflict=(c,r)=>cancellationInProgress(c.raw)||returnInProgress(r.raw);
 if(conflict(cancellation,returnWrite))throw Error(t('edits.stale'));
 if(field.value?.pending&&!(await readSession(field.value.session,api))?.committed)throw Error(t('edits.unconfirmed'));
 const order=await editOrder(id,api);
 const fresh=preview(validateSession(await readSession(session.id,api),order),order.presentmentCurrencyCode);
 if(revision(order)!==session.revision||!fresh.changes.length||JSON.stringify(fresh)!==JSON.stringify(expected))throw Error(t('edits.stale'));
 const record={session:session.id,pending:true};
 const reservation=await atomicWrite(api,[privateWrite(owner,field,record)]);
 const compareDigest=reservation.metafields?.[0]?.compareDigest;
 if(!compareDigest)throw Error(t('edits.unconfirmed'));
 const release=()=>atomicWrite(api,[privateWrite(owner,{key,raw:{compareDigest}},{...record,pending:false})]);
 let result;
 try{
  const [latest,status]=await Promise.all([editOrder(id,api),readPrivate(api,[cancelKey,returnKey])]);
  if(revision(latest)!==session.revision||conflict(...status.fields))throw Error(t('edits.stale'));
 }catch(error){await release();throw error;}
 try{result=await api(editCommit,{id:session.id,notify:notify===true,note:String(note).trim().slice(0,500)});}
 catch{throw Error(t('edits.unconfirmed'));}
 if(result.orderEditCommit?.userErrors?.length){await release().catch(()=>{});mutation(result,'orderEditCommit');}
 if(mutation(result,'orderEditCommit')?.order?.id!==id)throw Error(t('edits.unconfirmed'));
 if(fresh.items.some(item=>item.quantity>0&&!session.items.some(original=>original.id===item.id))){
  // A one-time item cannot receive a preorder selling plan through order editing.
  mutation(await api('mutation MarkAuraMixedOrder($id:ID!){tagsAdd(id:$id,tags:["aura-preorder-mixed"]){userErrors{message}}}',{id}),'tagsAdd');
 }
 await release().catch(()=>{});
}

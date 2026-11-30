import {useState} from 'preact/hooks';
import {beginItemEdit,getEditVariants,previewItemEdit,saveItemEdit} from '../../../../shared/models/order-edit.mjs';
import {format} from '../../../../shared/models/shopify.mjs';
import {t} from '../ui/i18n.mjs';
import {Button,Check,NumberField,ErrorBanner,Field,Row,Select,toast,useTask} from '../ui/Native.jsx';

const itemLabel=item=>[item.title,item.variantTitle,item.sku].filter(Boolean).join(' · ');

export function OrderEdit({order,reload,disabled,onClose}){
 const task=useTask(),[session,setSession]=useState(null),[quantities,setQuantities]=useState({});
 const [restock,setRestock]=useState(false),[review,setReview]=useState(null),[notify,setNotify]=useState(false),[note,setNote]=useState('');
 const [search,setSearch]=useState(''),[variants,setVariants]=useState([]),[variant,setVariant]=useState(''),[units,setUnits]=useState('1');
 const begin=()=>task.run(async()=>{
  setSession(await beginItemEdit(order.id));
  setQuantities({});setReview(null);
 });
 const quote=async()=>{
  const ok=await task.run(async()=>setReview(await previewItemEdit(order.id,session,quantities,restock,undefined,variant?{id:variant,quantity:units}:null)));
  if(!ok)setSession(null);
 };
 const save=()=>task.run(async()=>{
  await saveItemEdit(order.id,session,review,{notify,note});
  toast('Order items updated');
  onClose();reload();
 });
 const locked=disabled||task.busy;
 const find=()=>task.run(async()=>{
  const results=await getEditVariants(search);
  setVariants(results.filter(result=>!session.items.some(item=>item.variant?.id===result.value)));
  setVariant('');
 });
 return <s-stack gap="base">
  <ErrorBanner error={task.error}/>
  {review?<>
   {review.items.map(item=>{
    const before=session.items.find(x=>x.id===item.id);
    return before?.quantity===item.quantity?null:<Row key={item.id} label={itemLabel(item)}>{before?.quantity||0} → {item.quantity}</Row>;
   })}
   <Row label="New order total">{format(review.total,review.currency)}</Row>
   <Row label={review.outstanding<0?'Amount to refund':'Balance to collect'}>{format(Math.abs(review.outstanding),review.currency)}</Row>
   <s-text color="subdued">{t('edits.money')}</s-text>
   {variant?<s-banner tone="warning">{t('edits.variants')}</s-banner>:null}
   <Field label="Staff note" value={note} onChange={setNote} disabled={locked}/>
   <Check label="Send update or invoice to customer" checked={notify} onChange={setNotify} disabled={locked}/>
  </>:session?<>
   <s-text color="subdued">{t('edits.instructions')}</s-text>
   {session.items.map(item=>item.editableQuantity>0?<NumberField key={item.id} label={itemLabel(item)}
    value={quantities[item.id]??item.quantity} min={item.quantity-item.editableQuantity}
    onChange={value=>setQuantities(old=>({...old,[item.id]:value}))}/>:null)}
   <Check label="Restock eligible removed units" checked={restock} onChange={setRestock} disabled={locked}/>
   <s-divider/>
   <s-heading>Add a variant</s-heading>
   <Field label="Search by product or SKU" value={search} onChange={value=>{setSearch(value);setVariant('');setVariants([]);}} disabled={locked}/>
   <Button disabled={locked||search.trim().length<2} onClick={find}>Find variants</Button>
   {variants.length?<Select label="Variant to add" value={variant} onChange={setVariant}
    options={[{value:'',label:'Select a variant'},...variants]}/>:null}
   {variant?<NumberField label="Units to add" min={1} value={units} onChange={setUnits}/>:null}
  </>:<s-text color="subdued">{order.test?t('edits.test'):t('edits.instructions')}</s-text>}
  <s-stack direction="inline" gap="small">
   {review?<Button primary busy={task.busy} disabled={locked} onClick={save}>Save order changes</Button>:
    session?<Button primary busy={task.busy} disabled={locked||(!variant&&!Object.keys(quantities).length)} onClick={quote}>Review changes</Button>:
    <Button primary busy={task.busy} disabled={locked||order.test||!!order.cancelledAt} onClick={begin}>Start item edit</Button>}
   <Button disabled={task.busy} onClick={onClose}>Cancel</Button>
  </s-stack>
 </s-stack>;
}

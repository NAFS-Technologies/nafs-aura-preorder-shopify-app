import {useEffect,useRef,useState} from 'preact/hooks';
import {format,toMinor} from '../../../../shared/models/shopify.mjs';
import {
 PREORDER_VARIANT_LIMIT,createProductOption,createProductVariant,editProductOption,mayRemoveVariant,
 readProductVariants,removeProductOption,removeProductVariant,saveVariantEdits,variantDraft
} from '../../../../shared/models/product-variants.mjs';
import {Area,Button,Check,ErrorBanner,Field,LocalTable,ResponsiveGrid,Search,Select,SelectionActions,toast,useReadList,useTask} from '../ui/Native.jsx';
import {matchAny} from '../ui/presentation.mjs';

const variantName = variant => variant.title==='Default Title'?'Default variant':variant.title;
const lines = value => value.split('\n').map(part=>part.trim()).filter(Boolean);
const equal = (a,b) => JSON.stringify(a)===JSON.stringify(b);

function MoneyInput({label,value,currency,onChange,disabled=false,required=false,details=''}){
 return <s-money-field label={label} currencyCode={currency} min={0} value={String(value)}
  required={required} disabled={disabled} details={details} onInput={event=>onChange(event.currentTarget.value)}/>;
}

function EditorDialog({title,action,onSave,onClose,disabled,busy,error,critical=false,secondary=null,children}){
 const modal=useRef(null);
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 const close=()=>{if(modal.current?.hideOverlay)modal.current.hideOverlay();else onClose();};
 return <s-modal ref={modal} heading={title} onAfterHide={onClose}>
  <s-stack gap="base"><ErrorBanner error={error}/>{children}</s-stack>
  <Button primary slot="primary-action" tone={critical?'critical':undefined}
   disabled={disabled} busy={busy} onClick={()=>onSave(close)}>{action}</Button>
  <Button slot="secondary-actions" disabled={busy} onClick={close}>Cancel</Button>
  {secondary}
 </s-modal>;
}

function VariantEditor({snapshot,variant,commit,dismiss,locked,task}){
 const [original]=useState(()=>variantDraft(variant,snapshot.options));
 const [fields,setFields]=useState(()=>({...original}));
 const [deleting,setDeleting]=useState(false);
 const update=(field,value)=>setFields(old=>({...old,[field]:value}));
 const priceReady=String(fields.price).trim()!=='';
 const abilityToChangeCombination=snapshot.draft&&!snapshot.options.some(option=>option.linkedMetafield);
 const choiceReady=snapshot.options.every(option=>!!fields.optionValues[option.id]);
 const imageChoices=snapshot.images.map((media,index)=>({value:media.id,label:media.image.altText||'Image '+(index+1)}));
 const currentImage=snapshot.images.find(media=>media.id===fields.mediaId)?.image??variant?.media?.nodes[0]?.image;
 if(!original.mediaId)imageChoices.unshift({value:'',label:'No image assigned'});
 else if(!imageChoices.some(image=>image.value===original.mediaId))imageChoices.unshift({value:original.mediaId,label:'Keep current media'});
 const canDelete=variant&&mayRemoveVariant(snapshot,variant);
 const title=deleting?'Delete variant':variant?'Edit variant':'Add variant';
 const save=close=>{
  if(deleting)return commit(()=>removeProductVariant(snapshot,variant.id),'Variant deleted',close);
  if(variant)return commit(()=>saveVariantEdits(snapshot,[{id:variant.id,changes:fields}]),'Variant saved',close);
  return commit(()=>createProductVariant(snapshot,fields),'Variant added',close);
 };
 return <EditorDialog title={title} action={deleting?'Delete variant':'Save variant'} onSave={save} onClose={dismiss}
  busy={task.busy} error={task.error} critical={deleting}
  disabled={locked||(!deleting&&(!priceReady||(!variant&&!choiceReady)||variant&&equal(fields,original)))}
  secondary={canDelete&&!deleting?<Button slot="secondary-actions" variant="tertiary" tone="critical" disabled={locked}
   onClick={()=>{task.setError('');setDeleting(true);}}>Delete variant</Button>:null}>
  {deleting?<s-paragraph>Delete {variantName(variant)} from this product. The other variants remain available.</s-paragraph>:
  <>
   {variant?<s-text type="strong">{variantName(variant)}</s-text>:null}
   {snapshot.options.length?<s-stack gap="base">
    <s-heading>Option combination</s-heading>
    <ResponsiveGrid columns="1fr 1fr">
     {snapshot.options.map(option=><Select key={option.id} label={option.name} value={fields.optionValues[option.id]}
      disabled={!abilityToChangeCombination||locked}
      options={[{value:'',label:'Select '+option.name},...option.optionValues.map(value=>({value:value.id,label:value.name}))]}
      onChange={value=>setFields(old=>({...old,optionValues:{...old.optionValues,[option.id]:value}}))}/>)}
    </ResponsiveGrid>
   </s-stack>:null}
   <s-stack gap="base">
    <s-heading>Pricing</s-heading>
    <ResponsiveGrid columns="1fr 1fr">
     <MoneyInput label="Price" currency={snapshot.currency} value={fields.price} disabled={locked} required onChange={value=>update('price',value)}/>
     <MoneyInput label="Compare-at price" currency={snapshot.currency} value={fields.compareAtPrice} disabled={locked} onChange={value=>update('compareAtPrice',value)}/>
    </ResponsiveGrid>
    {!snapshot.draft?<s-text color="subdued">Price changes apply to future orders.</s-text>:null}
   </s-stack>
   <s-stack gap="base">
    <s-heading>Inventory and shipping</s-heading>
    <ResponsiveGrid columns="1fr 1fr">
     <Field label="SKU" value={fields.sku} disabled={locked} onChange={value=>update('sku',value)}/>
     <Field label="Barcode" value={fields.barcode} disabled={locked} onChange={value=>update('barcode',value)}/>
    </ResponsiveGrid>
    <Check label="Track inventory" checked={fields.tracked} disabled={locked||!snapshot.draft} onChange={value=>update('tracked',value)}/>
    <Check label="Physical product" details="Required before preorder activation." checked={fields.requiresShipping}
     disabled={locked||!snapshot.draft} onChange={value=>update('requiresShipping',value)}/>
    <Select label="When out of stock" value={fields.inventoryPolicy} disabled={locked||!snapshot.draft}
     onChange={value=>update('inventoryPolicy',value)}
     options={[{value:'DENY',label:'Stop selling'},{value:'CONTINUE',label:'Continue selling'}]}/>
   </s-stack>
   {snapshot.images.length?<s-stack gap="base">
    <s-heading>Variant image</s-heading>
    <ResponsiveGrid>
     <Select label="Product image" value={fields.mediaId} options={imageChoices} disabled={locked} onChange={value=>update('mediaId',value)}/>
     {currentImage?.url?<s-thumbnail size="small" src={currentImage.url} alt={currentImage.altText||''}/>:null}
    </ResponsiveGrid>
   </s-stack>:null}
  </>}
 </EditorDialog>;
}

function OptionEditor({snapshot,option,commit,dismiss,locked,task}){
 const [name,setName]=useState(option?.name||'');
 const [values,setValues]=useState(()=>option?.optionValues||[]);
 const [newValues,setNewValues]=useState('');
 const [deleting,setDeleting]=useState(false);
 const additions=lines(newValues);
 const dirty=!!name.trim()&&(option?name!==option.name||additions.length>0||!equal(values,option.optionValues):additions.length>0);
 const save=close=>{
  if(deleting)return commit(()=>removeProductOption(snapshot,option.id),'Option removed',close);
  if(option)return commit(()=>editProductOption(snapshot,option.id,name,values,additions),'Option saved',close);
  return commit(()=>createProductOption(snapshot,name,additions),'Option added',close);
 };
 return <EditorDialog title={deleting?'Remove option':option?'Edit option':'Add option'} action={deleting?'Remove option':'Save option'}
  onSave={save} onClose={dismiss} disabled={locked||(!deleting&&!dirty)} busy={task.busy} error={task.error}
  critical={deleting} secondary={option&&!deleting?<Button slot="secondary-actions" variant="tertiary" tone="critical"
   disabled={locked} onClick={()=>{task.setError('');setDeleting(true);}}>Remove option</Button>:null}>
  {deleting?<s-paragraph>Remove {option.name} from the product. Shopify keeps every existing variant and rejects the change if it would merge variants.</s-paragraph>:<>
   <Field label="Option name" value={name} disabled={locked} required onChange={setName}/>
   {option?<s-stack gap="base">
    <s-heading>Option values</s-heading>
    {values.map(value=><ResponsiveGrid key={value.id}>
     <Field label={'Value '+option.optionValues.find(item=>item.id===value.id)?.name} value={value.name} disabled={locked}
      onChange={name=>setValues(old=>old.map(item=>item.id===value.id?{...item,name}:item))}/>
     {!value.hasVariants?<Button variant="tertiary" disabled={locked}
      accessibilityLabel={'Remove option value '+value.name}
      onClick={()=>setValues(old=>old.filter(item=>item.id!==value.id))}>Remove</Button>:null}
    </ResponsiveGrid>)}
   </s-stack>:null}
   <Area label={option?'New option values':'Option values'} value={newValues} onChange={setNewValues}
    required={!option} details={option?'Enter one value per line.':'Enter one value per line. Existing variants use the first value.'}/>
  </>}
 </EditorDialog>;
}

function BulkPrices({snapshot,ids,commit,dismiss,locked,task}){
 const [price,setPrice]=useState(''),[compare,setCompare]=useState(''),[compareMode,setCompareMode]=useState('keep');
 const submit=close=>{
  const changes={
   ...(String(price).trim()?{price}:{}),
   ...(compareMode==='keep'?{}:{compareAtPrice:compareMode==='clear'?'':compare})
  };
  return commit(()=>saveVariantEdits(snapshot,ids.map(id=>({id,changes}))), 'Variant prices saved',close);
 };
 return <EditorDialog title={'Edit prices for '+ids.length+' variants'} action="Save prices" onSave={submit} onClose={dismiss}
  disabled={locked||(!String(price).trim()&&compareMode==='keep')||compareMode==='set'&&!String(compare).trim()}
  busy={task.busy} error={task.error}>
  <MoneyInput label="Price" currency={snapshot.currency} value={price} disabled={locked} details="Leave blank to keep current prices." onChange={setPrice}/>
  <Select label="Compare-at price" value={compareMode} disabled={locked} onChange={setCompareMode}
   options={[{value:'keep',label:'Keep current values'},{value:'set',label:'Use a new value'},{value:'clear',label:'Clear values'}]}/>
  {compareMode==='set'?<MoneyInput label="New compare-at price" currency={snapshot.currency} value={compare} disabled={locked} required onChange={setCompare}/>:null}
 </EditorDialog>;
}

export function ProductVariants({product,disabled=false,onSaved,onBusyChange,refreshKey=0}){
 const read=useReadList(()=>readProductVariants(product.id),'product-variants:'+product.id+':'+refreshKey);
 const task=useTask(),[editor,setEditor]=useState(null),[query,setQuery]=useState(''),[selected,setSelected]=useState([]);
 const active=useRef(true);
 useEffect(()=>{
  active.current=true;
  return()=>{active.current=false;onBusyChange?.(false);};
 },[onBusyChange]);
 const data=read.data, variants=data?.variants||[];
 const blocked=disabled||read.loading||!!read.error||!data?.editable;
 const locked=blocked||task.busy;
 const shown=variants.filter(variant=>matchAny([variantName(variant),variant.sku,variant.barcode],query));
 const selectable=shown.map(variant=>variant.id);
 const initialSelection=selectable.slice(0,PREORDER_VARIANT_LIMIT);
 const selectedIds=selected.filter(id=>selectable.includes(id));
 const all=initialSelection.length>0&&initialSelection.every(id=>selectedIds.includes(id));
 const canAdd=data?.draft&&data.options.length>0&&!data.options.some(option=>option.linkedMetafield)&&variants.length<PREORDER_VARIANT_LIMIT;
 const dismiss=()=>{setEditor(null);task.setError('');};
 const open=(kind,value=null)=>{
  task.setError('');
  setEditor({kind,value,snapshot:data});
 };
 const commit=(save,success,close)=>task.run(async()=>{
  if(blocked)return;
  onBusyChange?.(true);
  try{
   const changed=await save();
   if(!active.current)return;
   if(changed!==false){setSelected([]);read.reload();onSaved?.();toast(success);}
   close();
  }finally{if(active.current)onBusyChange?.(false);}
 });
 return <s-section heading="Variants">
  {data?.draft?<Button slot="secondary-actions" disabled={locked||data.options.length>=3} onClick={()=>open('option')}>Add option</Button>:null}
  {data?.draft?<Button slot="secondary-actions" disabled={locked||!canAdd} onClick={()=>open('variant')}>Add variant</Button>:null}
  <s-stack gap="base">
   {read.error?<><ErrorBanner error={read.error}/><Button disabled={read.loading} onClick={read.reload}>Retry variants</Button></>:null}
   {data&&data.draft&&!data.options.length?<s-paragraph color="subdued">Add an option, such as size or color, to create more variants.</s-paragraph>:null}
   {data?.options.length?<s-stack gap="base">
    {data.options.map(option=><ResponsiveGrid key={option.id}>
     <s-stack gap="small">
      <s-text type="strong">{option.name}</s-text>
      <s-stack direction="inline" gap="small">
       {option.optionValues.slice(0,5).map(value=><s-badge key={value.id}>{value.name}</s-badge>)}
       {option.optionValues.length>5?<s-text color="subdued">+{option.optionValues.length-5} values</s-text>:null}
      </s-stack>
     </s-stack>
     {data.draft&&!option.linkedMetafield?<Button variant="tertiary" disabled={locked}
      accessibilityLabel={'Edit option '+option.name} onClick={()=>open('option',option)}>Edit option</Button>:null}
    </ResponsiveGrid>)}
   </s-stack>:null}
   <LocalTable label="Product variants" busy={read.loading} error={!!read.error} resetKey={query}
    columns={[
     {label:'Selection',listSlot:'kicker',content:<Check compact label="Select up to 100 matching variants" checked={all}
      indeterminate={selectedIds.length>0&&!all} disabled={locked||!selectable.length} onChange={checked=>setSelected(checked?initialSelection:[])}/>},
     {label:'Variant',listSlot:'primary'},{label:'SKU',listSlot:'secondary'},
     {label:'Price',format:'currency'},{label:'Available',format:'numeric'}
    ]}
    rows={shown.map(variant=>({key:variant.id,cells:[
     <Check compact label={'Select '+variantName(variant)} checked={selectedIds.includes(variant.id)}
      disabled={locked||!selectedIds.includes(variant.id)&&selectedIds.length>=PREORDER_VARIANT_LIMIT}
      onChange={checked=>setSelected(old=>checked?[...new Set([...old,variant.id])]:old.filter(id=>id!==variant.id))}/>,
     <s-stack direction="inline" gap="small" alignItems="center">
      {variant.media.nodes[0]?.image?.url?<s-thumbnail size="small" src={variant.media.nodes[0].image.url} alt={variant.media.nodes[0].image.altText||''}/>:null}
      <Button variant="tertiary" disabled={locked} accessibilityLabel={'Edit '+variantName(variant)} onClick={()=>open('variant',variant)}>
       {variantName(variant)}
      </Button>
     </s-stack>,
     variant.inventoryItem?.sku||variant.sku||'—',
     format(toMinor(variant.price,data.currency),data.currency),
     variant.inventoryItem?.tracked?variant.inventoryQuantity??'—':'Untracked'
    ]}))}
    filters={variants.length>1?<s-stack gap="small">
     <Search label="Search variants" placeholder="Search name, SKU, or barcode" value={query}
      onChange={value=>{setQuery(value);setSelected([]);}}/>
     <SelectionActions count={selectedIds.length} onClear={()=>setSelected([])}>
      <Button disabled={locked} onClick={()=>open('prices',selectedIds)}>Edit prices</Button>
     </SelectionActions>
    </s-stack>:null}
    empty={query?'No matching variants':'No variants yet'}
    footer={data?<s-text color="subdued">{shown.length} of {variants.length} variants</s-text>:null}/>
  </s-stack>
  {editor?.kind==='variant'?<VariantEditor snapshot={editor.snapshot} variant={editor.value} {...{commit,dismiss,locked,task}}/>:null}
  {editor?.kind==='option'?<OptionEditor snapshot={editor.snapshot} option={editor.value} {...{commit,dismiss,locked,task}}/>:null}
  {editor?.kind==='prices'?<BulkPrices snapshot={editor.snapshot} ids={editor.value} {...{commit,dismiss,locked,task}}/>:null}
 </s-section>;
}

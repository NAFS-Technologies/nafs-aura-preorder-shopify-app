import {useState,useEffect,useRef} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import * as v from '../../../../shared/models/store-v2.mjs';
import {admin,format,toMinor} from '../../../../shared/models/shopify.mjs';
import {nativeIntent} from '../ui/entities.mjs';
import {shortId,matchAny,formatCalendarDate} from '../ui/presentation.mjs';
import {BULK_LIMIT,toggleSelected,campaignScheduleState} from '../../../../shared/models/native-report.mjs';
import {Button,Field,Area,NumberField,Select,Check,Row,ErrorBanner,Empty,Loading,LocalTable,Search,ViewGroup,IndexControls,IndexPopover,ColumnOptions,SelectionActions,ResponsiveGrid,useTask,useReadList,useResource,usePagedList,toast,refreshReads,submitForm,ResourceMenu} from '../ui/Native.jsx';
const productId=id=>'gid://shopify/Product/'+id,collectionId=id=>'gid://shopify/Collection/'+id;
const productColumns=['Inventory','Variants','Vendor','Campaign','Advance'];
const campaignColumns=['Arrival','Products','Advance'];
const productStatus=p=>p.status==='ACTIVE'&&v.productConfig(p)?.enabled?'Active':p.status==='ARCHIVED'?'Archived':'Draft';
const Status=({value})=><s-badge tone={value==='Active'?'success':value==='Draft'?'attention':'neutral'}>{value}</s-badge>;
const Item=({p,href,id})=><s-stack direction="inline" alignItems="center" gap="base"><s-thumbnail size="small" src={p.featuredImage?.url||p.image?.url} alt={p.featuredImage?.altText||p.image?.altText||p.title}/>{href?<s-link id={id} href={href}>{p.title}</s-link>:<s-text type="strong">{p.title}</s-text>}</s-stack>;
export function ConfirmDialog({title,description,onClose,onConfirm,children,critical=false,confirmLabel='Confirm'}){
 const task=useTask(),modal=useRef(null);useEffect(()=>{modal.current?.showOverlay?.();},[]);
 return <s-modal ref={modal} heading={title} onHide={onClose}><s-stack gap="base"><ErrorBanner error={task.error}/><s-paragraph>{description}</s-paragraph>{children}</s-stack><Button slot="primary-action" primary tone={critical?'critical':undefined} busy={task.busy} onClick={()=>task.run(onConfirm)}>{confirmLabel}</Button><Button slot="secondary-actions" disabled={task.busy} onClick={()=>{modal.current?.hideOverlay?.();onClose();}}>Cancel</Button></s-modal>;
}
function CatalogDetailsEditor({kind,resource,onClose,onSaved}){
 const modal=useRef(null),task=useTask();
 const [original]=useState(()=>resource),[draft,setDraft]=useState(()=>({
  title:resource.title,description:resource.description||'',vendor:resource.vendor||'',productType:resource.productType||''
 }));
 const dirty=Object.keys(draft).some(key=>draft[key].trim()!==String(original[key]??'').trim());
 const change=(key,value)=>setDraft(old=>({...old,[key]:value}));
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 const close=()=>{if(modal.current?.hideOverlay)modal.current.hideOverlay();else onClose();};
 const save=()=>task.run(async()=>{
  await v.updateCatalogDetails(kind,resource.id,draft,original);
  onSaved();
  close();
  toast(kind==='product'?'Product details saved':'Campaign details saved');
 });
 return <s-modal ref={modal} heading={'Edit '+kind+' details'} onAfterhide={onClose}>
  <s-stack gap="base">
   <ErrorBanner error={task.error}/>
   <Field label="Title" value={draft.title} onChange={value=>change('title',value)} required/>
   <Area label="Description" details="Editing the description saves it as plain text." value={draft.description} onChange={value=>change('description',value)}/>
   {kind==='product'?<ResponsiveGrid columns="1fr 1fr" breakpoint={400}>
    <Field label="Vendor" value={draft.vendor} onChange={value=>change('vendor',value)}/>
    <Field label="Product type" value={draft.productType} onChange={value=>change('productType',value)}/>
   </ResponsiveGrid>:null}
  </s-stack>
  <Button slot="primary-action" primary disabled={!dirty||!draft.title.trim()} busy={task.busy} onClick={save}>Save</Button>
  <Button slot="secondary-actions" disabled={task.busy} onClick={close}>Cancel</Button>
 </s-modal>;
}
export function CreateResourceV2({kind}){
 const isProduct=kind==='product',parent=isProduct?'/products':'/campaigns',label=isProduct?'product':'campaign';
 const loc=useLocation(),task=useTask(),[form,setForm]=useState({title:'',description:'',vendor:'',productType:''});
 const [attempted,setAttempted]=useState(false);
 const change=(key,value)=>setForm(old=>({...old,[key]:value}));
 const create=async()=>{setAttempted(true);if(!form.title.trim()||form.title.trim().length>255)throw Error('Enter a title of 1–255 characters.');
  const result=await (isProduct?v.createProduct(form.title,admin,form):v.createCampaign(form.title,admin,form));
  refreshReads();toast(isProduct?'Draft product created':'Campaign created');loc.route(parent+'/'+shortId(result.id));
 };
 return <s-page heading={isProduct?'Add product':'Create campaign'} inlineSize="base">
  <s-link slot="breadcrumb-actions" href={parent}>{isProduct?'Products':'Campaigns'}</s-link>
  <ErrorBanner error={task.error}/>
  <s-form onSubmit={e=>submitForm(e,task,create)} onReset={()=>{setForm({title:'',description:'',vendor:'',productType:''});setAttempted(false);task.setError('');}}>
   <s-stack gap="base">
    <s-section heading={isProduct?'Product details':'Campaign details'}><s-stack gap="base"><s-text-field label="Title" name="title" required value={form.title} error={attempted&&(!form.title.trim()||form.title.trim().length>255)?'Enter 1–255 characters.':undefined} onInput={e=>change('title',e.currentTarget.value)}/><Area label="Description" name="description" value={form.description} onChange={x=>change('description',x)}/></s-stack></s-section>
    {isProduct?<s-section heading="Product organization"><s-stack gap="base"><Field label="Vendor" name="vendor" value={form.vendor} onChange={x=>change('vendor',x)}/><Field label="Product type" name="productType" value={form.productType} onChange={x=>change('productType',x)}/></s-stack></s-section>:null}
    <s-section heading={isProduct?'Media, pricing and variants':'Products and schedule'}><s-paragraph>{isProduct?'After creating the dedicated draft, use the Shopify product editor to add media, pricing and variants. Assign a campaign before activating.':'Add dedicated preorder products, set opening and closing dates, and configure the advance before publishing products.'}</s-paragraph></s-section>
    <s-stack direction="inline" justifyContent="end" gap="base"><Button href={parent} disabled={task.busy}>Cancel</Button><Button primary type="submit" busy={task.busy} disabled={!form.title.trim()}>Create {label}</Button></s-stack>
   </s-stack>
  </s-form>
  <s-box slot="aside"><s-section heading="Status"><s-badge tone="attention">{isProduct?'Draft':'Not configured'}</s-badge><s-paragraph>Not available for purchase until the required setup is complete.</s-paragraph></s-section></s-box>
 </s-page>;
}
export const NewProductV2=()=> <CreateResourceV2 kind="product"/>;
export const NewCampaignV2=()=> <CreateResourceV2 kind="campaign"/>;
export function ProductsV2(){
 const task=useTask(),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState('All'),[selected,setSelected]=useState([]),[sort,setSort]=useState('updated'),[bulkAction,setBulkAction]=useState(null);
 const [hiddenColumns,setHiddenColumns]=useState([]);
 useEffect(()=>{const timer=setTimeout(()=>{setSearch(query.trim());setSelected([]);},300);return()=>clearTimeout(timer);},[query]);
 const sorts={updated:['UPDATED_AT',true],title:['TITLE',false],inventory:['INVENTORY_TOTAL',true],vendor:['VENDOR',false]},[sortKey,reverse]=sorts[sort];
 const list=usePagedList(after=>v.listProducts(after,admin,{search,status,sort:sortKey,reverse}),'store-products:'+status+':'+search+':'+sort),campaigns=useReadList(()=>v.allCampaignsV2(),'store-campaigns').data||[];
 const chosen=selected.filter(id=>list.rows.some(p=>p.id===id)),selectable=list.rows.slice(0,BULK_LIMIT),all=selectable.length>0&&selectable.every(p=>chosen.includes(p.id));
 const toggle=id=>setSelected(old=>toggleSelected(old,id));
 const finish=async action=>{const results=await v.bulk(chosen,action);const errors=results.filter(x=>!x.ok);setSelected([]);setBulkAction(null);list.reload();toast(results.length-errors.length+' products updated');if(errors.length)task.setError(errors.map(x=>shortId(x.id)+': '+x.error).join('; '));};
 const filtered=!!search||status!=='All';
 const clearFilters=()=>{setQuery('');setSearch('');setStatus('All');setSelected([]);};
 const setView=value=>{setStatus(value);setSelected([]);};
 return <s-page heading="Products" inlineSize="large">
  <Button slot="primary-action" primary href="/products/new">Add product</Button>
  <Button slot="secondary-actions" busy={list.loading} onClick={list.reload}>Refresh</Button>
  <ErrorBanner error={list.error||task.error}/>
  <LocalTable label="Preorder products" hiddenColumns={hiddenColumns} busy={list.loading} error={!!list.error}
   nextPage={{hasNext:list.page?.hasNextPage,load:list.more}} resetKey={search+'|'+status+'|'+sort}
   columns={[
    {label:'Selection',listSlot:'kicker',content:<Check compact label="Select up to 100 loaded products" checked={all} indeterminate={!all&&!!chosen.length} onChange={()=>setSelected(all?[]:selectable.map(x=>x.id))}/>},
    {label:'Product',listSlot:'primary'},{label:'Status',listSlot:'inline'},
    {label:'Inventory',format:'numeric'},{label:'Variants',format:'numeric'},'Vendor',
    {label:'Campaign',listSlot:'secondary'},{label:'Advance',format:'numeric'}
   ]}
   rows={list.rows.map(p=>{
    const cfg=v.productConfig(p);
    const id=shortId(p.id);
    return {key:p.id,linkId:'p-'+id,cells:[
     <Check compact label={'Select '+p.title} checked={chosen.includes(p.id)} disabled={!chosen.includes(p.id)&&chosen.length>=BULK_LIMIT} onChange={()=>toggle(p.id)}/>,
     <Item p={p} id={'p-'+id} href={'/products/'+id}/>,<Status value={productStatus(p)}/>,
     p.totalInventory??'—',p.variantsCount?.count??'—',p.vendor||'—',
     campaigns.find(c=>c.id===cfg.campaignId)?.title||'—',cfg.rate+'%'
    ]};
   })}
   filters={<IndexControls
    views={<ViewGroup label="Product views" value={status} options={['All','Active','Draft','Archived']} onChange={setView}/>}
    search={<Search label="Search products" value={query} onChange={setQuery}/>}
    tools={<IndexPopover id="product-sort" label="Display options" icon="sort">
     <Select label="Sort products by" value={sort} onChange={value=>{setSort(value);setSelected([]);}}
      options={[{value:'updated',label:'Recently updated'},{value:'title',label:'Title A–Z'},{value:'inventory',label:'Inventory high to low'},{value:'vendor',label:'Vendor A–Z'}]}/>
     <s-divider/>
     <ColumnOptions labels={productColumns} hidden={hiddenColumns} onChange={setHiddenColumns}/>
    </IndexPopover>}>
    <SelectionActions count={chosen.length} onClear={()=>setSelected([])}>
     <Button onClick={()=>setBulkAction('publish')}>Set active</Button>
     <Button onClick={()=>setBulkAction('pause')}>Set draft</Button>
     <Button onClick={()=>setBulkAction('archive')}>Archive</Button>
    </SelectionActions>
   </IndexControls>}
   empty={filtered?'No matching products':'No preorder products yet'}
   emptyDescription={filtered?'Try a different search or product status.':'Add a dedicated product to sell on preorder.'}
   emptyAction={filtered?<Button onClick={clearFilters}>Clear search and filters</Button>:<Button primary href="/products/new">Add product</Button>}
  />
  {bulkAction?<ConfirmDialog
   title={bulkAction==='publish'?'Set products active':bulkAction==='pause'?'Set products to draft':'Archive products'}
   description={chosen.length+' selected products. Only preorder products will be changed.'}
   onClose={()=>setBulkAction(null)} onConfirm={()=>finish({publish:v.publishProduct,pause:v.pauseProduct,archive:v.archiveProduct}[bulkAction])}
  />:null}
 </s-page>;
}
export function ProductV2({id}){
 const loc=useLocation(),task=useTask();
 const res=useResource(()=>v.getProduct(productId(id)),'product:'+id);
 const campaigns=useReadList(()=>v.allCampaignsV2(),'store-campaigns').data||[];
 const [campaign,setCampaign]=useState(''),[confirm,setConfirm]=useState(null),[detailEditor,setDetailEditor]=useState(false);
 const [terms,setTerms]=useState({rate:'',arrival:'',opens:'',closes:''});
 const product=res.data,cfg=product&&v.productConfig(product);
 const editable=product?.status==='DRAFT'&&!cfg?.enabled;
 const storedTerms=cfg?{rate:String(cfg.overrides?.rate??''),arrival:cfg.overrides?.arrival||'',opens:cfg.overrides?.opens||'',closes:cfg.overrides?.closes||''}:null;
 const campaignDirty=cfg&&campaign!==(cfg.campaignId||'');
 const termsDirty=storedTerms&&Object.keys(terms).some(key=>terms[key]!==storedTerms[key]);
 useEffect(()=>{
  if(!cfg)return;
  setCampaign(cfg.campaignId||'');
  setTerms(storedTerms);
 },[product]);
 const saveTerms=()=>task.run(async()=>{
  await v.updateProductTerms(product.id,terms,product.config?.compareDigest??null);
  res.reload();
  toast('Preorder terms saved');
 });
 const saveCampaign=()=>task.run(async()=>{
  await v.assignCampaign(product.id,campaign);
  res.reload();
  toast('Campaign updated');
 });
 const duplicate=()=>task.run(async()=>{
  const copy=await v.duplicateDraft(product.id,'product');
  toast('New draft created');
  loc.route('/products/'+shortId(copy.id));
 });
 const editMedia=()=>task.run(async()=>{
  const result=await nativeIntent(shopify,'edit','Product',product.id);
  if(result!==null){refreshReads();res.reload();}
 });
 const changeStatus=async action=>{await action(product.id);setConfirm(null);res.reload();toast('Product updated');};
 const controlsDisabled=res.loading||task.busy||campaignDirty||termsDirty;
 return <s-page heading={product?.title||'Product'} inlineSize="base">
  <s-link slot="breadcrumb-actions" href="/products">Products</s-link>
  {product?<>
   <Button slot="primary-action" primary disabled={controlsDisabled} onClick={()=>setDetailEditor(true)}>Edit details</Button>
   <Button slot="secondary-actions" disabled={controlsDisabled} onClick={()=>setConfirm(cfg.enabled?'pause':'publish')}>{cfg.enabled?'Set draft':'Set active'}</Button>
   <ResourceMenu id="product-actions" slot="secondary-actions" items={[
    {label:'Edit media and variants in Shopify',onClick:editMedia,disabled:controlsDisabled},
    {label:'Duplicate draft details',onClick:duplicate,disabled:controlsDisabled},
    {label:'Archive',tone:'critical',onClick:()=>setConfirm('archive'),disabled:controlsDisabled}
   ]}/>
  </>:null}
  <ErrorBanner error={res.error||task.error}/>
  {res.loading&&!product?<Loading/>:product?<s-stack gap="base">
   <s-section heading="Product details">
    <s-stack gap="base">
     <Item p={product}/>
     <s-paragraph>{product.description||'Add a description to help customers understand the product.'}</s-paragraph>
    </s-stack>
   </s-section>
   <s-section heading="Variants" padding="none">
    <s-table>
     <s-table-header-row><s-table-header listSlot="primary">Variant</s-table-header><s-table-header>SKU</s-table-header><s-table-header format="currency">Price</s-table-header></s-table-header-row>
     <s-table-body>{product.variants.nodes.map(variant=><s-table-row key={variant.id}>
      <s-table-cell><s-stack direction="inline" gap="small" alignItems="center">
       <s-thumbnail size="small" src={variant.image?.url||product.featuredImage?.url} alt={variant.title}/>
       <s-text>{variant.title==='Default Title'?'Default':variant.title}</s-text>
      </s-stack></s-table-cell>
      <s-table-cell>{variant.sku||'—'}</s-table-cell><s-table-cell>{format(toMinor(variant.price,product.currency),product.currency)}</s-table-cell>
     </s-table-row>)}</s-table-body>
    </s-table>
    {product.variants.pageInfo?.hasNextPage?<s-box padding="base"><s-text color="subdued">Showing the first 100 variants.</s-text></s-box>:null}
   </s-section>
   <s-section heading="Preorder campaign">
    <s-stack gap="base">
     <Select label="Assigned campaign" value={campaign} disabled={cfg.enabled||task.busy||res.loading} onChange={setCampaign} options={[{value:'',label:'Select campaign'},...campaigns.map(c=>({value:c.id,label:c.title}))]}/>
     <s-stack direction="inline" gap="small">
      <Button busy={task.busy} disabled={cfg.enabled||res.loading||!campaignDirty||termsDirty} onClick={saveCampaign}>Save campaign</Button>
      {campaignDirty?<Button variant="tertiary" disabled={task.busy} onClick={()=>setCampaign(cfg.campaignId||'')}>Discard assignment</Button>:null}
     </s-stack>
     {cfg.enabled?<s-text color="subdued">Set this product to draft before changing its campaign or purchase terms.</s-text>:null}
    </s-stack>
   </s-section>
   <s-section heading="Product-specific terms" subheading="Empty fields inherit the campaign terms. Changes apply on the next activation.">
    <s-stack gap="base">
     <s-number-field label="Advance override" suffix="%" min={1} max={99} value={terms.rate} disabled={!editable} onInput={e=>setTerms(x=>({...x,rate:e.currentTarget.value}))}/>
     <Field label="Expected arrival override" value={terms.arrival} disabled={!editable} onChange={x=>setTerms(t=>({...t,arrival:x}))}/>
     <ResponsiveGrid columns="1fr 1fr">
      <s-date-field label="Opening date override" value={terms.opens} disabled={!editable} onChange={e=>setTerms(t=>({...t,opens:e.currentTarget.value}))}/>
      <s-date-field label="Closing date override" value={terms.closes} disabled={!editable} onChange={e=>setTerms(t=>({...t,closes:e.currentTarget.value}))}/>
     </ResponsiveGrid>
     <s-text color="subdued">Use dates within the campaign. Schedule a Shopify Flow action or pause the product at the deadline.</s-text>
     <s-stack direction="inline" gap="small">
      <Button disabled={res.loading||!editable||!termsDirty||campaignDirty} busy={task.busy} onClick={saveTerms}>Save terms</Button>
      {termsDirty?<Button variant="tertiary" disabled={task.busy} onClick={()=>setTerms(storedTerms)}>Discard terms</Button>:null}
     </s-stack>
    </s-stack>
   </s-section>
  </s-stack>:null}
  {product?<s-box slot="aside"><s-stack gap="base">
   <s-section heading="Availability">
    <s-stack gap="small"><Status value={productStatus(product)}/>
     <Row label="Inventory">{product.totalInventory??'—'}</Row>
     <Row label="Purchase option">{cfg.planId?'Configured':'Not configured'}</Row>
     <Row label="Current advance">{cfg.planId?cfg.rate+'%':'—'}</Row>
     <Row label="Expected arrival">{cfg.arrival||'Set by campaign'}</Row>
    </s-stack>
   </s-section>
   <s-section heading="Organization">
    <s-stack gap="small">
     <Row label="Vendor">{product.vendor||'—'}</Row><Row label="Product type">{product.productType||'—'}</Row>
     <Row label="Campaign">{campaigns.find(c=>c.id===cfg.campaignId)?.title||'Not assigned'}</Row>
    </s-stack>
   </s-section>
  </s-stack></s-box>:null}
  {detailEditor&&product?<CatalogDetailsEditor kind="product" resource={product} onSaved={res.reload} onClose={()=>setDetailEditor(false)}/>:null}
  {confirm?<ConfirmDialog
   title={confirm==='publish'?'Activate preorder product':confirm==='pause'?'Pause product':'Archive product'}
   description={confirm==='publish'?'Activate the native preorder purchase option. Verify the checkout and payment provider before going live.':'Stop new purchases of this product. Existing orders keep their current status.'}
   onClose={()=>setConfirm(null)} onConfirm={()=>changeStatus({publish:v.publishProduct,pause:v.pauseProduct,archive:v.archiveProduct}[confirm])}
  />:null}
 </s-page>;
}
const loadShopTimezone=async()=>{const {shop}=await admin('query PreorderShopTimezone{shop{ianaTimezone}}');return shop.ianaTimezone;};
export function CampaignsV2(){
 const [query,setQuery]=useState(''),[view,setView]=useState('All'),[sort,setSort]=useState('recent'),[hiddenColumns,setHiddenColumns]=useState([]);
 const list=useReadList(()=>v.allCampaignsV2(),'store-campaigns');
 const timezone=useReadList(loadShopTimezone,'shop-timezone');
 const day=timezone.data?v.shopDay(timezone.data):null;
 const campaignState=cfg=>!day&&timezone.error?'Unavailable':campaignScheduleState(cfg,day);
 const rows=(list.data||[]).filter(c=>matchAny([c.title],query)&&(view==='All'||campaignState(v.campaignConfig(c))===view));
 if(sort==='title')rows.sort((a,b)=>a.title.localeCompare(b.title));
 if(sort==='opening')rows.sort((a,b)=>(v.campaignConfig(a).opens||'9999').localeCompare(v.campaignConfig(b).opens||'9999'));
 const filtered=!!query.trim()||view!=='All';
 return <s-page heading="Campaigns" inlineSize="large">
  <Button slot="primary-action" primary href="/campaigns/new">Create campaign</Button>
  <Button slot="secondary-actions" busy={list.loading||timezone.loading} onClick={()=>{list.reload();timezone.reload();}}>Refresh</Button>
  <ErrorBanner error={list.error||timezone.error}/>
  <LocalTable label="Campaigns" hiddenColumns={hiddenColumns} busy={list.loading||timezone.loading&&view!=='All'} error={!!list.error||!!timezone.error&&view!=='All'} resetKey={query+'|'+view+'|'+sort}
   columns={[
    {label:'Campaign',listSlot:'primary'},{label:'Status',listSlot:'inline'},'Opens','Closes','Arrival',
    {label:'Products',format:'numeric'},{label:'Advance',format:'numeric'}
   ]}
   rows={rows.map(c=>{
    const cfg=v.campaignConfig(c),id=shortId(c.id),status=campaignState(cfg);
    const tone=status==='Open'?'success':['Closing','Not configured'].includes(status)?'attention':status==='Scheduled'?'info':'neutral';
    return {key:c.id,linkId:'c-'+id,cells:[
     <Item p={c} id={'c-'+id} href={'/campaigns/'+id}/>,<s-badge tone={tone}>{status}</s-badge>,
     formatCalendarDate(cfg.opens),formatCalendarDate(cfg.closes),cfg.arrival||'—',c.productsCount?.count??'—',cfg.rate+'%'
    ]};
   })}
   filters={<IndexControls
    views={<ViewGroup label="Campaign views" value={view} options={['All','Open','Scheduled','Closing','Closed','Not configured']} onChange={setView}/>}
    search={<Search label="Search campaigns" value={query} onChange={setQuery}/>}
    tools={<IndexPopover id="campaign-display" label="Display options" icon="sort">
     <Select label="Sort campaigns by" value={sort} onChange={setSort}
      options={[{value:'recent',label:'Recently added'},{value:'title',label:'Title A–Z'},{value:'opening',label:'Earliest opening'}]}/>
     <s-divider/>
     <ColumnOptions labels={campaignColumns} hidden={hiddenColumns} onChange={setHiddenColumns}/>
    </IndexPopover>}
   />}
   empty={filtered?'No matching campaigns':'No campaigns yet'}
   emptyDescription={filtered?'Try a different search or campaign status.':'Create a campaign to schedule a group of preorder products.'}
   emptyAction={filtered?<Button onClick={()=>{setQuery('');setView('All');}}>Clear search and filters</Button>:<Button primary href="/campaigns/new">Create campaign</Button>}
  />
 </s-page>;
}
export function CampaignV2({id}){
 const loc=useLocation(),task=useTask();
 const res=useResource(()=>v.getCampaign(collectionId(id)),'campaign:'+id),collection=res.data;
 const timezone=useReadList(loadShopTimezone,'shop-timezone');
 const [form,setForm]=useState(null),[original,setOriginal]=useState(''),[digest,setDigest]=useState(null),[closure,setClosure]=useState(null);
 const [remove,setRemove]=useState(null),[detailsEditor,setDetailsEditor]=useState(false),[productSearch,setProductSearch]=useState('');
 useEffect(()=>{
  if(!collection)return;
  const cfg=v.campaignConfig(collection),snapshot={...cfg,rate:String(cfg.rate)};
  setForm(snapshot);
  setOriginal(JSON.stringify(snapshot));
  setDigest(collection.config?.compareDigest??null);
 },[collection]);
 const dirty=!!form&&JSON.stringify(form)!==original;
 const locked=task.busy||res.loading||dirty||!form;
 const change=(key,value)=>setForm(old=>({...old,[key]:value}));
 const discard=()=>{setForm(JSON.parse(original));task.setError('');};
 const editMedia=()=>task.run(async()=>{
  const result=await nativeIntent(shopify,'edit','Collection',collection.id);
  if(result!==null){refreshReads();res.reload();}
 });
 const assign=()=>task.run(async()=>{
  const selected=await shopify.resourcePicker({type:'product',multiple:50,action:'add',filter:{query:'tag:'+v.PRODUCT_TAG}});
  if(!selected?.length)return;
  const results=await v.bulk(selected.map(x=>x.id),(pid,api)=>v.assignCampaign(pid,collection.id,api));
  res.reload();
  const errors=results.filter(x=>!x.ok);
  if(errors.length)throw Error(errors.map(x=>shortId(x.id)+': '+x.error).join('; '));
  toast('Products added');
 });
 const duplicate=()=>task.run(async()=>{
  const copy=await v.duplicateDraft(collection.id,'campaign');
  toast('Campaign copy created');
  loc.route('/campaigns/'+shortId(copy.id));
 });
 const changeClosure=async()=>{
  try{
   if(closure==='close'){
    const result=await v.closeCampaign(collection.id,digest);
    toast(result.paused+' products reviewed and paused');
   }else{
    await v.reopenCampaign(collection.id,digest);
    toast('Campaign reopened; products remain inactive');
   }
  }finally{setClosure(null);res.reload();}
 };
 const removeProduct=async()=>{
  const product=await v.getProduct(remove.id);
  if(v.productConfig(product).campaignId!==collection.id)throw Error('This product is no longer assigned to the current campaign. Refresh before continuing.');
  await v.assignCampaign(product.id,'');
  setRemove(null);
  res.reload();
  toast('Product removed');
 };
 const saveChanges=()=>task.run(async()=>{
  if(res.loading)throw Error('Wait for the current refresh to finish.');
  const saved=await v.updateCampaign(collection.id,form,admin,digest),next={...saved,rate:String(saved.rate)};
  setForm(next);
  setOriginal(JSON.stringify(next));
  res.reload();
  toast('Campaign saved');
 });
 const savedConfig=collection&&v.campaignConfig(collection);
 const campaignStatus=savedConfig&&campaignScheduleState(savedConfig,timezone.data?v.shopDay(timezone.data):null);
 const members=(collection?.products.nodes||[]).filter(p=>matchAny([p.title,p.vendor],productSearch));
 return <s-page heading={collection?.title||'Campaign'} inlineSize="base">
  <s-link slot="breadcrumb-actions" href="/campaigns">Campaigns</s-link>
  {collection?<>
   {dirty?<><Button slot="primary-action" primary busy={task.busy} disabled={res.loading} onClick={saveChanges}>Save changes</Button>
    <Button slot="secondary-actions" disabled={task.busy} onClick={discard}>Discard</Button></>:
    <Button slot="primary-action" primary disabled={locked} onClick={()=>setDetailsEditor(true)}>Edit details</Button>}
   <ResourceMenu id="campaign-actions" slot="secondary-actions" items={[
    {label:'Edit collection media in Shopify',onClick:editMedia,disabled:locked},
    {label:'Duplicate campaign details',onClick:duplicate,disabled:locked},
    {label:form?.closingAt?'Retry closure':form?.closedAt?'Reopen campaign':'Close campaign',onClick:()=>setClosure(form?.closedAt?'reopen':'close'),disabled:locked}
   ]}/>
  </>:null}
  <ErrorBanner error={res.error||task.error}/>
  {res.loading&&!collection?<Loading/>:collection&&form?<s-stack gap="base">
   <s-section heading="Collection details"><s-stack gap="base"><Item p={collection}/><s-paragraph>{collection.description||'Add a description for this campaign’s collection.'}</s-paragraph></s-stack></s-section>
   <s-section heading="Products" padding="none">
    <Button slot="secondary-actions" onClick={assign} busy={task.busy} disabled={locked}>Browse</Button>
    {collection.products.nodes.length?<s-table>
     <s-box slot="filters" padding="base"><Search label="Find assigned products" value={productSearch} onChange={setProductSearch}/></s-box>
     <s-table-header-row><s-table-header listSlot="primary">Product</s-table-header><s-table-header listSlot="inline">Status</s-table-header><s-table-header>Actions</s-table-header></s-table-header-row>
     <s-table-body>{members.map(product=>{
      const dedicated=v.isProduct(product),cfg=dedicated&&v.productConfig(product);
      return <s-table-row key={product.id}>
       <s-table-cell><Item p={product} href={dedicated?'/products/'+shortId(product.id):'shopify:admin/products/'+shortId(product.id)}/></s-table-cell>
       <s-table-cell>{dedicated?<Status value={productStatus(product)}/>:<s-badge tone="critical">Not a preorder</s-badge>}</s-table-cell>
       <s-table-cell>{cfg&&cfg.campaignId===collection.id?<Button variant="tertiary" disabled={locked||cfg.enabled} onClick={()=>setRemove(product)}>Remove</Button>:null}</s-table-cell>
      </s-table-row>;
     })}</s-table-body>
    </s-table>:null}
    {!members.length?<Empty title={productSearch?'No matching products':'Add products'} description={productSearch?'Try another search.':'Select dedicated preorder products for this campaign.'}/>:null}
    {collection.products.pageInfo.hasNextPage?<s-box padding="base"><s-text color="subdued">Showing the first 100 products.</s-text></s-box>:null}
   </s-section>
   <s-section heading="Schedule">
    <s-stack gap="base">
     <ResponsiveGrid columns="1fr 1fr">
      <s-date-field label="Opens" name="opens" value={form.opens} onChange={e=>change('opens',e.currentTarget.value)} required/>
      <s-date-field label="Closes" name="closes" value={form.closes} onChange={e=>change('closes',e.currentTarget.value)} required/>
     </ResponsiveGrid>
     <Field label="Expected arrival" name="arrival" value={form.arrival} onChange={x=>change('arrival',x)} required/>
    </s-stack>
   </s-section>
   <s-section heading="Payment terms">
    <NumberField label="Advance (%)" name="rate" min={1} max={99} value={form.rate} onChange={x=>change('rate',x)} required/>
   </s-section>
  </s-stack>:null}
  {savedConfig?<s-box slot="aside"><s-stack gap="base">
   <s-section heading="Availability">
    <s-stack gap="small">
     <s-badge tone={campaignStatus==='Open'?'success':campaignStatus==='Closing'?'attention':'neutral'}>{campaignStatus==='Checking'&&timezone.error?'Schedule unavailable':campaignStatus}</s-badge>
     <Row label="Products">{collection.productsCount?.count??'—'}</Row>
     <Row label="Advance">{savedConfig.rate}%</Row>
     <Row label="Expected arrival">{savedConfig.arrival||'—'}</Row>
    </s-stack>
   </s-section>
   <s-section heading="Publishing">
    {form?.closingAt?<s-banner tone="warning">Finish closing the campaign in More actions before activating products.</s-banner>:
     <s-paragraph>Activate eligible products after configuring the campaign and verifying checkout. Pause products when the campaign ends.</s-paragraph>}
   </s-section>
  </s-stack></s-box>:null}
  {detailsEditor&&collection?<CatalogDetailsEditor kind="campaign" resource={collection} onSaved={res.reload} onClose={()=>setDetailsEditor(false)}/>:null}
  {remove?<ConfirmDialog title="Remove product" description={'Remove '+remove.title+' from this campaign? The product will remain in your catalog.'} onClose={()=>setRemove(null)} onConfirm={removeProduct} confirmLabel="Remove"/>:null}
  {closure?<ConfirmDialog title={closure==='close'?'Close campaign':'Reopen campaign'}
   description={closure==='close'?'Pause each dedicated product and close the campaign. Existing orders keep their current status.':'Reopen the campaign. Activate its products when they are ready to sell again.'}
   critical={closure==='close'} onClose={()=>setClosure(null)} onConfirm={changeClosure} confirmLabel={closure==='close'?'Close campaign':'Reopen'}/>:null}
 </s-page>;
}

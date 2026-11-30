import {t} from '../ui/i18n.mjs';
import {useState,useEffect,useRef} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import * as v from '../../../../shared/models/store-v2.mjs';
import {admin} from '../../../../shared/models/shopify.mjs';
import {CAMPAIGN_IMAGE_TYPES,COLLECTION_SORTS,campaignOrderDone,campaignProducts,moveCampaignProduct,updateCampaignDisplay} from '../../../../shared/models/campaign-display.mjs';
import {shortId,matchAny,formatCalendarDate} from '../ui/presentation.mjs';
import {BULK_LIMIT,toggleSelected,campaignScheduleState} from '../../../../shared/models/native-report.mjs';
import {Button,Field,Area,NumberField,Select,Check,Row,ErrorBanner,Empty,Loading,LocalTable,Search,ViewGroup,FilterChips,IndexControls,IndexPopover,ColumnOptions,SelectionActions,ResponsiveGrid,useTask,useReadList,useResource,usePagedList,toast,refreshReads,submitForm,ResourceMenu} from '../ui/Native.jsx';
import {ProductMedia} from './ProductMedia.jsx';
import {ProductVariants} from './ProductVariants.jsx';
const productId=id=>'gid://shopify/Product/'+id,collectionId=id=>'gid://shopify/Collection/'+id;
const productColumns=['Inventory','Variants','Vendor','Product type','Campaign','Advance'];
const campaignColumns=['Arrival','Products','Advance'];
const noProductFilters={vendor:'',productType:'',campaignId:''};
const productStatus=p=>p.status==='ACTIVE'&&v.productConfig(p)?.enabled?'Active':p.status==='ARCHIVED'?'Archived':'Draft';
const Status=({value})=><s-badge tone={value==='Active'?'success':value==='Draft'?'caution':'neutral'}>{value}</s-badge>;
const Item=({p,href='',id=''})=><s-stack direction="inline" alignItems="center" gap="base"><s-thumbnail size="small" src={p.featuredImage?.url||p.image?.url} alt={p.featuredImage?.altText||p.image?.altText||p.title}/>{href?<s-link id={id} href={href}>{p.title}</s-link>:<s-text type="strong">{p.title}</s-text>}</s-stack>;
export function ConfirmDialog({title,description,onClose,onConfirm,children=null,critical=false,confirmLabel='Confirm'}){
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
 return <s-modal ref={modal} heading={'Edit '+kind+' details'} onAfterHide={onClose}>
  <s-stack gap="base">
   <ErrorBanner error={task.error}/>
   <Field label="Title" value={draft.title} onChange={value=>change('title',value)} required/>
   <Area label="Description" details={t('catalog.editingDescriptionSaves')} value={draft.description} onChange={value=>change('description',value)}/>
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
    <s-section heading={isProduct?'Media and variants':'Products and schedule'}><s-paragraph>{isProduct?t('catalog.createDraftAdd'):t('catalog.addDedicatedPreorder')}</s-paragraph></s-section>
    <s-stack direction="inline" justifyContent="end" gap="base"><Button href={parent} disabled={task.busy}>Cancel</Button><Button primary type="submit" busy={task.busy} disabled={!form.title.trim()}>Create {label}</Button></s-stack>
   </s-stack>
  </s-form>
  <s-box slot="aside"><s-section heading="Status"><s-badge tone="caution">{isProduct?'Draft':'Not configured'}</s-badge><s-paragraph>{t('catalog.notAvailablePurchase')}</s-paragraph></s-section></s-box>
 </s-page>;
}
export const NewProductV2=()=> <CreateResourceV2 kind="product"/>;
export const NewCampaignV2=()=> <CreateResourceV2 kind="campaign"/>;
export function ProductsV2(){
 const task=useTask(),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState('All'),[selected,setSelected]=useState([]),[sort,setSort]=useState('updated'),[bulkAction,setBulkAction]=useState(null);
 const [filters,setFilters]=useState(noProductFilters),[draftFilters,setDraftFilters]=useState(noProductFilters);
 const [hiddenColumns,setHiddenColumns]=useState([]);
 useEffect(()=>{const timer=setTimeout(()=>{setSearch(query.trim());setSelected([]);},300);return()=>clearTimeout(timer);},[query]);
 const sorts={updated:['UPDATED_AT',true],title:['TITLE',false],inventory:['INVENTORY_TOTAL',true],vendor:['VENDOR',false]},[sortKey,reverse]=sorts[sort];
 const key=JSON.stringify([status,search,sort,filters]);
 const list=usePagedList(after=>v.listProducts(after,admin,{search,status,sort:sortKey,reverse,...filters}),'store-products:'+key);
 const campaignList=useReadList(()=>v.allCampaignsV2(),'store-campaigns'),campaigns=campaignList.data||[];
 const chosen=selected.filter(id=>list.rows.some(p=>p.id===id)),selectable=list.rows.slice(0,BULK_LIMIT),all=selectable.length>0&&selectable.every(p=>chosen.includes(p.id));
 const toggle=id=>setSelected(old=>toggleSelected(old,id));
 const finish=async action=>{const results=await v.bulk(chosen,action);const errors=results.filter(x=>!x.ok);setSelected([]);setBulkAction(null);list.reload();toast(results.length-errors.length+' products updated');if(errors.length)task.setError(errors.map(x=>shortId(x.id)+': '+x.error).join('; '));};
 const applyFilters=next=>{setFilters(next);setDraftFilters(next);setSelected([]);};
 const clearFilters=()=>{setQuery('');setSearch('');setStatus('All');applyFilters(noProductFilters);};
 const chips=[
  {key:'vendor',label:filters.vendor&&'Vendor · '+filters.vendor},
  {key:'productType',label:filters.productType&&'Type · '+filters.productType},
  {key:'campaignId',label:filters.campaignId&&'Campaign · '+(campaigns.find(c=>c.id===filters.campaignId)?.title||shortId(filters.campaignId))}
 ].filter(item=>item.label).map(item=>({...item,remove:()=>applyFilters({...filters,[item.key]:''})}));
 const filtered=!!search||status!=='All'||chips.length>0;
 const setView=value=>{setStatus(value);setSelected([]);};
 return <s-page heading="Products" inlineSize="large">
  <Button slot="primary-action" primary href="/products/new">Add product</Button>
  <Button slot="secondary-actions" busy={list.loading} onClick={list.reload}>Refresh</Button>
  <ErrorBanner error={list.error||task.error}/>
  <LocalTable label="Preorder products" hiddenColumns={hiddenColumns} busy={list.loading} error={!!list.error}
   nextPage={{hasNext:list.page?.hasNextPage,load:list.more}} resetKey={key}
   columns={[
    {label:'Selection',listSlot:'kicker',content:<Check compact label="Select up to 100 loaded products" checked={all} indeterminate={!all&&!!chosen.length} onChange={()=>setSelected(all?[]:selectable.map(x=>x.id))}/>},
    {label:'Product',listSlot:'primary'},{label:'Status',listSlot:'inline'},
    {label:'Inventory',format:'numeric'},{label:'Variants',format:'numeric'},'Vendor','Product type',
    {label:'Campaign',listSlot:'secondary'},{label:'Advance',format:'numeric'}
   ]}
   rows={list.rows.map(p=>{
    const cfg=v.productConfig(p);
    const id=shortId(p.id);
    return {key:p.id,linkId:'p-'+id,cells:[
     <Check compact label={'Select '+p.title} checked={chosen.includes(p.id)} disabled={!chosen.includes(p.id)&&chosen.length>=BULK_LIMIT} onChange={()=>toggle(p.id)}/>,
     <Item p={p} id={'p-'+id} href={'/products/'+id}/>,<Status value={productStatus(p)}/>,
     p.totalInventory??'—',p.variantsCount?.count??'—',p.vendor||'—',p.productType||'—',
     campaigns.find(c=>c.id===cfg.campaignId)?.title||'—',cfg.rate+'%'
    ]};
   })}
   filters={<IndexControls
    views={<ViewGroup label="Product views" value={status} options={['All','Active','Draft','Archived']} onChange={setView}/>}
    search={<Search label="Search products" value={query} onChange={setQuery}/>}
    tools={<><IndexPopover id="product-filters" label="Filter" icon="filter">
     <Field label="Vendor" value={draftFilters.vendor} onChange={vendor=>setDraftFilters(old=>({...old,vendor}))}/>
     <Field label="Product type" value={draftFilters.productType} onChange={productType=>setDraftFilters(old=>({...old,productType}))}/>
     <Select label="Campaign" value={draftFilters.campaignId} disabled={campaignList.loading} onChange={campaignId=>setDraftFilters(old=>({...old,campaignId}))}
      options={[{value:'',label:'All campaigns'},...campaigns.map(c=>({value:c.id,label:c.title}))]}/>
     <ErrorBanner error={campaignList.error}/>
     <Button primary commandFor="product-filters" command="--hide" onClick={()=>applyFilters({...draftFilters,vendor:draftFilters.vendor.trim(),productType:draftFilters.productType.trim()})}>Apply filters</Button>
    </IndexPopover><IndexPopover id="product-sort" label="Display options" icon="sort">
     <Select label="Sort products by" value={sort} onChange={value=>{setSort(value);setSelected([]);}}
      options={[{value:'updated',label:'Recently updated'},{value:'title',label:'Title A–Z'},{value:'inventory',label:'Inventory high to low'},{value:'vendor',label:'Vendor A–Z'}]}/>
     <s-divider/>
     <ColumnOptions labels={productColumns} hidden={hiddenColumns} onChange={setHiddenColumns}/>
    </IndexPopover></>}>
    <FilterChips items={chips} clear={()=>applyFilters(noProductFilters)}/>
    <SelectionActions count={chosen.length} onClear={()=>setSelected([])}>
     <Button onClick={()=>setBulkAction('publish')}>Set active</Button>
     <Button onClick={()=>setBulkAction('pause')}>Set draft</Button>
     <Button onClick={()=>setBulkAction('archive')}>Archive</Button>
    </SelectionActions>
   </IndexControls>}
   empty={filtered?'No matching products':'No preorder products yet'}
   emptyDescription={list.page?.hasNextPage?'More products may match on later pages.':filtered?t('catalog.differentSearchClear'):t('catalog.addDedicatedProduct')}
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
 const [mediaBusy,setMediaBusy]=useState(false),[variantsBusy,setVariantsBusy]=useState(false);
 const [mediaRevision,setMediaRevision]=useState(0),[variantsRevision,setVariantsRevision]=useState(0);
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
  await v.assignCampaign(product.id,campaign,admin,cfg.campaignId||null);
  res.reload();
  toast('Campaign updated');
 });
 const duplicate=()=>task.run(async()=>{
  const copy=await v.duplicateDraft(product.id,'product');
  toast('New draft created');
  loc.route('/products/'+shortId(copy.id));
 });
 const changeStatus=async action=>{await action(product.id);setConfirm(null);res.reload();toast('Product updated');};
 const busy=res.loading||task.busy||mediaBusy||variantsBusy||detailEditor||!!confirm;
 const unsaved=campaignDirty||termsDirty;
 const controlsDisabled=busy||unsaved;
 return <s-page heading={product?.title||'Product'} inlineSize="base">
  <s-link slot="breadcrumb-actions" href="/products">Products</s-link>
  {product?<>
   <Button slot="primary-action" primary disabled={controlsDisabled} onClick={()=>setDetailEditor(true)}>Edit details</Button>
   <Button slot="secondary-actions" disabled={controlsDisabled} onClick={()=>setConfirm(cfg.enabled?'pause':'publish')}>{cfg.enabled?'Set draft':'Set active'}</Button>
   <ResourceMenu id="product-actions" slot="secondary-actions" items={[
    {label:'Duplicate draft details',onClick:duplicate,disabled:controlsDisabled},
    {label:'Archive',tone:'critical',onClick:()=>setConfirm('archive'),disabled:controlsDisabled}
   ]}/>
  </>:null}
  <ErrorBanner error={res.error||task.error}/>
  {res.loading&&!product?<Loading/>:product?<s-stack gap="base">
   <s-section heading="Product details">
    <s-stack gap="base">
     <Item p={product}/>
     <s-paragraph>{product.description||t('catalog.addDescriptionHelp')}</s-paragraph>
    </s-stack>
   </s-section>
   {unsaved?<s-banner heading="Unsaved preorder changes">{t('catalog.saveDiscardPreorder')}</s-banner>:null}
   <ProductMedia key={'media:'+id} product={product}
    disabled={task.busy||variantsBusy||res.loading||detailEditor||!!confirm||unsaved}
    refreshKey={mediaRevision} onBusyChange={setMediaBusy}
    onSaved={()=>{setVariantsRevision(value=>value+1);res.reload();}}/>
   <ProductVariants key={'variants:'+id} product={product}
    disabled={task.busy||mediaBusy||res.loading||detailEditor||!!confirm||unsaved}
    refreshKey={variantsRevision} onBusyChange={setVariantsBusy}
    onSaved={()=>{setMediaRevision(value=>value+1);res.reload();}}/>
   <s-section heading="Preorder campaign">
    <s-stack gap="base">
     <Select label="Assigned campaign" value={campaign} disabled={cfg.enabled||busy} onChange={setCampaign} options={[{value:'',label:'Select campaign'},...campaigns.map(c=>({value:c.id,label:c.title}))]}/>
     <s-stack direction="inline" gap="small">
      <Button busy={task.busy} disabled={cfg.enabled||busy||!campaignDirty||termsDirty} onClick={saveCampaign}>Save campaign</Button>
      {campaignDirty?<Button variant="tertiary" disabled={busy} onClick={()=>setCampaign(cfg.campaignId||'')}>Discard assignment</Button>:null}
     </s-stack>
     {cfg.enabled?<s-text color="subdued">{t('catalog.productDraftChanging')}</s-text>:null}
    </s-stack>
   </s-section>
   <s-section heading="Product-specific terms" subheading={t('catalog.emptyFieldsInherit')}>
    <s-stack gap="base">
     <s-number-field label="Advance override" suffix="%" min={1} max={99} value={terms.rate} disabled={!editable||busy} onInput={e=>setTerms(x=>({...x,rate:e.currentTarget.value}))}/>
     <Field label="Expected arrival override" value={terms.arrival} disabled={!editable||busy} onChange={x=>setTerms(t=>({...t,arrival:x}))}/>
     <ResponsiveGrid columns="1fr 1fr">
      <s-date-field label="Opening date override" value={terms.opens} disabled={!editable||busy} onChange={e=>setTerms(t=>({...t,opens:e.currentTarget.value}))}/>
      <s-date-field label="Closing date override" value={terms.closes} disabled={!editable||busy} onChange={e=>setTerms(t=>({...t,closes:e.currentTarget.value}))}/>
     </ResponsiveGrid>
     <s-text color="subdued">{t('catalog.datesWithinCampaign')}</s-text>
     <s-stack direction="inline" gap="small">
      <Button disabled={busy||!editable||!termsDirty||campaignDirty} busy={task.busy} onClick={saveTerms}>Save terms</Button>
      {termsDirty?<Button variant="tertiary" disabled={busy} onClick={()=>setTerms(storedTerms)}>Discard terms</Button>:null}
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
   description={confirm==='publish'?t('catalog.activateNativePreorder'):t('catalog.stopPurchasesProduct')}
   onClose={()=>setConfirm(null)} onConfirm={()=>changeStatus({publish:v.publishProduct,pause:v.pauseProduct,archive:v.archiveProduct}[confirm])}
  />:null}
 </s-page>;
}
const loadShopTimezone=async()=>{const {shop}=await admin('query PreorderShopTimezone{shop{ianaTimezone}}');return shop.ianaTimezone;};
const collectionSortOptions=Object.entries(COLLECTION_SORTS).map(([value,label])=>({value,label}));
const campaignImageAccept=Object.keys(CAMPAIGN_IMAGE_TYPES).map(ext=>'.'+ext).join(',');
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
    const tone=status==='Open'?'success':['Closing','Not configured'].includes(status)?'caution':status==='Scheduled'?'info':'neutral';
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
   emptyDescription={filtered?'Try a different search or campaign status.':t('catalog.createCampaignSchedule')}
   emptyAction={filtered?<Button onClick={()=>{setQuery('');setView('All');}}>Clear search and filters</Button>:<Button primary href="/campaigns/new">Create campaign</Button>}
  />
 </s-page>;
}
function CampaignImageEditor({kind,collection,onClose,onSaved}){
 const modal=useRef(null),task=useTask();
 const [file,setFile]=useState(null),[source,setSource]=useState(''),[fileError,setFileError]=useState('');
 const [alt,setAlt]=useState(kind==='alt'?collection.image?.altText||'':'');
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 const close=()=>{if(modal.current?.hideOverlay)modal.current.hideOverlay();else onClose();};
 const save=()=>task.run(async()=>{
  await updateCampaignDisplay(collection.id,{kind,file,source,alt},collection);
  onSaved();
  close();
  toast(kind==='remove'?'Collection image removed':'Collection image saved');
 });
 const titles={upload:'Upload collection image',url:'Use a Shopify Files image',alt:'Edit image alt text',remove:'Remove collection image'};
 const disabled=kind==='upload'?!file:kind==='url'?!source.trim():kind==='alt'?alt.trim()===(collection.image?.altText||''):false;
 return <s-modal ref={modal} heading={titles[kind]} onAfterHide={onClose}>
  <s-stack gap="base">
   <ErrorBanner error={task.error}/>
   {kind==='upload'?<>
    <s-drop-zone label="Collection image" disabled={task.busy} accept={campaignImageAccept} error={fileError}
     onChange={event=>{setFile(Array.from(event.currentTarget.files||[])[0]||null);setFileError('');}}
     onDropRejected={()=>{setFile(null);setFileError('Choose a JPG, PNG, WebP, or GIF image.');}}/>
    <s-text color="subdued">{file?.name||'JPG, PNG, WebP, or GIF, up to 20 MB'}</s-text>
   </>:null}
   {kind==='url'?<s-url-field label="Shopify Files URL" value={source} disabled={task.busy} onInput={event=>setSource(event.currentTarget.value)} required/>:null}
   {kind==='remove'?<s-paragraph>{t('catalog.removeImageCampaign')}</s-paragraph>:<s-text-field label="Alt text" value={alt} disabled={task.busy}
    maxLength={512} onInput={event=>setAlt(event.currentTarget.value)}/>}
  </s-stack>
  <Button slot="primary-action" primary busy={task.busy} disabled={disabled} tone={kind==='remove'?'critical':undefined} onClick={save}>{kind==='remove'?'Remove':'Save'}</Button>
  <Button slot="secondary-actions" disabled={task.busy} onClick={close}>Cancel</Button>
 </s-modal>;
}

function CampaignProductPicker({collection,onClose,onSaved}){
 const modal=useRef(null),task=useTask();
 const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[selected,setSelected]=useState([]);
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 useEffect(()=>{const timer=setTimeout(()=>setSearch(query.trim()),300);return()=>clearTimeout(timer);},[query]);
 const list=usePagedList(after=>v.listProducts(after,admin,{search,status:'Draft'}),'campaign-picker:'+collection.id+':'+search);
 const eligible=list.rows.filter(product=>!v.productConfig(product).campaignId&&!v.productConfig(product).enabled);
 const close=()=>{if(modal.current?.hideOverlay)modal.current.hideOverlay();else onClose();};
 const add=()=>task.run(async()=>{
  const results=await v.bulk(selected,(id,api)=>v.assignCampaign(id,collection.id,api,null));
  const failed=results.filter(result=>!result.ok);
  if(results.length>failed.length){
   onSaved();
   toast(results.length-failed.length===1?'Product added':(results.length-failed.length)+' products added');
  }
  if(!failed.length){close();return;}
  setSelected(failed.map(result=>result.id));
  list.reload();
  throw Error(failed.map(result=>shortId(result.id)+': '+result.error).join(' · '));
 });
 return <s-modal ref={modal} heading="Add products" size="large" onAfterHide={onClose}>
  <s-stack gap="base">
   <s-text color="subdued">Choose unassigned draft preorder products.</s-text>
   <ErrorBanner error={task.error||list.error}/>
   <LocalTable label="Available preorder products" busy={list.loading} error={!!list.error} resetKey={search}
    nextPage={{hasNext:list.page?.hasNextPage,load:list.more}}
    columns={[{label:'Selection',listSlot:'kicker'}, {label:'Product',listSlot:'primary'},'Vendor']}
    rows={eligible.map(product=>({key:product.id,cells:[
     <Check compact label={'Select '+product.title} checked={selected.includes(product.id)} disabled={task.busy||!selected.includes(product.id)&&selected.length>=BULK_LIMIT}
      onChange={()=>setSelected(old=>toggleSelected(old,product.id))}/>,<Item p={product}/>,product.vendor||'—'
    ]}))}
    empty={list.page?.hasNextPage?'No eligible products on this page':'No available products'}
    emptyDescription={list.page?.hasNextPage?'Check the next page for more products.':t('catalog.searchAgainAdd')}
    filters={<Search label="Search draft preorder products" value={query} onChange={setQuery} disabled={task.busy}/>}
    footer={selected.length?<SelectionActions count={selected.length} onClear={()=>{if(!task.busy)setSelected([]);}}/>:null}/>
  </s-stack>
  <Button slot="primary-action" primary busy={task.busy} disabled={!selected.length} onClick={add}>Add {selected.length||''} {selected.length===1?'product':'products'}</Button>
  <Button slot="secondary-actions" disabled={task.busy} onClick={close}>Cancel</Button>
 </s-modal>;
}

export function CampaignV2({id}){
 const loc=useLocation(),task=useTask();
 const res=useResource(async()=>{
  const collection=await v.getCampaign(collectionId(id));
  return {...collection,listedProducts:await campaignProducts(collection)};
 },'campaign-display:'+id),collection=res.data;
 const timezone=useReadList(loadShopTimezone,'shop-timezone');
 const [form,setForm]=useState(null),[original,setOriginal]=useState(''),[digest,setDigest]=useState(null),[closure,setClosure]=useState(null);
 const [remove,setRemove]=useState(null),[detailsEditor,setDetailsEditor]=useState(false),[productSearch,setProductSearch]=useState('');
 const [imageEditor,setImageEditor]=useState(null),[sortOrder,setSortOrder]=useState(''),[browse,setBrowse]=useState(false);
 const [move,setMove]=useState(null),[moveJob,setMoveJob]=useState(null),[jobError,setJobError]=useState(''),[jobAttempt,setJobAttempt]=useState(0);
 useEffect(()=>{
  if(!collection)return;
  const cfg=v.campaignConfig(collection),snapshot={...cfg,rate:String(cfg.rate)};
  setForm(snapshot);
  setOriginal(JSON.stringify(snapshot));
  setDigest(collection.config?.compareDigest??null);
  setSortOrder(collection.sortOrder);
 },[collection]);
 useEffect(()=>{
  if(!moveJob)return;
  let active=true,checks=0;
  const check=async()=>{
   try{
    const done=await campaignOrderDone(moveJob);
    if(!active)return;
    if(done){setMoveJob(null);res.reload();toast('Product order saved');return;}
    if(++checks<8)timer=setTimeout(check,1200);
    else setJobError(t('catalog.shopifyStillUpdating'));
   }catch(error){if(active)setJobError(error instanceof Error?error.message:'Shopify could not check the product order.');}
  };
  let timer=setTimeout(check,600);
  return()=>{active=false;clearTimeout(timer);};
 },[moveJob,jobAttempt]);
 const dirty=!!form&&JSON.stringify(form)!==original;
 const sortDirty=!!collection&&!!sortOrder&&sortOrder!==collection.sortOrder;
 const locked=task.busy||res.loading||!!res.error||dirty||sortDirty||!form||!!moveJob||!!imageEditor||detailsEditor||!!move||browse;
 const change=(key,value)=>setForm(old=>({...old,[key]:value}));
 const discard=()=>{setForm(JSON.parse(original));task.setError('');};
 const saveSort=()=>task.run(async()=>{
  await updateCampaignDisplay(collection.id,{kind:'sort',sortOrder},collection);
  res.reload();
  toast('Collection sort saved');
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
  await v.assignCampaign(remove.id,'',admin,collection.id);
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
 const allMembers=collection?.listedProducts||[];
 const members=allMembers.map((product,index)=>({product,position:index+1})).filter(({product})=>matchAny([product.title,product.vendor,product.productType],productSearch));
 const saveMove=async()=>{
  const job=await moveCampaignProduct(collection.id,move.product.id,Number(move.position)-1,allMembers.map(p=>p.id));
  setMove(null);
  if(job.done){res.reload();toast('Product order saved');}
  else{setJobError('');setMoveJob(job.id);}
 };
 return <s-page heading={collection?.title||'Campaign'} inlineSize="base">
  <s-link slot="breadcrumb-actions" href="/campaigns">Campaigns</s-link>
  {collection?<>
   {dirty?<><Button slot="primary-action" primary busy={task.busy} disabled={res.loading} onClick={saveChanges}>Save changes</Button>
    <Button slot="secondary-actions" disabled={task.busy} onClick={discard}>Discard</Button></>:
    <Button slot="primary-action" primary disabled={locked} onClick={()=>setDetailsEditor(true)}>Edit details</Button>}
   <ResourceMenu id="campaign-actions" slot="secondary-actions" items={[
    {label:'Duplicate campaign details',onClick:duplicate,disabled:locked},
    {label:form?.closingAt?'Retry closure':form?.closedAt?'Reopen campaign':'Close campaign',onClick:()=>setClosure(form?.closedAt?'reopen':'close'),disabled:locked},
    {label:'Refresh campaign',onClick:res.reload,disabled:task.busy||res.loading||dirty||sortDirty||!!moveJob||!!imageEditor||detailsEditor||!!move}
   ]}/>
  </>:null}
  <ErrorBanner error={res.error||task.error}/>
  {res.error&&!collection?<Button onClick={res.reload}>Try again</Button>:null}
  {res.loading&&!collection?<Loading/>:collection&&form?<s-stack gap="base">
   <s-section heading="Collection details"><s-paragraph>{collection.description||t('catalog.addDescriptionCampaign')}</s-paragraph></s-section>
   {moveJob?<s-banner tone="info" heading="Updating the product order">
    {jobError?<s-stack gap="small"><s-text>{jobError}</s-text><Button onClick={()=>{setJobError('');setJobAttempt(count=>count+1);}}>Check product order</Button></s-stack>:null}
   </s-banner>:null}
   <LocalTable heading="Products" label="Campaign products" resetKey={id+'|'+productSearch+'|'+collection.sortOrder}
    columns={['Product',{label:'Status',listSlot:'inline'},'Vendor','Actions']}
    rows={members.map(({product,position})=>{
     const dedicated=v.isProduct(product),cfg=dedicated&&v.productConfig(product),productKey='campaign-product-'+shortId(product.id);
     return {key:product.id,linkId:dedicated?productKey:undefined,cells:[
      <Item p={product} id={productKey} href={dedicated?'/products/'+shortId(product.id):undefined}/>,
      dedicated?<Status value={productStatus(product)}/>:<s-badge tone="critical">Outside preorder catalog</s-badge>,product.vendor||'—',
      <s-stack direction="inline" gap="small">
       {collection.sortOrder==='MANUAL'&&allMembers.length>1?<Button variant="tertiary" disabled={locked} accessibilityLabel={'Move '+product.title}
        onClick={()=>setMove({product,position:String(position)})}>Move</Button>:null}
       {cfg?.campaignId===collection.id?<Button variant="tertiary" disabled={locked||cfg.enabled} accessibilityLabel={'Remove '+product.title}
        onClick={()=>setRemove(product)}>Remove</Button>:null}
      </s-stack>
     ]};
    })}
    filters={<s-stack gap="base">
     <IndexControls search={<Search label="Find assigned products" value={productSearch} onChange={setProductSearch}/>}
      tools={<Button onClick={()=>setBrowse(true)} disabled={locked}>Browse</Button>}/>
     <ResponsiveGrid>
      <Select label="Collection sort" value={sortOrder} onChange={setSortOrder} options={collectionSortOptions} disabled={task.busy||res.loading||!!res.error||dirty||!!moveJob||!!imageEditor||detailsEditor||!!move}/>
      {sortDirty?<s-stack direction="inline" gap="small" alignItems="end">
       <Button disabled={task.busy||res.loading||!!res.error||dirty} onClick={()=>setSortOrder(collection.sortOrder)}>Discard</Button>
       <Button primary busy={task.busy} disabled={res.loading||!!res.error||dirty} onClick={saveSort}>Save sort</Button>
      </s-stack>:null}
     </ResponsiveGrid>
    </s-stack>}
    empty={productSearch?'No matching products':'Add products'}
    emptyDescription={productSearch?'Try another search.':t('catalog.dedicatedPreorderProducts')}
    footer={allMembers.length?<s-text color="subdued">{members.length} of {allMembers.length} products</s-text>:null}/>
   <s-section heading="Schedule">
    <s-stack gap="base">
     <ResponsiveGrid columns="1fr 1fr">
      <s-date-field label="Opens" name="opens" value={form.opens} disabled={sortDirty||!!moveJob||task.busy||res.loading} onChange={e=>change('opens',e.currentTarget.value)} required/>
      <s-date-field label="Closes" name="closes" value={form.closes} disabled={sortDirty||!!moveJob||task.busy||res.loading} onChange={e=>change('closes',e.currentTarget.value)} required/>
     </ResponsiveGrid>
     <Field label="Expected arrival" name="arrival" value={form.arrival} disabled={sortDirty||!!moveJob||task.busy||res.loading} onChange={x=>change('arrival',x)} required/>
    </s-stack>
   </s-section>
   <s-section heading="Payment terms">
    <s-number-field label="Advance payment" name="rate" min={1} max={99} suffix="%" value={form.rate} disabled={sortDirty||!!moveJob||task.busy||res.loading} onInput={event=>change('rate',event.currentTarget.value)} required/>
   </s-section>
  </s-stack>:null}
  {savedConfig?<s-box slot="aside"><s-stack gap="base">
   <s-section heading="Collection image">
    <ResourceMenu slot="secondary-actions" id="campaign-image-actions" label={collection.image?'Change':'Add image'} items={[
     {label:'Upload image',onClick:()=>setImageEditor('upload'),disabled:locked},
     {label:'Use Shopify Files URL',onClick:()=>setImageEditor('url'),disabled:locked},
     collection.image?{label:'Edit alt text',onClick:()=>setImageEditor('alt'),disabled:locked}:null,
     collection.image?{label:'Remove image',tone:'critical',onClick:()=>setImageEditor('remove'),disabled:locked}:null
    ]}/>
    {collection.image?<s-image src={collection.image.url} alt={collection.image.altText||collection.title} aspectRatio="4/3" objectFit="contain" borderRadius="base"/>:<s-text color="subdued">No collection image</s-text>}
   </s-section>
   <s-section heading="Availability">
    <s-stack gap="small">
     <s-badge tone={campaignStatus==='Open'?'success':campaignStatus==='Closing'?'caution':'neutral'}>{campaignStatus==='Checking'&&timezone.error?'Schedule unavailable':campaignStatus}</s-badge>
     <Row label="Products">{collection.productsCount?.count??'—'}</Row>
     <Row label="Advance">{savedConfig.rate}%</Row>
     <Row label="Expected arrival">{savedConfig.arrival||'—'}</Row>
    </s-stack>
   </s-section>
   <s-section heading="Publishing">
    {form?.closingAt?<s-banner tone="warning">{t('catalog.finishClosingCampaign')}</s-banner>:
     <s-paragraph>{t('catalog.activateEligibleProducts')}</s-paragraph>}
   </s-section>
  </s-stack></s-box>:null}
  {detailsEditor&&collection?<CatalogDetailsEditor kind="campaign" resource={collection} onSaved={res.reload} onClose={()=>setDetailsEditor(false)}/>:null}
  {browse&&collection?<CampaignProductPicker collection={collection} onSaved={res.reload} onClose={()=>setBrowse(false)}/>:null}
  {imageEditor&&collection?<CampaignImageEditor kind={imageEditor} collection={collection} onSaved={res.reload} onClose={()=>setImageEditor(null)}/>:null}
  {move?<ConfirmDialog title="Move product" description={'Set a position for '+move.product.title+' in this collection.'}
   onClose={()=>setMove(null)} onConfirm={saveMove} confirmLabel="Move">
    <NumberField label="Position" value={move.position} min={1} max={allMembers.length} onChange={position=>setMove(current=>({...current,position}))} required/>
  </ConfirmDialog>:null}
  {remove?<ConfirmDialog title="Remove product" description={'Remove '+remove.title+' from this campaign? The product will remain in your catalog.'} onClose={()=>setRemove(null)} onConfirm={removeProduct} confirmLabel="Remove"/>:null}
  {closure?<ConfirmDialog title={closure==='close'?'Close campaign':'Reopen campaign'}
   description={closure==='close'?t('catalog.pauseEachDedicated'):t('catalog.reopenCampaignActivate')}
   critical={closure==='close'} onClose={()=>setClosure(null)} onConfirm={changeClosure} confirmLabel={closure==='close'?'Close campaign':'Reopen'}/>:null}
 </s-page>;
}

import {useState,useEffect,useRef} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import * as v from '../../../../shared/models/store-v2.mjs';
import {admin,format,toMinor} from '../../../../shared/models/shopify.mjs';
import {nativeIntent} from '../ui/entities.mjs';
import {shortId,matchAny,formatCalendarDate} from '../ui/presentation.mjs';
import {BULK_LIMIT,toggleSelected,campaignScheduleState} from '../../../../shared/models/native-report.mjs';
import {Button,Field,Area,NumberField,Select,Check,Row,ErrorBanner,Empty,Loading,LocalTable,Search,ViewGroup,IndexControls,IndexPopover,SelectionActions,ResponsiveGrid,useTask,useReadList,useResource,usePagedList,toast,refreshReads,submitForm,ResourceMenu} from '../ui/Native.jsx';
const productId=id=>'gid://shopify/Product/'+id,collectionId=id=>'gid://shopify/Collection/'+id;
const productStatus=p=>p.status==='ACTIVE'&&v.productConfig(p)?.enabled?'Active':p.status==='ARCHIVED'?'Archived':'Draft';
const Status=({value})=><s-badge tone={value==='Active'?'success':value==='Draft'?'attention':'neutral'}>{value}</s-badge>;
const Item=({p,href,id})=><s-stack direction="inline" alignItems="center" gap="base"><s-thumbnail size="small" src={p.featuredImage?.url||p.image?.url} alt={p.featuredImage?.altText||p.image?.altText||p.title}/>{href?<s-link id={id} href={href}>{p.title}</s-link>:<s-text type="strong">{p.title}</s-text>}</s-stack>;
export function ConfirmDialog({title,description,onClose,onConfirm,children,critical=false,confirmLabel='Confirm'}){
 const task=useTask(),modal=useRef(null);useEffect(()=>{modal.current?.showOverlay?.();},[]);
 return <s-modal ref={modal} heading={title} onHide={onClose}><s-stack gap="base"><ErrorBanner error={task.error}/><s-paragraph>{description}</s-paragraph>{children}</s-stack><Button slot="primary-action" primary tone={critical?'critical':undefined} busy={task.busy} onClick={()=>task.run(onConfirm)}>{confirmLabel}</Button><Button slot="secondary-actions" disabled={task.busy} onClick={()=>{modal.current?.hideOverlay?.();onClose();}}>Cancel</Button></s-modal>;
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
  <LocalTable label="Preorder products" busy={list.loading} error={!!list.error}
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
    tools={<IndexPopover id="product-sort" label="Sort" icon="sort">
     <Select label="Sort products by" value={sort} onChange={value=>{setSort(value);setSelected([]);}}
      options={[{value:'updated',label:'Recently updated'},{value:'title',label:'Title A–Z'},{value:'inventory',label:'Inventory high to low'},{value:'vendor',label:'Vendor A–Z'}]}/>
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
 const loc=useLocation();
 const res=useResource(()=>v.getProduct(productId(id)),'product:'+id),task=useTask(),campaigns=useReadList(()=>v.allCampaignsV2(),'store-campaigns').data||[],[campaign,setCampaign]=useState(''),[confirm,setConfirm]=useState(null),[terms,setTerms]=useState({rate:'',arrival:'',opens:'',closes:''});const p=res.data,cfg=p&&v.productConfig(p);
 useEffect(()=>{if(cfg){setCampaign(cfg.campaignId||'');setTerms({rate:String(cfg.overrides?.rate??''),arrival:cfg.overrides?.arrival||'',opens:cfg.overrides?.opens||'',closes:cfg.overrides?.closes||''});}},[p]);
 const saveTerms=()=>task.run(async()=>{await v.updateProductTerms(p.id,terms,p.config?.compareDigest??null);res.reload();toast('Preorder terms saved');});
 const duplicate=()=>task.run(async()=>{const copy=await v.duplicateDraft(p.id,'product');toast('New draft created');loc.route('/products/'+shortId(copy.id));});
 const edit=()=>task.run(async()=>{const result=await nativeIntent(shopify,'edit','Product',p.id);if(result!==null){refreshReads();res.reload();}});
 const run=async action=>{await action(p.id);setConfirm(null);res.reload();toast('Product updated');};
 return <s-page heading={p?.title||'Product'} inlineSize="base"><s-link slot="breadcrumb-actions" href="/products">Products</s-link>{p?<><Button slot="primary-action" primary busy={task.busy} onClick={edit}>Edit product</Button><Button slot="secondary-actions" onClick={()=>setConfirm(cfg.enabled?'pause':'publish')}>{cfg.enabled?'Set draft':'Set active'}</Button><ResourceMenu id="product-actions" slot="secondary-actions" items={[{label:'Duplicate draft details',onClick:duplicate},{label:'Archive',tone:'critical',onClick:()=>setConfirm('archive')}]}/></>:null}<ErrorBanner error={res.error||task.error}/>{res.loading&&!res.data?<Loading/>:p?<><s-section heading="Product details"><Button slot="secondary-actions" variant="tertiary" onClick={edit}>Edit in Shopify</Button><s-stack gap="base"><Item p={p}/><Row label="Inventory">{p.totalInventory??'—'}</Row><Row label="Variants">{p.variantsCount?.count??'—'}</Row><s-link href={'shopify:admin/products/'+shortId(p.id)}>Open Shopify product editor</s-link></s-stack></s-section><s-section heading="Variants" padding="none"><s-table><s-table-header-row><s-table-header listSlot="primary">Variant</s-table-header><s-table-header>SKU</s-table-header><s-table-header format="currency">Price</s-table-header></s-table-header-row><s-table-body>{p.variants.nodes.map(x=><s-table-row key={x.id}><s-table-cell><s-stack direction="inline" gap="small" alignItems="center"><s-thumbnail size="small" src={x.image?.url||p.featuredImage?.url} alt={x.title}/><s-text>{x.title==='Default Title'?'Default':x.title}</s-text></s-stack></s-table-cell><s-table-cell>{x.sku||'—'}</s-table-cell><s-table-cell>{format(toMinor(x.price,p.currency),p.currency)}</s-table-cell></s-table-row>)}</s-table-body></s-table></s-section><s-section heading="Preorder"><s-stack gap="base"><Select label="Campaign" value={campaign} onChange={setCampaign} options={[{value:'',label:'Select campaign'},...campaigns.map(c=>({value:c.id,label:c.title}))]}/><Button busy={task.busy} disabled={cfg.enabled||campaign===(cfg.campaignId||'')} onClick={()=>task.run(async()=>{await v.assignCampaign(p.id,campaign);res.reload();toast('Campaign updated');})}>Save campaign</Button><Row label="Current purchase option advance">{cfg.planId?cfg.rate+'%':'Not configured'}</Row><Row label="Current expected arrival">{cfg.arrival||'Set by campaign'}</Row><Row label="Purchase option">{cfg.planId?'Configured':'Not configured'}</Row>{cfg.enabled?<s-text color="subdued">Pause this product before changing campaign or purchase terms.</s-text>:null}</s-stack></s-section><s-section heading="Product-specific terms"><s-stack gap="base"><s-paragraph>Leave blank to inherit campaign rules. Changes take effect on the next activation.</s-paragraph><s-number-field label="Advance override (%)" min={1} max={99} value={terms.rate} disabled={p.status!=='DRAFT'||cfg.enabled} onInput={e=>setTerms(x=>({...x,rate:e.currentTarget.value}))}/><Field label="Expected arrival override" value={terms.arrival} disabled={p.status!=='DRAFT'||cfg.enabled} onChange={x=>setTerms(t=>({...t,arrival:x}))}/><s-date-field label="Opening date override" value={terms.opens} disabled={p.status!=='DRAFT'||cfg.enabled} onChange={e=>setTerms(t=>({...t,opens:e.currentTarget.value}))}/><s-date-field label="Closing date override" value={terms.closes} disabled={p.status!=='DRAFT'||cfg.enabled} onChange={e=>setTerms(t=>({...t,closes:e.currentTarget.value}))}/><s-text color="subdued">Dates must be within the campaign. Shopify Flow or a manual pause is required to stop checkout at the deadline.</s-text><Button disabled={res.loading||p.status!=='DRAFT'||cfg.enabled||terms.rate===String(cfg.overrides?.rate??'')&&terms.arrival===(cfg.overrides?.arrival||'')&&terms.opens===(cfg.overrides?.opens||'')&&terms.closes===(cfg.overrides?.closes||'')} busy={task.busy} onClick={saveTerms}>Save terms</Button></s-stack></s-section><s-box slot="aside"><s-stack gap="base"><s-section heading="Status"><Status value={productStatus(p)}/><s-paragraph>Dedicated preorder product.</s-paragraph></s-section><s-section heading="Product organization"><s-stack gap="small"><Row label="Vendor">{p.vendor||'—'}</Row><Row label="Product type">{p.productType||'—'}</Row><Row label="Campaign">{campaigns.find(c=>c.id===cfg.campaignId)?.title||'Not assigned'}</Row></s-stack></s-section><s-section heading="Publishing"><Row label="Purchase option">{p.requiresSellingPlan?'Required':'Not required'}</Row><Row label="Template">{p.templateSuffix||'Default'}</Row></s-section></s-stack></s-box></>:null}{confirm?<ConfirmDialog title={confirm==='publish'?'Activate preorder product':confirm==='pause'?'Pause product':'Archive product'} description={confirm==='publish'?'Publish with the native Shopify purchase option. A supported gateway and approved checkout setup are required.':'This stops new purchases of this product. Existing orders are unchanged.'} onClose={()=>setConfirm(null)} onConfirm={()=>run({publish:v.publishProduct,pause:v.pauseProduct,archive:v.archiveProduct}[confirm])}/>:null}</s-page>;
}
const loadShopTimezone=async()=>{const {shop}=await admin('query PreorderShopTimezone{shop{ianaTimezone}}');return shop.ianaTimezone;};
export function CampaignsV2(){
 const [q,setQ]=useState(''),[state,setState]=useState('All'),list=usePagedList(after=>v.listCampaigns(after),'campaign-collections'),timezone=useReadList(loadShopTimezone,'shop-timezone');
 const day=timezone.data?v.shopDay(timezone.data):null,campaignState=cfg=>!day&&timezone.error?'Unavailable':campaignScheduleState(cfg,day);
 const rows=list.rows.filter(c=>matchAny([c.title],q)&&(state==='All'||campaignState(v.campaignConfig(c))===state));
 const filtered=!!q.trim()||state!=='All';
 const nextPage={hasNext:list.page?.hasNextPage,load:list.more};
 return <s-page heading="Campaigns" inlineSize="large">
  <Button slot="primary-action" primary href="/campaigns/new">Create campaign</Button>
  <Button slot="secondary-actions" busy={list.loading} onClick={list.reload}>Refresh</Button>
  <ErrorBanner error={list.error||timezone.error}/>
  <LocalTable label="Campaigns" busy={list.loading} error={!!list.error} nextPage={nextPage} resetKey={q+'|'+state}
   columns={[
    {label:'Campaign',listSlot:'primary'},{label:'Status',listSlot:'inline'},'Opens','Closes','Arrival',
    {label:'Products',format:'numeric'},{label:'Advance',format:'numeric'}
   ]}
   rows={rows.map(c=>{
    const cfg=v.campaignConfig(c);
    const id=shortId(c.id),status=campaignState(cfg);
    const tone=status==='Open'?'success':['Closing','Not configured'].includes(status)?'attention':status==='Scheduled'?'info':'neutral';
    return {key:c.id,linkId:'c-'+id,cells:[
     <Item p={c} id={'c-'+id} href={'/campaigns/'+id}/>,<s-badge tone={tone}>{status}</s-badge>,
     formatCalendarDate(cfg.opens),formatCalendarDate(cfg.closes),cfg.arrival||'—',c.productsCount?.count??'—',cfg.rate+'%'
    ]};
   })}
   filters={<IndexControls
    views={<ViewGroup label="Campaign views" value={state} options={['All','Open','Scheduled','Closing','Closed','Not configured']} onChange={setState}/>}
    search={<Search label="Search campaigns" value={q} onChange={setQ}/>}
   />}
   empty={filtered?'No matching campaigns':'No campaigns yet'}
   emptyDescription={nextPage.hasNext?'More campaigns may match on later pages.':filtered?'Try a different search or campaign status.':'Create a campaign to set the dates and payment terms for a group of preorder products.'}
   emptyAction={nextPage.hasNext?<Button busy={list.loading} onClick={list.more}>Search more campaigns</Button>:filtered?<Button onClick={()=>{setQ('');setState('All');}}>Clear search and filters</Button>:<Button primary href="/campaigns/new">Create campaign</Button>}
  />
 </s-page>;
}
export function CampaignV2({id}){
 const loc=useLocation();
 const res=useResource(()=>v.getCampaign(collectionId(id)),'campaign:'+id),task=useTask(),[form,setForm]=useState(null),[original,setOriginal]=useState(''),[digest,setDigest]=useState(null),[closure,setClosure]=useState(null),c=res.data;
 useEffect(()=>{if(c){const cfg=v.campaignConfig(c);setForm({...cfg,rate:String(cfg.rate)});setOriginal(JSON.stringify({...cfg,rate:String(cfg.rate)}));setDigest(c.config?.compareDigest??null);}},[c]);
 const change=(key,value)=>setForm(old=>({...old,[key]:value}));
 const edit=()=>task.run(async()=>{const result=await nativeIntent(shopify,'edit','Collection',c.id);if(result!==null){refreshReads();res.reload();}});
 const assign=()=>task.run(async()=>{const selected=await shopify.resourcePicker({type:'product',multiple:50,action:'add',filter:{query:'tag:'+v.PRODUCT_TAG}});if(!selected?.length)return;const results=await v.bulk(selected.map(x=>x.id),(pid,api)=>v.assignCampaign(pid,c.id,api));res.reload();const errors=results.filter(x=>!x.ok);if(errors.length)throw Error(errors.map(x=>shortId(x.id)+': '+x.error).join('; '));toast('Products added');});
 const [remove,setRemove]=useState(null);
 const duplicate=()=>task.run(async()=>{const copy=await v.duplicateDraft(c.id,'campaign');toast('Campaign copy created');loc.route('/campaigns/'+shortId(copy.id));});
 const changeClosure=async()=>{try{if(closure==='close'){const result=await v.closeCampaign(c.id,digest);toast(result.paused+' products reviewed and paused');}else{await v.reopenCampaign(c.id,digest);toast('Campaign reopened; products remain inactive');}}finally{setClosure(null);res.reload();}};
 const removeProduct=async()=>{const p=await v.getProduct(remove.id);if(v.productConfig(p).campaignId!==c.id)throw Error('This product is no longer assigned to the current campaign. Refresh before continuing.');await v.assignCampaign(p.id,'');setRemove(null);res.reload();toast('Product removed');};
 const saveChanges=async()=>{if(res.loading)throw Error('Wait for the current refresh to finish.');const saved=await v.updateCampaign(c.id,form,admin,digest);const next={...saved,rate:String(saved.rate)};setForm(next);setOriginal(JSON.stringify(next));res.reload();toast('Campaign saved');};
 
 return <s-page heading={c?.title||'Campaign'} inlineSize="base"><s-link slot="breadcrumb-actions" href="/campaigns">Campaigns</s-link>{c?<><Button slot="secondary-actions" busy={task.busy} disabled={res.loading||form&&JSON.stringify(form)!==original} onClick={edit}>Edit collection</Button><ResourceMenu id="campaign-actions" slot="secondary-actions" items={[{label:'Duplicate campaign details',onClick:duplicate,disabled:res.loading||JSON.stringify(form)!==original},{label:form?.closingAt?'Retry closure':form?.closedAt?'Reopen campaign':'Close campaign',onClick:()=>setClosure(form?.closedAt?'reopen':'close'),disabled:res.loading||JSON.stringify(form)!==original}]}/></>:null}<ErrorBanner error={res.error||task.error}/>{res.loading&&!res.data?<Loading/>:c&&form?<><s-section heading="Campaign details"><Item p={c}/><s-link href={'shopify:admin/collections/'+shortId(c.id)}>Open Shopify collection</s-link></s-section><s-section heading="Products" padding="none"><Button slot="secondary-actions" onClick={assign} busy={task.busy} disabled={res.loading||JSON.stringify(form)!==original}>Browse</Button>{c.products.nodes.length?<s-table><s-table-header-row><s-table-header>Product</s-table-header><s-table-header>Status</s-table-header><s-table-header>Actions</s-table-header></s-table-header-row><s-table-body>{c.products.nodes.map(p=><s-table-row key={p.id}><s-table-cell><Item p={p} href={v.isProduct(p)?'/products/'+shortId(p.id):'shopify:admin/products/'+shortId(p.id)}/></s-table-cell><s-table-cell>{v.isProduct(p)?<Status value={productStatus(p)}/>:<s-badge tone="critical">Not a preorder</s-badge>}</s-table-cell><s-table-cell>{v.isProduct(p)&&v.productConfig(p).campaignId===c.id?<Button variant="tertiary" disabled={task.busy||res.loading||v.productConfig(p).enabled||JSON.stringify(form)!==original} onClick={()=>setRemove(p)}>Remove</Button>:null}</s-table-cell></s-table-row>)}</s-table-body></s-table>:<Empty title="Add products" description="Select your dedicated preorder products."/>}{c.products.pageInfo.hasNextPage?<s-text color="subdued">Showing the first 100 products.</s-text>:null}</s-section><s-form onSubmit={e=>submitForm(e,task,saveChanges)} onReset={()=>{setForm(JSON.parse(original));task.setError('');}}><s-stack gap="base"><s-section heading="Schedule"><s-stack gap="base"><s-date-field label="Opens" name="opens" value={form.opens} onChange={e=>change('opens',e.currentTarget.value)} required/><s-date-field label="Closes" name="closes" value={form.closes} onChange={e=>change('closes',e.currentTarget.value)} required/><Field label="Expected arrival" name="arrival" value={form.arrival} onChange={x=>change('arrival',x)} required/></s-stack></s-section><s-section heading="Payment"><NumberField label="Advance (%)" name="rate" min={1} max={99} value={form.rate} onChange={x=>change('rate',x)} required/></s-section><s-stack direction="inline" justifyContent="end" gap="base"><Button type="reset" disabled={task.busy||JSON.stringify(form)===original}>Discard</Button><Button primary type="submit" disabled={task.busy||res.loading||JSON.stringify(form)===original} busy={task.busy}>Save changes</Button></s-stack></s-stack></s-form><s-box slot="aside"><s-section heading="Publishing">{form.closingAt?<s-banner tone="warning">Closure is incomplete. New activation is blocked; retry closure from More actions.</s-banner>:form.closedAt?<s-badge tone="attention">Closed manually</s-badge>:null}<s-paragraph>Activate each product once the campaign and native checkout are ready. Pause products when the campaign ends.</s-paragraph></s-section></s-box></>:null}{remove?<ConfirmDialog title="Remove product" description={'Remove '+remove.title+' from this campaign? The dedicated product will remain in your catalog.'} onClose={()=>setRemove(null)} onConfirm={removeProduct} confirmLabel="Remove"/>:null}{closure?<ConfirmDialog title={closure==='close'?'Close campaign':'Reopen campaign'} description={closure==='close'?'Pause every dedicated member before marking the campaign closed. Existing orders are unchanged.':'Remove the manual closure flag. Products remain inactive until explicitly activated.'} critical={closure==='close'} onClose={()=>setClosure(null)} onConfirm={changeClosure} confirmLabel={closure==='close'?'Close campaign':'Reopen'}/>:null}</s-page>;
}

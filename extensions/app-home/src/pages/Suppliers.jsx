import {useState} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {suppliers,changeSupplier} from '../../../../shared/models/suppliers.mjs';
import {listPurchases,purchaseName,purchaseStatus} from '../../../../shared/models/purchase-orders.mjs';
import {PurchaseVariantPicker} from './StorePurchases.jsx';
import {ConfirmDialog} from './StoreCatalog.jsx';
import {Button,Field,Area,NumberField,LocalTable,Search,ViewGroup,IndexControls,ErrorBanner,Loading,ResponsiveGrid,useReadList,useTask,toast} from '../ui/Native.jsx';
import {matchAny,formatCalendarDate} from '../ui/presentation.mjs';
const root='/procurement/suppliers';
export function SuppliersV2(){
 const res=useReadList(suppliers,'suppliers'),[query,setQuery]=useState(''),[view,setView]=useState('Active');
 const rows=(res.data?.suppliers||[]).filter(s=>(view==='All'||(view==='Archived')===!!s.archivedAt)&&matchAny([s.name,s.contact,s.email,s.country,...s.variants.map(v=>v.sku)],query)).sort((a,b)=>a.name.localeCompare(b.name));
 return <s-page heading="Suppliers" inlineSize="large"><s-link slot="breadcrumb-actions" href="/procurement">Procurement</s-link>
  <Button slot="primary-action" primary href={root+'/new'}>Add supplier</Button><Button slot="secondary-actions" busy={res.loading} onClick={res.reload}>Refresh</Button>
  <ErrorBanner error={res.error}/><LocalTable label="Suppliers" busy={res.loading} error={!!res.error} columns={['Supplier','Contact','Country','Currency','Lead time','Products','Status']}
   rows={rows.map(s=>({key:s.id,linkId:s.id,cells:[<s-link id={s.id} href={root+'/'+s.id}>{s.name}</s-link>,s.contact||s.email||'—',s.country||'—',s.currency,s.leadDays+' days',s.variants.length,<s-badge>{s.archivedAt?'Archived':'Active'}</s-badge>]}))}
   filters={<IndexControls views={<ViewGroup value={view} options={['Active','Archived','All']} onChange={setView}/>} search={<Search label="Search suppliers" value={query} onChange={setQuery}/>}/>}
   resetKey={view+query} empty="No matching suppliers" emptyDescription="Add supplier contact details, purchasing terms and product mappings."/>
 </s-page>;
}
const blank={name:'',email:'',phone:'',contact:'',country:'',currency:'BDT',leadDays:'0',terms:'',notes:'',variants:Array.from([])};
export function SupplierV2({id}){
 const res=useReadList(suppliers,'suppliers');
 if(!res.data||res.error)return <s-page heading="Supplier"><ErrorBanner error={res.error}/>{res.error?<Button onClick={res.reload}>Try again</Button>:<Loading/>}</s-page>;
 const supplier=res.data.suppliers.find(s=>s.id===id);
 if(id!=='new'&&!supplier)return <s-page heading="Supplier unavailable"><Button href={root}>View suppliers</Button></s-page>;
 return <SupplierEditor key={id+res.data.digest} supplier={supplier} digest={res.data.digest} reload={res.reload}/>;
}
function SupplierEditor({supplier,digest,reload}){
 const loc=useLocation(),task=useTask(),[id]=useState(()=>supplier?.id||crypto.randomUUID().replace(/-/g,''));
 const [draft,setDraft]=useState(supplier||blank),[picker,setPicker]=useState(false),[archive,setArchive]=useState(false);
 const change=(key,value)=>setDraft(old=>({...old,[key]:value}));
 const purchases=useReadList(()=>supplier?listPurchases():Promise.resolve([]),'supplier-purchases:'+id);
 const history=(purchases.data||[]).filter(p=>p.supplierId===id);
 const save=()=>task.run(async()=>{await changeSupplier({kind:'save',id,input:draft},digest);toast('Supplier saved');reload();if(!supplier)loc.route(root+'/'+id);});
 return <s-page heading={supplier?.name||'Add supplier'} inlineSize="base"><s-link slot="breadcrumb-actions" href={root}>Suppliers</s-link>
  <Button slot="primary-action" primary busy={task.busy} onClick={save}>Save</Button>
  {supplier?<Button slot="secondary-actions" disabled={task.busy||JSON.stringify(draft)!==JSON.stringify(supplier)} onClick={()=>setArchive(true)}>{supplier.archivedAt?'Restore':'Archive'}</Button>:null}
  <ErrorBanner error={task.error}/><s-stack gap="base">
   <s-section heading="Supplier details"><s-stack gap="base"><Field label="Supplier name" value={draft.name} onChange={v=>change('name',v)} required/>
    <ResponsiveGrid columns="1fr 1fr"><Field label="Contact person" value={draft.contact} onChange={v=>change('contact',v)}/><Field label="Country" value={draft.country} onChange={v=>change('country',v)}/>
     <Field label="Email" value={draft.email} onChange={v=>change('email',v)}/><Field label="Phone" value={draft.phone} onChange={v=>change('phone',v)}/></ResponsiveGrid>
   </s-stack></s-section>
   <s-section heading="Purchasing terms"><s-stack gap="base"><ResponsiveGrid columns="1fr 1fr"><Field label="Currency code" value={draft.currency} onChange={v=>change('currency',v)}/><NumberField label="Typical lead time in days" value={draft.leadDays} onChange={v=>change('leadDays',v)} max={730}/></ResponsiveGrid>
    <Area label="Payment terms" value={draft.terms} onChange={v=>change('terms',v)}/><Area label="Internal notes" value={draft.notes} onChange={v=>change('notes',v)}/></s-stack></s-section>
   <LocalTable heading="Supplied products" label="Supplied products" columns={['Product','SKU','Actions']} rows={draft.variants.map(v=>({key:v.id,cells:[[v.title,v.variant].filter(Boolean).join(' · '),v.sku||'—',<Button disabled={task.busy} onClick={()=>change('variants',draft.variants.filter(x=>x.id!==v.id))}>Remove</Button>]}))}
    filters={<Button disabled={task.busy||draft.variants.length>=200} onClick={()=>setPicker(true)}>Browse variants</Button>} empty="No products mapped"/>
   {supplier?<><ErrorBanner error={purchases.error}/><LocalTable heading="Purchase history" label="Supplier purchases" busy={purchases.loading} error={!!purchases.error} columns={['Purchase order','Status','Expected arrival']}
    rows={history.map(p=>({key:p.id,cells:[<s-link href={'/procurement/'+p.id}>{purchaseName(p.id)}</s-link>,purchaseStatus(p),formatCalendarDate(p.arrival)]}))} empty="No linked purchase orders"/></>:null}
  </s-stack>
  {picker?<PurchaseVariantPicker existing={draft.variants.map(v=>v.id)} limitOverride={200} onAdd={items=>change('variants',[...draft.variants,...items])} onClose={()=>setPicker(false)}/>:null}
  {archive?<ConfirmDialog title={supplier.archivedAt?'Restore supplier':'Archive supplier'} description={supplier.archivedAt?'Make this supplier available for new purchase orders.':'Existing purchase orders keep their supplier details. This supplier will be hidden from new selections.'} onClose={()=>setArchive(false)} onConfirm={async()=>{await changeSupplier({kind:supplier.archivedAt?'restore':'archive',id},digest);setArchive(false);reload();}}/>:null}
 </s-page>;
}

import {render} from 'preact';
import {useState} from 'preact/hooks';
import {getProduct} from '../../../shared/models/store-v2.mjs';
import {ProductMedia} from '../../app-home/src/pages/ProductMedia.jsx';
import {ProductVariants} from '../../app-home/src/pages/ProductVariants.jsx';
import {Button,Select,Loading,ErrorBanner,useReadList} from '../../app-home/src/ui/Native.jsx';
function Actions(){
 const id=shopify.data?.selected?.[0]?.id,res=useReadList(()=>id?getProduct(id):Promise.reject(Error('Select a dedicated preorder product.')),'native-product-action:'+id),[panel,setPanel]=useState('media'),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const saved=()=>{setRevision(x=>x+1);res.reload();};
 return <s-admin-action heading={'Aura Preorders'+(res.data?' · '+res.data.title:'')}><s-stack gap="base"><ErrorBanner error={res.error}/>{!res.data?res.loading?<Loading/>:null:<>
  <Select label="Product action" disabled={busy} value={panel} onChange={setPanel} options={[{value:'media',label:'Media'},{value:'variants',label:'Variants and prices'}]}/>
  {panel==='media'?<ProductMedia product={res.data} disabled={res.loading} refreshKey={revision} onSaved={saved} onBusyChange={setBusy}/>:<ProductVariants product={res.data} disabled={res.loading} refreshKey={revision} onSaved={saved} onBusyChange={setBusy}/>}
 </>}</s-stack><Button slot="secondary-actions" disabled={busy} onClick={()=>shopify.close()}>Close</Button></s-admin-action>;
}
export default async()=>{render(<Actions/>,document.body);};

import {useEffect,useRef,useState} from 'preact/hooks';
import {PRODUCT_MEDIA_FILE_TYPES,addProductMediaFiles,addProductMediaUrl,getProductMedia,moveProductMedia,productMediaJobDone,removeProductMedia,removingRequiredImage,updateProductMediaAlt} from '../../../../shared/models/product-media.mjs';
import {Button,Empty,ErrorBanner,ResourceMenu,ResponsiveGrid,Select,toast,useReadList,useTask} from '../ui/Native.jsx';

const mediaTypes={IMAGE:'Image',VIDEO:'Video',EXTERNAL_VIDEO:'External video',MODEL_3D:'3D model'};
const mediaStates={UPLOADED:'Processing',PROCESSING:'Processing',FAILED:'Failed'};

function MediaDialog({mode,busy,disabled,error,onClose,onSave}){
 const modal=useRef(null);
 const [source,setSource]=useState('');
 const [mediaType,setMediaType]=useState('IMAGE');
 const [alt,setAlt]=useState(mode.item?.alt||'');
 useEffect(()=>{modal.current?.showOverlay?.();},[]);
 const close=()=>{if(modal.current?.hideOverlay)modal.current.hideOverlay();else onClose();};
 const titles={url:'Add media from URL',alt:'Edit alt text',remove:'Remove product media'};
 const labels={url:'Add media',alt:'Save',remove:'Remove'};
 const incomplete=mode.kind==='url'?!source.trim():mode.kind==='alt'?alt.trim()===(mode.item.alt||''):false;
 const preview=mode.item?.image?.url||mode.item?.preview?.image?.url;
 const submit=async()=>{
  if(await onSave({source,mediaType,alt}))close();
 };
 return <s-modal ref={modal} heading={titles[mode.kind]} onAfterHide={onClose}>
  <s-stack gap="base">
   <ErrorBanner error={error}/>
   {preview?<s-thumbnail size="large" src={preview} alt={mode.item.alt||'Selected product media'}/>:null}
   {mode.kind==='url'?<>
    <Select label="Media type" value={mediaType} disabled={busy} onChange={setMediaType} options={[{label:'Image',value:'IMAGE'},{label:'YouTube or Vimeo video',value:'EXTERNAL_VIDEO'}]}/>
    <s-url-field label={mediaType==='IMAGE'?'Image URL':'Video URL'} value={source} required disabled={busy} onInput={event=>setSource(event.currentTarget.value)}/>
   </>:null}
   {mode.kind==='url'||mode.kind==='alt'?<s-text-field label="Alt text" value={alt} maxLength={512} disabled={busy}
    details="Describe what the media shows." onInput={event=>setAlt(event.currentTarget.value)}/>:null}
   {mode.kind==='remove'?<s-paragraph>Remove this item from the product gallery and any of this product’s variants using it. The file stays in Shopify Files.</s-paragraph>:null}
  </s-stack>
  <Button slot="primary-action" primary busy={busy} tone={mode.kind==='remove'?'critical':undefined} disabled={disabled||incomplete} onClick={submit}>{labels[mode.kind]}</Button>
  <Button slot="secondary-actions" disabled={busy} onClick={close}>Cancel</Button>
 </s-modal>;
}

export function ProductMedia({product,disabled=false,onSaved,onBusyChange,refreshKey=0}){
 const gallery=useReadList(()=>getProductMedia(product.id),'product-media:'+product.id+':'+refreshKey);
 const task=useTask();
 const [editor,setEditor]=useState(null);
 const [job,setJob]=useState(null);
 const [jobCheck,setJobCheck]=useState(0);
 const [jobMessage,setJobMessage]=useState('');
 const reload=useRef(gallery.reload);
 reload.current=gallery.reload;
 const notify=useRef(onSaved);
 notify.current=onSaved;
 const media=gallery.data?.media||[];
 const processing=media.filter(item=>item.status==='PROCESSING'||item.status==='UPLOADED').map(item=>item.id).join(',');
 const saving=task.busy||!!job;
 const locked=disabled||saving||gallery.loading&&!gallery.data||!!gallery.error;
 useEffect(()=>{onBusyChange?.(saving);},[onBusyChange,saving]);
 useEffect(()=>()=>onBusyChange?.(false),[onBusyChange]);
 useEffect(()=>{
  if(!processing||job||task.busy)return;
  let checks=0;
  const timer=setInterval(()=>{
   reload.current();
   if(++checks===8)clearInterval(timer);
  },1500);
  return()=>clearInterval(timer);
 },[processing,job,task.busy]);
 useEffect(()=>{
  if(!job)return;
  let active=true,checks=0,timer;
  setJobMessage('');
  const check=async()=>{
   try{
    const done=await productMediaJobDone(job);
    if(!active)return;
    if(done){
     setJob(null);
     reload.current();
     notify.current?.();
     toast('Media order updated');
    }else if(++checks<7)timer=setTimeout(check,1000);
    else setJobMessage('Shopify is still updating the media order.');
   }catch(error){if(active)setJobMessage(error.message);}
  };
  timer=setTimeout(check,500);
  return()=>{active=false;clearTimeout(timer);};
 },[job,jobCheck]);

 const order=()=>media.map(item=>item.id);
 const open=(kind,item)=>{task.setError('');setEditor({kind,item,order:order()});};
 const pickFiles=()=>task.run(async()=>{
  const activity=await shopify.intents.invoke({action:'pick',type:'shopify/File',data:{mediaTypes:PRODUCT_MEDIA_FILE_TYPES,multiSelect:true,unselectedFiles:order()}});
  const result=activity?.complete?await activity.complete:activity;
  if(result?.code==='closed')return;
  if(result?.code!=='ok')throw Error('Shopify did not return a file selection. Try again or add media from a URL.');
  if(await addProductMediaFiles(product.id,result.data?.ids)){
   gallery.reload();
   onSaved?.();
   toast('Media added');
  }
 });
 const save=async values=>{
  if(disabled)return false;
  const saved=await task.run(async()=>{
   if(editor.kind==='url')await addProductMediaUrl(product.id,values.source,values.mediaType,values.alt);
   if(editor.kind==='alt')await updateProductMediaAlt(product.id,editor.item.id,values.alt,editor.item.alt);
   if(editor.kind==='remove')await removeProductMedia(product.id,editor.item.id,editor.order);
  });
  gallery.reload();
  if(saved){
   onSaved?.();
   toast(editor.kind==='remove'?'Media removed from product':editor.kind==='alt'?'Alt text saved':'Media submitted to Shopify');
  }
  return saved;
 };
 const move=(item,position)=>task.run(async()=>{
  const next=await moveProductMedia(product.id,item.id,position,order());
  if(!next.done){setJob(next.id);return;}
  gallery.reload();
  onSaved?.();
  toast('Media order updated');
 });

 return <s-section heading="Media">
  <Button slot="secondary-actions" disabled={locked} onClick={pickFiles}>Add media</Button>
  <Button slot="secondary-actions" disabled={locked} onClick={()=>open('url')}>Add from URL</Button>
  <s-stack gap="base">
   <ErrorBanner error={gallery.error||(!editor?task.error:'')}/>
   {gallery.error||processing||(!editor&&task.error)?<Button busy={gallery.loading} disabled={saving} onClick={()=>{task.setError('');gallery.reload();}}>Refresh media</Button>:null}
   {job?<s-banner tone="info"><s-stack gap="small"><s-text>{jobMessage||'Updating media order…'}</s-text>
    {jobMessage?<Button onClick={()=>setJobCheck(value=>value+1)}>Check media order</Button>:null}
   </s-stack></s-banner>:null}
   {gallery.loading&&!gallery.data?<s-spinner accessibilityLabel="Loading product media"/>:null}
   {!gallery.loading&&gallery.data&&!media.length?<Empty title="No media yet" description="Choose files or add an image or video URL."/>:null}
   {media.length?<ResponsiveGrid columns="1fr 1fr" breakpoint={520}>
    {media.map((item,index)=>{
     const type=mediaTypes[item.mediaContentType]||'Media';
     const ready=item.status==='READY';
     const label=item.alt||type+' '+(index+1);
     const image=item.image?.url||item.preview?.image?.url;
     const protectedImage=removingRequiredImage(gallery.data.product,media,item);
     return <s-box key={item.id} padding="small" border="base" borderRadius="base">
      <s-grid gridTemplateColumns="auto 1fr" alignItems="start" gap="small">
       <s-thumbnail size="base" src={image} alt={label}/>
       <s-stack gap="small">
        <s-stack direction="inline" gap="small">
         <s-text type="strong">{type}</s-text>
         {index===0&&ready?<s-badge tone="neutral">Primary</s-badge>:null}
         {mediaStates[item.status]?<s-badge tone={item.status==='FAILED'?'critical':'warning'}>{mediaStates[item.status]}</s-badge>:null}
        </s-stack>
        {item.alt?<s-text color="subdued">{item.alt}</s-text>:null}
        <ResourceMenu id={'media-actions-'+index} label={'Actions for '+type.toLowerCase()+' '+(index+1)} items={[
         {label:'Edit alt text',disabled:locked||!ready,onClick:()=>open('alt',item)},
         index>0&&{label:'Make primary',disabled:locked||!ready,onClick:()=>move(item,0)},
         index>1&&{label:'Move earlier',disabled:locked||!ready,onClick:()=>move(item,index-1)},
         index<media.length-1&&{label:'Move later',disabled:locked||!ready,onClick:()=>move(item,index+1)},
         {label:'Remove from product',tone:'critical',disabled:locked||protectedImage,onClick:()=>open('remove',item)}
        ]}/>
       </s-stack>
      </s-grid>
     </s-box>;
    })}
   </ResponsiveGrid>:null}
  </s-stack>
  {editor?<MediaDialog mode={editor} busy={task.busy} disabled={disabled} error={task.error} onClose={()=>{setEditor(null);task.setError('');}} onSave={save}/>:null}
 </s-section>;
}

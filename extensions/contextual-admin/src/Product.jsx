import {render} from 'preact';
import {useEffect,useState} from 'preact/hooks';
export default async()=>{render(<Block/>,document.body);};
function Block(){
 const [resource,setResource]=useState(null),id=shopify.data?.selected?.[0]?.id;
 useEffect(()=>{let alive=true;setResource(null);if(id)shopify.query('query ProductContext($id:ID!){product(id:$id){tags status metafield(namespace:"custom",key:"aura_preorder_v2"){value}}}',{variables:{id}}).then(({data})=>{const p=data?.product,cfg=JSON.parse(p?.metafield?.value||'null');if(alive&&p?.tags?.includes('aura-preorder-v2')&&cfg?.version===2)setResource({id,cfg,status:p.status});}).catch(()=>{});return()=>{alive=false;};},[id]);
 if(!resource||resource.id!==id)return null;
 const {cfg,status}=resource,active=cfg.enabled&&status==='ACTIVE';
 return <s-admin-block heading="Aura Preorders"><s-stack gap="base"><s-badge tone={active?'success':'neutral'}>{active?'Active':status==='ARCHIVED'?'Archived':'Draft'}</s-badge><s-text>Advance: {cfg.rate}%</s-text><s-text>Expected arrival: {cfg.arrival||'Not configured'}</s-text><s-text>Campaign: {cfg.campaignId?'Assigned':'Not assigned'}</s-text><s-link href="extension:aura-preorder-product-actions/admin.product-details.action.render">Media and variant actions</s-link><s-link href={'app:/products/'+id.split('/').pop()}>Manage preorder product</s-link></s-stack></s-admin-block>;
}

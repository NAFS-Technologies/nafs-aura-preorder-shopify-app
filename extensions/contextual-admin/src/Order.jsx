import {render} from 'preact';
import {useEffect,useState} from 'preact/hooks';
export default async()=>{render(<Block/>,document.body);};
const label=value=>String(value||'Unknown').toLowerCase().replace(/_/g,' ').replace(/^./,x=>x.toUpperCase());
function Block(){
 const [resource,setResource]=useState(null),id=shopify.data?.selected?.[0]?.id;
 useEffect(()=>{let alive=true;setResource(null);if(id)shopify.query('query OrderContext($id:ID!){order(id:$id){tags cancelledAt displayFinancialStatus displayFulfillmentStatus metafield(namespace:"custom",key:"aura_preorder_order_v2"){value}}}',{variables:{id}}).then(({data})=>{const o=data?.order;if(alive&&o?.tags?.includes('aura-preorder-order-v2'))setResource({id,order:o});}).catch(()=>{});return()=>{alive=false;};},[id]);
 if(!resource||resource.id!==id)return null;
 const o=resource.order;let stage;try{const config=JSON.parse(o.metafield?.value||'null');stage=config?.version===2&&['Confirmed','Arrived','Delivered'].includes(config.stage)?config.stage:null;}catch{}
 return <s-admin-block heading="Aura Preorders"><s-stack gap="base">{o.tags.includes('aura-preorder-mixed')?<s-badge tone="warning">Review required</s-badge>:null}<s-text>Payment: {label(o.displayFinancialStatus)}</s-text><s-text>Fulfillment: {label(o.displayFulfillmentStatus)}</s-text><s-text>Preorder progress: {o.cancelledAt?'Cancelled':stage||'Open preorder'}</s-text><s-link href="extension:aura-preorder-order-actions/admin.order-details.action.render">Order actions</s-link><s-link href={'app:/orders/'+id.split('/').pop()}>Manage preorder</s-link></s-stack></s-admin-block>;
}

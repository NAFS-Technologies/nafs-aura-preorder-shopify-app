import {useLocation} from 'preact-iso';
export function NativeOrderHandoff({id}){
 const {path}=useLocation(),label=path.startsWith('/audit')?'Audit and recovery':'Local payments';
 return <s-page heading={label}><s-link slot="breadcrumb-actions" href={path.startsWith('/audit')?'/orders/'+id:'/payments'}>Back</s-link><s-section heading="Shopify order actions"><s-stack gap="base"><s-paragraph>Open the Shopify order, choose Aura Preorders from More actions, then select {label.toLowerCase()}. The order extension contains the full workflow and reads current Shopify evidence.</s-paragraph>{/^\d+$/.test(id)?<s-button variant="primary" href={'shopify:admin/orders/'+id}>Open Shopify order</s-button>:<s-banner tone="critical">Invalid order ID.</s-banner>}</s-stack></s-section></s-page>;
}

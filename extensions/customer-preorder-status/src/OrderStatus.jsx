import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {readCustomerProgress} from '../../../shared/models/customer-progress.mjs';
export default async()=>{render(<Extension/>,document.body);};
function Extension(){
 const order=shopify.order.value,entries=shopify.appMetafields.value||[];
 const entry=entries.find(x=>x.target.type==='order'&&x.target.id===order?.id&&x.metafield.namespace==='$app'&&x.metafield.key==='preorder_progress');
 const progress=readCustomerProgress(entry?.metafield);
 if(!order||!progress)return null;
 return <s-box padding="base" border="base" borderRadius="base"><s-stack gap="small"><s-heading>Preorder progress</s-heading><s-text type="strong">{order.cancelledAt?'Cancelled':progress.label}</s-text>{!order.cancelledAt?<s-text color="subdued">Last merchant update: {new Date(progress.updatedAt).toLocaleDateString(undefined,{dateStyle:'medium'})}</s-text>:null}<s-text>See your Shopify order details for payment and shipping information.</s-text></s-stack></s-box>;
}

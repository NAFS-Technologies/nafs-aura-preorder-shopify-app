import {useState} from 'preact/hooks';
import {canEditOrderContact,orderContactFields,saveOrderContact,SHIPPING_FIELDS} from '../../../../shared/models/order-contact.mjs';
import {Button,EmailField,ErrorBanner,Field,ResponsiveGrid,toast,useTask} from '../ui/Native.jsx';

function Address({title,address}){
 const lines=address?[address.name,address.company,address.address1,address.address2,[address.city,address.province,address.zip].filter(Boolean).join(' '),address.country,address.phone].filter(Boolean):[];
 return <s-stack gap="small">
  <s-text type="strong">{title}</s-text>
  {lines.length?<s-stack gap="none">{lines.map((line,index)=><s-text key={index}>{line}</s-text>)}</s-stack>:<s-text color="subdued">No address provided</s-text>}
 </s-stack>;
}

export function OrderCustomerEditor({order,kind,onClose}){
 const [draft,setDraft]=useState(()=>orderContactFields(order,kind)),task=useTask();
 const change=(key,value)=>setDraft(old=>({...old,[key]:value}));
 const shipping=kind==='shipping';
 const save=()=>task.run(async()=>{
  await saveOrderContact(order,kind,draft);
  toast(shipping?'Shipping address saved':'Order contact saved');
  onClose();
 });
 return <s-stack gap="base">
  <ErrorBanner error={task.error}/>
  <s-paragraph>{shipping?'Update the recipient or delivery address within '+[order.shippingAddress.province,order.shippingAddress.country].filter(Boolean).join(', ')+'.':
   'Set the contact information Shopify uses for this order.'}</s-paragraph>
  {shipping?<ResponsiveGrid columns="1fr 1fr" breakpoint={420}>
   {SHIPPING_FIELDS.map(([key,label])=><Field key={key} label={label} value={draft[key]} onChange={value=>change(key,value)}/>)}
  </ResponsiveGrid>:<>
   <EmailField label="Order email" value={draft.email} onChange={value=>change('email',value)}/>
   <Field label="Order phone" value={draft.phone} onChange={value=>change('phone',value)} details="Include the country code."/>
  </>}
  <s-stack direction="inline" gap="small">
   <Button primary busy={task.busy} onClick={save}>Save</Button>
   <Button disabled={task.busy} onClick={onClose}>Cancel</Button>
  </s-stack>
 </s-stack>;
}

export function OrderCustomer({order,disabled,reload}){
 const [editor,setEditor]=useState(null);
 const open=kind=>setEditor({order,kind});
 const close=()=>{setEditor(null);reload();};
 return <s-section heading="Customer">
  <s-stack gap="base">
   <s-text type="strong">{order.customer?.displayName||'Guest'}</s-text>
   <s-stack gap="small">
    <s-text type="strong">Contact information</s-text>
    {order.email||order.phone?<>{order.email?<s-text>{order.email}</s-text>:null}{order.phone?<s-text>{order.phone}</s-text>:null}</>:
     <s-text color="subdued">No contact information</s-text>}
    {canEditOrderContact(order,'contact')&&!editor?<Button variant="tertiary" disabled={disabled} onClick={()=>open('contact')}>Edit order contact</Button>:null}
    {editor?.kind==='contact'?<OrderCustomerEditor {...editor} onClose={close}/>:null}
   </s-stack>
   <s-divider/>
   <s-stack gap="small">
    <Address title="Shipping address" address={order.shippingAddress}/>
    {canEditOrderContact(order,'shipping')&&!editor?<Button variant="tertiary" disabled={disabled} onClick={()=>open('shipping')}>Edit shipping address</Button>:null}
    {editor?.kind==='shipping'?<OrderCustomerEditor {...editor} onClose={close}/>:null}
   </s-stack>
   <s-divider/>
   <Address title="Billing address" address={order.billingAddress}/>
  </s-stack>
 </s-section>;
}

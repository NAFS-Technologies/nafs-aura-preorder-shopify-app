import {render} from 'preact';import {useEffect,useState} from 'preact/hooks';
export default async()=>{render(<Block/>,document.body);};
function Block(){const [owned,setOwned]=useState(false),id=shopify.data?.selected?.[0]?.id;useEffect(()=>{if(id)shopify.query('query OrderContext($id:ID!){order(id:$id){tags}}',{variables:{id}}).then(({data})=>setOwned(data?.order?.tags?.includes('aura-preorder-order-v2'))).catch(()=>{});},[id]);return owned?<s-admin-block heading="Aura Preorders"><s-link href={'app:/orders/'+id.split('/').pop()}>Manage preorder</s-link></s-admin-block>:null;}

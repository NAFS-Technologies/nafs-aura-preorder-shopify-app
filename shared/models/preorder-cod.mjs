import {admin, mutation} from './shopify.mjs';

const handle = 'aura-preorder-cod';
const functions = 'query($after:String){shopifyFunctions(first:50,after:$after){nodes{id handle} pageInfo{hasNextPage endCursor}}}';
const rules = 'query($q:String!){paymentCustomizations(first:100,query:$q){nodes{id functionId enabled} pageInfo{hasNextPage}}}';

export async function readCodRule(request = admin) {
  let after = null;
  let fn;
  do {
    const {shopifyFunctions} = await request(functions, {after});
    fn = shopifyFunctions.nodes.find(item => item.handle === handle);
    after = shopifyFunctions.pageInfo.hasNextPage ? shopifyFunctions.pageInfo.endCursor : null;
  } while (!fn && after);
  if (!fn) return {available:false, enabled:false};
  const {paymentCustomizations} = await request(rules, {q:'function_id:' + fn.id});
  const own = paymentCustomizations.nodes.filter(rule => rule.functionId === fn.id);
  const rule = own.find(item => item.enabled) || own[0];
  if (!rule?.enabled && paymentCustomizations.pageInfo.hasNextPage) throw Error('Review existing COD rules in Shopify Payments.');
  return {available:true, enabled:!!rule?.enabled, id:rule?.id};
}

export async function enableCodRule(request = admin) {
  const current = await readCodRule(request);
  if (!current.available) throw Error('Release the Aura pre-order COD function before activating it.');
  if (current.enabled) return current;
  const payload = current.id
    ? mutation(await request('mutation($id:ID!){paymentCustomizationUpdate(id:$id,paymentCustomization:{enabled:true}){paymentCustomization{id enabled} userErrors{message}}}', {id:current.id}), 'paymentCustomizationUpdate')
    : mutation(await request('mutation($handle:String!){paymentCustomizationCreate(paymentCustomization:{functionHandle:$handle,title:"Aura pre-orders: prepaid only",enabled:true}){paymentCustomization{id enabled} userErrors{message}}}', {handle}), 'paymentCustomizationCreate');
  if (!payload.paymentCustomization?.enabled) throw Error('Shopify did not enable the payment rule.');
  return payload.paymentCustomization;
}

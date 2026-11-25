// Native Shopify workflow boundary. No substitute product/customer editors.
export function resourceId(value,type){if(!new RegExp("^gid://shopify/"+type+"/[0-9]+$").test(value||""))throw Error("Invalid Shopify "+type+" resource.");return value;}
export async function nativeIntent(host,action,type,value,data){
 if(!["create","edit"].includes(action)||!["Customer","Product","ProductVariant","Collection"].includes(type))throw Error("Unsupported native resource workflow.");
 if(action==="edit")resourceId(value,type);
 if(type==="ProductVariant")resourceId(data?.productId,"Product");
 if(typeof host?.intents?.invoke!=="function")throw Error("Native editor unavailable in this Shopify session. Open the resource in Shopify Admin.");
 const activity=await host.intents.invoke({action,type:"shopify/"+type,...(value?{value}:{}),...(data?{data}:{})});
 const result=await activity.complete;
 if(result?.code==="closed")return null;
 if(result?.code!=="ok")throw Error(result?.issues?.map(i=>i.message).filter(Boolean).join("; ")||result?.message||"Shopify could not complete the workflow.");
 return result.data||{};
}
export function customerResultId(data){
 const id=data?.customer?.id||data?.id;
 return /^gid:\/\/shopify\/Customer\/\d+$/.test(id||"")?id:null;
}
export const contactFromCustomer=c=>({
 name:[c.firstName,c.lastName].filter(Boolean).join(" ")||c.defaultAddress?.name||"",
 email:c.defaultEmailAddress?.emailAddress||"",
 phone:c.defaultPhoneNumber?.phoneNumber||c.defaultAddress?.phone||"",
 address:[c.defaultAddress?.address1,c.defaultAddress?.address2].filter(Boolean).join(", "),
 city:c.defaultAddress?.city||""
});
const customerFields="id displayName firstName lastName defaultEmailAddress{emailAddress} defaultPhoneNumber{phoneNumber}";
export async function searchCustomerEntities(api,email){
 email=String(email||"").trim();if(!/^[^\s@"\\:()]+@[^\s@"\\:()]+\.[^\s@"\\:()]+$/.test(email)||email.length>254)throw Error("Enter the customer's full email address.");
 const {customers}=await api("query CustomerLookup($q:String!){customers(first:20,query:$q){nodes{"+customerFields+"}}}",{q:"email:"+JSON.stringify(email)});
 return customers.nodes.filter(c=>c.defaultEmailAddress?.emailAddress?.toLowerCase()===email.toLowerCase());
}
export async function getCustomerEntity(api,id){
 resourceId(id,"Customer");
 const {customer}=await api("query CustomerEntity($id:ID!){customer(id:$id){"+customerFields+" defaultAddress{name address1 address2 city phone countryCodeV2}}}",{id});
 if(!customer||customer.id!==id)throw Error("The Shopify customer is no longer available.");
 return customer;
}
// Shopify's Resource Picker has no customer type. Use its hosted Picker for explicit matches,
// then re-read the selected actual customer resource with current staff permissions.
export async function pickCustomer(host,api,email,selectedId){
 const matches=await searchCustomerEntities(api,email);
 if(!matches.length)return {customer:null,found:false};
 const picker=await host.picker({heading:"Select customer",multiple:false,headers:[{content:"Customer"},{content:"Email"},{content:"Phone"}],items:matches.map(c=>({id:c.id,heading:c.displayName,data:[c.defaultEmailAddress?.emailAddress,c.defaultPhoneNumber?.phoneNumber],selected:c.id===selectedId}))});
 const ids=await picker.selected;
 if(!Array.isArray(ids)||!ids.length)return {customer:null,found:true};
 if(!matches.some(c=>c.id===ids[0]))throw Error("The selected customer is not part of the lookup.");
 return {customer:await getCustomerEntity(api,ids[0]),found:true};
}

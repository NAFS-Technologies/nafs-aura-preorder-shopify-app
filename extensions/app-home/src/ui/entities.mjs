// Native Shopify workflow boundary. No substitute product/customer editors.
export function resourceId(value,type){if(!new RegExp("^gid://shopify/"+type+"/[0-9]+$").test(value||""))throw Error("Invalid Shopify "+type+" resource.");return value;}
export async function nativeIntent(host,action,type,value,data){
 if(!["create","edit"].includes(action)||!["Product","Collection"].includes(type))throw Error("Unsupported native resource workflow.");
 if(action==="edit")resourceId(value,type);
 if(typeof host?.intents?.invoke!=="function")throw Error("Native editor unavailable in this Shopify session. Open the resource in Shopify Admin.");
 const activity=await host.intents.invoke({action,type:"shopify/"+type,...(value?{value}:{}),...(data?{data}:{})});
 const result=await activity.complete;
 if(result?.code==="closed")return null;
 if(result?.code!=="ok")throw Error(result?.issues?.map(i=>i.message).filter(Boolean).join("; ")||result?.message||"Shopify could not complete the workflow.");
 return result.data||{};
}

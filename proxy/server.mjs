import {createServer} from "node:http";
import {Readable} from "node:stream";
import {clientCredentialsApi,createHandler} from "./handler.mjs";
const env=process.env;
const shop=env.SHOPIFY_SHOP;
const handler=createHandler({shop,secret:env.SHOPIFY_CLIENT_SECRET,allowedOrigins:(env.STOREFRONT_ORIGINS||"").split(",").filter(Boolean),api:clientCredentialsApi({shop,clientId:env.SHOPIFY_CLIENT_ID,clientSecret:env.SHOPIFY_CLIENT_SECRET}),flowSecret:env.FLOW_SECRET,directEnabled:env.ENABLE_DIRECT_INTAKE==="true",autoDeposit:env.APPROVED_AUTO_DEPOSIT==="true",expireInvoices:env.APPROVED_EXPIRE_INVOICE==="true"});
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://localhost");const body=req.method==="POST"?Readable.toWeb(req):undefined;
    const result=await handler(new Request(url,{method:req.method,headers:req.headers,body,...(body?{duplex:"half"}:{})}));
    res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
  }catch{res.writeHead(500,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end('{"ok":false,"message":"Request unavailable."}');}
});
server.requestTimeout=30000;server.headersTimeout=10000;
server.listen(Number(env.PORT||3000),"0.0.0.0");

const {createHash}=require('node:crypto');
const ts=require('typescript');

const target='admin.app.home.render';
const isPayload=text=>text.length>=16||text.length>=8&&(/[a-z][,.?!’:%)]? [a-z]/i.test(text)||/\{\w/.test(text));

// Keep static text and GraphQL selections as data. The released app checks the exact
// payload digest before using either kind of string, and never loads executable code.
function packAppHomeData(source){
 const file=ts.createSourceFile('app-home.js',source,ts.ScriptTarget.ESNext,true,ts.ScriptKind.JS);
 if(file.statements.length!==1||!ts.isExpressionStatement(file.statements[0]))throw Error('Expected a single App Home IIFE.');
 const values=new Map(),edits=[];
 let registered=false;
 const reference=text=>{
  if(!values.has(text))values.set(text,values.size);
  return '__auraData['+values.get(text)+']';
 };
 function visit(node){
  if(ts.isCallExpression(node)&&node.expression.getText(file)==='shopify.extend'){
   if(registered||node.arguments.length!==2||node.arguments[0].text!==target)throw Error('Unexpected App Home registration.');
   registered=true;
   edits.push([node.getStart(file),node.end,'return ('+node.arguments[1].getText(file)+')(...__auraArgs)']);
   return;
  }
  if(ts.isStringLiteralLike(node)&&node!==node.parent.name&&!ts.isExpressionStatement(node.parent)&&isPayload(node.text)){
   edits.push([node.getStart(file),node.end,reference(node.text)]);
  }
  if(ts.isTemplateExpression(node)&&!ts.isTaggedTemplateExpression(node.parent)){
   for(const part of [node.head,...node.templateSpans.map(span=>span.literal)]){
    if(!isPayload(part.text))continue;
    const start=part.getStart(file)+1,end=part.end-(ts.isTemplateTail(part)?1:2);
    edits.push([start,end,'${'+reference(part.text)+'}']);
   }
  }
  ts.forEachChild(node,visit);
 }
 visit(file);
 if(!registered)throw Error('App Home registration is missing.');
 const data=JSON.stringify([...values.keys()]);
 const digest=createHash('sha256').update(data).digest('hex');
 const key='app_home_'+digest.slice(0,24);
 let body=file.statements[0].expression.getText(file);
 const offset=file.statements[0].expression.getStart(file);
 for(const [start,end,text] of edits.sort(([a],[b])=>b-a))body=body.slice(0,start-offset)+text+body.slice(end-offset);
 const code=`
shopify.extend('${target}',async (...__auraArgs)=>{
 let __auraData;
 try{
  const {data,errors}=await shopify.query(
   'query AuraAppHomeRelease {currentAppInstallation{metafield(namespace:"$app",key:"${key}"){value}}}',{version:'2026-07'});
  const raw=data?.currentAppInstallation?.metafield?.value;
  if(errors?.length||typeof raw!=='string')throw Error();
  const parsed=JSON.parse(raw);
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(parsed)));
  const hex=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  if(hex!=='${digest}')throw Error();
  __auraData=parsed;
 }catch{
  const page=document.createElement('s-page'),banner=document.createElement('s-banner');
  page.setAttribute('heading','Aura Preorders');
  banner.setAttribute('tone','critical');
  banner.textContent='Aura could not load this app version. Refresh the page to try again.';
  page.appendChild(banner);
  document.body.appendChild(page);
  return;
 }
 return ${body};
});
`;
 return {code,key,data};
}

module.exports={packAppHomeData};

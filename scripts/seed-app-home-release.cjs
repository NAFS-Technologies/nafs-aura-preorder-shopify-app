const {createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');

function seed(){
 const [config,store,file,...extra]=process.argv.slice(2);
 if(!config||!store?.endsWith('.myshopify.com')||!file||extra.length){
  throw Error('Usage: seed-app-home-release.cjs <config> <dev-store.myshopify.com> <app-home-release.json>');
 }
 const {key,value}=JSON.parse(fs.readFileSync(file,'utf8'));
 const digest=createHash('sha256').update(value).digest('hex');
 if(key!=='app_home_'+digest.slice(0,24))throw Error('The App Home release data does not match its key.');
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'aura-release-data-'));
 try{
  const input=path.join(scratch,'input.json'),output=path.join(scratch,'output.json');
  const execute=(query,variables)=>{
   fs.writeFileSync(input,JSON.stringify(variables),{mode:0o600});
   const result=spawnSync(process.env.SHOPIFY_CLI||'shopify',[
    'app','execute','--config',config,'--store',store,'--version','2026-07','--no-input',
    '--query',query,'--variable-file',input,'--output-file',output,'--json',
   ],{stdio:'inherit'});
   if(result.error||result.status!==0)throw result.error||Error('Shopify rejected the release data operation.');
   const response=JSON.parse(fs.readFileSync(output,'utf8'));
   if(!response.data||response.errors?.length)throw Error(response.errors?.map(error=>error.message).join(' · ')||'Release data is unavailable.');
   return response.data;
  };
  const read=()=>execute(
   'query AuraSeedContext($key:String!){currentAppInstallation{id app{handle} metafield(namespace:"$app",key:$key){value}}}',{key},
  ).currentAppInstallation;
  const installation=read();
  if(installation?.app.handle!=='aura-preorders'||!installation.id)throw Error('This is not the installed Aura Preorders app.');
  if(!installation.metafield){
   const data=execute('mutation AuraSeedRelease($input:[MetafieldsSetInput!]!){metafieldsSet(metafields:$input){metafields{id} userErrors{message}}}',{
    input:[{ownerId:installation.id,namespace:'$app',key,type:'json',value,compareDigest:null}],
   }).metafieldsSet;
   if(data?.userErrors?.length||!data?.metafields?.[0]?.id)throw Error(data?.userErrors?.map(error=>error.message).join(' · ')||'Shopify did not confirm the release data.');
  }
  const saved=read()?.metafield?.value;
  if(!saved||JSON.stringify(JSON.parse(saved))!==value)throw Error('Shopify did not return the expected App Home release data.');
  console.log('Verified App Home release data on '+store+'.');
 }finally{
  for(const name of ['input.json','output.json'])fs.rmSync(path.join(scratch,name),{force:true});
  fs.rmdirSync(scratch);
 }
}

try{seed();}catch(error){console.error(error.message);process.exitCode=1;}

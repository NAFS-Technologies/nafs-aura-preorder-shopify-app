// Check contextual bundles for the extension registrations Shopify will deploy.
const esbuild=require('esbuild'),terser=require('terser'),path=require('node:path'),fs=require('node:fs');
const {brotliCompressSync}=require('node:zlib');
(async()=>{
 const extension=path.resolve('extensions/contextual-admin');
 const manifest=fs.readFileSync(path.join(extension,'shopify.extension.toml'),'utf8');
 const registrations=manifest.split(/^\[\[extensions\]\]\s*$/m).slice(1);
 if(!registrations.length)throw Error('Missing contextual extension registrations.');
 for(const registration of registrations){
  const [config,...targetSpecs]=registration.split(/^\[\[extensions\.targeting\]\]\s*$/m);
  const name=config.match(/^handle\s*=\s*"([^"]+)"/m)?.[1];
  const targets=targetSpecs.map(spec=>[spec.match(/^target\s*=\s*"([^"]+)"/m)?.[1],spec.match(/^module\s*=\s*"([^"]+)"/m)?.[1]]);
  if(!name||!targets.length||targets.some(([target,module])=>!target||!module))throw Error('Invalid contextual extension registration.');
  if(targets.some(([target])=>target.endsWith('.block.render'))&&targets.some(([target])=>target.endsWith('.action.render'))){
   throw Error(name+' must register admin blocks and actions as separate extensions.');
  }
  const contents=targets.map(([target,module],i)=>`import Target${i} from ${JSON.stringify(module)};shopify.extend(${JSON.stringify(target)},Target${i});`).join('\n');
  const result=await esbuild.build({stdin:{contents,resolveDir:extension,sourcefile:name+'.js'},bundle:true,write:false,format:'iife',platform:'browser',target:'es2020',jsx:'automatic',nodePaths:(process.env.NODE_PATH||'').split(path.delimiter).filter(Boolean),minify:true,legalComments:'none',logLevel:'warning'});
  const {code}=await terser.minify(result.outputFiles[0].text,{ecma:2020,mangle:{toplevel:true},compress:{passes:4,toplevel:true}});
  const size=brotliCompressSync(code).length;
  if(size>65536)throw Error(name+' exceeds Shopify’s 64 KiB bundle limit: '+size);
  console.log(name+': '+size+'/65536 bytes compressed');
 }
 // Both targets call the existing translation helper. Keep language assets identical.
 for(const locale of ['en.default.json','fr.json']){
  if(fs.readFileSync('extensions/app-home/locales/'+locale,'utf8')!==fs.readFileSync('extensions/contextual-admin/locales/'+locale,'utf8'))throw Error('Contextual locale differs: '+locale);
 }
})().catch(error=>{console.error(error);process.exitCode=1;});

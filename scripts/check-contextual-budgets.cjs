// Check each full multi-target extension, including dependencies shared by its block/action.
const esbuild=require('esbuild'),terser=require('terser'),path=require('node:path'),fs=require('node:fs');
const {brotliCompressSync}=require('node:zlib');
const groups=[
 ['aura-preorder-order',[['admin.order-details.block.render','Order.jsx'],['admin.order-details.action.render','OrderActions.jsx']]],
 ['aura-preorder-product',[['admin.product-details.block.render','Product.jsx'],['admin.product-details.action.render','ProductActions.jsx']]],
];
(async()=>{
 const extension=path.resolve('extensions/contextual-admin');
 for(const [name,targets] of groups){
  const contents=targets.map(([target,module],i)=>`import Target${i} from './src/${module}';shopify.extend('${target}',Target${i});`).join('\n');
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

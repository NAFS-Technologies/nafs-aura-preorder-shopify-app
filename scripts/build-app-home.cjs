const {mkdir,rm,writeFile}=require('node:fs/promises');
const path=require('node:path');
const {brotliCompressSync}=require('node:zlib');
const esbuild=require('esbuild');
const terser=require('terser');
const {packAppHomeData}=require('./app-home-release-data.cjs');

async function buildAppHome(){
 const extension=path.resolve(__dirname,'../extensions/app-home');
 const [flag,releaseDirectory,...extra]=process.argv.slice(2);
 if(flag&&(flag!=='--release-data'||!releaseDirectory||extra.length))throw Error('Usage: build-app-home.cjs [--release-data <directory>]');
 const outfile=path.join(extension,'dist/app-home.js');
 const bundle=await esbuild.build({
  stdin:{
   contents:"import AppHome from './src/AppHome.jsx';\nshopify.extend('admin.app.home.render', (...args) => AppHome(...args));",
   resolveDir:extension,
  },
  outfile,
  bundle:true,
  write:false,
  platform:'browser',
  format:'iife',
  target:'es2020',
  nodePaths:(process.env.NODE_PATH||'').split(path.delimiter).filter(Boolean),
  // Classic Preact JSX passes children directly, reducing repeated props in this bundle.
  jsx:'transform',
  jsxFactory:'createElement',
  jsxFragment:'Fragment',
  tsconfigRaw:{compilerOptions:{jsx:'react'}},
  inject:['app-home-jsx'],
  plugins:[{
   name:'app-home-jsx',
   setup(build){
    build.onResolve({filter:/^app-home-jsx$/},()=>({path:'factory',namespace:'app-home-jsx'}));
    build.onLoad({filter:/^factory$/,namespace:'app-home-jsx'},()=>({
     contents:"export {createElement, Fragment} from 'preact';",
     resolveDir:extension,
    }));
   },
  }],
  legalComments:'none',
  minify:true,
  sourcemap:'external',
 });
 const source=bundle.outputFiles.find(file=>file.path===outfile);
 const sourceMap=bundle.outputFiles.find(file=>file.path===outfile+'.map');
 const release=flag?packAppHomeData(source.text):null;
 if(release&&Buffer.byteLength(release.data,'utf8')>120000)throw Error('App Home static data approaches Shopify’s 128 KiB JSON metafield limit.');
 const {code,map}=await terser.minify(release?.code??source.text,{
  ecma:2020,
  mangle:{toplevel:true},
  compress:{passes:4,toplevel:true},
  sourceMap:release?false:{content:sourceMap.text,filename:'app-home.js',url:'app-home.js.map'},
 });
 if(!code)throw Error('App Home build returned no JavaScript.');
 const size=brotliCompressSync(code).length;
 if(size>64*1024)throw Error('Aura App Home exceeds Shopify’s 64 KiB limit ('+size+' bytes).');
 await mkdir(path.dirname(outfile),{recursive:true});
 if(release){
  const output=path.resolve(releaseDirectory);
  await mkdir(output,{recursive:true});
  await writeFile(path.join(output,'app-home-release.json'),JSON.stringify({key:release.key,value:release.data}));
  await rm(outfile+'.map',{force:true});
 }else await writeFile(outfile+'.map',map);
 await writeFile(outfile,code);
 console.log('Shopify App Home bundle is '+size+' bytes compressed.');
}

buildAppHome().catch(error=>{console.error(error.message);process.exitCode=1;});

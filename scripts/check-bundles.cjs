// Build real browser bundles without a Shopify account, to catch missing imports and JSX transforms.
const esbuild=require('esbuild'),fs=require('node:fs'),path=require('node:path');
const entryPoints=['extensions/app-home/src/AppHome.jsx','extensions/contextual-admin/src/Order.jsx','extensions/contextual-admin/src/OrderActions.jsx','extensions/contextual-admin/src/Product.jsx','extensions/contextual-admin/src/ProductActions.jsx','extensions/customer-preorder-status/src/OrderStatus.jsx'];
(async()=>{for(const entry of entryPoints){
 const result=await esbuild.build({entryPoints:[entry],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',jsx:'automatic',nodePaths:(process.env.NODE_PATH||'').split(path.delimiter).filter(Boolean),logLevel:'warning'});
 console.log('Bundled '+entry+' ('+result.outputFiles[0].contents.length+' bytes)');
}
const block=fs.readFileSync('extensions/preorder-theme/blocks/preorder-information.liquid','utf8');
const schema=JSON.parse(block.split('{% schema %}')[1].split('{% endschema %}')[0]);
if(schema.target!=='section'||!schema.enabled_on?.templates.includes('product'))throw Error('Invalid preorder theme block target.');
console.log('Theme block JSON schema parsed (Shopify Theme Check still required).');
})().catch(e=>{console.error(e);process.exitCode=1;});

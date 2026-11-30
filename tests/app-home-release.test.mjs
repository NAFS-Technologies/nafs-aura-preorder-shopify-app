import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {packAppHomeData} from '../scripts/app-home-release-data.cjs';

const source="(()=>{ const field={ 'long visible key':'Shopify message' }; const render=(name)=>`Review ${name}: a long suffix — ${field['long visible key']}`; shopify.extend('admin.app.home.render',render); })();";

async function run(changeValue){
 const release=packAppHomeData(source);
 let callback,rendered;
 vm.runInNewContext(release.code,{
  shopify:{
   extend(target,handler){assert.equal(target,'admin.app.home.render');callback=handler;},
   query(){return {data:{currentAppInstallation:{metafield:{value:changeValue(release.data)}}}};},
  },
  document:{
   body:{appendChild(node){rendered=node;}},
   createElement(tag){return {tag,setAttribute(){},appendChild(child){this.child=child;}};},
  },
  crypto:webcrypto,TextEncoder,
 });
 return {result:await callback('Preorder'),rendered};
}

test('the optimized release preserves static strings, keys and interpolated values',async()=>{
 const {result}=await run(data=>data);
 assert.equal(result,'Review Preorder: a long suffix — Shopify message');
});

test('App Home never runs with a different release data payload',async()=>{
 const {result,rendered}=await run(data=>data.replace('Shopify message','other message'));
 assert.equal(result,undefined);
 assert.equal(rendered.tag,'s-page');
 assert.match(rendered.child.textContent,/could not load this app version/);
});

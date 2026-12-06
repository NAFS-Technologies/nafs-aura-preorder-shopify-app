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
   query(){return {data:{currentAppInstallation:{id:'gid://shopify/AppInstallation/1',metafield:{value:changeValue(release.data)}}}};},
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

test('a new installation saves only its matching release data and opens App Home',async()=>{
 const release=packAppHomeData(source.replace('const render=(name)=>','const render=(name)=>globalThis.rendered='));
 let handle,page,stored=null,writes=0;
 const ownerId='gid://shopify/AppInstallation/1';
 const context={
  shopify:{
   extend(_target,callback){handle=callback;},
   query(query,options){
    if(query.startsWith('mutation')){
     const [input]=options.variables.input;
     assert.equal(input.ownerId,ownerId);
     assert.equal(input.namespace,'$app');
     assert.equal(input.key,release.key);
     assert.equal(input.type,'json');
     assert.equal(input.compareDigest,null);
     assert.equal(input.value,release.data);
     stored={value:input.value};
     writes++;
     return {data:{metafieldsSet:{userErrors:[]}}};
    }
    return {data:{currentAppInstallation:{id:ownerId,metafield:stored}}};
   },
  },
  document:{
   body:{appendChild(node){page=node;}},
   createElement(tag){
    return {tag,attributes:{},children:[],appendChild(child){this.children.push(child);},
     setAttribute(key,value){this.attributes[key]=value;},removeAttribute(key){delete this.attributes[key];},
     addEventListener(_event,callback){this.click=callback;},remove(){page=null;}};
   },
  },
  crypto:webcrypto,TextEncoder,
 };
 vm.runInNewContext(release.code,context);
 await handle('Preorder');
 const [field,button]=page.children[0].children;
 field.value=JSON.stringify({key:release.key,value:release.data.replace('Shopify message','different text')});
 await button.click();
 assert.equal(writes,0);
 assert.match(field.attributes.error,/release file/);
 assert.equal(context.rendered,undefined);
 field.value=JSON.stringify({key:release.key,value:release.data});
 await button.click();
 assert.equal(writes,1);
 assert.equal(page,null);
 assert.equal(context.rendered,'Review Preorder: a long suffix — Shopify message');
});

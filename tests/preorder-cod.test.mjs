import test from 'node:test';
import assert from 'node:assert/strict';
import {readCodRule, enableCodRule} from '../shared/models/preorder-cod.mjs';

const fn = {id:'aura-id',handle:'aura-preorder-cod'};
const pageInfo = {hasNextPage:false};
function api(rules, mutate) {
  return async (query, vars) => {
    if (query.includes('shopifyFunctions')) return {shopifyFunctions:{nodes:[fn],pageInfo}};
    if (query.includes('paymentCustomizations(first')) {
      assert.equal(vars.q, 'function_id:aura-id');
      return {paymentCustomizations:{nodes:rules,pageInfo}};
    }
    return mutate(query, vars);
  };
}
test('reports an unreleased function without creating a customization',async()=>{
  const empty = async () => ({shopifyFunctions:{nodes:[],pageInfo}});
  assert.equal((await readCodRule(empty)).available,false);
  await assert.rejects(()=>enableCodRule(empty),/Release/);
});
test('enables a new rule by function handle and ignores other apps',async()=>{
  const req=api([{id:'other',functionId:'other',enabled:true}],(q,v)=>{
    assert.match(q,/paymentCustomizationCreate/);assert.equal(v.handle,fn.handle);
    return {paymentCustomizationCreate:{paymentCustomization:{id:'ours',enabled:true},userErrors:[]}};
  });
  assert.equal((await enableCodRule(req)).id,'ours');
});
test('reuses the existing rule and never duplicates an active rule on retry',async()=>{
  const rule={id:'ours',functionId:fn.id,enabled:false};
  const req=api([rule],(q,v)=>{
    assert.match(q,/paymentCustomizationUpdate/);assert.equal(v.id,rule.id);rule.enabled=true;
    return {paymentCustomizationUpdate:{paymentCustomization:rule,userErrors:[]}};
  });
  assert.equal((await enableCodRule(req)).enabled,true);
  assert.equal((await enableCodRule(api([rule],()=>assert.fail('unexpected write')))).enabled,true);
});

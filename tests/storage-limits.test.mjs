import test from 'node:test';
import assert from 'node:assert/strict';
import {privateWrite,atomicWrite,JSON_SAFE_BYTES} from '../shared/models/storage.mjs';
test('private state counts UTF-8 bytes and refuses oversized JSON without truncation',()=>{const field={key:'test_record',raw:{compareDigest:'digest'}};assert.equal(privateWrite('owner',field,{note:'ok'}).compareDigest,'digest');assert.throws(()=>privateWrite('owner',field,{note:'é'.repeat(JSON_SAFE_BYTES/2)}),/128 KiB/);});
test('all order/custom JSON fields receive the same bound before any atomic API call',async()=>{let calls=0;await assert.rejects(()=>atomicWrite(async()=>{calls++;},[{ownerId:'order',namespace:'$app',key:'ledger',type:'json',value:'x'.repeat(JSON_SAFE_BYTES+1)}]),/128 KiB/);assert.equal(calls,0);});

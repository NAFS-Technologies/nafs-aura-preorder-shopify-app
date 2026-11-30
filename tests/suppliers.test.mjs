import test from 'node:test';
import assert from 'node:assert/strict';
import {changeSupplier,suppliers,supplierInput,SUPPLIERS_KEY} from '../shared/models/suppliers.mjs';
import {savePurchase,getPurchase,purchaseDraft} from '../shared/models/purchase-orders.mjs';
import {procurementStore,supplierId,purchaseId,variantId} from './helpers/procurement-store.mjs';
const input={name:'Supplier A',email:'sales@example.com',currency:'BDT',leadDays:14,variants:[{id:variantId,title:'Dress'}]};
test('supplier contacts, mappings and history survive archive and restore; stale saves cannot replace changes',async()=>{
 const store=procurementStore();
 await changeSupplier({kind:'save',id:supplierId,input},null,store.api);
 const before=await suppliers(store.api);
 await changeSupplier({kind:'archive',id:supplierId},before.digest,store.api);
 await assert.rejects(changeSupplier({kind:'save',id:supplierId,input:{...input,name:'Stale'}},before.digest,store.api),/changed elsewhere/);
 const archived=await suppliers(store.api);
 assert.ok(archived.suppliers[0].archivedAt);assert.equal(archived.suppliers[0].variants[0].id,variantId);
 await changeSupplier({kind:'restore',id:supplierId},archived.digest,store.api);
 assert.equal((await suppliers(store.api)).suppliers[0].archivedAt,null);
 await assert.rejects(changeSupplier({kind:'save',id:'c'.repeat(32),input:{...input,name:'supplier a'}},(await suppliers(store.api)).digest,store.api),/already exists/);
});
test('purchase supplier snapshots use verified active directory identities',async()=>{
 const store=procurementStore();await changeSupplier({kind:'save',id:supplierId,input},null,store.api);
 const draft={supplier:'Forged name',supplierId,currency:'BDT',lines:[]};
 await savePurchase(purchaseId,draft,null,store.api);
 const saved=await getPurchase(purchaseId,store.api);
 assert.equal(saved.order.supplier,'Supplier A');assert.equal(purchaseDraft(saved.order).supplierId,supplierId);
 await changeSupplier({kind:'archive',id:supplierId},(await suppliers(store.api)).digest,store.api);
 await assert.rejects(savePurchase(purchaseId,{...draft,terms:'new'},saved.digest,store.api),/active supplier/);
 assert.equal(store.read(SUPPLIERS_KEY).suppliers.length,1);
});
test('supplier validation rejects unusable contacts and variant IDs',()=>{
 assert.throws(()=>supplierInput({...input,email:'invalid'}),/email/);
 assert.throws(()=>supplierInput({...input,currency:'XXX'}),/currency/);
 assert.throws(()=>supplierInput({...input,currency:'USDX'}),/currency/);
 assert.throws(()=>supplierInput({...input,leadDays:-1}),/Lead time/);
 assert.throws(()=>supplierInput({...input,variants:[{id:'1'}]}),/product variants/);
});

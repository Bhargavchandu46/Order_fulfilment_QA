// Executes the actual business layer without Express or Playwright.
process.env.DB_FILE=':memory:';
const {test,beforeEach,after}=require('node:test');
const assert=require('node:assert/strict');
const {db,init}=require('../db');
const s=require('../fulfilment');
beforeEach(init); after(()=>db.close());
const create=(channel='PICKUP',quantity=2,sku='DRESS10')=>s.createOrder({recipientRef:'DEMO-001',channel,quantity,sku});
const stock=(sku='DRESS10')=>s.inventory().find(x=>x.sku===sku);
const rejects=(fn,status)=>assert.throws(fn,e=>e.status===status);
test('pickup reservation, completion and duplicate protection',()=>{
 const o=create(); assert.equal(o.status,'READY_FOR_PICKUP'); assert.equal(stock().qtyReserved,2); assert.equal(s.revenue().revenueCents,0);
 assert.equal(s.transition(o.orderId,'pickup').status,'PICKED_UP'); assert.equal(stock().qtyOnHand,98); assert.equal(stock().qtyReserved,0);
 rejects(()=>s.transition(o.orderId,'pickup'),409); assert.deepEqual(s.revenue(),{revenueCents:2500,salesCount:1});
});
for(const channel of ['HOME_DELIVERY','FACILITY_DELIVERY']) test(`${channel}: dispatch, delivery and duplicate protection`,()=>{
 const o=create(channel); assert.equal(o.status,'READY_FOR_DISPATCH'); rejects(()=>s.transition(o.orderId,'deliver'),409); rejects(()=>s.transition(o.orderId,'pickup'),409);
 const d=s.transition(o.orderId,'dispatch'); assert.equal(d.status,'DISPATCHED'); assert.equal(d.stagingSlot,null); assert.equal(stock().qtyOnHand,98); assert.equal(stock().qtyReserved,0); assert.equal(s.revenue().revenueCents,0);
 rejects(()=>s.transition(o.orderId,'dispatch'),409); rejects(()=>s.transition(o.orderId,'return-to-stock'),409);
 assert.equal(s.transition(o.orderId,'deliver').status,'DELIVERED'); rejects(()=>s.transition(o.orderId,'deliver'),409); assert.deepEqual(s.revenue(),{revenueCents:2500,salesCount:1}); assert.equal(stock().qtyOnHand,98);
});
test('return staged delivery restores availability and frees slot',()=>{
 const o=create('FACILITY_DELIVERY'); assert.equal(s.transition(o.orderId,'return-to-stock').status,'RETURNED_TO_STOCK'); rejects(()=>s.transition(o.orderId,'return-to-stock'),409); assert.equal(stock().qtyAvailable,100); assert.equal(create().stagingSlot,o.stagingSlot); assert.equal(s.revenue().salesCount,0);
});
test('invalid inputs and stock boundary',()=>{
 for(const quantity of [0,-1,1.5,181]) rejects(()=>create('PICKUP',quantity),400);
 rejects(()=>create('UNKNOWN'),400); rejects(()=>create('PICKUP',6,'BP-MON'),409); rejects(()=>create('PICKUP',1,'MISSING'),404);
 assert.equal(s.listOrders().length,0); create('PICKUP',5,'BP-MON'); assert.equal(stock('BP-MON').qtyAvailable,0);
});
test('staging capacity shared across channels',()=>{
 for(let i=0;i<20;i++) create(i%2?'HOME_DELIVERY':'PICKUP',1,'GLOVE50');
 rejects(()=>create('FACILITY_DELIVERY',1,'GLOVE50'),409); assert.equal(stock('GLOVE50').qtyReserved,20);
});
test('mixed order revenue and inventory reconciliation',()=>{
 const p=create('PICKUP',2), h=create('HOME_DELIVERY',3), f=create('FACILITY_DELIVERY',4); create('HOME_DELIVERY',5);
 s.transition(p.orderId,'pickup'); s.transition(h.orderId,'dispatch'); s.transition(f.orderId,'dispatch'); s.transition(f.orderId,'deliver');
 assert.equal(stock().qtyOnHand,91); assert.equal(stock().qtyReserved,5); assert.deepEqual(s.revenue(),{revenueCents:7500,salesCount:2});
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok'); assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
});

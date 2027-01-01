import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBluetooth} from '../mobile/src/ble-adapter.mjs';
function mock(){
 const calls=[];let notification,drop;
 const client={initialize:async o=>calls.push(o),isEnabled:async()=>true,requestDevice:async()=>({deviceId:'test',name:'A123'}),
 connect:async(id,cb)=>{drop=cb;},disconnect:async()=>drop(),getMtu:async()=>23,
 getServices:async()=>[{uuid:'service',characteristics:[{uuid:'char',properties:{notify:true}}]}],
 read:async()=>new DataView(new ArrayBuffer(160)),write:async(id,s,c,v)=>calls.push([...new Uint8Array(v.buffer,v.byteOffset,v.byteLength)]),
 startNotifications:async(id,s,c,cb)=>{notification=cb;}};
 return {client,calls,emit:()=>notification(new DataView(new ArrayBuffer(20)))};
}
test('native BLE preserves read lengths, sliced writes, notifications and disconnect lifecycle',async()=>{
 const m=mock(),d=await createNativeBluetooth(m.client).requestDevice({filters:[{services:['service']}]});
 await d.gatt.connect();const s=await d.gatt.getPrimaryService('service'),ch=await s.getCharacteristic('char');
 assert.equal((await ch.readValue()).byteLength,160);assert.equal(ch.properties.notify,true);
 await ch.writeValueWithResponse(new Uint8Array([9,1,2,9]).subarray(1,3));assert.deepEqual(m.calls.at(-1),[1,2]);
 const count=m.calls.length;await assert.rejects(ch.writeValueWithResponse(new Uint8Array(21)),/MTU/);assert.equal(m.calls.length,count);
 let notifications=0,drops=0;ch.addEventListener('characteristicvaluechanged',e=>{notifications++;assert.equal(e.target.value.byteLength,20);});
 d.addEventListener('gattserverdisconnected',()=>drops++);
 await ch.startNotifications();m.emit();assert.equal(notifications,1);
 await assert.rejects(s.getCharacteristic('missing'),{name:'NotFoundError'});
 await d.gatt.disconnect();m.emit();assert.equal(notifications,1);assert.equal(drops,1);
 await assert.rejects(ch.readValue(),/ngắt/);
 await d.gatt.connect();await assert.rejects(ch.readValue(),/ngắt/);
});
test('permission rejection propagates and does not connect',async()=>{
 const m=mock();m.client.initialize=async()=>{throw Error('Permission denied');};
 await assert.rejects(createNativeBluetooth(m.client).requestDevice({filters:[{services:['service']}]}),/Permission denied/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
globalThis.crypto ??= webcrypto;
const source=await readFile(new URL('../lfp4s/ota.js',import.meta.url),'utf8');
for(const version of [1,2])test(`OTA v${version} authenticates and transfers with MTU 23`,async()=>{
  const nodes=new Map();
  globalThis.document={getElementById:id=>{
    if(!nodes.has(id))nodes.set(id,{value:'',files:[],addEventListener(type,fn){this[type]=fn;}});
    return nodes.get(id);
  }};
  const $=id=>document.getElementById(id);
  const ota=await import('data:text/javascript;base64,'+Buffer.from(source+`\n// case ${version}`).toString('base64'));
  let state=0,mask=0,size=0,written=0,verified=false;
  const nonce=new Uint8Array(16).fill(3),digest=new Uint8Array(32),received=[];
  const info={readValue:async()=>{const d=new DataView(new ArrayBuffer(32));d.setUint8(0,version);d.setUint8(1,state);d.setUint8(3,mask);new Uint8Array(d.buffer,4,16).set(nonce);d.setUint32(20,written,true);d.setUint32(24,size,true);d.setUint32(28,1310720,true);return d;}};
  const command={writeValueWithResponse:async b=>{
    if(b[0]===1){size=new DataView(b.buffer,b.byteOffset+1,4).getUint32(0,true);state=1;}
    if(b[0]===2){digest.set(b.slice(2),b[1]*16);mask|=1<<b[1];}
    if(b[0]===3){
      const msg=new Uint8Array(52);msg.set(nonce);new DataView(msg.buffer).setUint32(16,size,true);msg.set(digest,20);
      const key=await crypto.subtle.importKey('raw',version===1?new Uint8Array(16).fill(0xab):new TextEncoder().encode('12345'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
      const expected=new Uint8Array(await crypto.subtle.sign('HMAC',key,msg));
      assert.deepEqual(b.slice(1),expected.slice(0,16));verified=true;state=2;
    }
    if(b[0]===4){assert.equal(written,size);assert.deepEqual(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(received))),digest);state=4;}
    if(b[0]===5)state=0;
  }};
  const data={writeValueWithResponse:async b=>{if(b.length>18)throw Error('MTU');assert.ok(verified);received.push(...b);written+=b.length;}};
  await ota.connectOta({getCharacteristic:async id=>id.includes('0006')?info:id.includes('0007')?command:data},fn=>fn());
  if(version===2)assert.equal($('ota-secret').value,'12345');
  else $('ota-secret').value='ab'.repeat(16);
  const bytes=new Uint8Array(4096).fill(42);bytes[0]=0xe9;
  $('ota-file').files=[{name:'app.bin',arrayBuffer:async()=>bytes.buffer}];
  await $('ota-start').click();
  assert.equal(state,4,$('ota-status').textContent);assert.equal(written,4096);assert.equal($('ota-progress').value,100);assert.equal($('ota-secret').value,'');
  ota.disconnectOta();
});

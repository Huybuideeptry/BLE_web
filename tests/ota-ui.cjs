const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    for(const version of [1,2]){
    await page.goto('http://127.0.0.1:8765/lfp4s/');
    await page.click('#tab-settings');
    assert.equal(await page.locator('#ota-start').isDisabled(),true);
    await page.evaluate(async(version)=>{
      const ota=await import('/lfp4s/ota.js?v=tuning1');
      const s={state:0,error:0,mask:0,nonce:Uint8Array.from({length:16},(_,i)=>i),written:0,size:0,capacity:0x140000,digest:new Uint8Array(32),chunks:0,verified:false};
      window.otaMock=s;
      const put32=(d,o,n)=>d.setUint32(o,n,true);
      const info={readValue:async()=>{const d=new DataView(new ArrayBuffer(32));d.setUint8(0,version);d.setUint8(1,s.state);d.setUint8(2,s.error);d.setUint8(3,s.mask);new Uint8Array(d.buffer,4,16).set(s.nonce);put32(d,20,s.written);put32(d,24,s.size);put32(d,28,s.capacity);return d;}};
      const command={writeValueWithResponse:async b=>{
        b=new Uint8Array(b);switch(b[0]){
          case 1:s.size=new DataView(b.buffer,b.byteOffset+1,4).getUint32(0,true);s.state=1;break;
          case 2:s.digest.set(b.slice(2),b[1]*16);s.mask|=1<<b[1];break;
          case 3:{const msg=new Uint8Array(52);msg.set(s.nonce);new DataView(msg.buffer).setUint32(16,s.size,true);msg.set(s.digest,20);const key=await crypto.subtle.importKey('raw',version===1?new Uint8Array(16).fill(0xab):new TextEncoder().encode('12345'),{name:'HMAC',hash:'SHA-256'},false,['sign']);const expected=new Uint8Array(await crypto.subtle.sign('HMAC',key,msg));if(!expected.slice(0,16).every((v,i)=>v===b[i+1]))throw Error('Invalid HMAC');s.state=2;s.verified=true;break;}
          case 4:if(s.written!==s.size)throw Error('Incomplete');s.state=4;break;
          case 5:s.state=0;break;
        }
      }};
      const data={writeValueWithResponse:async b=>{if(b.byteLength>18)throw Error('MTU 23');if(!s.verified)throw Error('Unauthenticated');s.written+=b.byteLength;s.chunks++;}};
      await ota.connectOta({getCharacteristic:async id=>{if(id.includes('0006'))return info;if(id.includes('0007'))return command;if(id.includes('0008'))return data;throw new DOMException('missing','NotFoundError');}},fn=>fn());
    },version);
    if(version===2)assert.equal(await page.locator('#ota-secret').inputValue(),'12345');
    const bytes=Buffer.alloc(4096,0x42);bytes[0]=0xe9;
    await page.setInputFiles('#ota-file',{name:'moli3206_registers.ino.bin',mimeType:'application/octet-stream',buffer:bytes});
    if(version===1)await page.fill('#ota-secret','ab'.repeat(16));
    await page.click('#ota-start');
    await page.waitForFunction(()=>document.querySelector('#ota-status').textContent.includes('Đã kiểm tra SHA-256'),{timeout:20000});
    assert.equal(await page.locator('#ota-progress').getAttribute('value'),'100');
    assert.equal(await page.evaluate(()=>window.otaMock.written),4096);
    assert.equal(await page.evaluate(()=>window.otaMock.verified),true);
    assert.ok(await page.evaluate(()=>window.otaMock.chunks)>200);
    assert.equal(await page.locator('#ota-secret').inputValue(),'');
    assert.deepEqual(errors,[]);
    console.log('OTA UI PASS: authenticated START/HASH/DATA/FINISH, MTU fallback, progress and secret clearing.');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});

const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto('http://127.0.0.1:8765/lfp4s/');await page.click('#tab-home');
assert.equal(await page.locator('#view-home').isVisible(),true);assert.equal(await page.locator('#view-status').isVisible(),false);
assert.equal(await page.locator('.register-card').count(),93);
await page.evaluate(async()=>{
const {connectRegisters}=await import('/lfp4s/register-view.js?v=registers1');
const d=new DataView(new ArrayBuffer(160));d.setUint8(0,1);d.setUint8(1,7);d.setUint8(2,160);[4,8,12,124].forEach(i=>d.setUint32(i,1000,true));
const cfg={0x41:5,0x43:99,0x44:0x15,0x45:0xad,0x46:125,0x47:230,0x48:1,0x49:125,0x4a:0xd2,0x4b:12,0x4c:0xf5,0x55:120,0x56:120,0x57:12,0x58:0x90,0x59:0x55,0x5a:2};Object.entries(cfg).forEach(([a,v])=>d.setUint8(16+Number(a)-64,v));d.setUint8(45,0xb3);d.setUint8(70,7);
[17771,17777,17780,18221,0,0].forEach((v,i)=>d.setUint16(43+0x6f-0x60+i*2,v,true));[1,-11,-14,-24,-14,0.0215,0,5,NaN,0].forEach((v,i)=>d.setFloat32(80+i*4,v,true));
window.mockSnapshot=d;await connectRegisters({getCharacteristic:async()=>({readValue:async()=>window.mockSnapshot})},fn=>fn());
});
assert.match(await page.locator('#reg-summary').innerText(),/2500 mV/);assert.match(await page.locator('#reg-summary').innerText(),/3650 mV/);
await page.fill('#reg-search','0x4A');assert.equal(await page.locator('.register-card:visible').count(),1);await page.locator('.register-card:visible summary').click();assert.match(await page.locator('.register-card:visible').innerText(),/Sạc, nghỉ hoặc xả/);
await page.fill('#reg-search','');await page.screenshot({path:'/tmp/moli-registers-mobile.png',fullPage:false});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
await page.selectOption('#reg-group','otp');assert.equal(await page.locator('.register-card:visible').count(),28);
await page.evaluate(async()=>{window.mockSnapshot.setUint8(1,0);});await page.click('#reg-refresh');assert.equal(await page.locator('.reg-value').filter({hasText:'0x'}).count(),0);
await page.evaluate(async()=>{const m=await import('/lfp4s/register-view.js?v=registers1');m.disconnectRegisters();});assert.equal(await page.locator('#reg-refresh').isDisabled(),true);
await page.evaluate(async()=>{const m=await import('/lfp4s/register-view.js?v=registers1');await m.connectRegisters({getCharacteristic:async()=>{throw new DOMException('missing','NotFoundError')}},fn=>fn());});assert.match(await page.locator('#reg-status').innerText(),/Firmware hiện tại chưa/);
await page.click('#tab-settings');assert.equal(await page.locator('#zero').isVisible(),true);await page.click('#tab-status');assert.equal(await page.locator('#soc').isVisible(),true);
await page.setViewportSize({width:320,height:700});await page.click('#tab-home');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
assert.deepEqual(errors,[]);console.log('UI PASS: tabs, 93 registers, snapshot decode, filters, invalid banks, disconnect, old firmware, 320/390px overflow.');await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1;});

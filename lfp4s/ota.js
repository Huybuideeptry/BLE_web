// OTA v2 uses a UTF-8 password; v1 retains the legacy 16-byte HEX key.
const BASE='b5f600';
const uuid=n=>`${BASE}${n.toString(16).padStart(2,'0')}-8b1c-46f9-99d4-3a902b01a123`;
const $=id=>document.getElementById(id);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const status=message=>$('ota-status').textContent=message;
let infoChar,cmdChar,dataChar,queue=fn=>fn(),busy=false,epoch=0;
const write=(ch,bytes)=>queue(()=>ch.writeValueWithResponse(bytes));
const read=()=>queue(()=>infoChar.readValue());
const getInfo=async()=>{
  const d=await read();
  if(d.byteLength!==32||![1,2].includes(d.getUint8(0)))throw Error('Firmware OTA không đúng phiên bản');
  return {version:d.getUint8(0),state:d.getUint8(1),error:d.getUint8(2),mask:d.getUint8(3),nonce:new Uint8Array(d.buffer,d.byteOffset+4,16).slice(),written:d.getUint32(20,true),size:d.getUint32(24,true),capacity:d.getUint32(28,true)};
};
const requireActive=token=>{if(token!==epoch||!infoChar)throw Error('BLE đã ngắt kết nối');};
async function waitFor(test,token,timeout=12000){
  const until=Date.now()+timeout;
  while(Date.now()<until){
    requireActive(token);
    const s=await getInfo();
    if(s.state===5)throw Error(`ESP32 từ chối cập nhật (mã lỗi ${s.error})`);
    if(test(s))return s;
    await delay(80);
  }
  throw Error('ESP32 không xác nhận dữ liệu trong thời gian chờ');
}
const little32=n=>new Uint8Array([n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255]);
const fromHex=hex=>Uint8Array.from(hex.match(/../g),byte=>parseInt(byte,16));
async function upload(){
  if(busy||!infoChar)return;
  const file=$('ota-file').files[0],secret=$('ota-secret').value.trim();
  if(!file||!secret){status('Chọn file .bin và nhập mật khẩu OTA.');return;}
  if(!file.name.toLowerCase().endsWith('.bin')){status('Chỉ chọn file firmware .bin của ESP32-C3.');return;}
  const token=epoch;
  busy=true;$('ota-start').disabled=true;$('ota-cancel').disabled=false;
  let started=false;
  try{
    const bytes=new Uint8Array(await file.arrayBuffer());
    requireActive(token);
    const initial=await getInfo();
    if(initial.version===1&&!/^[0-9a-fA-F]{32}$/.test(secret))throw Error('Firmware cũ cần OTA KEY 32 ký tự HEX trên Serial để nâng cấp lần này.');
    if(bytes.length<4096||bytes.length>initial.capacity||bytes[0]!==0xE9)throw Error(`File không phải ứng dụng ESP32 hoặc vượt vùng OTA (${initial.capacity} byte).`);
    if(initial.state===2)throw Error('ESP32 đang nhận một bản cập nhật khác.');
    status('Đang tính mã kiểm tra SHA-256…');
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    requireActive(token);
    await write(cmdChar,new Uint8Array([1,...little32(bytes.length)])); started=true;
    await waitFor(s=>s.state===1&&s.size===bytes.length&&s.mask===0,token);
    for(let i=0;i<2;i++){
      await write(cmdChar,new Uint8Array([2,i,...digest.slice(i*16,(i+1)*16)]));
      await waitFor(s=>s.state===1&&(s.mask&(1<<i)),token);
    }
    const authData=new Uint8Array([...initial.nonce,...little32(bytes.length),...digest]);
    const key=await crypto.subtle.importKey('raw',initial.version===1?fromHex(secret):new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const signature=new Uint8Array(await crypto.subtle.sign('HMAC',key,authData));
    $('ota-secret').value='';
    await write(cmdChar,new Uint8Array([3,...signature.slice(0,16)]));
    await waitFor(s=>s.state===2&&s.written===0,token);
    let offset=0,chunkSize=160;
    while(offset<bytes.length){
      requireActive(token);
      const end=Math.min(offset+chunkSize,bytes.length);
      try{await write(dataChar,bytes.subarray(offset,end));}
      catch(error){
        const current=await getInfo();
        if(current.written===end){offset=end;continue;}
        if(current.written!==offset)throw Error('Mất đồng bộ byte OTA: '+current.written);
        if(chunkSize>18){chunkSize=chunkSize>64?64:18;continue;}
        throw error;
      }
      await waitFor(s=>s.state===2&&s.written===end,token);
      offset=end;
      const percent=Math.floor(offset*100/bytes.length);
      $('ota-progress').value=percent;
      status(`Đang nạp: ${percent}% · ${offset}/${bytes.length} byte. Giữ điện thoại gần bình và màn hình sáng.`);
    }
    await write(cmdChar,new Uint8Array([4]));
    await waitFor(s=>s.state===4,token,30000);
    status('Đã kiểm tra SHA-256 và ghi xong. ESP32 sẽ khởi động lại; kết nối BLE lại sau vài giây.');
    started=false;
  }catch(error){
    status('Cập nhật chưa hoàn tất: '+error.message);
    if(started&&infoChar&&token===epoch){try{await write(cmdChar,new Uint8Array([5]));}catch{}}
  }finally{
    if(token===epoch){busy=false;$('ota-start').disabled=!infoChar;$('ota-cancel').disabled=true;}
  }
}
$('ota-start').addEventListener('click',upload);
$('ota-cancel').addEventListener('click',async()=>{
  epoch++;busy=false;
  $('ota-start').disabled=!infoChar;$('ota-cancel').disabled=true;
  if(cmdChar)try{await write(cmdChar,new Uint8Array([5]));}catch{}
  status('Đã hủy cập nhật. ESP32 giữ firmware cũ.');
});
export async function connectOta(service,serialGatt){
  disconnectOta();const token=epoch;queue=serialGatt;
  try{
    const info=await queue(()=>service.getCharacteristic(uuid(6)));
    const cmd=await queue(()=>service.getCharacteristic(uuid(7)));
    const data=await queue(()=>service.getCharacteristic(uuid(8)));
    if(token!==epoch)return;
    infoChar=info;cmdChar=cmd;dataChar=data;
    const s=await getInfo();
    if(token!==epoch)return;
    $('ota-secret').value=s.version===2?'12345':'';
    $('ota-secret').placeholder=s.version===2?'Mặc định 12345':'OTA KEY cũ: 32 ký tự HEX';
    $('ota-start').disabled=false;
    status(`Sẵn sàng cập nhật qua BLE · vùng OTA ${Math.floor(s.capacity/1024)} KiB.`);
  }catch(e){
    if(token===epoch)status(e.name==='NotFoundError'?'Firmware hiện tại chưa có OTA. Cần nạp bản có OTA một lần bằng USB trước khi đóng hộp.':'Không mở được OTA: '+e.message);
  }
}
export function disconnectOta(){
  epoch++;infoChar=cmdChar=dataChar=null;busy=false;
  $('ota-start').disabled=true;$('ota-cancel').disabled=true;
  status('Chưa kết nối BLE để cập nhật firmware.');
}

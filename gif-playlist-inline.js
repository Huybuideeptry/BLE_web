export function mountPlaylist(container,host){
  const MARKUP="<h2>Playlist GIF trên C3</h2><p id=\"pl-connection\">Kết nối BLE ở đầu trang BMS để tải playlist.</p><div class=\"pl-editor-target\" id=\"pl-editorTarget\"><label>Slot nhận GIF đã chỉnh <select id=\"pl-target\"><option value=\"\">＋ Tạo slot mới khi nạp</option></select></label></div><section class=\"pl-box\"><div class=\"section-title\"><h2>Bộ nhớ GIF</h2><button id=\"pl-refresh\" disabled>Làm mới</button></div><progress id=\"pl-memory\" max=\"1\" value=\"0\"></progress><p id=\"pl-memoryText\">Kết nối để xem dung lượng LittleFS thực tế.</p><small>Để lại 16 KiB dự phòng. Khi thay GIF, cần đủ chỗ cho file mới trong lúc vẫn giữ file cũ.</small></section>\n<section class=\"pl-box\"><div class=\"section-title\"><h2>Thứ tự phát</h2><div class=\"actions\"><button id=\"pl-add\" disabled>＋ Thêm slot</button><button id=\"pl-many\" disabled>Thêm nhiều GIF</button><button id=\"pl-stop\" disabled>Về tổng quan</button></div></div><p class=\"hint\">Dùng ↑ ↓ để đổi thứ tự. Slot trống được bỏ qua khi phát. Không đặt sẵn giới hạn số slot; dung lượng lưu trữ là giới hạn thực tế.</p><div id=\"pl-slots\" class=\"slots\"><p>Chưa tải danh sách.</p></div><input id=\"pl-files\" type=\"file\" accept=\"image/gif,.gif\" multiple hidden><input id=\"pl-oneFile\" type=\"file\" accept=\"image/gif,.gif\" hidden></section>\n<section id=\"pl-uploadPanel\" hidden><h2 id=\"pl-uploadTitle\">Đang nạp</h2><progress id=\"pl-progress\" max=\"1\" value=\"0\"></progress><p id=\"pl-uploadText\"></p><button id=\"pl-cancel\">Hủy nạp</button></section>\n<p id=\"pl-message\" role=\"status\"></p><details><summary>Nhật ký</summary><pre id=\"pl-log\"></pre></details>";
const SERVICE='7e7a0001-8a5c-4d21-9b44-12d0a35d0001';
const UUID={command:'7e7a0011-8a5c-4d21-9b44-12d0a35d0001',data:'7e7a0012-8a5c-4d21-9b44-12d0a35d0001',status:'7e7a0013-8a5c-4d21-9b44-12d0a35d0001'};
const root=document.createElement('div');root.className='bms-playlist';
  root.innerHTML=MARKUP;
  container.append(root);
  const $=id=>root.querySelector('#pl-'+id),encoder=new TextEncoder(),decoder=new TextDecoder();
  const uploadButton=host.getUploadButton();
  if(uploadButton){$('editorTarget').append(uploadButton);uploadButton.textContent='Nạp GIF vào slot đã chọn';}
let device=null,chr={},state=null,slots=[],busy=false,cancelled=false,requestId=0,lastStatus=null,wake=[];
let selectedSlot=null,disconnectHandler=null,selectedTarget="";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const size=n=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KiB`:`${(n/1048576).toFixed(2)} MiB`;
function log(s){$('log').textContent=(new Date().toLocaleTimeString()+' '+s+'\n'+$('log').textContent).slice(0,16000);host.log?.('[Playlist] '+s);}
function message(s,error=false){$('message').textContent=s;$('message').classList.toggle('error',error);log(s);}
function connected(){return !!device?.gatt?.connected&&!!chr.command;}
function controls(){
  const locked=busy||host.isBusy();
  $('refresh').disabled=locked||!host.getDevice()?.gatt?.connected;
  for(const id of ['add','many','stop'])$(id).disabled=locked||!connected();
  root.querySelectorAll('.slot-actions button').forEach(b=>b.disabled=locked||!connected()||b.dataset.edge==='true');
  $('target').disabled=locked||!connected();
  if(uploadButton)uploadButton.disabled=locked||!connected()||!host.getEditorOutput();
  $('cancel').disabled=cancelled;
}
function decodeStatus(value){
  const v=value instanceof DataView?value:new DataView(value.buffer,value.byteOffset,value.byteLength);
  if(v.byteLength!==20||v.getUint8(0)!==0xa3)return null;
  return {state:v.getUint8(1),error:v.getUint8(2),session:v.getUint32(4,true),received:v.getUint32(8,true),size:v.getUint32(12,true),payload:v.getUint16(16,true),window:v.getUint8(18)};
}
function gotStatus(value){const s=decodeStatus(value);if(!s)return;lastStatus=s;const callbacks=wake;wake=[];callbacks.forEach(fn=>fn());}
function statusChanged(event){gotStatus(event.target.value);}
async function request(op,args={}){
  if(!connected())throw Error('BLE chưa kết nối.');
  const rid=++requestId,p=encoder.encode(JSON.stringify({rid,op,...args}));
  if(p.length>192)throw Error('Lệnh quá dài.');
  await chr.command.writeValueWithResponse(p);
  const until=performance.now()+15000;
  while(performance.now()<until){
    if(!connected())throw Error('BLE đã ngắt.');
    const value=await chr.command.readValue();let result;
    try{result=JSON.parse(decoder.decode(value));}catch{await sleep(30);continue;}
    if(result.rid===rid&&typeof result.ok==='boolean'){
      if(!result.ok)throw Error(result.error||'C3 từ chối lệnh.');return result;
    }
    await sleep(25);
  }
  throw Error('C3 chưa trả lời lệnh trong 15 giây.');
}
function shortName(input){
  let s='';for(const c of input.replace(/[\u0000-\u001f]/g,' ')){if(encoder.encode(s+c).length>48)break;s+=c;}return s.trim()||'GIF';
}
function render(){
  $('slots').replaceChildren();
  if(!slots.length){const p=document.createElement('p');p.textContent='Chưa có slot. Bấm “Thêm slot” hoặc “Thêm nhiều GIF”.';$('slots').append(p);}
  slots.forEach((entry,index)=>{
    const row=document.createElement('article');row.className='slot';
    const label=document.createElement('div'),top=document.createElement('div');top.className='slot-top';
    const number=document.createElement('span');number.className='number';number.textContent=index+1;
    const name=document.createElement('strong');name.className='slot-name';name.textContent=entry.name;
    top.append(number,name);label.append(top);
    const meta=document.createElement('p');meta.className='meta';meta.textContent=entry.bytes?size(entry.bytes):'Slot trống · chưa nạp GIF';
    if(entry.id===state?.current){meta.classList.add('current');meta.textContent+=' · đang chọn';}label.append(meta);
    const buttons=document.createElement('div');buttons.className='slot-actions';
    const button=(text,handler,edge=false)=>{const b=document.createElement('button');b.textContent=text;b.dataset.edge=String(edge);b.onclick=()=>exclusive(handler);buttons.append(b);return b;};
    button('↑',async()=>{await request('move',{id:entry.id,dir:-1});await refresh();},index===0);
    button('↓',async()=>{await request('move',{id:entry.id,dir:1});await refresh();},index===slots.length-1);
    button('Nạp GIF',async()=>{selectedSlot=entry.id;$('oneFile').click();});
    button('Phát từ đây',async()=>{await request('play',{id:entry.id});await refresh();},!entry.bytes);
    button('Đổi tên',async()=>{const name=prompt('Tên slot (tối đa 48 byte UTF-8):',entry.name);if(name!==null){await request('rename',{id:entry.id,name:shortName(name)});await refresh();}});
    const del=button('Xóa',async()=>{if(confirm(`Xóa slot “${entry.name}” và GIF trong slot này?`)){await request('delete',{id:entry.id});await refresh();}});del.className='danger';
    row.append(label,buttons);$('slots').append(row);
  });controls();
}
async function refresh(){
  state=await request('state');
  if(!state.mounted)throw Error('LittleFS chưa sẵn sàng. Kiểm tra partition/mount trên C3.');
  $('memory').max=state.total||1;$('memory').value=state.total-state.free;
  $('memoryText').textContent=`Đã dùng ${size(state.total-state.free)} / ${size(state.total)} · còn ${size(state.free)} · có thể nạp thêm khoảng ${size(Math.max(0,state.free-state.reserve))}`;
  slots=[];
  for(let index=0;index<state.count;index++){
    const entry=await request('list',{index});if(entry.done)break;slots.push(entry);
  }
  const oldTarget=selectedTarget;
  $('target').replaceChildren();
  const fresh=document.createElement('option');fresh.value='';fresh.textContent='＋ Tạo slot mới khi nạp';$('target').append(fresh);
  for(const entry of slots){const option=document.createElement('option');option.value=String(entry.id);option.textContent=entry.name;$('target').append(option);}
  $('target').value=slots.some(x=>String(x.id)===oldTarget)?oldTarget:'';selectedTarget=$('target').value;
  render();
}
async function attachCore(target){
  if(!target?.gatt?.connected)throw Error('Kết nối BLE ở đầu trang BMS trước.');
  chr.status?.removeEventListener('characteristicvaluechanged',statusChanged);
  if(device&&disconnectHandler)device.removeEventListener('gattserverdisconnected',disconnectHandler);
  device=target;chr={};lastStatus=null;
  disconnectHandler=()=>{cancelled=true;chr.status?.removeEventListener('characteristicvaluechanged',statusChanged);chr={};lastStatus=null;wake.splice(0).forEach(fn=>fn());$('connection').textContent='BLE đã ngắt — dùng nút Kết nối ở đầu trang';controls();};
  device.addEventListener('gattserverdisconnected',disconnectHandler);
  try{
    const svc=await device.gatt.getPrimaryService(SERVICE),next={};
    for(const [key,id] of Object.entries(UUID))next[key]=await svc.getCharacteristic(id);
    chr=next;chr.status.addEventListener('characteristicvaluechanged',statusChanged);
    await chr.status.startNotifications();
    $('connection').textContent='Dùng chung BLE: '+(device.name||'C3');
    await refresh();message('Playlist đã sẵn sàng trong mục GIF.');
  }catch(e){
    chr.status?.removeEventListener('characteristicvaluechanged',statusChanged);chr={};
    $('connection').textContent='Playlist chưa sẵn sàng';
    throw Error('Không đọc được playlist. Kiểm tra firmware playlist / cache GATT. '+(e.message||e));
  }
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(bytes){let crc=0xffffffff;for(const b of bytes)crc=crcTable[(crc^b)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function validateGif(bytes){
  if(bytes.length<14||decoder.decode(bytes.subarray(0,3))!=='GIF'||!['87a','89a'].includes(decoder.decode(bytes.subarray(3,6))))throw Error('File không phải GIF hợp lệ.');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(v.getUint16(6,true)!==240||v.getUint16(8,true)!==240)throw Error('GIF phải là 240×240. Chỉnh/xuất GIF ở trang BMS trước rồi chọn file đã chỉnh.');
  if(bytes.at(-1)!==0x3b)throw Error('GIF thiếu trailer hoặc tải chưa đủ.');
}
async function committed(session, offset) {
  const started = performance.now();
  let nextRead = started + 500;

  for (;;) {
    if (!connected()) {
      throw Error('Mất kết nối BLE khi nạp.');
    }

    if (cancelled || host.isCancelled()) {
      throw Error('Đã hủy nạp.');
    }

    if (lastStatus?.session === session) {
      if (lastStatus.state === 4) {
        throw Error(`C3 báo lỗi nạp ${lastStatus.error}`);
      }

      if (lastStatus.received >= offset) {
        return lastStatus;
      }
    }

    const now = performance.now();

    if (now - started >= 15000) {
      throw Error('Hết thời gian chờ C3 xác nhận dữ liệu.');
    }

    // Chỉ đọc dự phòng nếu notify chưa xác nhận đủ dữ liệu.
    if (now >= nextRead) {
      gotStatus(await chr.status.readValue());
      nextRead = performance.now() + 500;
      continue;
    }

    // Notify sẽ đánh thức ngay, không phải đợi hết timer.
    await new Promise(resolve => {
      const done = () => {
        clearTimeout(timer);
        wake = wake.filter(fn => fn !== done);
        resolve();
      };

      const timer = setTimeout(
        done,
        Math.max(1, Math.min(100, nextRead - now))
      );

      wake.push(done);
    });
  }
}

async function upload(file, id) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  validateGif(bytes);

  cancelled = false;
  lastStatus = null;

  $('uploadPanel').hidden = false;
  $('cancel').disabled = false;
  $('uploadTitle').textContent = 'Nạp ' + file.name;
  $('progress').max = bytes.length;
  $('progress').value = 0;

  const session =
    crypto.getRandomValues(new Uint32Array(1))[0] || 1;

  const begin = await request('start', {
    id,
    size: bytes.length,
    crc: crc32(bytes),
    session
  });

  // Firmware báo window bao nhiêu thì dùng bấy nhiêu,
  // giới hạn phía web tối đa 8.
  const payload = Math.min(240, begin.payload);
  const window = Math.min(8, begin.window);

  if (
    !Number.isInteger(payload) || payload < 1 ||
    !Number.isInteger(window) || window < 1
  ) {
    try {
      await request('abort');
    } catch {}

    throw Error('Tham số truyền không hợp lệ.');
  }

  const noRsp =
    chr.data.properties?.writeWithoutResponse !== false &&
    typeof chr.data.writeValueWithoutResponse === 'function';

  log(
    `Upload: payload=${payload} B, ACK mỗi ${window} gói · ` +
    (noRsp ? 'WriteWithoutResponse' : 'WriteWithResponse')
  );

  const started = performance.now();

  let offset = 0;
  let tWrite = 0;
  let tWait = 0;
  let nWrite = 0;
  let slowestWrite = 0;
  let lastUi = 0;

  try {
    while (offset < bytes.length) {
      if (cancelled || host.isCancelled()) {
        throw Error('Đã hủy nạp.');
      }

      for (
        let i = 0;
        i < window && offset < bytes.length;
        i++
      ) {
        if (!connected()) {
          throw Error('Mất kết nối BLE khi nạp.');
        }

        if (cancelled || host.isCancelled()) {
          throw Error('Đã hủy nạp.');
        }

        const n = Math.min(payload, bytes.length - offset);
        const packet = new Uint8Array(n + 4);

        new DataView(packet.buffer).setUint32(
          0, offset, true
        );

        packet.set(
          bytes.subarray(offset, offset + n),
          4
        );

        const w0 = performance.now();

        if (noRsp) {
          await chr.data.writeValueWithoutResponse(packet);
        } else {
          await chr.data.writeValueWithResponse(packet);
        }

        const elapsed = performance.now() - w0;

        tWrite += elapsed;
        nWrite++;
        slowestWrite = Math.max(slowestWrite, elapsed);

        offset += n;
      }

      // Chờ xác nhận đã ghi đủ cả nhóm.
      const a0 = performance.now();

      await committed(session, offset);

      tWait += performance.now() - a0;

      // Giới hạn cập nhật giao diện khoảng 10 lần/giây.
      const now = performance.now();

      if (now - lastUi < 100 && offset < bytes.length) {
        continue;
      }

      lastUi = now;
      $('progress').value = offset;

      const sec = Math.max(
        0.001,
        (now - started) / 1000
      );

      const text =
        `${(offset / bytes.length * 100).toFixed(1)}% · ` +
        `${size(offset)} / ${size(bytes.length)} · ` +
        `${(offset / 1024 / sec).toFixed(1)} KiB/s`;

      $('uploadText').textContent = text;
      host.progress?.(offset, bytes.length, text);
    }

    await request('end', { session });

    message('Đã nạp và kiểm tra CRC: ' + file.name);

    host.progress?.(
      bytes.length,
      bytes.length,
      'Đã nạp GIF vào slot và kiểm tra CRC.'
    );
  } catch (e) {
    if (connected()) {
      try {
        await request('abort');
      } catch {}
    }

    throw e;
  } finally {
    const total = (performance.now() - started) / 1000;

    log(
      `Thống kê: ${nWrite} gói · ` +
      `mỗi lệnh ghi TB ${
        (tWrite / Math.max(1, nWrite)).toFixed(1)
      } ms ` +
      `(chậm nhất ${slowestWrite.toFixed(0)} ms) · ` +
      `tổng ghi ${(tWrite / 1000).toFixed(1)} s · ` +
      `chờ ACK ${(tWait / 1000).toFixed(1)} s / ` +
      `${total.toFixed(1)} s` +
      (document.hidden ? ' · TAB BỊ ẨN' : '')
    );
  }
}
async function exclusive(action){
  if(busy)return;busy=true;controls();
  try{await host.run(action);}catch(e){message(e.message||String(e),true);host.onError?.(e);}
  finally{busy=false;controls();}
}
$('refresh').onclick=()=>exclusive(async()=>{if(!connected())await attachCore(host.getDevice());else await refresh();});
$('add').onclick=()=>exclusive(async()=>{const name=prompt('Tên slot mới:',`GIF ${slots.length+1}`);if(name!==null){const entry=await request('add',{name:shortName(name)});selectedTarget=String(entry.id);await refresh();}});
$('many').onclick=()=>$('files').click();
$('stop').onclick=()=>exclusive(async()=>{await request('stop');message('Đã về tổng quan.');});
$('cancel').onclick=()=>{cancelled=true;host.cancel();$('cancel').disabled=true;};
$('oneFile').onchange=e=>{const file=e.target.files[0],id=selectedSlot;e.target.value='';if(file&&id!==null)exclusive(async()=>{try{await upload(file,id);}finally{if(connected())await refresh();}});};
$('files').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';if(files.length)exclusive(async()=>{
  try{for(const file of files){const bytes=new Uint8Array(await file.arrayBuffer());validateGif(bytes);const slot=await request('add',{name:shortName(file.name)});await upload(file,slot.id);if(cancelled)break;}}
  finally{if(connected())await refresh();}
});};
controls();
  $('target').onchange=()=>{selectedTarget=$('target').value;};
  async function uploadEdited(){
    return exclusive(async()=>{
      let output=host.getEditorOutput();if(!output)throw Error('Tạo GIF240×240 trước khi nạp.');
      if(output.arrayBuffer)output=new Uint8Array(await output.arrayBuffer());
      else if(!(output instanceof Uint8Array))output=new Uint8Array(output);
      validateGif(output);
      let id;
      if($('target').value===''){
        const entry=await request('add',{name:shortName(host.getEditorName()||'GIF đã chỉnh')});id=entry.id;selectedTarget=String(id);
      }else id=Number($('target').value);
      const file={name:host.getEditorName()||'GIF đã chỉnh',arrayBuffer:async()=>output.buffer.slice(output.byteOffset,output.byteOffset+output.byteLength)};
      try{await upload(file,id);}finally{if(connected())await refresh();}
    });
  }
  const controlTimer=setInterval(controls,250);
  return {
    attach:target=>exclusive(()=>attachCore(target)),uploadEdited,
    destroy(){clearInterval(controlTimer);chr.status?.removeEventListener('characteristicvaluechanged',statusChanged);if(device&&disconnectHandler)device.removeEventListener('gattserverdisconnected',disconnectHandler);root.remove();}
  };
}

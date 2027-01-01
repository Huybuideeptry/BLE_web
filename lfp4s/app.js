import { connectRegisters, disconnectRegisters } from './register-view.js?v=registers1';
import { connectOta, disconnectOta } from './ota.js?v=tuning1';
let gattQueue=Promise.resolve();
const serialGatt=fn=>{const task=gattQueue.then(fn);gattQueue=task.catch(()=>{});return task};
const SERVICE='b5f60001-8b1c-46f9-99d4-3a902b01a123';
const LIVE='b5f60002-8b1c-46f9-99d4-3a902b01a123';
const META='b5f60003-8b1c-46f9-99d4-3a902b01a123';
const CONTROL='b5f60004-8b1c-46f9-99d4-3a902b01a123';
const $=id=>document.getElementById(id);
const bluetooth=globalThis.bmsBluetooth||navigator.bluetooth;
let connecting=false;
let device, live, meta, control, metaTimer, lastPacket=0;
const show=(id,value)=>$(id).textContent=value;
const integer=(v,unit='')=>v===null?'—':v.toFixed(0)+unit;
function status(text,kind=''){show('message',text);$('message').className='message '+kind}

function parseLive(d){
  if(d.byteLength!==20||d.getUint8(0)!==1)throw Error('Gói BLE không đúng phiên bản');
  const f=d.getUint8(1),v=[];
  for(let i=0;i<4;i++)v.push(d.getUint16(5+i*2,true));
  const signed=d.getInt16(13,true),soc=d.getUint16(15,true),rem=d.getUint16(17,true);
  return {valid:!!(f&1),currentValid:!!(f&2),socValid:!!(f&4),socEstimated:!!(f&8),
    flags:[d.getUint8(2),d.getUint8(3),d.getUint8(4)],cells:v,
    current:!(f&2)||signed===32767?null:signed/100,
    soc:!(f&4)||soc===65535?null:soc/10,remaining:!(f&4)||rem===65535?null:rem,seq:d.getUint8(19)};
}

function render(x){
  if(!x.valid){status('Chưa đọc được MoLi3206; kiểm tra địa chỉ và dây I²C','bad');return}
  const cells=x.cells.map(v=>v/1000),hi=Math.max(...cells),lo=Math.min(...cells);
  const total=cells.reduce((a,b)=>a+b,0),state=x.flags[2];
  const fault=x.flags[0]||((x.flags[1]&31)!==0);

  show('voltage',total.toFixed(2)+' V');
  show('current',x.current===null?'— A':(x.current>=0?'+':'')+x.current.toFixed(2)+' A');
  show('soc',x.soc===null?'—':Math.round(x.soc)+'%');
  show('soc-note',x.soc===null?'Đang chờ dữ liệu để ước lượng SOC':x.socEstimated?'SOC ước lượng từ điện áp + đếm dòng · 5 Ah':'SOC đếm dòng · dung lượng 5 Ah');
  $('progress').style.strokeDasharray=`${x.soc===null?0:Math.max(0,Math.min(585,x.soc*5.85))} 780`;
  show('remaining',x.remaining===null?'—':(x.remaining/1000).toFixed(2));
  show('hi',hi.toFixed(3));show('lo',lo.toFixed(3));show('delta',integer((hi-lo)*1000));
  for(let i=0;i<4;i++)show('c'+(i+1),cells[i].toFixed(3)+' V');
  show('power',x.current===null?'—':(total*x.current).toFixed(1)+' W');

  // Cell đang cân bằng (ước tính): BAL=1 và cell cao hơn cell thấp nhất >= 20 mV (VDIFF trong OTP)
  const balOn=!!(state&0x80);
  const balCells=[];
  cells.forEach((c,i)=>{if(c-lo>=0.020)balCells.push('C'+(i+1))});
  show('balance-current',balOn?(balCells.length?balCells.join(' '):'Có'):'—');

  // Chiều dòng dựa vào dấu dòng (bit CHGING của chip không đáng tin ở dòng nhỏ)
  let stateText='Nghỉ';
  if(x.current!==null){
    if(x.current>0.1)stateText='Đang sạc';
    else if(x.current<-0.1)stateText='Đang xả';
  }else if(state&8)stateText='Đang sạc';
  else if(state&4)stateText='Đang xả';
  show('state',stateText);

  // chg/dsg = trạng thái MOSFET (bit1, bit0), bal = đang cân bằng (bit7)
  for(const [name,bit] of [['chg',1],['dsg',0],['bal',7]]){
    const yes=!!(state&(1<<bit));
    show(name,yes?'● ON':'● OFF');$(name).className=yes?'on':'off';
  }
  if(fault)status('BMS báo lỗi bảo vệ · xem thanh ghi 0x60/0x61','bad');
  else status('Pin đang hoạt động · '+stateText,'good');
  lastPacket=Date.now();
}

function histFlags(f1,f2){
  const n1=['OV','UV','OCD2','OCD1','OCC','SC','OW','LV'];       // bit 0..7 của 0x63
  const n2=['UTC','OTC','UTD','OTD','OTI','RST','CONV','SLEEP']; // bit 0..7 của 0x64
  const out=[];
  n1.forEach((n,i)=>{if(f1&(1<<i))out.push(n)});
  n2.forEach((n,i)=>{if(f2&(1<<i))out.push(n)});
  return out.length?out.join(' '):'Không';
}

function renderMeta(v){
    if(v.byteLength!==20||v.getUint8(0)!==1)return;
    const cycles=v.getUint32(5,true);
    show('cycles',v.getUint8(1)&4?(cycles/1000).toFixed(2):'—');
    const measured=v.getUint16(3,true);
    show('soh',measured?Math.round(measured/50):'—');
    show('addr','0x'+v.getUint8(9).toString(16).padStart(2,'0'));
    $('full').disabled=!(v.getUint8(1)&1);
    $('zero').disabled=!control;

    const i8=o=>{const t=v.getInt8(o);return t===-128?null:t};
    const t1=i8(17),t2=i8(18),tc=i8(19);
    const fmt=t=>t===null?'—':t+' °C';
    show('temp',t1===null?'Không có dữ liệu':(t2===null?fmt(t1):fmt(t1)+' / '+fmt(t2)));
    $('temp').title='Nhiệt độ nội chip (tham khảo): '+fmt(tc);

    show('hist',histFlags(v.getUint8(14),v.getUint8(15)));
}

async function refreshMeta(){
  if(!meta)return;
  try{
    const target=meta;
    const v=await serialGatt(()=>target.readValue());
    if(meta!==target)return;
    renderMeta(v);
  }catch(e){console.warn(e)}
}

function disconnected(){
  clearInterval(metaTimer);disconnectRegisters();disconnectOta();live=meta=control=null;
  show('device','Chưa kết nối');show('connect','Kết nối');
  $('full').disabled=true;$('zero').disabled=true;
  status('Đã ngắt BLE. Chạm Kết nối để thử lại');
}

async function connect(){
  if(connecting)return;
  if(!bluetooth){status('Cần Chrome Android hoặc trình duyệt hỗ trợ Web Bluetooth qua HTTPS','bad');return}
  connecting=true;
  try{
    if(device?.gatt?.connected){await device.gatt.disconnect();return}
    device=await bluetooth.requestDevice({filters:[{services:[SERVICE]}]});
    device.addEventListener('gattserverdisconnected',disconnected);
    const server=await device.gatt.connect(),service=await server.getPrimaryService(SERVICE);
    live=await service.getCharacteristic(LIVE);
    meta=await service.getCharacteristic(META);
    control=await service.getCharacteristic(CONTROL);
    live.addEventListener('characteristicvaluechanged',e=>{
      try{render(parseLive(e.target.value))}catch(err){status(err.message,'bad')}
    });
    await live.startNotifications();
    show('device',device.name||'MoLi3206');show('connect','Ngắt');
    status('Đã kết nối · đang chờ dữ liệu');
    await refreshMeta();
    await connectRegisters(service,serialGatt);
    await connectOta(service,serialGatt);
    if(meta.properties?.notify){
      meta.addEventListener('characteristicvaluechanged',e=>renderMeta(e.target.value));
      try { await meta.startNotifications(); }
      catch { metaTimer=setInterval(refreshMeta,1000); }
    } else metaTimer=setInterval(refreshMeta,5000);
  }catch(e){
    status('Kết nối lỗi: '+e.message,'bad');
    if(device?.gatt?.connected)await device.gatt.disconnect();
  }finally{connecting=false;}
}

$('connect').addEventListener('click',connect);

$('full').addEventListener('click',async()=>{
  if(!control)return;
  if(!confirm('Chỉ xác nhận khi 4 nhóm cell đã được sạc đầy và dòng sạc đã giảm. Đặt SOC = 100%?'))return;
  try{
    await serialGatt(()=>control.writeValueWithResponse(new TextEncoder().encode('FULL')));
    await refreshMeta();
    show('action-result','Đã gửi lệnh; nếu không thấy SOC 100%, firmware chưa chấp nhận điều kiện đầy (cell phải trong 3,45–3,62 V và dòng < 0,5 A)');
  }catch(e){show('action-result','Không thể xác nhận: '+e.message)}
});

$('zero').addEventListener('click',async()=>{
  if(!control)return;
  if(!confirm('Đã rút sạc và ngắt hoàn toàn tải chưa? Lệnh lấy mẫu dòng khoảng 5 giây để đặt mức 0.'))return;
  try{
    await serialGatt(()=>control.writeValueWithResponse(new TextEncoder().encode('ZERO')));
    show('action-result','Đã gửi ZERO · giữ nguyên không sạc/không tải khoảng 5 giây rồi kiểm tra dòng ≈ 0.00 A');
  }catch(e){show('action-result','Không gửi được ZERO: '+e.message)}
});

setInterval(()=>{if(live&&Date.now()-lastPacket>12000)status('Không nhận dữ liệu mới từ BMS','bad')},3000);

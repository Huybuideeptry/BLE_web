import {REGISTER_UUID,registers,parseSnapshot,decodeFields,summarize,hex} from './registers.mjs';
const $=id=>document.getElementById(id);
let characteristic=null,enqueue=fn=>fn(),snapshot=null,busy=false,generation=0,active='status',timer=null;
const rows=new Map();
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
for(const row of registers){
 const card=el('details',undefined,'register-card');
 const head=el('summary');head.append(el('code',hex(row.address)),el('strong',row.name),el('span',row.access,'permission'),el('b','—','reg-value'));
 const body=el('div',undefined,'register-body');body.append(el('p',row.description));
 const value=el('p','Chưa đọc','register-binary'),fields=el('dl',undefined,'bit-fields');body.append(value,fields);card.append(head,body);$('register-list').append(card);
 rows.set(row.address,{row,card,value,fields,current:head.querySelector('b')});
}
function filter(){
 const q=$('reg-search').value.trim().toLowerCase(),group=$('reg-group').value;let count=0;
 for(const {row,card} of rows.values()){
  const visible=(group==='all'||row.group===group)&&(/^0x[0-9a-f]{1,2}$/.test(q)?row.address===Number(q):`${hex(row.address)} ${row.name} ${row.description} ${row.fields.map(f=>f.name).join(' ')}`.toLowerCase().includes(q));
  card.hidden=!visible;if(visible)count++;
 }
 $('reg-count').textContent=`${count} thanh ghi · bản đồ theo datasheet`;
}
function safeSnapshot(){
 if(!snapshot||Date.now()-snapshot.received>10000)return null;
 const s={...snapshot,regs:new Map(snapshot.regs)};
 for(const [group,mask] of [['config',1],['status',2],['control',4],['otp',8]])if(((s.uptime-s.times[group])>>>0)>10000){
  s.mask&=~mask;for(const row of registers)if(row.group===group)s.regs.delete(row.address);
 }
 return s;
}
function render(){
 const s=safeSnapshot();
 for(const entry of rows.values()){
  const {row,current,value,fields}=entry;const v=s?.regs.get(row.address);
  current.textContent=v===undefined?'—':hex(v);fields.replaceChildren();
  value.textContent=row.blocked?'Địa chỉ chưa thống nhất; không tự đọc.':v===undefined?(row.group==='otp'?'OTP đang khóa hoặc chưa đọc. Không gửi lệnh mở khóa.':'Chưa có dữ liệu hợp lệ / dữ liệu đã cũ.'):`${v} thập phân · ${v.toString(2).padStart(8,'0')} nhị phân`;
  if(v!==undefined)for(const f of decodeFields(row,v)){
   fields.append(el('dt',`[${f.bits}] ${f.name} · ${f.access}`),el('dd',f.value));
  }
 }
 $('reg-summary').replaceChildren();
 if(s)for(const [name,value] of summarize(s)){
  const card=el('div');card.append(el('span',name),el('strong',value));$('reg-summary').append(card);
 }
 filter();
}
async function refresh(){
 if(!characteristic||busy)return;
 const epoch=generation,target=characteristic;busy=true;$('reg-refresh').disabled=true;
 try{
  const data=await enqueue(()=>target.readValue());if(epoch!==generation)return;
  snapshot=parseSnapshot(data);render();
  const failed=[['RAM',1],['ADC/trạng thái',2],['điều khiển',4]].filter(([,b])=>!(snapshot.mask&b)).map(([n])=>n);
  $('reg-status').textContent=failed.length?`Không đọc được: ${failed.join(', ')}. Giá trị lỗi được để trống.`:`Đã đọc lúc ${new Date().toLocaleTimeString('vi-VN')} · Tự cập nhật khi mở tab này. OTP ${snapshot.mask&8?'đã đọc (đang mở sẵn)':'khóa / không đọc'}.`;
 }catch(e){if(epoch===generation){snapshot=null;render();$('reg-status').textContent='Không đọc được thanh ghi: '+e.message;}}
 finally{if(epoch===generation){busy=false;$('reg-refresh').disabled=!characteristic;}}
}
export async function connectRegisters(service,queue){
 disconnectRegisters();enqueue=queue;const epoch=generation;
 try{const ch=await enqueue(()=>service.getCharacteristic(REGISTER_UUID));if(epoch!==generation)return;characteristic=ch;$('reg-refresh').disabled=false;await refresh();}
 catch(e){if(epoch!==generation)return;$('reg-status').textContent=e.name==='NotFoundError'?'Firmware hiện tại chưa có kênh thanh ghi. Nạp bản moli3206_registers; tab Trạng thái vẫn dùng được.':'Không mở được kênh thanh ghi: '+e.message;}
 if(epoch!==generation)return;
 timer=setInterval(()=>{if(active==='home')refresh();},3000);
}
export function disconnectRegisters(){
 generation++;clearInterval(timer);timer=null;characteristic=null;snapshot=null;busy=false;
 $('reg-refresh').disabled=true;$('reg-status').textContent='Chưa kết nối BLE. Không có giá trị thanh ghi hiện hành.';render();
}
function selectTab(name){
 active=name;
 for(const b of document.querySelectorAll('[data-tab]')){const selected=b.dataset.tab===name;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;$('view-'+b.dataset.tab).hidden=!selected;}
 if(name==='home')refresh();
}
const tabs=[...document.querySelectorAll('[data-tab]')];
tabs.forEach((b,i)=>{b.addEventListener('click',()=>selectTab(b.dataset.tab));b.addEventListener('keydown',e=>{let next;if(e.key==='ArrowRight')next=(i+1)%tabs.length;else if(e.key==='ArrowLeft')next=(i+tabs.length-1)%tabs.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=tabs.length-1;else return;e.preventDefault();tabs[next].focus();selectTab(tabs[next].dataset.tab);});});
$('reg-refresh').addEventListener('click',refresh);$('reg-search').addEventListener('input',filter);$('reg-group').addEventListener('change',filter);
setInterval(()=>{if(snapshot&&Date.now()-snapshot.received>10000){snapshot=null;render();$('reg-status').textContent='Dữ liệu thanh ghi đã cũ. Mở tab hoặc bấm Đọc lại để cập nhật.';}},2000);
selectTab('status');render();

export const REGISTER_UUID='b5f60005-8b1c-46f9-99d4-3a902b01a123';
export const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(2,'0');
const f=(name,hi,lo=hi,decode=null,access='R/W')=>({name,hi,lo,decode,access});
const choices=(values,unit='')=>v=>`${values[v]}${unit}`;
const yes=choices(['Không','Có']);
const on=choices(['Tắt','Bật']);
const disabled=choices(['Cho phép','Vô hiệu hóa']);
const seconds=v=>`${v} s`;
const full=(name,decode)=>[f(name,7,0,decode)];
const setBits=(names,decode=on,access='R/W')=>names.map((name,i)=>f(name,i,i,decode,access));
const detect=choices([100,200,300,400,500,1000,1500,2000],' µV');
const temps=['OTC','OTCR','OTD','OTDR','UTC','UTCR','UTD','UTDR'];
const tempDescription=['Quá nhiệt sạc','Phục hồi nhiệt sạc','Quá nhiệt xả','Phục hồi nhiệt xả','Thấp nhiệt sạc','Phục hồi thấp nhiệt sạc','Thấp nhiệt xả','Phục hồi thấp nhiệt xả'];
export function ntcC(r){return r>0?1/(1/298.15+Math.log(r/10)/3435)-273.15:null;}
function thresholdTemp(v,low){const r=low?10*(v+256)/(256-v):10*v/(512-v);const t=ntcC(r);return `${r.toFixed(3)} kΩ · ${t===null?'—':t.toFixed(1)+' °C'} (ước tính NTC 10k/B3435)`;}
const config=[
 ['ID','Mã người dùng',full('ID')],
 ['SCONF1','Cấu hình hệ thống 1',[f('ENMOSR',7,7,yes),f('CHG_HYS',6,6,yes),f('TC',5,4,v=>seconds(v*2+2)),f('BALANCE_MODE',2,2,choices(['BCELL riêng cho 3S','Luân phiên kênh lẻ/chẵn'])),f('CN',1,0,v=>`${v+3}S`)]],
 ['SCONF2','Cấu hình hệ thống 2',[f('TS1_OFF',7,7,disabled),f('TS2_OFF',6,6,disabled),f('OCRA',5,5,choices(['Không tự phục hồi','Tự phục hồi quá dòng xả: 32 s'])),f('CHG_OVR',4,4,choices(['Không cần rút sạc','Cần rút sạc để phục hồi OV'])),f('LUVR',3,3,yes),f('EOW',2,2,on),f('ENMOS',0,0,on)]],
 ['OVR','Phục hồi quá áp, 8 bit thấp',full('OVR[7:0]')],
 ['OV_OWT','Quá áp / phát hiện đứt dây',[f('OWT',6,5,choices([0,2,4,8],' s')),f('OV[3:0]',4,1),f('OVR[8]',0)]],
 ['OVT_OV','Trễ quá áp / 6 bit cao',[f('OVT',7,6,choices([0.2,1,2,4],' s')),f('OV[9:4]',5,0)]],
 ['UVR','Phục hồi thấp áp',full('UVR',v=>`${v*20} mV`)],
 ['UV','Thấp áp, 8 bit thấp',full('UV[7:0]')],
 ['LV_UVT','Cấm sạc thấp áp / trễ UV',[f('LV',6,4,v=>v?`${v*250+500} mV`:'Không cấm sạc thấp áp'),f('BALT',3,3,choices([0.5,4],' s')),f('UV[8]',2),f('UVT',1,0,choices([0.5,1,2,4],' s'))]],
 ['BALV','Ngưỡng điện áp xét cân bằng',full('BALV',v=>`${v*20} mV`)],
 ['BAL_OCD','Cân bằng / trễ quá dòng xả',[f('BALS',7,6,choices(['Chỉ sạc','Sạc hoặc nghỉ','Sạc hoặc xả','Sạc, nghỉ hoặc xả'])),f('BALD',5,4,choices(['Bỏ kiểm tra chênh áp','20 mV','30 mV','50 mV'])),f('OCD2T',3,2,choices([0.2,0.7,2,4],' s')),f('OCD1T',1,0,choices([0.5,1.45,3,6],' s'))]],
 ['SC','Ngắn mạch',[f('SCT',7,5,choices([0.1,0.2,0.4,0.6,0.8,1,1.2,1.6],' ms')),f('SCV',4,0,v=>`${v*16+8} mV trên shunt`)]],
 ['OCC','Phát hiện sạc/xả, trễ quá dòng sạc',[f('DHS',7,5,detect),f('CHS',4,2,detect),f('OCCT',1,0,choices([0.1,1,2,8],' s'))]],
 ...temps.map((name,i)=>[name,tempDescription[i],full(name,v=>thresholdTemp(v,i>=4))]),
 ['OCD1V','Ngưỡng quá dòng xả 1',full('OCD1V',v=>`${v*0.5} mV trên shunt`)],
 ['OCD2V','Ngưỡng quá dòng xả 2',full('OCD2V',v=>`${v} mV trên shunt`)],
 ['OCCV','Ngưỡng quá dòng sạc',full('OCCV',v=>v?`${v} mV trên shunt`:'Tắt bảo vệ quá dòng sạc')],
 ['I2C_CONF','Cấu hình giao tiếp',[f('I2C_CRC_EN',7,7,on),f('I2C_DEVICE_ADDR',6,0,hex)]],
 ['SLEEP_CONF','Cấu hình Sleep',[f('CONF_SLEEP_DELAY',7,7,choices([8,1],' phút')),f('SLEEP_A',6,4,choices(['Không Sleep','400 ms','800 ms','1,6 s','3,2 s','6,4 s','12,8 s','25,6 s'])),f('SLEEP_V2',3,2,choices([200,500,800,1000],' µV')),f('SLEEP_V1',1,0,choices([200,500,800,1000],' µV'))]],
 ['BAL_CONF','Thời lượng cân bằng khi không sạc',[f('BALT_NCHGING',1,0,choices([0.4,1,3,29],' s'))]]
];
const faults=['OV','UV','OCD2','OCD1','OCC','SC','OW','LV'];
const history=['UTC','OTC','UTD','OTD','OTI','RST','STA_CONVERT','SLEEP'];
const statuses=[
 ['BSTATUS1','Bảo vệ đang xảy ra',setBits(faults,yes,'R')],
 ['BSTATUS2','Nhiệt độ / chế độ',setBits(['UTC','OTC','UTD','OTD','OTI','EEPROM','SLEEP'],yes,'R')],
 ['BSTATUS3','Cân bằng, MOSFET, sạc/xả',setBits(['DSG_FET','CHG_FET','DSGING','CHGING','CTLC','CTLD','PD','BAL'],on,'R')],
 ['BFLAG1','Cờ lịch sử bảo vệ (ghi 1 để xóa)',setBits(faults.map(n=>n+'_FLAG'),yes,'R/W1C')],
 ['BFLAG2','Cờ lịch sử hệ thống (ghi 1 để xóa)',setBits(history.map(n=>n+'_FLAG'),yes,'R/W1C')],
 ...['RD1','RD2','TEMP','CUR_CHG','CUR_DSG','CELL1','CELL2','CELL3','CELL4','CELL5','CELL6'].flatMap(name=>[[name+'_L','Byte thấp của '+name,[]],[name+'_H','Byte cao của '+name,[]]]),
 ['CHG_LD_TEST','Tải, bộ sạc, trim nhiệt',[f('LOAD_RM',5,5,choices(['Tải chưa tháo','Tải đã tháo']),'R'),f('CHARGE',4,3,choices(['Không xác định','Đã cắm sạc','Đã tháo sạc','Không xác định']),'R'),f('TSI_OFFSET',2,0,null,'R')]]
];
const controls=[
 ['DIS1','Cấm chức năng bảo vệ',[...setBits(['DIS_OV','DIS_UV','DIS_OCD2','DIS_OCD1','DIS_OCC','DIS_SC'],disabled),f('DIS_LV',7,7,disabled)]],
 ['DIS2','Cấm bảo vệ nhiệt',setBits(['DIS_UTC','DIS_OTC','DIS_UTD','DIS_OTD','DIS_OTI'],disabled)],
 ['DIS3','Cấm cân bằng, điều khiển MOSFET',[...setBits(['DIS_DSG_FET','DIS_CHG_FET'],disabled),f('EN_CR',2,2,on),f('EN_LR',3,3,on),f('ENTER_PD',5,5,null,'W'),f('DIS_PD',6,6,disabled),f('DIS_BAL',7,7,disabled)]],
 ['FAULT_MASK1','Bỏ ngắt MOSFET khi lỗi',setBits(faults.map(n=>'MASK_'+n),choices(['Ngắt khi lỗi','Không ngắt khi lỗi']))],
 ['FAULT_MASK2','Bỏ ngắt theo nhiệt / chế độ thử',[...setBits(['MASK_UTC','MASK_OTC','MASK_UTD','MASK_OTD'],choices(['Ngắt khi lỗi','Không ngắt khi lỗi'])),f('TESTMODE_DISABLE',4,4,choices(['Cho phép thử qua ALERT','Tắt chế độ thử'])),f('I2C_MUTI_W_EN',5,5,on)]],
 ['ALARM_PIN_EN1','Cho phép báo lỗi qua ALERT',setBits(faults.map(n=>'ALARM_EN_'+n),on)],
 ['ALARM_PIN_EN2','Cho phép báo sự kiện qua ALERT',setBits(history.map(n=>'ALARM_EN_'+n),on)],
 ['CONF_OTP_ACCESS_EN','Quyền truy cập OTP',[f('CONF_OTP_ACCESS_EN',3,0,v=>v===5?'OTP đã mở đọc':v===10?'OTP đã mở đọc/ghi':'OTP đang khóa')]]
];
function descriptor([name,description,fields],address,group,access){
 const covered=fields.reduce((m,b)=>m|(((1<<(b.hi-b.lo+1))-1)<<b.lo),0);
 if(fields.length&&covered!==255) fields=[...fields,{name:'RSV',hi:7,lo:0,mask:255^covered,access:'R',decode:v=>'Dự trữ: '+hex(v)}];
 return {address,name,description,fields,group,access};
}
statuses[2][2].filter(b=>b.name==='CTLC'||b.name==='CTLD').forEach(b=>b.decode=choices(['Đang ép MOSFET tắt','Không ép MOSFET tắt']));
export const registers=[
 ...config.map((r,i)=>descriptor(r,0x40+i,'config','R/W')),
 ...statuses.map((r,i)=>descriptor(r,0x60+i,'status',i===3||i===4?'R/W1C':'R')),
 ...controls.map((r,i)=>descriptor(r,0x80+i,'control',i===2?'R/W + W':'R/W')),
 ...[0x88,0x8f].map(address=>({address,name:'FUNC_RST?',description:'Datasheet ghi 0x88 ở bảng chi tiết nhưng 0x8F ở bản đồ. Không tự truy cập khi chưa xác minh.',fields:[],group:'control',access:'R/W?',blocked:true})),
 ...config.map((r,i)=>({address:i,name:'OTP_'+r[0],description:'Bản OTP của '+hex(0x40+i)+'; không tự mở khóa.',fields:[],group:'otp',access:'OTP'})),
 {address:0x3f,name:'CONF_IDENTIFY',description:'Dấu nhận diện OTP (0x4D); không tự mở khóa.',fields:[],group:'otp',access:'OTP'}
];
export function parseSnapshot(d){
 if(d.byteLength!==160||d.getUint8(0)!==1||d.getUint8(2)!==160)throw Error('Gói thanh ghi không đúng phiên bản / độ dài');
 const mask=d.getUint8(1),regs=new Map(),times={config:d.getUint32(4,true),status:d.getUint32(8,true),control:d.getUint32(12,true),otp:d.getUint32(156,true)};
 for(const [bit,start,count,offset] of [[1,0x40,27,16],[2,0x60,28,43],[4,0x80,8,71],[8,0,27,128]])if(mask&bit)for(let i=0;i<count;i++)regs.set(start+i,d.getUint8(offset+i));
 if(mask&8)regs.set(0x3f,d.getUint8(155));
 const params=Array.from({length:10},(_,i)=>d.getFloat32(80+4*i,true));
 return {mask,regs,times,params,flags:d.getUint8(120),uptime:d.getUint32(124,true),received:Date.now()};
}
export function decodeFields(row,value){return row.fields.map(b=>{
 const raw=b.mask!==undefined?value&b.mask:(value>>b.lo)&((1<<(b.hi-b.lo+1))-1);
 return {name:b.name,bits:b.mask!==undefined?hex(b.mask):b.hi===b.lo?`${b.lo}`:`${b.hi}:${b.lo}`,access:b.access,value:b.access==='W'?'Không đọc được':`${raw}${b.decode?' · '+b.decode(raw):''}`};
});}
export function word(regs,a){return regs.has(a)&&regs.has(a+1)?regs.get(a)|(regs.get(a+1)<<8):null;}
export const signed16=v=>v&0x8000?v-65536:v;
export function summarize(s){
 const r=s.regs,items=[],add=(name,value,unit='')=>items.push([name,`${value}${unit}`]);
 if(s.mask&1){
  add('Số nhóm nối tiếp',(r.get(0x41)&3)+3,'S');
  add('OV',(((r.get(0x44)>>1)&15)|((r.get(0x45)&63)<<4))*5,' mV');
  add('OVR',(r.get(0x43)|((r.get(0x44)&1)<<8))*10,' mV');
  add('UV',(r.get(0x47)|(((r.get(0x48)>>2)&1)<<8))*10,' mV');
  add('UVR',r.get(0x46)*20,' mV');add('VOB',r.get(0x49)*20,' mV');
  add('VDIFF',choices(['Không kiểm tra','20 mV','30 mV','50 mV'])((r.get(0x4a)>>4)&3));
  add('Cân bằng khi',choices(['Sạc','Sạc / nghỉ','Sạc / xả','Sạc / nghỉ / xả'])(r.get(0x4a)>>6));
  add('Chờ cân bằng',(r.get(0x48)&8)?4:0.5,' s');add('Lượt khi không sạc',[0.4,1,3,29][r.get(0x5a)&3],' s');
  add('OCD1',r.get(0x55)*0.5,' mV shunt');add('OCD2',r.get(0x56),' mV shunt');add('OCC',r.get(0x57),' mV shunt');add('SC',(r.get(0x4b)&31)*16+8,' mV shunt');
 }
 if(s.mask&2){
  for(let i=0;i<6;i++){const raw=word(r,0x6f+i*2);add(`ADC nhóm ${i+1}${i>=4?' (kênh dư ở 4S)':''}`,((raw&32767)*6/32*(raw&32768?-1:1)).toFixed(2),' mV');}
  for(const [a,name] of [[0x65,'TS1'],[0x67,'TS2']]){const x=word(r,a)*6/5;const rk=x>0&&x<32768?10*x/(32768-x):null;add(name,rk===null?'Không hợp lệ':`${rk.toFixed(3)} kΩ · ${ntcC(rk).toFixed(1)} °C (ước tính)`);}
  add('Nhiệt IC (chưa hiệu chuẩn)',((word(r,0x69)-6336+117.76*(r.get(0x7b)&7))/23.552).toFixed(1),' °C');
  add('0x6B signed16',signed16(word(r,0x6b)),' count');add('0x6D signed16',signed16(word(r,0x6d)),' count');
 }
 const labels=['Gain điện áp','Offset C1 (mV)','Offset C2 (mV)','Offset C3 (mV)','Offset C4 (mV)','A/count','Zero dòng (count)','Danh định (Ah)','Còn lại (Ah)','Đã xả tích lũy (Ah)'];
 s.params.forEach((v,i)=>add(labels[i],Number.isFinite(v)&&(i!==8||(s.flags&1))?+v.toFixed(4):'Chưa hiệu chuẩn'));
 add('TS2 của firmware',(s.flags&4)?'NTC thật':'Không dùng làm nhiệt độ thực');
 return items;
}

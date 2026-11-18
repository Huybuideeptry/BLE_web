export const uuid=n=>`7e7a${n}-8a5c-4d21-9b44-12d0a35d0001`;
export const U={service:uuid('0001'),status:uuid('0002'),cmd:uuid('0005'),ctrl:uuid('0006'),data:uuid('0007'),transfer:uuid('0008'),response:uuid('000a')};
export function crc16(a){let c=65535;for(const v of a){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xa001:0)}return c}
export function crc32(a){let c=0xffffffff;for(const v of a){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
export function decodeBms(a){
 if(a.length!==44||a[0]!==0xab||a[1]!==1||a[2]!==38||a[43]!==0xcd)return null;
 const w=i=>a[i]*256+a[i+1];if(crc16(a.slice(0,41))!==w(41))return null;
 const mode=w(5),scale=mode&0x8000?.01:.1,dir=mode&3;
 const cells=Array.from({length:6},(_,i)=>w(7+i*2)*.01),absCurrent=w(23)*scale;
 return {mode,id:w(3),cells,pack:w(19)*scale,temp:w(21)-100,current:dir===1?absCurrent:dir===2?-absCurrent:absCurrent===0?0:null,
 soc:w(27),full:w(25),remaining:w(37),cycles:w(29),status:w(31),protection:w(33),eta:w(35),control:w(39),balance:(mode>>8)&63,raw:Array.from(a)};
}
export class Reassembler{
 seq=-1; mask=0; bytes=new Uint8Array(44);
 feed(a){
  if(a.length===44)return decodeBms(a);
  if(a[0]!==0xb1||a[3]!==3||a[2]>2||a.length!==(a[2]===2?16:20))return null;
  if(a[1]!==this.seq){this.seq=a[1];this.mask=0;}
  this.bytes.set(a.slice(4),a[2]*16);this.mask|=1<<a[2];
  if(this.mask!==7)return null;this.mask=0;return decodeBms(this.bytes);
 }
}
export function startPacket(kind,bytes,id){const a=new Uint8Array(15),v=new DataView(a.buffer);a.set([1,2,kind]);v.setUint32(3,bytes.length,true);v.setUint32(7,crc32(bytes),true);v.setUint32(11,id,true);return a}
export function controlPacket(op,id){const a=new Uint8Array(5);a[0]=op;new DataView(a.buffer).setUint32(1,id,true);return a}
export function dataPacket(bytes,offset,n){const a=new Uint8Array(n+4);new DataView(a.buffer).setUint32(0,offset,true);a.set(bytes.slice(offset,offset+n),4);return a}
export function transferStatus(a){if(a.length!==20||a[0]!==0xa2)throw Error('Sai phiên bản giao thức upload');const v=new DataView(a.buffer,a.byteOffset,a.byteLength);return {state:a[1],kind:a[2],error:a[3],id:v.getUint32(4,true),received:v.getUint32(8,true),size:v.getUint32(12,true),maxWrite:v.getUint16(16,true),freeKiB:v.getUint16(18,true)}}
export const errorText={1:'Đang có phiên nạp khác',2:'Metadata/lệnh không hợp lệ',3:'Kích thước firmware sai hoặc vượt phân vùng',4:'Ghi flash thất bại',5:'LittleFS chưa khởi tạo hoặc không đủ chỗ để giữ cả GIF cũ và mới',6:'Chưa START',7:'Thiếu dữ liệu',8:'CRC32 không khớp',9:'Firmware không hợp lệ',10:'GIF phải đúng 240×240',11:'Không đổi được file GIF',12:'Độ dài gói sai',13:'Offset không khớp',14:'Đã hủy',15:'Mất BLE',16:'Hàng đợi đầy',17:'Hết thời gian nạp'};

export class ImageEditor{
 output=null;loaded=false;converting=false;playing=true;frame=0;delays=[];serial=0;loadId=0;previewId=0;
 constructor($,changed){
  this.$=$;this.changed=changed;this.worker=new Worker(new URL('./image-worker.js?v=20261118-1',import.meta.url));
  this.worker.onmessage=e=>this.message(e.data);this.worker.onerror=e=>this.fail(e.message||'Lỗi bộ xử lý ảnh');
  $('imageFile').onchange=()=>this.load().catch(e=>this.fail(e.message));
  const edits=['fit','zoom','panX','panY','rotate','background','speed','colors','firstFrame','lastFrame','skip'];
  for(const id of edits)$(id).oninput=()=>{this.invalidate();this.preview()};
  $('frame').oninput=()=>{this.frame=+$('frame').value;this.preview()};
  $('play').onclick=()=>{this.playing=!this.playing;$('play').textContent=this.playing?'Tạm dừng':'Phát';this.advanceAt=0};
  $('resetImage').onclick=()=>{for(const id of ['zoom','panX','panY','rotate'])$(id).value=id==='zoom'?100:0;this.invalidate();this.preview()};
  $('convert').onclick=()=>this.convert();
  $('downloadGif').onclick=()=>{if(!this.output)return;const u=URL.createObjectURL(new Blob([this.output],{type:'image/gif'})),a=document.createElement('a');a.href=u;a.download='bms-240x240.gif';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
  const animate=now=>{
   if(this.loaded&&this.playing&&!this.converting){
    if(!this.advanceAt)this.advanceAt=now+Math.max(20,this.delays[this.frame]/+$('speed').value);
    if(now>=this.advanceAt){
     const first=Math.max(0,+$('firstFrame').value-1),last=Math.min(this.delays.length-1,+$('lastFrame').value-1);
     const skip=+$('skip').value;let delay=0;for(let j=this.frame;j<Math.min(this.frame+skip,last+1);j++)delay+=this.delays[j];
     this.frame=this.frame+skip>last?first:this.frame+skip;this.frame=Math.max(0,Math.min(this.frame,this.delays.length-1));
     $('frame').value=this.frame;this.preview();this.advanceAt=now+Math.max(20,delay/+$('speed').value);
    }
   }requestAnimationFrame(animate);
  };requestAnimationFrame(animate);
 }
 settings(){const s={};for(const id of ['fit','zoom','panX','panY','rotate','background','speed'])s[id]=this.$(id).value;return s}
 lock(value){for(const el of this.$('gif').querySelectorAll('input,select,button'))el.disabled=value;this.changed();this.$('downloadGif').disabled=!this.output||value}
 fail(message){this.converting=false;this.lock(false);this.$('convertState').textContent=message;this.$('convertState').className='error'}
 invalidate(){this.output=null;this.$('downloadGif').disabled=true;this.$('convertState').textContent='Đã thay đổi — tạo lại GIF trước khi nạp';this.changed()}
 async load(){
  const f=this.$('imageFile').files[0];if(!f)return;
  if(f.size>10*1024*1024)throw Error('File nguồn tối đa 10 MiB');
  this.loaded=false;this.invalidate();this.loadId=++this.serial;this.lock(true);this.$('imageInfo').textContent='Đang đọc ảnh…';
  const bytes=await f.arrayBuffer(),a=new Uint8Array(bytes);
  if(a[0]===71&&a[1]===73&&a[2]===70)this.worker.postMessage({type:'load',bytes,id:this.loadId},[bytes]);
  else{
   const bitmap=await createImageBitmap(f);this.worker.postMessage({type:'load',bitmap,id:this.loadId},[bitmap]);
  }
 }
 preview(){if(!this.loaded||this.converting)return;this.previewId=++this.serial;this.worker.postMessage({type:'preview',frame:this.frame,settings:this.settings(),id:this.previewId})}
 convert(){
  if(!this.loaded||this.converting)return;
  const first=+this.$('firstFrame').value-1,last=+this.$('lastFrame').value-1;
  if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||last<first||last>=this.delays.length){this.fail('Kiểm tra khoảng khung');return;}
  this.converting=true;this.output=null;this.lock(true);this.convertId=++this.serial;
  this.worker.postMessage({type:'convert',first,last,skip:+this.$('skip').value,colors:+this.$('colors').value,settings:this.settings(),id:this.convertId});
 }
 message(m){
  const $=this.$;
  if(m.type==='error'){this.fail(m.message);return;}
  if(m.type==='loaded'&&m.id===this.loadId){
   this.loaded=true;this.frame=0;this.delays=m.delays;this.advanceAt=0;
   $('frame').max=m.delays.length-1;$('frame').value=0;
   $('firstFrame').max=$('lastFrame').max=m.delays.length;$('firstFrame').value=1;$('lastFrame').value=m.delays.length;
   $('imageInfo').textContent=`${m.width}×${m.height} · ${m.delays.length} khung · ${(m.delays.reduce((a,b)=>a+b,0)/1000).toFixed(1)} giây`;
   this.lock(false);this.preview();
  }else if(m.type==='preview'){
   if(m.id===this.previewId)$('preview').getContext('2d').drawImage(m.bitmap,0,0);m.bitmap.close();
  }else if(m.type==='progress'&&m.id===this.convertId){$('convertState').textContent='Đang tạo GIF: '+m.percent.toFixed(0)+'%';
  }else if(m.type==='converted'&&m.id===this.convertId){
   this.output=new Uint8Array(m.bytes);this.converting=false;this.lock(false);
   $('convertState').className='';$('convertState').textContent=`GIF 240×240 · ${m.frames} khung · ${(this.output.length/1024).toFixed(1)} KiB. Có thể tải về hoặc nạp C3.`;
  }
 }
}

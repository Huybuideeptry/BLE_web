importScripts('vendor/gif-codec.js');
const {parseGIF,decompressFrames,GIFEncoder,quantize,applyPalette}=GifCodec;
let frames=[],width=0,height=0;
const out=new OffscreenCanvas(240,240),ctx=out.getContext('2d',{willReadFrequently:true});
const source=new OffscreenCanvas(1,1),src=source.getContext('2d');
const pause=()=>new Promise(r=>setTimeout(r,0));
function paint(index,settings){
 const f=frames[index];if(!f)throw Error('Không có khung ảnh');
 source.width=width;source.height=height;src.putImageData(new ImageData(f.rgba,width,height),0,0);
 const angle=Number(settings.rotate)*Math.PI/180,odd=Number(settings.rotate)%180!==0;
 const rw=odd?height:width,rh=odd?width:height;
 const scale=(settings.fit==='contain'?Math.min(240/rw,240/rh):Math.max(240/rw,240/rh))*Number(settings.zoom)/100;
 ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle=settings.background;ctx.fillRect(0,0,240,240);
 ctx.save();ctx.translate(120+Number(settings.panX),120+Number(settings.panY));ctx.rotate(angle);ctx.scale(scale,scale);ctx.drawImage(source,-width/2,-height/2);ctx.restore();
 return ctx;
}
async function loadGif(bytes){
 const a=new Uint8Array(bytes);
 if(a.length<10||a[0]!==71||a[1]!==73||a[2]!==70)throw Error('File GIF không hợp lệ');
 width=a[6]+256*a[7];height=a[8]+256*a[9];
 if(!width||!height||width>2048||height>2048)throw Error('Ảnh nguồn tối đa 2048×2048');
 const parsed=parseGIF(bytes),count=parsed.frames.filter(f=>f.image).length;
 if(count>600||width*height*Math.max(1,count)>64000000)throw Error('GIF quá lớn để chỉnh trên trình duyệt. Giảm kích thước/số khung trước.');
 const decoded=decompressFrames(parsed,true),canvas=new OffscreenCanvas(width,height),c=canvas.getContext('2d',{willReadFrequently:true});
 let prev=null,restore=null;
 const patch=new OffscreenCanvas(1,1),pc=patch.getContext('2d');
 frames=[];
 for(let i=0;i<decoded.length;i++){
  const f=decoded[i],d=f.dims;
  if(d.left<0||d.top<0||d.left+d.width>width||d.top+d.height>height)throw Error('Khung GIF vượt canvas');
  if(prev?.disposalType===2)c.clearRect(prev.dims.left,prev.dims.top,prev.dims.width,prev.dims.height);
  else if(prev?.disposalType===3&&restore)c.putImageData(restore,0,0);
  restore=f.disposalType===3?c.getImageData(0,0,width,height):null;
  patch.width=d.width;patch.height=d.height;pc.putImageData(new ImageData(f.patch,d.width,d.height),0,0);c.drawImage(patch,d.left,d.top);
  frames.push({rgba:c.getImageData(0,0,width,height).data,delay:Math.max(20,f.delay||100)});f.patch=null;prev=f;
  if(i%20===0)await pause();
 }
 if(!frames.length)throw Error('GIF không có khung ảnh');
}
self.onmessage=async e=>{
 const m=e.data;
 try{
  if(m.type==='load'){
   frames=[];
   if(m.bitmap){
    width=m.bitmap.width;height=m.bitmap.height;
    if(width*height>64000000)throw Error('Ảnh quá lớn');
    source.width=width;source.height=height;src.drawImage(m.bitmap,0,0);m.bitmap.close();
    frames=[{rgba:src.getImageData(0,0,width,height).data,delay:1000}];
   }else await loadGif(m.bytes);
   self.postMessage({type:'loaded',width,height,delays:frames.map(f=>f.delay),id:m.id});
  }else if(m.type==='preview'){
   paint(m.frame,m.settings);const bitmap=out.transferToImageBitmap();self.postMessage({type:'preview',bitmap,id:m.id},[bitmap]);
  }else if(m.type==='convert'){
   const {settings}=m,first=Math.max(0,m.first),last=Math.min(frames.length-1,m.last),skip=Math.max(1,m.skip);
   if(first>last)throw Error('Khoảng khung không hợp lệ');
   const gif=GIFEncoder();let count=0;
   for(let i=first;i<=last;i+=skip){
    paint(i,settings);const rgba=ctx.getImageData(0,0,240,240).data;
    const palette=quantize(rgba,Number(m.colors)),indexed=applyPalette(rgba,palette);
    let delay=0;for(let j=i;j<Math.min(i+skip,last+1);j++)delay+=frames[j].delay;
    delay=Math.max(20,Math.round(delay/Number(settings.speed)/10)*10);
    gif.writeFrame(indexed,240,240,{palette,delay,repeat:0,dispose:1});count++;
    self.postMessage({type:'progress',percent:Math.min(100,(i-first+skip)/(last-first+1)*100),id:m.id});await pause();
   }
   gif.finish();const bytes=gif.bytes().slice();self.postMessage({type:'converted',bytes:bytes.buffer,frames:count,id:m.id},[bytes.buffer]);
  }
 }catch(e){self.postMessage({type:'error',message:e.message,id:m.id})}
};

// Bridge the dashboard's small GATT surface to native Capacitor BLE.
export function createNativeBluetooth(client) {
  return { async requestDevice(options) {
    await client.initialize({androidNeverForLocation:true});
    if(!await client.isEnabled()) await client.requestEnable();
    const picked=await client.requestDevice({services:options.filters[0].services});
    const device=new EventTarget();
    device.name=picked.name||'A123 BMS';
    const id=picked.deviceId;
    let services=[],mtu=23,generation=0;
    const dropped=()=>{
      generation++;
      if(!device.gatt.connected)return;
      device.gatt.connected=false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    };
    device.gatt={connected:false,
      async connect(){
        const session=++generation;
        try {
          await client.connect(id,dropped);
          if(session!==generation)throw Error('BLE đã ngắt khi kết nối');
          this.connected=true;
          services=await client.getServices(id);
          mtu=await client.getMtu(id);
          if(session!==generation)throw Error('BLE đã ngắt khi kết nối');
          return this;
        } catch(error) {
          try {await client.disconnect(id);} catch {}
          dropped();throw error;
        }
      },
      async disconnect(){try{await client.disconnect(id);}finally{dropped();}},
      async getPrimaryService(uuid){
        if(!this.connected)throw Error('Chưa kết nối BLE');
        const service=services.find(s=>s.uuid.toLowerCase()===uuid.toLowerCase());
        if(!service)throw new DOMException('Không có dịch vụ BMS','NotFoundError');
        const session=generation;
        const check=()=>{if(!this.connected||session!==generation)throw Error('BLE đã ngắt kết nối');};
        return {async getCharacteristic(charUuid){
          check();
          const found=service.characteristics.find(c=>c.uuid.toLowerCase()===charUuid.toLowerCase());
          if(!found)throw new DOMException('Không có characteristic','NotFoundError');
          const ch=new EventTarget();
          ch.properties=found.properties;
          ch.readValue=async()=>{check();const v=await client.read(id,uuid,charUuid);check();return v;};
          ch.writeValueWithResponse=async bytes=>{
            check();
            const v=bytes instanceof DataView?bytes:ArrayBuffer.isView(bytes)?new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength):new DataView(bytes);
            // Reject before native writes; OTA will retry with a smaller packet.
            if(v.byteLength>mtu-3)throw Error('Gói vượt MTU BLE');
            await client.write(id,uuid,charUuid,v);check();
          };
          ch.startNotifications=async()=>{
            check();await client.startNotifications(id,uuid,charUuid,value=>{
              if(session!==generation||!device.gatt.connected)return;
              ch.value=value;ch.dispatchEvent(new Event('characteristicvaluechanged'));
            });check();return ch;
          };
          return ch;
        }};
      }
    };
    return device;
  }};
}

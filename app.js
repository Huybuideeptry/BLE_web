import {mountPlaylist} from './gif-playlist-inline.js?v=20261118-1';
import { U, Reassembler, startPacket, controlPacket, dataPacket, transferStatus, errorText } from './protocol.mjs?v=20261118-1';
import { ImageEditor } from './image-editor.js?v=20261118-1';
const $ = id => document.getElementById(id), enc = new TextEncoder(), dec = new TextDecoder();
let device, chr = {}, busy = false, cancelled = false, lastBms = 0, lastFrame = null, info = {}, polling = false, logRows = [];
let bleReady = false;
let connecting = false;
const reassembler = new Reassembler();
const sleep = ms => new Promise(r => setTimeout(r, ms));
function log(s) { $('log').textContent = `${new Date().toLocaleTimeString()} ${s}\n` + $('log').textContent.slice(0, 12000) }
function error(e) { log(e.message); $('transferState').textContent = e.message; $('transferState').className = 'error' }
function enabled() {
    const online = bleReady && !!device?.gatt?.connected;
    for (const id of ['disconnect', 'setPage', 'setBrightness', 'readInfo', 'uploadFirmware']) $(id).disabled = !online || busy;
    $('connect').disabled = connecting || online || busy;
    $('uploadGif').disabled = !online || busy || !editor.output;
    $('convert').disabled = !editor.loaded || busy || editor.converting;
    $('cancel').disabled = !busy;
}
function drawBms(d) {
    if (!d) return; lastBms = Date.now(); lastFrame = d;
    $('soc').textContent = d.soc + '%'; $('capacity').textContent = `${d.remaining} / ${d.full} mAh`;
    $('voltage').textContent = d.pack.toFixed(2) + ' V'; $('current').textContent = d.current == null ? 'Không rõ' : d.current.toFixed(2) + ' A';
    $('power').textContent = d.current == null ? '—' : (d.pack * d.current).toFixed(2) + ' W'; $('temp').textContent = d.temp + ' °C';
    $('eta').textContent = d.eta ? d.eta + ' phút' : '—'; $('cycles').textContent = d.cycles;
    $('bmsState').textContent = d.protection ? 'Bảo vệ: 0x' + d.protection.toString(16).padStart(4, '0') : d.current == null ? 'Chưa rõ chiều dòng' : Math.abs(d.current) < .1 ? 'Nghỉ / dòng gần 0' : d.current > 0 ? 'Đang sạc' : 'Đang xả';
    $('bmsState').className = d.protection ? 'error' : '';
    $('cells').innerHTML = d.cells.map((v, i) => `<tr class="${d.balance & (1 << i) ? 'balancing' : ''}"><td>C${i + 1}</td><td>${v.toFixed(2)} V</td><td>${d.balance & (1 << i) ? '● Đang cân bằng' : 'Tắt'}</td></tr>`).join('');
    $('rawStatus').textContent = `Status ${d.status.toString(16).padStart(4, '0')} · Protection ${d.protection.toString(16).padStart(4, '0')} · modeWord ${d.mode.toString(16).padStart(4, '0')} · Δ ${Math.round((Math.max(...d.cells) - Math.min(...d.cells)) * 1000)} mV · Control ${d.control}`;
    $('raw').textContent = d.raw.map(x => x.toString(16).padStart(2, '0')).join(' ').toUpperCase();
    if (logRows.length < 10000) logRows.push([new Date().toISOString(), d.pack, d.current, d.soc, d.remaining, d.full, d.eta, d.temp, ...d.cells, d.status.toString(16), d.protection.toString(16), d.mode.toString(16), d.balance].join(','));
}
async function write(c, b) { if (!device?.gatt?.connected) throw Error('Mất kết nối BLE'); if (c.writeValueWithResponse) await c.writeValueWithResponse(b); else await c.writeValue(b) }
async function read(c) { const v = await c.readValue(); return new Uint8Array(v.buffer, v.byteOffset, v.byteLength) }
async function readInfo() {
    info = JSON.parse(
        dec.decode(await read(chr.response))
    );

    $('deviceInfo').textContent =
        JSON.stringify(info, null, 2);

    const memory = $('memoryInfo');
    const bar = $('flashUsage');
    const kib = n => (Number(n || 0) / 1024).toFixed(1);

    if (memory && bar) {
        if (!info.fs_ready) {
            memory.textContent = 'LittleFS chưa sẵn sàng';
            bar.value = 0;
        } else {
            const total = Number(info.fs_total || 0);
            const free = Math.max(
                0, Math.min(total, Number(info.fs_free || 0))
            );
            const used = total - free;
            const percent = total ? used / total * 100 : 0;

            bar.value = percent;
            memory.textContent =
                `Flash lưu GIF: ${kib(used)} / ${kib(total)} KiB ` +
                `(${percent.toFixed(1)}%) · ` +
                `Còn trống: ${kib(free)} KiB · ` +
                `GIF hiện tại: ${kib(info.gif_bytes)} KiB · ` +
                `Heap trống: ${kib(info.heap)} KiB`;
        }
    }

    return info;
}
function onBleDisconnected(e) {
    if (e.target !== device) return;

    bleReady = false;
    cancelled = true;
    chr = {};
    info = {};
    lastBms = 0;

    $('connection').textContent = 'Mất kết nối BLE';
    enabled();
    log('BLE disconnected');
}

function onBmsNotification(e) {
    if (!bleReady || e.target !== chr.status) return;

    const v = e.target.value;
    drawBms(reassembler.feed(
        new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
    ));
}

async function connect() {
    if (connecting || busy) return;

    if (!navigator.bluetooth) {
        throw Error('Cần Chrome/Edge và localhost hoặc HTTPS');
    }

    connecting = true;
    bleReady = false;
    chr = {};
    enabled();

    let stage = 'Chọn thiết bị';

    try {
        device = await navigator.bluetooth.requestDevice({
            filters: [{
                services: [U.service],
                namePrefix: 'BMS-'
            }]
        });

        device.removeEventListener(
            'gattserverdisconnected', onBleDisconnected
        );
        device.addEventListener(
            'gattserverdisconnected', onBleDisconnected
        );

        // Đợi thao tác đọc của phiên cũ kết thúc.
        while (polling) await sleep(20);

        stage = 'Kết nối GATT';
        const server = await device.gatt.connect();

        stage = 'Tìm service';
        const svc = await server.getPrimaryService(U.service);

        stage = 'Tìm characteristic';
        for (const key of [
            'status', 'cmd', 'ctrl', 'data', 'transfer', 'response'
        ]) {
            chr[key] = await svc.getCharacteristic(U[key]);
        }

        stage = 'Bật thông báo';
        chr.status.removeEventListener(
            'characteristicvaluechanged', onBmsNotification
        );
        chr.status.addEventListener(
            'characteristicvaluechanged', onBmsNotification
        );
        await chr.status.startNotifications();

        stage = 'Đọc INFO / ghép đôi';
        await readInfo();

        if (info.uart_age_ms <= 5000) {
            drawBms(reassembler.feed(await read(chr.status)));
        }

        bleReady = true;
        $('connection').textContent = 'Đã kết nối ' + device.name;
        log('BLE ready');
    } catch (e) {
        bleReady = false;
        chr = {};
        device?.gatt?.disconnect();
        throw Error(stage + ': ' + e.message);
    } finally {
        connecting = false;
        enabled();
    }
}
async function sendCommand(s) { if (busy || polling) return; polling = true; try { await write(chr.cmd, enc.encode(s)); await sleep(80); await readInfo() } finally { polling = false } }
async function upload(bytes, kind) {
    if (busy || !device?.gatt?.connected) throw Error('Kết nối BLE trước khi nạp');
    // Do not start while the scheduled read is in flight.
    while (polling) await sleep(20);
    busy = true; cancelled = false; enabled(); $('progress').value = 0; $('transferState').className = '';
    const id = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
    let verified = false;
    const ensure = () => { if (cancelled) throw Error('Đã hủy nạp'); if (!device?.gatt?.connected) throw Error('Mất BLE') };
    let ack = null;
    const uploadStatusChr = chr.transfer;

    let wake = null;   // đánh thức waitFor ngay khi có notification

    function onUploadStatus(e) {
        const v = e.target.value;
        const s = transferStatus(new Uint8Array(
            v.buffer, v.byteOffset, v.byteLength
        ));
        if (s.id === id) {
            ack = s;
            if (wake) wake();
        }
    }

    async function waitFor(test, timeout = 12000) {
        const started = performance.now();
        let nextRead = started + 500;

        for (;;) {
            ensure();

            if (ack && ack.id === id) {
                if (ack.state === 4) {
                    throw Error(errorText[ack.error] || 'Lỗi ' + ack.error);
                }
                if (test(ack)) return ack;
            }

            const now = performance.now();
            if (now - started >= timeout) {
                throw Error('Không nhận ACK từ C3; hãy kết nối lại');
            }

            // Chỉ đọc dự phòng nếu notification chưa tới.
            if (now >= nextRead) {
                ack = transferStatus(await read(uploadStatusChr));
                nextRead = performance.now() + 500;
                continue;
            }

            // Chờ notification kế tiếp (không polling). Tối đa 100 ms để còn kiểm tra Hủy / mất BLE.
            await new Promise(resolve => {
                const timer = setTimeout(resolve, Math.max(1, Math.min(100, nextRead - now)));
                wake = () => { clearTimeout(timer); resolve(); };
            });
            wake = null;
        }
    }
    try {
        uploadStatusChr.addEventListener(
            'characteristicvaluechanged', onUploadStatus
        );
        await uploadStatusChr.startNotifications();
        await readInfo();
        if (info.proto !== 2) throw Error('C3 cần firmware giao thức v2 của bộ này');
        if (kind === 2 && (!info.fs_ready || bytes.length + 16384 > info.fs_free)) throw Error('LittleFS chưa khởi tạo hoặc thiếu chỗ. Xem hướng dẫn F / giảm số khung GIF.');
        if (kind === 1 && bytes.length > info.ota_max) throw Error('Firmware vượt phân vùng OTA');
        $('transferState').textContent = 'Đang chuẩn bị flash…';
        await write(chr.ctrl, startPacket(kind, bytes, id));
        let s = await waitFor(s => s.state === 1);
        let offset = 0;

        // Dùng kích thước lớn nhất firmware và MTU cho phép.
        const maxData = Math.min(240, s.maxWrite - 4);
        if (maxData < 1) throw Error('MTU không hợp lệ');

        // Cửa sổ gửi liên tiếp. Hàng đợi firmware phải sâu hơn cửa sổ này.
        const WINDOW = 8;
        const started = performance.now();
        let tWrite = 0, tWait = 0, nWrite = 0, slowestWrite = 0;
        const useNoRsp = !!chr.data.properties.writeWithoutResponse &&
            typeof chr.data.writeValueWithoutResponse === 'function';

        log(
            'BLE payload: ' + maxData +
            ' byte; ACK mỗi ' + WINDOW + ' gói'
        );

        while (offset < bytes.length) {
            let sent = offset;

            // Gửi liên tiếp WINDOW gói (Write Without Response nếu có).
            for (let i = 0; i < WINDOW && sent < bytes.length; i++) {
                ensure();

                const n = Math.min(maxData, bytes.length - sent);
                const packet = dataPacket(bytes, sent, n);

                const w0 = performance.now();
                if (useNoRsp) {
                    await chr.data.writeValueWithoutResponse(packet);
                } else {
                    await write(chr.data, packet);
                }
                const dw = performance.now() - w0;
                tWrite += dw; nWrite++;
                if (dw > slowestWrite) slowestWrite = dw;

                sent += n;
            }

            // Chỉ đọc xác nhận ghi flash sau cả nhóm.
            const a0 = performance.now();
            s = await waitFor(s => s.received === sent);
            tWait += performance.now() - a0;
            offset = s.received;

            const sec = (performance.now() - started) / 1000;

            $('progress').value = offset / bytes.length * 100;
            $('transferState').textContent =
                (offset / bytes.length * 100).toFixed(1) + '% · ' +
                (offset / 1024).toFixed(1) + ' / ' +
                (bytes.length / 1024).toFixed(1) + ' KiB · ' +
                (offset / 1024 / Math.max(sec, .001)).toFixed(1) +
                ' KiB/s';
        }
        {
            const total = (performance.now() - started) / 1000;
            log(
                'Thống kê: ' + nWrite + ' gói · ' +
                (useNoRsp ? 'WriteWithoutResponse' : 'WriteWithResponse') +
                ' · mỗi lệnh ghi TB ' + (tWrite / Math.max(1, nWrite)).toFixed(1) +
                ' ms (chậm nhất ' + slowestWrite.toFixed(0) + ' ms) · ' +
                'tổng ghi ' + (tWrite / 1000).toFixed(1) + ' s · ' +
                'chờ ACK ' + (tWait / 1000).toFixed(1) + ' s / ' + total.toFixed(1) + ' s' +
                (document.hidden ? ' · TAB BỊ ẨN (Chrome làm chậm)' : '')
            );
        }
        await write(chr.ctrl, controlPacket(2, id)); await waitFor(s => s.state === 3);
        verified = true; $('transferState').textContent = kind === 1 ? 'CRC đúng. C3 đang khởi động lại.' : 'Đã ghi GIF và kiểm tra CRC thành công. Chọn trang GIF để xem.';
        if (kind === 2) await readInfo(); log('Upload verified by C3');
    } finally {
        if (!verified && device?.gatt?.connected) { try { await write(chr.ctrl, controlPacket(3, id)) } catch { } }
        uploadStatusChr.removeEventListener(
            'characteristicvaluechanged', onUploadStatus
        );

        if (device?.gatt?.connected) {
            try {
                await uploadStatusChr.stopNotifications();
            } catch { }
        }
        busy = false; enabled();
    }
}
const editor = new ImageEditor($, () => enabled());
$('connect').onclick = () => connect().catch(error); $('disconnect').onclick = () => device?.gatt?.disconnect();
$('setPage').onclick = () => sendCommand('PAGE ' + $('page').value).catch(error);
$('setBrightness').onclick = () => sendCommand('BRIGHT ' + $('brightness').value).catch(error);
$('readInfo').onclick = () => sendCommand('INFO').catch(error);
$('uploadGif').onclick = () => upload(editor.output, 2).catch(error);
$('uploadFirmware').onclick = async () => {
    try {
        const f = $('firmwareFile').files[0]; if (!f) throw Error('Chọn firmware.bin trước');
        const bytes = new Uint8Array(await f.arrayBuffer());
        if (bytes.length < 4096 || bytes[0] !== 0xe9) throw Error('Đây không phải application firmware.bin của ESP32');
        if (!confirm(`Nạp ${f.name} vào ESP32-C3 rồi khởi động lại?`)) return;
        await upload(bytes, 1);
    } catch (e) { error(e) }
};
$('cancel').onclick = () => { cancelled = true; $('transferState').textContent = 'Đang hủy…' };
$('saveLog').onclick = () => download(new Blob(['time,pack_V,current_A,soc_pct,remaining_mAh,full_mAh,eta_min,temp_C,C1_V,C2_V,C3_V,C4_V,C5_V,C6_V,status_hex,protection_hex,mode_hex,balance_mask\n' + logRows.join('\n')]), 'bms-log.csv');
export function download(blob, name) { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => { for (const other of document.querySelectorAll('[data-tab]')) { const active = b === other; other.setAttribute('aria-pressed', active); $(other.dataset.tab).hidden = !active } };
setInterval(async () => {
    const stale = !lastBms || Date.now() - lastBms > 5000 || info.uart_age_ms > 5000;
    $('age').textContent = !device?.gatt?.connected ? 'BLE đã ngắt' : stale ? 'UART đã cũ / chưa có dữ liệu' : `Khung mới · ${((Date.now() - lastBms) / 1000).toFixed(1)} s`;
    $('age').className = stale ? 'error' : '';
    if (!bleReady || connecting ||
        !device?.gatt?.connected || busy || polling) return;
    polling = true;
    try { await readInfo(); if (info.uart_age_ms <= 5000 && (!lastBms || Date.now() - lastBms > 2000)) drawBms(reassembler.feed(await read(chr.status))) } catch (e) { log(e.message) } finally { polling = false }
}, 1000);
enabled();
/* BMS_PLAYLIST_INLINE_V1_2 */
const bmsPlaylistUI=mountPlaylist($('gif'),{
  getDevice:()=>device,
  getEditorOutput:()=>editor.output,
  getEditorName:()=> $('imageFile')?.files?.[0]?.name || 'GIF đã chỉnh',
  getUploadButton:()=> $('uploadGif'),
  isBusy:()=>busy,
  isCancelled:()=>cancelled,
  cancel:()=>{cancelled=true;},
  log,onError:error,
  progress:(received,total,text)=>{
    $('progress').value=received/Math.max(1,total)*100;
    $('transferState').textContent=text;$('transferState').className='';
  },
  run:async action=>{
    if(busy)throw Error('Đang có tác vụ BLE khác.');
    while(polling){await new Promise(r=>setTimeout(r,20));if(busy)throw Error('Đang có tác vụ BLE khác.');}
    if(busy)throw Error('Đang có tác vụ BLE khác.');
    busy=true;cancelled=false;enabled();
    try{return await action();}finally{busy=false;enabled();}
  }
});
const bmsPlaylistConnectBase=connect;
connect=async function(...args){
  const result=await bmsPlaylistConnectBase(...args);
  await bmsPlaylistUI.attach(device);
  return result;
};
$('uploadGif').onclick=()=>bmsPlaylistUI.uploadEdited().catch(error);

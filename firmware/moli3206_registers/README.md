# Firmware for the register tab

Open `moli3206_registers.ino` in Arduino IDE. Select ESP32-C3, Arduino ESP32 3.3.0, NimBLE-Arduino 2.x, serial 115200. SDA=GPIO8, SCL=GPIO9. This is based on the user's working bit-bang sketch, retaining cell offsets [-11, -14, -14, -14] mV and current scale 0.0215 A/count.

It adds a READ-only 160-byte BLE register snapshot for `lfp4s/`. It never writes BMS configuration, OTP, historical flags, or reset commands. `BAL`/`CONFIG` on Serial reprints configuration; `FULL`/`ZERO` retain the existing calibration behavior. The current-shunt conversion and offsets remain specific to the user's board.

See `../../lfp4s/REGISTER_PROTOCOL.md` for the packet, access map and limitations. Web tests simulate BLE; actual timing, long reads and values must also be checked on the ESP32-C3.

## Bản điều chỉnh 5 Ah / BLE / OTA

- Dung lượng danh định cố định 5 Ah. Giữ SOC đã xác nhận đầy hoặc ước lượng bằng thuật toán mới. Tự bỏ giá trị khởi tạo 100% tạm của bản cũ. Khi chưa có SOC, đợi đọc thành công, nội suy điện áp nhóm cell thấp nhất bằng bảng LFP gần đúng trong soc_estimator.h, lưu NVS rồi đếm dòng tiếp. Không đổi % theo điện áp liên tục. Bảng là giả định kỹ thuật thô, chưa được hiệu chuẩn riêng cho A123; không phải bảng OCV chính thức của hãng. Nên ngắt sạc/tải và để pin nghỉ trước khi nạp lần này. Ví dụ cả bốn nhóm 3,325 V cho khoảng 65%; điện áp tổng 13,3 V riêng nó không đủ nếu các nhóm lệch nhau. FULL hợp lệ xác nhận mốc đầy và bỏ nhãn tạm tính. SOH vẫn chưa xác định nếu chưa đo dung lượng thực tế.
- Đọc khi kết nối 120 ms, không kết nối 6000 ms; gửi LIVE và META khoảng 250 ms độc lập lịch đọc. Độ trễ thực tế phụ thuộc bit-bang/BLE. Không kết nối vẫn chạy, không phải deep sleep.
- Quảng bá tên ngắn A123-BMS và tên đầy đủ A123-4S2P-BMS trong scan response. Quét lại/xóa thông tin thiết bị đã lưu nếu hệ điều hành còn giữ tên cũ.
- OTA v2 dùng mật khẩu UTF-8 mặc định **12345** trong ble_ota.h. Đây là mật khẩu ứng dụng, không phải PIN ghép đôi của hệ điều hành. Web vẫn hỗ trợ OTA v1: để cài bản mới qua BLE từ firmware cũ, nhập OTA KEY 32 ký tự HEX cũ một lần; sau đó dùng 12345.
- Nạp USB: ESP32-C3, core 3.3.0, NimBLE 2.x, partition có hai vùng OTA. Giữ cả .ino và ble_ota.h cùng thư mục. Không chọn No OTA/Huge APP.
- Nạp BLE: chọn application moli3206_registers.ino.bin, không dùng merged bin; giữ nguồn và kết nối đến khi hoàn tất rồi kết nối lại. SHA-256 được kiểm tra trước khi đổi ứng dụng khởi động.

Kiểm tra tự động không thay thế thử nghiệm nạp trên ESP32-C3 thực tế. Giữ driver bit-bang, các offset và hệ số dòng của bản người dùng gửi.

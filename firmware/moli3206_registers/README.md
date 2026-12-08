# Firmware for the register tab

Open `moli3206_registers.ino` in Arduino IDE. Select ESP32-C3, Arduino ESP32 3.3.0, NimBLE-Arduino 2.x, serial 115200. SDA=GPIO8, SCL=GPIO9. This is based on the user's working bit-bang sketch, retaining cell offsets [-11, -14, -24, -14] mV and current scale 0.0215 A/count.

It adds a READ-only 160-byte BLE register snapshot for `lfp4s/`. It never writes BMS configuration, OTP, historical flags, or reset commands. `BAL`/`CONFIG` on Serial reprints configuration; `FULL`/`ZERO` retain the existing calibration behavior. The current-shunt conversion and offsets remain specific to the user's board.

See `../../lfp4s/REGISTER_PROTOCOL.md` for the packet, access map and limitations. Web tests simulate BLE; actual timing, long reads and values must also be checked on the ESP32-C3.

## Firmware OTA qua BLE

1. Nạp firmware này một lần qua USB, dùng **ESP32 core 3.3.0, NimBLE-Arduino 2.x**, chọn partition scheme có **hai vùng OTA** (mặc định của ESP32-C3 SuperMini 4 MB, không chọn Huge APP/No OTA). Mở Serial 115200, ghi lại **OTA KEY 32 ký tự HEX** in sau khi khởi động, rồi mới đóng hộp. Khóa được tạo ngẫu nhiên trên từng ESP32 và lưu trong NVS, không đăng lên GitHub. Giữ nguyên vùng NVS nếu nạp lại bằng USB; xóa NVS sẽ sinh khóa mới.
2. Ở gần bình, dùng Chrome Android mở web HTTPS, kết nối BLE, vào **Thiết lập → Cập nhật ESP32-C3 qua BLE**, chọn file **`moli3206_registers.ino.bin`** (tải từ artifact `moli3206-registers-ota-bin` của GitHub Actions hoặc Arduino IDE → Sketch → Export Compiled Binary). Nhập OTA KEY và bắt đầu. Giữ màn hình sáng, nguồn bình ổn định. Nếu ngắt BLE giữa chừng, ứng dụng cũ vẫn chạy và có thể thử lại.
3. Đợi web báo hoàn tất, ESP32 tự khởi động lại; kết nối lại BLE. Mỗi bản firmware về sau cần giữ phần OTA và dùng cùng partition scheme.

Bản bin phải là **application .bin**, không phải merged bin chứa bootloader/partition table. OTA không can thiệp thanh ghi BMS. Không chia sẻ OTA KEY: ai ở gần có khóa này có thể nạp firmware mới. Web dùng HMAC-SHA256 với nonce cho từng lượt, ESP32 xác minh SHA-256 toàn bộ file trước khi khởi động bản mới. Chưa thử nạp thực tế trên phần cứng; kiểm tra trước khi đóng hộp.

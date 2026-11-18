# BMS C3 BLE Web

Giao diện web tiếng Việt cho BMS 6S qua ESP32-C3: xem dữ liệu UART, lưu CSV,
điều khiển trang TFT, chỉnh GIF 240×240, quản lý playlist và cập nhật firmware C3 qua BLE.

## Mở web

Dùng HTTPS (GitHub Pages), hoặc chạy `python -m http.server 8000` rồi mở
`http://localhost:8000/`. Dùng trình duyệt có Web Bluetooth, ví dụ Chrome/Edge
trên máy tính hoặc Chrome Android. Thiết bị phải ở trong tầm Bluetooth.

Kết nối thiết bị BMS, nhập mã ghép đôi hiển thị trên màn/Serial của C3.
Không công bố hoặc lưu cố định mã ghép đôi trong web. Chỉ mở một tab điều khiển.

Playlist cần firmware C3 có characteristic 0011/0012/0013. Window truyền
được lấy từ firmware (4 hoặc 8), firmware phải trả ACK tương ứng. Bản web
không thay thế firmware bảo vệ trên MCU của bo BMS. OTA chỉ nhận application
firmware.bin phù hợp với chính project C3, không dùng BIN của MCU BMS.

## GitHub Pages

1. Đẩy các file ở thư mục gốc này lên repository.
2. Settings → Pages → Source: **GitHub Actions**.
3. Workflow `Deploy BLE web` tự xuất bản khi push lên main hoặc master.

Không cần npm build để mở web: codec GIF đã bundle kèm theo.
Giữ các file giấy phép trong vendor. Xem SOURCE_NOTES.md về nguồn bản này.

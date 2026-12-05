# BLE Web · A123 4S2P

Mở `https://huybuideeptry.github.io/BLE_web/lfp4s/` bằng **Chrome Android** hoặc trình duyệt hỗ trợ Web Bluetooth qua HTTPS, chọn thiết bị `A123-4S2P-BMS`. Trang này tách riêng dự án BMS 6S hiện có ở thư mục gốc.

Giao diện nền đen lấy cảm hứng từ ảnh tham khảo; không dùng hình, logo hoặc mã của ứng dụng JK. Số liệu lấy qua BLE từ [firmware ESP32-C3](../firmware/moli3206_c3/). Khi chưa kết nối hoặc chưa hiệu chuẩn, phần trăm, dòng và SOH hiển thị `—`.

BLE characteristic và dữ liệu nhị phân mô tả trong firmware README. App chỉ có lệnh đặt mốc đầy của bộ đếm SOC ESP; không có lệnh thay đổi ngưỡng bảo vệ BMS.

# Nguồn bản chuẩn bị ngày 18/11/2026

- Giao diện index và module playlist: các file người dùng gửi 05/11/2026.
- app.js: bản người dùng gửi có uploader 23 KiB/s, được nối module playlist
  vào cùng kết nối BLE, giữ OTA và trình đọc BMS.
- CSS, protocol, bộ chỉnh ảnh/worker và codec: từ dự án đầy đủ v1.0.2,
  cộng CSS playlist V1.2. Không có bản đầy đủ mới hơn được cung cấp.
- Giữ sửa nút nhấp nháy: polling nền không dùng làm điều kiện disable nút.
- Giữ chờ ACK bằng notify, window tối đa 8 và thống kê thời gian upload.
- Giới hạn giải mã GIF nguồn là 64 triệu pixel-frame, tối đa 600 frame;
  đây là giới hạn tài nguyên, không phải cam kết mở mọi GIF 800×600.
- Thêm phiên bản URL tài nguyên và đường Worker tương đối để chạy dưới
  URL repository của GitHub Pages. Không thêm service worker/cache offline.
- Chưa đo lại tốc độ BLE trên phần cứng; không khẳng định đã đạt 23 KiB/s.

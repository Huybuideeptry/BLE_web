# A123 4S2P · MoLi3206 · ESP32-C3

Firmware thử nghiệm cho trang [BLE Web](../../lfp4s/). **Không thay đổi OTP, ngưỡng bảo vệ hoặc MOSFET trên BMS.**

## Nạp thử

1. Arduino IDE: chọn board ESP32-C3 đúng loại; cài **NimBLE-Arduino 2.x**; mở `moli3206_c3.ino`.
2. Dò thông mạch khi ngắt pin: MoLi3206 **chân 18 SDA, chân 17 SCL, chân 11 VSS**. GPIO4/GPIO5 trong code là **ví dụ**. Đo mức kéo lên SDA/SCL khi cấp điện; ESP32-C3 không chịu 5 V ở GPIO. Nếu BMS kéo lên 5 V, dùng mạch chuyển mức hai chiều; nối mass BMS theo đúng thiết kế phần nguồn.
3. ESP32-C3 cần bộ hạ áp riêng từ **cả pack 4S** xuống 3,3 V, đủ dòng đỉnh phát BLE. Không lấy 3,3 V từ một cell hay chân VCC của MoLi3206.
4. Nạp, mở Serial 115200 để xem thanh ghi `0x41` và kiểm tra `CN[1:0] = 01` (4S). Khi nối BLE, web chỉ hiện điện áp nếu đọc I²C thành công; nếu địa chỉ OTP khác `0x10`, đổi `BMS_ADDR`.

## Chưa hiệu chuẩn

- `CURRENT_A_PER_COUNT = 0` cố ý: chưa biết giá trị shunt hiệu dụng của board và tài liệu có tên hai thanh ghi dòng không nhất quán. Đo dòng thực bằng ampe kế ở trạng thái xả và sạc, xem `rawCharge`, `rawDischarge` qua characteristic META hoặc Serial, xác nhận chiều rồi mới đặt hệ số và zero offset. **Trước đó web không hiển thị dòng, công suất, SOC, cycle, SOH giả.**
- Điện áp cell dùng thang `raw × 0,1875 mV` từ datasheet. So từng nhóm với đồng hồ và chỉnh `VOLT_GAIN`, `VOLT_OFFSET_MV` nếu cần.
- Sau hiệu chuẩn dòng, nút xác nhận đầy chỉ chấp nhận khi **cả bốn nhóm 3,45–3,62 V và |I| ≤ 0,5 A**. Người dùng phải xác nhận bộ sạc đã hoàn tất đúng 3,60 V/cell; điện áp khi nghỉ có thể giảm, vì vậy mốc này có thể cần chỉnh sau thử nghiệm thực tế.
- SOH chưa tính cho tới khi đo một lần xả chuẩn từ đầy đến cùng mốc dưới tải; hiện dấu `—`. Cycle EFC chỉ tính **từ lúc bắt đầu ghi**, không biết lịch sử cell trước đó.

## Giao thức BLE (service `b5f60001-8b1c-46f9-99d4-3a902b01a123`)

| Characteristic | Vai trò |
|---|---|
| `...0002...` | 20 byte live, read/notify: version, flags, 3 status, 4 × mV little-endian, int16 centiamp (32767 = unknown), uint16 SOC phần nghìn (65535 = unknown), uint16 mAh còn (65535 = unknown), sequence. |
| `...0003...` | 20 byte metadata, read: flags, dung lượng đo được (0 = unknown), cycle ×1000, I²C address, hai bộ đếm dòng raw. |
| `...0004...` | Write `FULL` chỉ đặt lại mốc SOC của ESP, không ghi BMS. |

ESP đọc vùng `0x60–0x7B` qua I²C 10 kHz, lệnh read `0x05`, địa chỉ 16 bit low/high, số byte và checksum cộng. Chu kỳ đo 0,5 s khi kết nối, 1 s khi không kết nối; BLE phát 1 s/lần. Firmware dùng `delay(30)` để nhường CPU, **chưa cấu hình Automatic Light Sleep**. Bản thử đầu tiên cần đo dòng tiêu thụ thực tế; không lấy mức 140 µA của board thí nghiệm có thạch anh 32 kHz làm mức của SuperMini.

## Điểm cần kiểm tra trên board thật

- Chân J1 chưa xác nhận là I²C; ảnh PCB một mặt không đủ để chỉ SDA/SCL.
- Nếu phần cấp nguồn ESP nối phía ngoài shunt, lượng điện ESP lấy không nằm trong dòng BMS đo; cần cộng bù hoặc chuyển điểm lấy nguồn thích hợp sau khi xác minh đường B−/P−.
- Dòng xả xung lớn khi ESP tạm ngừng lấy mẫu sẽ làm SOC đếm thiếu. Cần đo bằng tải thật và quyết định có thêm chip fuel gauge tự tích phân hay không.

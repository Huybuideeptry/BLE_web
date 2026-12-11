#include "soc_estimator.h"
// ESP32 + MoLi3206 (bản phần cứng, OTP đã config cho LFP 4S), A123 4S2P, shunt R001 = 1 mΩ.
// NimBLE-Arduino 2.x. I2C bit-bang ~10 kHz (driver Wire không giao tiếp được với chip này).
// Chỉ ĐỌC từ BMS, không ghi thanh ghi bảo vệ/OTP/cờ nào.
#include <Arduino.h>
#include <Preferences.h>
#include <NimBLEDevice.h>
#include <math.h>
#include "ble_ota.h"

// ---------- Cấu hình ----------
constexpr int SDA_PIN = 8, SCL_PIN = 9;
constexpr uint8_t BMS_ADDR = 0x10;
constexpr uint32_t HALF_US = 50;                  // ~10 kHz
constexpr float NOMINAL_AH = 5.0f;                // 4S2P x 2500 mAh
constexpr float VOLT_GAIN = 1.0f;                 // chỉnh sau khi so với đồng hồ
// Offset từng nhóm cell, đơn vị mV.
// BMS báo thấp hơn đồng hồ: dùng số dương.
// BMS báo cao hơn đồng hồ: dùng số âm.
constexpr float CELL_OFFSET_MV[4] = {
  -11.0f,  // Cell 1: giữa B- và B1
  -14.0f,  // Cell 2: giữa B1 và B2
  -14.0f,  // Cell 3: giữa B2 và B3
  -14.0f   // Cell 4: giữa B3 và B4
};
constexpr float CURRENT_A_PER_COUNT = 0.0215f;    // đã đo thực ở 1/2/3 A (datasheet suy ra 0.0078 là sai)
constexpr bool  USE_DSG_REG = true;               // thanh ghi 0x6D mới là dòng (dương = sạc, âm = xả)
constexpr float DEADBAND_A = 0.05f;
constexpr uint32_t READ_MS_CONN = 120, READ_MS_IDLE = 6000, NOTIFY_MS = 250;
constexpr float NTC_R25_K = 10.0f, NTC_B = 3435.0f;   // 103AT3435
constexpr bool  T2_IS_REAL = false;      // TS2 đang là điện trở cố định, không phải NTC
constexpr float TCHIP_OFFSET_C = 0.0f;   // chỉnh sau khi so với nhiệt kế
constexpr char SERVICE_UUID[] = "b5f60001-8b1c-46f9-99d4-3a902b01a123";
constexpr char LIVE_UUID[]    = "b5f60002-8b1c-46f9-99d4-3a902b01a123";
constexpr char META_UUID[]    = "b5f60003-8b1c-46f9-99d4-3a902b01a123";
constexpr char CTRL_UUID[]    = "b5f60004-8b1c-46f9-99d4-3a902b01a123"; // ghi "FULL" hoặc "ZERO"

// ---------- Trạng thái ----------
Preferences prefs;
constexpr char REGS_UUID[] = "b5f60005-8b1c-46f9-99d4-3a902b01a123";
NimBLECharacteristic *liveChar, *metaChar, *registerChar;
uint8_t regConfig[27] = {}, regStatus[28] = {}, regControl[8] = {}, regOtp[28] = {};
bool regConfigValid = false, regStatusValid = false, regControlValid = false, regOtpValid = false;
uint32_t regConfigMs = 0, regStatusMs = 0, regControlMs = 0, regOtpMs = 0, lastRegistersMs = 0;
volatile bool connected = false, fullReq = false, zeroReq = false;
bool valid = false, socValid = false, socEstimated = true;
bool socSeedPending = false;
uint8_t status1 = 0, status2 = 0, status3 = 0, flag1 = 0, flag2 = 0, extraReg = 0;
uint8_t seq = 0, failCount = 0;
float bmsMv[4] = {}; // Dien ap BMS truoc gain/offset tren ESP32, don vi mV
uint16_t mv[4] = {}, rawCharge = 0, rawDischarge = 0;
float currentA = NAN, remainingAh = NAN, totalDischargedAh = 0;
float tempT1 = NAN, tempT2 = NAN, tempChip = NAN;
float currentZeroCounts = 0, zeroSum = 0;
uint8_t zeroN = 0;
uint32_t lastMeasureMs = 0, lastAttemptMs = 0, lastSentMs = 0, lastSaveMs = 0, lastDebugMs = 0;

// ---------- I2C bit-bang ----------
inline void sda(bool h) { digitalWrite(SDA_PIN, h); }
inline void scl(bool h) { digitalWrite(SCL_PIN, h); }
inline void dly() { delayMicroseconds(HALF_US); }

void busInit() {
  pinMode(SDA_PIN, OUTPUT_OPEN_DRAIN);
  pinMode(SCL_PIN, OUTPUT_OPEN_DRAIN);
  sda(1); scl(1);
}
void wakePD() { scl(0); delay(25); scl(1); delay(5); }   // SCL thấp >= 20 ms

void i2cStart() { sda(1); scl(1); dly(); sda(0); dly(); scl(0); dly(); }
void i2cStop()  { sda(0); dly(); scl(1); dly(); sda(1); dly(); }

void busRecover() {
  sda(1);
  for (int i = 0; i < 9 && digitalRead(SDA_PIN) == LOW; ++i) { scl(0); dly(); scl(1); dly(); }
  i2cStop();
}

bool writeByte(uint8_t b) {
  for (int i = 7; i >= 0; --i) { sda((b >> i) & 1); dly(); scl(1); dly(); scl(0); }
  sda(1); dly(); scl(1); dly();
  bool ack = (digitalRead(SDA_PIN) == LOW);
  scl(0); dly();
  return ack;
}
uint8_t readByte(bool ack) {
  uint8_t v = 0; sda(1);
  for (int i = 0; i < 8; ++i) { dly(); scl(1); dly(); v = (v << 1) | (digitalRead(SDA_PIN) ? 1 : 0); scl(0); }
  sda(!ack); dly(); scl(1); dly(); scl(0); sda(1); dly();
  return v;
}
bool readRegsOnce(uint8_t reg, uint8_t* out, uint8_t count) {
  const uint8_t crc = 0x05 + reg + 0x00 + count;
  i2cStart();
  bool ok = writeByte(BMS_ADDR << 1) && writeByte(0x05) && writeByte(reg) &&
            writeByte(0x00) && writeByte(count) && writeByte(crc);
  i2cStop();
  if (!ok) return false;
  delayMicroseconds(500);
  i2cStart();
  if (!writeByte((BMS_ADDR << 1) | 1)) { i2cStop(); return false; }
  for (uint8_t i = 0; i < count; ++i) out[i] = readByte(i < count - 1);
  i2cStop();
  return true;
}
bool readRegs(uint8_t reg, uint8_t* out, uint8_t count) {
  for (int t = 0; t < 3; ++t) {
    if (readRegsOnce(reg, out, count)) return true;
    busRecover();
    delay(2);
  }
  return false;
}
uint16_t pairAt(const uint8_t* b, uint8_t addr) {     // b bắt đầu từ 0x60
  const uint8_t i = addr - 0x60;
  return (uint16_t)b[i] | ((uint16_t)b[i + 1] << 8);
}

// ---------- Nhiệt độ ----------
// RT(kΩ) = (ADC*6/5) / (32768 - ADC*6/5) * 10   (datasheet). Kiểm lại với nhiệt kế.
float ntcTempC(uint16_t adc) {
  const float x = adc * 6.0f / 5.0f;
  if (adc == 0 || x >= 32768.0f) return NAN;
  const float rk = x / (32768.0f - x) * 10.0f;
  if (rk <= 0.01f) return NAN;
  return 1.0f / (1.0f / 298.15f + logf(rk / NTC_R25_K) / NTC_B) - 273.15f;
}
int8_t toI8(float t) { return isnan(t) ? -128 : (int8_t)constrain(lroundf(t), -127L, 127L); }

// ---------- Doc cau hinh RAM dang hoat dong (nap tu OTP luc khoi dong) ----------
void printConfig() {
  uint8_t c[26];                                      // 0x41..0x5A
  if (!readRegs(0x41, c, sizeof(c))) { Serial.println("Doc cau hinh 0x41..0x5A that bai"); return; }
  auto R = [&](uint8_t a) { return c[a - 0x41]; };
  const uint16_t ovr = R(0x43) | ((R(0x44) & 1) << 8);
  const uint16_t ov  = ((R(0x44) >> 1) & 0x0F) | ((R(0x45) & 0x3F) << 4);
  const uint16_t uv  = R(0x47) | (((R(0x48) >> 2) & 1) << 8);
  const uint8_t  lv  = (R(0x48) >> 4) & 7;
  static const float ovt[4] = {0.2f, 1, 2, 4}, uvt[4] = {0.5f, 1, 2, 4};
  static const uint8_t vdiff[4] = {0, 20, 30, 50};
  Serial.println("---- Cau hinh RAM hien tai (0x41..0x5A) ----");
  Serial.printf("CN=%d (4S can 1)  I2C addr=0x%02X  CRC_EN=%d\n", R(0x41) & 3, R(0x58) & 0x7F, R(0x58) >> 7);
  Serial.printf("OV=%u mV (tre %.1fs)  OVR=%u mV\n", ov * 5, ovt[R(0x45) >> 6], ovr * 10);
  Serial.printf("UV=%u mV (tre %.1fs)  UVR=%u mV  LV=%s\n", uv * 10, uvt[R(0x48) & 3], R(0x46) * 20,
                lv ? "co" : "tat");
  Serial.printf("Can bang: VOB=%u mV  VDIFF=%u mV\n", R(0x49) * 20, vdiff[(R(0x4A) >> 4) & 3]);
  Serial.printf("OCD1=%.1f mV  OCD2=%u mV  OCC=%u mV  SC=%u mV (tren shunt 1 mOhm: mV ~ A)\n",
                R(0x55) * 0.5f, R(0x56), R(0x57), (R(0x4B) & 0x1F) * 16 + 8);
  static const float ocd1t[4] = {0.5f, 1.45f, 3, 6}, ocd2t[4] = {0.2f, 0.7f, 2, 4};
  static const float sct[8] = {0.1f, 0.2f, 0.4f, 0.6f, 0.8f, 1.0f, 1.2f, 1.6f};   // ms
  static const float occt[4] = {0.1f, 1, 2, 8};
  Serial.printf("Tre bao ve: OCD1=%.2fs  OCD2=%.1fs  SC=%.1fms  OCC=%.1fs\n",
                ocd1t[R(0x4A) & 3], ocd2t[(R(0x4A) >> 2) & 3], sct[R(0x4B) >> 5], occt[R(0x4C) & 3]);
  Serial.printf("Nhiet: OTC=0x%02X OTD=0x%02X UTC=0x%02X UTD=0x%02X\n", R(0x4D), R(0x4F), R(0x51), R(0x53));
  // Chi doc: 0x41..0x5A la cau hinh dang hoat dong, khong phai doc OTP truc tiep.
  static const char* balsText[4] = {
    "chi sac", "sac hoac nghi", "sac hoac xa", "sac, nghi hoac xa"
  };
  static const float balTime[4] = {0.4f, 1.0f, 3.0f, 29.0f};
  const unsigned mode = (R(0x41) >> 2) & 1;
  const unsigned bals = (R(0x4A) >> 6) & 3;
  const unsigned balt = (R(0x48) >> 3) & 1;
  const unsigned nonCharge = R(0x5A) & 3;
  Serial.println("---- Cau hinh can bang ----");
  Serial.printf("RAW: 41=0x%02X 48=0x%02X 49=0x%02X 4A=0x%02X 5A=0x%02X\n",
                R(0x41), R(0x48), R(0x49), R(0x4A), R(0x5A));
  Serial.printf("BALANCE_MODE=%u (%s)  BALS=%u (%s)\n",
                mode, mode ? "luan phien kenh le/chan" : "BCELL rieng cho 3S",
                bals, balsText[bals]);
  Serial.printf("VOB=%u mV  VDIFF=%u mV  BALT=%u (tre bat %.1fs)\n",
                R(0x49) * 20, vdiff[(R(0x4A) >> 4) & 3], balt, balt ? 4.0 : 0.5);
  Serial.printf("BALT_NCHGING=%u (thoi luong khi KHONG SAC %.1fs)\n",
                nonCharge, balTime[nonCharge]);
  if (((R(0x4A) >> 4) & 3) == 0)
    Serial.println("BALD=0: bo qua dieu kien chenh ap, khong phai nguong > 0mV.");

  // Doc rieng tung thanh ghi de bao loi dung muc, khong in so 0 gia khi doc that bai.
  uint8_t r82 = 0, r84 = 0;
  if (readRegs(0x82, &r82, 1))
    Serial.printf("RAW82=0x%02X DIS_BAL=%u (%s)\n", r82, (r82 >> 7) & 1,
                  (r82 & 0x80) ? "CAM can bang" : "cho phep can bang");
  else Serial.println("RAW82=ERR DIS_BAL=UNKNOWN");
  if (readRegs(0x84, &r84, 1)) {
    Serial.printf("RAW84=0x%02X TESTMODE_DISABLE=%u (%s)\n", r84, (r84 >> 4) & 1,
                  (r84 & 0x10) ? "tat che do thu qua ALERT" : "cho phep che do thu qua ALERT");
    if (!(r84 & 0x10))
      Serial.println("Luu y: che do thu con phu thuoc muc dien ap chan ALERT.");
  } else Serial.println("RAW84=ERR TESTMODE_DISABLE=UNKNOWN");
  Serial.println("BAL la trang thai CHUNG; khong phai mat na tung cell.");
  if (ov * 5 > 3800) Serial.println("!!! CANH BAO: OV > 3800 mV, khong hop LFP/A123, chip se khong cat sac kip");
  if (uv * 10 < 2000) Serial.println("!!! CANH BAO: UV < 2000 mV, thap cho LFP");
  Serial.println("----------------------");
}

// ---------- BLE ----------
class ServerEvents final : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer*, NimBLEConnInfo&) override { connected = true; }
  void onDisconnect(NimBLEServer*, NimBLEConnInfo&, int) override {
    connected = false;
    otaDisconnected();
    NimBLEDevice::startAdvertising();
  }
} serverEvents;

class ControlEvents final : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* ch, NimBLEConnInfo&) override {
    const std::string cmd = ch->getValue();
    if (cmd == "FULL") fullReq = true;
    else if (cmd == "ZERO") zeroReq = true;          // chỉ gửi khi KHÔNG sạc, KHÔNG tải
  }
} controlEvents;

void set16(uint8_t* p, uint16_t v) { p[0] = v & 255; p[1] = v >> 8; }
void set32(uint8_t* p, uint32_t v) {
  p[0] = v & 255; p[1] = (v >> 8) & 255; p[2] = (v >> 16) & 255; p[3] = v >> 24;
}

void handleCommands() {
  if (!fullReq) return;
  fullReq = false;
  bool ok = valid && !isnan(currentA) && fabsf(currentA) <= 0.5f;
  if (ok) for (uint16_t v : mv) if (v < 3450 || v > 3620) ok = false;
  if (ok) {
    remainingAh = NOMINAL_AH; socValid = true; socEstimated = false;
    prefs.putBool("estimated", false);
    prefs.putUChar("socModel", SOC_MODEL_VERSION);
    prefs.putFloat("remaining", remainingAh);
    prefs.putBool("socValid", true);
    Serial.println("SOC anchor = FULL");
  } else Serial.println("FULL bi tu choi (cell ngoai 3450-3620 mV hoac dong > 0.5 A)");
}

// ---------- Đo ----------
bool measure() {
  regStatusValid = false;
  uint8_t b[28];                                      // 0x60..0x7B
  if (!readRegs(0x60, b, sizeof(b))) {
    valid = false; currentA = NAN;
    if (++failCount >= 3) { wakePD(); failCount = 0; }
    return false;
  }
  failCount = 0;
  memcpy(regStatus, b, sizeof(b));
  regStatusMs = millis(); regStatusValid = true;

  uint16_t nextMv[4];
  float nextBmsMv[4];
  for (int i = 0; i < 4; ++i) {
    const uint16_t code = pairAt(b, 0x6f + 2 * i) & 0x7fff;
    nextBmsMv[i] = code * (6.0f / 32.0f);
    const float v = nextBmsMv[i] * VOLT_GAIN + CELL_OFFSET_MV[i];
    if (v < 1500 || v > 4000) { valid = false; currentA = NAN; return false; }
    nextMv[i] = lroundf(v);
  }
  memcpy(mv, nextMv, sizeof(mv));
  memcpy(bmsMv, nextBmsMv, sizeof(bmsMv));
  status1 = b[0]; status2 = b[1]; status3 = b[2];
  flag1 = b[3];  flag2 = b[4];                        // cờ lịch sử 0x63/0x64 (không xóa)
  extraReg = b[0x7B - 0x60];                          // LOAD_RM, CHARGE, TSI_OFFSET
  rawCharge = pairAt(b, 0x6b); rawDischarge = pairAt(b, 0x6d);

  tempT1 = ntcTempC(pairAt(b, 0x65));
  tempT2 = T2_IS_REAL ? ntcTempC(pairAt(b, 0x67)) : NAN;
  tempChip = ((int)pairAt(b, 0x69) - 6336 + 117.76f * (extraReg & 7)) / 23.552f + TCHIP_OFFSET_C;

  const int16_t raw = (int16_t)(USE_DSG_REG ? rawDischarge : rawCharge);   // bù hai
  if (zeroReq) {
    zeroSum += raw;
    if (++zeroN >= 26) {
      currentZeroCounts = zeroSum / zeroN;
      prefs.putFloat("zero", currentZeroCounts);
      Serial.printf("ZERO offset = %.1f count\n", currentZeroCounts);
      zeroReq = false; zeroSum = 0; zeroN = 0;
    }
  }
  float amps = ((float)raw - currentZeroCounts) * CURRENT_A_PER_COUNT;
  if (fabsf(amps) < DEADBAND_A) amps = 0.0f;
  currentA = amps;
  valid = true;

  if (socSeedPending) {
    remainingAh = socSeedAh(mv);
    socValid = true; socEstimated = true; socSeedPending = false;
    lastMeasureMs = 0; // do not integrate time preceding the voltage seed
    prefs.putFloat("remaining", remainingAh);
    prefs.putBool("estimated", true);
    prefs.putBool("socValid", true);
    prefs.putUChar("socModel", SOC_MODEL_VERSION);
    Serial.printf("SOC voltage estimate: %.1f%% (%.3f Ah), I=%.2f A; chinh xac hon khi pin nghi\n",
                  remainingAh / NOMINAL_AH * 100.0f, remainingAh, currentA);
  }
  const uint32_t now = millis(), elapsed = now - lastMeasureMs;
  if (lastMeasureMs && elapsed <= 10000) {
    const float deltaAh = currentA * ((float)elapsed / 3600000.0f);
    if (socValid) remainingAh = constrain(remainingAh + deltaAh, 0.0f, NOMINAL_AH);
    if (deltaAh < 0) totalDischargedAh -= deltaAh;
  }
  lastMeasureMs = now;
  return true;
}

// META (20 byte): [0]=ver [1]=flags [3..4]=cap [5..8]=cycles*1000 [9]=addr [10..13]=raw
//                 [14]=flag1(0x63) [15]=flag2(0x64) [16]=reg0x7B [17]=T1 [18]=T2 [19]=Tchip (int8 °C, -128=n/a)
void publishMeta() {
  uint8_t p[20] = {}; p[0] = 1;
  p[1] = 1 | (socValid ? 2 : 0) | 4;
  set16(p + 3, 0);
  set32(p + 5, lroundf(totalDischargedAh / NOMINAL_AH * 1000));
  p[9] = BMS_ADDR;
  set16(p + 10, rawCharge); set16(p + 12, rawDischarge);
  p[14] = flag1; p[15] = flag2; p[16] = extraReg;
  p[17] = (uint8_t)toI8(tempT1); p[18] = (uint8_t)toI8(tempT2); p[19] = (uint8_t)toI8(tempChip);
  metaChar->setValue(p, sizeof(p));
  if (connected) metaChar->notify();
}
// LIVE (20 byte): status3 bit7 = BAL (đang cân bằng), bit3 = CHGING, bit2 = DSGING
void publishLive() {
  uint8_t p[20] = {}; p[0] = 1;
  p[1] = (valid ? 1 : 0) | (!isnan(currentA) && valid ? 2 : 0) | (socValid && valid ? 4 : 0) | (socEstimated ? 8 : 0);
  p[2] = status1; p[3] = status2; p[4] = status3;
  for (int i = 0; i < 4; ++i) set16(p + 5 + 2 * i, valid ? mv[i] : 0);
  const int16_t centiA = isnan(currentA) ? 32767 : constrain(lroundf(currentA * 100), -32768L, 32766L);
  set16(p + 13, (uint16_t)centiA);
  set16(p + 15, socValid && valid ? constrain(lroundf(remainingAh / NOMINAL_AH * 1000), 0L, 1000L) : 65535);
  set16(p + 17, socValid && valid ? constrain(lroundf(remainingAh * 1000), 0L, 65534L) : 65535);
  p[19] = seq++;
  liveChar->setValue(p, sizeof(p));
  if (connected) liveChar->notify();
}

// READ-ONLY register snapshot, v1, 160 bytes; see lfp4s/REGISTER_PROTOCOL.md.
// All I2C operations stay in loop/setup, never in the BLE callback task.
void refreshRegisters() {
  regConfigValid = readRegs(0x40, regConfig, sizeof(regConfig));
  if (regConfigValid) regConfigMs = millis();
  regControlValid = readRegs(0x80, regControl, sizeof(regControl));
  if (regControlValid) regControlMs = millis();
  regOtpValid = false;
  // Never unlock OTP. Read it only if already enabled by another controller.
  if (regControlValid && ((regControl[7] & 15) == 5 || (regControl[7] & 15) == 10)) {
    regOtpValid = readRegs(0x00, regOtp, 27) && readRegs(0x3F, regOtp + 27, 1);
    if (regOtpValid) regOtpMs = millis();
  }
  lastRegistersMs = millis();
}
void publishRegisters() {
  uint8_t p[160] = {};
  p[0] = 1; p[1] = (regConfigValid ? 1 : 0) | (regStatusValid ? 2 : 0) |
                   (regControlValid ? 4 : 0) | (regOtpValid ? 8 : 0);
  p[2] = sizeof(p);
  set32(p + 4, regConfigMs); set32(p + 8, regStatusMs); set32(p + 12, regControlMs);
  memcpy(p + 16, regConfig, 27); memcpy(p + 43, regStatus, 28); memcpy(p + 71, regControl, 8);
  const float params[] = {VOLT_GAIN, CELL_OFFSET_MV[0], CELL_OFFSET_MV[1], CELL_OFFSET_MV[2],
    CELL_OFFSET_MV[3], CURRENT_A_PER_COUNT, currentZeroCounts, NOMINAL_AH, remainingAh, totalDischargedAh};
  static_assert(sizeof(float) == 4, "BLE protocol requires float32");
  memcpy(p + 80, params, sizeof(params));
  p[120] = (socValid ? 1 : 0) | (USE_DSG_REG ? 2 : 0) | (T2_IS_REAL ? 4 : 0) | (valid ? 8 : 0) | (socEstimated ? 16 : 0);
  set32(p + 124, millis()); memcpy(p + 128, regOtp, 28); set32(p + 156, regOtpMs);
  registerChar->setValue(p, sizeof(p));
}

// ---------- Serial debug: dung lai mau da doc, khong them polling I2C ----------
void printBalanceLive() {
  if (!valid) {
    Serial.println("BMS=INVALID: doc loi/du lieu ngoai khoang; bo qua trang thai va dien ap cu.");
    return;
  }
  float rawMin = bmsMv[0], rawMax = bmsMv[0];
  uint16_t calMin = mv[0], calMax = mv[0];
  for (int i = 1; i < 4; ++i) {
    if (bmsMv[i] < rawMin) rawMin = bmsMv[i];
    if (bmsMv[i] > rawMax) rawMax = bmsMv[i];
    if (mv[i] < calMin) calMin = mv[i];
    if (mv[i] > calMax) calMax = mv[i];
  }
  Serial.printf("BMS=OK RAW62=0x%02X BAL=%u CHGING=%u DSGING=%u I=%.3fA Rem=%.3fAh\n",
                status3, (status3 >> 7) & 1, (status3 >> 3) & 1, (status3 >> 2) & 1,
                currentA, remainingAh);
  Serial.printf("  BMS_mV=[%.2f %.2f %.2f %.2f] Min=%.2f Max=%.2f Delta=%.2f\n",
                bmsMv[0], bmsMv[1], bmsMv[2], bmsMv[3], rawMin, rawMax, rawMax - rawMin);
  Serial.printf("  CAL_mV=[%u %u %u %u] Min=%u Max=%u Delta=%u\n",
                mv[0], mv[1], mv[2], mv[3], calMin, calMax, calMax - calMin);
  Serial.printf("  st=%02X/%02X/%02X flags=%02X/%02X reg7B=%02X T1=%.1f T2=%.1f Tchip=%.1f reg6B=%d reg6D=%d\n",
                status1, status2, status3, flag1, flag2, extraReg, tempT1, tempT2, tempChip,
                (int16_t)rawCharge, (int16_t)rawDischarge);
}

// ---------- setup / loop ----------
void setup() {
  Serial.begin(115200);
  delay(300);
  busInit();
  wakePD();

  prefs.begin("moli-fuel", false);
  otaInitSecret();
  socValid = prefs.getBool("socValid", false);
  remainingAh = socValid ? prefs.getFloat("remaining", NAN) : NAN;
  socEstimated = prefs.getBool("estimated", !socValid);
  socSeedPending = socNeedsVoltageSeed(socValid, remainingAh, socEstimated,
                                      prefs.getUChar("socModel", 0));
  if (socSeedPending) {
    remainingAh = NAN; socValid = false; socEstimated = true;
    Serial.println("SOC: cho dien ap de uoc luong lai, bo moc 100% tam cu");
  }
  totalDischargedAh = prefs.getFloat("discharged", 0.0f);
  currentZeroCounts = prefs.getFloat("zero", 0.0f);

  printConfig();
  Serial.println("Serial: BAL/CONFIG = doc lai cau hinh; ZERO/FULL nhu cu. Baud 115200.");

  NimBLEDevice::init("A123-4S2P-BMS");
  NimBLEServer* server = NimBLEDevice::createServer();
  server->setCallbacks(&serverEvents);
  NimBLEService* service = server->createService(SERVICE_UUID);
  liveChar = service->createCharacteristic(LIVE_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  metaChar = service->createCharacteristic(META_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  NimBLECharacteristic* ctrl = service->createCharacteristic(CTRL_UUID, NIMBLE_PROPERTY::WRITE);
  ctrl->setCallbacks(&controlEvents);
  registerChar = service->createCharacteristic(REGS_UUID, NIMBLE_PROPERTY::READ);
  otaInitCharacteristics(service);
  refreshRegisters(); publishRegisters();
  service->start(); publishMeta(); publishLive();
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  NimBLEAdvertisementData advertisement, scanResponse;
  advertisement.setFlags(0x06);
  advertisement.addServiceUUID(SERVICE_UUID);
  advertisement.setName("A123-BMS", false); // 31-byte ADV: flags + UUID + short name
  scanResponse.setName("A123-4S2P-BMS");
  adv->setAdvertisementData(advertisement);
  adv->setScanResponseData(scanResponse);
  adv->enableScanResponse(true);
  adv->setMinInterval(1600); adv->setMaxInterval(1600);
  adv->start();
}

void loop() {
  otaTick();
    if (Serial.available()) {
    String s = Serial.readStringUntil('\n');
    s.trim(); s.toUpperCase();
    if (s == "ZERO") { zeroReq = true; Serial.println("ZERO: dang lay mau..."); }
    else if (s == "FULL") fullReq = true;
    else if (s == "BAL" || s == "CONFIG") printConfig();
  }
  const uint32_t now = millis();
  if (now - lastAttemptMs >= (connected ? READ_MS_CONN : READ_MS_IDLE)) {
    lastAttemptMs = now;
    measure();
    handleCommands();
    publishRegisters();
    // Chi in sau lan thu do: ~1s khi BLE ket noi, ~2s khi khong ket noi.
    if (now - lastDebugMs >= 1000) {
      printBalanceLive();
      lastDebugMs = now;
    }

  }
  if (connected && millis() - lastSentMs >= NOTIFY_MS) {
    publishLive(); publishMeta(); lastSentMs = millis();
  }
  if (connected && millis() - lastRegistersMs >= 2000) {
    refreshRegisters(); publishRegisters();
  }
  if (!otaReceiving() && now - lastSaveMs >= 60000) {
    prefs.putFloat("discharged", totalDischargedAh);
    if (socValid) prefs.putFloat("remaining", remainingAh);
    lastSaveMs = now;
  }
  delay(20);
}

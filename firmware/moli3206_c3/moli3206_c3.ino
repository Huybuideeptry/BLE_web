// ESP32-C3 + MoLi3206, A123 ANR26650M1-B 4S2P. Arduino ESP32 + NimBLE-Arduino 2.x.
// Read-only BMS access. Edit wiring, shunt conversion and voltage correction after measuring.
#include <Arduino.h>
#include <Wire.h>
#include <Preferences.h>
#include <NimBLEDevice.h>
#include <math.h>

constexpr int SDA_PIN = 4;  // example only; trace pads on the actual PCB first
constexpr int SCL_PIN = 5;
constexpr uint8_t BMS_ADDR = 0x10; // 7-bit factory default; can be changed by BMS OTP
constexpr uint32_t I2C_HZ = 10000; // MoLi3206 specifies <= 20 kHz
constexpr float NOMINAL_AH = 5.0f; // 4S2P of 2500 mAh cells
constexpr float VOLT_GAIN = 1.0f;  // change only after comparing each group to a voltmeter
constexpr float VOLT_OFFSET_MV = 0.0f;
// Initial 0 intentionally means current, SOC and cycle are unavailable until calibrated.
// Derive from a controlled current test: known_current_A / selected_raw_count.
// BMS register encoding/direction must be verified on the actual board.
constexpr float CURRENT_A_PER_COUNT = 0.0f;
constexpr float CURRENT_ZERO_COUNTS = 0.0f;
constexpr char SERVICE_UUID[] = "b5f60001-8b1c-46f9-99d4-3a902b01a123";
constexpr char LIVE_UUID[]    = "b5f60002-8b1c-46f9-99d4-3a902b01a123";
constexpr char META_UUID[]    = "b5f60003-8b1c-46f9-99d4-3a902b01a123";
constexpr char CTRL_UUID[]    = "b5f60004-8b1c-46f9-99d4-3a902b01a123";

Preferences prefs;
NimBLECharacteristic *liveChar, *metaChar;
volatile bool connected = false;
bool valid = false, socValid = false;
uint8_t status1 = 0, status2 = 0, status3 = 0, seq = 0;
uint16_t mv[4] = {}, rawCharge = 0, rawDischarge = 0;
float currentA = NAN, remainingAh = NAN, totalDischargedAh = 0;
uint32_t lastMeasureMs = 0, lastAttemptMs = 0, lastSentMs = 0, lastSaveMs = 0;

class ServerEvents final : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer*, NimBLEConnInfo&) override { connected = true; }
  void onDisconnect(NimBLEServer*, NimBLEConnInfo&, int) override {
    connected = false;
    NimBLEDevice::startAdvertising();
  }
} serverEvents;

// Only modifies the ESP's SOC anchor. Never changes any MoLi3206 protection register.
class ControlEvents final : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* ch, NimBLEConnInfo&) override {
    const std::string command = ch->getValue();
    if (command != "FULL" || !valid || isnan(currentA)) return;
    // Reject a full anchor when one group is below the upper charge knee,
    // above the intended A123 target, or charging at appreciable current.
    for (uint16_t v : mv) if (v < 3450 || v > 3620) return;
    if (fabsf(currentA) > 0.5f) return;
    remainingAh = NOMINAL_AH;
    socValid = true;
    prefs.putFloat("remaining", remainingAh);
    prefs.putBool("socValid", true);
  }
} controlEvents;

void set16(uint8_t* p, uint16_t v) { p[0] = v & 255; p[1] = v >> 8; }
void set32(uint8_t* p, uint32_t v) {
  p[0] = v & 255; p[1] = (v >> 8) & 255; p[2] = (v >> 16) & 255; p[3] = v >> 24;
}

bool readRegs(uint8_t reg, uint8_t* out, uint8_t count) {
  // Datasheet: write command 05, 16-bit register address low then high,
  // count and additive 8-bit checksum (device address excluded).
  Wire.beginTransmission(BMS_ADDR);
  Wire.write(0x05); Wire.write(reg); Wire.write((uint8_t)0); Wire.write(count);
  Wire.write((uint8_t)(0x05 + reg + count));
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(BMS_ADDR, count, (uint8_t)true) != count) return false;
  for (uint8_t i = 0; i < count; ++i) out[i] = Wire.read();
  return true;
}

uint16_t pairAt(const uint8_t* b, uint8_t addr) {
  const uint8_t i = addr - 0x60;
  return (uint16_t)b[i] | ((uint16_t)b[i + 1] << 8);
}

bool measure() {
  uint8_t b[23]; // 0x60..0x76; enough for 4S cell4, within 0x60..0x7A status bank
  if (!readRegs(0x60, b, sizeof(b))) { valid = false; currentA = NAN; return false; }
  uint16_t nextMv[4];
  for (int i = 0; i < 4; ++i) {
    const uint16_t code = pairAt(b, 0x6f + 2*i) & 0x7fff;
    const float v = code * (6.0f / 32.0f) * VOLT_GAIN + VOLT_OFFSET_MV;
    if (v < 1500 || v > 4000) { valid = false; currentA = NAN; return false; }
    nextMv[i] = lroundf(v);
  }
  memcpy(mv, nextMv, sizeof(mv));
  status1 = b[0]; status2 = b[1]; status3 = b[2];
  rawCharge = pairAt(b, 0x6b); rawDischarge = pairAt(b, 0x6d);
  const bool charging = status3 & (1 << 3), discharging = status3 & (1 << 2);
  currentA = NAN;
  if (CURRENT_A_PER_COUNT > 0) {
    // Datasheet naming of the two current channels is inconsistent with its
    // text. Test polarity and which register follows a known load before use.
    const uint16_t raw = charging ? rawDischarge : rawCharge;
    const float amps = max(0.0f, (float)(raw & 0x7fff) - CURRENT_ZERO_COUNTS) * CURRENT_A_PER_COUNT;
    currentA = charging ? amps : discharging ? -amps : 0.0f;
  }
  valid = true;
  const uint32_t now = millis(), elapsed = now - lastMeasureMs;
  if (!isnan(currentA) && lastMeasureMs && elapsed <= 10000) {
    const float deltaAh = currentA * ((float)elapsed / 3600000.0f);
    if (socValid) remainingAh = constrain(remainingAh + deltaAh, 0.0f, NOMINAL_AH);
    if (deltaAh < 0) totalDischargedAh -= deltaAh;
  }
  lastMeasureMs = now;
  return true;
}

void publishMeta() {
  uint8_t p[20] = {}; p[0] = 1;
  p[1] = (CURRENT_A_PER_COUNT > 0 ? 1 : 0) | (socValid ? 2 : 0) | (CURRENT_A_PER_COUNT > 0 ? 4 : 0);
  set16(p + 3, 0); // measured full capacity unknown until a controlled full-discharge test
  set32(p + 5, lroundf(totalDischargedAh / NOMINAL_AH * 1000));
  p[9] = BMS_ADDR;
  set16(p + 10, rawCharge); set16(p + 12, rawDischarge);
  metaChar->setValue(p, sizeof(p));
}

void publishLive() {
  uint8_t p[20] = {}; p[0] = 1;
  p[1] = (valid ? 1 : 0) | (!isnan(currentA) && valid ? 2 : 0) | (socValid && valid ? 4 : 0);
  p[2] = status1; p[3] = status2; p[4] = status3;
  for (int i = 0; i < 4; ++i) set16(p + 5 + 2*i, valid ? mv[i] : 0);
  const int16_t centiA = isnan(currentA) ? 32767 : constrain(lroundf(currentA*100), -32768L, 32766L);
  set16(p + 13, (uint16_t)centiA);
  set16(p + 15, socValid && valid ? constrain(lroundf(remainingAh/NOMINAL_AH*1000),0L,1000L) : 65535);
  set16(p + 17, socValid && valid ? constrain(lroundf(remainingAh*1000),0L,65534L) : 65535);
  p[19] = seq++;
  liveChar->setValue(p, sizeof(p));
  if (connected) liveChar->notify();
}

void setup() {
  Serial.begin(115200);
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(I2C_HZ);
  Wire.setTimeOut(100);
  prefs.begin("moli-fuel", false);
  socValid = CURRENT_A_PER_COUNT > 0 && prefs.getBool("socValid", false);
  remainingAh = socValid ? prefs.getFloat("remaining", NOMINAL_AH) : NAN;
  totalDischargedAh = prefs.getFloat("discharged", 0.0f);
  uint8_t conf;
  if (readRegs(0x41, &conf, 1)) Serial.printf("MoLi config 0x41=%02X, CN=%d (4S expects 1)\n",conf,conf&3);
  else Serial.println("MoLi I2C not responding; verify 7-bit address, power, SDA/SCL and levels");
  NimBLEDevice::init("A123-4S2P-BMS");
  NimBLEServer* server = NimBLEDevice::createServer(); server->setCallbacks(&serverEvents);
  NimBLEService* service = server->createService(SERVICE_UUID);
  liveChar = service->createCharacteristic(LIVE_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  metaChar = service->createCharacteristic(META_UUID, NIMBLE_PROPERTY::READ);
  NimBLECharacteristic* ctrl = service->createCharacteristic(CTRL_UUID, NIMBLE_PROPERTY::WRITE);
  static ControlEvents controlEvents; ctrl->setCallbacks(&controlEvents);
  service->start(); publishMeta(); publishLive();
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setMinInterval(1600); adv->setMaxInterval(1600); // 1 s, BLE units 0.625 ms
  adv->start();
}

void loop() {
  const uint32_t now = millis();
  if (now - lastAttemptMs >= (connected ? 500 : 1000)) {
    lastAttemptMs = now;
    measure();
    static uint32_t lastDebug = 0;
    if (now - lastDebug > 5000) {
      Serial.printf("BMS=%d cell=%u,%u,%u,%u mV rawCharge=%u rawDischarge=%u state=%02X I=%.3f A\n",
                    valid, mv[0], mv[1], mv[2], mv[3], rawCharge, rawDischarge, status3, currentA);
      lastDebug = now;
    }
    if (connected && now - lastSentMs >= 2000) {
      publishLive(); publishMeta(); lastSentMs = now;
    }
  }
  if (now - lastSaveMs >= 60000 && CURRENT_A_PER_COUNT > 0) {
    prefs.putFloat("discharged", totalDischargedAh);
    if (socValid) prefs.putFloat("remaining", remainingAh);
    lastSaveMs = now;
  }
  delay(30);
}

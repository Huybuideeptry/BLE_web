// Minimal, read-only MoLi3206 I2C diagnostic for ESP32-C3.
// Set GPIOs to your actual wiring. Serial Monitor: 115200 baud.
#include <Arduino.h>
#include <Wire.h>
#include "esp_log.h"

constexpr int SDA_PIN = 4;
constexpr int SCL_PIN = 5;
constexpr uint32_t I2C_HZ = 10000;
constexpr uint8_t EXPECTED_ADDR = 0x10; // datasheet 0x20 write / 0x21 read (8-bit)

void readConfig(uint8_t addr, bool repeatedStart) {
  const uint8_t reg = 0x41, count = 1;
  const uint8_t checksum = (uint8_t)(0x05 + reg + count); // 0x47
  Wire.beginTransmission(addr);
  Wire.write(0x05); Wire.write(reg); Wire.write((uint8_t)0);
  Wire.write(count); Wire.write(checksum);
  uint8_t result = Wire.endTransmission(!repeatedStart);
  Serial.printf("READ 0x41 (%s): command status=%u (0=ACK)\n",
                repeatedStart ? "repeated START" : "STOP then START", result);
  if (result != 0) return;
  int n = Wire.requestFrom(addr, (uint8_t)1, (uint8_t)true);
  Serial.printf("READ 0x41: received=%d byte(s)", n);
  if (n == 1) { uint8_t v = Wire.read(); Serial.printf(", value=0x%02X, CN=%u", v, v & 3); }
  Serial.println();
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  // An address scan normally NACKs absent addresses. Mute only driver's expected error logs.
  esp_log_level_set("i2c.master", ESP_LOG_NONE);
  Serial.printf("\nMoLi3206 I2C probe: SDA=GPIO%d SCL=GPIO%d speed=%lu Hz\n",
                SDA_PIN, SCL_PIN, (unsigned long)I2C_HZ);
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(I2C_HZ);
  Wire.setTimeOut(100);
  int found = 0;
  for (uint8_t addr = 0x08; addr <= 0x77; ++addr) {
    Wire.beginTransmission(addr);
    int err = Wire.endTransmission(true);
    if (err == 0) {
      Serial.printf("ACK 7-bit 0x%02X (wire address 0x%02X / 0x%02X)\n",
                    addr, addr << 1, (addr << 1) | 1);
      ++found;
    }
  }
  if (!found) {
    Serial.println("NO ACK: check GPIO wiring, SDA/SCL idle voltage, common B- ground, pull-ups and BMS power.");
    return;
  }
  Wire.beginTransmission(EXPECTED_ADDR);
  int err = Wire.endTransmission(true);
  if (err != 0) {
    Serial.println("0x10 did not ACK; check the printed address. OTP can change device address.");
    return;
  }
  readConfig(EXPECTED_ADDR, true);
  readConfig(EXPECTED_ADDR, false);
  Serial.println("Probe complete. Send the full Serial output and SDA/SCL idle voltage.");
}
void loop() { delay(1000); }

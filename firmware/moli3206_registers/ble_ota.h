#pragma once
// Local BLE OTA for ESP32-C3. Only application .bin images, never BMS registers.
#include <Update.h>
#include <esp_ota_ops.h>
#include <esp_system.h>
#include <mbedtls/md.h>
#include <mbedtls/sha256.h>

static constexpr char OTA_STATUS_UUID[] = "b5f60006-8b1c-46f9-99d4-3a902b01a123";
static constexpr char OTA_CMD_UUID[]    = "b5f60007-8b1c-46f9-99d4-3a902b01a123";
static constexpr char OTA_DATA_UUID[]   = "b5f60008-8b1c-46f9-99d4-3a902b01a123";
static NimBLECharacteristic *otaStatusChar = nullptr;
static Preferences otaPrefs;
static uint8_t otaKey[16], otaNonce[16], otaDigest[32], otaHashMask = 0;
static bool otaKeyValid = true;
static uint32_t otaSize = 0, otaWritten = 0, otaLastMs = 0, otaRestartAt = 0;
static uint8_t otaState = 0, otaError = 0;  // 0 idle, 1 setup, 2 receiving, 4 done, 5 error
static mbedtls_sha256_context otaSha;
static bool otaShaOpen = false;
static portMUX_TYPE otaMux = portMUX_INITIALIZER_UNLOCKED;
static uint8_t otaMailbox[244];
static uint16_t otaMailboxLen = 0;
static bool otaMailboxData = false;
static volatile bool otaPending = false, otaDrop = false, otaLostConnection = false;

static void otaNonceNew() { esp_fill_random(otaNonce, sizeof(otaNonce)); }
static void otaPut32(uint8_t* p, uint32_t n) {
  p[0] = n; p[1] = n >> 8; p[2] = n >> 16; p[3] = n >> 24;
}
static uint32_t otaGet32(const uint8_t* p) {
  return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
}
static void otaStatus() {
  uint8_t p[32] = {1, otaState, otaError, otaHashMask};
  memcpy(p + 4, otaNonce, 16);
  otaPut32(p + 20, otaWritten); otaPut32(p + 24, otaSize);
  const esp_partition_t *part = esp_ota_get_next_update_partition(nullptr);
  otaPut32(p + 28, part ? part->size : 0);
  otaStatusChar->setValue(p, sizeof(p));
}
static void otaCloseSha() {
  if (otaShaOpen) { mbedtls_sha256_free(&otaSha); otaShaOpen = false; }
}
static void otaFail(uint8_t reason) {
  if (otaState == 2) Update.abort();
  otaCloseSha(); otaState = 5; otaError = reason; otaNonceNew(); otaStatus();
}
static void otaInitSecret() {
  otaPrefs.begin("moli-ota", false);
  if (otaPrefs.getBytesLength("key") != sizeof(otaKey)) {
    esp_fill_random(otaKey, sizeof(otaKey));
    if (otaPrefs.putBytes("key", otaKey, sizeof(otaKey)) != sizeof(otaKey)) {
      Serial.println("OTA: khong luu duoc ma khoa; OTA bi vo hieu hoa");
      otaKeyValid = false;
    }
  } else otaPrefs.getBytes("key", otaKey, sizeof(otaKey));
  otaNonceNew();
  Serial.print("OTA KEY (giu bi mat, ghi lai truoc khi dong hop): ");
  for (uint8_t b : otaKey) Serial.printf("%02X", b);
  Serial.println();
}
static void otaQueue(NimBLECharacteristic *ch, bool isData) {
  const std::string v = ch->getValue();
  portENTER_CRITICAL(&otaMux);
  if (otaPending || v.empty() || v.size() > sizeof(otaMailbox)) otaDrop = true;
  else {
    memcpy(otaMailbox, v.data(), v.size());
    otaMailboxLen = v.size(); otaMailboxData = isData; otaPending = true;
  }
  portEXIT_CRITICAL(&otaMux);
}
class OtaCommandEvents final : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *ch, NimBLEConnInfo&) override { otaQueue(ch, false); }
};
class OtaDataEvents final : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *ch, NimBLEConnInfo&) override { otaQueue(ch, true); }
};
static OtaCommandEvents otaCommands;
static OtaDataEvents otaData;
static void otaInitCharacteristics(NimBLEService *service) {
  otaStatusChar = service->createCharacteristic(OTA_STATUS_UUID, NIMBLE_PROPERTY::READ);
  auto *command = service->createCharacteristic(OTA_CMD_UUID, NIMBLE_PROPERTY::WRITE);
  auto *data = service->createCharacteristic(OTA_DATA_UUID, NIMBLE_PROPERTY::WRITE);
  command->setCallbacks(&otaCommands); data->setCallbacks(&otaData);
  otaStatus();
}
static void otaDisconnected() { otaLostConnection = true; }
static bool otaReceiving() { return otaState == 2; }

static void otaCommand(const uint8_t *p, uint16_t n) {
  if (n == 1 && p[0] == 5) {
    if (otaState == 2) Update.abort();
    otaCloseSha(); otaState = 0; otaError = 0; otaHashMask = 0;
    otaWritten = otaSize = 0; otaNonceNew(); otaStatus(); return;
  }
  if (n == 5 && p[0] == 1 && otaState != 2) {
    otaSize = otaGet32(p + 1); otaWritten = 0; otaHashMask = 0;
    const esp_partition_t *part = esp_ota_get_next_update_partition(nullptr);
    if (!part || otaSize < 4096 || otaSize > part->size) { otaFail(1); return; }
    otaError = 0; otaState = 1; otaStatus(); return;
  }
  if (n == 18 && p[0] == 2 && p[1] < 2 && otaState == 1) {
    memcpy(otaDigest + 16 * p[1], p + 2, 16);
    otaHashMask |= 1 << p[1]; otaStatus(); return;
  }
  if (n == 17 && p[0] == 3 && otaState == 1 && otaHashMask == 3) {
    uint8_t msg[52], expected[32];
    memcpy(msg, otaNonce, 16); otaPut32(msg + 16, otaSize);
    memcpy(msg + 20, otaDigest, 32);
    const mbedtls_md_info_t *info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
    if (!info || mbedtls_md_hmac(info, otaKey, 16, msg, sizeof(msg), expected)) { otaFail(2); return; }
    uint8_t diff = 0;
    for (unsigned i = 0; i < 16; ++i) diff |= expected[i] ^ p[i + 1];
    if (diff || !otaKeyValid) { otaFail(3); return; }
    if (!Update.begin(otaSize, U_FLASH)) { otaFail(4); return; }
    mbedtls_sha256_init(&otaSha); otaShaOpen = true;
    if (mbedtls_sha256_starts(&otaSha, 0)) { otaFail(5); return; }
    otaState = 2; otaLastMs = millis(); otaStatus(); return;
  }
  if (n == 1 && p[0] == 4 && otaState == 2) {
    if (otaWritten != otaSize) { otaFail(6); return; }
    uint8_t digest[32];
    if (mbedtls_sha256_finish(&otaSha, digest)) { otaFail(7); return; }
    otaCloseSha();
    uint8_t diff = 0;
    for (unsigned i = 0; i < 32; ++i) diff |= digest[i] ^ otaDigest[i];
    if (diff) { otaFail(8); return; }
    if (!Update.end(false)) { otaFail(9); return; }
    otaState = 4; otaStatus(); otaRestartAt = millis() + 3000; return;
  }
  otaFail(10);
}
static void otaTick() {
  if (otaLostConnection) {
    otaLostConnection = false;
    if (otaState == 2) otaFail(11);
    else if (otaState == 1) { otaState = 0; otaNonceNew(); otaStatus(); }
  }
  if (otaDrop) { otaDrop = false; otaFail(12); }
  uint8_t local[244]; uint16_t n = 0; bool data = false;
  portENTER_CRITICAL(&otaMux);
  if (otaPending) {
    n = otaMailboxLen; data = otaMailboxData;
    memcpy(local, otaMailbox, n); otaPending = false;
  }
  portEXIT_CRITICAL(&otaMux);
  if (n) {
    if (data) {
      if (otaState != 2 || otaWritten + n > otaSize) otaFail(13);
      else if (Update.write(local, n) != n || mbedtls_sha256_update(&otaSha, local, n)) otaFail(14);
      else { otaWritten += n; otaLastMs = millis(); otaStatus(); }
    } else otaCommand(local, n);
  }
  if (otaState == 2 && millis() - otaLastMs > 30000) otaFail(15);
  if (otaState == 4 && int32_t(millis() - otaRestartAt) >= 0) ESP.restart();
}

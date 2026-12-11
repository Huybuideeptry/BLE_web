# MoLi3206 register viewer

The Trang chính bottom tab displays decoded parameters and the documented register map. All register access is read-only, including registers labelled R/W. Existing FULL/ZERO commands affect ESP32 calibration only. The user's temperature, historical flags, current direction and Zero UI are retained.

Flash `firmware/moli3206_registers/moli3206_registers.ino` with ESP32 core 3.3.0 and NimBLE-Arduino 2.x. It extends the user's working GPIO8/9 bit-bang firmware, including their four voltage offsets and measured current scale. The older firmware in `moli3206_c3` is retained for history; it is not the required firmware for this tab.

## BLE snapshot

Service `b5f60001-8b1c-46f9-99d4-3a902b01a123`; register characteristic `b5f60005-8b1c-46f9-99d4-3a902b01a123`, READ only. GATT long read returns 160 bytes; no new write command is implemented. Little endian, IEEE float32.

| Offset | Content |
| --- | --- |
| 0 | Protocol version 1 |
| 1 | Valid banks: config bit0, status bit1, control bit2, OTP bit3 |
| 2 | Packet length: 160 |
| 3 | Reserved |
| 4, 8, 12 | uint32 last successful config/status/control capture uptime ms |
| 16–42 | RAM 0x40–0x5A |
| 43–70 | Status 0x60–0x7B; read as one burst, including 16-bit ADC pairs |
| 71–78 | Controls 0x80–0x87 |
| 79 | Reserved |
| 80–119 | float32: voltage gain, offsets C1–C4 mV, A/count, current zero counts, nominal Ah, remaining Ah, accumulated discharge Ah |
| 120 | Bit0 SOC valid; bit1 uses 0x6D current; bit2 TS2 is real NTC; bit3 calibrated measurement valid |
| 121–123 | Reserved |
| 124–127 | Snapshot publication uptime ms |
| 128–154 | OTP 0x00–0x1A, only if already unlocked |
| 155 | OTP 0x3F CONF_IDENTIFY |
| 156–159 | uint32 last successful OTP read uptime ms |

The loop refreshes config/control every 2 seconds while BLE is connected; status uses the existing measurement burst. The web polls every 3 seconds while Trang chính is open and serializes all GATT reads/writes with META and FULL/ZERO. No I2C work runs in a BLE callback. A failed bank is invalidated immediately even though its cache bytes remain. The web does not display invalid banks or snapshots older than 10 seconds. Timestamps belong to each bank: the banks are not one atomic simultaneous measurement.

## Register access caveats

- R: read-only; R/W: chip permits access, but this app still only reads.
- BFLAG1/2: source tables say R but prose says write-one-to-clear. Displayed as R/W1C; never cleared here.
- ENTER_PD in DIS3 is write-only. The encompassing byte is readable; the bit is shown as unavailable, not interpreted as state.
- OTP needs a write to 0x87 to unlock. This implementation never unlocks it. It reads OTP only if the control snapshot already reports 0x5 or 0xA. Locked OTP entries show no value, not copied RAM values.
- Reset address conflicts in the source: 0x88 in the detailed table, 0x8F in the overview. Both are documented in the viewer but neither is accessed.
- UV[8] uses bit2 of 0x48 as shown in the detailed bit table; an earlier cross-reference incorrectly says bit1.
- Current names/direction are inconsistent in the datasheet. Both signed raw ADC channels are shown; the existing measured board conversion stays in the firmware.
- NTC thresholds are inferred from register-table resistance formulas and NTC 10k/B3435; shown as estimates. TS2 may be a fixed resistor. Internal temperature is not calibrated.
- No individual active balance mask is exposed by this register map. BAL is a global status only.

## Verification

`node --test tests/registers.test.mjs`

Serve the repo on `127.0.0.1:8765`, install Playwright Chromium, then `node tests/register-ui.cjs`. This uses synthetic BLE snapshots, not a physical battery. GitHub Actions builds all firmware sketches with core 3.3.0.

## Extension: 5 Ah provisional SOC and fast metadata
LIVE byte 1 bit 3 marks provisional SOC (initialized from a coarse voltage estimate without a confirmed full anchor). Register snapshot byte 120 bit 4 carries the same flag. FULL clears it. META now supports NOTIFY at the LIVE cadence (~250 ms); old READ-only firmware remains supported. OTA status version 2 uses UTF-8 password bytes for the HMAC key, default `12345`; version 1 keeps raw decoded 32-character HEX keys.

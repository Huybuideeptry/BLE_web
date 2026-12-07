# Firmware for the register tab

Open `moli3206_registers.ino` in Arduino IDE. Select ESP32-C3, Arduino ESP32 3.3.0, NimBLE-Arduino 2.x, serial 115200. SDA=GPIO8, SCL=GPIO9. This is based on the user's working bit-bang sketch, retaining cell offsets [-11, -14, -24, -14] mV and current scale 0.0215 A/count.

It adds a READ-only 160-byte BLE register snapshot for `lfp4s/`. It never writes BMS configuration, OTP, historical flags, or reset commands. `BAL`/`CONFIG` on Serial reprints configuration; `FULL`/`ZERO` retain the existing calibration behavior. The current-shunt conversion and offsets remain specific to the user's board.

See `../../lfp4s/REGISTER_PROTOCOL.md` for the packet, access map and limitations. Web tests simulate BLE; actual timing, long reads and values must also be checked on the ESP32-C3.

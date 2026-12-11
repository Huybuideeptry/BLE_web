#pragma once
#include <math.h>
#include <stdint.h>
// Coarse engineering starting curve for LFP at rest, NOT a calibrated A123
// OCV table. Plateau, temperature, hysteresis and load cause large uncertainty.
// Never use this estimate to control the BMS protection thresholds.
static constexpr uint8_t SOC_MODEL_VERSION = 1;
inline bool socNeedsVoltageSeed(bool valid, float ah, bool estimated, uint8_t model) {
  return !valid || !isfinite(ah) || ah < 0 || ah > 5 || (estimated && model < SOC_MODEL_VERSION);
}
inline float socFromRestVoltage(float mv) {
  const float volts[] = {2500,3000,3100,3200,3250,3280,3300,3320,3340,3360,3400,3500};
  const float pct[]   = {   0,   5,  10,  20,  25,  30,  40,  60,  80,  90,  99, 100};
  if (!isfinite(mv)) return NAN;
  if (mv <= volts[0]) return pct[0];
  for (unsigned i=1; i<sizeof(volts)/sizeof(volts[0]); ++i)
    if (mv <= volts[i]) return pct[i-1]+(pct[i]-pct[i-1])*(mv-volts[i-1])/(volts[i]-volts[i-1]);
  return 100;
}
inline float socSeedAh(const uint16_t cells[4]) {
  // Lowest series group limits available charge; avoids a high cell hiding a low one.
  uint16_t lowest=cells[0];
  for (unsigned i=1;i<4;++i) if(cells[i]<lowest)lowest=cells[i];
  return 5.0f * socFromRestVoltage(lowest) / 100.0f;
}

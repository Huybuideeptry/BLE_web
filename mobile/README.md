# A123 BMS Android 1.0 (test APK)

Offline Android app for the existing MoLi3206 firmware. Dashboard, read-only register view, FULL/ZERO and BLE OTA use the same packet formats as the website. No firmware change is required. This does not change SOC or add resistance measurements.

Download **A123-BMS-Android-APK** from the **Build Android APK** GitHub Actions run, unzip and install the APK. Allow installation from the app used to open the APK. Grant Nearby devices on Android 12+; on older supported Android versions allow location permission and enable location services for BLE discovery. Disconnect Chrome/the web dashboard before connecting the app.

Open **Kết nối**, choose A123-BMS / A123-4S2P-BMS. The interface is bundled and needs no network. Keep the app in the foreground; its display stays awake. Background monitoring/alerts are not implemented. OTA: choose an application .bin in Thiết lập, use the existing firmware password (12345 for v2), wait until verified and reconnect after ESP32 restarts. Do not use merged/bootloader binaries.

Build: Node 22+, JDK 21, Android SDK; `cd mobile && npm ci && npm run android:create`, then `cd android && ./gradlew assembleDebug`. The generated android/ and www/ directories are ignored; regenerate from a clean directory after changing prepare-android.mjs. Capacitor 7 requires Android 6/API 23 or later; Android System WebView must support the JavaScript features used by the dashboard.

This is a debug-signed test build, not a Play Store release. CI caches the debug keystore to preserve update compatibility while that cache remains available. If the cache is lost, the next build may require uninstalling the previous APK. Production releases need a durable privately stored release signing key. No signing keys are committed.

Automated tests verify the native adapter and existing packet/OTA logic. Hardware BLE, permissions, file picker and OTA must still be tested on a real phone and ESP32-C3.

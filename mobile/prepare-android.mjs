import {readFile,writeFile} from 'node:fs/promises';
const manifest='android/app/src/main/AndroidManifest.xml';
let s=await readFile(manifest,'utf8');
s=s.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
s=s.replace('    <!-- Permissions -->',`    <!-- BLE is used only to communicate with the user's BMS. -->
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" android:maxSdkVersion="30" />
    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" tools:targetApi="s" />
    <uses-feature android:name="android.hardware.bluetooth_le" android:required="true" />
    <!-- Permissions -->`);
await writeFile(manifest,s);
// Keep the display awake while this foreground app is open, including OTA.
await writeFile('android/app/src/main/java/vn/huy/a123bms/MainActivity.java',`package vn.huy.a123bms;
import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  }
}
`);

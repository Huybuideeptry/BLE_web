import {BleClient} from '@capacitor-community/bluetooth-le';
import {createNativeBluetooth} from './ble-adapter.mjs';
globalThis.bmsBluetooth=createNativeBluetooth(BleClient);
import('../www/app.js');

import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { decode, encode } from 'base64-arraybuffer';
import type { BleManager, Device } from 'react-native-ble-plx';

const SERVICE = '0627d3c3-8b67-4f53-8d5a-23eb6472bc01';
const STATUS = '0627d3c3-8b67-4f53-8d5a-23eb6472bc02';
const COMMAND = '0627d3c3-8b67-4f53-8d5a-23eb6472bc03';
const REPLY = '0627d3c3-8b67-4f53-8d5a-23eb6472bc04';

let manager: BleManager | undefined;
let pending = Promise.resolve();

async function bluetoothPermissions() {
  if (Platform.OS !== 'android') return;
  const permissions = Number(Platform.Version) >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const grants = await PermissionsAndroid.requestMultiple(permissions);
  if (permissions.some((permission) => grants[permission] !== PermissionsAndroid.RESULTS.GRANTED)) {
    throw new Error('Allow Bluetooth access in your phone settings to connect to the lock.');
  }
}

function readText(value: string) {
  const bytes = new Uint8Array(decode(value));
  return decodeURIComponent(Array.from(bytes, (byte) => '%' + byte.toString(16).padStart(2, '0')).join(''));
}

async function findDevice(client: BleManager, ids: string[]) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<Device>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('No matching smart lock was found over Bluetooth.')), 6000);
      void client.startDeviceScan([SERVICE], null, (error, device) => {
        if (error) reject(error);
        if (device && [device.localName, device.name].some((name) => name && ids.includes(name.trim().toLowerCase()))) {
          resolve(device);
        }
      }).catch(reject);
    });
  } finally {
    clearTimeout(timer);
    await client.stopDeviceScan().catch(() => {});
  }
}

type BluetoothLock = {
  status: { bike_id: string; state: string };
  send: (action: string, token: string, riderId?: string) => Promise<unknown>;
};

export async function requireBluetoothReady(): Promise<BleManager> {
  if (!NativeModules.BlePlx) throw new Error('Bluetooth requires the PedalPass native app.');
  await bluetoothPermissions();
  if (!manager) {
    const { BleManager } = await import('react-native-ble-plx');
    manager ??= new BleManager();
  }
  if (await manager.state() !== 'PoweredOn') throw new Error('Turn on Bluetooth to connect to the smart lock.');
  return manager;
}

export function withBluetoothLock<T>(ids: string[], useLock: (lock: BluetoothLock) => Promise<T>): Promise<T> {
  const work = pending.then(async () => {
    const manager = await requireBluetoothReady();
    const nearby = await findDevice(manager, ids);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          const device = await nearby.connect({ timeout: 8000, requestMTU: 247 });
          await device.discoverAllServicesAndCharacteristics();
          const status = await device.readCharacteristicForService(SERVICE, STATUS);
          const [bike_id, state] = status.value ? readText(status.value).split('|') : [];
          if (!bike_id || !ids.includes(bike_id.trim().toLowerCase()) || !state) {
            throw new Error('The Bluetooth lock did not match the selected bike.');
          }
          return useLock({
            status: { bike_id, state },
            async send(action, token, riderId = '') {
              const request = `${action}\t${riderId}\t${token}\n`;
              if (request.length >= 224 || /[^\x09\x0a\x20-\x7e]/.test(request)
                || /[\t\n]/.test(token + riderId)) throw new Error('Invalid lock session data.');
              for (let offset = 0; offset < request.length; offset += 20) {
                const chunk = Uint8Array.from(request.slice(offset, offset + 20), (char) => char.charCodeAt(0));
                await device.writeCharacteristicWithResponseForService(SERVICE, COMMAND, encode(chunk.buffer));
              }
              const deadline = Date.now() + 10000;
              while (Date.now() < deadline) {
                const reply = await device.readCharacteristicForService(SERVICE, REPLY);
                if (reply.value) return JSON.parse(readText(reply.value));
                await new Promise((resolve) => setTimeout(resolve, 250));
              }
              throw new Error('The smart lock did not confirm the Bluetooth command.');
            },
          });
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('The Bluetooth lock connection timed out.')), 40000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      await nearby.cancelConnection().catch(() => {});
    }
  });
  pending = work.then(() => {}, () => {});
  return work;
}

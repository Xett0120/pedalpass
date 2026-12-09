/**
 * Connects to the ESP32 through Wi-Fi or Bluetooth.
 */
import { NativeModules } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BicycleItem } from '../types';
import { withBluetoothLock } from './lockBluetooth';

export type UnlockResult =
  | { ok: true; latencyMs: number; hardware?: boolean }
  | { ok: false; reason: string };

/** `code` is the secret part start_ride checks; null for old QR codes that only contain the bike ID. */
export type BikeQr = { bikeId: string; code: string | null };
export type LockLightState = 'go' | 'stop' | 'locked';
export type LockTransport = 'Wi-Fi' | 'Bluetooth';

/**
 * Parse the text inside a bike QR code: "PEDALPASS:BP-001:<code>", printed from the admin portal's
 * QR Codes page (supabase/migrations/010_automation_and_history.sql). Regenerating a bike's QR changes the code.
 */
export function parseBikeQr(data: string): BikeQr | null {
  const raw = data.trim();
  const full = raw.match(/^PEDALPASS:(BP-\d{3}):([0-9a-f]+)$/i);
  if (full) return { bikeId: full[1].toUpperCase(), code: full[2].toLowerCase() };
  const id = raw.toUpperCase().match(/BP-\d{3}/);
  return id ? { bikeId: id[0], code: null } : null;
}

/** Discover the laptop's LAN IP from the Expo Metro bundler scriptURL (e.g. http://192.168.1.10:8081/...). */
function getBridgeCandidates(): string[] {
  const urls: string[] = [];
  const envUrl = process.env.EXPO_PUBLIC_LOCK_BRIDGE_URL;
  if (envUrl) urls.push(envUrl.replace(/\/$/, ''));

  const scriptURL: string | undefined = NativeModules?.SourceCode?.scriptURL;
  if (scriptURL) {
    const match = scriptURL.match(/^https?:\/\/([^/:]+)/i);
    if (match && match[1] && match[1] !== 'localhost' && match[1] !== '127.0.0.1') {
      urls.push(`http://${match[1]}:3001`);
    }
  }
  urls.push('http://192.168.4.1');
  urls.push('http://localhost:3001');
  return Array.from(new Set(urls));
}

type LockReply = {
  ok?: boolean;
  simulated?: boolean;
  hardware?: boolean;
  bike_id?: string;
  state?: string;
  lock_confirmed?: boolean;
  error?: string;
  message?: string;
};

async function requestLock(base: string, pathAndQuery: string, method: 'GET' | 'POST'): Promise<LockReply> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), method === 'GET' ? 4500 : 8000);
    try {
      const res = await fetch(`${base}${pathAndQuery}`, {
        method,
        signal: controller.signal,
      });
      const data: LockReply = await res.json();
      if (!res.ok || data.ok === false || data.simulated || data.hardware === false) {
        throw new Error(data.error || data.message || 'The smart lock did not confirm the request.');
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
}

function bikeLockIds(bike: BicycleItem): string[] {
  return [bike.id, bike.nodeId, ...(bike.id === 'BP-001' ? ['bike01'] : [])]
    .filter(Boolean)
    .map((id) => id.trim().toLowerCase());
}

async function withLock<T>(
  bike: BicycleItem,
  useLock: (status: LockReply, send: (action: string, token: string, riderId?: string) => Promise<LockReply>, transport: LockTransport) => Promise<T>,
  bluetoothOnly = false,
): Promise<T> {
  const ids = bikeLockIds(bike);
  const candidates = bluetoothOnly ? [] : await Promise.all(getBridgeCandidates().map(async (base) => {
    try {
      const status = await requestLock(base, '/api/status', 'GET');
      return status.bike_id && ids.includes(status.bike_id.trim().toLowerCase()) ? { base, status } : null;
    } catch {
      return null;
    }
  }));
  const wifi = candidates.find((candidate) => candidate !== null);
  if (wifi) {
    return useLock(wifi.status, (action, token, riderId) => {
      const rider = riderId ? `&student_id=${encodeURIComponent(riderId)}` : '';
      return requestLock(wifi.base, `/api/${action}?token=${encodeURIComponent(token)}${rider}`, 'POST');
    }, 'Wi-Fi');
  }
  return withBluetoothLock(ids, ({ status, send }) => useLock(status, async (...args) => {
    const data = await send(...args) as LockReply;
    if (data.ok !== true) throw new Error(data.error || 'The Bluetooth lock rejected the command.');
    return data;
  }, 'Bluetooth'));
}

const tokenKey = (rideId: string) => `pedalpass.lock.token.${rideId}`;

export async function hasLockSession(rideId: string): Promise<boolean> {
  return Boolean(await AsyncStorage.getItem(tokenKey(rideId)));
}

async function command(bike: BicycleItem, action: string, token: string, riderId?: string, bluetoothOnly = false) {
  return withLock(bike, async (status, send, transport) => {
    if (action === 'unlock' && !riderId && status.state !== 'IN_USE_TEMP_LOCKED') {
      throw new Error('The smart lock does not report a parked ride.');
    }
    const data = await send(action, token, riderId);
    if (data.ok !== true || !data.bike_id || !bikeLockIds(bike).includes(data.bike_id.trim().toLowerCase())) {
      throw new Error('The selected smart lock did not confirm the command.');
    }
    return { ...data, transport };
  }, bluetoothOnly);
}

async function rideToken(rideId: string | null) {
  const token = rideId && await AsyncStorage.getItem(tokenKey(rideId));
  if (!token) throw new Error('This device does not have the smart lock session for this ride.');
  return token;
}

/**
 * Send the unlock token (from rideService.requestUnlockToken) to the ESP32 lock.
 * Triggers: SG90 Pin retract (0 deg) -> MG996R C-Latch open (180 deg) -> SG90 Pin open-lock (90 deg) + GREEN LED (GPIO 23) + Buzzer.
 */
export async function unlockBike(bike: BicycleItem, token: string, rideId: string, riderId: string, bluetoothOnly = false): Promise<UnlockResult> {
  const started = Date.now();
  try {
    await AsyncStorage.setItem(tokenKey(rideId), token);
    const data = await command(bike, 'unlock', token, riderId, bluetoothOnly);
    if (data.state !== 'IN_USE_RIDING') throw new Error('The lock did not report the riding state.');
    return { ok: true, latencyMs: Date.now() - started, hardware: true };
  } catch (error) {
    return { ok: false, reason: (error as Error).message };
  }
}

/**
 * Mid-Ride Temporary Lock ("Park Outside Classroom"):
 * Closes MG996R C-Latch (0 deg) + engages SG90 Pin (90 deg) + turns ON YELLOW PARK LED (GPIO 22)
 * while keeping the rider's active session bound in PedalPass.
 */
export async function tempLockBike(bike: BicycleItem, rideId: string | null, bluetoothOnly = false) {
  const data = await command(bike, 'templock', await rideToken(rideId), undefined, bluetoothOnly);
  if (data.state !== 'IN_USE_TEMP_LOCKED') throw new Error('The lock did not confirm parking.');
  return data.transport;
}

/**
 * Resume Ride from Mid-Ride Temporary Lock ("On Park"):
 * Opens MG996R C-Latch (180 deg) + turns ON GREEN RIDE LED (GPIO 23) + turns OFF YELLOW LED (GPIO 22).
 */
export async function resumeRideBike(bike: BicycleItem, rideId: string | null, bluetoothOnly = false) {
  const data = await command(bike, 'unlock', await rideToken(rideId), undefined, bluetoothOnly);
  if (data.state !== 'IN_USE_RIDING') throw new Error('The lock did not confirm resuming.');
  return data.transport;
}

/** Reads the ESP32's persisted state so the mobile light stays correct after the app is reopened. */
export async function getLockStatus(bike: BicycleItem, bluetoothOnly = false): Promise<{ light: LockLightState | null; transport: LockTransport } | null> {
  return withLock(bike, async ({ state }, _send, transport) => {
    let light: LockLightState | null = null;
    if (state === 'IN_USE_RIDING') light = 'go';
    if (state === 'IN_USE_TEMP_LOCKED') light = 'stop';
    if (state === 'AVAILABLE' || state === 'RETURNED') light = 'locked';
    return { light, transport };
  }, bluetoothOnly).catch(() => null);
}

/**
 * End Ride & Lock Bicycle:
 * Commands the ESP32 to close the MG996R C-Latch (0 deg), engage the SG90 Pin (90 deg),
 * turn ON the RED LOCKED LED (GPIO 21), and confirm the lock is closed.
 */
export async function confirmLocked(bike: BicycleItem, rideId: string | null, bluetoothOnly = false): Promise<LockTransport> {
  const data = await command(bike, 'return', await rideToken(rideId), undefined, bluetoothOnly);
  if (data.lock_confirmed !== true) throw new Error('The smart lock did not confirm closure.');
  return data.transport;
}

export async function clearLockSession(rideId: string) {
  await AsyncStorage.removeItem(tokenKey(rideId));
}

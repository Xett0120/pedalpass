import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasLockSession } from './lockService';
import type { ActiveRide } from './rideService';

const key = 'pedalpass.active-ride-recovery';

export type SavedActiveRide = ActiveRide & { userId: string };

export async function saveActiveRide(ride: SavedActiveRide) {
  await AsyncStorage.setItem(key, JSON.stringify(ride));
}

export async function readActiveRide(): Promise<SavedActiveRide | null> {
  const value = await AsyncStorage.getItem(key);
  if (!value) return null;
  let ride: Partial<SavedActiveRide> | null;
  try {
    ride = JSON.parse(value);
  } catch {
    return null;
  }
  if (!ride || typeof ride.userId !== 'string' || !ride.userId ||
    typeof ride.rideId !== 'string' || !ride.rideId ||
    typeof ride.bike?.id !== 'string' || !ride.bike.id ||
    typeof ride.bike?.nodeId !== 'string' ||
    typeof ride.startedAt !== 'number' || !Number.isFinite(ride.startedAt) || ride.startedAt <= 0 ||
    typeof ride.limitMinutes !== 'number' || !Number.isFinite(ride.limitMinutes) || ride.limitMinutes <= 0) {
    return null;
  }
  return await hasLockSession(ride.rideId) ? ride as SavedActiveRide : null;
}

export async function clearActiveRide(userId: string, rideId?: string) {
  const ride = await readActiveRide();
  if (ride?.userId === userId && (!rideId || ride.rideId === rideId)) {
    await AsyncStorage.removeItem(key);
  }
}

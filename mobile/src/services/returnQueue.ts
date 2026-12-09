import AsyncStorage from '@react-native-async-storage/async-storage';
import type { InspectionResult } from '../components/InspectionSheet';

export type PendingReturn = {
  rideId: string;
  inspection: InspectionResult;
};

// The database permits only one active ride per rider.
const key = (userId: string) => `pedalpass.pending-return.${userId}`;

export async function readPendingReturn(userId: string): Promise<PendingReturn | null> {
  const value = await AsyncStorage.getItem(key(userId));
  return value ? JSON.parse(value) as PendingReturn : null;
}

export async function savePendingReturn(userId: string, pending: PendingReturn) {
  await AsyncStorage.setItem(key(userId), JSON.stringify(pending));
}

export async function clearPendingReturn(userId: string) {
  await AsyncStorage.removeItem(key(userId));
}

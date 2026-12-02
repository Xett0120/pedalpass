import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const STORAGE_KEY = '@pedalpass/ride-limit-notifications';
const CHANNEL_ID = 'ride-time-reminders';

type StoredReminders = {
  rideId: string;
  notificationIds: string[];
};

const REMAINING_MINUTES = [10, 5, 1] as const;

// Show reminders even while the rider has the app open.
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function readStoredReminders(): Promise<StoredReminders | null> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredReminders;
  } catch {
    await AsyncStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

/** Removes every pending time warning for the previously scheduled ride. */
export async function cancelRideLimitNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;
  const stored = await readStoredReminders();
  if (!stored) return;

  await Promise.all(
    stored.notificationIds.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})),
  );
  await AsyncStorage.removeItem(STORAGE_KEY);
}

/**
 * Schedules the 10-, 5-, and 1-minute warnings relative to the original ride start.
 * Re-running this after an app restart replaces the old schedule instead of duplicating it.
 */
export async function scheduleRideLimitNotifications(
  rideId: string,
  bikeId: string,
  startedAt: number,
  rideLimitMinutes: number,
): Promise<void> {
  if (Platform.OS === 'web') return;

  await cancelRideLimitNotifications();

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Ride time reminders',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [0, 250, 180, 250],
    });
  }

  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) return;

  const notificationIds: string[] = [];
  const now = Date.now();

  for (const remainingMinutes of REMAINING_MINUTES) {
    const fireAt = startedAt + (rideLimitMinutes - remainingMinutes) * 60_000;
    if (fireAt <= now + 1_000) continue;

    const minuteLabel = remainingMinutes === 1 ? '1 minute' : `${remainingMinutes} minutes`;
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: `${minuteLabel} left in your ride`,
        body:
          remainingMinutes === 1
            ? `Return and lock ${bikeId} now to stay within the ${rideLimitMinutes}-minute limit.`
            : `Please head back with ${bikeId}. Your ride limit is ${rideLimitMinutes} minutes.`,
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.HIGH,
        data: { type: 'ride_limit', rideId, bikeId, remainingMinutes },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(fireAt),
        channelId: CHANNEL_ID,
      },
    });
    notificationIds.push(id);
  }

  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ rideId, notificationIds } satisfies StoredReminders));
}

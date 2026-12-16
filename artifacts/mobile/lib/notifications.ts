import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { parseValidTime } from './clinical';
import Constants from 'expo-constants';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * Just-in-time permission: requested when the first reminder is actually
 * scheduled (Android 13+ silently drops reminders without it), never on
 * first launch. Only prompts while the OS still allows asking.
 */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web' || !Device.isDevice) return false;
  const existing = await Notifications.getPermissionsAsync().catch(() => null);
  if (!existing) return false;
  if (existing.status === 'granted') return true;
  if (!existing.canAskAgain) return false;
  const { status } = await Notifications.requestPermissionsAsync().catch(() => ({ status: 'denied' as const }));
  return status === 'granted';
}

/**
 * Last push-registration failure, for UI surfacing. A missing EAS
 * projectId used to return a silent null, so in-app caregiver alerts
 * looked configured while they could never arrive. Callers check
 * getPushRegistrationError() after a null token and warn visibly;
 * permission-denied / web / simulator are expected and stay quiet here.
 */
let lastPushRegistrationError: string | null = null;
export function getPushRegistrationError(): string | null {
  return lastPushRegistrationError;
}

/**
 * Register for Expo push (caregiver in-app alerts) and return the token,
 * or null honestly: web/simulator, permission denied, or no EAS projectId
 * configured (app.json extra.eas.projectId — set by `eas init`).
 */
export async function registerForPushNotificationsAsync(): Promise<string | null> {
  if (Platform.OS === 'web' || !Device.isDevice) return null;
  const granted = await ensureNotificationPermission();
  if (!granted) return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('alerts', {
      name: 'Caregiver alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#DC2626',
      sound: 'default',
    });
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
  }
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as any).easConfig?.projectId;
  if (!projectId) {
    lastPushRegistrationError =
      "In-app push alerts are not configured in this build (missing EAS projectId), so caregivers cannot receive in-app alerts from this phone. Email/SMS alerts still work — please tell HEEDKEA support.";
    console.warn("[notifications]", lastPushRegistrationError);
    return null;
  }
  try {
    const token = await Notifications.getExpoPushTokenAsync({ projectId });
    lastPushRegistrationError = token.data ? null : "Push token was empty; in-app caregiver alerts may not arrive on this phone.";
    if (!token.data) console.warn("[notifications]", lastPushRegistrationError);
    return token.data ?? null;
  } catch (err) {
    lastPushRegistrationError =
      "Push registration failed, so in-app caregiver alerts may not arrive on this phone. Email/SMS alerts still work.";
    console.warn("[notifications] getExpoPushTokenAsync failed:", err);
    return null;
  }
}

/** Deterministic identifier so reminders can be cancelled/rescheduled precisely. */
export const medicationReminderId = (medId: string, time: string) => `med-${medId}-${time}`;
export const checkInReminderId = (hour: number) => `checkin-${hour}`;

/** Schedules a recurring medication reminder. Invalid times (e.g. 99:99) are refused. */
export async function scheduleMedicationReminder(medId: string, medName: string, time: string) {
  if (Platform.OS === 'web') return null;
  const parsed = parseValidTime(time);
  if (!parsed) return null;
  if (!(await ensureNotificationPermission())) return null; // denied: honest no-op
  return Notifications.scheduleNotificationAsync({
    identifier: medicationReminderId(medId, time),
    content: {
      title: 'Medication Reminder',
      body: `Time to take your ${medName}.`,
      data: { medId, type: 'medication' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
      hour: parsed.hour,
      minute: parsed.minute,
      repeats: true,
    },
  });
}

/** Cancel only medication reminders (not check-ins / other notifications). */
export async function cancelMedicationReminders() {
  if (Platform.OS === 'web') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((n) => n.identifier.startsWith('med-'))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
    );
  } catch { /* best effort */ }
}

export async function cancelCheckInReminders() {
  if (Platform.OS === 'web') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((n) => n.identifier.startsWith('checkin-'))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
    );
  } catch { /* best effort */ }
}

/**
 * Check-in reminders at fixed daytime hours only — quiet hours overnight
 * (no 4-hourly buzzing at 2am). Rescheduling replaces previous check-ins.
 */
export const CHECKIN_HOURS = [8, 12, 16, 20];
export async function scheduleCheckInReminder(condition: string) {
  if (Platform.OS === 'web') return;
  if (!(await ensureNotificationPermission())) return;
  await cancelCheckInReminders();
  for (const hour of CHECKIN_HOURS) {
    await Notifications.scheduleNotificationAsync({
      identifier: checkInReminderId(hour),
      content: {
        title: 'Time for a Check-in',
        body: `How are you feeling? Log your ${condition.includes('diabetes') ? 'glucose' : 'BP'} now.`,
        data: { type: 'checkin' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
        hour,
        minute: 0,
        repeats: true,
      },
    });
  }
}

export async function cancelAllNotifications() {
  if (Platform.OS === 'web') return;
  await Notifications.cancelAllScheduledNotificationsAsync();
}

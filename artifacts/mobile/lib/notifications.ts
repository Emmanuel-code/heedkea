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
export type ReminderResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'web' | 'bad_time' | 'no_permission' | 'error'; message: string };

/** Android channel must exist before scheduling, or reminders land silent. */
export async function ensureMedicineChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('medicine', {
    name: 'Medicine reminders',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 300, 200, 300],
    sound: 'default',
    bypassDnd: false,
  }).catch(() => {});
  await Notifications.setNotificationCategoryAsync('medicine', [
    { identifier: 'taken', buttonTitle: 'I took it', options: { opensAppToForeground: false } },
    { identifier: 'snooze', buttonTitle: 'Remind me in 10 minutes', options: { opensAppToForeground: false } },
  ]).catch(() => {});
}

export async function scheduleMedicationReminder(medId: string, medName: string, time: string): Promise<ReminderResult> {
  if (Platform.OS === 'web') return { ok: false, reason: 'web', message: 'Reminders do not work in the web version.' };
  const parsed = parseValidTime(time);
  if (!parsed) return { ok: false, reason: 'bad_time', message: 'That time is not right.' };
  if (!(await ensureNotificationPermission())) {
    return { ok: false, reason: 'no_permission', message: 'Phone notifications are OFF for HEEDKEA, so medicine reminders cannot ring. Turn them on in phone Settings → Apps → HEEDKEA → Notifications.' };
  }
  try {
    await ensureMedicineChannel();
    const id = await Notifications.scheduleNotificationAsync({
      identifier: medicationReminderId(medId, time),
      content: {
        title: 'Medicine time',
        body: `Time to take your ${medName}.`,
        data: { medId, type: 'medication', time },
        categoryIdentifier: 'medicine',
        sound: 'default',
        ...(Platform.OS === 'android' ? { channelId: 'medicine' } : {}),
      } as any,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
        hour: parsed.hour,
        minute: parsed.minute,
        repeats: true,
        ...(Platform.OS === 'android' ? { channelId: 'medicine' } : {}),
      } as any,
    });
    // Verify it really landed in the OS schedule — never claim success blind.
    const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
    if (!scheduled.some((n) => n.identifier === medicationReminderId(medId, time))) {
      return { ok: false, reason: 'error', message: 'The phone did not save the reminder. Check battery settings allow HEEDKEA to run.' };
    }
    return { ok: true, id };
  } catch {
    return { ok: false, reason: 'error', message: 'The reminder could not be set on this phone.' };
  }
}

/** Snooze a dose reminder by 10 minutes (one-off). */
export async function snoozeMedicationReminder(medId: string, medName: string) {
  if (Platform.OS === 'web') return;
  await ensureMedicineChannel();
  await Notifications.scheduleNotificationAsync({
    identifier: `med-snooze-${medId}-${Date.now()}`,
    content: {
      title: 'Medicine time',
      body: `Time to take your ${medName}.`,
      data: { medId, type: 'medication' },
      categoryIdentifier: 'medicine',
      sound: 'default',
      ...(Platform.OS === 'android' ? { channelId: 'medicine' } : {}),
    } as any,
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 600,
      repeats: false,
      ...(Platform.OS === 'android' ? { channelId: 'medicine' } : {}),
    } as any,
  }).catch(() => {});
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

/** Alert ladder step 1: ask the patient. Helper dispatch for critical
 * readings stays immediate — asking never delays danger alerts. */
export async function askPatientAreYouOkay(message: string) {
  if (Platform.OS === 'web') return;
  if (!(await ensureNotificationPermission())) return;
  await ensureMedicineChannel();
  await Notifications.setNotificationCategoryAsync('are-you-okay', [
    { identifier: 'im-okay', buttonTitle: 'I am okay', options: { opensAppToForeground: true } },
    { identifier: 'need-help', buttonTitle: 'I need help', options: { opensAppToForeground: true } },
  ]).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: `are-you-okay-${Date.now()}`,
    content: {
      title: 'Are you okay?',
      body: message,
      data: { type: 'are-you-okay' },
      categoryIdentifier: 'are-you-okay',
      sound: 'default',
      ...(Platform.OS === 'android' ? { channelId: 'alerts' } : {}),
    } as any,
    trigger: null,
  }).catch(() => {});
}

/** Weekly Sunday 6pm: prompt to send helper the week summary.
 * (No server cron yet — this is an on-phone reminder, not auto-send.) */
export async function scheduleWeeklyHelperSummary() {
  if (Platform.OS === 'web') return;
  if (!(await ensureNotificationPermission())) return;
  await Notifications.scheduleNotificationAsync({
    identifier: 'weekly-helper-summary',
    content: {
      title: 'Sunday summary',
      body: 'Send your helper this week\'s summary from My Helper.',
      data: { type: 'weekly-summary' },
      sound: 'default',
      ...(Platform.OS === 'android' ? { channelId: 'alerts' } : {}),
    } as any,
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
      weekday: 1, // Sunday
      hour: 18,
      minute: 0,
      repeats: true,
      ...(Platform.OS === 'android' ? { channelId: 'alerts' } : {}),
    } as any,
  }).catch(() => {});
}

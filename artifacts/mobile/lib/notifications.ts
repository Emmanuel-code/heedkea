import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { parseValidTime } from './clinical';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function registerForPushNotificationsAsync() {
  if (Platform.OS === 'web' || !Device.isDevice) return null;
  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
  }
  return finalStatus;
}

/** Deterministic identifier so reminders can be cancelled/rescheduled precisely. */
export const medicationReminderId = (medId: string, time: string) => `med-${medId}-${time}`;
export const checkInReminderId = (hour: number) => `checkin-${hour}`;

/** Schedules a recurring medication reminder. Invalid times (e.g. 99:99) are refused. */
export async function scheduleMedicationReminder(medId: string, medName: string, time: string) {
  if (Platform.OS === 'web') return null;
  const parsed = parseValidTime(time);
  if (!parsed) return null;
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

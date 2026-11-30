import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

/**
 * Configure global notification behavior.
 */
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
 * Request notification permissions.
 */
export async function registerForPushNotificationsAsync() {
  if (Platform.OS === 'web' || !Device.isDevice) {
    return null;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  
  if (finalStatus !== 'granted') {
    return null;
  }

  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
  }

  return finalStatus;
}

/**
 * Schedules a recurring medication reminder.
 */
export async function scheduleMedicationReminder(medId: string, medName: string, time: string) {
  if (Platform.OS === 'web') return null;
  const [hours, minutes] = time.split(':').map(Number);
  
  const identifier = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Medication Reminder',
      body: `Time to take your ${medName}.`,
      data: { medId, type: 'medication' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
      hour: hours,
      minute: minutes,
      repeats: true,
    },
  });
  
  return identifier;
}

/**
 * Schedules a periodic check-in reminder.
 */
export async function scheduleCheckInReminder(condition: string) {
  if (Platform.OS === 'web') return;
  // Example: Schedule a check-in for 4 hours from now
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Time for a Check-in',
      body: `How are you feeling? Log your ${condition.includes('diabetes') ? 'glucose' : 'BP'} now.`,
      data: { type: 'checkin' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 4 * 3600,
      repeats: true,
    },
  });
}

/**
 * Cancel all scheduled notifications.
 */
export async function cancelAllNotifications() {
  if (Platform.OS === 'web') return;
  await Notifications.cancelAllScheduledNotificationsAsync();
}

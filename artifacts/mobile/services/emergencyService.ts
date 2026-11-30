import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';

export interface EmergencyContact {
  name: string;
  phone: string;
  email?: string;
}

export interface SOSResult {
  locationShared: boolean;
  contactsNotified: number;
  ttsPlayed: boolean;
  locationAddress?: string;
  serverDispatched?: boolean;
}

/**
 * Feature 3: Get the user's current GPS location as a readable address.
 */
export async function getCurrentLocationAddress(): Promise<{ coords: Location.LocationObjectCoords | null; address: string }> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      return { coords: null, address: 'Location permission denied' };
    }
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    const [geo] = await Location.reverseGeocodeAsync(loc.coords);
    const address = geo
      ? `${geo.street ?? ''} ${geo.name ?? ''}, ${geo.city ?? ''}, ${geo.region ?? ''}`.trim().replace(/^,|,$/g, '')
      : `Lat: ${loc.coords.latitude.toFixed(4)}, Lon: ${loc.coords.longitude.toFixed(4)}`;
    return { coords: loc.coords, address };
  } catch (err) {
    console.error('Location error:', err);
    return { coords: null, address: 'Unable to get location' };
  }
}

/**
 * Feature 3: Speaks the emergency script aloud via device TTS.
 */
export function speakEmergencyScript(script: string): void {
  Speech.stop();
  Speech.speak(script, {
    language: 'en-US',
    pitch: 1.0,
    rate: 0.85,
  });
}

export function stopSpeaking(): void {
  Speech.stop();
}

/**
 * Handles emergency broadcasts.
 * 1. Attempts autonomous server-side dispatch (Twilio SMS / Resend Email / incident logging).
 * 2. Falls back to device Linking (WhatsApp / SMS) if server is unreachable or device is offline.
 */
export async function broadcastEmergencyAlert(
  patientName: string,
  contacts: EmergencyContact[],
  message: string,
  readingValue: string,
  locationAddress?: string
): Promise<SOSResult> {
  const timestamp = new Date().toLocaleTimeString();
  const locationLine = locationAddress
    ? `\n📍 Last known location: ${locationAddress}`
    : '';

  // ── Step 1: Autonomous Server Dispatch ──────────────────────────────────────
  const serverUrl = process.env.EXPO_PUBLIC_API_URL;
  if (serverUrl) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(`${serverUrl}/api/notify/emergency`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientName,
          contacts,
          message,
          readingValue,
          locationAddress,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        return {
          locationShared: !!locationAddress,
          contactsNotified: data.contactsNotified || contacts.length,
          ttsPlayed: false,
          locationAddress,
          serverDispatched: true,
        };
      }
    } catch (e) {
      console.warn("[EmergencyService] Cloud dispatch unreachable, falling back to device OS intent:", e);
    }
  }

  // ── Step 2: Device-Level Fallback (Direct OS intent) ────────────────────────
  let contactsNotified = 0;

  for (const contact of contacts) {
    const fullMessage = `🚨 EMERGENCY ALERT from HEEDKEA\n\nHello ${contact.name},\nThis is an automated alert for your patient, ${patientName}.\n\nA critical health event was detected at ${timestamp}.\n\nReading: ${readingValue}\nNote: ${message}${locationLine}\n\nPlease contact ${patientName} immediately or call emergency services (911 / 999 / 112).`;

    const whatsappUrl = `whatsapp://send?phone=${contact.phone}&text=${encodeURIComponent(fullMessage)}`;
    const smsUrl = Platform.OS === 'ios'
      ? `sms:${contact.phone}&body=${encodeURIComponent(fullMessage)}`
      : `sms:${contact.phone}?body=${encodeURIComponent(fullMessage)}`;

    try {
      const canWhatsApp = await Linking.canOpenURL(whatsappUrl);
      if (canWhatsApp) {
        await Linking.openURL(whatsappUrl);
      } else {
        await Linking.openURL(smsUrl);
      }
      contactsNotified++;
    } catch (err) {
      console.error(`Failed to notify ${contact.name}:`, err);
    }
  }

  return {
    locationShared: !!locationAddress,
    contactsNotified,
    ttsPlayed: false,
    locationAddress,
    serverDispatched: false,
  };
}

/**
 * Generates a pre-recorded call script for TTS playback.
 * Bystanders can hear this to understand the emergency.
 */
export function getEmergencyCallScript(patientName: string, readingValue: string, condition?: string) {
  const conditionNote = condition
    ? `This patient has ${condition.replace('_', ' ')}.`
    : 'This patient has a chronic health condition.';
  return `EMERGENCY MEDICAL ALERT. This is an automated message from the HEEDKEA Plus health app. The patient is ${patientName}. ${conditionNote} A critical vital reading has been detected: ${readingValue}. Please call emergency services immediately. If you are a bystander, do not leave this person alone. Call 9-1-1 or your local emergency number now. This message will repeat.`;
}

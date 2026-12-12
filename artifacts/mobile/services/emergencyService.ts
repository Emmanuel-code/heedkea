import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { generateId } from '@/lib/clinical';
import { supabase } from '@/lib/supabase';

/** Ghana emergency number. Used everywhere in this app. */
export const EMERGENCY_NUMBER = '112';

export interface EmergencyContact {
  name: string;
  phone: string;
  email?: string;
}

export type EmergencyStatus =
  | 'server_dispatched'   // server confirmed it sent to N contacts
  | 'compose_opened'      // a WhatsApp/SMS compose screen was opened — NOT sent yet
  | 'no_contacts'         // nobody to alert
  | 'cooldown'            // identical alert already attempted recently (deduped)
  | 'failed';

export interface SOSResult {
  status: EmergencyStatus;
  /** Only contacts the server confirmed delivery to. Compose screens never count. */
  contactsNotified: number;
  /** Compose screens opened for the user to press Send themselves. */
  composeOpened: number;
  locationShared: boolean;
  ttsPlayed: boolean;
  locationAddress?: string;
  serverDispatched: boolean;
  incidentId: string;
  /** Honest, user-facing summary of what actually happened. */
  message: string;
}

export interface EmergencyIncident {
  id: string;
  timestamp: number;
  status: EmergencyStatus;
  readingValue: string;
  message: string;
  contactsNotified: number;
  composeOpened: number;
  locationAddress?: string;
}

const INCIDENTS_KEY = 'emergencyIncidents';
const COOLDOWN_MS = 10 * 60 * 1000;
let lastAttempt: { key: string; at: number } | null = null;

export async function persistIncident(incident: EmergencyIncident): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(INCIDENTS_KEY);
    let list: EmergencyIncident[] = [];
    try { list = raw ? JSON.parse(raw) : []; } catch { list = []; }
    if (!Array.isArray(list)) list = [];
    list.unshift(incident);
    await AsyncStorage.setItem(INCIDENTS_KEY, JSON.stringify(list.slice(0, 50)));
  } catch { /* incident persistence is best-effort, never blocks the alert */ }
}

export async function getCurrentLocationAddress(): Promise<{ coords: Location.LocationObjectCoords | null; address: string }> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return { coords: null, address: 'Location permission denied' };
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    const [geo] = await Location.reverseGeocodeAsync(loc.coords);
    const address = geo
      ? `${geo.street ?? ''} ${geo.name ?? ''}, ${geo.city ?? ''}, ${geo.region ?? ''}`.trim().replace(/^,|,$/g, '')
      : `Lat: ${loc.coords.latitude.toFixed(4)}, Lon: ${loc.coords.longitude.toFixed(4)}`;
    return { coords: loc.coords, address };
  } catch {
    return { coords: null, address: 'Unable to get location' };
  }
}

export function speakEmergencyScript(script: string): void {
  Speech.stop();
  Speech.speak(script, { language: 'en-US', pitch: 1.0, rate: 0.85 });
}
export function stopSpeaking(): void { Speech.stop(); }

export function describeEmergencyResult(result: SOSResult): string {
  return result.message;
}

/**
 * Emergency broadcast with honest status reporting.
 * 1. Server dispatch — counted only when the server confirms a number sent.
 * 2. Fallback opens ONE WhatsApp/SMS compose screen for the first contact;
 *    that is NOT a sent message and is never reported as "notified".
 * Identical alerts within 10 minutes are deduped unless `force` is set
 * (manual SOS after its confirm countdown).
 */
export async function broadcastEmergencyAlert(
  patientName: string,
  contacts: EmergencyContact[],
  message: string,
  readingValue: string,
  locationAddress?: string,
  options?: { force?: boolean }
): Promise<SOSResult> {
  const incidentId = generateId();
  const usable = (contacts ?? []).filter((c) => c && (c.phone?.trim() || c.email?.trim()));
  const finish = async (partial: Omit<SOSResult, 'incidentId' | 'ttsPlayed'>): Promise<SOSResult> => {
    const result: SOSResult = { ...partial, incidentId, ttsPlayed: false };
    await persistIncident({
      id: incidentId, timestamp: Date.now(), status: result.status,
      readingValue, message, contactsNotified: result.contactsNotified,
      composeOpened: result.composeOpened, locationAddress,
    });
    return result;
  };

  if (!usable.length) {
    return finish({
      status: 'no_contacts', contactsNotified: 0, composeOpened: 0,
      locationShared: false, serverDispatched: false, locationAddress,
      message: `No emergency contacts are set up, so nobody was alerted. Call ${EMERGENCY_NUMBER} now if this is an emergency, and add a caregiver in the app.`,
    });
  }

  const dedupeKey = `${readingValue}|${message}|${usable.map((c) => c.phone || c.email).join(',')}`;
  if (!options?.force && lastAttempt && lastAttempt.key === dedupeKey && Date.now() - lastAttempt.at < COOLDOWN_MS) {
    return finish({
      status: 'cooldown', contactsNotified: 0, composeOpened: 0,
      locationShared: !!locationAddress, serverDispatched: false, locationAddress,
      message: 'An identical emergency alert was already attempted in the last 10 minutes, so it was not sent again. Call 112 if you still need help.',
    });
  }
  lastAttempt = { key: dedupeKey, at: Date.now() };

  const locationLine = locationAddress ? `\nLast known location: ${locationAddress}` : '';
  const timestamp = new Date().toLocaleString();

  // Step 1: server dispatch (only counts with a confirmed number)
  const serverUrl = process.env.EXPO_PUBLIC_API_URL;
  if (serverUrl) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const { data: sessionData } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      const token = sessionData.session?.access_token;
      const res = await fetch(`${serverUrl}/api/notify/emergency`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ patientName, contacts: usable, message, readingValue, locationAddress }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const confirmed = typeof data?.contactsNotified === 'number' ? data.contactsNotified : 0;
        if (confirmed > 0) {
          return finish({
            status: 'server_dispatched', contactsNotified: confirmed, composeOpened: 0,
            locationShared: !!locationAddress, serverDispatched: true, locationAddress,
            message: `Emergency alert sent by the server to ${confirmed} contact${confirmed === 1 ? '' : 's'}. If nobody responds, call ${EMERGENCY_NUMBER}.`,
          });
        }
        // Server accepted but confirmed nobody — fall through to compose, honestly.
      }
    } catch {
      // fall through to device compose
    }
  }

  // Step 2: open ONE compose screen (first reachable contact). Not a send.
  const contact = usable.find((c) => c.phone?.trim());
  if (!contact) {
    return finish({
      status: 'failed', contactsNotified: 0, composeOpened: 0,
      locationShared: false, serverDispatched: false, locationAddress,
      message: `Your contacts have no phone number, so no message could be prepared. Call ${EMERGENCY_NUMBER} now if this is an emergency.`,
    });
  }
  const fullMessage = `EMERGENCY ALERT from HEEDKEA\n\nHello ${contact.name},\nThis is an alert for ${patientName}.\n\nA critical health event was detected at ${timestamp}.\n\nReading: ${readingValue}\nNote: ${message}${locationLine}\n\nPlease contact ${patientName} immediately or call emergency services on ${EMERGENCY_NUMBER}.`;
  const digits = contact.phone.replace(/[^\d+]/g, '');
  const whatsappUrl = `whatsapp://send?phone=${digits.replace('+', '')}&text=${encodeURIComponent(fullMessage)}`;
  const smsUrl = Platform.OS === 'ios'
    ? `sms:${digits}&body=${encodeURIComponent(fullMessage)}`
    : `sms:${digits}?body=${encodeURIComponent(fullMessage)}`;
  try {
    const canWhatsApp = await Linking.canOpenURL(whatsappUrl).catch(() => false);
    await Linking.openURL(canWhatsApp ? whatsappUrl : smsUrl);
    const others = usable.length - 1;
    return finish({
      status: 'compose_opened', contactsNotified: 0, composeOpened: 1,
      locationShared: !!locationAddress, serverDispatched: false, locationAddress,
      message: `A message to ${contact.name} was prepared but NOT sent — press Send in ${canWhatsApp ? 'WhatsApp' : 'Messages'} to deliver it.${others > 0 ? ` Your other ${others} contact${others === 1 ? ' was' : 's were'} not contacted.` : ''} Call ${EMERGENCY_NUMBER} for emergency services.`,
    });
  } catch {
    return finish({
      status: 'failed', contactsNotified: 0, composeOpened: 0,
      locationShared: false, serverDispatched: false, locationAddress,
      message: `Could not open a messaging app, so nobody was alerted. Call ${EMERGENCY_NUMBER} now.`,
    });
  }
}

export function getEmergencyCallScript(patientName: string, readingValue: string, condition?: string) {
  const conditionNote = condition
    ? `This patient has ${condition.replace(/_/g, ' ')}.`
    : 'This patient has a chronic health condition.';
  return `EMERGENCY MEDICAL ALERT. This is a message from the HEEDKEA health app. The patient is ${patientName}. ${conditionNote} A critical vital reading has been detected: ${readingValue}. Please call emergency services on 1-1-2 immediately. If you are a bystander, do not leave this person alone. Call 1-1-2 now. This message will repeat.`;
}

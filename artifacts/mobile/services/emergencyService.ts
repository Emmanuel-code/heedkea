import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { generateId } from '@/lib/clinical';
import { supabase } from '@/lib/supabase';
import { normalizePhoneForSms, normalizePhoneForWhatsApp } from '@/lib/phone';
import { summarizeChannelStatus, summarizePartialDelivery } from '@/lib/caregiverAlertStatus';

/** Ghana emergency number. Used everywhere in this app. */
/** Fallback only. The user's country number (lib/emergencyNumber.ts,
 * via AppContext) is passed in BroadcastOptions.emergencyNumber and
 * used in every message; this constant is for callers that do not
 * know the country yet. */
export const EMERGENCY_NUMBER = '112';
/** Server accepts at most 5 contacts per dispatch; slice client-side. */
export const MAX_SERVER_CONTACTS = 5;
/** Server sends in parallel; give it generous time before giving up. */
export const DISPATCH_TIMEOUT_MS = 45_000;
const DEDUPE_WINDOW_MS = 10 * 60 * 1000;
const DEDUPE_KEY = 'emergencyDispatchDedupeV1';
const INCIDENTS_KEY = 'emergencyIncidents';

export interface EmergencyContact {
  name: string;
  phone: string;
  email?: string;
}

export type EmergencyStatus =
  | 'server_dispatched'   // server confirmed it sent to N contacts
  | 'compose_opened'      // a WhatsApp/SMS compose screen was opened — NOT sent yet
  | 'unknown'             // request timed out — it may or may not have sent
  | 'no_contacts'         // nobody to alert
  | 'cooldown'            // same event already dispatched successfully (deduped)
  | 'failed';

export interface SOSResult {
  status: EmergencyStatus;
  /** Only contacts the server confirmed delivery to. Compose screens never count. */
  contactsNotified: number;
  /** Compose screens opened for the user to press Send themselves. */
  composeOpened: number;
  /** Caregivers the dispatch attempted (server cap applied). */
  contactsAttempted?: number;
  /** True when some attempted caregivers/channels were not confirmed. */
  partialDelivery?: boolean;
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

export async function persistIncident(incident: EmergencyIncident): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(INCIDENTS_KEY);
    let list: EmergencyIncident[] = [];
    try { list = raw ? JSON.parse(raw) : []; } catch {
      // Preserve the corrupt blob instead of overwriting it below.
      if (raw) await AsyncStorage.setItem(`${INCIDENTS_KEY}_corrupt_backup`, raw).catch(() => {});
      list = [];
    }
    if (!Array.isArray(list)) list = [];
    list.unshift(incident);
    await AsyncStorage.setItem(INCIDENTS_KEY, JSON.stringify(list.slice(0, 50)));
  } catch { /* incident persistence is best-effort, never blocks the alert */ }
}

/**
 * Location without blocking the emergency: never prompts for permission
 * mid-SOS (only uses an existing grant), 5s timeout, falls back to the
 * last-known position labelled with its timestamp.
 */
export async function getCurrentLocationAddress(): Promise<{ coords: Location.LocationObjectCoords | null; address: string }> {
  const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
    Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
  try {
    // Never prompt mid-emergency: a permission dialog blocks the SOS.
    // Only an already-granted permission is used; otherwise the alert
    // sends immediately without location.
    const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
    if (!perm || perm.status !== 'granted') {
      return { coords: null, address: 'Location not shared (permission not granted)' };
    }
    let loc = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 5000);
    let staleNote = '';
    if (!loc) {
      loc = await withTimeout(Location.getLastKnownPositionAsync(), 2000);
      if (loc) staleNote = ` (last known at ${new Date(loc.timestamp).toLocaleTimeString()})`;
    }
    if (!loc) return { coords: null, address: 'Location unavailable' };
    const geo = await withTimeout(Location.reverseGeocodeAsync(loc.coords), 3000);
    const g = geo?.[0];
    const address = g
      ? `${g.street ?? ''} ${g.name ?? ''}, ${g.city ?? ''}, ${g.region ?? ''}`.trim().replace(/^,|,$/g, '')
      : `Lat: ${loc.coords.latitude.toFixed(4)}, Lon: ${loc.coords.longitude.toFixed(4)}`;
    return { coords: loc.coords, address: address + staleNote };
  } catch {
    return { coords: null, address: 'Location unavailable' };
  }
}

export function speakEmergencyScript(script: string): void {
  Speech.stop();
  Speech.speak(script, { language: 'en-US', pitch: 1.0, rate: 0.85 });
}
export function stopSpeaking(): void { Speech.stop(); }
export function describeEmergencyResult(result: SOSResult): string { return result.message; }

/* ---------------- Persisted, success-armed dedupe ----------------
 * Keyed on the EVENT (reading id / symptom id / explicit eventKey), not on
 * message text — the critical-log auto-dispatch, the modal "Trigger SOS"
 * and the safety-check escalation for the same reading are one event and
 * dispatch once. The dedupe is armed only AFTER the server actually
 * confirmed sending to at least one contact. A compose screen opened is
 * NOT sent (the user may never press Send), so it never arms the dedupe
 * and a retry stays allowed; failed/unknown likewise stay retryable.
 * Persisted so killing the app cannot re-fire a confirmed dispatch. */
interface DedupeRecord { at: number; status: EmergencyStatus; message: string; contactsNotified: number }

async function readDedupe(): Promise<Record<string, DedupeRecord>> {
  try {
    const raw = await AsyncStorage.getItem(DEDUPE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    const raw = await AsyncStorage.getItem(DEDUPE_KEY).catch(() => null);
    if (raw) await AsyncStorage.setItem(`${DEDUPE_KEY}_corrupt_backup`, raw).catch(() => {});
    return {};
  }
}

async function armDedupe(eventKey: string, record: DedupeRecord): Promise<void> {
  try {
    const all = await readDedupe();
    const cutoff = Date.now() - DEDUPE_WINDOW_MS;
    for (const k of Object.keys(all)) if (all[k].at < cutoff) delete all[k];
    all[eventKey] = record;
    await AsyncStorage.setItem(DEDUPE_KEY, JSON.stringify(all));
  } catch { /* best effort */ }
}

export interface BroadcastOptions {
  /** Manual SOS after its confirm countdown always attempts. */
  force?: boolean;
  /** Stable id of the triggering event (reading/symptom id). */
  eventKey?: string;
  /** Country emergency number to quote in messages (default 112). */
  emergencyNumber?: string;
}

/**
 * THE single emergency dispatch path. Every critical reading, red-flag
 * symptom, caregiver notify and SOS goes through here — nothing else sends.
 *
 * 1. With an account (JWT): server dispatch, contacts sliced to the server
 *    cap of 5. Counted only when the server confirms a number sent.
 *    A timeout is reported as UNKNOWN (may have sent), never "not sent".
 * 2. Local mode (no JWT) or server failure: opens ONE WhatsApp/SMS/email
 *    compose screen to the first reachable caregiver, with plain copy that
 *    automatic alerts need an account, the message is NOT sent until the
 *    user presses Send, and any other caregivers were not contacted.
 */
const inFlight = new Map<string, Promise<SOSResult>>();

export function broadcastEmergencyAlert(
  patientName: string,
  contacts: EmergencyContact[],
  message: string,
  readingValue: string,
  locationAddress?: string,
  options?: BroadcastOptions
): Promise<SOSResult> {
  // Concurrent calls for the same event (auto-dispatch + modal SOS racing
  // before the first finishes) share ONE dispatch.
  const eventKey = options?.eventKey;
  // force bypasses the persisted dedupe, never the in-flight guard:
  // a double-tap SOS must not dispatch twice concurrently.
  if (eventKey) {
    const existing = inFlight.get(eventKey);
    if (existing) return existing;
    const promise = broadcastEmergencyAlertInner(patientName, contacts, message, readingValue, locationAddress, options)
      .finally(() => { inFlight.delete(eventKey); });
    inFlight.set(eventKey, promise);
    return promise;
  }
  return broadcastEmergencyAlertInner(patientName, contacts, message, readingValue, locationAddress, options);
}

async function broadcastEmergencyAlertInner(
  patientName: string,
  contacts: EmergencyContact[],
  message: string,
  readingValue: string,
  locationAddress?: string,
  options?: BroadcastOptions
): Promise<SOSResult> {
  const incidentId = generateId();
  const usable = (contacts ?? []).filter((c) => c && (c.phone?.trim() || c.email?.trim()));
  const eventKey = options?.eventKey
    ?? `event:${readingValue}:${Math.floor(Date.now() / DEDUPE_WINDOW_MS)}`;
  const emergencyNumber = options?.emergencyNumber?.trim() || EMERGENCY_NUMBER;

  const finish = async (partial: Omit<SOSResult, 'incidentId' | 'ttsPlayed'>): Promise<SOSResult> => {
    const result: SOSResult = { ...partial, incidentId, ttsPlayed: false };
    await persistIncident({
      id: incidentId, timestamp: Date.now(), status: result.status,
      readingValue, message, contactsNotified: result.contactsNotified,
      composeOpened: result.composeOpened, locationAddress,
    });
    if (result.status === 'server_dispatched' && result.contactsNotified > 0) {
      await armDedupe(eventKey, {
        at: Date.now(), status: result.status,
        message: result.message, contactsNotified: result.contactsNotified,
      });
    }
    return result;
  };

  if (!usable.length) {
    return finish({
      status: 'no_contacts', contactsNotified: 0, composeOpened: 0,
      locationShared: false, serverDispatched: false, locationAddress,
      message: `No emergency contacts are set up, so nobody was alerted. Call ${emergencyNumber} now if this is an emergency, and add a caregiver in the app.`,
    });
  }

  if (!options?.force) {
    const prior = (await readDedupe())[eventKey];
    if (prior && Date.now() - prior.at < DEDUPE_WINDOW_MS) {
      return finish({
        status: 'cooldown', contactsNotified: prior.contactsNotified, composeOpened: 0,
        locationShared: !!locationAddress, serverDispatched: prior.status === 'server_dispatched',
        locationAddress,
        message: `Your caregivers were already alerted for this reading, so it was not sent again. ${prior.message}`,
      });
    }
  }

  const locationLine = locationAddress ? `\nLast known location: ${locationAddress}` : '';
  const timestamp = new Date().toLocaleString();
  const serverContacts = usable.slice(0, MAX_SERVER_CONTACTS);
  const overCap = usable.length - serverContacts.length;
  const overCapNote = overCap > 0
    ? ` Only the first ${MAX_SERVER_CONTACTS} caregivers can be alerted automatically — your other ${overCap} contact${overCap === 1 ? ' was' : 's were'} not contacted.`
    : '';

  // Step 1: server dispatch — only with an account. Local-mode users are
  // never silently dropped: they go straight to the compose fallback.
  const serverUrl = process.env.EXPO_PUBLIC_API_URL;
  const { data: sessionData } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  const token = sessionData.session?.access_token;
  let serverFailureNote = '';

  if (serverUrl && token) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), DISPATCH_TIMEOUT_MS);
    try {
      const res = await fetch(`${serverUrl.replace(/\/$/, '')}/api/notify/emergency`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ patientName, contacts: serverContacts, message, readingValue, locationAddress }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const confirmed = typeof data?.contactsNotified === 'number' ? data.contactsNotified : 0;
        if (confirmed > 0) {
          const partialNote = summarizePartialDelivery(data?.results, confirmed, serverContacts.length);
          return finish({
            status: 'server_dispatched', contactsNotified: confirmed, composeOpened: 0,
            contactsAttempted: serverContacts.length,
            partialDelivery: partialNote.length > 0 || overCap > 0,
            locationShared: !!locationAddress, serverDispatched: true, locationAddress,
            message: `Emergency alert sent by the server to ${confirmed} contact${confirmed === 1 ? '' : 's'}${summarizeChannelStatus(data?.results)}.${partialNote}${overCapNote} Sent does not prove they saw it — if nobody responds, call ${emergencyNumber}.`,
          });
        }
        serverFailureNote = 'The server could not confirm delivery to any caregiver. ';
      } else {
        serverFailureNote = 'Automatic alerting failed on the server. ';
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err?.name === 'AbortError') {
        // The server may still be sending. Never claim NOT sent.
        return finish({
          status: 'unknown', contactsNotified: 0, composeOpened: 0,
          locationShared: !!locationAddress, serverDispatched: false, locationAddress,
          message: `We could not confirm whether the emergency alert was sent — it may still have reached your caregivers. If nobody responds within a few minutes, message them yourself or call ${emergencyNumber}.`,
        });
      }
      serverFailureNote = 'Automatic alerting could not reach the server. ';
    }
  }

  // Step 2: compose fallback (local mode, or server could not confirm).
  const localModeNote = !token
    ? 'Automatic caregiver alerts need a HEEDKEA account — without one, HEEDKEA cannot send messages for you. '
    : serverFailureNote;
  const contact = usable.find((c) => c.phone?.trim()) ?? usable[0];
  const others = usable.filter((c) => c !== contact);
  const othersNote = others.length
    ? ` Your other caregiver${others.length === 1 ? '' : 's'} (${others.map((c) => c.name).join(', ')}) ${others.length === 1 ? 'was' : 'were'} not contacted — message ${others.length === 1 ? 'them' : 'each of them'} too.`
    : '';
  const fullMessage = `EMERGENCY ALERT from HEEDKEA\n\nHello ${contact.name},\nThis is an alert for ${patientName}.\n\nA critical health event was detected at ${timestamp}.\n\nReading: ${readingValue}\nNote: ${message}${locationLine}\n\nPlease contact ${patientName} immediately or call emergency services on ${emergencyNumber}.`;

  try {
    let channel = 'Messages';
    if (contact.phone?.trim()) {
      const whatsappNumber = normalizePhoneForWhatsApp(contact.phone);
      const smsNumber = normalizePhoneForSms(contact.phone);
      const whatsappUrl = `whatsapp://send?phone=${whatsappNumber}&text=${encodeURIComponent(fullMessage)}`;
      const smsUrl = Platform.OS === 'ios'
        ? `sms:${smsNumber}&body=${encodeURIComponent(fullMessage)}`
        : `sms:${smsNumber}?body=${encodeURIComponent(fullMessage)}`;
      const canWhatsApp = whatsappNumber
        ? await Linking.canOpenURL(whatsappUrl).catch(() => false)
        : false;
      channel = canWhatsApp ? 'WhatsApp' : 'Messages';
      await Linking.openURL(canWhatsApp ? whatsappUrl : smsUrl);
    } else if (contact.email?.trim()) {
      channel = 'your email app';
      await Linking.openURL(
        `mailto:${contact.email.trim()}?subject=${encodeURIComponent(`EMERGENCY ALERT for ${patientName}`)}&body=${encodeURIComponent(fullMessage)}`
      );
    } else {
      throw new Error('no reachable contact');
    }
    return finish({
      status: 'compose_opened', contactsNotified: 0, composeOpened: 1,
      locationShared: !!locationAddress, serverDispatched: false, locationAddress,
      message: `${localModeNote}A message to ${contact.name} was prepared in ${channel} but NOT sent — press Send there to deliver it.${othersNote} Call ${emergencyNumber} for emergency services.`,
    });
  } catch {
    return finish({
      status: 'failed', contactsNotified: 0, composeOpened: 0,
      locationShared: false, serverDispatched: false, locationAddress,
      message: `${localModeNote}Could not open a messaging app, so nobody was alerted. Call ${emergencyNumber} now, and contact ${contact.name} yourself.`,
    });
  }
}

export function getEmergencyCallScript(patientName: string, readingValue: string, condition?: string, emergencyNumber: string = EMERGENCY_NUMBER) {
  const conditionNote = condition
    ? `This patient has ${condition.replace(/_/g, ' ')}.`
    : 'This patient has a chronic health condition.';
  return `EMERGENCY MEDICAL ALERT. This is a message from the HEEDKEA health app. The patient is ${patientName}. ${conditionNote} A critical vital reading has been detected: ${readingValue}. Please call emergency services on ${emergencyNumber.split("").join("-")} immediately. If you are a bystander, do not leave this person alone. Call ${emergencyNumber.split("").join("-")} now. This message will repeat.`;
}

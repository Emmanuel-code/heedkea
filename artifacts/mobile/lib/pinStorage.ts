import AsyncStorage from "@react-native-async-storage/async-storage";
import { deletePIN, getPIN, savePIN } from "./secureStorage";

/**
 * Verified PIN storage.
 *
 * lib/secureStorage.savePIN swallows SecureStore errors, which used to mean:
 * user sets a PIN, nothing is actually stored, profile.pinEnabled=true, and
 * the next cold start fails closed forever (permanent lockout). Here every
 * save is read back and verified; if SecureStore did not persist, we fall
 * back to AsyncStorage (the value is a salted hash, never the PIN) and tell
 * the caller so the user sees a warning instead of a silent lockout.
 *
 * The PIN is per-device by design: it is never synced. On a new phone the
 * user sets a NEW PIN; the old phone's PIN cannot lock them out.
 */
const FALLBACK_KEY = "heedkea_user_pin_fallback_hash";

export interface PinSaveResult {
  ok: boolean;
  /** True when SecureStore failed and the hash lives in AsyncStorage. */
  usedFallback: boolean;
  message?: string;
}

export async function savePinVerified(hashedPin: string): Promise<PinSaveResult> {
  if (!/^v[23]\$/.test(hashedPin)) {
    // Never a plaintext fallback: if it is not a salted hash, store nothing.
    return {
      ok: false,
      usedFallback: false,
      message: "Your PIN could not be saved securely on this device, so no PIN lock was turned on. Please try again.",
    };
  }
  await savePIN(hashedPin).catch(() => {});
  const readBack = await getPIN().catch(() => null);
  if (readBack === hashedPin) {
    await AsyncStorage.removeItem(FALLBACK_KEY).catch(() => {});
    return { ok: true, usedFallback: false };
  }
  try {
    await AsyncStorage.setItem(FALLBACK_KEY, hashedPin);
    const fallbackRead = await AsyncStorage.getItem(FALLBACK_KEY);
    if (fallbackRead === hashedPin) {
      return {
        ok: true,
        usedFallback: true,
        message:
          "Your PIN was set, but this phone's secure storage did not accept it, so it is stored less securely on this device. It still locks the app.",
      };
    }
  } catch { /* fall through */ }
  return {
    ok: false,
    usedFallback: false,
    message: "Your PIN could not be saved on this device, so no PIN lock was turned on. Please try again.",
  };
}

/** Stored PIN hash from SecureStore, or the verified fallback. */
export async function getStoredPin(): Promise<string | null> {
  const secure = await getPIN().catch(() => null);
  if (secure) return secure;
  return AsyncStorage.getItem(FALLBACK_KEY).catch(() => null);
}

export async function deleteStoredPin(): Promise<void> {
  await deletePIN().catch(() => {});
  await AsyncStorage.removeItem(FALLBACK_KEY).catch(() => {});
}

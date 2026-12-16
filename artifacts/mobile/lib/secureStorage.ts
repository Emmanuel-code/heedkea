import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const PIN_KEY = 'heedkea_user_pin';
const API_KEY_SECURE_KEY = 'heedkea_api_key';

export async function savePIN(pin: string): Promise<void> {
  // Only a salted hash may ever be stored — refuse plaintext outright so no
  // caller/fallback can persist the PIN itself (audit: plaintext PIN).
  if (!/^v[23]\$/.test(pin)) {
    throw new Error('Refusing to store a PIN that is not a salted hash.');
  }
  try {
    if (Platform.OS === 'web') {
      // Web has no SecureStore; AsyncStorage there is plain localStorage.
      // Throw so lib/pinStorage takes its verified fallback AND warns the
      // user it is stored less securely, instead of claiming secure storage.
      throw new Error('SecureStore unavailable on web');
    } else {
      await SecureStore.setItemAsync(PIN_KEY, pin);
    }
  } catch (error) {
    // Never swallow: callers (lib/pinStorage) verify + fall back, and a
    // silent failure here used to mean permanent lockout.
    console.error('Error saving PIN:', error);
    throw error;
  }
}

export async function getPIN(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return await AsyncStorage.getItem(PIN_KEY);
    } else {
      return await SecureStore.getItemAsync(PIN_KEY);
    }
  } catch (error) {
    console.error('Error reading PIN:', error);
    return null;
  }
}

export async function deletePIN(): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      await AsyncStorage.removeItem(PIN_KEY);
    } else {
      await SecureStore.deleteItemAsync(PIN_KEY);
    }
  } catch (error) {
    console.error('Error deleting PIN:', error);
  }
}

// Generic secure storage helpers (used for API key, etc.)
export async function saveSecure(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      // Not secure storage on web (plain localStorage) — say so in logs.
      console.warn(`[secureStorage] web fallback: "${key}" stored in AsyncStorage, not secure storage.`);
      await AsyncStorage.setItem(`heedkea_secure_${key}`, value);
    } else {
      await SecureStore.setItemAsync(`heedkea_secure_${key}`, value);
    }
  } catch (error) {
    console.error(`Error saving secure value for key "${key}":`, error);
  }
}

export async function getSecure(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return await AsyncStorage.getItem(`heedkea_secure_${key}`);
    } else {
      return await SecureStore.getItemAsync(`heedkea_secure_${key}`);
    }
  } catch (error) {
    console.error(`Error reading secure value for key "${key}":`, error);
    return null;
  }
}

export async function deleteSecure(key: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      await AsyncStorage.removeItem(`heedkea_secure_${key}`);
    } else {
      await SecureStore.deleteItemAsync(`heedkea_secure_${key}`);
    }
  } catch (error) {
    console.error(`Error deleting secure value for key "${key}":`, error);
  }
}

export async function clearAllSecure(): Promise<void> {
  await deletePIN();
  await deleteSecure("apiKey");
}



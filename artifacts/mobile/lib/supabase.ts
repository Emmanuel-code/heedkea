import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/** True only when cloud env vars are configured. App must work in local mode without them. */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!isSupabaseConfigured && __DEV__) {
  console.warn(
    "Supabase env vars missing (EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY). Running in local-only mode."
  );
}

/**
 * Auth-token storage (audit #10): Supabase access/refresh tokens go in
 * SecureStore (Keychain/Keystore), not plaintext AsyncStorage.
 *
 * SecureStore values are size-limited (~2 KB on iOS) and a session JSON can
 * exceed that, so values are chunked: `<key>` holds a small manifest
 * ("__chunks:N") and `<key>.0` … `<key>.N-1` hold the pieces. On first read
 * a legacy AsyncStorage session is migrated into SecureStore and deleted
 * from AsyncStorage, so existing signed-in users stay signed in.
 * Web has no SecureStore — AsyncStorage (localStorage) is the only option.
 */

const CHUNK_SIZE = 1600;
const MANIFEST_PREFIX = "__heedkea_chunks__:";

function secureKey(key: string): string {
  // SecureStore keys: alphanumerics, ".", "-", "_" only.
  return key.replace(/[^A-Za-z0-9._-]/g, "_");
}

async function secureGet(key: string): Promise<string | null> {
  const base = secureKey(key);
  const manifest = await SecureStore.getItemAsync(base);
  if (manifest === null) return null;
  if (!manifest.startsWith(MANIFEST_PREFIX)) return manifest; // small value, stored whole
  const count = parseInt(manifest.slice(MANIFEST_PREFIX.length), 10);
  if (!Number.isFinite(count) || count <= 0) return null;
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const part = await SecureStore.getItemAsync(`${base}.${i}`);
    if (part === null) return null; // incomplete — treat as signed out, never half a token
    parts.push(part);
  }
  return parts.join("");
}

async function secureSet(key: string, value: string): Promise<void> {
  const base = secureKey(key);
  const previous = await SecureStore.getItemAsync(base).catch(() => null);
  const previousChunks =
    previous && previous.startsWith(MANIFEST_PREFIX)
      ? parseInt(previous.slice(MANIFEST_PREFIX.length), 10) || 0
      : 0;

  if (value.length <= CHUNK_SIZE) {
    await SecureStore.setItemAsync(base, value);
    for (let i = 0; i < previousChunks; i++) {
      await SecureStore.deleteItemAsync(`${base}.${i}`).catch(() => {});
    }
    return;
  }
  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += CHUNK_SIZE) chunks.push(value.slice(i, i + CHUNK_SIZE));
  for (let i = 0; i < chunks.length; i++) {
    await SecureStore.setItemAsync(`${base}.${i}`, chunks[i]);
  }
  // Manifest last: a crash mid-write leaves the old session readable.
  await SecureStore.setItemAsync(base, `${MANIFEST_PREFIX}${chunks.length}`);
  for (let i = chunks.length; i < previousChunks; i++) {
    await SecureStore.deleteItemAsync(`${base}.${i}`).catch(() => {});
  }
}

async function secureRemove(key: string): Promise<void> {
  const base = secureKey(key);
  const manifest = await SecureStore.getItemAsync(base).catch(() => null);
  const count =
    manifest && manifest.startsWith(MANIFEST_PREFIX)
      ? parseInt(manifest.slice(MANIFEST_PREFIX.length), 10) || 0
      : 0;
  await SecureStore.deleteItemAsync(base).catch(() => {});
  for (let i = 0; i < count; i++) {
    await SecureStore.deleteItemAsync(`${base}.${i}`).catch(() => {});
  }
  await AsyncStorage.removeItem(key).catch(() => {});
}

const secureAuthStorage = {
  async getItem(key: string): Promise<string | null> {
    if (Platform.OS === "web") return AsyncStorage.getItem(key);
    try {
      const value = await secureGet(key);
      if (value !== null) return value;
      // Migrate a pre-fix plaintext session, then remove the plaintext copy.
      const legacy = await AsyncStorage.getItem(key);
      if (legacy !== null) {
        await secureSet(key, legacy);
        await AsyncStorage.removeItem(key);
        return legacy;
      }
      return null;
    } catch {
      // SecureStore unavailable (rare): fall back rather than crash auth.
      return AsyncStorage.getItem(key).catch(() => null);
    }
  },
  async setItem(key: string, value: string): Promise<void> {
    if (Platform.OS === "web") {
      await AsyncStorage.setItem(key, value);
      return;
    }
    try {
      await secureSet(key, value);
      await AsyncStorage.removeItem(key).catch(() => {});
    } catch {
      await AsyncStorage.setItem(key, value);
    }
  },
  async removeItem(key: string): Promise<void> {
    if (Platform.OS === "web") {
      await AsyncStorage.removeItem(key);
      return;
    }
    await secureRemove(key);
  },
};

// Placeholder URL/key keep createClient from throwing at launch when env is
// missing; network calls will fail gracefully and local mode keeps working.
export const supabase = createClient(
  supabaseUrl || "https://placeholder.supabase.co",
  supabaseAnonKey || "placeholder-anon-key",
  {
    auth: {
      storage: secureAuthStorage,
      autoRefreshToken: isSupabaseConfigured,
      persistSession: true,
      detectSessionInUrl: false,
    },
  }
);

export type SupabaseClient = typeof supabase;

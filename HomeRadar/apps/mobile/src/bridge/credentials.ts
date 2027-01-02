import { isValidCredentials, type BridgeCredentials } from "@homeradar/core";
import * as SecureStore from "expo-secure-store";

/**
 * The bridge pairing (address and this phone's key) lives in the iOS Keychain
 * or Android Keystore, readable only by HomeRadar on this device. It is not
 * included in backups or moved to a new phone: pair the new phone instead.
 */

const KEY = "homeradar.bridge";
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export async function loadCredentials(): Promise<BridgeCredentials | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY, OPTIONS);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return isValidCredentials(value) ? value : null;
  } catch (error) {
    console.warn("HomeRadar: couldn't read the bridge pairing", error);
    return null;
  }
}

export async function saveCredentials(credentials: BridgeCredentials): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(credentials), OPTIONS);
}

export async function clearCredentials(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY, OPTIONS);
}

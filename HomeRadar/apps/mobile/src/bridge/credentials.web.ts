import { isValidCredentials, type BridgeCredentials } from "@homeradar/core";

/**
 * Browser version, used by the Expo web build for testing. Browsers have no
 * keychain, so the pairing is kept in localStorage: fine for trying it out,
 * not as safe as the phone app.
 */

const KEY = "homeradar.bridge";

export async function loadCredentials(): Promise<BridgeCredentials | null> {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return isValidCredentials(value) ? value : null;
  } catch {
    return null;
  }
}

export async function saveCredentials(credentials: BridgeCredentials): Promise<void> {
  globalThis.localStorage?.setItem(KEY, JSON.stringify(credentials));
}

export async function clearCredentials(): Promise<void> {
  globalThis.localStorage?.removeItem(KEY);
}

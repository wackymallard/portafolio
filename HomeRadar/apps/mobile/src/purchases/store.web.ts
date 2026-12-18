import type { AppStore } from "./types";

/** The browser (wall screens, trying the app on a computer) can't buy plans: the App Store and Google Play sell them. */
export const appStore: AppStore = {
  available: false,
  unavailableReason: "Plans are sold in the iPhone and Android apps.",
  knows: async () => false,
  lookUp: async () => ({ tier: "free", expiresAt: null, renews: false }),
  offers: async () => [],
  buy: async () => ({ ok: false, cancelled: false, message: "Plans are sold in the iPhone and Android apps." }),
  restore: async () => ({ tier: "free", expiresAt: null, renews: false }),
  manage: async () => {},
};

import { createServer } from "node:net";
import { encodeSetupLink } from "@homeradar/core";
import QRCode from "qrcode";
import type { BridgeConfig } from "./config";
import { localHostname } from "./network";
import type { BridgeStore } from "./store";

/**
 * Prints the setup code for a kit's sticker, then stops. The sticker carries
 * the bridge's .local name only: nobody knows its IP address in advance.
 */
export async function printSetupCode(store: BridgeStore, config: BridgeConfig, another: boolean): Promise<void> {
  if (!config.standalone) throw new Error("A setup code is for a bridge without Home Assistant: set BRIDGE_STANDALONE=true first.");
  // A running bridge has its own copy of the data, and would write over this one.
  if (await portTaken(config.port)) throw new Error("The bridge is running. Stop it, run this again, then start it.");
  await store.ensureSetupSecret(another);
  if (!store.setupSecret) throw new Error("This bridge is set up already. To let one more phone set it up, add --new.");
  const host = config.publicHost ?? localHostname();
  if (!host) throw new Error("This computer has no network name to put in the code. Set BRIDGE_PUBLIC_HOST.");
  const link = encodeSetupLink({ bridgeId: store.bridgeId, hosts: [host], port: config.port, secret: store.setupSecret });
  console.log(await QRCode.toString(link, { type: "terminal", small: true, errorCorrectionLevel: "M" }));
  console.log(link);
  console.log("\nThe first phone to scan this can set up the bridge. Keep it like a key until then.");
}

function portTaken(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer()
      .once("error", () => resolve(true))
      .once("listening", () => probe.close(() => resolve(false)))
      .listen(port);
  });
}

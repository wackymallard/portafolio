import { Bonjour, type Service } from "bonjour-service";
import { PROTOCOL_VERSION } from "@homeradar/core";

/**
 * Announces the bridge on the network as `_homeradar._tcp`, so a future
 * build of the app can find it even after its IP address changes. Expo Go
 * can't browse Bonjour, so today the app uses the addresses in the QR code.
 */
export function advertise(options: { name: string; port: number; bridgeId: string; log?: (m: string) => void }): () => Promise<void> {
  let bonjour: Bonjour | null = null;
  let service: Service | null = null;
  try {
    bonjour = new Bonjour(undefined, (error: Error) => options.log?.(`mDNS: ${error.message}`));
    service = bonjour.publish({
      name: options.name,
      type: "homeradar",
      protocol: "tcp",
      port: options.port,
      txt: { id: options.bridgeId, v: String(PROTOCOL_VERSION) },
    });
    service.on("error", (error: Error) => options.log?.(`mDNS: ${error.message}`));
  } catch (error) {
    options.log?.(`mDNS advertising is off: ${(error as Error).message}`);
  }
  return () =>
    new Promise<void>((resolve) => {
      if (!bonjour) return resolve();
      const done = () => {
        bonjour?.destroy();
        resolve();
      };
      try {
        bonjour.unpublishAll(done);
      } catch {
        done();
      }
      setTimeout(done, 1_000).unref();
    });
}

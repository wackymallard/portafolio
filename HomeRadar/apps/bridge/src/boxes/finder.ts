import { Bonjour, type Service } from "bonjour-service";

/** A room box (or any other ESPHome device) announcing itself on the network. */
export interface FoundBox {
  /** ESPHome's device name, e.g. "kitchen-radar". */
  deviceName: string;
  name: string;
  address: string;
  port: number;
  /** 12 upper-case hex digits, or "" if it didn't say. */
  mac: string;
  /** It says it's a kit box: added with its sticker. */
  kit: boolean;
}

/** What a kit box's program calls itself (esphome/kit/room-box.yaml). */
export const KIT_PROJECT = "homeradar.kit_box";

export interface BoxFinder {
  boxes(): FoundBox[];
  stop(): void;
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Anyone on the network can announce anything: names are cut short here and escaped where shown. */
export function foundBox(service: Pick<Service, "name" | "host" | "port" | "addresses" | "txt">): FoundBox | null {
  const address = service.addresses?.find((a) => IPV4.test(a));
  if (!address || !/^[a-z0-9_-]{1,63}$/i.test(service.name)) return null;
  const txt = (service.txt ?? {}) as Record<string, unknown>;
  const friendly = txt.friendly_name;
  return {
    deviceName: service.name,
    name: (typeof friendly === "string" && friendly.trim() ? friendly.trim() : service.name).slice(0, 64),
    address,
    port: service.port,
    mac: typeof txt.mac === "string" && /^[0-9a-f]{12}$/i.test(txt.mac) ? txt.mac.toUpperCase() : "",
    kit: txt.project_name === KIT_PROJECT,
  };
}

/** Listens for ESPHome's own announcements (_esphomelib._tcp). */
export function startBoxFinder(log: (message: string) => void = () => {}): BoxFinder {
  try {
    const bonjour = new Bonjour(undefined, (error: Error) => log(`mDNS: ${error.message}`));
    const browser = bonjour.find({ type: "esphomelib", protocol: "tcp" });
    return {
      boxes: () => browser.services.map(foundBox).filter((b): b is FoundBox => b !== null),
      stop: () => {
        browser.stop();
        bonjour.destroy();
      },
    };
  } catch (error) {
    log(`Looking for room boxes is off: ${(error as Error).message}`);
    return { boxes: () => [], stop: () => {} };
  }
}

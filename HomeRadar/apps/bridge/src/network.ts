import { hostname, networkInterfaces } from "node:os";
import { isValidHost } from "@homeradar/core";

/**
 * Addresses a phone on the same Wi-Fi can use to reach this computer, best
 * first. Docker, Home Assistant's internal network and link-local addresses
 * are left out.
 */
export function localAddresses(): string[] {
  const found: { address: string; score: number }[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const info of list ?? []) {
      if (info.family !== "IPv4" || info.internal) continue;
      const a = info.address;
      if (a.startsWith("169.254.") || a.startsWith("172.17.") || a.startsWith("172.30.")) continue;
      if (/^(docker|br-|veth|hassio|vboxnet|utun|tun|tap)/.test(name)) continue;
      let score = 0;
      if (/^(en|eth|wl|wlan|end)/.test(name)) score += 2;
      if (a.startsWith("192.168.") || a.startsWith("10.") || /^172\.(1[6-9]|2\d|3[01])\./.test(a)) score += 1;
      found.push({ address: a, score });
    }
  }
  return found.sort((x, y) => y.score - x.score).map((f) => f.address);
}

/**
 * This computer's Bonjour name ("Juans-MacBook-Pro.local"). iPhones resolve
 * .local names by themselves, so this keeps working if the IP address changes.
 */
export function localHostname(): string | null {
  const first = hostname().split(".")[0] ?? "";
  const name = `${first}.local`;
  return first && isValidHost(name) ? name : null;
}

/** The hosts to put in a pairing link: an override, or up to two addresses plus the .local name. */
export function pairingHosts(publicHost: string | null): string[] {
  if (publicHost) return [publicHost];
  const hosts = localAddresses().slice(0, 2);
  const name = localHostname();
  if (name) hosts.push(name);
  return hosts.length > 0 ? hosts : ["127.0.0.1"];
}

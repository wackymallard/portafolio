import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import QRCode from "qrcode";
import {
  DEFAULT_BRIDGE_PORT,
  PAIR_APPROVAL_TTL_MS,
  TIER_NAMES,
  TIERS,
  colors,
  encodePairingLink,
  encodeSetupLink,
  formatDuration,
  formatPairingCode,
  normalizeRelayUrl,
  relayHost,
  type HaStatus,
} from "@homeradar/core";
import type { PairingDesk } from "./approvals";
import { DirectSource } from "./boxes/source";
import type { ClientHub } from "./clients";
import type { HistoryStore } from "./history";
import type { HomeModel } from "./home";
import { pairingHosts } from "./network";
import type { PlanStore } from "./plans";
import type { RemoteAccess } from "./relay";
import { escapeHtml, renderRoomSensors } from "./roomSensors";
import { PAIRING_TTL_MS, type BridgeStore, type StoredDevice } from "./store";
import type { Subscriptions } from "./subscription";

/**
 * The bridge's setup page: who is who, and pairing phones. It shows pairing
 * keys, so it only opens on the computer running the bridge (or through Home
 * Assistant's sidebar when running as an add-on), never from the network.
 */

export interface AdminContext {
  store: BridgeStore;
  plans: PlanStore;
  history: HistoryStore | null;
  model: HomeModel;
  hub: ClientHub;
  bridgeName: string;
  version: string;
  port: number;
  publicHost: string | null;
  insideHomeAssistant: boolean;
  /** Where Home Assistant is, for display. */
  haLabel: string;
  /** Random per run; every form must send it back. */
  csrf: string;
  remote: RemoteAccess;
  /** The dashboard's files were found, so the bridge serves it at /app/dashboard. */
  dashboardAvailable: boolean;
  /** Phones asking to pair, waiting for Approve (milestone 7). */
  pairings: PairingDesk;
  /** The household's plan (milestone 8); null in tests that don't use one. */
  subscriptions: Subscriptions | null;
  /** The relay offered when turning on remote access (RELAY_URL / relay_url); null: type one in. */
  defaultRelayUrl: string | null;
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Home Assistant's ingress proxy. */
const INGRESS = new Set(["172.30.32.2", "::ffff:172.30.32.2"]);

/**
 * Loopback connection *and* a localhost Host header: the second check stops a
 * web page that re-points its own domain at 127.0.0.1 (DNS rebinding).
 */
export function adminAllowed(remoteAddress: string | undefined, hostHeader: string | undefined, insideHomeAssistant: boolean): boolean {
  const remote = remoteAddress ?? "";
  if (insideHomeAssistant && INGRESS.has(remote)) return true;
  if (!LOOPBACK.has(remote)) return false;
  const match = /^(\[[^\]]+\]|[^:]+)(?::\d+)?$/.exec((hostHeader ?? "").trim().toLowerCase());
  return Boolean(match && LOCAL_HOSTNAMES.has(match[1]!));
}

export async function handleAdmin(req: IncomingMessage, res: ServerResponse, ctx: AdminContext): Promise<void> {
  if (!adminAllowed(req.socket.remoteAddress, req.headers.host, ctx.insideHomeAssistant)) {
    send(res, 403, page(ctx, "Open this on the bridge's computer", forbiddenBody(ctx)));
    return;
  }
  const url = new URL(req.url ?? "/", "http://localhost");
  if (req.method === "GET") {
    // The page checks this every few seconds and reloads when a pairing request arrives or leaves.
    if (url.searchParams.has("pending")) return send(res, 200, String(ctx.pairings.revision), "text/plain; charset=utf-8");
    if (url.searchParams.has("setup") && ctx.model.source instanceof DirectSource) {
      return send(res, 200, page(ctx, "Set up from a phone", await setupCodeBody(ctx), ctx.store.setupSecret ? 3 : undefined));
    }
    const pairId = url.searchParams.get("pair");
    if (pairId) {
      const screen = ctx.store.findDevice(pairId)?.role === "screen";
      return send(res, 200, page(ctx, screen ? "Pair a wall screen" : "Pair a phone with a QR code", await pairBody(ctx, pairId), pairPending(ctx, pairId)));
    }
    return send(res, 200, page(ctx, ctx.bridgeName, mainBody(ctx)));
  }
  if (req.method !== "POST") return send(res, 405, "Method not allowed", "text/plain");

  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await readBody(req, 16 * 1024));
  } catch {
    return send(res, 413, "Too large", "text/plain");
  }
  if (form.get("csrf") !== ctx.csrf) {
    return send(res, 403, page(ctx, ctx.bridgeName, mainBody(ctx, "That form was out of date. Try again.")));
  }
  try {
    switch (form.get("action")) {
      case "add-person":
        await ctx.store.addPerson(form.get("name") ?? "", form.get("entity") ?? "");
        ctx.model.refresh();
        return redirect(res, "./");
      case "remove-person": {
        const id = form.get("id") ?? "";
        await ctx.store.removePerson(id);
        // Their visits go too: history is only for people in the household.
        await ctx.history?.forgetPerson(id);
        if (ctx.model.source instanceof DirectSource) ctx.model.source.phonesChanged();
        ctx.model.refresh();
        return redirect(res, "./");
      }
      case "add-box": {
        const boxes = directSource(ctx);
        await boxes.addBox({ address: form.get("address") ?? "", key: form.get("key") ?? "", room: form.get("room") ?? "" });
        return redirect(res, "./#room-boxes");
      }
      case "add-phone":
        await directSource(ctx).addPhone(form.get("name") ?? "", form.get("key") ?? "");
        ctx.model.refresh();
        return redirect(res, "./#people");
      case "new-setup-code":
        directSource(ctx);
        await ctx.store.ensureSetupSecret(true);
        return redirect(res, "./?setup");
      case "remove-box":
        await directSource(ctx).removeBox(form.get("id") ?? "");
        return redirect(res, "./#room-boxes");
      case "radar-bluetooth-off":
        if (!directSource(ctx).turnOffRadarBluetooth(form.get("id") ?? "")) throw new Error("That box isn't connected right now. Try again when it's back.");
        return redirect(res, "./#room-sensors");
      case "approve-pair": {
        const approved = await ctx.pairings.approve(form.get("id") ?? "");
        if (!approved) {
          return send(res, 400, page(ctx, ctx.bridgeName, mainBody(ctx, "That phone stopped waiting, or its request ran out of time. Ask again from the phone.")));
        }
        return redirect(res, "./#phones");
      }
      case "deny-pair":
        ctx.pairings.deny(form.get("id") ?? "");
        return redirect(res, "./#phones");
      case "pair": {
        const device = await ctx.store.createDevice();
        return redirect(res, `./?pair=${encodeURIComponent(device.id)}`);
      }
      case "pair-screen": {
        const device = await ctx.store.createDevice(Date.now(), "screen");
        return redirect(res, `./?pair=${encodeURIComponent(device.id)}`);
      }
      case "remote-on": {
        const url = normalizeRelayUrl(form.get("url") ?? "");
        if (!url) {
          return send(
            res,
            400,
            page(ctx, ctx.bridgeName, mainBody(ctx, "That isn't a relay address. It looks like https://homeradar-relay.your-name.workers.dev (Wrangler shows it after deploying).")),
          );
        }
        await ctx.remote.enable(url);
        return redirect(res, "./#remote");
      }
      case "remote-off":
        await ctx.remote.disable();
        return redirect(res, "./#remote");
      case "remove-device": {
        const id = form.get("id") ?? "";
        await ctx.store.removeDevice(id);
        ctx.hub.closeDevice(id);
        // With the last owner gone, a new setup code lets someone else take over.
        if (ctx.model.source instanceof DirectSource) await ctx.store.ensureSetupSecret();
        return redirect(res, "./");
      }
      case "clear-plan":
        await ctx.plans.clear();
        ctx.hub.planChanged(null);
        return redirect(res, "./");
      case "clear-history":
        if (form.get("confirm") !== "yes") {
          return send(res, 400, page(ctx, ctx.bridgeName, mainBody(ctx, "Tick the box to confirm, then press Delete history.")));
        }
        await ctx.history?.clear();
        ctx.hub.historyCleared();
        return redirect(res, "./");
      default:
        return send(res, 400, page(ctx, ctx.bridgeName, mainBody(ctx, "Unknown action.")));
    }
  } catch (error) {
    return send(res, 400, page(ctx, ctx.bridgeName, mainBody(ctx, (error as Error).message)));
  }
}

// --- helpers -----------------------------------------------------------------

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("Too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: string, type = "text/html; charset=utf-8"): void {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    "x-frame-options": "SAMEORIGIN",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${WATCH_SCRIPT_HASH}'; connect-src 'self'; form-action 'self'; frame-ancestors 'self'`,
  });
  res.end(body);
}

function redirect(res: ServerResponse, location: string): void {
  res.writeHead(303, { location, "cache-control": "no-store" });
  res.end();
}

export { escapeHtml };

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

function hidden(ctx: AdminContext, action: string, extra: Record<string, string> = {}): string {
  const fields = { csrf: ctx.csrf, action, ...extra };
  return Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
    .join("");
}

function directSource(ctx: AdminContext): DirectSource {
  const source = ctx.model.source;
  if (!(source instanceof DirectSource)) throw new Error("Room boxes are added in Home Assistant, not here.");
  return source;
}

/** Standalone mode: everything on this page that matters day to day is in the app too, for a bridge with no screen. */
function setupBody(ctx: AdminContext): string {
  const button = (label: string) => `<form method="post" action="./">${hidden(ctx, "new-setup-code")}<button class="secondary">${label}</button></form>`;
  return ctx.store.setupSecret
    ? `<p>The first phone to scan the setup code can add room boxes, people and other phones from the HomeRadar app.</p><p><a href="./?setup">Show the setup code</a></p>`
    : `<div class="row"><span class="muted small">Phones marked “can change settings” do this from the app: open HomeRadar, then Set up. To let another phone in without one of those, make a new setup code.</span>${button("New setup code")}</div>`;
}

async function setupCodeBody(ctx: AdminContext): Promise<string> {
  const back = `<p><a href="./">← Back</a></p>`;
  const secret = ctx.store.setupSecret;
  if (!secret) return `${back}<div class="card"><h2 class="ok">Done</h2><p>A phone used the setup code and can now set HomeRadar up. You can close this page.</p></div>`;
  const link = encodeSetupLink({ bridgeId: ctx.store.bridgeId, hosts: pairingHosts(ctx.publicHost), port: ctx.port, secret });
  const svg = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0F1419", light: "#FFFFFF" } });
  return `${back}<div class="card"><h2>Scan with HomeRadar</h2>
<p class="muted">On your phone, open HomeRadar, tap <strong>Pair with bridge</strong>, then <strong>Scan a code</strong>. The phone must be on the same Wi-Fi. This page updates when it's done.</p>
<div class="qr">${svg}</div>
<p class="muted small">It works once, for the phone that will look after HomeRadar. Treat it like a key until then.</p>
<details><summary class="small">Can't scan? Copy the setup link</summary><p><code id="link">${escapeHtml(link)}</code></p></details></div>`;
}

/** Standalone mode's card: the boxes added, the ones found on the network, and adding one. */
function roomBoxesBody(ctx: AdminContext, source: DirectSource): string {
  const rows = source.boxes
    .map((box) => {
      const problem = source.problem(box.id);
      const status =
        problem === "wrong_key"
          ? `<span class="warn">The box refused its key. Remove it and add it again with the key from its ESPHome file.</span>`
          : problem === "unreachable"
            ? `<span class="warn">Can't reach it: check its power and Wi-Fi. Trying again in the background.</span>`
            : `<span class="muted">in ${escapeHtml(box.room)}</span>`;
      return `<div class="row"><div><strong>${escapeHtml(box.name)}</strong> · ${status}<br><code>${escapeHtml(box.host)}</code></div>
<form method="post" action="./">${hidden(ctx, "remove-box", { id: box.id })}<button class="danger">Remove</button></form></div>`;
    })
    .join("");
  const form = (address: string, title: string) => `<div class="row"><div>${title}</div>
<form method="post" action="./" style="flex-wrap:wrap">${hidden(ctx, "add-box")}${
    address
      ? `<input type="hidden" name="address" value="${escapeHtml(address)}">`
      : `<input type="text" name="address" placeholder="kitchen-radar.local" aria-label="The box's address" required>`
  }<input type="text" name="room" placeholder="Room" aria-label="Room" maxlength="40" required><input type="password" name="key" placeholder="Key" aria-label="The box's key" autocomplete="off" required><button>Add</button></form></div>`;
  const found = source.found().map((b) => form(`${b.address}:${b.port}`, `<strong>${escapeHtml(b.name)}</strong> <span class="muted">· found on your network</span>`));
  return `${rows || `<p class="muted">No room boxes yet.</p>`}
${found.join("")}${form("", "Add a box by its address")}
<p class="muted small">HomeRadar talks to each box directly, encrypted with the box's own key (the <code>key:</code> line in its ESPHome file). Name the room the same as on your plan.</p>`;
}

/** Standalone mode's People card: who carries which phone, and how well it's heard. */
function directPeopleBody(ctx: AdminContext, source: DirectSource): string {
  const rows = ctx.store.people
    .map((person) => {
      const state = source.states.get(person.phoneAreaEntity)?.state;
      const heard = source.heardBy(person.id);
      const where = !person.phoneKey
        ? `<span class="warn">no phone key yet: add it below under the same name</span>`
        : heard.length === 0
          ? `<span class="muted">${state === "not_home" ? "not home" : "phone not heard right now"}</span>`
          : state === undefined || state === "unknown" || state === "not_home"
            ? `<span class="muted">phone heard, working out the room…</span>`
            : `in <strong>${escapeHtml(state)}</strong>`;
      const strength = heard.length ? `<br><span class="muted small">Heard by ${heard.map((h) => `${escapeHtml(h.name)} (${h.rssi} dBm)`).join(", ")}. Nearer 0 is closer.</span>` : "";
      return `<div class="row"><div><span class="dot" style="background:${escapeHtml(person.color)}"></span><strong>${escapeHtml(person.name)}</strong> · ${where}${strength}</div>
<form method="post" action="./">${hidden(ctx, "remove-person", { id: person.id })}<button class="danger" title="Also deletes their activity history and phone key">Remove</button></form></div>`;
    })
    .join("");
  return `${rows || `<p class="muted">Nobody yet. Until you add someone, everyone shows on the map as an unnamed dot.</p>`}
<div class="row"><div>Add a person's phone</div><form method="post" action="./" style="flex-wrap:wrap">${hidden(ctx, "add-phone")}<input type="text" name="name" placeholder="Name" aria-label="Person's name" maxlength="40" required><input type="password" name="key" placeholder="Phone key" aria-label="Their phone's Bluetooth key" autocomplete="off" required><button>Add</button></form></div>
<p class="muted small">Phones change their Bluetooth address all the time; the key is how HomeRadar knows it's the same one. For an iPhone it's the <strong>Remote IRK</strong> in a Mac's Keychain (guide step 9, points 1 to 4). Only add a phone whose owner agrees.</p>
<p class="muted small">Each room box gives its Bluetooth to one listener. With a phone here, a Home Assistant using the same boxes stops hearing phones.</p>`;
}

function haStatusText(status: HaStatus, ctx: AdminContext): { ok: boolean; text: string } {
  const source = ctx.model.source;
  switch (status) {
    case "connected":
      return { ok: true, text: `Connected to Home Assistant ${source.haVersion ?? ""} at ${ctx.haLabel}.` };
    case "connecting":
      return { ok: false, text: `Connecting to Home Assistant at ${ctx.haLabel}…` };
    case "auth_failed":
      return {
        ok: false,
        text: "Home Assistant rejected the access token. Make a new long-lived token (your profile → Security), put it in HA_TOKEN in .env, and restart the bridge.",
      };
    case "not_configured":
      return { ok: false, text: source.statusMessage ?? "Home Assistant isn't set up." };
    case "error":
      return { ok: false, text: `${source.statusMessage ?? "Can't reach Home Assistant."} (${ctx.haLabel})` };
  }
}

function page(ctx: AdminContext, title: string, body: string, refreshSeconds?: number): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${refreshSeconds ? `<meta http-equiv="refresh" content="${refreshSeconds}">` : ""}
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:${colors.background};color:${colors.text};font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:720px;margin:0 auto;padding:28px 16px 48px;display:grid;gap:16px}
h1{margin:0;font-size:26px;font-weight:650} h2{margin:0 0 8px;font-size:17px}
.card{background:${colors.card};border-radius:16px;padding:16px 18px}
.muted{color:${colors.muted}} .small{font-size:13px}
.row{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:10px 0;border-top:1px solid ${colors.wall}}
.row:first-of-type{border-top:0}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px;vertical-align:middle}
.ok{color:#5CCB8A} .warn{color:${colors.danger}}
code{font:13px ui-monospace,Menlo,monospace;background:${colors.cardRaised};padding:2px 6px;border-radius:6px;word-break:break-all}
input[type=text],input[type=url],input[type=password]{background:${colors.cardRaised};color:${colors.text};border:1px solid ${colors.wall};border-radius:10px;padding:8px 10px;font:inherit;width:140px}
input.wide{width:min(360px,100%)}
.qrs{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
.qrs h3{margin:8px 0 0;font-size:15px}
button{background:${colors.accent};color:${colors.onPerson};border:0;border-radius:10px;padding:8px 14px;font:inherit;font-weight:600;cursor:pointer}
button.secondary{background:${colors.cardRaised};color:${colors.text}}
button.danger{background:transparent;color:${colors.danger};border:1px solid ${colors.wall}}
form{margin:0;display:inline-flex;gap:8px;align-items:center}
.qr{background:#fff;border-radius:16px;padding:12px;width:min(320px,100%);margin:8px auto}
.qr svg{display:block;width:100%;height:auto}
.error{background:#3a1f24;color:#ffd2d2;border-radius:12px;padding:10px 14px}
.request{display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:${colors.cardRaised};border:1px solid ${colors.accent};border-radius:12px;padding:12px 14px;margin:4px 0 12px}
.request .code{font:700 34px/1.2 ui-monospace,Menlo,monospace;letter-spacing:.08em;margin:6px 0 2px}
.request .actions{display:flex;gap:8px}
a{color:${colors.accent}}
</style></head><body><main>${body}</main></body></html>`;
}

function forbiddenBody(ctx: AdminContext): string {
  return `<h1>${escapeHtml(ctx.bridgeName)}</h1>
<div class="card">The setup page shows pairing codes, so it only opens on the computer the bridge runs on:
<code>http://localhost:${ctx.port}</code>${ctx.insideHomeAssistant ? " — or from <strong>HomeRadar</strong> in Home Assistant's sidebar." : "."}</div>`;
}

function mainBody(ctx: AdminContext, error?: string): string {
  const { store, model } = ctx;
  const source = model.source;
  const discovery = model.discovery;
  const live = model.live();
  const presence = new Map(live.people.map((p) => [p.personId, p]));
  const ha = haStatusText(source.status, ctx);
  const direct = source instanceof DirectSource ? source : null;
  const linked = new Set(store.people.map((p) => p.phoneAreaEntity));
  const now = Date.now();

  const people = store.people.length
    ? store.people
        .map((person) => {
          const p = presence.get(person.id);
          const where =
            p?.state === null || p === undefined
              ? `<span class="warn">sensor not found</span>`
              : p.areaId
                ? `in <strong>${escapeHtml(p.areaName)}</strong>`
                : p.areaName
                  ? `<strong>${escapeHtml(p.areaName)}</strong> <span class="muted">(no Home Assistant area has this name)</span>`
                  : `<span class="muted">not detected (${escapeHtml(p.state)})</span>`;
          return `<div class="row"><div><span class="dot" style="background:${escapeHtml(person.color)}"></span><strong>${escapeHtml(person.name)}</strong> · ${where}<br><code>${escapeHtml(person.phoneAreaEntity)}</code></div>
<form method="post" action="./">${hidden(ctx, "remove-person", { id: person.id })}<button class="danger" title="Also deletes their activity history">Remove</button></form></div>`;
        })
        .join("")
    : `<p class="muted">Nobody yet. Add each person from their phone's Bermuda sensor below.</p>`;

  const unlinkedPhones = discovery.phones.filter((p) => !linked.has(p.entityId));
  const phoneRows = unlinkedPhones.length
    ? unlinkedPhones
        .map(
          (phone) => `<div class="row"><div>${escapeHtml(phone.name)} <span class="muted">· now: ${escapeHtml(phone.state)}</span><br><code>${escapeHtml(phone.entityId)}</code>${phone.fromBermuda ? "" : ' <span class="muted small">(not confirmed as Bermuda)</span>'}</div>
<form method="post" action="./">${hidden(ctx, "add-person", { entity: phone.entityId })}<input type="text" name="name" value="${escapeHtml(phone.suggestedPersonName)}" aria-label="Person's name" maxlength="40" required><button>Add person</button></form></div>`,
        )
        .join("")
    : `<p class="muted">${
        source.status === "connected"
          ? discovery.phones.length
            ? "Every phone sensor found is linked to someone."
            : "No Bermuda area sensors found. In Home Assistant, check Bermuda is tracking your phone (its sensor ends in <code>_area</code>). Using an iPhone? Set up Private BLE Device first, then track it in Bermuda (guide steps 9–10)."
          : "Connect to Home Assistant to find phone sensors."
      }</p>`;

  const placed = new Map<string, string>();
  for (const floor of ctx.plans.plan?.floors ?? []) for (const sensor of floor.sensors) placed.set(sensor.entityPrefix, floor.name);
  const areaNames = new Map(discovery.areas.map((a) => [a.id, a.name]));
  const roomSensors = renderRoomSensors({
    radars: discovery.radars,
    health: model.radarHealth(now),
    areaNames,
    placed,
    now,
    time: (ms) => timeFormat.format(ms),
    ...(direct ? { bluetoothOffForm: (id: string) => `<form method="post" action="./">${hidden(ctx, "radar-bluetooth-off", { id: id.replace(/^sensor\./, "") })}<button class="secondary">Turn it off</button></form>` } : {}),
  });

  const devices = store.devices(now);
  const deviceRow = (d: StoredDevice) => {
          const status =
            d.pairedAt === null
              ? `not connected yet · expires in ${formatDuration(PAIRING_TTL_MS - (now - d.createdAt))} · <a href="./?pair=${encodeURIComponent(d.id)}">show QR code</a>`
              : `paired ${dateFormat.format(d.pairedAt)} · last seen ${d.lastSeenAt ? dateFormat.format(d.lastSeenAt) : "never"}`;
          return `<div class="row"><div><strong>${escapeHtml(d.label)}</strong>${d.owner ? ` <span class="muted">· can change settings</span>` : ""}<br><span class="muted small">${status}</span></div>
<form method="post" action="./">${hidden(ctx, "remove-device", { id: d.id })}<button class="danger">Remove</button></form></div>`;
  };
  const phones = devices.filter((d) => d.role !== "screen");
  const screens = devices.filter((d) => d.role === "screen");
  const deviceRows = phones.length ? phones.map(deviceRow).join("") : `<p class="muted">No phones paired yet.</p>`;
  const screenRows = screens.length ? screens.map(deviceRow).join("") : `<p class="muted">No wall screens yet.</p>`;

  return `<header><h1>${escapeHtml(ctx.bridgeName)}</h1><div class="muted small">HomeRadar Bridge ${escapeHtml(ctx.version)} · ${ctx.hub.liveCount} phone${ctx.hub.liveCount === 1 ? "" : "s"} connected · <a href="./">Refresh</a></div></header>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}
${direct ? `<section class="card" id="setup"><h2>Set up from a phone</h2>${setupBody(ctx)}</section>
<section class="card" id="room-boxes"><h2>Room boxes</h2>${roomBoxesBody(ctx, direct)}</section>
<section class="card" id="people"><h2>People</h2>${directPeopleBody(ctx, direct)}</section>` : `<section class="card"><h2>Home Assistant</h2><div class="${ha.ok ? "ok" : "warn"}">${escapeHtml(ha.text)}</div>
${discovery.areas.length ? `<p class="muted small">Areas: ${discovery.areas.map((a) => escapeHtml(a.name)).join(", ")}. Name rooms on your plan the same way, or link them in the app.</p>` : ""}</section>
<section class="card"><h2>People</h2>${people}</section>
<section class="card"><h2>Phone sensors found</h2>${phoneRows}</section>`}
<section class="card" id="phones"><h2>Paired phones</h2>${pairRequests(ctx, now)}${deviceRows}
<div class="row"><span class="muted small">To add a phone, open HomeRadar on it, tap <strong>Pair with bridge</strong> and choose this bridge (or type its address: ${bridgeAddresses(ctx)}). Its request shows up here with a code to compare. No luck? Pair with a QR code instead (one per phone; each works for 15 minutes).</span><form method="post" action="./">${hidden(ctx, "pair")}<button class="secondary">Pair with a QR code</button></form></div></section>
${ctx.subscriptions ? `<section class="card" id="plan"><h2>Plan</h2>${subscriptionBody(ctx, ctx.subscriptions)}</section>` : ""}
<section class="card" id="remote"><h2>Remote access</h2>${remoteBody(ctx)}</section>
<section class="card" id="screens"><h2>Wall screens</h2>${screenRows}
<div class="row"><span class="muted small">A browser on a tablet or computer showing every floor, who's home and today's activity. Screens can look but not change anything.${ctx.dashboardAvailable ? "" : ' <span class="warn">The dashboard isn\'t built yet: run <code>pnpm --filter @homeradar/mobile build:dashboard</code>, then restart the bridge.</span>'}</span><form method="post" action="./">${hidden(ctx, "pair-screen")}<button>Pair a screen</button></form></div></section>
<section class="card"><h2>Floor plan</h2>${planBody(ctx)}</section>
<section class="card"><h2>Activity history</h2>${historyBody(ctx)}</section>
${roomSensors}
${watchPairings(ctx)}`;
}

/** Phones waiting for Approve, newest first. */
/** Where phones on the Wi-Fi can reach this bridge, for typing into the app. */
function bridgeAddresses(ctx: AdminContext): string {
  const port = ctx.port === DEFAULT_BRIDGE_PORT ? "" : `:${ctx.port}`;
  return pairingHosts(ctx.publicHost)
    .filter((host) => host !== "127.0.0.1")
    .slice(0, 2)
    .map((host) => `<code>${escapeHtml(host + port)}</code>`)
    .join(" or ") || "this computer's address on your Wi-Fi";
}

function pairRequests(ctx: AdminContext, now: number): string {
  const requests = ctx.pairings.list(now).sort((a, b) => b.createdAt - a.createdAt);
  return requests
    .map(
      (r) => `<div class="request"><div><strong>${escapeHtml(r.label)}</strong> wants to pair <span class="muted small">· from ${escapeHtml(r.remote)} · ${formatDuration(PAIR_APPROVAL_TTL_MS - (now - r.createdAt))} left</span>
<div class="code" aria-label="Pairing code">${escapeHtml(formatPairingCode(r.code))}</div>
<span class="muted small">Approve only if the phone shows exactly this code. If it doesn't, someone else may be trying to pair: decline.</span></div>
<div class="actions"><form method="post" action="./">${hidden(ctx, "approve-pair", { id: r.id })}<button>Approve</button></form><form method="post" action="./">${hidden(ctx, "deny-pair", { id: r.id })}<button class="danger">Decline</button></form></div></div>`,
    )
    .join("");
}

/**
 * Reloads the page when a pairing request arrives or leaves, unless you're
 * typing in a field. Without JavaScript, the Refresh link does the same.
 */
function watchPairings(ctx: AdminContext): string {
  return `<div id="pairings" data-revision="${ctx.pairings.revision}" hidden></div><script>${WATCH_SCRIPT}</script>`;
}

/** Always the same text, so the page's Content-Security-Policy can allow exactly this script by its hash. */
const WATCH_SCRIPT = `(function(){var seen=Number(document.getElementById("pairings").dataset.revision);setInterval(function(){fetch("./?pending",{cache:"no-store"}).then(function(r){return r.text()}).then(function(t){var a=document.activeElement;if(Number(t)!==seen&&!(a&&(a.tagName==="INPUT"||a.tagName==="TEXTAREA")))location.reload()}).catch(function(){})},2500)})();`;
const WATCH_SCRIPT_HASH = createHash("sha256").update(WATCH_SCRIPT).digest("base64");

/** The household's plan, what it gives, and what happens to history when it ends. */
function subscriptionBody(ctx: AdminContext, subscriptions: Subscriptions): string {
  const info = subscriptions.info();
  const day = (ms: number) => dayFormat.format(ms);
  const offer = `Plus (${TIERS.plus.historyDays} days of activity history, remote access) and Pro (${TIERS.pro.historyDays} days, remote access) are in the app: <strong>Plans</strong>, on its start screen. Whoever buys, everyone paired with this bridge gets it.`;
  let line: string;
  if (info.status === "active" && info.plan) {
    const name = TIER_NAMES[info.plan];
    const until = info.expiresAt === null ? "with no end date" : info.renews ? `renews ${day(info.expiresAt)}` : `ends ${day(info.expiresAt)} (won't renew)`;
    line = `<p class="ok"><strong>${name}</strong>, ${until}.</p><p class="muted small">Activity history: ${info.keepDays} days. Remote access: included. Manage it in the app (Plans, on the start screen) or in your App Store or Google Play subscriptions.</p>`;
  } else if (info.status === "ended" && info.plan && info.expiresAt !== null && info.deleteAt !== null) {
    const name = TIER_NAMES[info.plan];
    line = info.renews
      ? `<p class="warn">${name} was due to renew ${day(info.expiresAt)}, and no phone has confirmed it yet.</p><p class="muted small">Open HomeRadar on a phone paired with this bridge to check. Until then phones see the last 24 hours; older history is kept until ${day(info.deleteAt)}.</p>`
      : `<p class="warn">${name} ended ${day(info.expiresAt)}.</p><p class="muted small">Phones see the last 24 hours. Older history is kept until ${day(info.deleteAt)}, then deleted; renew before then to keep it. ${offer}</p>`;
  } else {
    line = `<p><strong>Free</strong>: the live map, and activity history for the last 24 hours.</p><p class="muted small">${offer}</p>`;
  }
  const cap = subscriptions.capDays
    ? `<p class="muted small">${ctx.insideHomeAssistant ? "The add-on's <strong>history_days</strong> option" : "<code>HISTORY_DAYS</code> in .env"} keeps at most ${subscriptions.capDays} day${subscriptions.capDays === 1 ? "" : "s"}, whatever the plan.</p>`
    : "";
  return `${line}${cap}<p class="muted small">Account <code>${escapeHtml(info.accountId)}</code>: a random ID for this bridge that the app store's purchases are filed under (no name or email).</p>`;
}

function remoteBody(ctx: AdminContext): string {
  const remote = ctx.store.remote;
  const status = ctx.remote.status;
  const shared = ctx.defaultRelayUrl !== null && (!remote || remote.url === ctx.defaultRelayUrl);
  const explain = shared
    ? `<p class="muted small">See the map away from home (comes with Plus and Pro). The bridge connects out to the HomeRadar relay: nothing on your network is opened up. Everything stays encrypted between your phones and this bridge, so the relay passes messages along without being able to read them.</p>`
    : `<p class="muted small">See the map away from home. The bridge connects out to a relay (yours, on your own free Cloudflare account: README → Remote access): nothing on your network is opened up. Everything stays encrypted between your phones and this bridge, so the relay passes messages along without being able to read them.</p>`;
  if (!remote?.enabled) {
    const url = remote?.url ?? ctx.defaultRelayUrl ?? "";
    return `<p>Off.</p>${explain}
<form method="post" action="./" class="row">${hidden(ctx, "remote-on")}<input type="url" class="wide" name="url" placeholder="https://homeradar-relay.your-name.workers.dev" value="${escapeHtml(url)}" aria-label="Relay address" required><button>Turn on</button></form>`;
  }
  const host = relayHost({ url: remote.url, relayId: remote.relayId });
  const line =
    status.state === "connected"
      ? `<span class="ok">On: connected to <strong>${escapeHtml(host)}</strong></span> · ${ctx.remote.phoneCount} connected through it`
      : status.state === "connecting"
        ? `<span class="warn">On, but not connected to ${escapeHtml(host)} yet${status.error ? `: ${escapeHtml(status.error)}` : "…"}</span> It keeps trying.`
        : status.state === "needs_plan"
          ? `<span class="warn">On, but waiting for a plan: ${escapeHtml(status.error)}</span> It tries again as soon as a phone reports one.`
          : `<span class="warn">On, but stopped.</span>`;
  return `<p>${line}</p>${explain}
<p class="muted small">Phones learn the relay the next time they connect at home (or pair again). Turning this off disconnects anyone connected through the relay.</p>
<form method="post" action="./" class="row">${hidden(ctx, "remote-off")}<span class="muted small">Relay ID <code>${escapeHtml(remote.relayId)}</code></span><button class="danger">Turn off</button></form>`;
}

function planBody(ctx: AdminContext): string {
  const plan = ctx.plans.overview();
  if (!plan) {
    return `<p class="muted">No plan yet. Draw your floors in the app; the first paired phone that has a plan shares it here, and every other phone gets a copy.</p>`;
  }
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  return `<p>${escapeHtml(plan.floorNames.join(", ") || "No floors")} · ${count(plan.rooms, "room")} · ${count(plan.radars, "radar")} placed${plan.pictures ? ` · ${count(plan.pictures, "picture")}` : ""}</p>
<p class="muted small">Saved by ${escapeHtml(plan.updatedBy)} on ${dateFormat.format(plan.updatedAt)} (version ${plan.revision}). Every paired phone keeps a copy and gets changes as they're saved.</p>
<div class="row"><span class="muted small">Starting over? This removes the bridge's copy only: phones keep theirs, and the next one to connect shares its plan again.</span><form method="post" action="./">${hidden(ctx, "clear-plan")}<button class="danger">Clear shared plan</button></form></div>`;
}

function historyBody(ctx: AdminContext): string {
  const history = ctx.history;
  if (!history) return `<p class="muted">Not kept.</p>`;
  const count = history.count;
  const oldest = history.oldest;
  const stored =
    count === 0
      ? "Nothing recorded yet."
      : `${count} room visit${count === 1 ? "" : "s"} stored${oldest ? `, since ${dateFormat.format(oldest)}` : ""}.`;
  return `<p>${stored}</p>
<p class="muted small">Which room each person was in, and when: no positions. Kept on this bridge for ${history.keepDays === 1 ? "24 hours" : `${history.keepDays} days`}${ctx.subscriptions ? " (your plan decides: see Plan above)" : ` (change it with ${ctx.insideHomeAssistant ? "the add-on's <strong>history_days</strong> option" : "<code>HISTORY_DAYS</code> in .env"})`}, then deleted. Phones get a day at a time when you open the Activity tab, and don't store it.</p>
<form method="post" action="./" class="row">${hidden(ctx, "clear-history")}<label class="small"><input type="checkbox" name="confirm" value="yes" required> Delete every visit now. This can't be undone.</label><button class="danger">Delete history</button></form>`;
}

function pairPending(ctx: AdminContext, deviceId: string): number | undefined {
  const device = ctx.store.findDevice(deviceId);
  return device && device.pairedAt === null ? 3 : undefined;
}

async function pairBody(ctx: AdminContext, deviceId: string): Promise<string> {
  const device = ctx.store.findDevice(deviceId);
  const back = `<p><a href="./">← Back</a></p>`;
  if (!device) {
    return `${back}<div class="card"><h2>This code has expired</h2><p class="muted">Go back and choose <strong>Pair with a QR code</strong> or <strong>Pair a screen</strong> again.</p></div>`;
  }
  if (device.pairedAt !== null) {
    return `${back}<div class="card"><h2 class="ok">Paired</h2><p>${escapeHtml(device.label)} is connected. You can close this page.</p></div>`;
  }
  const hosts = pairingHosts(ctx.publicHost);
  const relay = ctx.remote.info();
  const screen = device.role === "screen";
  const link = encodePairingLink({
    bridgeId: ctx.store.bridgeId,
    bridgeName: ctx.bridgeName,
    hosts,
    port: ctx.port,
    deviceId: device.id,
    key: device.key,
    ...(relay ? { relay } : {}),
    ...(screen ? { screen: true as const } : {}),
  });
  const qr = (text: string) =>
    QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0F1419", light: "#FFFFFF" } });
  const expires = `Expires in ${formatDuration(PAIRING_TTL_MS - (Date.now() - device.createdAt))}.`;
  if (screen) {
    // The pairing travels after the #, which browsers never send to a server (not even the relay).
    const fragment = `#pair=${encodeURIComponent(link)}`;
    const home = `http://${hosts[0]}:${ctx.port}/app/dashboard${fragment}`;
    const away = relay ? `${relay.url}/app/dashboard${fragment}` : null;
    const block = async (title: string, url: string, note: string) =>
      `<div><h3>${title}</h3><div class="qr">${await qr(url)}</div><p class="muted small">${note}</p><details><summary class="small">Copy the address</summary><p><code>${escapeHtml(url)}</code></p></details></div>`;
    return `${back}<div class="card"><h2>Open this on the wall screen</h2>
<p class="muted">Scan with the tablet's camera, or type the address into its browser. It pairs by itself and this page updates when it's done.</p>
<div class="qrs">${await block("At home", home, "For a tablet or computer on your Wi-Fi.")}${
      away
        ? await block("Anywhere", away, `Through your relay (https). Works at home too, and lets the screen stay on.`)
        : `<div><h3>Anywhere</h3><p class="muted small">Turn on <a href="./#remote">remote access</a> first to get an address that works away from home.</p></div>`
    }</div>
${ctx.dashboardAvailable ? "" : `<p class="warn small">The dashboard isn't built yet: run <code>pnpm --filter @homeradar/mobile build:dashboard</code>, then restart the bridge.</p>`}
<p class="muted small">${expires} Treat these addresses like a password: anyone with one can see who's home. Remove the screen below Wall screens if a tablet goes missing.</p></div>`;
  }
  const svg = await qr(link);
  return `${back}<div class="card"><h2>Scan with HomeRadar</h2>
<p class="muted">On your phone, open HomeRadar, tap <strong>Pair with bridge</strong> and point the camera here. This page updates when it's done.</p>
<div class="qr">${svg}</div>
<p class="muted small">The phone will look for this bridge at ${hosts.map((h) => `<code>${escapeHtml(h)}:${ctx.port}</code>`).join(", ")}${relay ? `, and through your relay <code>${escapeHtml(relayHost(relay))}</code> away from home` : ""}. ${expires}</p>
<details><summary class="small">Can't scan? Copy the pairing link</summary><p><code id="link">${escapeHtml(link)}</code></p><p class="muted small">Paste it in HomeRadar under Pair with bridge → Paste link. Treat it like a password: anyone with it can see who's home.</p></details></div>`;
}

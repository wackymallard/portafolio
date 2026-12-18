/**
 * Browser features the wall screen uses when they're there. Everything here
 * does nothing in the phone app.
 */

type Doc = {
  fullscreenEnabled?: boolean;
  webkitFullscreenEnabled?: boolean;
  fullscreenElement?: unknown;
  webkitFullscreenElement?: unknown;
  documentElement: { requestFullscreen?: () => Promise<void>; webkitRequestFullscreen?: () => void };
  exitFullscreen?: () => Promise<void>;
  webkitExitFullscreen?: () => void;
  visibilityState?: string;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};

function doc(): Doc | null {
  return ((globalThis as { document?: Doc }).document ?? null) as Doc | null;
}

/** The pairing link in the address after #pair=, if the screen was opened with one. */
export function takePairingFromAddress(): string | null {
  const location = (globalThis as { location?: { hash?: string; pathname?: string; search?: string } }).location;
  const hash = location?.hash ?? "";
  const match = /^#pair=(.+)$/.exec(hash);
  if (!match) return null;
  // Don't leave the key in the address bar or the browser's history.
  try {
    (globalThis as { history?: { replaceState(data: unknown, title: string, url: string): void } }).history?.replaceState(
      null,
      "",
      `${location?.pathname ?? ""}${location?.search ?? ""}`,
    );
  } catch {
    // Not allowed here; nothing else to do.
  }
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
}

export function canGoFullscreen(): boolean {
  const d = doc();
  return Boolean(d && (d.fullscreenEnabled || d.webkitFullscreenEnabled));
}

export function isFullscreen(): boolean {
  const d = doc();
  return Boolean(d && (d.fullscreenElement || d.webkitFullscreenElement));
}

export function toggleFullscreen(): void {
  const d = doc();
  if (!d) return;
  if (isFullscreen()) {
    if (d.exitFullscreen) void d.exitFullscreen().catch(() => {});
    else d.webkitExitFullscreen?.();
    return;
  }
  const el = d.documentElement;
  if (el.requestFullscreen) void el.requestFullscreen().catch(() => {});
  else el.webkitRequestFullscreen?.();
}

type WakeLockSentinel = { release(): Promise<void>; addEventListener?(type: string, listener: () => void): void };

/**
 * Keeps the screen on while the dashboard is showing. Browsers allow this only
 * on https pages (the dashboard through your relay); returns false otherwise.
 */
export function keepScreenOn(): { supported: boolean; release(): void } {
  const nav = (globalThis as { navigator?: { wakeLock?: { request(type: "screen"): Promise<WakeLockSentinel> } } }).navigator;
  const secure = (globalThis as { isSecureContext?: boolean }).isSecureContext === true;
  const d = doc();
  if (!nav?.wakeLock || !secure || !d) return { supported: false, release: () => {} };
  let sentinel: WakeLockSentinel | null = null;
  let released = false;
  const request = () => {
    if (released || d.visibilityState === "hidden") return;
    nav.wakeLock!.request("screen").then(
      (s) => {
        if (released) void s.release();
        else sentinel = s;
      },
      () => {},
    );
  };
  // The lock ends whenever the page is hidden: take it again when it's back.
  const onVisible = () => {
    if (d.visibilityState === "visible") request();
  };
  d.addEventListener("visibilitychange", onVisible);
  request();
  return {
    supported: true,
    release: () => {
      released = true;
      d.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release().catch(() => {});
    },
  };
}

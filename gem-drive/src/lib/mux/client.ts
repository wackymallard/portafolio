'use client';
// Browser side of the Mux upload: the video goes straight from the browser to
// Mux (never through our server); our server only creates the upload and
// checks on it. See lib/mux/server.ts for the steps.

export type MuxStage = 'uploading' | 'processing' | 'trimming' | 'ready';
export type MuxProgress = { stage: MuxStage; percent?: number };
export type MuxVideo = { assetId: string; playbackId: string; duration: number; clipStart: number };

export type MuxConfig = { uploads: boolean; passcode: boolean };
let configPromise: Promise<MuxConfig> | null = null;

/** Whether this server uploads videos to Mux (without Mux keys they stay in
 *  the browser), and whether it wants the upload passcode. */
export function muxConfig(): Promise<MuxConfig> {
  configPromise ??= fetch('/api/mux/config')
    .then((r) => (r.ok ? r.json() : {}) as Promise<Partial<MuxConfig>>)
    .then((j) => ({ uploads: !!j.uploads, passcode: !!j.passcode }))
    .catch(() => ({ uploads: false, passcode: false }));
  return configPromise;
}

const PASSCODE_KEY = 'gemdrive:upload-passcode';
export const savedPasscode = () => (typeof localStorage === 'undefined' ? '' : localStorage.getItem(PASSCODE_KEY) ?? '');
export const savePasscode = (v: string) => localStorage.setItem(PASSCODE_KEY, v);

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json as T;
}

function put(url: string, file: Blob, onPercent: (p: number) => void, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onPercent(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error('Upload failed: network error'));
    signal?.addEventListener('abort', () => { xhr.abort(); reject(new Error('Upload cancelled')); });
    xhr.send(file);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Upload a video to Mux and keep only [start, end] seconds of it.
 * Resolves once Mux can play the trimmed video.
 */
export async function uploadToMux(
  file: Blob,
  keep: { start: number; end: number },
  onProgress: (p: MuxProgress) => void,
  opts: { signal?: AbortSignal; pollMs?: number; timeoutMs?: number; passcode?: string } = {},
): Promise<MuxVideo> {
  const auth: Record<string, string> = opts.passcode ? { 'x-upload-passcode': opts.passcode } : {};
  const { uploadId, url } = await api<{ uploadId: string; url: string }>('/api/mux/upload', { method: 'POST', headers: auth });
  onProgress({ stage: 'uploading', percent: 0 });
  await put(url, file, (percent) => onProgress({ stage: 'uploading', percent }), opts.signal);

  const deadline = Date.now() + (opts.timeoutMs ?? 20 * 60_000);
  let clipAssetId: string | undefined;
  for (;;) {
    if (opts.signal?.aborted) throw new Error('Upload cancelled');
    const r = await api<{ stage: MuxStage; clipAssetId?: string } & Partial<MuxVideo>>('/api/mux/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ uploadId, clipAssetId, ...keep }),
    });
    if (r.clipAssetId) clipAssetId = r.clipAssetId;
    onProgress({ stage: r.stage });
    if (r.stage === 'ready') return { assetId: r.assetId!, playbackId: r.playbackId!, duration: r.duration!, clipStart: r.clipStart! };
    if (Date.now() > deadline) throw new Error('Mux is taking too long to process the video. Try again later.');
    await sleep(opts.pollMs ?? 2500);
  }
}

/** A signed, short-lived HLS link for a playback ID. */
export async function muxPlaybackUrl(playbackId: string): Promise<string> {
  const { url } = await api<{ url: string }>(`/api/mux/playback?id=${encodeURIComponent(playbackId)}`);
  return url;
}

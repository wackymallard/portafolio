// Server-only Mux Video helpers. The access token and signing key are read
// from environment variables and never sent to the browser.
//
// Flow for one posted drive:
//   1. createUpload: Mux gives a one-time URL; the browser PUTs the video there.
//   2. processStep (polled by the browser) walks the upload through:
//        uploading -> processing (Mux encodes the raw video)
//        -> trimming (a clip without the hidden start is made from it)
//        -> ready (the clip is encoded; the raw upload is deleted).
//   3. signPlaybackToken: a short-lived link to watch the clip.
// Every asset uses a *signed* playback policy, so nothing can be watched
// without a token from this server.

import { createHash, createSign, timingSafeEqual } from 'node:crypto';

export type MuxEnv = {
  tokenId?: string;
  tokenSecret?: string;
  signingKeyId?: string;
  /** PEM private key, or the base64 of it as Mux's dashboard gives it. */
  signingKey?: string;
  apiBase: string;
  streamBase: string;
};

export function muxEnv(e: Record<string, string | undefined> = process.env): MuxEnv {
  return {
    tokenId: e.MUX_TOKEN_ID || undefined,
    tokenSecret: e.MUX_TOKEN_SECRET || undefined,
    signingKeyId: e.MUX_SIGNING_KEY_ID || undefined,
    signingKey: e.MUX_SIGNING_PRIVATE_KEY || undefined,
    // Overridable only so tests can point at a fake Mux.
    apiBase: (e.MUX_API_BASE || 'https://api.mux.com').replace(/\/$/, ''),
    streamBase: (e.MUX_STREAM_BASE || 'https://stream.mux.com').replace(/\/$/, ''),
  };
}

/** Uploads need both the access token and the signing key: without the key
 *  nothing uploaded could ever be watched. */
export function muxEnabled(env: MuxEnv): boolean {
  return !!(env.tokenId && env.tokenSecret && env.signingKeyId && env.signingKey);
}

// Until there is a login, uploads are protected by a shared passcode
// (UPLOAD_PASSCODE). It is required everywhere except `npm run dev`, so a
// deployed site with Mux keys can't be used by strangers to fill the Mux
// account. Without a passcode set, a non-dev server refuses all uploads.
export type UploadGate = { required: boolean; configured: boolean };

export function uploadGate(e: Record<string, string | undefined> = process.env): UploadGate {
  const configured = !!e.UPLOAD_PASSCODE;
  return { required: configured || e.NODE_ENV !== 'development', configured };
}

const digest = (v: string) => createHash('sha256').update(v).digest();

/** Throws a 401/503 MuxError unless the request may upload. */
export function checkUploadPasscode(request: Request, e: Record<string, string | undefined> = process.env): void {
  const gate = uploadGate(e);
  if (!gate.required) return;
  if (!gate.configured) throw new MuxError('Uploads are turned off: set UPLOAD_PASSCODE on the server to allow them', 503);
  const given = request.headers.get('x-upload-passcode') ?? '';
  // Compare digests so the check takes the same time whatever was typed.
  if (!timingSafeEqual(digest(given), digest(e.UPLOAD_PASSCODE!))) throw new MuxError('Wrong upload passcode', 401);
}

export class MuxError extends Error {
  constructor(message: string, readonly status = 502) { super(message); }
}

type Upload = { id: string; url?: string; status: string; asset_id?: string; error?: { message?: string } };
type Asset = {
  id: string; status: 'preparing' | 'ready' | 'errored'; duration?: number;
  playback_ids?: { id: string; policy: string }[];
  errors?: { type?: string; messages?: string[] };
};

export class MuxClient {
  constructor(private env: MuxEnv, private fetchImpl: typeof fetch = fetch) {
    if (!env.tokenId || !env.tokenSecret) throw new MuxError('Mux access token is not configured', 503);
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const auth = Buffer.from(`${this.env.tokenId}:${this.env.tokenSecret}`).toString('base64');
    const res = await this.fetchImpl(`${this.env.apiBase}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return undefined as T;
    const json = await res.json().catch(() => null) as { data?: T; error?: { messages?: string[] } } | null;
    if (!res.ok) {
      const msg = json?.error?.messages?.join('; ') || res.statusText;
      throw new MuxError(`Mux ${method} ${path.split('/').slice(0, 4).join('/')} failed (${res.status}): ${msg}`, res.status === 404 ? 404 : 502);
    }
    return json!.data as T;
  }

  createUpload(corsOrigin: string) {
    return this.call<Upload>('POST', '/video/v1/uploads', {
      cors_origin: corsOrigin,
      new_asset_settings: { playback_policies: ['signed'], video_quality: 'basic' },
    });
  }
  getUpload(id: string) { return this.call<Upload>('GET', `/video/v1/uploads/${encodeURIComponent(id)}`); }
  getAsset(id: string) { return this.call<Asset>('GET', `/video/v1/assets/${encodeURIComponent(id)}`); }
  createClip(sourceAssetId: string, start: number, end: number) {
    return this.call<Asset>('POST', '/video/v1/assets', {
      inputs: [{ url: `mux://assets/${sourceAssetId}`, start_time: start, end_time: end }],
      playback_policies: ['signed'],
      video_quality: 'basic',
    });
  }
  async deleteAsset(id: string) {
    try { await this.call('DELETE', `/video/v1/assets/${encodeURIComponent(id)}`); }
    catch (e) { if (!(e instanceof MuxError && e.status === 404)) throw e; }
  }
}

export type ProcessInput = {
  uploadId: string;
  /** Part of the video to keep, in seconds of the uploaded video. */
  start: number;
  end: number;
  /** Returned by an earlier step once the clip has been requested. */
  clipAssetId?: string;
};

export type ProcessResult =
  | { stage: 'uploading' | 'processing' }
  | { stage: 'trimming'; clipAssetId: string }
  | { stage: 'ready'; assetId: string; playbackId: string; duration: number; clipStart: number };

const signedId = (a: Asset) => a.playback_ids?.find((p) => p.policy === 'signed')?.id;
const assetError = (a: Asset, what: string) =>
  new MuxError(`Mux could not ${what}: ${a.errors?.messages?.join('; ') || a.errors?.type || 'unknown error'}`, 422);

/** One step of the upload -> trim -> ready walk. Safe to call repeatedly. */
export async function processStep(mux: MuxClient, input: ProcessInput): Promise<ProcessResult> {
  const upload = await mux.getUpload(input.uploadId);

  if (input.clipAssetId) {
    const clip = await mux.getAsset(input.clipAssetId);
    if (clip.status === 'errored') throw assetError(clip, 'trim the video');
    if (clip.status !== 'ready') return { stage: 'trimming', clipAssetId: clip.id };
    const playbackId = signedId(clip);
    if (!playbackId) throw new MuxError('The trimmed video has no signed playback ID');
    // The raw upload may show where the driver lives: delete it now that the
    // trimmed copy exists.
    if (upload.asset_id && upload.asset_id !== clip.id) await mux.deleteAsset(upload.asset_id);
    return { stage: 'ready', assetId: clip.id, playbackId, duration: clip.duration ?? 0, clipStart: Math.max(0, input.start) };
  }

  if (upload.status === 'waiting') return { stage: 'uploading' };
  if (upload.status !== 'asset_created' || !upload.asset_id) {
    throw new MuxError(`Upload ${upload.status}${upload.error?.message ? `: ${upload.error.message}` : ''}`, 422);
  }
  const source = await mux.getAsset(upload.asset_id);
  if (source.status === 'errored') throw assetError(source, 'process the video');
  if (source.status !== 'ready') return { stage: 'processing' };

  const dur = source.duration ?? 0;
  const start = Math.max(0, input.start);
  const end = Math.min(dur, input.end);
  if (end - start < 1) {
    await mux.deleteAsset(source.id);
    throw new MuxError('The video does not cover the published part of the drive. Check the GPS offset.', 422);
  }
  // Nothing to cut: keep the asset as it is.
  if (start < 0.05 && end > dur - 0.05) {
    const playbackId = signedId(source);
    if (!playbackId) throw new MuxError('The video has no signed playback ID');
    return { stage: 'ready', assetId: source.id, playbackId, duration: dur, clipStart: 0 };
  }
  const clip = await mux.createClip(source.id, start, end);
  return { stage: 'trimming', clipAssetId: clip.id };
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** A Mux playback token (RS256 JWT). aud: v = video, t = thumbnail. */
export function signPlaybackToken(env: MuxEnv, playbackId: string, opts: { aud?: 'v' | 't'; ttl?: number; now?: number } = {}): string {
  if (!env.signingKeyId || !env.signingKey) throw new MuxError('Mux signing key is not configured', 503);
  const pem = env.signingKey.includes('-----BEGIN') ? env.signingKey : Buffer.from(env.signingKey, 'base64').toString('utf8');
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: env.signingKeyId };
  const payload = { sub: playbackId, aud: opts.aud ?? 'v', exp: now + (opts.ttl ?? 6 * 3600), kid: env.signingKeyId };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = createSign('RSA-SHA256').update(body).sign(pem);
  return `${body}.${b64url(sig)}`;
}

/** Playback IDs are short base62-ish strings; refuse anything else. */
export const validPlaybackId = (id: string) => /^[A-Za-z0-9]{10,80}$/.test(id);

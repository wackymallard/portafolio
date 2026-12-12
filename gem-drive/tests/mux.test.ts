import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { MuxClient, MuxError, type MuxEnv, checkUploadPasscode, muxEnabled, muxEnv, processStep, signPlaybackToken, uploadGate } from '../src/lib/mux/server';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();

const env: MuxEnv = {
  tokenId: 'tok', tokenSecret: 'sec', signingKeyId: 'kid123', signingKey: Buffer.from(pem).toString('base64'),
  apiBase: 'https://api.test', streamBase: 'https://stream.test',
};

/** A tiny in-memory Mux: just the endpoints the app uses. */
function fakeMux() {
  const uploads: Record<string, { status: string; asset_id?: string }> = { up1: { status: 'waiting' } };
  const assets: Record<string, { status: string; duration: number; playback_ids: { id: string; policy: string }[] }> = {};
  const calls: string[] = [];
  let n = 0;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.replace(env.apiBase, '');
    calls.push(`${init.method} ${path}`);
    assert.equal((init.headers as Record<string, string>).Authorization, `Basic ${Buffer.from('tok:sec').toString('base64')}`);
    const ok = (data: unknown, status = 200) => new Response(JSON.stringify({ data }), { status });
    let m;
    if ((m = path.match(/^\/video\/v1\/uploads\/(\w+)$/))) return ok({ id: m[1], ...uploads[m[1]] });
    if ((m = path.match(/^\/video\/v1\/assets\/(\w+)$/))) {
      if (!assets[m[1]]) return new Response(JSON.stringify({ error: { messages: ['not found'] } }), { status: 404 });
      if (init.method === 'DELETE') { delete assets[m[1]]; return new Response(null, { status: 204 }); }
      return ok({ id: m[1], ...assets[m[1]] });
    }
    if (path === '/video/v1/assets' && init.method === 'POST') {
      const body = JSON.parse(String(init.body));
      assert.deepEqual(body.playback_policies, ['signed']);
      const id = `clip${++n}`;
      const { start_time, end_time } = body.inputs[0];
      assets[id] = { status: 'preparing', duration: end_time - start_time, playback_ids: [{ id: `pb${id}`, policy: 'signed' }] };
      return ok({ id, status: 'preparing' }, 201);
    }
    throw new Error('unexpected ' + path);
  }) as unknown as typeof fetch;
  return { uploads, assets, calls, client: new MuxClient(env, fetchImpl) };
}

test('upload is walked through processing and trimming, and the raw upload is deleted', async () => {
  const m = fakeMux();
  const keep = { uploadId: 'up1', start: 12.5, end: 80 };
  assert.deepEqual(await processStep(m.client, keep), { stage: 'uploading' });

  m.uploads.up1 = { status: 'asset_created', asset_id: 'raw1' };
  m.assets.raw1 = { status: 'preparing', duration: 95, playback_ids: [{ id: 'pbraw', policy: 'signed' }] };
  assert.deepEqual(await processStep(m.client, keep), { stage: 'processing' });

  m.assets.raw1.status = 'ready';
  const t = await processStep(m.client, keep);
  assert.equal(t.stage, 'trimming');
  const clipAssetId = (t as { clipAssetId: string }).clipAssetId;
  assert.equal(m.assets[clipAssetId].duration, 67.5);

  assert.equal((await processStep(m.client, { ...keep, clipAssetId })).stage, 'trimming');
  assert.ok(m.assets.raw1, 'raw upload kept until the clip is ready');

  m.assets[clipAssetId].status = 'ready';
  const r = await processStep(m.client, { ...keep, clipAssetId });
  assert.deepEqual(r, { stage: 'ready', assetId: clipAssetId, playbackId: `pb${clipAssetId}`, duration: 67.5, clipStart: 12.5 });
  assert.equal(m.assets.raw1, undefined, 'raw upload deleted');
  // Polling again after it is deleted still works.
  assert.equal((await processStep(m.client, { ...keep, clipAssetId })).stage, 'ready');
});

test('no clip is made when the whole video is kept; the end is clamped to the video', async () => {
  const m = fakeMux();
  m.uploads.up1 = { status: 'asset_created', asset_id: 'raw1' };
  m.assets.raw1 = { status: 'ready', duration: 40, playback_ids: [{ id: 'pbraw', policy: 'signed' }] };
  const r = await processStep(m.client, { uploadId: 'up1', start: -3, end: 55 });
  assert.deepEqual(r, { stage: 'ready', assetId: 'raw1', playbackId: 'pbraw', duration: 40, clipStart: 0 });
  assert.ok(!m.calls.some((c) => c.startsWith('POST /video/v1/assets')));
});

test('a video that misses the published part is rejected and deleted', async () => {
  const m = fakeMux();
  m.uploads.up1 = { status: 'asset_created', asset_id: 'raw1' };
  m.assets.raw1 = { status: 'ready', duration: 30, playback_ids: [{ id: 'pbraw', policy: 'signed' }] };
  await assert.rejects(processStep(m.client, { uploadId: 'up1', start: 45, end: 90 }), /does not cover/);
  assert.equal(m.assets.raw1, undefined);
});

test('playback tokens are valid RS256 JWTs for Mux', () => {
  const now = Date.UTC(2026, 11, 12);
  const token = signPlaybackToken(env, 'pbABC123xyz', { now, ttl: 600 });
  const [h, p, sig] = token.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString());
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  assert.deepEqual(header, { alg: 'RS256', typ: 'JWT', kid: 'kid123' });
  assert.equal(payload.sub, 'pbABC123xyz');
  assert.equal(payload.aud, 'v');
  assert.equal(payload.exp, now / 1000 + 600);
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, 'base64url')));
  // A raw PEM works as well as Mux's base64 form.
  assert.equal(signPlaybackToken({ ...env, signingKey: pem }, 'pbABC123xyz', { now, ttl: 600 }), token);
});

test('Mux is only enabled with both the access token and the signing key', () => {
  assert.equal(muxEnabled(muxEnv({})), false);
  assert.equal(muxEnabled(muxEnv({ MUX_TOKEN_ID: 'a', MUX_TOKEN_SECRET: 'b' })), false);
  assert.equal(muxEnabled(muxEnv({ MUX_TOKEN_ID: 'a', MUX_TOKEN_SECRET: 'b', MUX_SIGNING_KEY_ID: 'c', MUX_SIGNING_PRIVATE_KEY: 'd' })), true);
  assert.equal(muxEnv({}).apiBase, 'https://api.mux.com');
});

test('uploads need the passcode everywhere except npm run dev', () => {
  const req = (code?: string) => new Request('http://x/api/mux/upload', { method: 'POST', headers: code ? { 'x-upload-passcode': code } : {} });
  const status = (fn: () => void) => { try { fn(); return 200; } catch (e) { return (e as MuxError).status; } };

  // Development without a passcode: open, for local testing.
  assert.deepEqual(uploadGate({ NODE_ENV: 'development' }), { required: false, configured: false });
  assert.equal(status(() => checkUploadPasscode(req(), { NODE_ENV: 'development' })), 200);
  // Production without a passcode: uploads are refused outright.
  assert.equal(status(() => checkUploadPasscode(req('anything'), { NODE_ENV: 'production' })), 503);
  // With a passcode: only the right one works, in production and in dev.
  for (const NODE_ENV of ['production', 'development']) {
    const e = { NODE_ENV, UPLOAD_PASSCODE: 'tacos-at-midnight' };
    assert.equal(status(() => checkUploadPasscode(req(), e)), 401);
    assert.equal(status(() => checkUploadPasscode(req('tacos'), e)), 401);
    assert.equal(status(() => checkUploadPasscode(req('tacos-at-midnight'), e)), 200);
  }
});

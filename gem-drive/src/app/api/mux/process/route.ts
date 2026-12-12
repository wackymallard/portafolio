import { MuxClient, MuxError, checkUploadPasscode, muxEnabled, muxEnv, processStep } from '@/lib/mux/server';
import { errorResponse } from '../_respond';

const ID = /^[A-Za-z0-9]{8,80}$/;

export async function POST(request: Request) {
  try {
    const env = muxEnv();
    if (!muxEnabled(env)) throw new MuxError('Mux is not configured on this server', 503);
    checkUploadPasscode(request);
    const b = await request.json().catch(() => null) as Record<string, unknown> | null;
    const uploadId = String(b?.uploadId ?? '');
    const clipAssetId = b?.clipAssetId == null ? undefined : String(b.clipAssetId);
    const start = Number(b?.start), end = Number(b?.end);
    if (!ID.test(uploadId) || (clipAssetId && !ID.test(clipAssetId)) || !isFinite(start) || !isFinite(end) || end <= start) {
      throw new MuxError('Bad request', 400);
    }
    return Response.json(await processStep(new MuxClient(env), { uploadId, clipAssetId, start, end }));
  } catch (e) {
    return errorResponse(e);
  }
}

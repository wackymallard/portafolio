// There is no login yet, so uploads need the shared UPLOAD_PASSCODE (except
// in `npm run dev`). Replace this with a real login check.
import { MuxClient, MuxError, checkUploadPasscode, muxEnabled, muxEnv } from '@/lib/mux/server';
import { errorResponse } from '../_respond';

export async function POST(request: Request) {
  try {
    const env = muxEnv();
    if (!muxEnabled(env)) throw new MuxError('Mux is not configured on this server', 503);
    checkUploadPasscode(request);
    const origin = request.headers.get('origin') ?? new URL(request.url).origin;
    const upload = await new MuxClient(env).createUpload(origin);
    return Response.json({ uploadId: upload.id, url: upload.url });
  } catch (e) {
    return errorResponse(e);
  }
}

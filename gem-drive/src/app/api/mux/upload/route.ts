// PROTOTYPE: there is no login yet, so anyone who can reach this server can
// upload to the Mux account it is configured with. Only set the Mux keys on
// a deployment you don't share publicly until login is added.
import { MuxClient, MuxError, muxEnabled, muxEnv } from '@/lib/mux/server';
import { errorResponse } from '../_respond';

export async function POST(request: Request) {
  try {
    const env = muxEnv();
    if (!muxEnabled(env)) throw new MuxError('Mux is not configured on this server', 503);
    const origin = request.headers.get('origin') ?? new URL(request.url).origin;
    const upload = await new MuxClient(env).createUpload(origin);
    return Response.json({ uploadId: upload.id, url: upload.url });
  } catch (e) {
    return errorResponse(e);
  }
}

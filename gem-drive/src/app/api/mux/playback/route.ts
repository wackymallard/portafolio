// PROTOTYPE: this signs a link for any playback ID it's given. With a real
// database it must first check that the drive is live and the viewer is
// allowed to watch it. Raw uploads are safe either way: their playback IDs
// never leave the server.
import { MuxError, muxEnv, signPlaybackToken, validPlaybackId } from '@/lib/mux/server';
import { errorResponse } from '../_respond';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const id = new URL(request.url).searchParams.get('id') ?? '';
    if (!validPlaybackId(id)) throw new MuxError('Bad playback ID', 400);
    const env = muxEnv();
    const token = signPlaybackToken(env, id);
    return Response.json(
      { url: `${env.streamBase}/${id}.m3u8?token=${token}` },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}

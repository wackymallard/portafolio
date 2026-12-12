import { muxEnabled, muxEnv } from '@/lib/mux/server';

export const dynamic = 'force-dynamic';

/** Tells the post page whether videos go to Mux or stay in the browser. */
export async function GET() {
  return Response.json({ uploads: muxEnabled(muxEnv()) });
}

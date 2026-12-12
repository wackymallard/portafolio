import { muxEnabled, muxEnv, uploadGate } from '@/lib/mux/server';

export const dynamic = 'force-dynamic';

/** Tells the post page whether videos go to Mux or stay in the browser. */
export async function GET() {
  const gate = uploadGate();
  return Response.json({
    uploads: muxEnabled(muxEnv()) && (!gate.required || gate.configured),
    passcode: gate.required,
  });
}

import { MuxError } from '@/lib/mux/server';

export function errorResponse(e: unknown) {
  if (e instanceof MuxError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: 'Unexpected error talking to Mux' }, { status: 500 });
}

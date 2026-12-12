'use client';
import { useEffect, useState } from 'react';

/**
 * The prototype keeps its data in the browser, so pages render only after
 * the browser has loaded. With a real backend this goes away.
 */
export default function ClientGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? <>{children}</> : <div className="loading">Loading…</div>;
}

'use client';
import { useState } from 'react';
import { report } from '@/lib/data/store';
import type { Report } from '@/lib/data/types';

const REASONS = ['Spam', 'Dangerous driving', 'Shows private information', 'Not a real place', 'Harassment or hate', 'Something else'];

export default function ReportButton({ type, id, label = 'Report' }: { type: Report['targetType']; id: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return <span className="tiny muted">Reported. Thanks.</span>;
  if (!open) return <button className="btn small" onClick={() => setOpen(true)}>⚑ {label}</button>;
  return (
    <span className="row">
      <select defaultValue="" onChange={(e) => { if (e.target.value) { report(type, id, e.target.value); setDone(true); } }} style={{ width: 'auto' }} aria-label="Reason">
        <option value="" disabled>Why are you reporting this?</option>
        {REASONS.map((r) => <option key={r}>{r}</option>)}
      </select>
      <button className="btn small" onClick={() => setOpen(false)}>Cancel</button>
    </span>
  );
}

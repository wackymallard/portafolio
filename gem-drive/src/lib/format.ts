import { useEffect, useState } from 'react';
import type { Units } from './hud/render';

export function timeAgo(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function clockTime(sec: number): string {
  sec = Math.max(0, sec);
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

export function distance(m: number, units: Units): string {
  if (units === 'imperial') {
    const mi = m / 1609.344;
    return mi < 0.1 ? `${Math.round(m * 3.28084 / 50) * 50} ft` : `${mi.toFixed(1)} mi`;
  }
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
}

export const compact = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/** Units preference, remembered in the browser. */
export function useUnits(): [Units, (u: Units) => void] {
  const [units, setUnits] = useState<Units>('metric');
  useEffect(() => {
    const saved = localStorage.getItem('gemdrive:units');
    if (saved === 'imperial' || saved === 'metric') setUnits(saved);
  }, []);
  return [units, (u: Units) => { localStorage.setItem('gemdrive:units', u); setUnits(u); }];
}

'use client';
import { useState } from 'react';
import { createCollection, toggleInCollection, useDB } from '@/lib/data/store';

/** Add or remove a gem from the current user's collections. */
export default function CollectionPicker({ gemId }: { gemId: string }) {
  const db = useDB();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const mine = db.collections.filter((c) => c.userId === db.meId);
  const inCount = mine.filter((c) => c.gemIds.includes(gemId)).length;
  if (!open) return <button className={`btn ${inCount ? 'on' : ''}`} onClick={() => setOpen(true)}>📚 {inCount ? `In ${inCount} collection${inCount > 1 ? 's' : ''}` : 'Add to collection'}</button>;
  return (
    <div className="card stack" style={{ width: '100%' }}>
      <div className="row spread"><b>Your collections</b><button className="btn small" onClick={() => setOpen(false)}>Done</button></div>
      {mine.map((c) => (
        <label key={c.id} className="row small" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={c.gemIds.includes(gemId)} onChange={() => toggleInCollection(c.id, gemId)} />
          {c.name} <span className="muted">({c.gemIds.length})</span>
        </label>
      ))}
      <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) { createCollection(name, '', true, gemId); setName(''); } }}>
        <input type="text" placeholder="New collection name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={!name.trim()}>Create</button>
      </form>
    </div>
  );
}

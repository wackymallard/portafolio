'use client';
// Post a drive in four steps: files -> privacy -> destination -> details.
// The privacy cut is applied to the GPS track here. When the server has Mux
// keys, the video is uploaded to Mux and the same part is cut from it there
// (signed playback only; the uncut upload is deleted). Without Mux keys the
// video stays in this browser. Plate and face blurring is not built yet.

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import CityMap from '@/components/CityMap';
import HudPlayer from '@/components/HudPlayer';
import { CITY_NAME, CITY_REF, EDGES, N, cityStreetAt, nearestSpot, nodeId, routeToSpot, spotAddress } from '@/lib/city/city';
import { haversine, llToXY, rng, xyToLL } from '@/lib/geo';
import { ALL_LAYERS, HUD_H, HUD_W, HudRenderer } from '@/lib/hud/render';
import { Track, annotateStreets, buildTrackFromRoute, cropTrack, nearestS, parseGpx, stateAt, startT, endT } from '@/lib/hud/track';
import { createGem, liveGems, publishDrive, useDB } from '@/lib/data/store';
import { trackCoords } from '@/lib/data/tracks';
import { CATEGORIES, type Category, type Gem } from '@/lib/data/types';
import { clockTime, distance, useUnits } from '@/lib/format';
import { type MuxProgress, muxConfig, savePasscode, savedPasscode, uploadToMux } from '@/lib/mux/client';

const MUX_STAGE: Record<MuxProgress['stage'], string> = {
  uploading: 'Uploading video', processing: 'Mux is processing the video',
  trimming: 'Cutting the hidden start from the video', ready: 'Video ready',
};

type Step = 1 | 2 | 3 | 4;
const STEP_NAMES = ['Files', 'Privacy', 'Destination', 'Details'];

/** A made-up drive through the sample city, for trying the flow without files. */
function randomSampleTrack(): Track {
  const r = rng(Date.now() & 0xffffffff);
  const from = nodeId(Math.floor(r() * N), Math.floor(r() * N));
  let edge = EDGES[Math.floor(r() * EDGES.length)];
  while (edge.a === from || edge.b === from) edge = EDGES[Math.floor(r() * EDGES.length)];
  const { corners, segments } = routeToSpot(from, { a: edge.a, b: edge.b, f: 0.3 + r() * 0.4 });
  return buildTrackFromRoute(corners, segments, {
    name: 'My drive', destination: null, ref: CITY_REF, startTime: Date.now() - 3600000, driverFactor: 0.9 + r() * 0.15,
  });
}

async function makeThumbnail(track: Track, videoUrl: string | null, offset: number): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = HUD_W; canvas.height = HUD_H;
  const renderer = new HudRenderer(canvas.getContext('2d')!, { units: 'metric', horizon: 0.46, layers: ALL_LAYERS });
  const t = startT(track) + (endT(track) - startT(track)) * 0.6;
  let video: HTMLVideoElement | null = null;
  if (videoUrl) {
    video = document.createElement('video');
    video.muted = true;
    video.src = videoUrl;
    await new Promise<void>((res) => { video!.onloadeddata = () => res(); video!.onerror = () => res(); });
    await new Promise<void>((res) => { video!.onseeked = () => res(); video!.currentTime = Math.max(0, t - offset); setTimeout(res, 2000); });
  }
  renderer.draw(track, stateAt(track, t), video);
  const small = document.createElement('canvas');
  small.width = 480; small.height = 270;
  small.getContext('2d')!.drawImage(canvas, 0, 0, 480, 270);
  return small.toDataURL('image/jpeg', 0.72);
}

export default function PostPage() {
  const db = useDB();
  const router = useRouter();
  const [units] = useUnits();
  const [step, setStep] = useState<Step>(1);
  const [video, setVideo] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [track, setTrack] = useState<Track | null>(null);
  const [trackName, setTrackName] = useState('');
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [hideStart, setHideStart] = useState(300);
  const [safeConfirm, setSafeConfirm] = useState(false);
  const [gemChoice, setGemChoice] = useState<string | 'new' | null>(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('gem') : null);
  const [newGem, setNewGem] = useState({ name: '', category: 'food' as Category, description: '', tags: '' });
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [muxOn, setMuxOn] = useState(false);
  const [needPasscode, setNeedPasscode] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [muxProgress, setMuxProgress] = useState<MuxProgress | null>(null);
  // Mux upload done but publishing failed later: don't upload again on retry.
  const [muxDone, setMuxDone] = useState<{ key: string; mux: { assetId: string; playbackId: string }; offset: number } | null>(null);
  useEffect(() => {
    muxConfig().then((c) => { setMuxOn(c.uploads); setNeedPasscode(c.uploads && c.passcode); });
    setPasscode(savedPasscode());
  }, []);

  // Gems near the end of the drive, closest first.
  const endLL = useMemo(() => {
    if (!track) return null;
    const p = track.path[track.path.length - 1];
    return xyToLL(p.x, p.y, track.ref);
  }, [track]);
  const nearby = useMemo(() => (endLL ? liveGems(db)
    .map((g) => ({ g, d: haversine(endLL, g.location) }))
    .filter((x) => x.d < 400)
    .sort((a, b) => a.d - b.d) : []), [db, endLL]);
  const chosenGem: Gem | undefined = gemChoice && gemChoice !== 'new' ? db.gems.find((g) => g.id === gemChoice) : undefined;

  // The part of the drive that gets published: from the privacy cut to the gem.
  const published = useMemo(() => {
    if (!track) return null;
    let sEnd = track.length;
    if (chosenGem) {
      const p = llToXY(chosenGem.location.lat, chosenGem.location.lon, track.ref);
      const near = nearestS(track, p);
      if (near.dist < 400) sEnd = near.s;
    }
    const s0 = Math.min(hideStart, Math.max(0, sEnd - 200));
    return { track: cropTrack(track, s0, sEnd), hidden: s0 };
  }, [track, hideStart, chosenGem]);

  const loadGpx = async (file: File) => {
    setError(null);
    try {
      // GPX files have no street names: look them up on the map (the sample
      // city here; OpenStreetMap for real cities later).
      const tr = annotateStreets(parseGpx(await file.text(), file.name.replace(/\.gpx$/i, '')), cityStreetAt);
      if (tr.length < 400) throw new Error('This drive is shorter than 400 m. There is not enough to show after hiding the start.');
      setTrack(tr);
      setTrackName(file.name);
    } catch (e) {
      setError(`Could not read ${file.name}: ${(e as Error).message}`);
    }
  };
  const loadVideo = (file: File) => {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const url = URL.createObjectURL(file);
    setVideo(file);
    setVideoUrl(url);
    setVideoDuration(null);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => setVideoDuration(isFinite(probe.duration) ? probe.duration : null);
    probe.src = url;
  };
  const useSample = () => {
    setTrack(randomSampleTrack());
    setTrackName(`Sample drive through ${CITY_NAME}`);
    setError(null);
  };

  const publish = async () => {
    if (!published) return;
    setBusy(true);
    try {
      // Video first, so a failed upload doesn't leave a new gem behind.
      let mux: { assetId: string; playbackId: string } | undefined;
      let videoOffset = videoUrl ? offset : 0;
      if (muxOn && video) {
        const S = published.track.samples;
        // Track time = video time + offset; keep the video for the published part only.
        const keep = { start: S[0].t - offset, end: S[S.length - 1].t - offset };
        const key = `${video.name}:${video.size}:${keep.start}:${keep.end}`;
        let done = muxDone?.key === key ? muxDone : null;
        if (!done) {
          const v = await uploadToMux(video, keep, setMuxProgress, { passcode: needPasscode ? passcode : undefined });
          if (needPasscode) savePasscode(passcode);
          done = { key, mux: { assetId: v.assetId, playbackId: v.playbackId }, offset: offset + v.clipStart };
          setMuxDone(done);
        }
        // The trimmed video starts clipStart seconds into the original.
        mux = done.mux;
        videoOffset = done.offset;
      }
      let gemId = chosenGem?.id;
      let destName = chosenGem?.name ?? newGem.name;
      if (!gemId) {
        const pt = published.track;
        const end = pt.path[pt.path.length - 1];
        const loc = xyToLL(end.x, end.y, pt.ref);
        // Name the street if the drive ends in the sample city.
        const cityXY = llToXY(loc.lat, loc.lon, CITY_REF);
        const near = nearestSpot(cityXY);
        gemId = createGem({
          name: newGem.name.trim(), category: newGem.category, description: newGem.description.trim(),
          tags: newGem.tags.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean),
          location: loc, address: near.dist < 60 ? spotAddress(near.spot) : `${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}`,
        });
        destName = newGem.name.trim();
      }
      const finalTrack = { ...published.track, name: title, destination: destName };
      const thumbnail = await makeThumbnail(finalTrack, videoUrl, offset);
      const id = await publishDrive({
        gemId, title, description, track: finalTrack, video: mux ? null : video, mux, videoOffset,
        hiddenStart: Math.round(published.hidden), thumbnail,
      });
      router.push(`/drive/${id}`);
    } catch (e) {
      setError(`Could not publish: ${(e as Error).message}`);
      setMuxProgress(null);
      setBusy(false);
    }
  };

  const canNext: Record<Step, boolean> = {
    1: !!track,
    2: safeConfirm,
    3: !!chosenGem || (gemChoice === 'new' && newGem.name.trim().length > 1),
    4: title.trim().length > 3 && !(muxOn && video && needPasscode && !passcode),
  };

  const destLabel = chosenGem?.name ?? (newGem.name || 'Destination');
  const previewTrack = useMemo(() => (track ? { ...track, destination: 'End of drive' } : null), [track]);
  const finalPreview = useMemo(() => (published ? { ...published.track, destination: destLabel } : null), [published, destLabel]);

  const hiddenCoords = useMemo(() => {
    if (!track || !published) return [];
    return trackCoords(cropTrack(track, 0, Math.max(1, published.hidden)));
  }, [track, published]);

  return (
    <main className="container stack" style={{ maxWidth: 820 }}>
      <h1>Post a drive</h1>
      <div className="steps">{STEP_NAMES.map((n, i) => <span key={n} className={`s ${i < step ? 'on' : ''}`} title={n} />)}</div>
      <div className="small muted">Step {step} of 4: {STEP_NAMES[step - 1]}</div>
      {error && <div className="notice warn">{error}</div>}

      {step === 1 && (
        <section className="stack">
          <div className="notice">Post after you drive, never while driving. Use a mounted dash cam or phone.</div>
          <label className={`dropzone ${track ? 'done' : ''}`}>
            <input type="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" onChange={(e) => e.target.files?.[0] && loadGpx(e.target.files[0])} />
            <b>{track ? `✓ ${trackName}` : '1. GPS track (GPX file)'}</b>
            <span className="small muted">{track ? `${distance(track.length, units)} · ${clockTime(endT(track) - startT(track))}` : 'Most dash cams and GPS logger apps can export one.'}</span>
          </label>
          <label className={`dropzone ${video ? 'done' : ''}`}>
            <input type="file" accept="video/*" onChange={(e) => e.target.files?.[0] && loadVideo(e.target.files[0])} />
            <b>{video ? `✓ ${video.name}` : '2. Dash cam video (optional)'}</b>
            <span className="small muted">{video ? `${(video.size / 1e6).toFixed(1)} MB` : 'Without a video, the drive is shown as a drawn road scene.'}</span>
          </label>
          <div className="row"><span className="small muted">No files handy?</span><button className="btn small" onClick={useSample}>Use a sample drive</button></div>
          {track && videoUrl && videoDuration != null && Math.abs(videoDuration - (endT(track) - startT(track))) > 10 && (
            <div className="notice warn">
              The video is {clockTime(videoDuration)} long but the GPS track is {clockTime(endT(track) - startT(track))}. Parts of the drive without video are shown as a drawn road scene. Check you picked files from the same drive.
            </div>
          )}
          {track && videoUrl && (
            <div className="stack">
              <label className="field">GPS offset (seconds): move until the overlay matches the video. If the GPS started 10 s before the video, use 10.
                <input type="number" step={0.5} value={offset} onChange={(e) => setOffset(Number(e.target.value) || 0)} style={{ width: 120 }} />
              </label>
            </div>
          )}
          {previewTrack && <HudPlayer track={previewTrack} videoUrl={videoUrl} videoOffset={offset} />}
        </section>
      )}

      {step === 2 && track && published && (
        <section className="stack">
          <p>Drives often start at home. The start of your route is cut from the published drive, both the GPS and the part of the video it covers.</p>
          <label className="field">Hide the first {distance(hideStart, units)} of the route
            <input type="range" min={0} max={Math.min(1000, Math.max(0, track.length - 300))} step={50} value={hideStart}
              onChange={(e) => setHideStart(Number(e.target.value))} style={{ accentColor: 'var(--accent)' }} />
          </label>
          <CityMap gems={[]} fit="content" style={{ height: 320 }} routes={[
            { id: 'hidden', coords: hiddenCoords, color: '#ff5a5f', faded: true },
            { id: 'published', coords: trackCoords(published.track) },
          ]} />
          <div className="small muted"><span style={{ color: 'var(--red)' }}>━</span> hidden · <span style={{ color: 'var(--accent)' }}>━</span> published</div>
          <div className="notice warn">
            Not in this prototype yet: automatic blurring of license plates and faces. That needs the video processing server (Phase 2 of the plan). Don’t share real footage of other people publicly until it is in place.
          </div>
          <label className="row small" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={safeConfirm} onChange={(e) => setSafeConfirm(e.target.checked)} />
            I recorded this with a mounted camera and am posting it after driving.
          </label>
        </section>
      )}

      {step === 3 && track && (
        <section className="stack">
          <p>Where did this drive take you?</p>
          {nearby.map(({ g, d }) => (
            <label key={g.id} className={`card row ${gemChoice === g.id ? 'on' : ''}`} style={{ cursor: 'pointer', borderColor: gemChoice === g.id ? 'var(--accent)' : undefined }}>
              <input type="radio" name="gem" checked={gemChoice === g.id} onChange={() => setGemChoice(g.id)} />
              <div className="grow"><b>{g.name}</b><div className="small muted">{g.address} · {distance(d, units)} from the end of your drive</div></div>
            </label>
          ))}
          {!nearby.length && <p className="small muted">No gems near the end of this drive yet. Add it as a new one.</p>}
          <label className="card row" style={{ cursor: 'pointer', borderColor: gemChoice === 'new' ? 'var(--accent)' : undefined }}>
            <input type="radio" name="gem" checked={gemChoice === 'new'} onChange={() => setGemChoice('new')} />
            <b>A new gem at the end of the drive</b>
          </label>
          {gemChoice === 'new' && (
            <div className="card stack">
              <label className="field">Name<input type="text" value={newGem.name} onChange={(e) => setNewGem({ ...newGem, name: e.target.value })} placeholder="e.g. Corner Dumpling Window" /></label>
              <div className="chips">
                {CATEGORIES.map((c) => (
                  <button type="button" key={c.id} className={`chip ${newGem.category === c.id ? 'on' : ''}`} onClick={() => setNewGem({ ...newGem, category: c.id })}>{c.icon} {c.label}</button>
                ))}
              </div>
              <label className="field">What makes it a gem?<textarea value={newGem.description} onChange={(e) => setNewGem({ ...newGem, description: e.target.value })} placeholder="What to order, when to go, how to find the entrance…" /></label>
              <label className="field">Tags (comma separated)<input type="text" value={newGem.tags} onChange={(e) => setNewGem({ ...newGem, tags: e.target.value })} placeholder="cheap eats, late night" /></label>
            </div>
          )}
        </section>
      )}

      {step === 4 && published && (
        <section className="stack">
          <label className="field">Title<input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. The best dumplings are behind a laundromat" /></label>
          <label className="field">Description<textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Tips for the drive: where to turn, where to park…" /></label>
          <div className="card small stack" style={{ gap: 4 }}>
            <b>Ready to publish</b>
            <span className="muted">Destination: {chosenGem?.name ?? newGem.name}</span>
            <span className="muted">Published drive: {distance(published.track.length, units)}, {clockTime(endT(published.track) - startT(published.track))}, first {distance(published.hidden, units)} hidden</span>
            <span className="muted">{video ? `Video: ${video.name}` : 'No video: shown as a drawn road scene'}</span>
            {video && <span className="muted">{muxOn
              ? 'The video is uploaded to Mux privately; the hidden start is cut from it there and the uncut upload is deleted.'
              : 'The video stays in this browser.'}</span>}
          </div>
          {muxOn && video && needPasscode && (
            <label className="field">Upload passcode (ask whoever runs this site)
              <input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} autoComplete="off" style={{ width: 240 }} />
            </label>
          )}
          {muxProgress && (
            <div className="card small" role="status">
              {MUX_STAGE[muxProgress.stage]}{muxProgress.percent != null && muxProgress.stage === 'uploading' ? ` ${muxProgress.percent}%` : muxProgress.stage === 'ready' ? '' : '…'}
              {muxProgress.stage !== 'ready' && <span className="muted"> Keep this page open.</span>}
            </div>
          )}
          {finalPreview && <HudPlayer track={finalPreview} videoUrl={videoUrl} videoOffset={offset} />}
        </section>
      )}

      <div className="row spread">
        <button className="btn" disabled={step === 1 || busy} onClick={() => setStep((step - 1) as Step)}>← Back</button>
        {step < 4
          ? <button className="btn primary" disabled={!canNext[step]} onClick={() => setStep((step + 1) as Step)}>Next →</button>
          : <button className="btn primary" disabled={!canNext[4] || busy} onClick={publish}>{busy ? 'Publishing…' : 'Publish drive'}</button>}
      </div>
      {step === 1 && <p className="tiny muted">{muxOn
        ? 'Your GPS file stays in this browser. The video is uploaded to Mux when you publish.'
        : 'In this prototype your files stay in this browser; nothing is uploaded.'}</p>}
    </main>
  );
}

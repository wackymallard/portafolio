'use client';
// Plays a drive with the navigation overlay drawn live on top. The overlay
// is drawn in the player instead of being baked into the video, so it can
// be switched off and changed later without re-encoding.

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ALL_LAYERS, HUD_H, HUD_W, HudRenderer, Layers } from '@/lib/hud/render';
import { Track, endT, startT, stateAt } from '@/lib/hud/track';
import { clockTime, useUnits } from '@/lib/format';

export type PlayerHandle = {
  /** Current position in track time (seconds). */
  trackTime: () => number;
  seekTrack: (t: number) => void;
  pause: () => void;
};

type Props = {
  track: Track;
  /** Video to play under the overlay. Without one, a road scene is drawn. */
  videoUrl?: string | null;
  /** Track time = video time + offset. */
  videoOffset?: number;
  /** Moment markers on the seek bar, in track time. */
  markers?: number[];
  autoPlay?: boolean;
  /** Override the horizon (0..1) for videos where the camera points up or down. */
  horizon?: number;
  /** Labels for Mux Data viewing analytics. Only used when a video plays and
   *  NEXT_PUBLIC_MUX_ENV_KEY is set. */
  analytics?: { videoId: string; title: string; viewerId?: string };
};

const MUX_ENV_KEY = process.env.NEXT_PUBLIC_MUX_ENV_KEY;

const NO_LAYERS: Layers = { arrows: false, banner: false, speed: false, info: false, trip: false, minimap: false };

const HudPlayer = forwardRef<PlayerHandle, Props>(function HudPlayer(
  { track, videoUrl, videoOffset = 0, markers = [], autoPlay = false, horizon = 0.46, analytics }, ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const tRef = useRef(startT(track));
  const playingRef = useRef(autoPlay);
  const [playing, setPlaying] = useState(autoPlay);
  const [now, setNow] = useState(0); // track time, for the controls
  const [overlay, setOverlay] = useState(true);
  const [units, setUnits] = useUnits();
  const hasVideo = !!videoUrl;

  // Mux streams are HLS. Safari plays them natively; elsewhere hls.js feeds
  // the stream to the video element.
  const isHls = !!videoUrl && /\.m3u8(\?|$)/.test(videoUrl);
  useEffect(() => {
    const v = videoRef.current;
    if (!isHls || !v || !videoUrl) return;
    if (v.canPlayType('application/vnd.apple.mpegurl')) { v.src = videoUrl; return; }
    let hls: import('hls.js').default | null = null, cancelled = false;
    import('hls.js').then(({ default: Hls }) => {
      if (cancelled || !Hls.isSupported()) return;
      hls = new Hls();
      hls.loadSource(videoUrl);
      hls.attachMedia(v);
    });
    return () => { cancelled = true; hls?.destroy(); };
  }, [isHls, videoUrl]);

  // Mux Data: reports views, startup time and stalls of the video to the Mux
  // dashboard. The environment key is public by design (it ships to every
  // browser); it can't upload or change anything.
  const videoId = analytics?.videoId, videoTitle = analytics?.title, viewerId = analytics?.viewerId;
  useEffect(() => {
    const v = videoRef.current;
    if (!MUX_ENV_KEY || !v || !videoUrl || !videoId) return;
    const initTime = Date.now();
    let cancelled = false, monitored = false;
    import('mux-embed').then(({ default: mux }) => {
      if (cancelled) return;
      mux.monitor(v, {
        debug: false,
        data: {
          env_key: MUX_ENV_KEY,
          player_name: 'Gem Drive HUD player',
          player_init_time: initTime,
          video_id: videoId,
          video_title: videoTitle,
          viewer_user_id: viewerId,
        },
      });
      monitored = true;
    }).catch(() => { /* analytics must never break playback */ });
    return () => {
      cancelled = true;
      if (monitored) import('mux-embed').then(({ default: mux }) => mux.destroyMonitor(v)).catch(() => {});
    };
  }, [videoUrl, videoId, videoTitle, viewerId]);

  const t0 = startT(track), t1 = endT(track);

  // The track clock is the master. Where the video covers the current
  // moment, the video drives the clock and is drawn; before or after the
  // video (or with no video) the drawn road scene is used instead.
  const covers = (t: number) => {
    const v = videoRef.current;
    return !!(hasVideo && v && v.readyState >= 1 && isFinite(v.duration) && t - videoOffset >= 0 && t - videoOffset < v.duration - 0.05);
  };
  const getT = () => tRef.current;
  const seek = (t: number) => {
    t = Math.min(t1, Math.max(t0, t));
    tRef.current = t;
    const v = videoRef.current;
    if (v && covers(t)) v.currentTime = t - videoOffset;
    setNow(t);
  };
  const play = (on: boolean) => {
    if (on && tRef.current >= t1 - 0.05) seek(t0);
    playingRef.current = on;
    setPlaying(on);
    if (!on) videoRef.current?.pause();
  };

  useImperativeHandle(ref, () => ({ trackTime: getT, seekTrack: seek, pause: () => play(false) }));

  // Reset when the track changes.
  useEffect(() => {
    tRef.current = startT(track);
    setNow(startT(track));
  }, [track]);

  // When the video loads, show the frame for the current moment.
  const onVideoReady = () => {
    const v = videoRef.current;
    if (v && covers(tRef.current)) v.currentTime = tRef.current - videoOffset;
  };

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new HudRenderer(canvas.getContext('2d')!, { units, horizon, layers: overlay ? ALL_LAYERS : NO_LAYERS });
    let raf = 0, last = performance.now(), lastUi = 0;
    const loop = (ts: number) => {
      const dt = Math.min(0.1, (ts - last) / 1000);
      last = ts;
      const v = videoRef.current;
      if (playingRef.current) {
        if (v && covers(tRef.current)) {
          if (v.paused) {
            if (Math.abs(v.currentTime + videoOffset - tRef.current) > 0.3) v.currentTime = tRef.current - videoOffset;
            v.play().catch(() => {});
          }
          tRef.current = Math.max(tRef.current, v.currentTime + videoOffset);
        } else {
          if (v && !v.paused) v.pause();
          tRef.current += dt;
        }
        if (tRef.current >= t1) {
          tRef.current = t1;
          playingRef.current = false;
          setPlaying(false);
          v?.pause();
        }
      }
      const t = tRef.current;
      renderer.draw(track, stateAt(track, t), v && covers(t) ? v : null);
      if (ts - lastUi > 120) { setNow(t); lastUi = ts; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, hasVideo, videoOffset, units, overlay, horizon, t0, t1]);

  const span = Math.max(0.001, t1 - t0);
  return (
    <div className="player">
      <canvas ref={canvasRef} width={HUD_W} height={HUD_H} onClick={() => play(!playingRef.current)} />
      {hasVideo && <video ref={videoRef} src={isHls ? undefined : videoUrl!} crossOrigin={isHls ? 'anonymous' : undefined}
        playsInline preload="auto" onLoadedMetadata={onVideoReady} style={{ display: 'none' }} />}
      <div className="controls">
        <button className="btn small" onClick={() => play(!playing)} aria-label={playing ? 'Pause' : 'Play'} style={{ minWidth: 64 }}>
          {playing ? '❚❚ Pause' : '▶ Play'}
        </button>
        <div className="seekbar">
          <input type="range" min={0} max={1000} value={((now - t0) / span) * 1000}
            onChange={(e) => seek(t0 + (Number(e.target.value) / 1000) * span)} aria-label="Seek" />
          {markers.map((m, i) => (
            <span key={i} className="mark" style={{ left: `${((m - t0) / span) * 100}%` }} />
          ))}
        </div>
        <span className="time">{clockTime(now - t0)} / {clockTime(span)}</span>
        <button className={`btn small ${overlay ? 'on' : ''}`} onClick={() => setOverlay(!overlay)} title="Show or hide the overlay">HUD</button>
        <button className="btn small" onClick={() => setUnits(units === 'metric' ? 'imperial' : 'metric')} title="Units">
          {units === 'metric' ? 'km/h' : 'mph'}
        </button>
      </div>
    </div>
  );
});

export default HudPlayer;

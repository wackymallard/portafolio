import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nodeId, nodeXY, route, routeToSpot, spotXY, findEdge } from '../src/lib/city/city';
import { buildTrackFromRoute, cropTrack, parseGpx, trackToGpx, pointAt, stateAt, durationOf, nearestS } from '../src/lib/hud/track';
import { buildSeed } from '../src/lib/data/seed';
import { sampleTrackFor } from '../src/lib/data/tracks';
import { CITY_REF } from '../src/lib/city/city';

test('routes follow connected streets', () => {
  const r = route(nodeId(0, 0), nodeId(7, 5));
  assert.equal(r.nodes[0], nodeId(0, 0));
  assert.equal(r.nodes[r.nodes.length - 1], nodeId(7, 5));
  for (let i = 0; i < r.nodes.length - 1; i++) assert.ok(findEdge(r.nodes[i], r.nodes[i + 1]));
});

test('route to a spot ends exactly at the spot', () => {
  const spot = { a: nodeId(2, 1), b: nodeId(3, 1), f: 0.6 };
  const { corners } = routeToSpot(nodeId(6, 3), spot);
  const end = corners[corners.length - 1], target = spotXY(spot);
  assert.ok(Math.hypot(end.x - target.x, end.y - target.y) < 0.01);
});

test('built tracks have maneuvers, street names and a stop at the end', () => {
  const { corners, segments } = routeToSpot(nodeId(0, 5), { a: nodeId(2, 1), b: nodeId(3, 1), f: 0.6 });
  const tr = buildTrackFromRoute(corners, segments, { name: 't', destination: 'X', ref: CITY_REF, startTime: 0 });
  assert.equal(tr.steps[tr.steps.length - 1].type, 'arrive');
  assert.ok(tr.steps.length >= 2);
  assert.ok(tr.streets && tr.streets.length >= 2);
  const S = tr.samples;
  assert.equal(S[S.length - 1].v, 0);
  assert.ok(Math.max(...S.map((s) => s.v)) * 3.6 < 70, 'speeds stay plausible');
  for (let i = 1; i < S.length; i++) assert.ok(S[i].t > S[i - 1].t && S[i].s >= S[i - 1].s);
});

test('seed drives are valid and end at their gem', () => {
  const db = buildSeed(Date.UTC(2026, 5, 1));
  assert.ok(db.drives.length >= 15);
  for (const d of db.drives) {
    const gem = db.gems.find((g) => g.id === d.gemId)!;
    const tr = sampleTrackFor(d, gem);
    assert.ok(d.duration > 30, `${d.id} duration ${d.duration}`);
    assert.ok(d.distance > 300, `${d.id} distance ${d.distance}`);
    const end = pointAt(tr, tr.length), target = spotXY(gem.spot!);
    assert.ok(Math.hypot(end.x - target.x, end.y - target.y) < 1, `${d.id} ends at gem`);
  }
  for (const m of db.moments) {
    const d = db.drives.find((x) => x.id === m.driveId)!;
    assert.ok(m.t >= 0 && m.t <= d.duration);
  }
});

test('GPX export and import keep the same turns', () => {
  const db = buildSeed(Date.UTC(2026, 5, 1));
  const d = db.drives[0];
  const tr = sampleTrackFor(d, db.gems.find((g) => g.id === d.gemId)!);
  const back = parseGpx(trackToGpx(tr), 'x');
  const turns = (t: typeof tr) => t.steps.filter((s) => !['arrive', 'straight'].includes(s.type)).map((s) => s.type);
  assert.deepEqual(turns(back), turns(tr));
  assert.ok(Math.abs(back.length - tr.length) < tr.length * 0.02);
  assert.ok(Math.abs(durationOf(back) - durationOf(tr)) < 1.5);
});

test('cropping hides the start and keeps video timing', () => {
  const db = buildSeed(Date.UTC(2026, 5, 1));
  const d = db.drives[0];
  const tr = sampleTrackFor(d, db.gems.find((g) => g.id === d.gemId)!);
  const c = cropTrack(tr, 300, tr.length);
  assert.ok(Math.abs(c.length - (tr.length - 300)) < 0.5);
  const p0 = pointAt(c, 0), q = pointAt(tr, 300);
  assert.ok(Math.hypot(p0.x - q.x, p0.y - q.y) < 0.5, 'starts where the original was at 300 m');
  assert.ok(c.samples[0].t > 0, 'times are not shifted');
  // The same moment shows the same place in both tracks.
  const t = c.samples[Math.floor(c.samples.length / 2)].t;
  const a = stateAt(tr, t), b = stateAt(c, t);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1);
  // Nothing from the hidden part remains.
  for (const p of c.path) assert.ok(nearestS(tr, p).s >= 299);
});

test('street names are recovered for GPX drives in the sample city', async () => {
  const { annotateStreets } = await import('../src/lib/hud/track');
  const { cityStreetAt } = await import('../src/lib/city/city');
  const db = buildSeed(Date.UTC(2026, 5, 1));
  for (const d of db.drives.slice(0, 6)) {
    const tr = sampleTrackFor(d, db.gems.find((g) => g.id === d.gemId)!);
    const back = annotateStreets(parseGpx(trackToGpx(tr), 'x'), cityStreetAt);
    assert.deepEqual(back.streets!.map((s) => s.name), tr.streets!.map((s) => s.name), d.id);
    const named = back.steps.filter((s) => s.type !== 'arrive').map((s) => s.street);
    const orig = tr.steps.filter((s) => !['arrive', 'straight'].includes(s.type)).map((s) => s.street);
    assert.deepEqual(named, orig, d.id);
  }
});

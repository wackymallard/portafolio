import { describe, expect, it } from "vitest";
import { sampleHouse } from "../fixtures/sampleHouse";
import { FusionEngine } from "../fusion/index";
import { distance } from "../geometry/index";
import { createSimulator } from "../simulator/index";
import { inRadarView } from "../transform/index";

/**
 * The demo house for ten simulated minutes, six times over with different
 * random walks (people use both floors): noisy radar readings and late
 * Bermuda rooms through fusion, checked against where everyone really is.
 */
describe("fusion on simulated sensors", () => {
  it("follows people closely and rarely invents anyone", () => {
    // Steps where someone is in front of a radar, and how many of those had
    // their own dot within 60 cm of them.
    const settled = { followed: 0, total: 0 };
    const all = { followed: 0, total: 0 };
    let phantomSteps = 0;
    let steps = 0;
    const floors = { right: 0, total: 0 };
    for (let seed = 1; seed <= 6; seed++) {
      const sim = createSimulator({ config: sampleHouse, seed, startTime: 1_000_000 });
      const fusion = new FusionEngine();
      fusion.setFloors(sampleHouse.floors);
      for (let i = 0; i < 2400; i++) {
        sim.advance(250);
        const truth = sim.snapshot();
        const raw = sim.raw();
        const fused = fusion.step(raw);
        // Bermuda has caught up: their phone says the room they're really in.
        const phoneAgrees = (personId: string, floorId: string, roomId: string | null) => {
          const phone = raw.phones.find((p) => p.personId === personId);
          return phone?.floorId === floorId && phone.roomId === roomId;
        };
        for (const t of truth.tracks) {
          if (t.personId) {
            floors.total += 1;
            if (fused.tracks.find((f) => f.personId === t.personId)?.floorId === t.floorId) floors.right += 1;
          }
          // Someone a radar can actually see: in its room, range and field of view.
          const floor = sampleHouse.floors.find((f) => f.id === t.floorId)!;
          const visible = floor.sensors.some((s) => s.roomId === t.roomId && inRadarView(t.position, s));
          if (!t.personId || t.source !== "phone+radar" || !visible) continue;
          const mine = fused.tracks.find((f) => f.personId === t.personId);
          const ok =
            mine !== undefined && mine.floorId === t.floorId && mine.source === "phone+radar" && !mine.held && distance(mine.position, t.position) < 600;
          all.total += 1;
          if (ok) all.followed += 1;
          if (phoneAgrees(t.personId, t.floorId, t.roomId)) {
            settled.total += 1;
            if (ok) settled.followed += 1;
          }
        }
        // An unknown dot with no visitor in the house, and nobody waiting for
        // Bermuda to catch up (that "?" is the strict rule, below).
        const settledHouse = truth.tracks.every((t) => (t.personId ? phoneAgrees(t.personId, t.floorId, t.roomId) : false));
        if (settledHouse) {
          steps += 1;
          if (fused.tracks.some((f) => f.personId === null)) phantomSteps += 1;
        }
      }
    }
    // Once the phone's room is right, their dot is on them nearly all the time.
    expect(settled.followed / settled.total).toBeGreaterThan(0.9);
    // Counting the seconds Bermuda is late too. Someone who walks in from a
    // room without a radar shows as "?" until their phone catches up: the
    // strict rule (a body is only named in the room the phone is in).
    expect(all.followed / all.total).toBeGreaterThan(0.8);
    expect(phantomSteps / steps).toBeLessThan(0.03);
    // After the stairs, the dot moves floors once Bermuda notices (a few seconds).
    expect(floors.right / floors.total).toBeGreaterThan(0.96);
  });

  it("puts someone resting out of the radar's sight where they sat down", () => {
    const sim = createSimulator({ config: sampleHouse, seed: 11, startTime: 0, visitor: false });
    const fusion = new FusionEngine();
    fusion.setFloors(sampleHouse.floors);
    let heldChecks = 0;
    let heldClose = 0;
    for (let i = 0; i < 4800; i++) {
      sim.advance(250);
      const truth = sim.snapshot();
      const fused = fusion.step(sim.raw());
      for (const f of fused.tracks) {
        if (!f.held) continue;
        const real = truth.tracks.find((t) => t.personId === f.personId)!;
        heldChecks += 1;
        if ((real.floorId === f.floorId && distance(real.position, f.position) < 600) || real.source === "phone") heldClose += 1;
      }
    }
    expect(heldChecks).toBeGreaterThan(0);
    expect(heldClose / heldChecks).toBeGreaterThan(0.9);
  });
});

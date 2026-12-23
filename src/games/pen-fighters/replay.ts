/**
 * Presentation timeline of a flick replay: maps wall-clock time to simulation time, adding a short hit-stop on
 * strong impacts and slow motion around knockouts. Pure and shared: the engine uses it to size `replayUntil`,
 * the UI to play the stored trajectory. It never changes simulation results.
 */

/** Longest replay the extras may stretch a flick to. */
export const MAX_REPLAY_MS = 3500;
/** Wall time a knocked-off pen takes to drop out of sight. */
export const FALL_MS = 650;
const TAIL_MS = 140;
const MIN_MS = 320;
const SLOW_RATE = 0.35;
const HOLD_MIN_STRENGTH = 150;

export interface TimelineInput {
  frames: readonly { t: number }[];
  impacts?: readonly { t: number; s: number }[];
  falls: readonly { t: number }[];
}

export interface Timeline {
  /** Total wall duration in ms. */
  total: number;
  wallAt(sim: number): number;
  simAt(wall: number): number;
}

/** A stretch of sim time [s0, s1) played over wall time [w0, w1). A hold has s0 === s1. */
interface Seg {
  s0: number;
  s1: number;
  w0: number;
  w1: number;
}

function build(v: TimelineInput, slow: boolean, hold: boolean): Timeline {
  const end = v.frames.length ? v.frames[v.frames.length - 1]!.t : 0;
  const windows = slow ? v.falls.map((f) => [Math.max(0, f.t - 110), Math.min(end, f.t + 150)] as const) : [];
  const holds = hold
    ? [...(v.impacts ?? [])]
        .filter((i) => i.s >= HOLD_MIN_STRENGTH && i.t <= end)
        .sort((a, b) => b.s - a.s || a.t - b.t)
        .slice(0, 3)
        .map((i) => ({ t: i.t, ms: Math.round(Math.min(100, 30 + i.s / 8)) }))
    : [];

  const cuts = [...new Set([0, end, ...windows.flat(), ...holds.map((h) => h.t)])].sort((a, b) => a - b);
  const segs: Seg[] = [];
  let wall = 0;
  for (let i = 0; i < cuts.length; i++) {
    const s0 = cuts[i]!;
    const ms = holds.reduce((m, h) => (h.t === s0 ? Math.max(m, h.ms) : m), 0);
    if (ms > 0) segs.push({ s0, s1: s0, w0: wall, w1: (wall += ms) });
    const s1 = cuts[i + 1];
    if (s1 === undefined) break;
    const rate = windows.some(([a, b]) => s0 >= a && s1 <= b) ? SLOW_RATE : 1;
    segs.push({ s0, s1, w0: wall, w1: (wall += (s1 - s0) / rate) });
  }

  const wallAt = (sim: number): number => {
    // For an instant with a hit-stop this is the moment the hold begins, so effects start with the freeze.
    for (const g of segs) {
      if (sim <= g.s1) return g.s0 === g.s1 ? g.w0 : g.w0 + ((Math.max(g.s0, sim) - g.s0) / (g.s1 - g.s0)) * (g.w1 - g.w0);
    }
    return wall + (sim - end);
  };
  const simAt = (w: number): number => {
    for (const g of segs) {
      if (w < g.w1) return g.s0 + ((Math.max(g.w0, w) - g.w0) / (g.w1 - g.w0)) * (g.s1 - g.s0);
    }
    return end;
  };
  const lastFall = v.falls.reduce((m, f) => Math.max(m, wallAt(f.t) + FALL_MS), 0);
  return { total: Math.round(Math.max(MIN_MS, wall + TAIL_MS, lastFall)), wallAt, simAt };
}

/** `motion` = false (prefers-reduced-motion) plays the flick in real time. */
export function buildTimeline(v: TimelineInput, motion = true): Timeline {
  if (!motion) return build(v, false, false);
  const full = build(v, true, true);
  if (full.total <= MAX_REPLAY_MS) return full;
  const noSlow = build(v, false, true);
  return noSlow.total <= MAX_REPLAY_MS ? noSlow : build(v, false, false);
}

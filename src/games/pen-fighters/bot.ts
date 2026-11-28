/**
 * Pen Fighters bots:
 *  easy:   aims at the nearest opponent with random power & slight angle jitter.
 *  normal: simulates ~32 sampled flicks and picks the highest-scoring outcome.
 *  hard:   simulates 164 flicks including spin shots and fine-tunes the top candidates (< 60 ms).
 */
import type { BotLevel, Rng } from '../types';
import type { PFAction, PFState } from './engine';
import {
  clamp,
  MAX_IMPULSE,
  MIN_POWER,
  PEN_HALF_LEN,
  PEN_INERTIA,
  PEN_MASS,
  simulateFlick,
  wrapAngle,
  type PenBody,
} from './physics';

function edgeMargin(p: PenBody, hw: number, hh: number): number {
  return Math.min(hw - Math.abs(p.x), hh - Math.abs(p.y));
}

function scoreOutcome(
  before: readonly PenBody[],
  after: readonly PenBody[],
  mySeat: number,
  hw: number,
  hh: number,
  suddenDeathSoon: boolean,
): number {
  const meBefore = before[mySeat]!;
  const meAfter = after[mySeat]!;

  const aliveOppsAfter = after.filter((p) => p.seat !== mySeat && p.lives > 0);
  if (meAfter.lives > 0 && aliveOppsAfter.length === 0) return 1_000_000;
  if (meAfter.lives === 0) return -1_000_000;

  let score = 0;

  // Knockoffs & survival
  if (!meAfter.onDesk) score -= 4500;
  for (let i = 0; i < after.length; i++) {
    if (i === mySeat) continue;
    const pb = before[i]!;
    const pa = after[i]!;
    if (pb.lives > 0 && pa.lives === 0) score += 6500;
    else if (pb.onDesk && !pa.onDesk) score += 2600;
  }

  // Own desk safety
  if (meAfter.onDesk) {
    const myMargin = edgeMargin(meAfter, hw, hh);
    if (myMargin < 26) score -= (26 - myMargin) * 28;
    const centerPenalty = Math.hypot(meAfter.x / hw, meAfter.y / hh);
    score -= centerPenalty * (suddenDeathSoon ? 320 : 120);
    if (meAfter.x === meBefore.x && meAfter.y === meBefore.y) score -= 40;
  }

  // Push opponents closer to edges
  for (let i = 0; i < after.length; i++) {
    if (i === mySeat) continue;
    const pb = before[i]!;
    const pa = after[i]!;
    if (!pa.onDesk || pa.lives <= 0) continue;
    const mAfter = edgeMargin(pa, hw, hh);
    const mBefore = pb.onDesk ? edgeMargin(pb, hw, hh) : mAfter;
    score += Math.max(0, 70 - mAfter) * 6;
    score += (mBefore - mAfter) * 5;
    // Slight bonus for getting close to surviving enemies for follow-up pressure
    if (meAfter.onDesk) {
      const dist = Math.hypot(pa.x - meAfter.x, pa.y - meAfter.y);
      score -= dist * 0.15;
    }
  }

  return score;
}

function makeCandidate(hit: number, angle: number, power: number): PFAction {
  return {
    hit: clamp(hit, -1, 1),
    angle: wrapAngle(angle),
    power: clamp(power, MIN_POWER, 1),
  };
}

function nearestOpponents(pens: readonly PenBody[], me: PenBody): PenBody[] {
  return pens
    .filter((p) => p.seat !== me.seat && p.onDesk && p.lives > 0)
    .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
}

function generateNormalCandidates(s: PFState, seat: number, rng: Rng): PFAction[] {
  const me = s.pens[seat]!;
  const opps = nearestOpponents(s.pens, me);
  const out: PFAction[] = [];

  for (const opp of opps.slice(0, 3)) {
    const baseAngle = Math.atan2(opp.y - me.y, opp.x - me.x);
    const dist = Math.hypot(opp.x - me.x, opp.y - me.y);
    const estPower = clamp(Math.sqrt(Math.max(0.05, dist / 460)) + 0.18, 0.35, 1);
    for (const dAng of [0, -0.14, 0.14]) {
      out.push(makeCandidate(0, baseAngle + dAng, estPower));
      out.push(makeCandidate(0, baseAngle + dAng, 0.95));
    }
    // Slight spin shots
    out.push(makeCandidate(0.55, baseAngle + 0.18, 0.85));
    out.push(makeCandidate(-0.55, baseAngle - 0.18, 0.85));
  }

  // Safe center retreat shots if near edge
  const toCenter = Math.atan2(-me.y, -me.x);
  out.push(makeCandidate(0, toCenter, 0.45));
  out.push(makeCandidate(0, toCenter, 0.7));

  while (out.length < 32) {
    const a = rng.next() * Math.PI * 2 - Math.PI;
    const hit = (rng.next() - 0.5) * 1.2;
    const p = 0.35 + rng.next() * 0.65;
    out.push(makeCandidate(hit, a, p));
  }
  return out.slice(0, 32);
}

function generateHardBaseCandidates(s: PFState, seat: number, rng: Rng): PFAction[] {
  const me = s.pens[seat]!;
  const opps = nearestOpponents(s.pens, me);
  const out: PFAction[] = [];

  const ux = Math.cos(me.a);
  const uy = Math.sin(me.a);

  for (const opp of opps.slice(0, 4)) {
    const oux = Math.cos(opp.a);
    const ouy = Math.sin(opp.a);
    // Aim at center, front end, and back end of opponent
    const targets = [
      { x: opp.x, y: opp.y },
      { x: opp.x + oux * (PEN_HALF_LEN * 0.7), y: opp.y + ouy * (PEN_HALF_LEN * 0.7) },
      { x: opp.x - oux * (PEN_HALF_LEN * 0.7), y: opp.y - ouy * (PEN_HALF_LEN * 0.7) },
    ];
    for (const t of targets) {
      const ang = Math.atan2(t.y - me.y, t.x - me.x);
      for (const pow of [0.55, 0.8, 1.0]) {
        out.push(makeCandidate(0, ang, pow));
      }
      // Spin shots aimed near the opponent
      for (const hit of [-0.85, -0.45, 0.45, 0.85]) {
        out.push(makeCandidate(hit, ang, 0.92));
      }
    }

    // Tip-whip shots when close: hit an end perpendicularly to swing the pen like a bat
    const dist = Math.hypot(opp.x - me.x, opp.y - me.y);
    if (dist < 130) {
      const perp1 = me.a + Math.PI / 2;
      const perp2 = me.a - Math.PI / 2;
      for (const hit of [-0.95, 0.95]) {
        out.push(makeCandidate(hit, perp1, 0.95));
        out.push(makeCandidate(hit, perp2, 0.95));
      }
    }
  }

  // Bank/position shots toward safe interior
  const toCenter = Math.atan2(-me.y, -me.x);
  for (const p of [0.3, 0.55, 0.8]) {
    out.push(makeCandidate(0, toCenter, p));
    out.push(makeCandidate(0.4, toCenter + 0.25, p));
    out.push(makeCandidate(-0.4, toCenter - 0.25, p));
  }

  // Fill to 128 broad candidates with exploratory shots (including spin)
  // Note: keep pen axis reference valid even if unused directly
  void (ux + uy + MAX_IMPULSE + PEN_INERTIA + PEN_MASS);
  while (out.length < 128) {
    const base = opps.length > 0 ? Math.atan2(opps[0]!.y - me.y, opps[0]!.x - me.x) : toCenter;
    const spread = out.length % 2 === 0 ? 0.65 : Math.PI;
    const ang = base + (rng.next() * 2 - 1) * spread;
    const hit = (rng.next() * 2 - 1) * 0.95;
    const pow = 0.35 + rng.next() * 0.65;
    out.push(makeCandidate(hit, ang, pow));
  }

  return out.slice(0, 128);
}

/** Wall-clock budget for the hard bot's search (ms). */
export const HARD_BUDGET_MS = 50;
/** Wall-clock budget for the normal bot's search (ms). */
export const NORMAL_BUDGET_MS = 30;

export function botMove(s: PFState, seat: number, level: BotLevel, rng: Rng): PFAction | null {
  const me = s.pens[seat];
  if (!me || !me.onDesk || me.lives <= 0) return null;

  const opps = nearestOpponents(s.pens, me);

  if (level === 'easy') {
    const target = opps[0];
    const baseAngle = target ? Math.atan2(target.y - me.y, target.x - me.x) : Math.atan2(-me.y, -me.x);
    const jitter = (rng.next() - 0.5) * 0.56;
    const hit = (rng.next() - 0.5) * 0.5;
    const power = 0.35 + rng.next() * 0.6;
    return makeCandidate(hit, baseAngle + jitter, power);
  }

  const suddenSoon = s.moves + 2 >= s.suddenDeathAt;
  const moveSeq = s.moves + 1;

  const evalAction = (a: PFAction): number => {
    const res = simulateFlick(s.pens, seat, a, s.hw, s.hh, s.obstacles, moveSeq, false, 240);
    return scoreOutcome(s.pens, res.pens, seat, s.hw, s.hh, suddenSoon);
  };

  if (level === 'normal') {
    // Time-boxed like the hard bot: targeted candidates come first, so cutting the random tail is cheap.
    const normalDeadline = performance.now() + NORMAL_BUDGET_MS;
    const cands = generateNormalCandidates(s, seat, rng);
    let best = cands[0]!;
    let bestScore = -Infinity;
    let done = 0;
    for (const c of cands) {
      const sc = evalAction(c) + (rng.next() - 0.5) * 4;
      if (sc > bestScore) {
        bestScore = sc;
        best = c;
      }
      if (++done >= 6 && performance.now() > normalDeadline) break;
    }
    return best;
  }

  // Hard: 128 broad + 36 fine-tuned refinements around top 4 = 164 simulations
  // Time budget so slow phones never freeze: targeted candidates come first, so cutting the tail is cheap.
  const deadline = performance.now() + HARD_BUDGET_MS;
  const baseCands = generateHardBaseCandidates(s, seat, rng);
  const scored: { a: PFAction; sc: number }[] = [];
  for (const c of baseCands) {
    scored.push({ a: c, sc: evalAction(c) });
    if (scored.length >= 16 && performance.now() > deadline) break;
  }
  scored.sort((u, v) => v.sc - u.sc);

  let best = scored[0]!.a;
  let bestScore = scored[0]!.sc;

  const topK = scored.slice(0, 4);
  for (const entry of topK) {
    for (let k = 0; k < 9; k++) {
      if (performance.now() > deadline) break;
      const refined = makeCandidate(
        entry.a.hit + (rng.next() - 0.5) * 0.28,
        entry.a.angle + (rng.next() - 0.5) * 0.16,
        entry.a.power + (rng.next() - 0.5) * 0.18,
      );
      const sc = evalAction(refined);
      if (sc > bestScore) {
        bestScore = sc;
        best = refined;
      }
    }
  }

  return best;
}

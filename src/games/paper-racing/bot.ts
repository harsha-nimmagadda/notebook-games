/**
 * Paper Racing bots:
 *  easy:   random legal move biased forward along the BFS track distance.
 *  normal: greedy 2-ply lookahead on the BFS distance-to-finish with crash avoidance.
 *  hard:   time-bounded A* search over (position, velocity, checkpoint, lap) states (< 50 ms).
 */
import type { BotLevel, Rng, Seat } from '../types';
import { candidatesFor, trackFor, type PRAction, type PRState } from './engine';
import { advanceGates, ensureTrackBfs, isSegmentOnTrack, trackDistanceToFinish, type Point, type Track } from './tracks';

const ACCELS: readonly (-1 | 0 | 1)[] = [-1, 0, 1];

function canSurviveSteps(track: Track, pos: Point, vel: Point, steps: number): boolean {
  if (steps <= 0) return true;
  for (const ay of ACCELS) {
    for (const ax of ACCELS) {
      const nvx = vel.x + ax;
      const nvy = vel.y + ay;
      const np = { x: pos.x + nvx, y: pos.y + nvy };
      if (!isSegmentOnTrack(track, pos, np)) continue;
      if (steps === 1 || canSurviveSteps(track, np, { x: nvx, y: nvy }, steps - 1)) return true;
    }
  }
  return false;
}

function easyMove(s: PRState, seat: Seat, rng: Rng): PRAction {
  const track = trackFor(s);
  const car = s.cars[seat]!;
  const legal = candidatesFor(s, seat).filter((c) => c.legal);
  if (legal.length === 0) return { ax: 0, ay: 0 };

  const curDist = trackDistanceToFinish(track, car.pos, car.cp, car.lapsDone, s.laps);
  const weights: number[] = [];
  let total = 0;

  for (const c of legal) {
    const g = advanceGates(track, car.pos, c.next, car.cp, s.laps, car.lapsDone);
    if (g.lapsDone >= s.laps) return { ax: c.ax, ay: c.ay };
    const nd = trackDistanceToFinish(track, c.next, g.cp, g.lapsDone, s.laps);
    const progress = curDist - nd;
    const speed = Math.hypot(c.vel.x, c.vel.y);
    // Biased forward, occasionally overshoots into corners because it doesn't look ahead.
    const w = progress > 0 ? 5 + progress * 2 + (speed <= 4 ? 1 : 0) : progress === 0 ? 2 : 1;
    weights.push(w);
    total += w;
  }

  let pickVal = rng.next() * total;
  for (let i = 0; i < legal.length; i++) {
    pickVal -= weights[i]!;
    if (pickVal <= 0) return { ax: legal[i]!.ax, ay: legal[i]!.ay };
  }
  const last = legal[legal.length - 1]!;
  return { ax: last.ax, ay: last.ay };
}

function normalMove(s: PRState, seat: Seat, rng: Rng): PRAction {
  const track = trackFor(s);
  const car = s.cars[seat]!;
  const legal = candidatesFor(s, seat).filter((c) => c.legal);
  if (legal.length === 0) return { ax: 0, ay: 0 };

  let bestScore = Infinity;
  let bestMoves: PRAction[] = [];

  for (const c of legal) {
    const g1 = advanceGates(track, car.pos, c.next, car.cp, s.laps, car.lapsDone);
    if (g1.lapsDone >= s.laps) {
      const score = -100_000 - g1.finishDist;
      if (score < bestScore) {
        bestScore = score;
        bestMoves = [{ ax: c.ax, ay: c.ay }];
      }
      continue;
    }

    const d1 = trackDistanceToFinish(track, c.next, g1.cp, g1.lapsDone, s.laps);
    let bestD2 = Infinity;
    let safeFollowups = 0;

    for (const ay of ACCELS) {
      for (const ax of ACCELS) {
        const vx2 = c.vel.x + ax;
        const vy2 = c.vel.y + ay;
        const p2 = { x: c.next.x + vx2, y: c.next.y + vy2 };
        if (!isSegmentOnTrack(track, c.next, p2)) continue;
        safeFollowups++;
        const g2 = advanceGates(track, c.next, p2, g1.cp, s.laps, g1.lapsDone);
        if (g2.lapsDone >= s.laps) {
          bestD2 = Math.min(bestD2, -1000 - g2.finishDist);
        } else {
          const d2 = trackDistanceToFinish(track, p2, g2.cp, g2.lapsDone, s.laps);
          if (d2 < bestD2) bestD2 = d2;
        }
      }
    }

    let score: number;
    if (safeFollowups === 0) {
      score = 50_000 + d1;
    } else {
      const brakingOk = canSurviveSteps(track, c.next, c.vel, 2);
      score = bestD2 * 0.72 + d1 * 0.28 + (brakingOk ? 0 : 120);
    }

    if (score < bestScore - 1e-6) {
      bestScore = score;
      bestMoves = [{ ax: c.ax, ay: c.ay }];
    } else if (Math.abs(score - bestScore) <= 1e-6) {
      bestMoves.push({ ax: c.ax, ay: c.ay });
    }
  }

  return bestMoves[rng.int(bestMoves.length)]!;
}

function packKey(x: number, y: number, vx: number, vy: number, cp: number, lapsDone: number): number | null {
  if (vx < -15 || vx > 15 || vy < -15 || vy > 15) return null;
  return (((((lapsDone * 4 + cp) * 64 + x) * 64 + y) * 32 + (vx + 16)) * 32 + (vy + 16));
}

function hardMove(s: PRState, seat: Seat, rng: Rng): PRAction {
  const track = trackFor(s);
  ensureTrackBfs(track);
  const car = s.cars[seat]!;
  const legal = candidatesFor(s, seat).filter((c) => c.legal);
  if (legal.length === 0) return { ax: 0, ay: 0 };
  if (legal.length === 1) return { ax: legal[0]!.ax, ay: legal[0]!.ay };

  // Immediate win check at root.
  let bestWinDist = -Infinity;
  let winAction: PRAction | null = null;
  for (const c of legal) {
    const g = advanceGates(track, car.pos, c.next, car.cp, s.laps, car.lapsDone);
    if (g.lapsDone >= s.laps && g.finishDist > bestWinDist) {
      bestWinDist = g.finishDist;
      winAction = { ax: c.ax, ay: c.ay };
    }
  }
  if (winAction) return winAction;

  // A* search over (x, y, vx, vy, cp, lapsDone) states.
  const startMs = performance.now();
  const deadline = startMs + 20;
  const maxNodes = 550;

  interface Node {
    x: number;
    y: number;
    vx: number;
    vy: number;
    cp: number;
    lapsDone: number;
    g: number;
    f: number;
    rootIdx: number;
  }

  const heap: Node[] = [];
  const push = (node: Node) => {
    let i = heap.length;
    heap.push(node);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]!.f <= node.f) break;
      heap[i] = heap[p]!;
      i = p;
    }
    heap[i] = node;
  };
  const pop = (): Node => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      let i = 0;
      const len = heap.length;
      while (true) {
        let sIdx = i * 2 + 1;
        if (sIdx >= len) break;
        if (sIdx + 1 < len && heap[sIdx + 1]!.f < heap[sIdx]!.f) sIdx++;
        if (last.f <= heap[sIdx]!.f) break;
        heap[i] = heap[sIdx]!;
        i = sIdx;
      }
      heap[i] = last;
    }
    return top;
  };

  const bestG = new Map<number, number>();
  const rootBestF = new Array<number>(legal.length).fill(Infinity);
  const rootSafe = new Array<boolean>(legal.length).fill(false);

  const heuristic = (pos: Point, vel: Point, cp: number, lapsDone: number): number => {
    const d = trackDistanceToFinish(track, pos, cp, lapsDone, s.laps);
    const speed = Math.hypot(vel.x, vel.y);
    // Slightly optimistic velocity estimate guides A* toward fast racing lines.
    const effSpeed = Math.max(2.6, Math.min(5.5, speed * 0.75 + 2.2));
    return d / effSpeed;
  };

  for (let i = 0; i < legal.length; i++) {
    const c = legal[i]!;
    const g1 = advanceGates(track, car.pos, c.next, car.cp, s.laps, car.lapsDone);
    const safe = canSurviveSteps(track, c.next, c.vel, 2);
    rootSafe[i] = safe;
    const h = heuristic(c.next, c.vel, g1.cp, g1.lapsDone) + (safe ? 0 : 8);
    const f = 1 + h;
    rootBestF[i] = f;
    const key = packKey(c.next.x, c.next.y, c.vel.x, c.vel.y, g1.cp, g1.lapsDone);
    if (key !== null) bestG.set(key, 1);
    push({
      x: c.next.x,
      y: c.next.y,
      vx: c.vel.x,
      vy: c.vel.y,
      cp: g1.cp,
      lapsDone: g1.lapsDone,
      g: 1,
      f,
      rootIdx: i,
    });
  }

  let expanded = 0;
  let bestGoalTurns = Infinity;
  let bestGoalDist = -Infinity;
  let bestGoalRoot = -1;

  while (heap.length > 0 && expanded < maxNodes) {
    if ((expanded & 63) === 63 && performance.now() > deadline) break;
    const cur = pop();
    if (cur.g >= bestGoalTurns) break;
    expanded++;

    const pos = { x: cur.x, y: cur.y };
    let children = 0;
    for (const ay of ACCELS) {
      for (const ax of ACCELS) {
        const nvx = cur.vx + ax;
        const nvy = cur.vy + ay;
        const np = { x: cur.x + nvx, y: cur.y + nvy };
        if (!isSegmentOnTrack(track, pos, np)) continue;
        // At depth 1 (turn 2), also avoid sitting on another car's current spot.
        if (cur.g === 1 && s.cars.some((other, idx) => idx !== seat && !other.out && other.pos.x === np.x && other.pos.y === np.y)) {
          continue;
        }
        children++;
        const ng = cur.g + 1;
        const gates = advanceGates(track, pos, np, cur.cp, s.laps, cur.lapsDone);
        if (gates.lapsDone >= s.laps) {
          if (ng < bestGoalTurns || (ng === bestGoalTurns && gates.finishDist > bestGoalDist)) {
            bestGoalTurns = ng;
            bestGoalDist = gates.finishDist;
            bestGoalRoot = cur.rootIdx;
          }
          continue;
        }
        const key = packKey(np.x, np.y, nvx, nvy, gates.cp, gates.lapsDone);
        if (key !== null) {
          const prevG = bestG.get(key);
          if (prevG !== undefined && prevG <= ng) continue;
          bestG.set(key, ng);
        }
        const h = heuristic(np, { x: nvx, y: nvy }, gates.cp, gates.lapsDone);
        const f = ng + h;
        if (f < rootBestF[cur.rootIdx]!) rootBestF[cur.rootIdx] = f;
        push({
          x: np.x,
          y: np.y,
          vx: nvx,
          vy: nvy,
          cp: gates.cp,
          lapsDone: gates.lapsDone,
          g: ng,
          f,
          rootIdx: cur.rootIdx,
        });
      }
    }
    // If a state has no legal children and was the best representative so far, penalize slightly.
    if (children === 0 && cur.g === 1) {
      rootBestF[cur.rootIdx] = Math.max(rootBestF[cur.rootIdx]!, 1000);
    }
  }

  if (bestGoalRoot >= 0) {
    const chosen = legal[bestGoalRoot]!;
    return { ax: chosen.ax, ay: chosen.ay };
  }

  // Otherwise pick the root move with the best alive frontier node in the heap (avoids dead-end branches).
  const aliveBestF = new Array<number>(legal.length).fill(Infinity);
  for (const node of heap) {
    const score = node.f - node.g * 0.02;
    if (score < aliveBestF[node.rootIdx]!) aliveBestF[node.rootIdx] = score;
  }
  const hasAlive = aliveBestF.some((f) => f < Infinity);
  const scores = hasAlive ? aliveBestF : rootBestF;

  const anySafe = rootSafe.some(Boolean);
  let bestF = Infinity;
  let bestRoots: number[] = [];
  for (let i = 0; i < legal.length; i++) {
    if (anySafe && !rootSafe[i]) continue;
    const f = scores[i]!;
    if (f < bestF - 1e-6) {
      bestF = f;
      bestRoots = [i];
    } else if (Math.abs(f - bestF) <= 1e-6) {
      bestRoots.push(i);
    }
  }
  if (bestRoots.length === 0) bestRoots = [0];
  const chosen = legal[bestRoots[rng.int(bestRoots.length)]!]!;
  return { ax: chosen.ax, ay: chosen.ay };
}

export function botMove(s: PRState, seat: Seat, level: BotLevel, rng: Rng): PRAction {
  switch (level) {
    case 'easy':
      return easyMove(s, seat, rng);
    case 'normal':
      return normalMove(s, seat, rng);
    case 'hard':
      return hardMove(s, seat, rng);
  }
}

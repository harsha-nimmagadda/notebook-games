/**
 * Dots and Boxes bots.
 *  easy:   grabs a box half the time it can, otherwise random.
 *  normal: always grabs boxes, never gives one away while a safe line exists, then opens the smallest chain.
 *  hard:   normal + chain control: near the end it declines the last two boxes of a chain (the "double-cross")
 *          when keeping control of the remaining long chains is worth more.
 */
import type { BotLevel, Rng } from '../types';
import { boxLines, lineBoxes, sidesDrawn, type DBState } from './engine';

type Lines = number[];

function freeLines(lines: Lines): number[] {
  const out: number[] = [];
  for (let i = 0; i < lines.length; i++) if (lines[i] === -1) out.push(i);
  return out;
}

/** Lines that complete at least one box right now. */
function capturing(s: DBState, lines: Lines): number[] {
  return freeLines(lines).filter((l) => lineBoxes(s.cols, s.rows, l).some((b) => sidesDrawn(lines, s.cols, s.rows, b) === 3));
}

/** Lines that neither complete a box nor give the opponent a 3-sided box. */
function safe(s: DBState, lines: Lines): number[] {
  return freeLines(lines).filter((l) => lineBoxes(s.cols, s.rows, l).every((b) => sidesDrawn(lines, s.cols, s.rows, b) < 2));
}

function pick<T>(arr: readonly T[], rng: Rng): T {
  return arr[rng.int(arr.length)]!;
}

/** Take every capturable box (repeatedly) on a copy of the lines; returns the lines and how many boxes were taken. */
function takeAll(s: DBState, lines: Lines): { lines: Lines; taken: number } {
  const ls = lines.slice();
  let taken = 0;
  for (;;) {
    const c = capturing(s, ls);
    if (c.length === 0) break;
    const l = c[0]!;
    for (const b of lineBoxes(s.cols, s.rows, l)) if (sidesDrawn(ls, s.cols, s.rows, b) === 3) taken++;
    ls[l] = 99;
  }
  return { lines: ls, taken };
}

interface Component {
  boxes: number[];
  loop: boolean;
}

/** Chains and loops of the unclaimed boxes (boxes joined through undrawn shared lines). */
function components(s: DBState, lines: Lines): Component[] {
  const open = (b: number) => sidesDrawn(lines, s.cols, s.rows, b) < 4;
  const seen = new Set<number>();
  const out: Component[] = [];
  for (let b0 = 0; b0 < s.cols * s.rows; b0++) {
    if (seen.has(b0) || !open(b0)) continue;
    const stack = [b0];
    const boxes: number[] = [];
    let ground = false;
    seen.add(b0);
    while (stack.length) {
      const b = stack.pop()!;
      boxes.push(b);
      for (const l of boxLines(s.cols, s.rows, b)) {
        if (lines[l] !== -1) continue;
        const nb = lineBoxes(s.cols, s.rows, l).filter((x) => x !== b);
        if (nb.length === 0) {
          ground = true;
          continue;
        }
        const o = nb[0]!;
        if (!seen.has(o) && open(o)) {
          seen.add(o);
          stack.push(o);
        }
      }
    }
    const loop = !ground && boxes.every((b) => sidesDrawn(lines, s.cols, s.rows, b) === 2);
    out.push({ boxes, loop });
  }
  return out;
}

/** With no safe lines left: the line that gives away the fewest boxes. */
function smallestSacrifice(s: DBState, lines: Lines, rng: Rng): number {
  let best: number[] = [];
  let bestCost = Infinity;
  for (const l of freeLines(lines)) {
    const ls = lines.slice();
    ls[l] = 99;
    const cost = takeAll(s, ls).taken;
    if (cost < bestCost) {
      bestCost = cost;
      best = [l];
    } else if (cost === bestCost) best.push(l);
  }
  return pick(best, rng);
}

/**
 * Hard-bot double-cross: if exactly one box is capturable and it leads into one more box that would end the chain,
 * return the line that hands both boxes over (keeping control), when that is worth it. Otherwise null.
 */
function doubleCross(s: DBState, lines: Lines): number | null {
  const caps = capturing(s, lines);
  if (caps.length !== 1) return null;
  const take = caps[0]!;
  const boxes = lineBoxes(s.cols, s.rows, take);
  // The 3-sided box A and its neighbour B across the capture line must be a 2-sided box (so taking A opens B).
  const a = boxes.find((b) => sidesDrawn(lines, s.cols, s.rows, b) === 3);
  const b = boxes.find((x) => x !== a);
  if (a === undefined || b === undefined || sidesDrawn(lines, s.cols, s.rows, b) !== 2) return null;
  // B's other free line must lead nowhere useful (border, or a box that would not become capturable).
  const other = boxLines(s.cols, s.rows, b).find((l) => l !== take && lines[l] === -1);
  if (other === undefined) return null;
  const beyond = lineBoxes(s.cols, s.rows, other).filter((x) => x !== b);
  if (beyond.some((x) => sidesDrawn(lines, s.cols, s.rows, x) >= 2)) return null;
  // Only worth it if, after this chain, no safe line remains and control of the rest pays: R > 4(c-1) + 8·loops + 2.
  const after = lines.slice();
  after[take] = 99;
  after[other] = 99;
  if (safe(s, after).length > 0) return null;
  const comps = components(s, after);
  if (comps.length === 0) return null;
  const R = comps.reduce((n, c) => n + c.boxes.length, 0);
  const loops = comps.filter((c) => c.loop).length;
  const chains = comps.length - loops;
  if (comps.some((c) => !c.loop && c.boxes.length < 3)) return null; // short chains break control: just take
  return R > 4 * (chains - 1) + 8 * loops + 2 ? other : null;
}

export function botMove(s: DBState, level: BotLevel, rng: Rng): number {
  const lines = s.lines;
  const caps = capturing(s, lines);
  const safes = safe(s, lines);
  const free = freeLines(lines);

  if (level === 'easy') {
    if (caps.length && rng.next() < 0.5) return pick(caps, rng);
    return pick(rng.next() < 0.6 && safes.length ? safes : free, rng);
  }

  if (caps.length) {
    if (level === 'hard') {
      // After taking everything, would there be a safe line? If not, consider the double-cross.
      if (safe(s, takeAll(s, lines).lines).length === 0) {
        const dc = doubleCross(s, lines);
        if (dc !== null) return dc;
      }
    }
    return pick(caps, rng);
  }
  if (safes.length) return pick(safes, rng);
  return smallestSacrifice(s, lines, rng);
}

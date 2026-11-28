/**
 * Paper Racing tracks, geometry, collision detection, and BFS distance-to-finish fields.
 * Pure, deterministic, no DOM.
 */
import { makeRng } from '../rng';

export interface Point {
  x: number;
  y: number;
}

export type Segment = readonly [Point, Point];

export const TRACK_IDS = ['oval', 'hairpin', 'clover', 'street', 'random'] as const;
export type TrackId = (typeof TRACK_IDS)[number];

export const TRACK_META: Record<TrackId, { name: string; sub?: string }> = {
  oval: { name: 'Oval', sub: 'Fast' },
  hairpin: { name: 'Hairpin', sub: 'Technical' },
  clover: { name: 'Clover', sub: 'S-bends' },
  street: { name: 'Street', sub: '90° turns' },
  random: { name: 'Random', sub: 'Seeded' },
};

export interface Track {
  id: TrackId;
  name: string;
  cols: number;
  rows: number;
  outer: Point[];
  inner: Point[];
  finishLine: Segment;
  finishDir: Point;
  checkpoints: Segment[];
  /** Forward unit direction across each checkpoint. */
  gateDirs: Point[];
  startPoints: Point[];
  /** (cols + 1) * (rows + 1) mask: 1 if integer grid point is strictly on track. */
  onTrackMask: Uint8Array;
  /** Spatial index for fast exact segment-vs-wall collision checks. */
  wallGrid?: {
    edges: Float64Array; // 4 floats per edge: x1, y1, x2, y2
    gw: number;
    gh: number;
    buckets: number[][];
    stamp: Int32Array;
    tick: number;
  };
  /** Lazily computed backward BFS distances per sector [0..checkpoints.length]. */
  bfsDists?: Int32Array[];
  /** Approximate 1-lap grid distance along the track. */
  lapLength?: number;
}

// ---- Geometry primitives -----------------------------------------------------------------------

const EPS = 1e-6;

export function pointInPoly(p: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function distPointToSegSq(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-12) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
  let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const dx = p.x - (a.x + t * vx);
  const dy = p.y - (a.y + t * vy);
  return dx * dx + dy * dy;
}

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

/** Exact segment intersection test returning parameter `t` along `ab` in [0, 1]. */
export function segmentHit(a: Point, b: Point, c: Point, d: Point): { hit: boolean; t: number } {
  // Fast AABB reject.
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) - EPS ||
    Math.min(a.x, b.x) > Math.max(c.x, d.x) + EPS ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) - EPS ||
    Math.min(a.y, b.y) > Math.max(c.y, d.y) + EPS
  ) {
    return { hit: false, t: 0 };
  }
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = cross(rx, ry, sx, sy);
  const qpx = c.x - a.x;
  const qpy = c.y - a.y;

  if (Math.abs(denom) < 1e-9) {
    // Collinear check.
    if (Math.abs(cross(qpx, qpy, rx, ry)) > 1e-7) return { hit: false, t: 0 };
    const rLenSq = rx * rx + ry * ry;
    if (rLenSq < 1e-12) return { hit: distPointToSegSq(a, c, d) < EPS * EPS, t: 0 };
    const t0 = ((c.x - a.x) * rx + (c.y - a.y) * ry) / rLenSq;
    const t1 = ((d.x - a.x) * rx + (d.y - a.y) * ry) / rLenSq;
    const lo = Math.max(0, Math.min(t0, t1));
    const hi = Math.min(1, Math.max(t0, t1));
    if (lo <= hi + 1e-7) return { hit: true, t: Math.max(0, Math.min(1, lo)) };
    return { hit: false, t: 0 };
  }

  const t = cross(qpx, qpy, sx, sy) / denom;
  const u = cross(qpx, qpy, rx, ry) / denom;
  if (t >= -1e-7 && t <= 1 + 1e-7 && u >= -1e-7 && u <= 1 + 1e-7) {
    return { hit: true, t: Math.max(0, Math.min(1, t)) };
  }
  return { hit: false, t: 0 };
}

function pointStrictlyOnTrackRaw(p: Point, outer: readonly Point[], inner: readonly Point[]): boolean {
  if (!pointInPoly(p, outer) || pointInPoly(p, inner)) return false;
  const epsSq = 1e-5 * 1e-5;
  for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
    if (distPointToSegSq(p, outer[j]!, outer[i]!) <= epsSq) return false;
  }
  for (let i = 0, j = inner.length - 1; i < inner.length; j = i++) {
    if (distPointToSegSq(p, inner[j]!, inner[i]!) <= epsSq) return false;
  }
  return true;
}

export function isPointOnTrack(track: Track, p: Point): boolean {
  if (p.x < 0 || p.x > track.cols || p.y < 0 || p.y > track.rows) return false;
  if (Number.isInteger(p.x) && Number.isInteger(p.y)) {
    return track.onTrackMask[p.y * (track.cols + 1) + p.x] === 1;
  }
  return pointStrictlyOnTrackRaw(p, track.outer, track.inner);
}

const BUCKET_SIZE = 4;

function ensureWallGrid(track: Track) {
  if (track.wallGrid) return track.wallGrid;
  const totalEdges = track.outer.length + track.inner.length;
  const edges = new Float64Array(totalEdges * 4);
  const gw = Math.ceil((track.cols + 2) / BUCKET_SIZE);
  const gh = Math.ceil((track.rows + 2) / BUCKET_SIZE);
  const buckets: number[][] = Array.from({ length: gw * gh }, () => []);

  let ei = 0;
  const addPoly = (poly: readonly Point[]) => {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[j]!;
      const b = poly[i]!;
      const base = ei * 4;
      edges[base] = a.x;
      edges[base + 1] = a.y;
      edges[base + 2] = b.x;
      edges[base + 3] = b.y;
      const cx0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - EPS) / BUCKET_SIZE));
      const cx1 = Math.min(gw - 1, Math.floor((Math.max(a.x, b.x) + EPS) / BUCKET_SIZE));
      const cy0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - EPS) / BUCKET_SIZE));
      const cy1 = Math.min(gh - 1, Math.floor((Math.max(a.y, b.y) + EPS) / BUCKET_SIZE));
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          buckets[cy * gw + cx]!.push(ei);
        }
      }
      ei++;
    }
  };
  addPoly(track.outer);
  addPoly(track.inner);

  const grid = { edges, gw, gh, buckets, stamp: new Int32Array(totalEdges), tick: 0 };
  track.wallGrid = grid;
  return grid;
}

/** True iff both endpoints and the entire segment a -> b lie strictly on the track. */
export function isSegmentOnTrack(track: Track, a: Point, b: Point): boolean {
  if (!isPointOnTrack(track, a) || !isPointOnTrack(track, b)) return false;
  if (a.x === b.x && a.y === b.y) return true;

  const grid = ensureWallGrid(track);
  const cx0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - EPS) / BUCKET_SIZE));
  const cx1 = Math.min(grid.gw - 1, Math.floor((Math.max(a.x, b.x) + EPS) / BUCKET_SIZE));
  const cy0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - EPS) / BUCKET_SIZE));
  const cy1 = Math.min(grid.gh - 1, Math.floor((Math.max(a.y, b.y) + EPS) / BUCKET_SIZE));

  const edges = grid.edges;
  if (cx0 === cx1 && cy0 === cy1) {
    const list = grid.buckets[cy0 * grid.gw + cx0]!;
    for (let k = 0; k < list.length; k++) {
      const base = list[k]! * 4;
      if (segmentHit(a, b, { x: edges[base]!, y: edges[base + 1]! }, { x: edges[base + 2]!, y: edges[base + 3]! }).hit) {
        return false;
      }
    }
    return true;
  }

  const stampId = ++grid.tick;
  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const list = grid.buckets[cy * grid.gw + cx]!;
      for (let k = 0; k < list.length; k++) {
        const ei = list[k]!;
        if (grid.stamp[ei] === stampId) continue;
        grid.stamp[ei] = stampId;
        const base = ei * 4;
        if (segmentHit(a, b, { x: edges[base]!, y: edges[base + 1]! }, { x: edges[base + 2]!, y: edges[base + 3]! }).hit) {
          return false;
        }
      }
    }
  }
  return true;
}

/**
 * Evaluate checkpoint and finish-line crossings along segment `a -> b`.
 * Returns updated `cp` and `lapsDelta` plus `finishDist` if the finish line was crossed after all checkpoints.
 */
export function advanceGates(
  track: Track,
  a: Point,
  b: Point,
  cpStart: number,
  totalLaps: number,
  lapsStart: number,
): { cp: number; lapsDone: number; finishDist: number } {
  let cp = cpStart;
  let lapsDone = lapsStart;
  let finishDist = 0;
  if (a.x === b.x && a.y === b.y) return { cp, lapsDone, finishDist };

  const numCp = track.checkpoints.length;
  const forwardDot = (b.x - a.x) * track.finishDir.x + (b.y - a.y) * track.finishDir.y;

  // Walk along segment up to 2 passes (in case a fast move crosses the last checkpoint and finish in one move).
  let minT = -1;
  for (let guard = 0; guard <= numCp + 2; guard++) {
    if (cp < numCp) {
      const gate = track.checkpoints[cp]!;
      const hit = segmentHit(a, b, gate[0], gate[1]);
      const gd = track.gateDirs[cp]!;
      if (hit.hit && hit.t > minT && (b.x - a.x) * gd.x + (b.y - a.y) * gd.y > 0) {
        cp++;
        minT = hit.t;
        continue;
      }
      break;
    } else {
      const fin = track.finishLine;
      const hit = segmentHit(a, b, fin[0], fin[1]);
      if (hit.hit && hit.t > minT && forwardDot > 0) {
        lapsDone++;
        minT = hit.t;
        if (lapsDone >= totalLaps) {
          finishDist = (b.x - fin[0].x) * track.finishDir.x + (b.y - fin[0].y) * track.finishDir.y;
          cp = 0;
          break;
        }
        cp = 0;
        continue;
      }
      break;
    }
  }
  return { cp, lapsDone, finishDist };
}

// ---- Polygon & spline helpers ------------------------------------------------------------------

function polySelfIntersects(poly: readonly Point[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = poly[j]!;
      const d = poly[(j + 1) % n]!;
      if (segmentHit(a, b, c, d).hit) return true;
    }
  }
  return false;
}

function polysIntersect(p1: readonly Point[], p2: readonly Point[]): boolean {
  for (let i = 0; i < p1.length; i++) {
    const a = p1[i]!;
    const b = p1[(i + 1) % p1.length]!;
    for (let j = 0, k = p2.length - 1; j < p2.length; k = j++) {
      if (segmentHit(a, b, p2[k]!, p2[j]!).hit) return true;
    }
  }
  return false;
}

function minPolyDistance(p1: readonly Point[], p2: readonly Point[]): number {
  let minSq = Infinity;
  for (const p of p1) {
    for (let i = 0, j = p2.length - 1; i < p2.length; j = i++) {
      const dSq = distPointToSegSq(p, p2[j]!, p2[i]!);
      if (dSq < minSq) minSq = dSq;
    }
  }
  for (const p of p2) {
    for (let i = 0, j = p1.length - 1; i < p1.length; j = i++) {
      const dSq = distPointToSegSq(p, p1[j]!, p1[i]!);
      if (dSq < minSq) minSq = dSq;
    }
  }
  return Math.sqrt(minSq);
}

/** Closed Catmull-Rom spline sampling. */
function sampleClosedSpline(ctrl: readonly Point[], samplesPerSpan: number): Point[] {
  const n = ctrl.length;
  const pts: Point[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = ctrl[(i - 1 + n) % n]!;
    const p1 = ctrl[i]!;
    const p2 = ctrl[(i + 1) % n]!;
    const p3 = ctrl[(i + 2) % n]!;
    for (let s = 0; s < samplesPerSpan; s++) {
      const t = s / samplesPerSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      pts.push({ x, y });
    }
  }
  return pts;
}

/** Signed polygon area (>0 means clockwise in canvas y-down coords). */
function signedArea(poly: readonly Point[]): number {
  let sum = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    sum += poly[j]!.x * poly[i]!.y - poly[i]!.x * poly[j]!.y;
  }
  return sum / 2;
}

/** Build outer & inner offset ribbons from a clockwise closed centerline. */
function offsetLoop(center: readonly Point[], halfWidth: number): { outer: Point[]; inner: Point[] } {
  const n = center.length;
  const cw = signedArea(center) >= 0 ? 1 : -1;
  const outer: Point[] = [];
  const inner: Point[] = [];
  for (let i = 0; i < n; i++) {
    const prev = center[(i - 1 + n) % n]!;
    const curr = center[i]!;
    const next = center[(i + 1) % n]!;
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    // Outward normal for clockwise loop in y-down coords is (ty, -tx) / len.
    const nx = (cw * ty) / len;
    const ny = (-cw * tx) / len;
    outer.push({ x: round2(curr.x + nx * halfWidth), y: round2(curr.y + ny * halfWidth) });
    inner.push({ x: round2(curr.x - nx * halfWidth), y: round2(curr.y - ny * halfWidth) });
  }
  return { outer, inner };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function extendGate(innerPt: Point, outerPt: Point, extra = 0.35): Segment {
  const dx = outerPt.x - innerPt.x;
  const dy = outerPt.y - innerPt.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = (dx / len) * extra;
  const uy = (dy / len) * extra;
  return [
    { x: round2(innerPt.x - ux), y: round2(innerPt.y - uy) },
    { x: round2(outerPt.x + ux), y: round2(outerPt.y + uy) },
  ];
}

function buildMask(cols: number, rows: number, outer: readonly Point[], inner: readonly Point[]): Uint8Array {
  const mask = new Uint8Array((cols + 1) * (rows + 1));
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= cols; x++) {
      if (pointStrictlyOnTrackRaw({ x, y }, outer, inner)) {
        mask[y * (cols + 1) + x] = 1;
      }
    }
  }
  return mask;
}

function pickStartPoints(
  cols: number,
  rows: number,
  mask: Uint8Array,
  startX: number,
  yMin: number,
  yMax: number,
): Point[] {
  const pts: Point[] = [];
  const midY = Math.round((yMin + yMax) / 2);
  // Collect all legal integer points at startX, sorted near the center of the straight.
  const candidates: number[] = [];
  for (let y = Math.max(0, Math.floor(yMin)); y <= Math.min(rows, Math.ceil(yMax)); y++) {
    if (mask[y * (cols + 1) + startX] === 1) candidates.push(y);
  }
  candidates.sort((a, b) => Math.abs(a - midY) - Math.abs(b - midY) || a - b);
  for (const y of candidates) {
    if (pts.length < 6) pts.push({ x: startX, y });
  }
  return pts;
}

function finalizeTrack(
  id: TrackId,
  name: string,
  cols: number,
  rows: number,
  outer: Point[],
  inner: Point[],
  finishLine: Segment,
  finishDir: Point,
  checkpoints: Segment[],
  gateDirs: Point[],
  startPoints: Point[],
): Track {
  const onTrackMask = buildMask(cols, rows, outer, inner);
  return { id, name, cols, rows, outer, inner, finishLine, finishDir, checkpoints, gateDirs, startPoints, onTrackMask };
}

function unitVec(dx: number, dy: number): Point {
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

function buildTrackFromSpline(
  id: TrackId,
  name: string,
  cols: number,
  rows: number,
  ctrl: readonly Point[],
  samplesPerSpan: number,
  halfWidth: number,
  startX: number,
  startYCenter: number,
): Track {
  const center = sampleClosedSpline(ctrl, samplesPerSpan);
  const { outer, inner } = offsetLoop(center, halfWidth);
  // Find index on top straight closest to startX - 0.5 for finish line and checkpoints.
  let finIdx = 0;
  let bestD = Infinity;
  const finTargetX = startX - 0.5;
  for (let i = 0; i < center.length; i++) {
    const c = center[i]!;
    if (c.y < rows * 0.48) {
      const d = Math.abs(c.x - finTargetX) + Math.abs(c.y - startYCenter) * 0.2;
      if (d < bestD) {
        bestD = d;
        finIdx = i;
      }
    }
  }
  const n = center.length;
  // Place finishLine cleanly perpendicular at x = startX - 0.5.
  const finInner = inner[finIdx]!;
  const finOuter = outer[finIdx]!;
  const yTop = Math.min(finInner.y, finOuter.y) - 0.35;
  const yBot = Math.max(finInner.y, finOuter.y) + 0.35;
  const finishLine: Segment = [
    { x: finTargetX, y: round2(yTop) },
    { x: finTargetX, y: round2(yBot) },
  ];
  const cpIdxs = [
    (finIdx + Math.round(n * 0.25)) % n,
    (finIdx + Math.round(n * 0.5)) % n,
    (finIdx + Math.round(n * 0.75)) % n,
  ];
  const checkpoints = cpIdxs.map((idx) => extendGate(inner[idx]!, outer[idx]!));
  const gateDirs = cpIdxs.map((idx) => {
    const prev = center[(idx - 1 + n) % n]!;
    const next = center[(idx + 1) % n]!;
    return unitVec(next.x - prev.x, next.y - prev.y);
  });
  const mask = buildMask(cols, rows, outer, inner);
  const startPoints = pickStartPoints(cols, rows, mask, startX, yTop, yBot);
  return {
    id,
    name,
    cols,
    rows,
    outer,
    inner,
    finishLine,
    finishDir: { x: 1, y: 0 },
    checkpoints,
    gateDirs,
    startPoints,
    onTrackMask: mask,
  };
}

// ---- Hand-designed tracks ----------------------------------------------------------------------

function buildOval(): Track {
  const cols = 42;
  const rows = 28;
  const outer: Point[] = [];
  const inner: Point[] = [];
  const lx = 13;
  const rx = 29;
  const cy = 14;
  const rOut = 11.5;
  const rIn = 3.5;
  const steps = 16;
  // Top straight -> right semicircle -> bottom straight -> left semicircle (clockwise in y-down).
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / steps;
    outer.push({ x: round2(rx + Math.cos(a) * rOut), y: round2(cy + Math.sin(a) * rOut) });
    inner.push({ x: round2(rx + Math.cos(a) * rIn), y: round2(cy + Math.sin(a) * rIn) });
  }
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI / 2 + (Math.PI * i) / steps;
    outer.push({ x: round2(lx + Math.cos(a) * rOut), y: round2(cy + Math.sin(a) * rOut) });
    inner.push({ x: round2(lx + Math.cos(a) * rIn), y: round2(cy + Math.sin(a) * rIn) });
  }
  const mask = buildMask(cols, rows, outer, inner);
  const startX = 21;
  const finishLine: Segment = [
    { x: startX - 0.5, y: 2.15 },
    { x: startX - 0.5, y: 10.85 },
  ];
  const checkpoints: Segment[] = [
    [
      { x: rx + rIn - 0.35, y: cy },
      { x: rx + rOut + 0.35, y: cy },
    ],
    [
      { x: 21, y: cy + rIn - 0.35 },
      { x: 21, y: cy + rOut + 0.35 },
    ],
    [
      { x: lx - rIn + 0.35, y: cy },
      { x: lx - rOut - 0.35, y: cy },
    ],
  ];
  const startPoints = pickStartPoints(cols, rows, mask, startX, 2.5, 10.5);
  const gateDirs: Point[] = [
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
  ];
  return {
    id: 'oval',
    name: 'Oval',
    cols,
    rows,
    outer,
    inner,
    finishLine,
    finishDir: { x: 1, y: 0 },
    checkpoints,
    gateDirs,
    startPoints,
    onTrackMask: mask,
  };
}

function buildStreet(): Track {
  // Crisp chamfered grid-paper street circuit with 90° and 45° corners.
  const cols = 44;
  const rows = 32;
  const outer: Point[] = [
    { x: 5.5, y: 2.5 },
    { x: 37.5, y: 2.5 },
    { x: 41.5, y: 6.5 },
    { x: 41.5, y: 25.5 },
    { x: 37.5, y: 29.5 },
    { x: 24.5, y: 29.5 },
    { x: 21.5, y: 26.5 },
    { x: 21.5, y: 23.5 },
    { x: 18.5, y: 23.5 },
    { x: 15.5, y: 26.5 },
    { x: 12.5, y: 29.5 },
    { x: 5.5, y: 29.5 },
    { x: 2.5, y: 26.5 },
    { x: 2.5, y: 5.5 },
  ];
  const inner: Point[] = [
    { x: 11.5, y: 10.5 },
    { x: 32.5, y: 10.5 },
    { x: 33.5, y: 11.5 },
    { x: 33.5, y: 20.5 },
    { x: 32.5, y: 21.5 },
    { x: 29.5, y: 21.5 },
    { x: 26.5, y: 15.5 },
    { x: 14.5, y: 15.5 },
    { x: 11.5, y: 20.5 },
    { x: 10.5, y: 19.5 },
    { x: 10.5, y: 11.5 },
  ];
  const startX = 20;
  const finishLine: Segment = [
    { x: startX - 0.5, y: 2.15 },
    { x: startX - 0.5, y: 10.85 },
  ];
  const checkpoints: Segment[] = [
    [
      { x: 33.15, y: 16 },
      { x: 41.85, y: 16 },
    ],
    [
      { x: 20, y: 15.15 },
      { x: 20, y: 23.85 },
    ],
    [
      { x: 2.15, y: 16 },
      { x: 10.85, y: 16 },
    ],
  ];
  const mask = buildMask(cols, rows, outer, inner);
  const startPoints = pickStartPoints(cols, rows, mask, startX, 2.5, 10.5);
  const gateDirs: Point[] = [
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
  ];
  return finalizeTrack('street', 'Street', cols, rows, outer, inner, finishLine, { x: 1, y: 0 }, checkpoints, gateDirs, startPoints);
}

function buildHairpin(): Track {
  const cols = 48;
  const rows = 36;
  const ctrl: Point[] = [
    { x: 16, y: 7 },
    { x: 24, y: 7 },
    { x: 33, y: 7 },
    { x: 41, y: 10 },
    { x: 41, y: 19 },
    { x: 35, y: 28 },
    { x: 26, y: 29 },
    { x: 23, y: 22 },
    { x: 18, y: 20 },
    { x: 14, y: 28 },
    { x: 7, y: 27 },
    { x: 7, y: 16 },
    { x: 9, y: 9 },
  ];
  return buildTrackFromSpline('hairpin', 'Hairpin', cols, rows, ctrl, 5, 4.2, 22, 7);
}

function buildClover(): Track {
  const cols = 46;
  const rows = 36;
  const ctrl: Point[] = [
    { x: 15, y: 7 },
    { x: 23, y: 7 },
    { x: 31, y: 7 },
    { x: 39, y: 11 },
    { x: 39, y: 21 },
    { x: 33, y: 29 },
    { x: 25, y: 27 },
    { x: 23, y: 21 },
    { x: 20, y: 27 },
    { x: 11, y: 29 },
    { x: 7, y: 21 },
    { x: 7, y: 11 },
  ];
  return buildTrackFromSpline('clover', 'Clover', cols, rows, ctrl, 5, 4.2, 23, 7);
}

// ---- Procedural closed-loop track --------------------------------------------------------------

function buildProcedural(seed: number): Track {
  const cols = 48;
  const rows = 38;
  const cx = 24;
  const cy = 20;
  const halfWidth = 4.15;
  const startX = 24;
  const topY = 7;

  for (let attempt = 0; attempt < 40; attempt++) {
    const r = makeRng((seed + Math.imul(attempt, 0x9e3779b9)) >>> 0);
    const p2 = r.next() * Math.PI * 2;
    const p3 = r.next() * Math.PI * 2;
    const p4 = r.next() * Math.PI * 2;
    const a2 = (r.next() * 0.16 + 0.04) * 13;
    const a3 = (r.next() * 0.12 + 0.02) * 13;
    const a4 = r.next() * 0.07 * 13;
    const rxBase = 16.5;
    const ryBase = 12.2;

    const ctrl: Point[] = [];
    // Pin a clean straight along the top for start/finish (angles around -PI/2).
    ctrl.push({ x: 17, y: topY });
    ctrl.push({ x: 24, y: topY });
    ctrl.push({ x: 31, y: topY });

    // Generate 9 control points sweeping clockwise around the rest of the loop.
    const count = 9;
    const startAng = -Math.PI / 2 + 1.1;
    const endAng = (3 * Math.PI) / 2 - 1.1;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const ang = startAng + t * (endAng - startAng);
      const scale = 1 + (a2 * Math.cos(2 * ang + p2) + a3 * Math.cos(3 * ang + p3) + a4 * Math.cos(4 * ang + p4)) / 15;
      const x = cx + Math.cos(ang) * rxBase * scale;
      const y = cy + Math.sin(ang) * ryBase * scale;
      ctrl.push({
        x: Math.max(6.2, Math.min(cols - 6.2, round2(x))),
        y: Math.max(topY + 2.5, Math.min(rows - 6.2, round2(y))),
      });
    }

    const track = buildTrackFromSpline('random', 'Random', cols, rows, ctrl, 5, halfWidth, startX, topY);
    if (
      track.startPoints.length === 6 &&
      !polySelfIntersects(track.outer) &&
      !polySelfIntersects(track.inner) &&
      !polysIntersect(track.outer, track.inner) &&
      minPolyDistance(track.outer, track.inner) >= 6.0 &&
      isDrivableTrack(track)
    ) {
      return track;
    }
  }

  // Fallback guaranteed track with procedural tag.
  return { ...buildClover(), id: 'random', name: 'Random' };
}

// ---- BFS distance-to-finish & drivability check ------------------------------------------------

const DIRS8: readonly Point[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
  { x: 1, y: 1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: -1, y: -1 },
];

/**
 * Compute per-sector backward BFS distances to the finish line.
 * `bfsDists[cp][y * (cols + 1) + x]` is the grid-step distance to finish from `(x, y)` with checkpoint progress `cp`.
 */
export function ensureTrackBfs(track: Track): Int32Array[] {
  if (track.bfsDists) return track.bfsDists;
  const W = track.cols + 1;
  const N = W * (track.rows + 1);
  const numCp = track.checkpoints.length;
  const gates: Segment[] = [...track.checkpoints, track.finishLine];
  const dirs: Point[] = [...track.gateDirs, track.finishDir];
  const dists: Int32Array[] = [];

  const runSector = (gate: Segment, nextDist: Int32Array | null, checkDir: Point): Int32Array => {
    const dist = new Int32Array(N).fill(-1);
    // Tiny binary min-heap of [d, idx].
    const heapD: number[] = [];
    const heapI: number[] = [];
    const push = (d: number, idx: number) => {
      let i = heapD.length;
      heapD.push(d);
      heapI.push(idx);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapD[p]! <= d) break;
        heapD[i] = heapD[p]!;
        heapI[i] = heapI[p]!;
        i = p;
      }
      heapD[i] = d;
      heapI[i] = idx;
    };
    const pop = (): number => {
      const top = heapI[0]!;
      const ld = heapD.pop()!;
      const li = heapI.pop()!;
      if (heapD.length > 0) {
        let i = 0;
        const len = heapD.length;
        while (true) {
          let s = i * 2 + 1;
          if (s >= len) break;
          if (s + 1 < len && heapD[s + 1]! < heapD[s]!) s++;
          if (ld <= heapD[s]!) break;
          heapD[i] = heapD[s]!;
          heapI[i] = heapI[s]!;
          i = s;
        }
        heapD[i] = ld;
        heapI[i] = li;
      }
      return top;
    };

    // Seed points just before `gate` whose 1-step forward move crosses `gate` in `checkDir`.
    for (let y = 0; y <= track.rows; y++) {
      for (let x = 0; x <= track.cols; x++) {
        const idx = y * W + x;
        if (track.onTrackMask[idx] !== 1) continue;
        const p = { x, y };
        for (const d of DIRS8) {
          if (d.x * checkDir.x + d.y * checkDir.y <= 0) continue;
          const nx = x + d.x;
          const ny = y + d.y;
          if (nx < 0 || nx > track.cols || ny < 0 || ny > track.rows) continue;
          const nIdx = ny * W + nx;
          if (track.onTrackMask[nIdx] !== 1) continue;
          const np = { x: nx, y: ny };
          if (!isSegmentOnTrack(track, p, np)) continue;
          if (segmentHit(p, np, gate[0], gate[1]).hit) {
            const base = nextDist ? nextDist[nIdx]! : 0;
            if (base < 0) continue;
            const val = base + 1;
            if (dist[idx] === -1 || val < dist[idx]!) {
              dist[idx] = val;
              push(val, idx);
            }
          }
        }
      }
    }

    // Dijkstra backward without crossing `gate`.
    while (heapD.length > 0) {
      const curD = heapD[0]!;
      const idx = pop();
      if (curD !== dist[idx]) continue;
      const x = idx % W;
      const y = (idx - x) / W;
      const p = { x, y };
      for (const d of DIRS8) {
        const px = x + d.x;
        const py = y + d.y;
        if (px < 0 || px > track.cols || py < 0 || py > track.rows) continue;
        const pIdx = py * W + px;
        if (track.onTrackMask[pIdx] !== 1) continue;
        const prev = { x: px, y: py };
        if (!isSegmentOnTrack(track, prev, p)) continue;
        if (segmentHit(prev, p, gate[0], gate[1]).hit) continue;
        const nd = curD + 1;
        if (dist[pIdx] === -1 || nd < dist[pIdx]!) {
          dist[pIdx] = nd;
          push(nd, pIdx);
        }
      }
    }
    return dist;
  };

  let next: Int32Array | null = null;
  for (let s = numCp; s >= 0; s--) {
    const d = runSector(gates[s]!, next, dirs[s]!);
    dists[s] = d;
    next = d;
  }
  track.bfsDists = dists;
  let sum = 0;
  let cnt = 0;
  for (const sp of track.startPoints) {
    const d = dists[0]![sp.y * W + sp.x]!;
    if (d > 0) {
      sum += d;
      cnt++;
    }
  }
  track.lapLength = cnt > 0 ? Math.round(sum / cnt) : 40;
  return dists;
}

/** Remaining BFS grid distance to finish from `(pos, cp, lapsDone)` for `totalLaps`. */
export function trackDistanceToFinish(track: Track, pos: Point, cp: number, lapsDone: number, totalLaps: number): number {
  const dists = ensureTrackBfs(track);
  const idx = pos.y * (track.cols + 1) + pos.x;
  const sector = Math.min(dists.length - 1, Math.max(0, cp));
  const d = dists[sector]![idx] ?? -1;
  if (d < 0) return 9999;
  const remLaps = Math.max(0, totalLaps - 1 - lapsDone);
  return remLaps * (track.lapLength ?? 40) + d;
}

/** Check that all 6 start points have a valid drivable path all the way through every checkpoint to the finish. */
export function isDrivableTrack(track: Track): boolean {
  if (track.startPoints.length < 6) return false;
  const dists = ensureTrackBfs(track);
  const W = track.cols + 1;
  for (const sp of track.startPoints) {
    if (!isPointOnTrack(track, sp)) return false;
    if ((dists[0]![sp.y * W + sp.x] ?? -1) <= 0) return false;
  }
  return true;
}

// ---- Track factory & cache ---------------------------------------------------------------------

const staticCache = new Map<TrackId, Track>();
let randomCache: { seed: number; track: Track } | null = null;

export function getTrack(id: TrackId, seed = 1): Track {
  if (id === 'random') {
    const s = seed >>> 0;
    if (randomCache && randomCache.seed === s) return randomCache.track;
    const track = buildProcedural(s);
    randomCache = { seed: s, track };
    return track;
  }
  let t = staticCache.get(id);
  if (!t) {
    switch (id) {
      case 'oval':
        t = buildOval();
        break;
      case 'street':
        t = buildStreet();
        break;
      case 'hairpin':
        t = buildHairpin();
        break;
      case 'clover':
        t = buildClover();
        break;
    }
    staticCache.set(id, t);
  }
  return t;
}

/**
 * Pure, deterministic 2D rigid-body physics for Pen Fighters.
 * Pens are rigid capsules (mass + inertia) sliding on an open notebook desk with
 * Coulomb + light viscous friction, colliding with other pens and static OBB obstacles.
 */

export type DeskSize = 'small' | 'normal' | 'big';

export interface Vec2 {
  x: number;
  y: number;
}

export interface PenBody {
  seat: number;
  x: number;
  y: number;
  /** Orientation angle in radians. */
  a: number;
  vx: number;
  vy: number;
  /** Angular velocity in rad/s. */
  omega: number;
  lives: number;
  onDesk: boolean;
  /** Turns spent waiting because respawn spot was occupied. */
  blockedTurns: number;
  /** Monotonic elimination timestamp (bigger = survived longer). */
  eliminatedAt: number;
  spawnX: number;
  spawnY: number;
  spawnA: number;
}

export interface Obstacle {
  kind: 'eraser' | 'ruler';
  x: number;
  y: number;
  hw: number;
  hh: number;
  a: number;
  restitution: number;
}

export interface FlickInput {
  /** Normalized position along the pen axis [-1, 1]. */
  hit: number;
  /** Flick direction in radians. */
  angle: number;
  /** Normalized flick power [MIN_POWER, 1]. */
  power: number;
}

export interface Keyframe {
  /** Elapsed time in ms from the start of the flick. */
  t: number;
  /** Per-seat pose [x, y, a] or null if off-desk. */
  p: ([number, number, number] | null)[];
}

export interface FallEvent {
  t: number;
  seat: number;
  x: number;
  y: number;
}

/** A recorded collision, for presentation only. `b` is the other seat, or -1 eraser / -2 ruler. */
export interface Impact {
  t: number;
  x: number;
  y: number;
  /** Closing speed along the contact normal (px/s). */
  s: number;
  a: number;
  b: number;
}

export type Contact = Omit<Impact, 't'>;

export const MAX_IMPACTS = 16;
const MIN_IMPACT_SPEED = 25;

export interface SimResult {
  pens: PenBody[];
  frames: Keyframe[];
  hits: number[];
  falls: FallEvent[];
  impacts: Impact[];
  durMs: number;
}

/** Approach speed of body B toward A at contact point (cx, cy), read before the impulse is applied. */
function closingSpeed(
  a: PenBody,
  b: { x: number; y: number; vx: number; vy: number; omega: number },
  nx: number,
  ny: number,
  cx: number,
  cy: number,
): number {
  const rvx = b.vx - b.omega * (cy - b.y) - (a.vx - a.omega * (cy - a.y));
  const rvy = b.vy + b.omega * (cx - b.x) - (a.vy + a.omega * (cx - a.x));
  return -(rvx * nx + rvy * ny);
}

export const DT = 1 / 120;
export const MAX_STEPS = 420; // 3.5 seconds at 120 Hz
export const FRAME_STRIDE = 4; // 30 fps keyframes
/** Max distance (px) any point of a pen may travel per physics substep (pen width is 15). */
const MAX_STEP_TRAVEL = 7;
const MAX_SUBSTEPS = 3;

export const PEN_HALF_LEN = 32;
export const PEN_RADIUS = 7.5;
export const PEN_MASS = 1;
export const PEN_INERTIA = 360;

export const MIN_POWER = 0.08;
export const MAX_IMPULSE = 600;
export const LIN_FRICTION = 360;
export const ANG_FRICTION = 22;
export const VISCOUS_DRAG = 0.45;

export const PEN_RESTITUTION = 0.72;
export const IMPACT_FRICTION = 0.14;

const SLEEP_LIN = 4;
const SLEEP_ANG = 0.12;
const MAX_REACH_SQ = (PEN_HALF_LEN * 2 + PEN_RADIUS * 2 + 4) ** 2;

export const DESK_DIMS: Record<DeskSize, { hw: number; hh: number }> = {
  small: { hw: 210, hh: 140 },
  normal: { hw: 270, hh: 180 },
  big: { hw: 340, hh: 225 },
};

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function round1(v: number): number {
  const r = Math.round(v * 10) / 10;
  return r === 0 ? 0 : r;
}

export function round3(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
}

/** Build the desk obstacle layout for a given size and toggles. */
export function buildObstacles(size: DeskSize, eraser: boolean, ruler: boolean): Obstacle[] {
  const { hw, hh } = DESK_DIMS[size];
  const out: Obstacle[] = [];
  if (ruler) {
    out.push({
      kind: 'ruler',
      x: eraser ? -hw * 0.16 : 0,
      y: eraser ? -hh * 0.12 : 0,
      hw: hh * (eraser ? 0.3 : 0.36),
      hh: 7.5,
      a: eraser ? 1.31 : 1.35, // ~75-77 deg along spine
      restitution: 0.62,
    });
  }
  if (eraser) {
    out.push({
      kind: 'eraser',
      x: ruler ? hw * 0.18 : 0,
      y: ruler ? hh * 0.14 : 0,
      hw: 22,
      hh: 11,
      a: -0.35,
      restitution: 0.88,
    });
  }
  return out;
}

/** Compute initial spawn poses on an ellipse around the notebook center. */
export function buildSpawns(n: number, size: DeskSize): { x: number; y: number; a: number }[] {
  const { hw, hh } = DESK_DIMS[size];
  const rx = hw * 0.63;
  const ry = hh * 0.58;
  const out: { x: number; y: number; a: number }[] = [];
  for (let i = 0; i < n; i++) {
    const theta = (i / n) * Math.PI * 2 + Math.PI; // Seat 0 starts on left page
    const x = round1(Math.cos(theta) * rx);
    const y = round1(Math.sin(theta) * ry);
    const a = round3(theta + Math.PI / 2);
    out.push({ x, y, a });
  }
  return out;
}

export function clonePens(pens: readonly PenBody[]): PenBody[] {
  return pens.map((p) => ({ ...p }));
}

export function penEndpoints(p: { x: number; y: number; a: number }): {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  ux: number;
  uy: number;
} {
  const ux = Math.cos(p.a);
  const uy = Math.sin(p.a);
  const dx = ux * PEN_HALF_LEN;
  const dy = uy * PEN_HALF_LEN;
  return { ax: p.x - dx, ay: p.y - dy, bx: p.x + dx, by: p.y + dy, ux, uy };
}

/** Closest points between two line segments A0-A1 and B0-B1 (with parallel overlap centering). */
function closestSegments(
  ax0: number,
  ay0: number,
  ax1: number,
  ay1: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number,
): { px: number; py: number; qx: number; qy: number; distSq: number } {
  const d1x = ax1 - ax0;
  const d1y = ay1 - ay0;
  const d2x = bx1 - bx0;
  const d2y = by1 - by0;
  const rx = ax0 - bx0;
  const ry = ay0 - by0;

  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;
  const c = d1x * rx + d1y * ry;
  const b = d1x * d2x + d1y * d2y;
  const denom = a * e - b * b;

  let s = denom > 1e-8 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
  let t = (b * s + f) / e;
  if (t < 0) {
    t = 0;
    s = clamp(-c / a, 0, 1);
  } else if (t > 1) {
    t = 1;
    s = clamp((b - c) / a, 0, 1);
  }

  let px = ax0 + d1x * s;
  let py = ay0 + d1y * s;
  let qx = bx0 + d2x * t;
  let qy = by0 + d2y * t;
  let distSq = (qx - px) ** 2 + (qy - py) ** 2;

  // Center the contact for near-parallel broadside overlaps to avoid artificial torque.
  const cross = Math.abs(d1x * d2y - d1y * d2x);
  if (cross < 0.14 * Math.sqrt(a * e)) {
    const pB0 = ((bx0 - ax0) * d1x + (by0 - ay0) * d1y) / a;
    const pB1 = ((bx1 - ax0) * d1x + (by1 - ay0) * d1y) / a;
    const lo = Math.max(0, Math.min(pB0, pB1));
    const hi = Math.min(1, Math.max(pB0, pB1));
    if (hi > lo + 0.04) {
      const sMid = (lo + hi) * 0.5;
      const mx = ax0 + d1x * sMid;
      const my = ay0 + d1y * sMid;
      const tMid = clamp(((mx - bx0) * d2x + (my - by0) * d2y) / e, 0, 1);
      const nx = bx0 + d2x * tMid;
      const ny = by0 + d2y * tMid;
      const dMidSq = (nx - mx) ** 2 + (ny - my) ** 2;
      if (dMidSq <= distSq + 0.35) {
        px = mx;
        py = my;
        qx = nx;
        qy = ny;
        distSq = dMidSq;
      }
    }
  }

  return { px, py, qx, qy, distSq };
}

/** Closest contact between capsule segment (in world space) and an OBB obstacle. */
function capsuleVsObb(
  p: PenBody,
  o: Obstacle,
): { nx: number; ny: number; cx: number; cy: number; pen: number } | null {
  const ep = penEndpoints(p);
  const ca = Math.cos(-o.a);
  const sa = Math.sin(-o.a);
  const toLocal = (wx: number, wy: number) => {
    const dx = wx - o.x;
    const dy = wy - o.y;
    return { x: dx * ca - dy * sa, y: dx * sa + dy * ca };
  };
  const a0 = toLocal(ep.ax, ep.ay);
  const a1 = toLocal(ep.bx, ep.by);
  const dx = a1.x - a0.x;
  const dy = a1.y - a0.y;

  // Check if segment intersects the AABB interior via Liang-Barsky clip.
  let t0 = 0;
  let t1 = 1;
  const clip = (pVal: number, qVal: number): boolean => {
    if (Math.abs(pVal) < 1e-9) return qVal >= 0;
    const r = qVal / pVal;
    if (pVal < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  const inside =
    clip(-dx, a0.x + o.hw) && clip(dx, o.hw - a0.x) && clip(-dy, a0.y + o.hh) && clip(dy, o.hh - a0.y);

  let lnx = 0;
  let lny = 0;
  let lcx = 0;
  let lcy = 0;
  let pen = 0;

  if (inside && t0 <= t1) {
    const tm = (t0 + t1) * 0.5;
    const ix = a0.x + dx * tm;
    const iy = a0.y + dy * tm;
    const penX = o.hw - Math.abs(ix);
    const penY = o.hh - Math.abs(iy);
    if (penX < penY) {
      lnx = ix >= 0 ? 1 : -1;
      lny = 0;
      lcx = lnx * o.hw;
      lcy = iy;
      pen = penX + PEN_RADIUS;
    } else {
      lnx = 0;
      lny = iy >= 0 ? 1 : -1;
      lcx = ix;
      lcy = lny * o.hh;
      pen = penY + PEN_RADIUS;
    }
  } else {
    const ts: number[] = [0, 1];
    if (Math.abs(dx) > 1e-9) {
      for (const edge of [-o.hw, o.hw]) {
        const t = (edge - a0.x) / dx;
        if (t > 0 && t < 1) ts.push(t);
      }
    }
    if (Math.abs(dy) > 1e-9) {
      for (const edge of [-o.hh, o.hh]) {
        const t = (edge - a0.y) / dy;
        if (t > 0 && t < 1) ts.push(t);
      }
    }
    ts.sort((u, v) => u - v);
    const allT: number[] = [];
    for (let i = 0; i < ts.length; i++) {
      allT.push(ts[i]!);
      if (i + 1 < ts.length && ts[i + 1]! - ts[i]! > 1e-6) {
        allT.push((ts[i]! + ts[i + 1]!) * 0.5);
      }
    }

    let bestD2 = Infinity;
    let bestT = 0;
    let bestPx = 0;
    let bestPy = 0;
    let bestBx = 0;
    let bestBy = 0;
    for (const t of allT) {
      const px = a0.x + dx * t;
      const py = a0.y + dy * t;
      const bx = clamp(px, -o.hw, o.hw);
      const by = clamp(py, -o.hh, o.hh);
      const d2 = (px - bx) ** 2 + (py - by) ** 2;
      if (d2 < bestD2 - 1e-5) {
        bestD2 = d2;
        bestT = t;
        bestPx = px;
        bestPy = py;
        bestBx = bx;
        bestBy = by;
      }
    }
    // Prefer midpoint if multiple candidates share the minimum distance (flat face contact).
    let tieSum = 0;
    let tieCount = 0;
    for (const t of allT) {
      const px = a0.x + dx * t;
      const py = a0.y + dy * t;
      const bx = clamp(px, -o.hw, o.hw);
      const by = clamp(py, -o.hh, o.hh);
      const d2 = (px - bx) ** 2 + (py - by) ** 2;
      if (d2 <= bestD2 + 0.05) {
        tieSum += t;
        tieCount++;
      }
    }
    if (tieCount > 1) {
      const tm = tieSum / tieCount;
      const px = a0.x + dx * tm;
      const py = a0.y + dy * tm;
      const bx = clamp(px, -o.hw, o.hw);
      const by = clamp(py, -o.hh, o.hh);
      const d2 = (px - bx) ** 2 + (py - by) ** 2;
      if (d2 <= bestD2 + 0.1) {
        bestT = tm;
        bestD2 = d2;
        bestPx = px;
        bestPy = py;
        bestBx = bx;
        bestBy = by;
      }
    }

    if (bestD2 >= PEN_RADIUS * PEN_RADIUS) return null;
    const dist = Math.sqrt(bestD2);
    if (dist > 1e-6) {
      lnx = (bestPx - bestBx) / dist;
      lny = (bestPy - bestBy) / dist;
    } else {
      const sx = a0.x + dx * bestT;
      const sy = a0.y + dy * bestT;
      lnx = Math.abs(sx / o.hw) > Math.abs(sy / o.hh) ? Math.sign(sx) || 1 : 0;
      lny = lnx === 0 ? Math.sign(sy) || 1 : 0;
    }
    lcx = bestBx;
    lcy = bestBy;
    pen = PEN_RADIUS - dist;
  }

  // Transform back to world space.
  const cw = Math.cos(o.a);
  const sw = Math.sin(o.a);
  return {
    nx: lnx * cw - lny * sw,
    ny: lnx * sw + lny * cw,
    cx: o.x + lcx * cw - lcy * sw,
    cy: o.y + lcx * sw + lcy * cw,
    pen,
  };
}

/**
 * Resolve rigid-body collision impulse between pen A and body B (pen or static obstacle).
 * Normal (nx, ny) points from A toward B. Conserves linear and angular momentum when B is dynamic.
 */
export function resolveRigidImpulse(
  a: PenBody,
  b: { x: number; y: number; vx: number; vy: number; omega: number; invMass: number; invInertia: number },
  nx: number,
  ny: number,
  cx: number,
  cy: number,
  restitution: number,
  friction: number,
): boolean {
  const invMassA = 1 / PEN_MASS;
  const invInertiaA = 1 / PEN_INERTIA;

  const rAx = cx - a.x;
  const rAy = cy - a.y;
  const rBx = cx - b.x;
  const rBy = cy - b.y;

  const vAx = a.vx - a.omega * rAy;
  const vAy = a.vy + a.omega * rAx;
  const vBx = b.vx - b.omega * rBy;
  const vBy = b.vy + b.omega * rBx;

  const rvx = vBx - vAx;
  const rvy = vBy - vAy;
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return false;

  const rnA = rAx * ny - rAy * nx;
  const rnB = rBx * ny - rBy * nx;
  const denomN = invMassA + b.invMass + rnA * rnA * invInertiaA + rnB * rnB * b.invInertia;
  if (denomN <= 1e-9) return false;

  const j = (-(1 + restitution) * vn) / denomN;
  const jx = j * nx;
  const jy = j * ny;

  a.vx -= jx * invMassA;
  a.vy -= jy * invMassA;
  a.omega -= (rAx * jy - rAy * jx) * invInertiaA;

  b.vx += jx * b.invMass;
  b.vy += jy * b.invMass;
  b.omega += (rBx * jy - rBy * jx) * b.invInertia;

  // Tangential friction impulse (also conserves total momentum).
  const tx = -ny;
  const ty = nx;
  const vt = rvx * tx + rvy * ty;
  if (Math.abs(vt) > 1e-6 && friction > 0) {
    const rtA = rAx * ty - rAy * tx;
    const rtB = rBx * ty - rBy * tx;
    const denomT = invMassA + b.invMass + rtA * rtA * invInertiaA + rtB * rtB * b.invInertia;
    const jt = clamp(-vt / denomT, -j * friction, j * friction);
    const jtx = jt * tx;
    const jty = jt * ty;
    a.vx -= jtx * invMassA;
    a.vy -= jty * invMassA;
    a.omega -= (rAx * jty - rAy * jtx) * invInertiaA;
    b.vx += jtx * b.invMass;
    b.vy += jty * b.invMass;
    b.omega += (rBx * jty - rBy * jtx) * b.invInertia;
  }

  return true;
}

/** Check if a pen pose overlaps another on-desk pen or obstacle. */
export function isSpotFree(
  x: number,
  y: number,
  a: number,
  ignoreSeat: number,
  pens: readonly PenBody[],
  obstacles: readonly Obstacle[],
  hw: number,
  hh: number,
): boolean {
  if (Math.abs(x) > hw - 10 || Math.abs(y) > hh - 10) return false;
  const probe: PenBody = {
    seat: ignoreSeat,
    x,
    y,
    a,
    vx: 0,
    vy: 0,
    omega: 0,
    lives: 1,
    onDesk: true,
    blockedTurns: 0,
    eliminatedAt: 0,
    spawnX: x,
    spawnY: y,
    spawnA: a,
  };
  const epA = penEndpoints(probe);
  const minPenDistSq = (PEN_RADIUS * 2 + 2.5) ** 2;
  for (const other of pens) {
    if (!other.onDesk || other.seat === ignoreSeat) continue;
    if ((other.x - x) ** 2 + (other.y - y) ** 2 > MAX_REACH_SQ) continue;
    const epB = penEndpoints(other);
    const { distSq } = closestSegments(epA.ax, epA.ay, epA.bx, epA.by, epB.ax, epB.ay, epB.bx, epB.by);
    if (distSq < minPenDistSq) return false;
  }
  for (const o of obstacles) {
    if (capsuleVsObb(probe, o) !== null) return false;
  }
  return true;
}

/** Find the closest free spot inside the shrunken desk near (tx, ty). */
export function findRespawnSpot(
  tx: number,
  ty: number,
  a: number,
  seat: number,
  pens: readonly PenBody[],
  obstacles: readonly Obstacle[],
  hw: number,
  hh: number,
): { x: number; y: number } | null {
  const cx = clamp(tx, -hw + 14, hw - 14);
  const cy = clamp(ty, -hh + 14, hh - 14);
  if (isSpotFree(cx, cy, a, seat, pens, obstacles, hw, hh)) return { x: round1(cx), y: round1(cy) };
  for (let r = 18; r <= Math.max(hw, hh) * 1.4; r += 18) {
    for (let k = 0; k < 12; k++) {
      const ang = (k / 12) * Math.PI * 2;
      const px = clamp(cx + Math.cos(ang) * r, -hw + 14, hw - 14);
      const py = clamp(cy + Math.sin(ang) * r, -hh + 14, hh - 14);
      if (isSpotFree(px, py, a, seat, pens, obstacles, hw, hh)) return { x: round1(px), y: round1(py) };
    }
  }
  return null;
}

/** Apply a flick impulse to a pen using constant-energy scaling at offset `hit`. */
export function applyFlickImpulse(p: PenBody, flick: FlickInput): void {
  const hit = clamp(flick.hit, -1, 1);
  const power = clamp(flick.power, MIN_POWER, 1);
  const ux = Math.cos(p.a);
  const uy = Math.sin(p.a);
  const rx = ux * (hit * PEN_HALF_LEN);
  const ry = uy * (hit * PEN_HALF_LEN);
  const dx = Math.cos(flick.angle);
  const dy = Math.sin(flick.angle);
  const rPerp = rx * dy - ry * dx;
  const scale = 1 / Math.sqrt(1 + (rPerp * rPerp * PEN_MASS) / PEN_INERTIA);
  const mag = power * MAX_IMPULSE * scale;
  const jx = dx * mag;
  const jy = dy * mag;
  p.vx += jx / PEN_MASS;
  p.vy += jy / PEN_MASS;
  p.omega += (rx * jy - ry * jx) / PEN_INERTIA;
}

function isMoving(p: PenBody): boolean {
  return p.vx !== 0 || p.vy !== 0 || p.omega !== 0;
}

/** Advance all on-desk pens by `dt`, resolving collisions and optional friction. */
export function stepWorld(
  pens: PenBody[],
  obstacles: readonly Obstacle[],
  dt: number,
  applyFriction = true,
  contacts?: Contact[],
): { collided: boolean } {
  let collided = false;
  for (const p of pens) {
    if (!p.onDesk || !isMoving(p)) continue;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.a += p.omega * dt;
  }

  const twoR = PEN_RADIUS * 2;
  const twoRSq = twoR * twoR;
  for (let i = 0; i < pens.length; i++) {
    const a = pens[i]!;
    if (!a.onDesk) continue;
    for (let j = i + 1; j < pens.length; j++) {
      const b = pens[j]!;
      if (!b.onDesk || (!isMoving(a) && !isMoving(b))) continue;
      if ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 > MAX_REACH_SQ) continue;
      const epA = penEndpoints(a);
      const epB = penEndpoints(b);
      const { px, py, qx, qy, distSq } = closestSegments(
        epA.ax,
        epA.ay,
        epA.bx,
        epA.by,
        epB.ax,
        epB.ay,
        epB.bx,
        epB.by,
      );
      if (distSq >= twoRSq) continue;
      const dist = Math.sqrt(distSq);
      let nx: number;
      let ny: number;
      if (dist > 1e-6) {
        nx = (qx - px) / dist;
        ny = (qy - py) / dist;
      } else {
        const cd = Math.hypot(b.x - a.x, b.y - a.y);
        if (cd > 1e-6) {
          nx = (b.x - a.x) / cd;
          ny = (b.y - a.y) / cd;
        } else {
          nx = -epA.uy;
          ny = epA.ux;
        }
      }
      const pen = twoR - dist;
      if (pen > 0.02) {
        const push = (pen - 0.02) * 0.45;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
      const cx = (px + qx) * 0.5;
      const cy = (py + qy) * 0.5;
      const dynB = {
        x: b.x,
        y: b.y,
        vx: b.vx,
        vy: b.vy,
        omega: b.omega,
        invMass: 1 / PEN_MASS,
        invInertia: 1 / PEN_INERTIA,
      };
      const speed = contacts ? closingSpeed(a, dynB, nx, ny, cx, cy) : 0;
      if (resolveRigidImpulse(a, dynB, nx, ny, cx, cy, PEN_RESTITUTION, IMPACT_FRICTION)) {
        contacts?.push({ x: cx, y: cy, s: speed, a: a.seat, b: b.seat });
        b.vx = dynB.vx;
        b.vy = dynB.vy;
        b.omega = dynB.omega;
        collided = true;
      }
    }
  }

  for (const p of pens) {
    if (!p.onDesk || !isMoving(p)) continue;
    for (const o of obstacles) {
      const reach = PEN_HALF_LEN + PEN_RADIUS + o.hw + o.hh + 2;
      if ((p.x - o.x) ** 2 + (p.y - o.y) ** 2 > reach * reach) continue;
      const hit = capsuleVsObb(p, o);
      if (!hit) continue;
      if (hit.pen > 0.02) {
        const push = (hit.pen - 0.02) * 0.85;
        p.x += hit.nx * push;
        p.y += hit.ny * push;
      }
      const staticB = { x: o.x, y: o.y, vx: 0, vy: 0, omega: 0, invMass: 0, invInertia: 0 };
      const speed = contacts ? closingSpeed(p, staticB, -hit.nx, -hit.ny, hit.cx, hit.cy) : 0;
      if (resolveRigidImpulse(p, staticB, -hit.nx, -hit.ny, hit.cx, hit.cy, o.restitution, IMPACT_FRICTION)) {
        contacts?.push({ x: hit.cx, y: hit.cy, s: speed, a: p.seat, b: o.kind === 'eraser' ? -1 : -2 });
        collided = true;
      }
    }
  }

  if (applyFriction) {
    for (const p of pens) {
      if (!p.onDesk || !isMoving(p)) continue;
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 0) {
        const nsp = Math.max(0, sp * (1 - VISCOUS_DRAG * dt) - LIN_FRICTION * dt);
        const s = nsp / sp;
        p.vx *= s;
        p.vy *= s;
      }
      const aw = Math.abs(p.omega);
      if (aw > 0) {
        const naw = Math.max(0, aw * (1 - VISCOUS_DRAG * dt) - ANG_FRICTION * dt);
        p.omega = Math.sign(p.omega) * naw;
      }
      if (Math.hypot(p.vx, p.vy) < SLEEP_LIN && Math.abs(p.omega) < SLEEP_ANG) {
        p.vx = 0;
        p.vy = 0;
        p.omega = 0;
      }
    }
  }

  return { collided };
}

function captureFrame(pens: readonly PenBody[], tMs: number): Keyframe {
  return {
    t: tMs,
    p: pens.map((p) => (p.onDesk ? [round1(p.x), round1(p.y), round3(p.a)] : null)),
  };
}

/** Normalize angle to [-PI, PI]. */
export function wrapAngle(a: number): number {
  let x = a % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  if (x < -Math.PI) x += Math.PI * 2;
  return x;
}

/**
 * Simulate an entire flick deterministically until all pens settle or MAX_STEPS is reached.
 * When `record` is false (bot lookahead), skips keyframe/event allocation.
 */
export function simulateFlick(
  initialPens: readonly PenBody[],
  seat: number,
  flick: FlickInput,
  hw: number,
  hh: number,
  obstacles: readonly Obstacle[],
  moveSeq: number,
  record: boolean,
  maxSteps = MAX_STEPS,
): SimResult {
  const pens = clonePens(initialPens);
  const mover = pens[seat];
  if (!mover || !mover.onDesk) {
    return { pens, frames: [], hits: [], falls: [], impacts: [], durMs: 0 };
  }

  applyFlickImpulse(mover, flick);

  const frames: Keyframe[] = record ? [captureFrame(pens, 0)] : [];
  const hits: number[] = [];
  const falls: FallEvent[] = [];
  const impacts: Impact[] = [];
  const contacts: Contact[] | undefined = record ? [] : undefined;
  let lastHitT = -100;
  let lastStep = 0;

  for (let step = 1; step <= maxSteps; step++) {
    lastStep = step;
    // Substep fast bodies (spinning tips can move ~10 px per 1/120 s) so pens cannot tunnel through each other.
    let fastest = 0;
    for (const p of pens) {
      if (!p.onDesk) continue;
      const sp = Math.hypot(p.vx, p.vy) + Math.abs(p.omega) * PEN_HALF_LEN;
      if (sp > fastest) fastest = sp;
    }
    const subs = clamp(Math.ceil((fastest * DT) / MAX_STEP_TRAVEL), 1, MAX_SUBSTEPS);
    let collided = false;
    for (let k = 0; k < subs; k++) {
      if (stepWorld(pens, obstacles, DT / subs, true, contacts).collided) collided = true;
    }
    const tMs = Math.round(step * DT * 1000);
    if (contacts) {
      for (const c of contacts) addImpact(impacts, tMs, c);
      contacts.length = 0;
    }

    if (record && collided && tMs - lastHitT >= 60 && hits.length < 24) {
      hits.push(tMs);
      lastHitT = tMs;
    }

    for (const p of pens) {
      if (!p.onDesk) continue;
      if (Math.abs(p.x) > hw || Math.abs(p.y) > hh) {
        p.onDesk = false;
        p.vx = 0;
        p.vy = 0;
        p.omega = 0;
        p.lives = Math.max(0, p.lives - 1);
        if (p.lives === 0) {
          p.eliminatedAt = moveSeq * 10_000 + tMs;
        }
        if (record) {
          falls.push({ t: tMs, seat: p.seat, x: round1(p.x), y: round1(p.y) });
        }
      }
    }

    const anyMoving = pens.some((p) => p.onDesk && isMoving(p));
    if (record && (step % FRAME_STRIDE === 0 || !anyMoving)) {
      frames.push(captureFrame(pens, tMs));
    }
    if (!anyMoving) break;
  }

  for (const p of pens) {
    p.vx = 0;
    p.vy = 0;
    p.omega = 0;
    p.x = round1(p.x);
    p.y = round1(p.y);
    p.a = round3(wrapAngle(p.a));
  }

  const durMs = Math.round(lastStep * DT * 1000);
  // Keep only the strongest few, in time order.
  impacts.sort((u, v) => v.s - u.s || u.t - v.t);
  impacts.length = Math.min(impacts.length, MAX_IMPACTS);
  impacts.sort((u, v) => u.t - v.t);
  return { pens, frames, hits, falls, impacts, durMs };
}

/** Record a contact, folding repeated touches of the same pair within 90 ms into the strongest one. */
function addImpact(list: Impact[], t: number, c: Contact): void {
  if (c.s < MIN_IMPACT_SPEED) return;
  const s = Math.round(Math.min(5000, c.s));
  for (let i = list.length - 1; i >= 0 && t - list[i]!.t < 90; i--) {
    const o = list[i]!;
    if (o.a !== c.a || o.b !== c.b) continue;
    if (s > o.s) list[i] = { ...o, s };
    return;
  }
  list.push({ t, x: round1(c.x), y: round1(c.y), s, a: c.a, b: c.b });
}

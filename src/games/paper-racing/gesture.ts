/**
 * Pointer state machine (pure). A move can only be chosen by one finger that goes down on a candidate point and
 * lifts on the same point; anything that ever panned or pinched can never submit.
 */
export interface XY {
  x: number;
  y: number;
}

export type GestureStep =
  | { type: 'none' }
  | { type: 'aim' }
  | { type: 'pan'; dx: number; dy: number }
  | { type: 'pinch'; scale: number; from: XY; to: XY };

/** Finger travel before a press on empty paper becomes a pan. */
export const PAN_SLOP = 8;

export class Gesture {
  mode: 'idle' | 'aim' | 'press' | 'pan' | 'pinch' = 'idle';
  private pts = new Map<number, XY>();
  private start: XY = { x: 0, y: 0 };
  private target = -1;
  private over = -1;

  get size(): number {
    return this.pts.size;
  }

  /** The point being held and still under the finger, else -1. */
  get preview(): number {
    return this.mode === 'aim' && this.over === this.target ? this.target : -1;
  }

  /** `hit`: candidate under the pointer, -1 for none. */
  down(id: number, p: XY, hit: number): void {
    this.pts.set(id, p);
    if (this.pts.size === 1) {
      this.start = p;
      this.target = this.over = hit;
      this.mode = hit >= 0 ? 'aim' : 'press';
    } else {
      this.mode = 'pinch';
      this.target = -1;
    }
  }

  move(id: number, p: XY, hit: number): GestureStep {
    const prev = this.pts.get(id);
    if (!prev) return { type: 'none' };
    if (this.mode === 'pinch' && this.pts.size >= 2) {
      const before = this.pair();
      this.pts.set(id, p);
      const after = this.pair();
      return { type: 'pinch', scale: after.dist / before.dist, from: before.mid, to: after.mid };
    }
    this.pts.set(id, p);
    if (this.mode === 'aim') {
      this.over = hit;
      return { type: 'aim' };
    }
    if (this.mode === 'press') {
      if (Math.hypot(p.x - this.start.x, p.y - this.start.y) <= PAN_SLOP) return { type: 'none' };
      this.mode = 'pan';
    }
    return { type: 'pan', dx: p.x - prev.x, dy: p.y - prev.y };
  }

  /** Returns the candidate to play (or -1) and whether this was a plain tap that moved nothing. */
  up(id: number, hit: number): { pick: number; tap: boolean } {
    if (!this.pts.delete(id)) return { pick: -1, tap: false };
    const pick = this.mode === 'aim' && this.pts.size === 0 && hit === this.target ? this.target : -1;
    const tap = this.mode === 'press' && this.pts.size === 0;
    if (this.pts.size === 0) this.mode = 'idle';
    else if (this.pts.size === 1) this.mode = 'pan';
    return { pick, tap };
  }

  cancel(id: number): void {
    this.pts.delete(id);
    this.target = -1;
    this.mode = this.pts.size === 0 ? 'idle' : 'pan';
  }

  /** The state changed under the finger: whatever is held can no longer be played. */
  disarm(): void {
    if (this.mode === 'aim') this.mode = 'press';
    this.target = this.over = -1;
  }

  private pair(): { dist: number; mid: XY } {
    const [a, b] = [...this.pts.values()] as [XY, XY];
    return { dist: Math.hypot(b.x - a.x, b.y - a.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }
}

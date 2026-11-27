/**
 * A crisp, auto-resizing canvas that fills its parent. Draw in CSS pixels; devicePixelRatio is handled.
 *
 *   const pc = new PaperCanvas(mount, (ctx, w, h) => draw(ctx, w, h));
 *   pc.canvas.addEventListener('pointerdown', (e) => { const p = pc.point(e); ... });
 *   pc.redraw();          // after a state change
 *   pc.animate(400);      // redraw every frame for 400 ms (pen-stroke animations)
 */
export type DrawFn = (ctx: CanvasRenderingContext2D, w: number, h: number, now: number) => void;

export class PaperCanvas {
  readonly canvas: HTMLCanvasElement;
  /** Box that takes the free space in the parent; the canvas is absolutely positioned inside it. */
  readonly box: HTMLDivElement;
  readonly ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  private ro: ResizeObserver | null = null;
  private raf = 0;
  private animUntil = 0;
  private destroyed = false;

  constructor(
    parent: HTMLElement,
    private draw: DrawFn,
  ) {
    this.box = document.createElement('div');
    this.box.className = 'paper-box';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'paper-canvas';
    this.canvas.style.touchAction = 'none';
    this.box.append(this.canvas);
    parent.append(this.box);
    this.ctx = this.canvas.getContext('2d')!;
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(this.box);
    }
    this.resize();
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    const pw = Math.round(this.w * dpr);
    const ph = Math.round(this.h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.paint(performance.now());
  }

  /** Pointer/mouse event -> canvas CSS-pixel coordinates. */
  point(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private paint(now: number): void {
    if (this.destroyed) return;
    this.ctx.clearRect(0, 0, this.w, this.h);
    this.draw(this.ctx, this.w, this.h, now);
  }

  redraw(): void {
    if (this.raf) return; // a frame is already queued
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** Keep redrawing every frame for `ms` (from now). */
  animate(ms: number): void {
    this.animUntil = Math.max(this.animUntil, performance.now() + ms);
    this.redraw();
  }

  private frame(t: number): void {
    this.raf = 0;
    this.paint(t);
    if (t < this.animUntil) this.redraw();
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.box.remove();
  }
}

/** 0..1 eased progress of an animation that started at `start` and lasts `dur` ms. */
export function progress(now: number, start: number, dur: number): number {
  if (dur <= 0) return 1;
  const t = Math.min(1, Math.max(0, (now - start) / dur));
  return 1 - (1 - t) * (1 - t);
}

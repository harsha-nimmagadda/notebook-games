/** Tic-Tac-Toe sounds: synth fallbacks (marker squeak, highlighter swipe, paper rip, scribble, crumple, win). */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;

export const sounds = {
  /** Marker squeak: two quick strokes (X) or one round stroke (O). */
  squeak(strokes: number): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (let i = 0; i < strokes; i++) {
      const r = 0.92 + Math.random() * 0.16;
      const at = i * 0.12;
      s.noise({ dur: 0.1, gain: 0.07, freq: 1700 * r, to: 2500 * r, q: 5, at });
      s.tone({ freq: 1200 * r, to: 1750 * r, dur: 0.09, type: 'triangle', gain: 0.03, at });
    }
    s.tone({ freq: 160, to: 110, dur: 0.05, type: 'sine', gain: 0.1, at: strokes * 0.12 });
  },
  /** Highlighter swipe across the winning line. */
  swipe(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.3, gain: 0.09, freq: 800, to: 1700, q: 0.8 });
    s.tone({ freq: 523.25, to: 1046.5, dur: 0.16, type: 'sine', gain: 0.14, at: 0.14 });
    s.tone({ freq: 1318.5, dur: 0.1, type: 'triangle', gain: 0.08, at: 0.24 });
  },
  /** Paper rip as the note peels off the stack. */
  rip(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.22, gain: 0.13, freq: 2600, to: 900, q: 0.7 });
    for (let i = 0; i < 6; i++) s.noise({ dur: 0.025, gain: 0.07, freq: 3000 + Math.random() * 1500, to: 1500, q: 1.5, at: i * 0.03 });
    s.tone({ freq: 140, to: 90, dur: 0.1, type: 'sine', gain: 0.07, at: 0.2 });
  },
  /** A scribble-out for a draw. */
  scribble(): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (let i = 0; i < 7; i++) s.noise({ dur: 0.06, gain: 0.07, freq: i % 2 ? 2300 : 3100, to: i % 2 ? 3100 : 2300, q: 3, at: i * 0.06 });
    s.tone({ freq: 220, to: 160, dur: 0.3, type: 'triangle', gain: 0.05, at: 0.1 });
  },
  /** Paper crumple. */
  crumple(): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (let i = 0; i < 9; i++) s.noise({ dur: 0.03, gain: 0.08, freq: 1800 + Math.random() * 2500, to: 900, q: 1, at: i * 0.035 + Math.random() * 0.02 });
  },
  /** Short celebratory run. */
  win(): void {
    if (!ok()) return;
    const s = sfx.synth;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => s.tone({ freq: f, dur: 0.14, type: 'triangle', gain: 0.15, at: i * 0.09 }));
  },
  /** Soft thump when a note lands on the pile. */
  stick(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 260, to: 120, dur: 0.09, type: 'sine', gain: 0.14 });
    sfx.synth.noise({ dur: 0.05, gain: 0.05, freq: 1200, to: 600, q: 1 });
  },
};

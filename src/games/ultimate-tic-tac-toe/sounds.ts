/** Ultimate Tic-Tac-Toe sounds: synth fallbacks (pencil scratch, hatching, board win, match win). */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;

export const sounds = {
  /** Sharp pencil scratch: 2 quick strokes for X, 1 smooth loop for O. */
  scratch(strokes: number): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (let i = 0; i < strokes; i++) {
      const r = 0.92 + Math.random() * 0.16;
      const at = i * 0.095;
      s.noise({ dur: 0.085, gain: 0.085, freq: 2900 * r, to: 1900 * r, q: 1.8, at });
      s.noise({ dur: 0.035, gain: 0.05, freq: 4200 * r, to: 3100 * r, q: 2.5, at: at + 0.025 });
    }
    s.tone({ freq: 210, to: 140, dur: 0.04, type: 'sine', gain: 0.06, at: strokes * 0.095 });
  },

  /** Coloured-pencil hatching sweeping back and forth across a won board. */
  hatch(): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (let i = 0; i < 6; i++) {
      const up = i % 2 === 0;
      s.noise({
        dur: 0.055,
        gain: 0.065,
        freq: up ? 2400 : 3200,
        to: up ? 3300 : 2300,
        q: 1.6,
        at: i * 0.048,
      });
    }
  },

  /** Grey scribble-out for a drawn small board. */
  scribble(): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (let i = 0; i < 5; i++) {
      s.noise({
        dur: 0.05,
        gain: 0.06,
        freq: i % 2 ? 2100 : 2800,
        to: i % 2 ? 2800 : 2100,
        q: 2.2,
        at: i * 0.052,
      });
    }
    s.tone({ freq: 230, to: 165, dur: 0.22, type: 'triangle', gain: 0.045, at: 0.04 });
  },

  /** Small-board claim chime + firm pencil stamp. */
  boardWin(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.tone({ freq: 523.25, to: 659.25, dur: 0.11, type: 'triangle', gain: 0.14 });
    s.tone({ freq: 783.99, dur: 0.13, type: 'triangle', gain: 0.12, at: 0.08 });
    s.tone({ freq: 150, to: 90, dur: 0.06, type: 'sine', gain: 0.12, at: 0.02 });
  },

  /** Celebratory run when the 3-in-a-row match line lands. */
  matchWin(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.26, gain: 0.08, freq: 1800, to: 3200, q: 1.2 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      s.tone({ freq: f, dur: 0.16, type: 'triangle', gain: 0.15, at: 0.08 + i * 0.09 }),
    );
  },
};

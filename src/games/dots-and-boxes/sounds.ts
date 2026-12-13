/** Dots and Boxes sounds: synth fallbacks (pen scratch, highlighter swipe, pop, combo, win jingle). */
import { sfx } from '../../shell/sfx';

const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

const ok = () => !sfx.muted && sfx.synth.ready;

export const sounds = {
  /** Pen scratch while a line is drawn. */
  pen(): void {
    if (!ok()) return;
    const s = sfx.synth;
    const r = 0.9 + Math.random() * 0.2;
    s.noise({ dur: 0.16, gain: 0.1, freq: 3400 * r, to: 2100 * r, q: 1.3 });
    s.noise({ dur: 0.05, gain: 0.07, freq: 4200, to: 3000, q: 2, at: 0.05 });
  },
  /** Highlighter swipe + pop when a box closes; `combo` (1, 2, 3...) raises the pitch. */
  claim(combo: number): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.28, gain: 0.08, freq: 900, to: 1500, q: 0.8, at: 0.02 });
    const f = NOTES[Math.min(NOTES.length - 1, Math.max(0, combo - 1))]!;
    s.tone({ freq: f * 0.8, to: f * 1.5, dur: 0.1, type: 'sine', gain: 0.2, at: 0.12 });
    s.tone({ freq: f * 2, dur: 0.08, type: 'triangle', gain: 0.09, at: 0.16 });
  },
  /** Short celebratory run. */
  win(): void {
    if (!ok()) return;
    const s = sfx.synth;
    [0, 2, 4, 5, 7].forEach((n, i) => s.tone({ freq: NOTES[n]!, dur: 0.14, type: 'triangle', gain: 0.16, at: i * 0.09 }));
  },
};

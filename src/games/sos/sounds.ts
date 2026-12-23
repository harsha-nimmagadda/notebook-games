/** SOS sounds: synth fallbacks (rubber stamp thump, stamp switch click, highlighter stripe chime, win). */
import { sfx } from '../../shell/sfx';

const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

const ok = () => !sfx.muted && sfx.synth.ready;

export const sounds = {
  /** Solid rubber-stamp thump onto newsprint. */
  thump(): void {
    if (!ok()) return;
    const s = sfx.synth;
    const r = 0.94 + Math.random() * 0.12;
    s.tone({ freq: 165 * r, to: 56 * r, dur: 0.085, type: 'sine', gain: 0.22 });
    s.noise({ dur: 0.045, gain: 0.1, freq: 920 * r, to: 420 * r, q: 1.1 });
  },

  /** Tactile wooden clack when picking S or O stamp. */
  pick(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.tone({ freq: 740, to: 410, dur: 0.032, type: 'triangle', gain: 0.09 });
    s.noise({ dur: 0.02, gain: 0.05, freq: 1800, to: 1100, q: 1.5 });
  },

  /** Highlighter swipe + rising chime for each completed SOS (`combo` = 1, 2, 3...). */
  stripe(combo: number): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.18, gain: 0.075, freq: 920, to: 1750, q: 0.85 });
    const f = NOTES[Math.min(NOTES.length - 1, Math.max(0, combo - 1))]!;
    s.tone({ freq: f * 0.85, to: f * 1.35, dur: 0.1, type: 'sine', gain: 0.18, at: 0.05 });
    s.tone({ freq: f * 2, dur: 0.08, type: 'triangle', gain: 0.08, at: 0.09 });
  },

  /** Celebratory run when the match ends. */
  win(): void {
    if (!ok()) return;
    const s = sfx.synth;
    [0, 2, 4, 5, 7].forEach((n, i) =>
      s.tone({ freq: NOTES[n]!, dur: 0.14, type: 'triangle', gain: 0.15, at: i * 0.09 }),
    );
  },
};

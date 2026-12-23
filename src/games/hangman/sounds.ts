/** Hangman sounds: synth fallbacks (chalk tap, chalk screech, flourish, felt eraser wipe). */
import { sfx } from '../../shell/sfx';

const SPARKLE = [523.25, 659.25, 783.99, 1046.5];

const ok = () => !sfx.muted && sfx.synth.ready;

export const sounds = {
  /** Subtle wooden/chalk click when setting a word or tapping UI. */
  chalkClick(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.tone({ freq: 620, to: 390, dur: 0.03, type: 'triangle', gain: 0.08 });
    s.noise({ dur: 0.025, gain: 0.045, freq: 2400, to: 1500, q: 1.4 });
  },

  /** Crisp chalk tap as each correct letter is chalked into a blank. */
  chalkTap(step = 0): void {
    if (!ok()) return;
    const s = sfx.synth;
    const pitch = Math.min(1.45, 1 + step * 0.08);
    s.noise({ dur: 0.055, gain: 0.1, freq: 2800 * pitch, to: 1900 * pitch, q: 1.4 });
    s.tone({ freq: 520 * pitch, to: 680 * pitch, dur: 0.075, type: 'triangle', gain: 0.11 });
  },

  /** Dry chalk scrape + brief chalk squeak/screech on a wrong guess. */
  chalkScreech(): void {
    if (!ok()) return;
    const s = sfx.synth;
    const r = 0.94 + Math.random() * 0.12;
    s.noise({ dur: 0.18, gain: 0.11, freq: 2200 * r, to: 3400 * r, q: 2.8 });
    s.tone({ freq: 1480 * r, to: 1860 * r, dur: 0.12, type: 'sine', gain: 0.065, attack: 0.015 });
    s.tone({ freq: 230, to: 155, dur: 0.11, type: 'triangle', gain: 0.08, at: 0.03 });
  },

  /** Chalk underline swoosh + celebratory sparkle when solving the word. */
  flourish(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.22, gain: 0.085, freq: 1700, to: 3200, q: 1.1 });
    SPARKLE.forEach((f, i) => {
      s.tone({ freq: f, dur: 0.15, type: 'triangle', gain: 0.14, at: 0.04 + i * 0.075 });
    });
  },

  /** Soft rhythmic felt-eraser brushing across the slate before the next round. */
  eraserWipe(): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (let i = 0; i < 4; i++) {
      const up = i % 2 === 0;
      s.noise({
        dur: 0.16,
        gain: 0.075,
        freq: up ? 780 : 1080,
        to: up ? 1150 : 720,
        q: 0.75,
        at: i * 0.21,
      });
    }
  },
};

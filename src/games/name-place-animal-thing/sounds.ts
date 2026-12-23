/** Classroom sounds, all synthesised: letter roll, rubber stamp, school bell, grading pen, star, vote. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;

export const sounds = {
  /** Slot-machine clicks while the letter rolls (about 700 ms, slowing down). */
  roll(): void {
    if (!ok()) return;
    [0, 0.06, 0.12, 0.19, 0.27, 0.36, 0.47, 0.6].forEach((at, i) =>
      sfx.synth.tone({ freq: 620 + i * 35, dur: 0.025, type: 'square', gain: 0.045, at }),
    );
  },

  stamp(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 160, to: 55, dur: 0.09, type: 'sine', gain: 0.24 });
    sfx.synth.noise({ dur: 0.05, gain: 0.1, freq: 900, to: 420, q: 1.1 });
  },

  /** Rattling school bell. */
  bell(): void {
    if (!ok()) return;
    for (let i = 0; i < 12; i++) {
      sfx.synth.tone({ freq: 1568, dur: 0.09, type: 'triangle', gain: 0.11, at: i * 0.055 });
      sfx.synth.tone({ freq: 2093 * 1.012, dur: 0.07, type: 'sine', gain: 0.07, at: i * 0.055 + 0.025 });
    }
  },

  /** Red-pen scratches and star chimes, scheduled to match the grading animation (delays in ms). */
  grade(ticks: number[], stars: number[]): void {
    if (!ok()) return;
    for (const ms of ticks.slice(0, 16)) sfx.synth.noise({ dur: 0.07, gain: 0.08, freq: 2400, to: 3600, q: 1.3, at: ms / 1000 });
    for (const ms of stars.slice(0, 6)) {
      sfx.synth.tone({ freq: 1319, dur: 0.09, type: 'triangle', gain: 0.09, at: ms / 1000 });
      sfx.synth.tone({ freq: 1976, dur: 0.14, type: 'sine', gain: 0.08, at: ms / 1000 + 0.06 });
    }
  },

  /** A hand going up, or a vote landing. */
  vote(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 420, to: 700, dur: 0.08, type: 'triangle', gain: 0.13 });
  },

  tick(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 1100, dur: 0.03, type: 'square', gain: 0.05 });
  },
};

/** Paper Racing synth sounds: toy engine and tyres whose pitch follows speed, a crash and the flag horn. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;

export const sounds = {
  /** A short rev from the old speed to the new one (grid units per turn). */
  engine(from: number, to: number): void {
    if (!ok()) return;
    const pitch = (v: number) => 62 + Math.min(12, v) * 19;
    const s = sfx.synth;
    s.tone({ freq: pitch(from), to: pitch(to), dur: 0.3, type: 'sawtooth', gain: 0.07 });
    s.tone({ freq: pitch(from) * 2.02, to: pitch(to) * 2.02, dur: 0.26, type: 'square', gain: 0.025 });
  },

  /** Tyre squeal for a fast change of direction or hard braking. */
  tyres(speed: number): void {
    if (!ok()) return;
    const f = 1500 + Math.min(12, speed) * 130;
    sfx.synth.noise({ dur: 0.22, gain: 0.09, freq: f, to: f * 0.75, q: 7 });
  },

  crash(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.35, gain: 0.22, freq: 1400, to: 180, q: 0.7 });
    s.tone({ freq: 140, to: 38, dur: 0.24, type: 'sine', gain: 0.25 });
    s.tone({ freq: 900, to: 320, dur: 0.12, type: 'square', gain: 0.05, at: 0.05 });
  },

  /** Two-tone air horn as a car takes the flag. */
  flag(): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (const at of [0, 0.16]) {
      s.tone({ freq: 440, dur: 0.12, type: 'sawtooth', gain: 0.07, at });
      s.tone({ freq: 554, dur: 0.12, type: 'sawtooth', gain: 0.07, at });
    }
  },
};

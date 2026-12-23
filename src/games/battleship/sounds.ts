/** Battleship synth sounds. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;

export const sounds = {
  /** Deck gun: a deep thud with a sharp crack. */
  cannon(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.tone({ freq: 130, to: 38, dur: 0.22, type: 'sine', gain: 0.3 });
    s.noise({ dur: 0.14, gain: 0.2, freq: 700, to: 180, q: 0.7 });
  },
  splash(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.34, gain: 0.16, freq: 2200, to: 500, q: 0.8 });
    s.tone({ freq: 320, to: 120, dur: 0.12, type: 'sine', gain: 0.1 });
  },
  explosion(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.55, gain: 0.32, freq: 500, to: 70, q: 0.6 });
    s.tone({ freq: 90, to: 30, dur: 0.45, type: 'sawtooth', gain: 0.18 });
    s.noise({ dur: 0.12, gain: 0.14, freq: 2600, to: 900, q: 1 });
  },
  /** Sonar ping with a fading echo. */
  ping(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.tone({ freq: 1320, to: 1290, dur: 0.4, type: 'sine', gain: 0.12 });
    s.tone({ freq: 1320, to: 1290, dur: 0.3, type: 'sine', gain: 0.04, at: 0.28 });
  },
  /** Metal clunk as a ship settles. */
  clunk(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.tone({ freq: 210, to: 120, dur: 0.07, type: 'square', gain: 0.07 });
    s.noise({ dur: 0.04, gain: 0.09, freq: 1900, to: 1100, q: 3 });
  },
};

/** Pen Fighters synth sounds: flick snap, plastic clacks, rolling, the drop, and the classroom going "ooh". */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const jitter = () => 0.93 + Math.random() * 0.14;

export const sounds = {
  flick(power: number): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.noise({ dur: 0.045, gain: 0.1 + power * 0.14, freq: 3800 * jitter(), to: 1400, q: 1.1 });
    s.tone({ freq: 320 + power * 260, to: 120, dur: 0.06, type: 'triangle', gain: 0.1 + power * 0.1 });
  },
  /** Plastic on plastic; `strength` 0..1. */
  clack(strength: number): void {
    if (!ok()) return;
    const s = sfx.synth;
    const k = Math.max(0.15, Math.min(1, strength));
    const r = jitter();
    s.tone({ freq: (2100 - k * 900) * r, to: (900 - k * 400) * r, dur: 0.035 + k * 0.03, type: 'triangle', gain: 0.06 + k * 0.18 });
    s.noise({ dur: 0.025, gain: 0.05 + k * 0.16, freq: 2600 * r, to: 1200, q: 2 });
    if (k > 0.55) s.tone({ freq: 150 * r, to: 60, dur: 0.11, type: 'sine', gain: 0.22 * k });
  },
  /** Pens skating over the desk. */
  roll(ms: number): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: Math.min(1.2, ms / 1000), gain: 0.035, freq: 520, to: 180, q: 0.9 });
  },
  fall(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 880, to: 170, dur: 0.45, type: 'sine', gain: 0.1 });
  },
  thud(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.tone({ freq: 110, to: 45, dur: 0.14, type: 'sine', gain: 0.22 });
    s.noise({ dur: 0.08, gain: 0.08, freq: 420, to: 150, q: 0.8 });
    s.noise({ dur: 0.03, gain: 0.05, freq: 2400, to: 1400, q: 2, at: 0.09 });
  },
  /** The class reacts: a few detuned voices rising and falling. */
  ooh(): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (const f of [262, 311, 392, 440]) {
      s.tone({ freq: f * jitter(), to: f * 0.82, dur: 0.6, type: 'sine', gain: 0.035, attack: 0.16, at: 0.05 });
    }
    s.noise({ dur: 0.5, gain: 0.025, freq: 640, to: 420, q: 3 });
  },
};

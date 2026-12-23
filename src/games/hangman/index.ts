import '@fontsource/fredericka-the-great/400.css';
import '@fontsource/gochi-hand/400.css';
import './theme.css';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  MAX_STROKES,
  parseSettings,
  ROTATIONS,
  type HangmanAction,
  type HangmanSettings,
  type HangmanState,
  type HangmanView,
} from './engine';
import { createUI } from './ui';
import { renderResults } from './results';

const icon = `
  <path d="${svgPenLine(16, 86, 54, 86, 1)}" stroke="#3b3b3b" stroke-width="3.2"/>
  <path d="${svgPenLine(30, 86, 30, 16, 2)}" stroke="#3b3b3b" stroke-width="3.5"/>
  <path d="${svgPenLine(26, 16, 76, 16, 3)}" stroke="#3b3b3b" stroke-width="3.2"/>
  <path d="${svgPenLine(30, 32, 46, 16, 4)}" stroke="#3b3b3b" stroke-width="2.4"/>
  <path d="${svgPenLine(72, 16, 72, 28, 5)}" stroke="#3b3b3b" stroke-width="2.5"/>
  <circle cx="72" cy="38" r="9" stroke="#1d4ed8" stroke-width="2.8" fill="none"/>
  <path d="${svgPenLine(72, 47, 72, 66, 6)}" stroke="#1d4ed8" stroke-width="2.8"/>
  <path d="${svgPenLine(72, 52, 59, 60, 7)}" stroke="#1d4ed8" stroke-width="2.5"/>
  <path d="${svgPenLine(72, 52, 85, 60, 8)}" stroke="#1d4ed8" stroke-width="2.5"/>
  <path d="${svgPenLine(72, 66, 61, 80, 9)}" stroke="#1d4ed8" stroke-width="2.5"/>
  <path d="${svgPenLine(72, 66, 83, 80, 10)}" stroke="#1d4ed8" stroke-width="2.5"/>
  <path d="${svgPenLine(38, 92, 50, 92, 11)}" stroke="#3b3b3b" stroke-width="2.6"/>
  <path d="${svgPenLine(54, 92, 66, 92, 12)}" stroke="#3b3b3b" stroke-width="2.6"/>
  <path d="${svgPenLine(70, 92, 82, 92, 13)}" stroke="#3b3b3b" stroke-width="2.6"/>
`;

/** Title panel: wooden-framed green chalkboard with chalk gallows, word blanks, chalk tray and eraser. */
function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'hangman-hero';
  el.innerHTML = `<svg viewBox="0 0 130 130" width="100%" height="100%" aria-hidden="true">
    <!-- Wooden frame -->
    <rect x="2" y="2" width="126" height="126" rx="5" fill="#7a4b2a" stroke="#472812" stroke-width="1.8"/>
    <!-- Green slate -->
    <rect x="9" y="9" width="112" height="104" fill="#29463a" stroke="#3c210f" stroke-width="1.4"/>
    <!-- Faint erased chalk smudge -->
    <ellipse cx="86" cy="40" rx="22" ry="9" fill="#f4f1e8" opacity="0.06"/>
    <!-- Chalk gallows and stick figure -->
    <g stroke="#f4f1e8" stroke-width="2.4" stroke-linecap="round" fill="none" opacity="0.92">
      <path d="M18 96 H54 M30 96 V24 H64 V34 M30 38 L44 24"/>
      <circle cx="64" cy="43" r="8" stroke="#ffd166"/>
      <path d="M64 51 V73 M64 57 L53 66 M64 57 L75 66 M64 73 L55 86" stroke="#ffd166"/>
    </g>
    <!-- Category hint & word blanks -->
    <text x="95" y="34" text-anchor="middle" font-family="'Gochi Hand', cursive" font-size="9.5" fill="#ffd166">CLASS</text>
    <g font-family="'Fredericka the Great', Georgia, serif" font-size="14" fill="#f4f1e8" text-anchor="middle">
      <text x="82" y="70">H</text>
      <text x="96" y="70" fill="#ff8fab">A</text>
      <text x="110" y="70">T</text>
    </g>
    <g stroke="#f4f1e8" stroke-width="1.8" stroke-linecap="round">
      <line x1="76" y1="74" x2="88" y2="74"/>
      <line x1="90" y1="74" x2="102" y2="74"/>
      <line x1="104" y1="74" x2="116" y2="74"/>
    </g>
    <!-- Chalk sticks and eraser on tray -->
    <rect x="16" y="116" width="15" height="4" rx="1.5" fill="#f4f1e8"/>
    <rect x="34" y="116" width="12" height="4" rx="1.5" fill="#ffd166"/>
    <rect x="86" y="114" width="26" height="8" rx="1.5" fill="#c49666" stroke="#472812" stroke-width="0.9"/>
    <rect x="86" y="118" width="26" height="4" rx="1" fill="#36322f"/>
  </svg>`;
  return el;
}

const game: GameDef<HangmanState, HangmanAction, HangmanView, HangmanSettings> = {
  id: 'hangman',
  name: 'Hangman',
  blurb: 'Guess the secret word stroke by stroke before the figure is complete.',
  rules: [
    'The setter picks a secret word or phrase (letters and spaces, 3–24 letters) and an optional category hint.',
    'Guessers take turns guessing one letter at a time, or solving the entire word.',
    'A correct letter scores 1 point per occurrence and gives you another turn.',
    'A wrong letter adds a stroke to the gallows and passes the turn to the next guesser.',
    'You can solve the whole word: success scores all remaining letters plus a 3-point bonus; a wrong solve costs 2 strokes.',
    'If the figure is completed (6, 8, or 10 strokes), the round ends and the setter scores points.',
    'The setter role rotates through every player so everyone gets a turn to pick a word.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 50,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.rotations} rotation${s.rotations > 1 ? 's' : ''} · ${s.maxStrokes} strokes`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Rotations',
          ROTATIONS.map((r) => ({ value: r, text: `${r} round${r > 1 ? 's' : ''} each` })),
          () => get().rotations,
          (r) => set({ ...get(), rotations: r }),
          { disabled },
        ),
        segmented(
          'Max strokes',
          MAX_STROKES.map((s) => ({
            value: s,
            text: `${s} strokes`,
            sub: s === 6 ? 'hard' : s === 8 ? 'normal' : 'easy',
          })),
          () => get().maxStrokes,
          (s) => set({ ...get(), maxStrokes: s }),
          { disabled },
        ),
      );
    },
  },
  engine,
  createUI,
  renderHero,
  renderResults,
};

export default game;

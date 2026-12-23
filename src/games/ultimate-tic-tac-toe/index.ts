import '@fontsource/caveat/700.css';
import '@fontsource/patrick-hand/400.css';
import './theme.css';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  FIRST_MOVES,
  parseSettings,
  type UTTTAction,
  type UTTTSettings,
  type UTTTState,
  type UTTTView,
} from './engine';
import { renderResults } from './results';
import { createUI } from './ui';

// Pen-drawn icon for Ultimate Tic-Tac-Toe
const icon = `
  <!-- Main thick pencil grid -->
  <path d="${svgPenLine(38, 8, 38, 92, 1)}" stroke="#3b3b3b" stroke-width="3.5" stroke-linecap="round"/>
  <path d="${svgPenLine(62, 8, 62, 92, 2)}" stroke="#3b3b3b" stroke-width="3.5" stroke-linecap="round"/>
  <path d="${svgPenLine(8, 38, 92, 38, 3)}" stroke="#3b3b3b" stroke-width="3.5" stroke-linecap="round"/>
  <path d="${svgPenLine(8, 62, 92, 62, 4)}" stroke="#3b3b3b" stroke-width="3.5" stroke-linecap="round"/>

  <!-- Sub-grid hints in top-center board -->
  <path d="${svgPenLine(46, 12, 46, 34, 15)}" stroke="rgba(59,59,59,0.35)" stroke-width="1.2"/>
  <path d="${svgPenLine(54, 12, 54, 34, 16)}" stroke="rgba(59,59,59,0.35)" stroke-width="1.2"/>
  <path d="${svgPenLine(40, 19, 60, 19, 17)}" stroke="rgba(59,59,59,0.35)" stroke-width="1.2"/>
  <path d="${svgPenLine(40, 27, 60, 27, 18)}" stroke="rgba(59,59,59,0.35)" stroke-width="1.2"/>

  <!-- Big Won Boards -->
  <!-- Top-left: Big X -->
  <path d="${svgPenLine(14, 14, 32, 32, 5)}" stroke="#1d4ed8" stroke-width="4.2" stroke-linecap="round"/>
  <path d="${svgPenLine(32, 14, 14, 32, 6)}" stroke="#1d4ed8" stroke-width="4.2" stroke-linecap="round"/>

  <!-- Center: Big X -->
  <path d="${svgPenLine(42, 42, 58, 58, 7)}" stroke="#1d4ed8" stroke-width="4.2" stroke-linecap="round"/>
  <path d="${svgPenLine(58, 42, 42, 58, 8)}" stroke="#1d4ed8" stroke-width="4.2" stroke-linecap="round"/>

  <!-- Bottom-right: Big X -->
  <path d="${svgPenLine(68, 68, 86, 86, 9)}" stroke="#1d4ed8" stroke-width="4.2" stroke-linecap="round"/>
  <path d="${svgPenLine(86, 68, 68, 86, 10)}" stroke="#1d4ed8" stroke-width="4.2" stroke-linecap="round"/>

  <!-- Top-right: Big O -->
  <circle cx="77" cy="23" r="11" fill="none" stroke="#d32f2f" stroke-width="4"/>

  <!-- Bottom-left: Big O -->
  <circle cx="23" cy="77" r="11" fill="none" stroke="#d32f2f" stroke-width="4"/>

  <!-- Macro diagonal strike-through -->
  <path d="${svgPenLine(10, 10, 90, 90, 20)}" stroke="#1d4ed8" stroke-width="5" stroke-linecap="round"/>
`;

/** Title panel: squared maths paper with pencil grids, hatched won boards and red dashed target. */
function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'uttt-hero';
  const grid = Array.from(
    { length: 13 },
    (_, i) => `<path d="M${i * 10 + 5} 5V125M5 ${i * 10 + 5}H125" stroke="rgba(70,120,200,.24)" stroke-width="1"/>`,
  ).join('');
  el.innerHTML = `<svg viewBox="0 0 130 130" width="100%" height="100%" aria-hidden="true">
    <defs>
      <pattern id="uttt-hx" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <path d="M0 0V6" stroke="#1d4ed8" stroke-width="1.6" opacity=".35"/>
      </pattern>
      <pattern id="uttt-ho" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
        <path d="M0 0V6" stroke="#d32f2f" stroke-width="1.6" opacity=".35"/>
      </pattern>
    </defs>
    <rect x="4" y="4" width="122" height="122" rx="2" fill="#fbf8ee" stroke="rgba(120,100,60,.38)"/>
    ${grid}
    <!-- Won top-left (X) and center (O) hatching -->
    <rect x="14" y="14" width="34" height="34" fill="url(#uttt-hx)"/>
    <rect x="48" y="48" width="34" height="34" fill="url(#uttt-ho)"/>
    <!-- Fine sub-grids in open top-center and bottom-right -->
    <g stroke="rgba(46,46,54,.4)" stroke-width=".9" fill="none">
      <path d="M60 17V45M70 17V45M51 26H79M51 36H79"/>
      <path d="M94 85V113M104 85V113M85 94H113M85 104H113"/>
    </g>
    <!-- Heavy pencil macro grid -->
    <g stroke="#2e2e36" stroke-width="3" stroke-linecap="round" fill="none">
      <path d="${svgPenLine(48, 12, 48, 118, 31)}"/>
      <path d="${svgPenLine(82, 12, 82, 118, 32)}"/>
      <path d="${svgPenLine(12, 48, 118, 48, 33)}"/>
      <path d="${svgPenLine(12, 82, 118, 82, 34)}"/>
    </g>
    <!-- Big X top-left, Big O center -->
    <path d="${svgPenLine(21, 21, 41, 41, 35)}" stroke="#1d4ed8" stroke-width="4" stroke-linecap="round"/>
    <path d="${svgPenLine(41, 21, 21, 41, 36)}" stroke="#1d4ed8" stroke-width="4" stroke-linecap="round"/>
    <circle cx="65" cy="65" r="11" fill="none" stroke="#d32f2f" stroke-width="4"/>
    <!-- Red-pencil dashed target board at bottom-right -->
    <rect x="85" y="85" width="29" height="29" rx="2" fill="rgba(224,36,94,.06)" stroke="#e0245e" stroke-width="2" stroke-dasharray="5 3.5"/>
    <path d="M89 89l5 5m0-5l-5 5" stroke="#1d4ed8" stroke-width="2" stroke-linecap="round"/>
    <circle cx="104" cy="104" r="3" fill="none" stroke="#d32f2f" stroke-width="2"/>
  </svg>`;
  return el;
}

const game: GameDef<UTTTState, UTTTAction, UTTTView, UTTTSettings> = {
  id: 'ultimate-tic-tac-toe',
  name: 'Ultimate Tic-Tac-Toe',
  blurb: 'A 3×3 of 3×3 boards. Where you play sends your opponent next. Win three boards in a row.',
  rules: [
    'Take turns placing your mark in an empty cell of the active small board.',
    'The cell you pick directs your opponent to the corresponding small board.',
    'If the directed board is already won or full, your opponent may play in ANY open board.',
    'Win 3 cells in a row to win a small board and claim it with a giant mark.',
    'Win 3 small boards in a row (horizontally, vertically, or diagonally) to win the game!',
  ],
  minPlayers: 2,
  maxPlayers: 2,
  hiddenInfo: false,
  order: 25,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => (s.firstMove === 'alternate' ? 'Alternate first move' : 'Random first move'),
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'First Move',
          FIRST_MOVES.map((m) => ({
            value: m,
            text: m === 'alternate' ? 'Alternate' : 'Random',
          })),
          () => get().firstMove,
          (firstMove) => set({ ...get(), firstMove }),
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

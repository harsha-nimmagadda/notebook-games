import '@fontsource/permanent-marker/400.css';
import './theme.css';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  BEST_OFS,
  DEFAULT_SETTINGS,
  engine,
  FIRST_MOVES,
  parseSettings,
  SIZES,
  type TTTAction,
  type TTTSettings,
  type TTTState,
  type TTTView,
} from './engine';
import { renderResults } from './results';
import { createUI } from './ui';

// Pen-drawn icon for Tic-Tac-Toe
const icon = `
  <path d="${svgPenLine(38, 12, 38, 88, 1)}" stroke="#3b3b3b" stroke-width="3" stroke-linecap="round"/>
  <path d="${svgPenLine(62, 12, 62, 88, 2)}" stroke="#3b3b3b" stroke-width="3" stroke-linecap="round"/>
  <path d="${svgPenLine(12, 38, 88, 38, 3)}" stroke="#3b3b3b" stroke-width="3" stroke-linecap="round"/>
  <path d="${svgPenLine(12, 62, 88, 62, 4)}" stroke="#3b3b3b" stroke-width="3" stroke-linecap="round"/>
  <!-- Top-left X -->
  <path d="${svgPenLine(18, 18, 32, 32, 5)}" stroke="#1d4ed8" stroke-width="3" stroke-linecap="round"/>
  <path d="${svgPenLine(32, 18, 18, 32, 6)}" stroke="#1d4ed8" stroke-width="3" stroke-linecap="round"/>
  <!-- Center X -->
  <path d="${svgPenLine(42, 42, 58, 58, 7)}" stroke="#1d4ed8" stroke-width="3.2" stroke-linecap="round"/>
  <path d="${svgPenLine(58, 42, 42, 58, 8)}" stroke="#1d4ed8" stroke-width="3.2" stroke-linecap="round"/>
  <!-- Bottom-right X -->
  <path d="${svgPenLine(68, 68, 82, 82, 9)}" stroke="#1d4ed8" stroke-width="3" stroke-linecap="round"/>
  <path d="${svgPenLine(82, 68, 68, 82, 10)}" stroke="#1d4ed8" stroke-width="3" stroke-linecap="round"/>
  <!-- Top-right O -->
  <circle cx="75" cy="25" r="9" fill="none" stroke="#d32f2f" stroke-width="3"/>
  <!-- Bottom-left O -->
  <circle cx="25" cy="75" r="9" fill="none" stroke="#d32f2f" stroke-width="3"/>
  <!-- Blue diagonal strike-through -->
  <path d="${svgPenLine(12, 12, 88, 88, 11)}" stroke="#1d4ed8" stroke-width="3.5" stroke-linecap="round"/>
`;

/** Title panel: a small sticky note with a game in progress. */
function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ttt-hero';
  el.innerHTML = `<svg viewBox="0 0 130 130" width="100%" height="100%" aria-hidden="true">
    <rect x="14" y="16" width="104" height="104" fill="#bfe0ff" transform="rotate(5 66 68)"/>
    <rect x="10" y="12" width="104" height="104" fill="#ffc2d4" transform="rotate(-3 62 64)"/>
    <rect x="8" y="8" width="108" height="108" fill="#fff17a" stroke="rgba(120,100,30,.25)"/>
    <rect x="8" y="8" width="108" height="10" fill="rgba(0,0,0,.07)"/>
    <path d="${svgPenLine(47, 26, 47, 100, 21)}" stroke="#1f1f26" stroke-width="4.5" stroke-linecap="round" fill="none"/>
    <path d="${svgPenLine(77, 26, 77, 100, 22)}" stroke="#1f1f26" stroke-width="4.5" stroke-linecap="round" fill="none"/>
    <path d="${svgPenLine(22, 51, 102, 51, 23)}" stroke="#1f1f26" stroke-width="4.5" stroke-linecap="round" fill="none"/>
    <path d="${svgPenLine(22, 76, 102, 76, 24)}" stroke="#1f1f26" stroke-width="4.5" stroke-linecap="round" fill="none"/>
    <path d="M26 30 L40 44 M40 30 L26 44" stroke="#1d4ed8" stroke-width="5.5" stroke-linecap="round"/>
    <circle cx="62" cy="64" r="9" fill="none" stroke="#d32f2f" stroke-width="5.5"/>
    <path d="M86 80 L100 94 M100 80 L86 94" stroke="#1d4ed8" stroke-width="5.5" stroke-linecap="round"/>
    <path d="M26 56 L40 70 M40 56 L26 70" stroke="#1d4ed8" stroke-width="5.5" stroke-linecap="round"/>
    <circle cx="87" cy="38" r="9" fill="none" stroke="#d32f2f" stroke-width="5.5"/>
    <path d="M24 98 L56 98" stroke="#7dd3fc" stroke-width="14" opacity=".55"/></svg>`;
  return el;
}

const game: GameDef<TTTState, TTTAction, TTTView, TTTSettings> = {
  id: 'tic-tac-toe',
  name: 'Tic-Tac-Toe',
  blurb: 'Three in a row wins. Classic 3×3, or battle on 4×4 and 5×5 grids.',
  rules: [
    'Take turns placing your mark on an empty cell. Seat 0 is X (Blue), Seat 1 is O (Red).',
    'Get 3 in a row on 3×3, or 4 in a row on 4×4 and 5×5 (horizontally, vertically, or diagonally) to win.',
    'Play a single round or best-of 3 or 5 with running scores.',
    'First move can alternate across rounds or be picked at random.',
  ],
  minPlayers: 2,
  maxPlayers: 2,
  hiddenInfo: false,
  order: 20,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) =>
      `${s.size}×${s.size} grid · ${s.bestOf === 1 ? 'Single game' : `Best of ${s.bestOf}`} · ${s.firstMove === 'alternate' ? 'Alternate first' : 'Random first'}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Grid Size',
          SIZES.map((n) => ({
            value: n,
            text: `${n}×${n}`,
            sub: n === 3 ? '3 in a row' : '4 in a row',
          })),
          () => get().size,
          (size) => set({ ...get(), size }),
          { disabled },
        ),
        segmented(
          'Match Length',
          BEST_OFS.map((b) => ({
            value: b,
            text: b === 1 ? '1 game' : `Best of ${b}`,
          })),
          () => get().bestOf,
          (bestOf) => set({ ...get(), bestOf }),
          { disabled },
        ),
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

import '@fontsource/permanent-marker/400.css';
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
};

export default game;

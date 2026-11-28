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
};

export default game;

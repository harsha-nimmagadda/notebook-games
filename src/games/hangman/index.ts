import '@fontsource/fredericka-the-great/400.css';
import '@fontsource/gochi-hand/400.css';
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
};

export default game;

import '@fontsource/special-elite/400.css';
import '@fontsource/kalam/400.css';
import '@fontsource/kalam/700.css';
import '@fontsource/permanent-marker/400.css';
import './theme.css';
import { renderHero } from './hero';
import { renderResults } from './results';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  ROUNDS,
  ROUND_SECS,
  engine,
  parseSettings,
  type NPATAction,
  type NPATSettings,
  type NPATState,
  type NPATView,
} from './engine';
import { createUI } from './ui';

const icon = `
  <!-- Ruled notebook page background -->
  <rect x="12" y="12" width="76" height="76" rx="4" fill="#fdfbf7" stroke="#3b3b3b" stroke-width="2.5"/>
  <!-- Red margin line -->
  <path d="${svgPenLine(30, 12, 30, 88, 1)}" stroke="rgba(220, 70, 70, 0.75)" stroke-width="2"/>
  <!-- Ruled lines -->
  <path d="${svgPenLine(12, 32, 88, 32, 2)}" stroke="rgba(80, 130, 200, 0.45)" stroke-width="1.8"/>
  <path d="${svgPenLine(12, 50, 88, 50, 3)}" stroke="rgba(80, 130, 200, 0.45)" stroke-width="1.8"/>
  <path d="${svgPenLine(12, 68, 88, 68, 4)}" stroke="rgba(80, 130, 200, 0.45)" stroke-width="1.8"/>
  <!-- Header Letters: N P A T -->
  <text x="35" y="27" font-family="'Patrick Hand', cursive, sans-serif" font-size="12" font-weight="bold" fill="#3b3b3b">N</text>
  <text x="49" y="27" font-family="'Patrick Hand', cursive, sans-serif" font-size="12" font-weight="bold" fill="#3b3b3b">P</text>
  <text x="63" y="27" font-family="'Patrick Hand', cursive, sans-serif" font-size="12" font-weight="bold" fill="#3b3b3b">A</text>
  <text x="77" y="27" font-family="'Patrick Hand', cursive, sans-serif" font-size="12" font-weight="bold" fill="#3b3b3b">T</text>
  <!-- Letter stamp circle/box on the margin -->
  <rect x="15" y="16" width="12" height="12" rx="2" fill="rgba(211, 47, 47, 0.15)" stroke="#d32f2f" stroke-width="1.6"/>
  <text x="18" y="26" font-family="'Patrick Hand', cursive, sans-serif" font-size="11" font-weight="bold" fill="#d32f2f">A</text>
  <!-- Handwritten sample entry in Blue ink -->
  <path d="${svgPenLine(34, 45, 46, 45, 5)}" stroke="#1d4ed8" stroke-width="2.5"/>
  <path d="${svgPenLine(48, 45, 60, 45, 6)}" stroke="#1d4ed8" stroke-width="2.5"/>
  <path d="${svgPenLine(62, 45, 74, 45, 7)}" stroke="#1d4ed8" stroke-width="2.5"/>
  <path d="${svgPenLine(76, 45, 86, 45, 8)}" stroke="#1d4ed8" stroke-width="2.5"/>
  <!-- Checkmark in green ink -->
  <path d="M72 58 L76 64 L86 54" fill="none" stroke="#15803d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
`;

const game: GameDef<NPATState, NPATAction, NPATView, NPATSettings> = {
  id: 'name-place-animal-thing',
  name: 'Name, Place, Animal, Thing',
  blurb: 'Race to fill every column before someone shouts STOP!',
  rules: [
    'Each round begins with a random letter drawn from the alphabet.',
    'Everyone writes simultaneously: fill in a word starting with that letter for every category.',
    'Fill all categories and shout STOP to trigger a brief countdown for everyone else.',
    'Unique valid answers score 10 points. Answers shared with other players score 5 points.',
    'In the review phase, challenge questionable words — the majority vote decides!',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: true,
  order: 25,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) =>
      `${s.categorySet === 'classic' ? '4 categories' : '7 categories'} · ${s.rounds} rounds${
        s.roundSec ? ` · ${s.roundSec}s` : ''
      }${s.rareLetters ? ' · Q,X,Z on' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Categories',
          [
            { value: 'classic', text: 'Classic (4)', sub: 'Name, Place, Animal, Thing' },
            { value: 'extended', text: 'Extended (7)', sub: '+ Food, Movie, Colour' },
          ],
          () => get().categorySet,
          (cat) => set({ ...get(), categorySet: cat }),
          { disabled },
        ),
        segmented(
          'Rounds',
          ROUNDS.map((r) => ({ value: r, text: `${r}` })),
          () => get().rounds,
          (r) => set({ ...get(), rounds: r }),
          { disabled },
        ),
        segmented(
          'Time limit per round',
          ROUND_SECS.map((s) => ({ value: s, text: s === 0 ? 'Off' : `${s}s` })),
          () => get().roundSec,
          (s) => set({ ...get(), roundSec: s }),
          { disabled },
        ),
        toggle(
          'Allow rare letters',
          () => get().rareLetters,
          (rare) => set({ ...get(), rareLetters: rare }),
          { disabled, hint: 'Includes Q, X, and Z' },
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

import '@fontsource/patrick-hand/400.css';
import '@fontsource/special-elite/400.css';
import './theme.css';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  SIZES,
  TURN_SECS,
  engine,
  parseSettings,
  type SOSAction,
  type SOSSettings,
  type SOSState,
  type SOSView,
} from './engine';
import { renderResults } from './results';
import { createUI } from './ui';

const icon = `
  <path d="${svgPenLine(18, 38, 82, 38, 1)}" stroke="rgba(59,59,59,0.35)" stroke-width="2.5"/>
  <path d="${svgPenLine(18, 62, 82, 62, 2)}" stroke="rgba(59,59,59,0.35)" stroke-width="2.5"/>
  <path d="${svgPenLine(38, 18, 38, 82, 3)}" stroke="rgba(59,59,59,0.35)" stroke-width="2.5"/>
  <path d="${svgPenLine(62, 18, 62, 82, 4)}" stroke="rgba(59,59,59,0.35)" stroke-width="2.5"/>
  <text x="28" y="55" font-family="'Patrick Hand', cursive" font-size="28" font-weight="bold" fill="#1d4ed8" text-anchor="middle">S</text>
  <text x="50" y="55" font-family="'Patrick Hand', cursive" font-size="28" font-weight="bold" fill="#1d4ed8" text-anchor="middle">O</text>
  <text x="72" y="55" font-family="'Patrick Hand', cursive" font-size="28" font-weight="bold" fill="#1d4ed8" text-anchor="middle">S</text>
  <path d="${svgPenLine(16, 50, 84, 50, 5)}" stroke="#d32f2f" stroke-width="4"/>
`;

/** Title panel: a puzzle-magazine page with rubber-stamped S/O tiles, highlighter stripe and wood stamp. */
function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sos-hero';
  el.innerHTML = `<svg viewBox="0 0 130 130" width="100%" height="100%" aria-hidden="true">
    <rect x="6" y="6" width="118" height="118" rx="3" fill="#f6f1e3" stroke="rgba(92,78,52,.45)"/>
    <text x="16" y="21" font-family="Rockwell,'Courier New',monospace" font-weight="900" font-size="11" fill="#222226">SOS</text>
    <text x="114" y="21" text-anchor="end" font-family="Rockwell,'Courier New',monospace" font-weight="700" font-size="7.5" fill="rgba(34,34,38,.65)">Nº 04</text>
    <line x1="15" y1="25" x2="115" y2="25" stroke="#222226" stroke-width="1.2"/>
    <!-- 3x3 puzzle grid -->
    <rect x="16" y="30" width="84" height="84" fill="#fffdf7" stroke="#222226" stroke-width="2.2"/>
    <path d="M44 30V114M72 30V114M16 58H100M16 86H100" stroke="rgba(34,34,38,.65)" stroke-width="1"/>
    <!-- Highlighter stripe across top row S-O-S -->
    <path d="M21 44 L95 44" stroke="#fda4af" stroke-width="18" opacity=".48" stroke-linecap="round"/>
    <line x1="21" y1="44" x2="95" y2="44" stroke="#d32f2f" stroke-width="1.8" opacity=".75"/>
    <!-- Stamped letters -->
    <g font-family="Rockwell,'Courier New',monospace" font-weight="900" font-size="19" text-anchor="middle">
      <text x="30" y="51" fill="#d32f2f" transform="rotate(-4 30 44)">S</text>
      <text x="58" y="51" fill="#1d4ed8" transform="rotate(3 58 44)">O</text>
      <text x="86" y="51" fill="#d32f2f" transform="rotate(-2 86 44)">S</text>
      <text x="58" y="79" fill="#1d4ed8" transform="rotate(-3 58 72)">O</text>
      <text x="86" y="107" fill="#1d4ed8" transform="rotate(4 86 100)">S</text>
    </g>
    <!-- Small wooden rubber stamp resting in the corner -->
    <g transform="translate(88 86) rotate(-12)">
      <path d="M11 2 C11 0 21 0 21 2 C21 4 19 6 19 9 L13 9 C13 6 11 4 11 2 Z" fill="#8b5a3c" stroke="#3f2414" stroke-width="1.1"/>
      <rect x="4" y="9" width="24" height="5" rx="1.5" fill="#7c4f32" stroke="#3f2414" stroke-width="1.1"/>
      <rect x="3" y="14" width="26" height="12" rx="2.5" fill="#1d4ed8" stroke="#222226" stroke-width="1.1"/>
      <text x="16" y="23" text-anchor="middle" font-family="Rockwell,'Courier New',monospace" font-weight="900" font-size="9.5" fill="#fffdf7">S</text>
    </g>
  </svg>`;
  return el;
}

const game: GameDef<SOSState, SOSAction, SOSView, SOSSettings> = {
  id: 'sos',
  name: 'SOS',
  blurb: 'Write S or O. Form S-O-S in any direction to score and move again.',
  rules: [
    'Take turns writing an S or an O in any empty grid cell.',
    'Form an S-O-S in any direction (across, down, or diagonal) to score 1 point.',
    'Scoring an SOS grants an extra turn (when enabled).',
    'One letter can complete multiple SOS lines at once.',
    'When the grid is full, whoever scored the most SOS points wins.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 20,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.size}×${s.size} grid${s.extraTurn ? '' : ' · no extra turn'}${s.turnSec ? ` · ${s.turnSec}s` : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Grid size',
          SIZES.map((n) => ({ value: n, text: `${n}×${n}` })),
          () => get().size,
          (n) => set({ ...get(), size: n }),
          { disabled },
        ),
        toggle(
          'Extra turn after scoring',
          () => get().extraTurn,
          (v) => set({ ...get(), extraTurn: v }),
          { disabled, hint: 'Scoring an SOS grants another move' },
        ),
        segmented(
          'Time per move',
          TURN_SECS.map((t) => ({ value: t, text: t === 0 ? 'Off' : `${t}s` })),
          () => get().turnSec,
          (t) => set({ ...get(), turnSec: t }),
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

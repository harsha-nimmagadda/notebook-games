import '@fontsource/saira-stencil-one/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './theme.css';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type BSAction,
  type BSSettings,
  type BSState,
  type BSView,
} from './engine';
import { renderResults } from './results';
import { createUI } from './ui';

// Pen-drawn Battleship icon for home card (viewBox 0 0 100 100)
const icon = `
  <rect x="14" y="14" width="72" height="72" fill="rgba(255,255,255,0.9)" stroke="rgba(80,130,200,0.4)" stroke-width="1.5"/>
  <path d="M14 38 H86 M14 62 H86 M38 14 V86 M62 14 V86" stroke="rgba(80,130,200,0.3)" stroke-width="1.2"/>
  <!-- Pen ship capsule -->
  <rect x="22" y="42" width="56" height="16" rx="8" fill="rgba(29,78,216,0.18)" stroke="#1d4ed8" stroke-width="2.5"/>
  <path d="M30 42 L30 58 M46 42 L46 58 M62 42 L62 58" stroke="rgba(29,78,216,0.4)" stroke-width="1.5"/>
  <!-- Hit cross in red ink -->
  <path d="${svgPenLine(26, 46, 34, 54, 1)}" stroke="#d32f2f" stroke-width="3" stroke-linecap="round"/>
  <path d="${svgPenLine(34, 46, 26, 54, 2)}" stroke="#d32f2f" stroke-width="3" stroke-linecap="round"/>
  <!-- Miss dots -->
  <circle cx="26" cy="26" r="3.2" fill="#3b3b3b"/>
  <circle cx="50" cy="74" r="3.2" fill="#3b3b3b"/>
  <circle cx="74" cy="26" r="3.2" fill="#3b3b3b"/>
`;

/** Title art: a sonar scope with a ship outline under stencil lettering. */
function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'bs-hero';
  el.innerHTML = `<svg viewBox="0 0 190 150" width="100%" aria-hidden="true">
    <rect x="1" y="1" width="188" height="148" rx="4" fill="#0d2a4a" stroke="#8fb7e3"/>
    <path d="M1 30H189M1 60H189M1 90H189M1 120H189M32 1V149M64 1V149M96 1V149M128 1V149M160 1V149" stroke="#5b8fc7" stroke-width=".6" opacity=".45"/>
    <g fill="none" stroke="#7cf5c8" opacity=".45"><circle cx="95" cy="62" r="18"/><circle cx="95" cy="62" r="36"/><circle cx="95" cy="62" r="54"/></g>
    <path d="M95 62V8A54 54 0 0 1 142 35Z" fill="#7cf5c8" opacity=".25"/>
    <g fill="rgba(143,183,227,.25)" stroke="#eaf3ff" stroke-width="1.4" stroke-linejoin="round">
      <path d="M42 56H118Q140 59 152 66Q140 73 118 76H42Q32 66 42 56Z"/>
      <circle cx="108" cy="66" r="4.5"/><circle cx="125" cy="66" r="4"/><circle cx="55" cy="66" r="4.5"/>
      <path d="M70 60H86L92 66L86 72H70Z"/>
      <path d="M108 64h13M108 68h13M55 64H42M55 68H42" fill="none"/>
    </g>
    <g stroke="#ff5d3a" stroke-width="3" stroke-linecap="round"><path d="M141 31l8 8M149 31l-8 8"/></g>
    <g fill="#eaf3ff" text-anchor="middle" font-size="21"><text x="95" y="118">FLEET</text><text x="95" y="141">COMMAND</text></g>
  </svg>`;
  return el;
}

const game: GameDef<BSState, BSAction, BSView, BSSettings> = {
  id: 'battleship',
  name: 'Battleship',
  blurb: 'Hidden fleets, dark waters, seek and destroy.',
  rules: [
    'Deploy your fleet in secret: drag ships to move them, tap (or press R) to rotate.',
    'Take turns calling coordinates to attack your opponents’ waters.',
    'A hit burns, a miss leaves hollow ripples, and a sunk ship breaks apart.',
    'In 3–4 player matches, choose which rival fleet to target on your turn.',
    'Last fleet with ships afloat wins the battle!',
  ],
  minPlayers: 2,
  maxPlayers: 4,
  hiddenInfo: true,
  order: 70,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => {
      const parts = [`${s.gridSize}×${s.gridSize}`];
      if (s.salvo) parts.push('Salvo');
      if (s.extraShotOnHit) parts.push('Hit & shoot');
      if (s.allowTouch) parts.push('Touching allowed');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Grid & Fleet Size',
          [
            { value: 10, text: '10×10 (5 ships)' },
            { value: 8, text: '8×8 (4 ships)' },
          ],
          () => get().gridSize,
          (gridSize) => set({ ...get(), gridSize: gridSize as 8 | 10 }),
          { disabled },
        ),
        toggle(
          'Salvo mode',
          () => get().salvo,
          (salvo) => set({ ...get(), salvo }),
          { disabled, hint: 'Shots per turn equals ships currently afloat' },
        ),
        toggle(
          'Hit = shoot again',
          () => get().extraShotOnHit,
          (extraShotOnHit) => set({ ...get(), extraShotOnHit }),
          { disabled, hint: 'Scoring a hit grants another shot immediately' },
        ),
        toggle(
          'Ships may touch',
          () => get().allowTouch,
          (allowTouch) => set({ ...get(), allowTouch }),
          { disabled, hint: 'Allow ships placed directly adjacent to each other' },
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

import '@fontsource/bangers/400.css';
import '@fontsource/baloo-2/600.css';
import '@fontsource/baloo-2/800.css';
import './theme.css';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  DESK_SIZES,
  LIVES_OPTIONS,
  engine,
  parseSettings,
  type PFAction,
  type PFSettings,
  type PFState,
  type PFView,
} from './engine';
import { renderResults } from './results';
import { createUI } from './ui';

// Pen-on-notebook icon: open notebook with two clashing ballpoint pens.
const icon = `
  <rect x="12" y="20" width="76" height="60" rx="4" fill="#fffdf6" stroke="#3b3b3b" stroke-width="2.5"/>
  <path d="${svgPenLine(50, 20, 50, 80, 1)}" stroke="#3b3b3b" stroke-width="2"/>
  <path d="${svgPenLine(16, 36, 46, 36, 2)}" stroke="rgba(80,130,200,0.45)" stroke-width="1.5"/>
  <path d="${svgPenLine(16, 52, 46, 52, 3)}" stroke="rgba(80,130,200,0.45)" stroke-width="1.5"/>
  <path d="${svgPenLine(54, 36, 84, 36, 4)}" stroke="rgba(80,130,200,0.45)" stroke-width="1.5"/>
  <path d="${svgPenLine(54, 52, 84, 52, 5)}" stroke="rgba(80,130,200,0.45)" stroke-width="1.5"/>
  <g transform="translate(36 46) rotate(-28)">
    <rect x="-18" y="-4" width="28" height="8" rx="2" fill="#1d4ed8" stroke="#3b3b3b" stroke-width="1.8"/>
    <polygon points="10,-4 19,0 10,4" fill="#e5e7eb" stroke="#3b3b3b" stroke-width="1.5"/>
  </g>
  <g transform="translate(65 55) rotate(148)">
    <rect x="-18" y="-4" width="28" height="8" rx="2" fill="#d32f2f" stroke="#3b3b3b" stroke-width="1.8"/>
    <polygon points="10,-4 19,0 10,4" fill="#e5e7eb" stroke="#3b3b3b" stroke-width="1.5"/>
  </g>
`;

const sizeLabel = (s: PFSettings['size']) => (s === 'small' ? 'Small' : s === 'big' ? 'Big' : 'Normal');

/** Title panel: two pens clashing on the desk, comic style. */
function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'pf-hero';
  el.innerHTML = `<svg viewBox="0 0 200 150" width="100%" height="100%" aria-hidden="true">
    <rect x="2" y="2" width="196" height="146" rx="10" fill="#3a2d3f" stroke="#1d1a16" stroke-width="3"/>
    <rect x="14" y="22" width="172" height="112" rx="6" fill="#5a3318"/>
    <rect x="14" y="16" width="172" height="110" rx="6" fill="#b9783f" stroke="#2e1808" stroke-width="3"/>
    <path d="M16 38q50 7 90 0t78 2M16 74q60-8 100 2t68-4M16 108q40 6 88-1t80 3" fill="none" stroke="#54290f" stroke-opacity=".4" stroke-width="1.5"/>
    <g transform="rotate(-5 100 72)">
      <rect x="44" y="34" width="112" height="78" rx="3" fill="#fbf9ee" stroke="#2f5f8a" stroke-width="4"/>
      <path d="M48 52h104M48 66h104M48 80h104M48 94h104" stroke="#4678c8" stroke-opacity=".4"/>
      <path d="M100 36v74" stroke="#5d6470" stroke-width="5" stroke-dasharray="3 7"/>
    </g>
    <g transform="translate(60 96) rotate(-30)" stroke="#1d1a16" stroke-width="2">
      <rect x="-42" y="-9" width="62" height="18" rx="5" fill="#1d4ed8"/>
      <path d="M20-9L38-2v4L20 9z" fill="#c3cad3"/>
      <path d="M-34-5h40" stroke="#fff" stroke-width="2.5" stroke-opacity=".8"/>
    </g>
    <g transform="translate(142 58) rotate(150)" stroke="#1d1a16" stroke-width="2">
      <rect x="-42" y="-9" width="62" height="18" rx="5" fill="#d32f2f"/>
      <path d="M20-9q10-3 20 9q-10 12-20 9z" fill="#f0c64a"/>
      <path d="M-34 5h40" stroke="#fff" stroke-width="2.5" stroke-opacity=".8"/>
    </g>
    <path d="M101 50l7 14 16-8-5 16 17 5-16 8 8 13-17-3-3 16-9-13-12 10 1-17-17 0 13-10-12-12 17 1-2-17z" fill="#ffd60a" stroke="#1d1a16" stroke-width="2.5" stroke-linejoin="round"/>
    <text x="102" y="86" text-anchor="middle" font-family="Bangers,Impact,sans-serif" font-size="21" fill="#e8321e" stroke="#1d1a16" stroke-width="3" paint-order="stroke" transform="rotate(-8 102 80)">BONK!</text>
  </svg>`;
  return el;
}

const game: GameDef<PFState, PFAction, PFView, PFSettings> = {
  id: 'pen-fighters',
  name: 'Pen Fighters',
  blurb: 'Flick your pen and knock everyone else off the school desk.',
  rules: [
    'On your turn, drag back from any point on your pen and release to flick it.',
    'Hitting the middle pushes straight; hitting near an end adds spin to whip opponents off!',
    'Any pen whose centre goes over the desk edge falls off and loses a life.',
    'If you still have lives left, your pen respawns on its start spot as soon as it is free.',
    'After the turn limit, sudden death begins and the desk shrinks after every flick.',
    'Last pen standing on the desk wins!',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 90,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const obs: string[] = [];
      if (s.eraser) obs.push('Eraser');
      if (s.ruler) obs.push('Ruler');
      const obsText = obs.length > 0 ? ` · ${obs.join(' & ')}` : '';
      return `${s.lives} ${s.lives === 1 ? 'life' : 'lives'} · ${sizeLabel(s.size)} desk${obsText}`;
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Lives',
          LIVES_OPTIONS.map((n) => ({ value: n, text: `${n}` })),
          () => get().lives,
          (lives) => set({ ...get(), lives }),
          { disabled },
        ),
        segmented(
          'Desk size',
          DESK_SIZES.map((sz) => ({ value: sz, text: sizeLabel(sz) })),
          () => get().size,
          (size) => set({ ...get(), size }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle('Rubber eraser', () => get().eraser, (eraser) => set({ ...get(), eraser }), {
            disabled,
            hint: 'Bouncy rubber block in the middle',
          }),
          toggle('Wooden ruler', () => get().ruler, (ruler) => set({ ...get(), ruler }), {
            disabled,
            hint: 'Bank shots off a ruler along the spine',
          }),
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

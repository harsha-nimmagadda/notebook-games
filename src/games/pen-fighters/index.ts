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

const game: GameDef<PFState, PFAction, PFView, PFSettings> = {
  id: 'pen-fighters',
  name: 'Pen Fighters',
  blurb: 'Flick your ballpoint pen to knock everyone else off the notebook.',
  rules: [
    'On your turn, drag back from any point on your pen and release to flick it.',
    'Hitting the middle pushes straight; hitting near an end adds spin to whip opponents off!',
    'Any pen whose centre leaves the open notebook falls off and loses a life.',
    'If you still have lives left, your pen respawns on its start spot as soon as it is free.',
    'After the turn limit, sudden death begins and the notebook shrinks after every flick.',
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
};

export default game;

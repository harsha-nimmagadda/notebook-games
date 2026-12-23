import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/racing-sans-one/400.css';
import './theme.css';
import { svgPenLine } from '../../paper/pen';
import { miniTrack } from './art';
import { drawCar } from './cars';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  CRASH_OPTIONS,
  DEFAULT_SETTINGS,
  engine,
  LAPS_OPTIONS,
  parseSettings,
  type PRAction,
  type PRSettings,
  type PRState,
  type PRView,
} from './engine';
import { getTrack, TRACK_IDS, TRACK_META, type TrackId } from './tracks';
import { renderResults } from './results';
import { createUI } from './ui';

const icon = `
  <path d="M18 32 C18 18, 82 18, 82 36 C82 54, 62 56, 60 66 C58 78, 82 82, 82 68" fill="none" stroke="rgba(59,59,59,0.22)" stroke-width="18" stroke-linecap="round"/>
  <path d="M18 32 C18 18, 82 18, 82 36 C82 54, 62 56, 60 66" fill="none" stroke="#3b3b3b" stroke-width="2.2" stroke-linecap="round"/>
  <path d="${svgPenLine(44, 15, 44, 33, 1)}" stroke="#3b3b3b" stroke-width="3" stroke-dasharray="3 3"/>
  <path d="${svgPenLine(20, 32, 36, 26, 2)}" stroke="#1d4ed8" stroke-width="3" stroke-dasharray="4 4"/>
  <path d="${svgPenLine(36, 26, 56, 24, 3)}" stroke="#1d4ed8" stroke-width="3"/>
  <circle cx="56" cy="24" r="4" fill="#1d4ed8"/>
  <path d="${svgPenLine(22, 36, 40, 34, 4)}" stroke="#d32f2f" stroke-width="3" stroke-dasharray="4 4"/>
  <circle cx="40" cy="34" r="4" fill="#d32f2f"/>
  <circle cx="72" cy="27" r="3" fill="none" stroke="#1d4ed8" stroke-width="2"/>
  <circle cx="72" cy="36" r="3" fill="none" stroke="#1d4ed8" stroke-width="2"/>
  <path d="${svgPenLine(69, 43, 75, 49, 5)}" stroke="#d32f2f" stroke-width="2.2"/>
  <path d="${svgPenLine(75, 43, 69, 49, 6)}" stroke="#d32f2f" stroke-width="2.2"/>
`;

const crashText = (c: number) => (c === 0 ? 'crash = out' : `crash = -${c} turn${c > 1 ? 's' : ''}`);

/** Title art: a chequered flag, a kerbed corner and a toy car over graph paper. */
function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'pr-hero';
  let checks = '';
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 5; c++) if ((r + c) % 2 === 0) checks += `<rect x="${112 + c * 10}" y="${14 + r * 10}" width="10" height="10"/>`;
  }
  el.innerHTML = `<svg viewBox="0 0 180 130" width="100%" role="img" aria-label="Paper Racing">
    <rect x="1" y="1" width="178" height="128" rx="6" fill="#fbfbf6" stroke="#141417" stroke-width="2"/>
    <path d="M15 1V129M45 1V129M75 1V129M105 1V129M135 1V129M165 1V129M1 20H179M1 50H179M1 80H179M1 110H179" stroke="#3c6ebe" stroke-opacity=".25"/>
    <path d="M-4 104 H92 C138 104 152 84 152 50" fill="none" stroke="#d6d4cd" stroke-width="36"/>
    <path d="M-4 86 H92 C124 86 134 76 134 50 M-4 122 H92 C150 122 170 96 170 50" fill="none" stroke="#1f1f1f" stroke-width="3" stroke-linecap="round"/>
    <path d="M92 89 C124 89 137 76 137 52" fill="none" stroke="#fff" stroke-width="6"/>
    <path d="M92 89 C124 89 137 76 137 52" fill="none" stroke="#e63946" stroke-width="6" stroke-dasharray="7 7"/>
    <path d="M8 104 H66" stroke="#1d4ed8" stroke-width="3" stroke-dasharray="2 8" stroke-linecap="round"/>
    <rect x="112" y="14" width="50" height="30" fill="#fff" stroke="#1f1f1f" stroke-width="1.5"/>
    <g fill="#1f1f1f">${checks}</g>
    <path d="M112 12V66" stroke="#1f1f1f" stroke-width="3" stroke-linecap="round"/>
    <g transform="translate(92 104)"><rect x="-19" y="-13" width="9" height="26" rx="2" fill="#1b1b1b"/><rect x="10" y="-13" width="9" height="26" rx="2" fill="#1b1b1b"/>
      <rect x="-23" y="-10" width="46" height="20" rx="9" fill="#d32f2f" stroke="#141417" stroke-width="1.6"/><rect x="-23" y="-2.5" width="46" height="5" fill="#fff"/>
      <circle r="6.5" fill="#fff" stroke="#141417"/><text y="3.2" text-anchor="middle" font-size="9" font-weight="700" fill="#141417">1</text></g>
    <text x="10" y="30" font-family="'Racing Sans One','Arial Black',sans-serif" font-size="25" fill="#141417">Paper</text>
    <text x="10" y="57" font-family="'Racing Sans One','Arial Black',sans-serif" font-size="25" fill="#c1121f">Racing</text>
  </svg>`;
  return el;
}

/** Picture of the chosen circuit for the settings form. */
function trackPreview(): { el: HTMLElement; show(id: TrackId): void } {
  const el = document.createElement('figure');
  el.className = 'pr-preview';
  const caption = document.createElement('figcaption');
  return {
    el,
    show(id) {
      const track = getTrack(id, 7);
      const { canvas, g, scale } = miniTrack(track, 240, 170);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `${TRACK_META[id].name} circuit`);
      const start = track.startPoints[0]!;
      if (g) {
        // Back to device pixels, then mark the start with a car.
        const m = g.getTransform();
        g.setTransform(1, 0, 0, 1, 0, 0);
        const p = m.transformPoint({ x: start.x, y: start.y });
        drawCar(g, 1, p.x, p.y, 0, scale * 2.4);
      }
      caption.textContent = id === 'random' ? 'Example: a new loop every race' : `${TRACK_META[id].name} circuit`;
      el.replaceChildren(canvas, caption);
    },
  };
}

const game: GameDef<PRState, PRAction, PRView, PRSettings> = {
  id: 'paper-racing',
  name: 'Paper Racing',
  blurb: 'Vector race on graph paper with momentum, skids, and tight corners.',
  rules: [
    'On your turn, your momentum carries you forward by your current velocity, plus up to ±1 step on each axis (9 choices).',
    'The move you pick becomes your new velocity—build speed on straights, brake early before corners!',
    'Every segment must stay strictly inside the track lines, and two cars cannot end on the same grid point.',
    'If all 9 choices crash, you crash: either lose turns and restart at zero speed, or you are out of the race.',
    'Pass the sector checkpoints and be the first across the finish line (ties break by distance past the line).',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 80,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${TRACK_META[s.track].name} · ${s.laps} lap${s.laps > 1 ? 's' : ''} · ${crashText(s.crashTurns)}`,
    form(get, set, disabled) {
      const preview = trackPreview();
      preview.show(get().track);
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Track',
          TRACK_IDS.map((id) => ({ value: id, text: TRACK_META[id].name, sub: TRACK_META[id].sub })),
          () => get().track,
          (track) => {
            set({ ...get(), track });
            preview.show(track);
          },
          { disabled },
        ),
        preview.el,
        segmented(
          'Laps',
          LAPS_OPTIONS.map((n) => ({ value: n, text: `${n} ${n === 1 ? 'Lap' : 'Laps'}` })),
          () => get().laps,
          (laps) => set({ ...get(), laps }),
          { disabled },
        ),
        segmented(
          'On crash',
          CRASH_OPTIONS.map((o) => ({ value: o.value, text: o.text })),
          () => get().crashTurns,
          (crashTurns) => set({ ...get(), crashTurns }),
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

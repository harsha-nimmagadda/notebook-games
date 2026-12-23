/** Three hints on first open, reopenable with "?". Never takes focus from an answer being written. */
import { h } from '../../ui/dom';

const KEY = 'nb.npat.coach';
const STEPS = [
  'A letter is stamped each round. Write one word starting with it on every line; Enter jumps to the next.',
  'Filled every line? Hit the red STOP button. Everyone else gets only a few seconds more.',
  'Then answers are graded: +10 if unique, +5 if shared. Doubt one? Raise your hand and the class votes.',
];

const seen = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

const done = (): void => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* ignore */
  }
};

export function createCoach(): { el: HTMLElement; help: HTMLButtonElement } {
  const el = h('div', { class: 'npat-coach' });
  el.hidden = true;
  const help = h('button', { class: 'npat-help', text: '?', attrs: { type: 'button', 'aria-label': 'Show hints' } });
  // Cancelling mousedown keeps focus (and the phone keyboard) where it is.
  for (const node of [el, help]) node.addEventListener('mousedown', (e) => e.preventDefault());

  const close = () => {
    el.hidden = true;
    done();
  };
  const show = (i: number) => {
    el.hidden = false;
    const btn = (cls: string, text: string, onClick: () => void) =>
      h('button', { class: cls, text, attrs: { type: 'button' }, on: { click: onClick } });
    el.replaceChildren(
      h('div', { text: STEPS[i]! }),
      h(
        'div',
        { class: 'npat-coach-row' },
        h('span', { text: `${i + 1} / ${STEPS.length}` }),
        btn('', 'Skip', close),
        btn('primary', i + 1 < STEPS.length ? 'Next' : 'Got it', () => (i + 1 < STEPS.length ? show(i + 1) : close())),
      ),
    );
  };
  help.addEventListener('click', () => show(0));
  if (!seen()) show(0);
  return { el, help };
}

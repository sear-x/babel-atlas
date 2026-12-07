import type { ResolvedWord, Token } from '../data/types';
import type { Phase } from './choreography';
import type { Stage, StageHooks } from './stage';

/**
 * Fallback when the browser gives no 3D graphics: no globe and no flight. A sentence goes straight to its
 * results (the coloured sentence, the statistics, the word cards with each word's steps, Save image), with
 * one line saying why there is no globe. Nothing is drawn.
 */
export function createTextStage(hooks: StageHooks): Stage {
  document.body.classList.add('no-webgl');
  const note = document.getElementById('no-globe');
  let phase: Phase = 'idle';
  const setPhase = (p: Phase) => {
    phase = p;
    if (note) note.hidden = p !== 'atlas';
    hooks.onPhase(p);
  };
  return {
    kind: 'text',
    get phase() {
      return phase;
    },
    play(words: ResolvedWord[], tokens: Token[]) {
      setPhase('atlas');
      hooks.onAtlas(words, tokens);
    },
    skip() {},
    togglePause() {},
    reset() {
      setPhase('idle');
    },
    select() {},
    resize() {},
    frame() {},
  };
}

import type { ResolvedWord, Token } from '../data/types';
import type { Phase } from './choreography';

/** What the page needs from whatever shows the result: the 3D globe, or the text-only fallback without a map. */
export interface Stage {
  readonly kind: '3d' | 'text';
  readonly phase: Phase;
  play(words: ResolvedWord[], tokens: Token[]): void;
  skip(): void;
  togglePause(): void;
  reset(): void;
  /** highlight one word's path (-1 = none) */
  select(i: number): void;
  /** light up one word's path without moving the camera (hover / focus in the sentence; -1 = none) */
  highlight?(i: number): void;
  resize(): void;
  frame(dt: number, time: number): void;
}

export interface StageHooks {
  onAtlas(words: ResolvedWord[], tokens: Token[]): void;
  onPhase(phase: Phase): void;
  reducedMotion(): boolean;
  /** results on the globe: an end point of a content word is on the far side (the page offers "drag to turn") */
  onHidden?(hidden: boolean): void;
}

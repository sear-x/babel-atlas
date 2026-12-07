import type { LangTable, RawEntry } from './types';
import { loadJson } from './source';

export type Fetcher = (path: string) => Promise<unknown>;

const defaultFetcher: Fetcher = loadJson;

/**
 * Lazy data loader: langs.json and lemmas.json once, then one small file per first letter,
 * fetched only when a word starting with that letter is needed.
 */
export class DataLoader {
  private langsP: Promise<LangTable> | null = null;
  private lemmasP: Promise<Record<string, string>> | null = null;
  private letters = new Map<string, Promise<Record<string, RawEntry>>>();

  constructor(private fetcher: Fetcher = defaultFetcher) {}

  langs(): Promise<LangTable> {
    return (this.langsP ??= this.fetcher('data/langs.json') as Promise<LangTable>);
  }

  lemmas(): Promise<Record<string, string>> {
    return (this.lemmasP ??= this.fetcher('data/lemmas.json') as Promise<Record<string, string>>);
  }

  private letter(l: string): Promise<Record<string, RawEntry>> {
    const key = /^[a-z]$/.test(l) ? l : '_';
    let p = this.letters.get(key);
    if (!p) {
      // A failed load is forgotten and passed on, so the visitor sees a "could not be loaded" message and
      // the next try fetches again; keeping an empty result would show every word of that letter as missing.
      p = (this.fetcher(`data/words/${key}.json`) as Promise<Record<string, RawEntry>>).catch((err: unknown) => {
        this.letters.delete(key);
        throw err;
      });
      this.letters.set(key, p);
    }
    return p;
  }

  /** Prefetch the letter files a set of words will need, in parallel. */
  async prefetch(words: string[]): Promise<void> {
    await Promise.all([this.langs(), this.lemmas(), ...[...new Set(words.map((w) => w[0]))].map((l) => this.letter(l))]);
  }

  async entry(word: string): Promise<RawEntry | undefined> {
    if (!word) return undefined;
    const file = await this.letter(word[0]);
    return Object.prototype.hasOwnProperty.call(file, word) ? file[word] : undefined;
  }

  /** Number of letter files requested so far (for tests). */
  get letterFilesLoaded(): number {
    return this.letters.size;
  }
}

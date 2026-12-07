// Phase 3 (P3.5): runs sentence sets through the app's REAL resolver (src/data/resolve.ts, the shipped data in
// public/data) and writes what the visitor would see for every word, for judging.
//   SENTENCES=data/phase3-baseline/sentences/sentences.json OUT=data/p3/dev-resolved.json \
//     npx vitest run --config scripts/p3/vitest.config.ts resolve-sentences
// Also resolves the words of data/phase3-baseline/top1000/top1000.tsv one by one (OUT_TOP, default data/p3/top1000-resolved.json).
import { it } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { DataLoader } from '../../src/data/loader';
import { resolveSentence } from '../../src/data/resolve';
import { contextOf } from '../../src/data/context';
import { wordFamily, familyLabel } from '../../src/ui/families';
import type { ResolvedWord } from '../../src/data/types';

const fsFetcher = async (path: string) => JSON.parse(readFileSync('public/' + path, 'utf8'));

export function describeWord(w: ResolvedWord) {
  const chain = w.hops.slice(1).map((h) => `${h.lang}:${h.form}${h.tr ? ` [${h.tr}]` : ''}${h.rel === 'bor' ? '(bor)' : h.rel === 'root' ? '(root)' : h.rel === 'cal' ? '(cal)' : ''}${h.ultimately ? '~' : ''}${h.uncertain ? '?' : ''}${h.gloss ? ` "${h.gloss}"` : ''}`);
  return {
    text: w.token.text,
    norm: w.token.norm,
    base: w.base,
    status: w.status,
    family: familyLabel(wordFamily(w)),
    weight: w.weight ?? 1,
    part: w.part ? `${w.part.k + 1}/${w.part.n} of ${w.part.of}` : undefined,
    sense: w.senses ? w.senses[w.sense ?? 0]?.label : undefined,
    otherSenses: w.senses ? w.senses.filter((_, i) => i !== (w.sense ?? 0)).map((s) => s.label) : undefined,
    note: w.note,
    chain: chain.join(' < '),
    // the same chain in words, for the judges' batch files (scripts/p3/judge-batches.mjs)
    steps: w.hops.slice(1).map((h) => `${h.langName} ${h.form}${h.tr ? ` [${h.tr}]` : ''}${h.gloss ? ` (“${h.gloss}”)` : ''} — ${h.rel === 'bor' ? 'borrowed' : h.rel === 'cal' ? 'modelled on (calque)' : h.rel === 'root' ? 'built from the English word' : 'inherited'}${h.also ? `, ${h.also}` : ''}${h.ultimately ? ' — ULTIMATELY (steps left out, dotted)' : ''}${h.uncertain ? ' — UNCERTAIN (faint dashes, ?)' : ''}`),
  };
}

it('resolves the sentence set through the real resolver', async () => {
  // WORDS="a b c": print how each word resolves alone (to data/p3/words-check.txt), nothing else
  if (process.env.WORDS) {
    const loader0 = new DataLoader(fsFetcher);
    const lines: string[] = [];
    for (const w of process.env.WORDS.split(' ')) {
      const { words } = await resolveSentence(w, loader0);
      const shown = words.map((x) => describeWord(x)).map((d) => `[${d.status}${d.part ? ' ' + d.part : ''}] ${d.chain || d.note || ''}`.slice(0, 150));
      lines.push(`${w.padEnd(11)} ${shown.join(' + ')}`);
    }
    mkdirSync('data/p3', { recursive: true });
    writeFileSync('data/p3/words-check.txt', lines.join('\n') + '\n');
    return;
  }
  const src = process.env.SENTENCES || 'data/phase3-baseline/sentences/sentences.json';
  const out = process.env.OUT || 'data/p3/dev-resolved.json';
  mkdirSync('data/p3', { recursive: true });
  const loader = new DataLoader(fsFetcher);
  const sentences = JSON.parse(readFileSync(src, 'utf8')) as { id: string; text: string }[];
  const res = [];
  for (const s of sentences) {
    const { words, tokens } = await resolveSentence(s.text, loader);
    // which context rule moved a word off its everyday meaning (P3.2 item 4)
    res.push({ id: s.id, text: s.text, words: words.map((w) => {
      const d = describeWord(w);
      if (w.senses && (w.sense ?? 0) > 0) {
        const c = contextOf(tokens, w.index);
        return { ...d, rule: c.cap ? 'cap' : c.direction ? 'direction' : c.participle ? 'participle' : c.prefer ? 'prefer-' + c.prefer : 'pos-routing' };
      }
      return d;
    }) });
  }
  writeFileSync(out, JSON.stringify(res, null, 1));
  // the top-1,000 words, each alone
  const top = 'data/phase3-baseline/top1000/top1000.tsv';
  if (existsSync(top)) {
    const rows = readFileSync(top, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split('\t'));
    const outTop = [];
    for (const [rank, word] of rows) {
      const { words } = await resolveSentence(word, loader);
      outTop.push({ rank: +rank, word, resolved: words.map(describeWord) });
    }
    writeFileSync(process.env.OUT_TOP || 'data/p3/top1000-resolved.json', JSON.stringify(outTop, null, 1));
  }
});

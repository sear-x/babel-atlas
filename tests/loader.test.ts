import { describe, expect, it } from 'vitest';
import { DataLoader } from '../src/data/loader';

describe('data loader', () => {
  it('passes a failed letter file on and fetches it again next time, instead of keeping it empty', async () => {
    let calls = 0;
    const loader = new DataLoader(async (path: string) => {
      if (path !== 'data/words/s.json') return {};
      calls++;
      if (calls === 1) throw new Error('network down');
      return { sugar: [['en', 'sugar']] };
    });
    await expect(loader.entry('sugar')).rejects.toThrow('network down');
    expect(await loader.entry('sugar')).toEqual([['en', 'sugar']]);
    expect(calls).toBe(2);
    // a loaded file is kept: no third fetch
    await loader.entry('salt');
    expect(calls).toBe(2);
  });
});

// Item G: the coast distance fields decode correctly (land negative, sea positive, ~0 on the coast).
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadCoast } from '../src/gl/coast';

vi.stubGlobal('fetch', async (url: string) => {
  const buf = readFileSync('public/' + String(url).replace(/^\.\//, ''));
  return new Response(buf);
});

describe('coast fields', () => {
  it('knows land from sea, with the coastline at distance ~0', async () => {
    const c = await loadCoast();
    expect(c.at(51.5, -0.13)).toBeLessThan(-0.3); // London: inland
    expect(c.at(45, -35)).toBeCloseTo(c.world.D, 1); // mid-Atlantic: far out (clamped)
    expect(c.at(-25, 133)).toBeCloseTo(-c.world.D, 1); // central Australia: far inland (clamped)
    expect(Math.abs(c.at(51.13, 1.35))).toBeLessThan(0.08); // the cliffs at Dover
    expect(c.at(41.9, 12.5)).toBeLessThan(0); // Rome (sharper patch)
    expect(c.at(40, 15)).toBeGreaterThan(0); // Tyrrhenian Sea
    expect(c.at(-34.6, -58.4)).toBeLessThan(0.1); // Buenos Aires, on the River Plate shore
    expect(c.at(35.68, 139.7)).toBeLessThan(0.1); // Tokyo
  });
});

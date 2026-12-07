/**
 * Where the app's data files come from.
 * - Normal build: fetched lazily from `data/…` next to the page (one small file per first letter).
 * - Standalone build (`npm run build:standalone`, Vite mode "standalone"): each file is embedded in the
 *   single HTML file in its own block, `<script type="application/x-babel-data" data-file="data/words/a.json">`,
 *   compressed (deflate) and written as base64, because `fetch` does not work on pages opened from disk
 *   (file://). A block is decoded only when its file is first needed (review round 3: the landing page
 *   paints before any word data is touched). The check below is replaced at build time, so the normal
 *   build contains no embedded-data code and the standalone build no fetches.
 */
const STANDALONE = import.meta.env.MODE === 'standalone';

const decoded = new Map<string, Promise<ArrayBuffer>>();
/** The bytes of one embedded file, unpacked on first use and kept. */
function embedded(path: string): Promise<ArrayBuffer> {
  let p = decoded.get(path);
  if (!p) {
    const el = [...document.querySelectorAll<HTMLScriptElement>('script[data-file]')].find((e) => e.dataset.file === path);
    if (!el?.textContent) return Promise.reject(new Error(`Not embedded: ${path}`));
    const raw = atob(el.textContent);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    el.remove(); // free the text; the unpacked bytes are kept below
    p = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    decoded.set(path, p);
  }
  return p;
}

const base = () => (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';

/** A JSON data file, e.g. "data/words/a.json". Rejects if it is missing. */
export async function loadJson(path: string): Promise<unknown> {
  if (STANDALONE) return JSON.parse(new TextDecoder().decode(await embedded(path)));
  const res = await fetch(base() + path);
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.json();
}

/** A binary data file (coast.bin). */
export async function loadBinary(path: string): Promise<ArrayBuffer> {
  if (STANDALONE) return (await embedded(path)).slice(0);
  const res = await fetch(base() + path);
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.arrayBuffer();
}

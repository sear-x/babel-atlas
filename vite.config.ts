import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * Phase 2 item 14: link previews need absolute addresses. With VITE_PUBLIC_URL set at build time the page
 * carries og:url and an absolute og:image (plus og:title and og:description, which are always there);
 * without it the og:image tag is left out, because a relative one shows nothing in a preview.
 * The production address (GitHub Pages) is set in .env.production, so `npm run build` and the deploy workflow
 * produce the same page; `npm run dev` leaves it unset.
 */
function shareTags(publicUrl: string | undefined): Plugin {
  const base = publicUrl?.trim() ? (publicUrl.trim().endsWith('/') ? publicUrl.trim() : publicUrl.trim() + '/') : '';
  const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return {
    name: 'babel-atlas-share-tags',
    transformIndexHtml(html) {
      if (!base) return html.replace(/\s*<meta property="og:image"[^>]*>/, '');
      return html
        .replace(/<meta property="og:image" content="[^"]*"\s*\/>/, `<meta property="og:image" content="${attr(base)}og.png" />\n    <meta property="og:url" content="${attr(base)}" />`);
    },
  };
}

/**
 * Phase 2 item 21: the full licence texts (LICENSES.md, written by scripts/build-licenses.mjs) go into the
 * About dialog, collapsed, so the built page and the standalone file both carry them.
 */
function licences(): Plugin {
  return {
    name: 'babel-atlas-licences',
    transformIndexHtml(html) {
      const text = readFileSync(new URL('./LICENSES.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
      const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return html.replace('<!--licences-->', `<details class="about__licences"><summary>Full licence texts</summary><pre>${esc}</pre></details>`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: './',
    plugins: [shareTags(env.VITE_PUBLIC_URL), licences()],
    build: {
      target: 'es2020',
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 900,
    },
    server: { port: 5173 },
  };
});

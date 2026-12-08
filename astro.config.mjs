import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import fs from 'node:fs';
import path from 'node:path';

// Old fedspay.com URLs (client-rendered site, ~2,800 indexed pages) used
// upper-case locality codes like /state/ATL and /gs/ATL/GS5. Netlify serves
// existing files before applying these rules, so the new lower-case year
// pages (e.g. /leo/atl/2025/) are never caught by them.
function legacyRedirects() {
  return {
    name: 'legacy-redirects',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const gsDir = path.resolve('src/data/gs');
        const latest = fs.readdirSync(gsDir).sort().at(-1);
        const codes = Object.keys(JSON.parse(fs.readFileSync(path.join(gsDir, latest), 'utf8')).tables).filter(
          (c) => !['GS'].includes(c),
        );
        const lines = ['# Legacy URLs from the previous fedspay.com site'];
        for (const c of codes) {
          const lc = c.toLowerCase();
          lines.push(
            `/state/${c} /gs/locality/${lc}/ 301`,
            `/gs/${c}/* /gs/locality/${lc}/ 301`,
            `/leopay/${c} /leo/${lc}/ 301`,
            `/leo/${c}/* /leo/${lc}/ 301`,
            `/wildlandpay/${c}_GW /wildland/${lc}/ 301`,
            `/wildland/${c}_GW/* /wildland/${lc}/ 301`,
          );
        }
        lines.push(
          '/states /gs/locality/ 301',
          '/states.html /gs/locality/ 301',
          '/state /gs/locality/ 301',
          '/leostate/* /leo/ 301',
          '/leostate /leo/ 301',
          '/leopay /leo/ 301',
          '/wildlandpay /wildland/ 301',
          '/wildlandstate/* /wildland/ 301',
          '/city/* /gs/locality/ 301',
          '/gs.html /gs/ 301',
          '/leo.html /leo/ 301',
          '/index.html / 301',
          '/sitemap.xml /sitemap-index.xml 301',
        );
        fs.writeFileSync(new URL('_redirects', dir), lines.join('\n') + '\n');
      },
    },
  };
}

export default defineConfig({
  site: 'https://fedspay.com',
  trailingSlash: 'always',
  integrations: [sitemap({ filter: (p) => !p.endsWith('/404/') }), legacyRedirects()],
  build: { format: 'directory' },
});

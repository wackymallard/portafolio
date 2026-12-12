// MapLibre runs map work in a Web Worker loaded from a separate file. Bundlers
// can't follow that file, so copy it into /public and point MapLibre at it.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';

const src = 'node_modules/maplibre-gl/dist';
mkdirSync('public/maplibre', { recursive: true });
for (const f of readdirSync(src)) {
  if (/^maplibre-gl-(worker|shared)\.mjs$/.test(f)) copyFileSync(`${src}/${f}`, `public/maplibre/${f}`);
}

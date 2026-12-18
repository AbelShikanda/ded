import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const dist = resolve(process.cwd(), 'dist');
const index = resolve(dist, 'index.html');
if (existsSync(index)) {
  copyFileSync(index, resolve(dist, '404.html'));
  console.log('Copied dist/index.html -> dist/404.html (GitHub Pages SPA fallback)');
}

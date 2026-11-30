#!/usr/bin/env node
// Petit serveur local pour vérifier le code web dans un navigateur.
//   node scripts/serve-www.mjs                -> www/      sur http://127.0.0.1:4173/
//   node scripts/serve-www.mjs web            -> www-web/  sur http://127.0.0.1:4173/Novely/ (comme GitHub Pages)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = process.argv[2] === 'web';
const WWW = join(ROOT, web ? 'www-web' : 'www');
const BASE = web ? '/Novely/' : '/';
const PORT = Number(process.env.PORT ?? 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.epub': 'application/epub+zip', '.gif': 'image/gif',
};

createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === BASE.slice(0, -1)) path = BASE;
    if (!path.startsWith(BASE)) throw new Error('hors base');
    path = path.slice(BASE.length - 1);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(WWW, path));
    if (!file.startsWith(WWW)) throw new Error('hors dossier');
    if (!(await stat(file)).isFile()) throw new Error('pas un fichier');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end('Introuvable');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`${WWW} servi sur http://127.0.0.1:${PORT}${BASE}`));

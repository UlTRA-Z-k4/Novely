#!/usr/bin/env node
// Prépare le dossier www/ de la version iPhone à partir de l'APK Android publiée.
//
//   node scripts/prepare-web.mjs                 -> dernière version publiée sur GitHub
//   node scripts/prepare-web.mjs --version 0.29.0
//   node scripts/prepare-web.mjs --apk chemin/vers/Novely-0.29.0.apk
//
// Le code web (HTML/JS/CSS, polices, couvertures, catalogue) est identique à
// Android. Seuls quelques textes et comportements propres à Android sont
// adaptés pour iOS (voir PATCHES plus bas). Chaque adaptation doit s'appliquer
// exactement : si une nouvelle version change le code, le script s'arrête au
// lieu de produire une application à moitié adaptée.

import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const REPO = 'UlTRA-Z-k4/Novely';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WWW = join(ROOT, 'www');
const BUILD = join(ROOT, 'build');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apk') args.apk = argv[++i];
    else if (a === '--version') args.version = argv[++i]?.replace(/^v/, '');
    else throw new Error(`Option inconnue : ${a}`);
  }
  return args;
}

async function fetchOk(url, init) {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': 'novely-ios-build', ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res;
}

async function downloadApk(version) {
  const api = version
    ? `https://api.github.com/repos/${REPO}/releases/tags/v${version}`
    : `https://api.github.com/repos/${REPO}/releases/latest`;
  const headers = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const release = await (await fetchOk(api, { headers })).json();
  const v = release.tag_name.replace(/^v/, '');
  const name = `Novely-${v}.apk`;
  const asset = release.assets.find((a) => a.name === name);
  if (!asset) throw new Error(`La version ${release.tag_name} ne contient pas ${name}.`);
  console.log(`Téléchargement de ${name} (${(asset.size / 1e6).toFixed(1)} Mo)…`);
  const bytes = new Uint8Array(await (await fetchOk(asset.browser_download_url)).arrayBuffer());
  const shaAsset = release.assets.find((a) => a.name === `${name}.sha256`);
  if (shaAsset) {
    const expected = (await (await fetchOk(shaAsset.browser_download_url)).text()).trim().split(/\s+/)[0].toLowerCase();
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (expected !== actual) throw new Error(`Empreinte SHA-256 incorrecte pour ${name}.`);
    console.log('Empreinte SHA-256 vérifiée.');
  }
  return { bytes, version: v };
}

// ---------------------------------------------------------------------------
// Adaptations iOS du code web Android.
// `file` est une expression régulière sur le chemin dans www/.
// `find` est une chaîne exacte ou une expression régulière.
// ---------------------------------------------------------------------------
const PATCHES = [
  {
    id: 'mise-a-jour-ipa',
    why: 'Sur iPhone, la mise à jour cherche le fichier Novely-X.Y.Z.ipa au lieu de l’APK.',
    file: /^assets\/index-[^/]+\.js$/,
    find: /(`Novely-\$\{[A-Za-z_$][\w$]*\.tag_name\.replace\(\/\^v\/,``\)\})\.apk`/,
    replace: '$1.ipa`',
  },
  {
    id: 'texte-mise-a-jour',
    why: 'Explique comment installer la mise à jour sur iPhone.',
    file: /^assets\/index-[^/]+\.js$/,
    find: 'Ouvre ensuite le fichier APK téléchargé et choisis Mettre à jour sur Android. Ta progression sera conservée.',
    replace:
      'Installe ensuite le fichier IPA par-dessus l’application actuelle, avec Sideloadly depuis ton PC ou avec AltStore. Ta progression sera conservée.',
  },
  {
    id: 'texte-wifi',
    why: 'Le réglage « Préparer le prochain tome en Wi-Fi » fonctionne aussi sur iPhone.',
    file: /^assets\/index-[^/]+\.js$/,
    find: 'Sur Android, Novely le prépare quand tu approches de la fin du tome en cours.',
    replace: 'Novely le prépare quand tu approches de la fin du tome en cours.',
  },
  {
    id: 'retour-accueil',
    why: 'Le geste retour iOS ne doit pas tenter de réduire l’application depuis l’accueil (impossible sur iPhone).',
    file: /^assets\/index-[^/]+\.js$/,
    find: /[A-Za-z_$][\w$]*\.minimizeApp\(\)\.catch\([A-Za-z_$][\w$]*\)/,
    replace: 'void 0',
  },
  {
    id: 'taille-texte-ios',
    why: 'Empêche iOS d’agrandir le texte tout seul quand le téléphone passe en paysage.',
    file: /^index\.html$/,
    find: '</head>',
    replace: '<style id="novely-ios">html{-webkit-text-size-adjust:100%;text-size-adjust:100%}</style></head>',
  },
];

function applyPatches(files) {
  const report = [];
  for (const patch of PATCHES) {
    const targets = Object.keys(files).filter((p) => patch.file.test(p));
    let hits = 0;
    for (const path of targets) {
      const before = files[path];
      const count =
        typeof patch.find === 'string'
          ? before.split(patch.find).length - 1
          : (before.match(new RegExp(patch.find.source, 'g')) ?? []).length;
      if (count === 0) continue;
      if (count > 1) throw new Error(`Adaptation « ${patch.id} » ambiguë : ${count} occurrences dans ${path}.`);
      files[path] = typeof patch.find === 'string' ? before.replace(patch.find, () => patch.replace) : before.replace(patch.find, patch.replace);
      hits++;
    }
    if (hits !== 1) {
      throw new Error(
        `Adaptation « ${patch.id} » introuvable (${hits} fichier(s)). Le code de l’APK a changé : ` +
          `mets à jour PATCHES dans scripts/prepare-web.mjs.`,
      );
    }
    report.push(`  ✓ ${patch.id} — ${patch.why}`);
  }
  return report;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let apkBytes;
  let version = args.version;
  if (args.apk) {
    apkBytes = new Uint8Array(await readFile(resolve(args.apk)));
    version ??= /Novely-(\d+\.\d+\.\d+)\.apk$/i.exec(args.apk)?.[1];
  } else {
    ({ bytes: apkBytes, version } = await downloadApk(args.version));
  }

  const PREFIX = 'assets/public/';
  const entries = unzipSync(apkBytes, { filter: (f) => f.name.startsWith(PREFIX) && !f.name.endsWith('/') });
  const paths = Object.keys(entries);
  if (!paths.includes(PREFIX + 'index.html')) throw new Error('index.html absent de l’APK : ce n’est pas une APK Novely.');

  // Version Android embarquée, pour contrôle.
  if (!version) throw new Error('Version introuvable : utilise --version X.Y.Z.');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Version invalide : ${version}`);

  const textFiles = {};
  for (const p of paths) {
    const rel = p.slice(PREFIX.length);
    if (/^assets\/[^/]+\.(js|css)$/.test(rel) || rel === 'index.html') textFiles[rel] = new TextDecoder().decode(entries[p]);
  }
  const report = applyPatches(textFiles);

  for (const p of paths) {
    if (p.includes('..')) throw new Error(`Chemin suspect dans l’APK : ${p}`);
  }
  await rm(WWW, { recursive: true, force: true });
  for (const p of paths) {
    const rel = p.slice(PREFIX.length);
    const dest = join(WWW, rel);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, rel in textFiles ? textFiles[rel] : entries[p]);
  }
  await mkdir(BUILD, { recursive: true });
  await writeFile(join(BUILD, 'novely-version.txt'), version + '\n');

  const count = (await readdir(WWW, { recursive: true })).length;
  console.log(`Novely ${version} : ${count} fichiers copiés dans www/.`);
  console.log('Adaptations iOS appliquées :\n' + report.join('\n'));
}

main().catch((e) => {
  console.error('Erreur : ' + (e?.message ?? e));
  process.exit(1);
});

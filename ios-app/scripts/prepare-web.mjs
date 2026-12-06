#!/usr/bin/env node
// Prépare le code web de Novely à partir de l'APK Android publiée, pour :
//   --target ios  (par défaut) -> www/      : application iPhone (Capacitor)
//   --target web               -> www-web/  : site web installable (Safari -> Écran d'accueil)
//
//   node scripts/prepare-web.mjs                          -> dernière version publiée sur GitHub
//   node scripts/prepare-web.mjs --version 0.29.0
//   node scripts/prepare-web.mjs --apk chemin/vers/Novely-0.29.0.apk
//   node scripts/prepare-web.mjs --target web --base /Novely/
//
// Le code web (HTML/JS/CSS, polices, couvertures, catalogue) est identique à
// Android. Seules quelques parties propres à Android sont adaptées (voir les
// listes d'adaptations plus bas). Chaque adaptation doit s'appliquer exactement :
// si une nouvelle version change le code, le script s'arrête au lieu de
// produire une application à moitié adaptée.

import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const REPO = 'UlTRA-Z-k4/Novely';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUILD = join(ROOT, 'build');
const WEB_EXTRAS = join(ROOT, 'web');
const BOOKS_RELEASE = `https://github.com/${REPO}/releases/download/books/`;
const BOOKS_MIRROR = `https://raw.githubusercontent.com/${REPO}/web-books/`;

function parseArgs(argv) {
  const args = { target: 'ios' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apk') args.apk = argv[++i];
    else if (a === '--version') args.version = argv[++i]?.replace(/^v/, '');
    else if (a === '--target') args.target = argv[++i];
    else if (a === '--base') args.base = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else throw new Error(`Option inconnue : ${a}`);
  }
  if (!['ios', 'web'].includes(args.target)) throw new Error(`Cible inconnue : ${args.target} (ios ou web)`);
  if (args.target === 'web') {
    args.base ??= '/Novely/';
    if (!/^\/([\w.-]+\/)*$/.test(args.base)) throw new Error(`Base invalide : ${args.base} (ex. /Novely/)`);
  }
  args.out = resolve(ROOT, args.out ?? (args.target === 'web' ? 'www-web' : 'www'));
  return args;
}

async function fetchOk(url, init) {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': 'novely-build', ...(init?.headers ?? {}) },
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
// Adaptations. `file` : expression régulière sur le chemin dans le dossier final.
// `find` : chaîne exacte ou expression régulière. `count` : nombre d'occurrences
// attendu (1 par défaut, '+' = au moins une).
// ---------------------------------------------------------------------------
const INDEX_JS = /^assets\/index-[^/]+\.js$/;
const READER_JS = /^assets\/reader-[^/]+\.js$/;
const ID = '[A-Za-z_$][\\w$]*';
const TEXT_SIZE_STYLE = '<style id="novely-ios">html{-webkit-text-size-adjust:100%;text-size-adjust:100%}</style>';

const IOS_PATCHES = [
  {
    id: 'mise-a-jour-ipa',
    why: 'Sur iPhone, la mise à jour cherche le fichier Novely-X.Y.Z.ipa au lieu de l’APK.',
    file: INDEX_JS,
    find: new RegExp(`(\`Novely-\\$\\{${ID}\\.tag_name\\.replace\\(\\/\\^v\\/,\`\`\\)\\})\\.apk\``),
    replace: '$1.ipa`',
  },
  {
    id: 'texte-mise-a-jour',
    why: 'Explique comment installer la mise à jour sur iPhone.',
    file: INDEX_JS,
    find: 'Ouvre ensuite le fichier APK téléchargé et choisis Mettre à jour sur Android. Ta progression sera conservée.',
    replace:
      'Installe ensuite le fichier IPA par-dessus l’application actuelle, avec Sideloadly depuis ton PC ou avec AltStore. Ta progression sera conservée.',
  },
  {
    id: 'texte-wifi',
    why: 'Le réglage « Préparer le prochain tome en Wi-Fi » fonctionne aussi sur iPhone.',
    file: INDEX_JS,
    find: 'Sur Android, Novely le prépare quand tu approches de la fin du tome en cours.',
    replace: 'Novely le prépare quand tu approches de la fin du tome en cours.',
  },
  {
    id: 'retour-accueil',
    why: 'Le geste retour iOS ne doit pas tenter de réduire l’application depuis l’accueil (impossible sur iPhone).',
    file: INDEX_JS,
    find: new RegExp(`${ID}\\.minimizeApp\\(\\)\\.catch\\(${ID}\\)`),
    replace: 'void 0',
  },
  {
    id: 'taille-texte-ios',
    why: 'Empêche iOS d’agrandir le texte tout seul quand le téléphone passe en paysage.',
    file: /^index\.html$/,
    find: '</head>',
    replace: TEXT_SIZE_STYLE + '</head>',
  },
];

function webPatches(base) {
  const prefix = base.slice(0, -1); // "/Novely"
  return [
    {
      id: 'chemins-html',
      why: `Le site est servi sous ${base} : liens de la page d’accueil.`,
      file: /^index\.html$/,
      find: /="\/(?!\/)/g,
      replace: `="${base}`,
      count: '+',
    },
    {
      id: 'chemins-polices-css',
      why: 'Polices de l’interface.',
      file: /^assets\/[^/]+\.css$/,
      find: /url\(\/fonts\//g,
      replace: `url(${base}fonts/`,
      count: '+',
    },
    {
      id: 'chemins-polices-liseuse',
      why: 'Polices de la liseuse.',
      file: /^fonts\/reader-fonts\.css$/,
      find: /url\('\/fonts\//g,
      replace: `url('${base}fonts/`,
      count: '+',
    },
    {
      id: 'chemins-modules',
      why: 'Chargement des modules JavaScript.',
      file: INDEX_JS,
      find: 'function(e){return`/`+e}',
      replace: `function(e){return\`${base}\`+e}`,
    },
    {
      id: 'chemin-catalogue',
      why: 'Catalogue intégré.',
      file: INDEX_JS,
      find: 'fetch(`/library/catalogue.json`)',
      replace: `fetch(\`${base}library/catalogue.json\`)`,
    },
    {
      id: 'chemins-themes-boutons',
      why: 'Illustrations des boutons de thèmes.',
      file: INDEX_JS,
      find: '`/branding/themes/buttons/`',
      replace: `\`${base}branding/themes/buttons/\``,
      optional: true,
    },
    {
      id: 'chemins-themes',
      why: 'Illustrations des thèmes.',
      file: INDEX_JS,
      find: '`/branding/themes/`',
      replace: `\`${base}branding/themes/\``,
      optional: true,
    },
    {
      id: 'chemins-logo',
      why: 'Logo de l’accueil et de Mon espace.',
      file: INDEX_JS,
      find: 'src="/branding/novely-logo.png"',
      replace: `src="${base}branding/novely-logo.png"`,
      count: 2,
    },
    {
      id: 'chemins-couvertures',
      why: 'Couvertures des livres.',
      file: INDEX_JS,
      find: new RegExp(`(alt="Couverture de \\$\\{${ID}\\([a-z]\\.title\\)\\}" src="\\$\\{${ID}\\()([a-z])(\\)\\}")`),
      replace: `$1"${prefix}"+$2$3`,
    },
    {
      id: 'chemins-couvertures-carnet',
      why: 'Couvertures du carnet de lecture.',
      file: INDEX_JS,
      find: new RegExp(`(\\?\`<img src="\\$\\{${ID}\\()([a-z]\\.cover)(\\)\\}" alt="" loading="lazy">\`:)`),
      replace: `$1"${prefix}"+$2$3`,
    },
    {
      id: 'chemins-polices-liseuse-js',
      why: 'Feuille de polices chargée dans les chapitres.',
      file: READER_JS,
      find: 'new URL(`/fonts/reader-fonts.css`,location.href)',
      replace: `new URL(\`${base}fonts/reader-fonts.css\`,location.href)`,
    },
    {
      id: 'livres-copie-web',
      why: 'GitHub interdit aux sites web de lire les publications : les tomes viennent de la copie web-books.',
      file: INDEX_JS,
      find: /fetch\(([a-z])\.downloadUrl\)|([a-z])=([a-z])\.downloadUrl;try\{([a-z])=await fetch\(\2\)/,
      replace: (_match, direct, url, book, response) => {
        const mirror = (item) => `${item}.downloadUrl.replace(${JSON.stringify(BOOKS_RELEASE)},${JSON.stringify(BOOKS_MIRROR)})`;
        return direct ? `fetch(${mirror(direct)})` : `${url}=${mirror(book)};try{${response}=await fetch(${url})`;
      },
    },
    {
      id: 'mise-a-jour-web',
      why: 'Le site se met à jour en rechargeant la page, sans fichier à installer.',
      file: INDEX_JS,
      find: new RegExp(`window\\.open\\(${ID}\\.url,\`_blank\`,\`noopener,noreferrer\`\\)`),
      replace: 'location.reload()',
    },
    {
      id: 'bouton-mise-a-jour-web',
      why: 'Texte du bouton de mise à jour.',
      file: INDEX_JS,
      find: '`Télécharger la mise à jour`',
      replace: '`Mettre à jour maintenant`',
    },
    {
      id: 'texte-mise-a-jour-web',
      why: 'Explication de la mise à jour.',
      file: INDEX_JS,
      find: 'Ouvre ensuite le fichier APK téléchargé et choisis Mettre à jour sur Android. Ta progression sera conservée.',
      replace: 'Novely se recharge avec la nouvelle version. Ta progression et tes livres sont conservés.',
    },
    {
      id: 'texte-wifi-web',
      why: 'La préparation automatique en Wi-Fi n’existe pas dans un navigateur.',
      file: INDEX_JS,
      find: 'Sur Android, Novely le prépare quand tu approches de la fin du tome en cours.',
      replace: 'Disponible dans l’application Android ou iPhone. Sur le site, ouvre simplement le tome suivant.',
    },
    {
      id: 'texte-wifi-web-erreur',
      why: 'Message si la préparation Wi-Fi est demandée sur le site.',
      file: INDEX_JS,
      find: 'La préparation Wi-Fi est disponible sur Android.',
      replace: 'La préparation Wi-Fi est disponible dans l’application Android ou iPhone.',
    },
  ];
}

function countOf(text, find) {
  return typeof find === 'string'
    ? text.split(find).length - 1
    : (text.match(new RegExp(find.source, find.flags.includes('g') ? find.flags : find.flags + 'g')) ?? []).length;
}

function applyPatches(files, patches) {
  const report = [];
  for (const patch of patches) {
    const expected = patch.count ?? 1;
    let total = 0;
    for (const path of Object.keys(files).filter((p) => patch.file.test(p))) {
      const before = files[path];
      const n = countOf(before, patch.find);
      if (n === 0) continue;
      total += n;
      if (typeof patch.find === 'string') {
        files[path] = before.split(patch.find).join(patch.replace);
      } else {
        const re = new RegExp(patch.find.source, patch.find.flags.includes('g') ? patch.find.flags : patch.find.flags + 'g');
        files[path] = before.replace(re, patch.replace);
      }
    }
    // Les versions avec palettes unies ne contiennent plus les illustrations de thèmes.
    if (patch.optional && total === 0) continue;
    const ok = expected === '+' ? total >= 1 : total === expected;
    if (!ok) {
      throw new Error(
        `Adaptation « ${patch.id} » : ${total} occurrence(s) trouvée(s), ${expected} attendue(s). ` +
          `Le code de l’APK a changé : mets à jour scripts/prepare-web.mjs.`,
      );
    }
    report.push(`  ✓ ${patch.id} — ${patch.why}`);
  }
  return report;
}

// Après adaptation pour le web, aucun chemin absolu vers les fichiers du site ne doit rester
// (sauf les tests `startsWith` sur les couvertures, qui comparent des données du catalogue).
function checkNoRootPaths(files) {
  const allowed = new Set(['`/covers/`', '`/library/covers/`']);
  const problems = [];
  for (const [path, text] of Object.entries(files)) {
    for (const m of text.matchAll(/[`"'(]\/(assets|library|branding|covers|fonts)\/[^`"')]*[`"')]?/g)) {
      if (allowed.has(m[0])) continue;
      problems.push(`${path}: ${m[0].slice(0, 60)}`);
    }
  }
  if (problems.length) throw new Error('Chemins absolus restants pour le site web :\n  ' + problems.join('\n  '));
}

function webHead(base) {
  const swUrl = base + 'sw.js';
  return [
    TEXT_SIZE_STYLE,
    `<link rel="manifest" href="${base}manifest.webmanifest">`,
    `<link rel="apple-touch-icon" href="${base}icons/icon-180.png">`,
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
    '<meta name="apple-mobile-web-app-title" content="Novely">',
    '<script>' +
      `if("serviceWorker"in navigator)addEventListener("load",function(){navigator.serviceWorker.register("${swUrl}",{scope:"${base}"}).catch(function(){})});` +
      'if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});' +
      '</script>',
  ].join('');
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
  if (!version) throw new Error('Version introuvable : utilise --version X.Y.Z.');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Version invalide : ${version}`);

  const PREFIX = 'assets/public/';
  const entries = unzipSync(apkBytes, { filter: (f) => f.name.startsWith(PREFIX) && !f.name.endsWith('/') });
  const paths = Object.keys(entries);
  if (!paths.includes(PREFIX + 'index.html')) throw new Error('index.html absent de l’APK : ce n’est pas une APK Novely.');
  for (const p of paths) {
    if (p.includes('..') || p.includes('\\')) throw new Error(`Chemin suspect dans l’APK : ${p}`);
  }

  const textFiles = {};
  for (const p of paths) {
    const rel = p.slice(PREFIX.length);
    if (/^assets\/[^/]+\.(js|css)$/.test(rel) || rel === 'index.html' || rel === 'fonts/reader-fonts.css') {
      textFiles[rel] = new TextDecoder().decode(entries[p]);
    }
  }

  let report;
  if (args.target === 'ios') {
    report = applyPatches(textFiles, IOS_PATCHES);
  } else {
    report = applyPatches(textFiles, [
      ...webPatches(args.base),
      {
        id: 'ecran-accueil',
        why: 'Icône d’écran d’accueil, plein écran et fonctionnement hors ligne.',
        file: /^index\.html$/,
        find: '</head>',
        replace: webHead(args.base) + '</head>',
      },
    ]);
    checkNoRootPaths(Object.fromEntries(Object.entries(textFiles).filter(([p]) => p !== 'index.html')));
  }

  const OUT = args.out;
  await rm(OUT, { recursive: true, force: true });
  const written = [];
  for (const p of paths) {
    const rel = p.slice(PREFIX.length);
    const dest = join(OUT, rel);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, rel in textFiles ? textFiles[rel] : entries[p]);
    written.push({ rel, size: entries[p].length, bytes: rel in textFiles ? Buffer.from(textFiles[rel]) : entries[p] });
  }

  if (args.target === 'web') {
    for (const name of await readdir(join(WEB_EXTRAS, 'icons'))) {
      await mkdir(join(OUT, 'icons'), { recursive: true });
      await copyFile(join(WEB_EXTRAS, 'icons', name), join(OUT, 'icons', name));
      written.push({ rel: 'icons/' + name, size: 1, bytes: await readFile(join(WEB_EXTRAS, 'icons', name)) });
    }
    const manifest = {
      name: 'Novely',
      short_name: 'Novely',
      description: 'Lecteur de light novels et webnovels en français.',
      lang: 'fr',
      start_url: args.base,
      scope: args.base,
      display: 'standalone',
      orientation: 'any',
      background_color: '#070707',
      theme_color: '#09090a',
      icons: [
        { src: `${args.base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
        { src: `${args.base}icons/icon-512.png`, sizes: '512x512', type: 'image/png' },
        { src: `${args.base}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };
    await writeFile(join(OUT, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

    // Service worker : met en cache l'application (pas les livres, gardés par l'app elle-même).
    const hash = createHash('sha256');
    for (const f of written.sort((a, b) => a.rel.localeCompare(b.rel))) hash.update(f.rel).update(f.bytes);
    const cacheVersion = `${version}-${hash.digest('hex').slice(0, 10)}`;
    const precache = [
      args.base,
      args.base + 'manifest.webmanifest',
      ...written.filter((f) => f.size <= 1_500_000 && !/\.txt$/.test(f.rel)).map((f) => args.base + f.rel),
    ];
    const sw = (await readFile(join(WEB_EXTRAS, 'sw.js'), 'utf8'))
      .replace('__CACHE_VERSION__', cacheVersion)
      .replace('__BASE__', args.base)
      .replace('__PRECACHE__', JSON.stringify(precache));
    await writeFile(join(OUT, 'sw.js'), sw);
    await writeFile(join(OUT, '.nojekyll'), '');
    console.log(`Service worker : ${precache.length} fichiers mis en cache (version ${cacheVersion}).`);
  }

  await mkdir(BUILD, { recursive: true });
  await writeFile(join(BUILD, 'novely-version.txt'), version + '\n');

  console.log(`Novely ${version} (${args.target}) : ${written.length} fichiers dans ${OUT}.`);
  console.log('Adaptations appliquées :\n' + report.join('\n'));
}

main().catch((e) => {
  console.error('Erreur : ' + (e?.message ?? e));
  process.exit(1);
});

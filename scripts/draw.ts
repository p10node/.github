/**
 * Draw the pictures of the organization profile (profile/README.md) from the website's own sources:
 *
 *   images/banner.png           the strip at the top: the door of p10node.org, its tagline and its title
 *   images/projects/<name>.svg  one badge per featured project, the site's two-segment form: name | status
 *
 *   bun scripts/draw.ts <p10node-org checkout>        e.g. bun scripts/draw.ts ../p10node-org
 *   CHROME=/path/to/chrome bun scripts/draw.ts …      (the banner needs Google Chrome; macOS by default)
 *
 * The door, the sky and the hills are the site's React components; the words, the projects and their status
 * come from its src/data. Run it again when a project's status changes, a project is featured, or the site's
 * home page changes its words or its door; then add a row to the table in profile/README.md for a new project.
 */
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

if (!process.argv[2]) throw new Error('usage: bun scripts/draw.ts <p10node-org checkout>');
const SITE = `${resolve(process.argv[2])}/`;
const HERE = resolve(import.meta.dir, '..');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const { createElement } = await import(`${SITE}node_modules/react/index.js`);
const { renderToStaticMarkup } = await import(`${SITE}node_modules/react-dom/server.node.js`);
const { GateStill, Hills, Sky, StarMark } = await import(`${SITE}src/components/Realm.tsx`);
const { featured } = await import(`${SITE}src/data/curated.ts`);
const { hero } = await import(`${SITE}src/data/home.ts`);
const { chrome } = await import(`${SITE}src/lib/i18n.ts`);

/* ---------- Badges ---------- */

/** The site's status colours, light then dark (the tokens at the top of its src/styles.css). */
const TONES: Readonly<Record<string, readonly [string, string]>> = {
  live: ['#1a7f37', '#238636'],
  new: ['#0969da', '#1f6feb'],
  alpha: ['#bc4c00', '#bd561d'],
  'pre-release': ['#9a6700', '#9e6a03'],
  research: ['#8250df', '#8957e5'],
};

/**
 * A badge in monospace, so a segment's width follows from its letters: 0.6 em each in Hack, Menlo, DejaVu Sans Mono.
 * `textLength` holds every font a reader may fall back to to that width. Like the site, the name segment is dark ink
 * on a light page and light on a dark one.
 */
function badge(name: string, status: string): string {
  const [light, dark] = TONES[status] ?? TONES.live;
  // The height and type of an ordinary README badge (shields.io): 20 px tall, 11 px letters.
  const h = 20;
  const size = 11;
  const pad = 7;
  const advance = size * 0.602;
  const keyText = name.length * advance;
  const valText = status.length * advance;
  const key = Math.round(keyText + pad * 2);
  const val = Math.round(valText + pad * 2);
  const w = key + val;
  const y = 14;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${name}: ${status}">
<title>${name}: ${status}</title>
<style>
.k{fill:#0d1711}.kt{fill:#fff}.v{fill:${light}}
@media (prefers-color-scheme:dark){.k{fill:#eef2ef}.kt{fill:#0c0e0d}.v{fill:${dark}}}
text{font-family:Hack,Menlo,"DejaVu Sans Mono",Consolas,ui-monospace,monospace;font-size:${size}px}
</style>
<clipPath id="r"><rect width="${w}" height="${h}" rx="3"/></clipPath>
<g clip-path="url(#r)"><rect class="k" width="${key}" height="${h}"/><rect class="v" x="${key}" width="${val}" height="${h}"/></g>
<text class="kt" x="${pad}" y="${y}" textLength="${keyText.toFixed(1)}" lengthAdjust="spacingAndGlyphs">${name}</text>
<text x="${key + pad}" y="${y}" fill="#fff" font-weight="700" textLength="${valText.toFixed(1)}" lengthAdjust="spacingAndGlyphs">${status}</text>
</svg>
`;
}

await mkdir(join(HERE, 'images/projects'), { recursive: true });
for (const { name, status } of featured as ReadonlyArray<{ name: string; status: string }>) {
  await Bun.write(join(HERE, `images/projects/${name}.svg`), badge(name, status));
  console.log(`images/projects/${name}.svg  ${status}`);
}

/* ---------- Banner ---------- */

/** Drawn at twice this size, so it stays sharp on a dense screen. Short on purpose: it heads a page of text. */
const W = 1280;
const H = 240;

const logo = await Bun.file(`${SITE}src/assets/logo.svg`).text();
// The sky is drawn for a 1200 x 600 panel. Laid over this strip from its top-left corner, a star lands at (x, y) * scale;
// the ones that would fall behind the words are left out, as the site leaves them out behind its own.
const SCALE = Math.max(W / 1200, H / 600);
const sky = renderToStaticMarkup(createElement(Sky))
  .replace('xMidYMid slice', 'xMinYMin slice')
  .replace(/<circle[^>]*cx="([\d.]+)" cy="([\d.]+)"[^>]*><\/circle>/g, (circle: string, cx: string, cy: string) => {
    const x = Number(cx) * SCALE;
    const y = Number(cy) * SCALE;
    return x > 36 && x < 900 && y > 84 && y < 190 ? '' : circle;
  });
const hills = renderToStaticMarkup(createElement(Hills));
const door = renderToStaticMarkup(createElement(GateStill));
const star = renderToStaticMarkup(createElement(StarMark, { size: 14 }));
const kicker = chrome.tagline.en.replace(/\.$/, '');
const [first, second] = hero.title.map((sentence: { en: string }) => sentence.en);

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="file://${SITE}node_modules/@fontsource-variable/source-sans-3/wght.css">
<style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: transparent; }
  /* Rounded, on a transparent ground, so the strip sits as a card on a light page and on a dark one. */
  .card {
    position: absolute; inset: 0; overflow: hidden; border-radius: 14px;
    font-family: "Source Sans 3 Variable", sans-serif;
    color: #e9f1ec;
    background:
      radial-gradient(22% 70% at 84% 62%, rgb(58 132 88 / 0.30) 0%, transparent 74%),
      radial-gradient(130% 120% at 50% 0, #152b21 0%, #0c1813 52%, #070d0a 100%);
  }
  .sky, .sky-stars { position: absolute; inset: 0; width: 100%; height: 100%; }
  .sky-stars { fill: #fff; }
  .sky-spark, .gate-gold { fill: #f0d999; }
  .hills { position: absolute; left: 0; right: 0; bottom: -4px; width: 100%; height: 52px; fill: none; stroke: #b4e0c1; stroke-width: 1; opacity: 0.8; }
  .hills path { vector-effect: non-scaling-stroke; }
  .gate { position: absolute; top: -10px; right: 96px; width: 268px; height: 297px; }
  .gate-line { stroke: #b4e0c1; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .still-room { filter: drop-shadow(0 0 10px rgb(126 226 160 / 0.5)); }
  .still-leaf { fill: #0b1712; }
  .text { position: absolute; left: 56px; top: 34px; }
  .logo svg { display: block; width: auto; height: 34px; }
  .kicker { display: flex; align-items: center; gap: 10px; margin-top: 22px; color: #b4e0c1; font-size: 17px; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; white-space: nowrap; }
  .kicker svg { color: #f0d999; flex: none; }
  h1 { margin-top: 10px; font-size: 40px; font-weight: 300; line-height: 1.12; letter-spacing: -0.015em; white-space: nowrap; }
  h1 span { color: #b7c7be; }
</style>
</head>
<body>
  <div class="card">
    ${sky}
    ${hills}
    ${door}
    <div class="text">
      <div class="logo">${logo}</div>
      <p class="kicker">${star}${kicker}</p>
      <h1>${first} <span>${second}</span></h1>
    </div>
  </div>
</body>
</html>`;

async function run(command: string[]): Promise<void> {
  const child = Bun.spawn(command, { stdout: 'ignore', stderr: 'pipe' });
  const code = await child.exited;
  if (code !== 0) throw new Error(`${command[0]} exited with ${code}: ${await new Response(child.stderr).text()}`);
}

const work = await mkdtemp(join(tmpdir(), 'p10node-profile-'));
try {
  const page = join(work, 'banner.html');
  const out = join(HERE, 'images/banner.png');
  await Bun.write(page, html);
  await run([
    CHROME,
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=2',
    '--default-background-color=00000000',
    '--allow-file-access-from-files',
    `--user-data-dir=${join(work, 'profile')}`,
    `--window-size=${W},${H}`,
    '--virtual-time-budget=4000',
    `--screenshot=${out}`,
    `file://${page}`,
  ]);
  console.log(`images/banner.png  ${(Bun.file(out).size / 1024).toFixed(0)} KB`);
} finally {
  await rm(work, { recursive: true, force: true });
}

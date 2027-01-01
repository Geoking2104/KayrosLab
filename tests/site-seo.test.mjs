import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const PAGES = ['index', 'integrations', 'personas', 'sales-oracle', 'security-governance', 'developers', 'demo', 'realisations'];

test('aucune icône SVG ne pointe vers un document entier (<use href> sans ancre)', async () => {
  for (const name of PAGES.flatMap((p) => [`${p}.html`, `${p}.fr.html`])) {
    const html = await read(name);
    assert.doesNotMatch(html, /<use href="(?!#)[^"]*"/, `${name} : <use href> doit viser un #symbole`);
    for (const [, id] of html.matchAll(/<use href="#([^"]+)"/g)) {
      assert.match(html, new RegExp(`<symbol id="${id}"`), `${name} : symbole #${id} absent`);
    }
  }
});

test('robots.txt autorise le site, exclut la console et annonce le sitemap', async () => {
  const robots = await read('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Disallow: \/console\/$/m);
  assert.match(robots, /^Sitemap: https:\/\/www\.kayroslab\.com\/sitemap\.xml$/m);
});

test('sitemap.xml liste chaque page FR/EN avec son canonical et ses hreflang', async () => {
  const sitemap = await read('sitemap.xml');
  for (const p of PAGES) {
    for (const file of [`${p}.html`, `${p}.fr.html`]) {
      const html = await read(file);
      const canonical = html.match(/rel="canonical" href="([^"]+)"/)?.[1];
      assert.ok(canonical, `${file} sans canonical`);
      assert.ok(sitemap.includes(`<loc>${canonical}</loc>`), `${canonical} absent du sitemap`);
    }
  }
  const xDefault = (sitemap.match(/hreflang="x-default"/g) || []).length;
  assert.ok(xDefault >= PAGES.length * 2, `x-default attendu au moins ${PAGES.length * 2}, obtenu ${xDefault}`);
});

test('le déploiement GitHub Pages publie robots.txt et sitemap.xml', async () => {
  const wf = await read('.github/workflows/deploy-positionning-pages.yml');
  assert.match(wf, /404\.html robots\.txt sitemap\.xml llms\.txt llms-full\.txt; do/);
});

test('les déploiements Vercel de ce dépôt ne sont pas indexés', async () => {
  const vercel = JSON.parse(await read('vercel.json'));
  const header = vercel.headers?.find((h) => h.source === '/(.*)')?.headers?.find((h) => h.key === 'X-Robots-Tag');
  assert.equal(header?.value, 'noindex, nofollow');
});

test('chaque URL du sitemap a un canonical identique et n’est pas en noindex (legal/ inclus)', async () => {
  const sitemap = await read('sitemap.xml');
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length >= 28, `sitemap trop court : ${locs.length}`);
  assert.match(sitemap, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  for (const ui of ['arbitrage.html', 'cycle-timeline.html', 'portfolio-board.html', 'portfolio-dormant.html', 'ontology-explorer.html', 'ontology-panel.html']) {
    assert.doesNotMatch(sitemap, new RegExp(ui.replace('.', '\\.')));
    assert.match(await read(ui), /<meta name="robots" content="noindex, nofollow">/);
  }
  assert.match(sitemap, /decision-memo\.html/);
  assert.match(sitemap, /fiche-decision-go-no-go\.fr\.html/);
  for (const loc of locs) {
    const path = new URL(loc).pathname.replace(/^\//, '') || 'index.html';
    const file = path.endsWith('/') ? `${path}index.html` : path;
    const html = await read(file);
    const canonical = html.match(/rel="canonical" href="([^"]+)"/)?.[1];
    assert.equal(canonical, loc, `${file} : canonical attendu ${loc}`);
    assert.doesNotMatch(html, /<meta[^>]+name="robots"[^>]+noindex/i, `${file} : noindex dans le sitemap`);
  }
});

test('404.html est en noindex (la page redirige en JS vers l’accueil)', async () => {
  assert.match(await read('404.html'), /<meta name="robots" content="noindex">/);
});

test('llms.txt et llms-full.txt listent les pages publiques réelles', async () => {
  const llms = await read('llms.txt');
  const full = await read('llms-full.txt');
  for (const needle of ['https://www.kayroslab.com/', 'decision-memo.html', 'fiche-decision-go-no-go.fr.html', 'security-governance.html']) {
    assert.ok(llms.includes(needle), `llms.txt sans ${needle}`);
    assert.ok(full.includes(needle), `llms-full.txt sans ${needle}`);
  }
  assert.match(llms, /GO, GO with conditions, or NO-GO/);
});

test('chaque livre blanc n’a qu’un seul H1', async () => {
  for (const file of ['whitepaper-kayroslab.html', 'livret-blanc-kayroslab.html', 'whitepaper-position.html', 'livret-blanc-positionner.html', 'whitepaper-listen.html', 'livret-blanc-ecouter.html', 'whitepaper-hackathon.html', 'livret-blanc-hackathon.html']) {
    const html = await read(file);
    assert.equal((html.match(/<h1\b/gi) || []).length, 1, `${file} doit garder un seul H1`);
    assert.match(html, /<meta name="description"/);
  }
});

test('les accueils exposent Organization, WebSite et FAQPage', async () => {
  for (const file of ['index.html', 'index.fr.html']) {
    const html = await read(file);
    assert.match(html, /"@type":"Organization"/);
    assert.match(html, /"@type":"WebSite"/);
    assert.match(html, /"@type":"FAQPage"/);
    assert.match(html, /<table class="h-compare">/);
  }
});

test('validation-proposition.html reste en noindex et hors sitemap', async () => {
  const html = await read('validation-proposition.html');
  const sitemap = await read('sitemap.xml');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.doesNotMatch(sitemap, /validation-proposition\.html/);
});

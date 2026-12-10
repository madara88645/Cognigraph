// Language support (Phase 6, src/lib/i18n*.js): the core helpers, the first-visit rule, and the
// coverage of the Turkish tables. English is the key: with English chosen (and in every other test,
// which never calls i18nInit) i18nT returns its argument unchanged. Every key the code uses must
// have a non-empty Turkish entry with the same placeholders and the same markup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { i18nT, i18nTC, i18nTK, i18nK, i18nN, i18nLower, i18nUpper, i18nList, i18nUse, i18nLang, i18nNorm, i18nPickLang, i18nStaticKeys, i18nSettingsHtml } from '../src/lib/i18n.js';
import { i18nOverlayList, I18N_FIELDS, I18N_NEVER } from '../src/lib/i18n-data.js';
import { REGIONS } from '../src/data/regions.js';
import { bundleSource, loadFullScope, fakeDocument, fakeStorage } from './helpers/full-bundle.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src');

/** Words that read the same in Turkish (proper names, units): they need no entry. */
const I18N_SAME = new Set(['CogniGraph', 'Atlas', '0 ms']);

function srcFiles(dir = SRC) {
  const out = [];
  for (const n of readdirSync(dir).sort()) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) out.push(...srcFiles(p));
    else if (n.endsWith('.js')) out.push(p);
  }
  return out;
}

/** The Turkish tables, merged the way the core merges them (keys normalised). */
async function trTables() {
  const tables = {};
  for (const f of readdirSync(path.join(SRC, 'lib')).filter((n) => /^i18n-tr-.*\.js$/.test(n)).sort()) {
    const mod = await import(path.join(SRC, 'lib', f));
    for (const [name, v] of Object.entries(mod)) if (/^I18N_TR_/.test(name)) tables[name] = v;
  }
  return tables;
}

/** Read one JS string literal starting at text[i]; returns {value, end} or {error}. */
function readLiteral(text, i) {
  const q = text[i];
  if (q !== "'" && q !== '"' && q !== '`') return { error: 'not a literal' };
  let j = i + 1;
  while (j < text.length && text[j] !== q) {
    if (text[j] === '\\') j++;
    j++;
  }
  const lit = text.slice(i, j + 1);
  if (q === '`' && lit.includes('${')) return { error: 'template literal with ${…}' };
  return { value: new Function(`return ${lit};`)(), end: j + 1 };
}

/** Every i18nT / i18nTC / i18nK call in src: its key, or a lint error when the argument is not a literal. */
function scanCalls() {
  const keys = new Set();
  const errors = [];
  for (const f of srcFiles()) {
    const text = readFileSync(f, 'utf8');
    const rel = path.relative(root, f);
    for (const m of text.matchAll(/\bi18n(T|TC|K)\(/g)) {
      const lineStart = text.lastIndexOf('\n', m.index) + 1;
      const before = text.slice(lineStart, m.index);
      if (/^\s*(\/\/|\*|\/\*)/.test(before)) continue;           // a comment that mentions the call
      if (/function\s+$/.test(before)) continue;                 // the definition itself
      let i = m.index + m[0].length;
      while (/\s/.test(text[i])) i++;
      if (m[1] === 'TC') {                                       // i18nTC(ctx, en): both literals
        const ctx = readLiteral(text, i);
        if (ctx.error) { errors.push(`${rel}: i18nTC context: ${ctx.error}`); continue; }
        i = ctx.end; while (/[\s,]/.test(text[i])) i++;
      }
      const r = readLiteral(text, i);
      if (r.error) { errors.push(`${rel}:${text.slice(0, m.index).split('\n').length}: i18n${m[1]}(${text.slice(i, i + 30)}…): ${r.error}`); continue; }
      keys.add(i18nNorm(r.value));
    }
  }
  return { keys, errors };
}

const BODY = readFileSync(path.join(SRC, 'body.html'), 'utf8');

/* ---------------- core ---------------- */

test('English is the default and i18nT returns its argument unchanged, multi-line and HTML included', () => {
  assert.equal(i18nLang(), 'en');
  const multi = `CogniGraph works without AI. With your own OpenRouter key, Scenario and Plasticity write a fresh
      sequence for whatever you type.`;
  assert.equal(i18nT(multi), multi);
  assert.equal(i18nT('<strong>Pathways</strong> walks'), '<strong>Pathways</strong> walks');
  assert.equal(i18nT('Settings'), 'Settings');
  assert.equal(i18nT('Step {n} of {total}', { n: 2, total: 4 }), 'Step 2 of 4');
  assert.equal(i18nT('Keep {braces} without params'), 'Keep {braces} without params');
  assert.equal(i18nT('Only {a} is given, {b} stays', { a: 'x' }), 'Only x is given, {b} stays');
  assert.equal(i18nT('{v}', { v: '{v}' }), '{v}', 'a value is inserted once, never re-scanned');
  assert.equal(i18nK('All moments'), 'All moments');
  assert.equal(i18nTK('All moments'), 'All moments');
  assert.equal(i18nTK(undefined), undefined);
  assert.equal(i18nN(0.35, 2), '0.35');
  assert.equal(i18nList(['a', 'b', 'c']), 'a, b and c');
  assert.equal(i18nList(['a']), 'a');
});

test('Turkish: the entry is used, a missing or empty one falls back to the English, never to "" or a key', () => {
  const s = loadFullScope(['i18nT', 'i18nTC', 'i18nUse', 'I18N_TR_SHELL', 'i18nN', 'i18nLower', 'i18nUpper', 'i18nList']);
  s.I18N_TR_SHELL['A test entry left empty'] = '';                // before the first lookup builds the dictionary
  s.I18N_TR_SHELL['ctx|Settings'] = 'Bağlamlı ayarlar';
  s.i18nUse('tr');
  assert.equal(s.i18nT('Settings'), 'Ayarlar');
  assert.equal(s.i18nT('Model set to {model}.', { model: 'x/y' }), 'Model x/y olarak ayarlandı.');
  assert.equal(s.i18nT('Not translated at all {n}', { n: 3 }), 'Not translated at all 3');
  assert.equal(s.i18nT('A test entry left empty'), 'A test entry left empty');
  assert.equal(s.i18nTC('ctx', 'Settings'), 'Bağlamlı ayarlar');
  assert.equal(s.i18nTC('other', 'Settings'), 'Ayarlar', 'no context entry: the plain key');
  assert.equal(s.i18nTC('other', 'Nowhere'), 'Nowhere');
  assert.equal(s.i18nN(0.35, 2), '0,35');
  assert.equal(s.i18nLower('İŞİTME ALANI'), 'işitme alanı');
  assert.equal(s.i18nUpper('işitme alanı'), 'İŞİTME ALANI');
  assert.equal(s.i18nList(['a', 'b', 'c']), 'a, b ve c');
  s.i18nUse('fr');
  assert.equal(s.i18nT('Settings'), 'Settings', 'an unknown language is English');
});

test('the first-visit rule: a stored choice wins, then the browser language (automated browsers too)', () => {
  const cases = [
    ['tr', 'en-US', 'tr'], ['en', 'tr-TR', 'en'], ['tr', 'en', 'tr'],
    [null, 'tr', 'tr'], [null, 'tr-TR', 'tr'], [null, 'TR', 'tr'], [null, 'tr-tr', 'tr'],
    [null, 'en-US', 'en'], [null, '', 'en'], [null, undefined, 'en'], [null, 'de-DE', 'en'],
    [null, 'trk', 'en'],
    ['fr', 'tr-TR', 'tr'], ['', 'en-GB', 'en'], ['TR', 'en', 'en'],
  ];
  for (const [stored, nav, want] of cases) assert.equal(i18nPickLang(stored, nav), want, JSON.stringify([stored, nav]));
});

test('the browser smoke test pins its page to English, whatever the machine language', () => {
  const smoke = readFileSync(new URL('./smoke/smoke.mjs', import.meta.url), 'utf8');
  assert.match(smoke, /'--lang=en-US'/);
  assert.match(smoke, /addScriptToEvaluateOnNewDocument[\s\S]{0,200}cg\.lang/);
});

test('nothing chooses Turkish at load time: the bundle is English until i18nInit runs (tests never call it)', () => {
  const s = loadFullScope(['i18nLang', 'uiPanelHintHtml'], { navigator: { language: 'tr-TR', languages: ['tr-TR'], webdriver: false } });
  assert.equal(s.i18nLang(), 'en');
});

test('the static key reader takes text and title / aria-label / placeholder, not svg, script or symbols', () => {
  const keys = i18nStaticKeys(`<div title="A  title"><p>Some
    text</p><svg><text>no</text></svg><script>nope</script><b>☰</b><i aria-label="Lab&amp;el"></i><input placeholder="Type here"></div>`);
  assert.deepEqual(keys.sort(), ['A title', 'Lab&el', 'Some text', 'Type here']);
});

/* ---------------- coverage ---------------- */

test('every i18nT / i18nTC / i18nK call gets a string literal (values go in {placeholders})', () => {
  const { errors } = scanCalls();
  assert.deepEqual(errors, []);
});

test('i18nT is never called at module top level (it would always give English)', () => {
  const offenders = [];
  for (const f of srcFiles()) {
    let depth = 0;
    for (const line of readFileSync(f, 'utf8').split('\n')) {
      if (depth === 0 && /\bi18nTC?\(/.test(line) && !/^\s*(\/\/|\*)/.test(line) && !/^\s*(export\s+)?(async\s+)?function\b/.test(line)) offenders.push(`${path.relative(root, f)}: ${line.trim()}`);
      depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
    }
  }
  assert.deepEqual(offenders, []);
});

test('every key the code and the skeleton use has a non-empty Turkish entry', async () => {
  const tables = await trTables();
  const dict = {};
  for (const t of Object.values(tables)) for (const [k, v] of Object.entries(t)) dict[i18nNorm(k)] = v;
  const { keys } = scanCalls();
  for (const k of i18nStaticKeys(BODY)) keys.add(k);
  const missing = [...keys].filter((k) => /\p{L}/u.test(k) && !I18N_SAME.has(k) && !(typeof dict[k] === 'string' && dict[k].trim()));
  assert.deepEqual(missing, [], 'keys with no Turkish entry');
});

test('the Turkish tables: no orphan keys, no conflicting duplicates, all merged by the core', async () => {
  const tables = await trTables();
  const { keys } = scanCalls();
  for (const k of i18nStaticKeys(BODY)) keys.add(k);
  const seen = new Map();
  const orphans = [];
  const conflicts = [];
  for (const [name, t] of Object.entries(tables)) {
    for (const [k, v] of Object.entries(t)) {
      const n = i18nNorm(k);
      const plain = n.includes('|') ? n.slice(n.indexOf('|') + 1) : n;
      if (!keys.has(plain)) orphans.push(`${name}: ${n}`);
      if (seen.has(n) && seen.get(n) !== v) conflicts.push(n);
      seen.set(n, v);
    }
  }
  assert.deepEqual(orphans, [], 'Turkish entries no code uses');
  assert.deepEqual(conflicts, []);
  const core = readFileSync(path.join(SRC, 'lib', 'i18n.js'), 'utf8');
  const merged = (core.match(/for \(const table of \[([^\]]*)\]\)/) || [])[1] || '';
  for (const name of Object.keys(tables)) assert.ok(merged.split(/[\s,]+/).includes(name), `${name} is not merged by i18nDict()`);
});

test('every Turkish entry keeps the placeholders and the markup of its English key', async () => {
  const tables = await trTables();
  const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  const tags = (s) => [...s.matchAll(/<\/?([a-z][a-z0-9]*)\b/gi)].map((m) => m[0].toLowerCase()).sort();
  const attrs = (s) => [...s.matchAll(/\s(class|data-term|href|id|type)="([^"]*)"/g)].map((m) => m[0]).sort();
  const bad = [];
  for (const [name, t] of Object.entries(tables)) {
    for (const [k, v] of Object.entries(t)) {
      const en = i18nNorm(k).replace(/^[^|]*\|/, '');
      if (typeof v !== 'string' || !v.trim()) { bad.push(`${name}: empty "${en}"`); continue; }
      if (ph(en).join() !== ph(v).join()) bad.push(`placeholders differ: "${en}"`);
      if (tags(en).join() !== tags(v).join()) bad.push(`tags differ: "${en}"`);
      if (attrs(en).join() !== attrs(v).join()) bad.push(`attributes differ: "${en}"`);
      if (/<(?![a-z/])/i.test(v)) bad.push(`stray "<": "${en}"`);
    }
  }
  assert.deepEqual(bad, []);
});

test('Turkish typography: no de-accented words, the typographic apostrophe before a suffix', async () => {
  const tables = await trTables();
  const deaccented = /(^|[^\p{L}])(icin|cok|degil|gore|guclu|ogren\p{L}*|zayif|hucre\p{L}*|ozel|onemli|olcul\p{L}*|simdi|boyle|soyle|baslat\p{L}*|goster\p{L}*|degis\p{L}*)(?![\p{L}])/iu;
  const bad = [];
  for (const t of Object.values(tables)) {
    for (const [k, v] of Object.entries(t)) {
      if (deaccented.test(v)) bad.push(`de-accented: ${v}`);
      if (/'\p{L}/u.test(v)) bad.push(`straight apostrophe: ${v}`);
      if (/\s{2,}|^\s|\s$/.test(v)) bad.push(`stray spaces: ${k}`);
    }
  }
  assert.deepEqual(bad, []);
});

/* ---------------- data overlay ---------------- */

test('the data overlay copies only whitelisted display fields, never a logic field, arrays only at the same length', () => {
  const list = structuredClone(REGIONS);
  const r = list[0];
  const tr = {
    [r.id]: {
      name: 'NOPE', group: 'NOPE', key_connections: ['NOPE'],
      one_liner: 'Türkçe kısa cümle', plain: '',
      functions: r.functions.map(() => 'iş'), lesion_effects: 'Hasar görürse…',
      approx_location: ['wrong', 'type'],
    },
  };
  const n = i18nOverlayList(list, tr, [...I18N_FIELDS.REGIONS, 'name', 'group', 'key_connections']);
  assert.equal(n, 3);
  assert.equal(r.name, REGIONS[0].name);
  assert.equal(r.group, REGIONS[0].group);
  assert.deepEqual(r.key_connections, REGIONS[0].key_connections);
  assert.equal(r.one_liner, 'Türkçe kısa cümle');
  assert.equal(r.plain, REGIONS[0].plain, 'an empty entry keeps the English');
  assert.equal(r.approx_location, REGIONS[0].approx_location);
  assert.deepEqual(r.functions, REGIONS[0].functions.map(() => 'iş'));
  const short = structuredClone(REGIONS);
  i18nOverlayList(short, { [r.id]: { functions: ['only one'] } }, I18N_FIELDS.REGIONS);
  assert.deepEqual(short[0].functions, REGIONS[0].functions, 'an array of another length is refused');
  for (const fields of Object.values(I18N_FIELDS)) for (const f of fields) assert.ok(!I18N_NEVER.includes(f), f);
});

/* ---------------- the shell in Turkish (production-shaped bundle) ---------------- */

function scope(storage = {}) {
  const document = fakeDocument();
  const sandbox = {
    THREE: new Proxy({}, { get(t, k) { throw new Error(`THREE.${String(k)} touched at module load time`); } }),
    mergeVertices() {}, OrbitControls: null, EffectComposer: null, RenderPass: null, UnrealBloomPass: null, OutputPass: null,
    window: { innerWidth: 1440, innerHeight: 900, matchMedia: () => ({ matches: false }) },
    document, localStorage: fakeStorage(storage), fetch: undefined, location: undefined, performance: { now: () => 0 }, console,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bundleSource(), ctx, { filename: 'full-bundle.js' });
  return (code) => vm.runInContext(code, ctx);
}

test('Settings: the language section comes first, bilingual heading, each language in its own words', () => {
  const run = scope();
  const en = run('scSettingsHtml()');
  assert.ok(en.indexOf('Language · Dil') < en.indexOf('AI connection'), 'the picker leads');
  assert.match(en, /<input type="radio" name="cg-lang" value="en" checked>/);
  assert.match(en, /lang="tr"><input type="radio" name="cg-lang" value="tr"><span>Türkçe<\/span>/);
  assert.match(en, /The page reloads in the language you choose\./);
  // the English settings text is what it was
  assert.ok(en.includes(`<p>CogniGraph works without AI. With your own OpenRouter key, Scenario and Plasticity write a fresh
      sequence for whatever you type, and Ask can answer questions about what is on screen.</p>`));
  assert.ok(en.includes('<span class="muted" id="sc-key-status">AI off: no key stored.</span>'));
  run('i18nUse("tr")');
  const tr = run('scSettingsHtml()');
  assert.match(tr, /<h3 id="i18n-head">Dil · Language<\/h3>/);
  assert.match(tr, /value="tr" checked>/);
  assert.match(tr, /Yapay zekâ bağlantısı/);
  assert.match(tr, /Sayfa, seçtiğin dilde yeniden yüklenir\./);
  assert.ok(!/AI off|Save key|Your data/.test(tr), 'no English left in the Turkish settings');
  assert.equal(i18nSettingsHtml().includes('value="en" checked'), true, 'the node module is still English');
});

test('the shell in Turkish: panel hint, panel labels, drawer tab names', () => {
  const run = scope();
  run('i18nUse("tr")');
  assert.match(run('uiPanelHintHtml("atlas")'), /Listelerin ve kontrollerin burada\./);
  assert.equal(run('i18nTK(UI_PANEL_LABEL.pathways)'), 'Tüm anlar');
  assert.deepEqual(JSON.parse(run('JSON.stringify(HOW_TABS.map((t) => i18nTK(t.label)))')), ['Zamanlama modeli', 'Nöron denklemleri', 'Benzetme ve fizyoloji', 'Senaryo ve yapay zekâ', 'Sözlük']);
  assert.equal(run('LLM_MODELS[0].label'), 'GPT-6 Luna — cheap, fast (default)', 'the table itself stays English');
});

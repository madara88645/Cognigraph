// The Atlas region card, simple first (spec "One name, one sentence"): the first look carries only the
// everyday name, the plain sentence, the view line when the brain is cut or see-through, "Tell me more"
// and the reader's own state line. Runs the production-shaped bundle against small fake globals.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { bundleSource, fakeDocument, fakeStorage } from './helpers/full-bundle.mjs';

/** One bundle scope with a fake DOM; returns a runner and a helper that renders a card and reads it back. */
function scope() {
  const document = fakeDocument();
  const sandbox = {
    THREE: new Proxy({}, { get(t, k) { throw new Error(`THREE.${String(k)} touched at module load time`); } }),
    mergeVertices() {}, OrbitControls: null, EffectComposer: null, RenderPass: null, UnrealBloomPass: null, OutputPass: null,
    window: { innerWidth: 1440, innerHeight: 900, matchMedia: () => ({ matches: false }) },
    document, localStorage: fakeStorage(), fetch: undefined, location: undefined, performance: { now: () => 0 }, console,
    setTimeout: () => 0, clearTimeout: () => {},
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bundleSource(), ctx, { filename: 'full-bundle.js' });
  const run = (code) => vm.runInContext(code, ctx);
  run('var __app = { lesions: new Set(), selection: null, scene: { glass: 0, anatomy: "atlas" }, mode: AtlasMode };');
  const card = (id, setup = '') => {
    run(`${setup}; __app.selection = ${JSON.stringify(id)}; atlasRefreshCard(__app);`);
    return {
      title: document.getElementById('explain-title').textContent,
      body: document.getElementById('explain-body').innerHTML,
    };
  };
  return { run, card, document };
}

/** The visible text of an HTML string (tags out, entities back). */
function text(html) {
  return html.replace(/<\/?(span|strong|em)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}

test('the view line comes from what the scene does, not from region data', () => {
  const s = scope();
  assert.equal(s.run('atlasViewLine({ cut: false, glass: 0 })'), '');
  assert.equal(s.run('atlasViewLine({})'), '');
  assert.equal(s.run('atlasViewLine({ cut: "left", glass: 1 })'), 'Cut down the middle to show the inner wall.');
  assert.equal(s.run('atlasViewLine({ cut: null, glass: 0.9 })'), 'The outer layer is see-through so you can look inside.');
  assert.equal(s.run('atlasViewLine({ glass: 0.2 })'), '', 'a hint of glass is not "see-through"');
});

test('first look: everyday name, the plain sentence and "Tell me more"; nothing else', () => {
  const s = scope();
  const regions = s.run('REGIONS');
  for (const r of regions) {
    const c = s.card(r.id);
    const t = text(c.body);
    assert.equal(c.title, s.run(`atlasPlain(REGIONS.find((x) => x.id === ${JSON.stringify(r.id)}))`), r.id);
    assert.ok(t.startsWith(r.plain), `${r.id}: the sentence leads`);
    assert.equal(t, `${r.plain} Tell me more`, `${r.id}: nothing else on the first look`);
    assert.match(c.body, /aria-expanded="false"/);
    assert.doesNotMatch(c.body, /atlas-swatch|Simplified|Whole brain|details class="more"/, r.id);
    assert.ok(!t.includes(r.name), `${r.id}: no science name on the first look`);
  }
});

test('the view line shows on the first look when the brain is see-through or cut', () => {
  const s = scope();
  assert.match(text(s.card('hippocampus', '__app.scene.glass = 1').body), /The outer layer is see-through so you can look inside\./);
  assert.match(text(s.card('acc', '__app.scene.glass = 1; __app.scene.cut = "left"').body), /Cut down the middle to show the inner wall\./);
});

test('the state line stays on the card while it applies', () => {
  const s = scope();
  s.run('__app.lesions.add("v1")');
  assert.match(text(s.card('broca').body), /1 switched off · Switch all back on/);
  s.run('__app.lesions.clear(); atlasLesionMode = true');
  assert.match(text(s.card('broca').body), /Switching off is on: tap a part to see what breaks · Turn it off/);
});

test('tabs: arrows wrap, Home and End jump, any other key is not the tab row\'s', () => {
  const s = scope();
  const k = (i, key, n = 4) => s.run(`uiTabsKeyIndex(${i}, ${JSON.stringify(key)}, ${n})`);
  assert.equal(k(0, 'ArrowRight'), 1);
  assert.equal(k(3, 'ArrowRight'), 0);
  assert.equal(k(0, 'ArrowLeft'), 3);
  assert.equal(k(2, 'Home'), 0);
  assert.equal(k(1, 'End'), 3);
  for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'l', 'Tab']) assert.equal(k(1, key), -1, key);
  assert.equal(k(0, 'ArrowRight', 0), -1);
});

test('a place sentence for every one of the 28 parts, from shared strings only', () => {
  const s = scope();
  const regions = s.run('REGIONS');
  const all = new Set();
  for (const r of regions) {
    const t = s.run(`atlasPlaceText(REGIONS.find((x) => x.id === ${JSON.stringify(r.id)}))`);
    assert.ok(t && t.length > 10, `${r.id}: no place text`);
    all.add(t.replace(' Usually only on the left side.', ''));
    assert.equal(/Usually only on the left side\./.test(t), /language-dominant/.test(r.group), r.id);
  }
  assert.ok(all.size <= 11, `${all.size} place sentences: they are shared, not per region`);
  assert.equal(s.run('atlasPlaceText(REGIONS.find((x) => x.id === "insula"))'), 'Hidden inside a deep fold at the side of the brain.');
  assert.equal(s.run('atlasPlaceText(REGIONS.find((x) => x.id === "cerebellum"))'), 'Under the back of the brain.');
});

/** The four pages for one region, as {id: visible text}, plus the raw html. */
function pages(s, id, ctx = '{}') {
  const list = s.run(`atlasSections(REGIONS.find((x) => x.id === ${JSON.stringify(id)}), ${ctx})`);
  const out = { ids: list.map((x) => x.id), html: {}, text: {} };
  for (const p of list) { out.html[p.id] = p.html; out.text[p.id] = text(p.html); }
  return out;
}

test('Where and If it stops are plain: no science text on them', () => {
  const s = scope();
  for (const r of s.run('REGIONS')) {
    const p = pages(s, r.id);
    // dashed chips for connections outside the 28 carry science text by design; take them out first
    const where = text(p.html.where.replace(/<span class="atlas-chip is-plain">[^<]*<\/span>/g, ''));
    const stops = p.text.stops || '';
    for (const sci of [r.name, r.one_liner, r.lesion_effects, r.approx_location, ...(r.functions || [])].filter(Boolean)) {
      assert.ok(!where.includes(sci), `${r.id}: science text on Where: ${sci}`);
      assert.ok(!stops.includes(sci), `${r.id}: science text on If it stops: ${sci}`);
    }
    for (const c of r.key_connections || []) {
      const id = s.run(`atlasMatchRegion(${JSON.stringify(c)})`);
      if (id && id !== r.id) {
        assert.ok(!where.includes(c), `${r.id}: a matched connection shows its science phrase: ${c}`);
        assert.match(p.html.where, new RegExp(`title="${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "'")}"`), `${r.id}: ${c} is the chip's tooltip`);
      }
    }
  }
});

test('How we know always exists and carries the honesty line; empty pages are left out', () => {
  const s = scope();
  for (const r of s.run('REGIONS')) {
    const p = pages(s, r.id);
    assert.ok(p.ids.includes('know'), r.id);
    assert.equal(p.ids[0], 'where', r.id);
    assert.match(p.text.know, /Simplified: real jobs are shared across many parts, and the coloured borders are approximate\./);
    assert.match(p.text.know, /About this model/);
    // the tab's first line always answers "how we know": the region's own evidence, or the plain general answer
    assert.ok(p.text.know.startsWith(r.famous_case_or_evidence ? text(r.famous_case_or_evidence) : 'No single famous case here.'), `${r.id}: How we know opens on evidence`);
    assert.doesNotMatch(p.text.know, /Ask AI about this/, `${r.id}: Ask only with a key`);
    for (const id of p.ids) assert.ok(p.text[id].length > 0, `${r.id}: empty ${id}`);
  }
  assert.match(pages(s, 'v1', '{ keyed: true }').text.know, /Ask AI about this/);
  // switched off: the head carries the sentence, the honest line and "Switch back on"; the page only goes on
  const off = pages(s, 'broca', '{ lesioned: true }').text.stops;
  assert.match(off, /^Damage crosses region boundaries/);
  assert.doesNotMatch(off, /Switch|Real injuries are never this clean/);
  assert.match(pages(s, 'broca').text.stops, /Switch it off and see.*Real injuries are never this clean\./);
  assert.match(pages(s, 'hippocampus', '{ view: { glass: 1 } }').text.where, /The outer layer is see-through/);
});

test('everything the old "More" fold had is still on some page', () => {
  const s = scope();
  for (const r of s.run('REGIONS')) {
    const all = Object.values(pages(s, r.id, '{ anatomy: "atlas" }').text).join(' ');
    for (const f of [r.one_liner, r.approx_location, r.lesion_plain, r.lesion_effects, r.famous_case_or_evidence, ...(r.functions || [])].filter(Boolean)) {
      assert.ok(all.includes(text(f)), `${r.id}: lost ${f.slice(0, 40)}`);
    }
    assert.ok(all.includes(s.run(`atlasPlaceText(REGIONS.find((x) => x.id === ${JSON.stringify(r.id)}))`)), `${r.id}: the group, as a place`);
    for (const c of r.key_connections || []) {
      const id = s.run(`atlasMatchRegion(${JSON.stringify(c)})`);
      const name = id && id !== r.id ? s.run(`atlasPlain(REGIONS.find((x) => x.id === ${JSON.stringify(id)}))`) : c;
      assert.ok(all.includes(name), `${r.id}: connection ${c}`);
    }
  }
  for (const id of ['v4', 'mt_v5', 'ffa', 'locus_coeruleus', 'insula']) {
    assert.match(pages(s, id, '{ anatomy: "atlas" }').text.know, /Drawing note|Where it is/, `${id}: drawing note`);
  }
});

test('the open card shows the textbook name under the title and a tab row in place of the fold', () => {
  const s = scope();
  const c = s.card('broca', 'atlasOpen = true');
  assert.match(c.body, /<p class="atlas-sub" aria-hidden="true">Broca&#39;s Area<\/p>|<p class="atlas-sub" aria-hidden="true">Broca's Area<\/p>/);
  assert.match(c.body, /aria-expanded="true"[^>]*><span>Show less<\/span>/);
  assert.match(c.body, /<div id="atlas-more" class="atlas-tabs"><\/div>/);
  s.run('atlasOpen = false');
});

test('a switched-off part has the same shape: name, what breaks, one honest line, Switch back on, Tell me more', () => {
  const s = scope();
  s.run('__app.lesions.add("broca")');
  const c = s.card('broca');
  const r = s.run('REGIONS.find((x) => x.id === "broca")');
  assert.equal(c.title, 'Speech area', 'no "Switched off:" prefix');
  assert.equal(s.document.getElementById('explain-badge').textContent, 'Switched off');
  assert.equal(text(c.body), `${text(r.lesion_plain)} Real injuries are never this clean. Switch back on Tell me more 1 switched off · Switch all back on`);
  assert.doesNotMatch(c.body, /Click it again|details class="more"/);
  // "Tell me more" from here opens on If it stops, and nothing on the open card is said twice
  s.run('atlasOpen = false; atlasTab = null; atlasToggleMore(__app)');
  assert.equal(s.run('atlasTab'), 'stops');
  for (const r2 of s.run('REGIONS')) {
    const head = s.card(r2.id, `__app.lesions.add(${JSON.stringify(r2.id)}); atlasOpen = true`).body;
    const list = s.run(`atlasSections(REGIONS.find((x) => x.id === ${JSON.stringify(r2.id)}), { lesioned: true })`);
    const all = text(head) + ' ' + list.map((p) => text(p.html)).join(' ');
    for (const line of [text(r2.lesion_plain || ''), 'Switch back on', 'Real injuries are never this clean.'].filter(Boolean)) {
      assert.equal(all.split(line).length - 1, 1, `${r2.id}: "${line.slice(0, 30)}" said more than once`);
    }
  }
  s.run('atlasOpen = false');
});

test('list rows: one everyday name, the textbook name for screen readers, a grey hit line only for a science-name match', () => {
  const s = scope();
  s.run('atlasListEl = document.getElementById("atlas-list-test")');
  const list = (q) => { s.run(`atlasRenderList(__app, ${JSON.stringify(q)})`); return s.document.getElementById('atlas-list-test').innerHTML; };
  const all = list('');
  assert.doesNotMatch(all, /atlas-sci|atlas-hit|title="/);
  assert.match(all, /<span class="atlas-name">Speech area<\/span><\/span><span class="atlas-full">, Broca's Area<\/span>/);
  assert.match(list('broca'), /<span class="atlas-name">Speech area<\/span><span class="atlas-hit" aria-hidden="true">Broca's Area<\/span>/);
  assert.doesNotMatch(list('speech'), /atlas-hit/, 'the everyday name matched: no second line');
  assert.equal(s.run('atlasSciHit(REGIONS.find((x) => x.id === "hippocampus"), "memory")'), '', 'a match elsewhere shows nothing');
  assert.equal(s.run('atlasSciHit(REGIONS.find((x) => x.id === "acc"), "cingulate")'), 'Anterior Cingulate Cortex (ACC)');
  assert.equal(s.run('atlasSciHit(REGIONS.find((x) => x.id === "acc"), "")'), '');
});

test('in Turkish the card, the tabs and the place sentences have no English left', () => {
  const s = scope();
  s.run('i18nUse("tr"); i18nApplyData();');
  const c = s.card('broca');
  assert.equal(c.title, 'Konuşma alanı');
  assert.match(text(c.body), /Daha fazlasını göster/);
  const english = /\b(Tell me more|Show less|Where|If it stops|Science words|How we know|Works with|Switch|Simplified|About this model|Real injuries|In the|Deep inside|Usually)\b/;
  for (const r of s.run('REGIONS')) {
    const list = s.run(`atlasSections(REGIONS.find((x) => x.id === ${JSON.stringify(r.id)}), { keyed: true, lesioned: true, view: { glass: 1 } })`);
    for (const p of list) {
      assert.doesNotMatch(p.label, english, `${r.id}: tab ${p.id}`);
      const t = text(p.html.replace(/<span class="atlas-chip is-plain">[^<]*<\/span>/g, ''));
      const m = t.match(english);
      assert.equal(m, null, `${r.id}/${p.id}: English left: ${m && m[0]}`);
    }
  }
  assert.equal(s.run('atlasPlaceText(REGIONS.find((x) => x.id === "broca"))'), 'Beynin ön tarafında, frontal lobda. Çoğu insanda yalnızca sol tarafta.');
  s.run('__app.lesions.add("v1")');
  assert.equal(s.card('v1').title, 'Ana görme alanı');
  assert.equal(s.document.getElementById('explain-badge').textContent, 'Kapalı');
});

test('the view line follows the scene as the camera lands (checked every frame, written only on a change)', () => {
  const s = scope();
  s.card('hippocampus');
  assert.equal(s.run('atlasViewShown'), null, 'a fresh card is redrawn on the next frame');
  s.run('AtlasMode.update(0.016, __app)');
  assert.equal(s.run('atlasViewShown'), '');
  s.run('__app.scene.glass = 0.8; AtlasMode.update(0.016, __app)');
  assert.equal(s.run('atlasViewShown'), 'The outer layer is see-through so you can look inside.');
  s.run('__app.selection = null; __app.scene.glass = 0; AtlasMode.update(0.016, __app)');
  assert.equal(s.run('atlasViewShown'), 'The outer layer is see-through so you can look inside.', 'nothing chosen: left alone');
});

/** A class list that remembers, for the few fake elements whose classes the code under test reads. */
function classSet(...names) {
  const set = new Set(names);
  return { add: (c) => set.add(c), remove: (c) => set.delete(c), toggle: (c, on) => ((on ?? !set.has(c)) ? set.add(c) : set.delete(c)), contains: (c) => set.has(c) };
}

test('Escape reaches the mode only when nothing else is open; the Ask bar alone does not block it', () => {
  const s = scope();
  assert.equal(s.run('uiEscapeToMode({})'), true);
  assert.equal(s.run('uiEscapeToMode({ drawer: true })'), false);
  assert.equal(s.run('uiEscapeToMode({ popover: true })'), false);
  assert.equal(s.run('uiEscapeToMode({ askAnswer: true })'), false);
  // the real key handler, with a key saved (#app.ask-on) and nothing open: Atlas goes back to the whole brain
  const app = s.document.getElementById('app');
  app.classList = classSet('ask-on');
  for (const id of ['view-menu', 'how-drawer', 'glossary-popover', 'welcome']) s.document.getElementById(id).hidden = true;
  s.run('__app.scene = { glass: 0, anatomy: "atlas", clearHighlights() {}, resetView() {}, highlight() {} }; appRef = __app;');
  const esc = () => s.run('(() => { let d = false; onKey({ key: "Escape", target: { tagName: "DIV" }, preventDefault() { d = true; } }); return d; })()');
  s.run('__app.selection = "broca"');
  assert.equal(esc(), true, 'the mode took Escape');
  assert.equal(s.run('__app.selection'), null);
  // with the drawer open, Escape closes the drawer only
  s.run('__app.selection = "broca"');
  s.document.getElementById('how-drawer').hidden = false;
  esc();
  assert.equal(s.run('__app.selection'), 'broca');
  // with an Ask answer on show, the part stays chosen
  s.document.getElementById('how-drawer').hidden = true;
  app.classList.add('ask-open');
  esc();
  assert.equal(s.run('__app.selection'), 'broca');
});

/** A DOM element that keeps its attributes, children and listeners: enough to mount uiTabs for real. */
function liveElement(tag = 'div') {
  const attrs = new Map(); const on = {};
  const el = {
    tagName: tag.toUpperCase(), id: '', className: '', dataset: {}, children: [], style: {}, tabIndex: -1, scrollTop: 0,
    textContent: '', _html: '', offsetHeight: 0, scrollWidth: 0, clientWidth: 0, scrollLeft: 0,
    get innerHTML() { return el._html; }, set innerHTML(v) { el._html = v; if (v === '') el.children = []; },
    setAttribute(k, v) { attrs.set(k, String(v)); }, getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null },
    appendChild(c) { el.children.push(c); return c; },
    addEventListener(t, f) { (on[t] = on[t] || []).push(f); }, _fire(t, e) { (on[t] || []).forEach((f) => f(e)); },
    classList: classSet(), focus() { el._focused = true; }, scrollIntoView() {},
  };
  return el;
}

test('uiTabs: a real ARIA tab row; only the panel is redrawn; the box keeps the tallest page\'s height', () => {
  const s = scope();
  const ctx = s.run('globalThis');
  ctx.document.createElement = (t) => liveElement(t);
  const host = liveElement(); const box = liveElement();
  // the box measures as tall as the page showing in the panel
  const heights = { '<p>a</p>': 120, '<p>bbb</p>': 300, '<p>c</p>': 180 };
  Object.defineProperty(box, 'offsetHeight', { get: () => heights[(host.children[1] || {}).innerHTML] || 0 });
  ctx.__host = host; ctx.__box = box;
  s.run(`uiTabs(__host, [{ id: 'a', label: 'A', html: '<p>a</p>' }, { id: 'b', label: 'B', html: () => '<p>bbb</p>' }, { id: 'c', label: 'C', html: '<p>c</p>' }],
    { selected: 'c', label: 'Part', idPrefix: 't', steady: __box })`);
  const [list, panel] = host.children;
  assert.equal(list.getAttribute('role'), 'tablist');
  assert.equal(list.getAttribute('aria-label'), 'Part');
  assert.equal(panel.getAttribute('role'), 'tabpanel');
  assert.equal(panel.getAttribute('aria-live'), 'off', 'inside the live card, a tab switch is not read out as a whole page');
  const bs = list.children;
  assert.deepEqual(bs.map((b) => b.getAttribute('role')), ['tab', 'tab', 'tab']);
  assert.deepEqual(bs.map((b) => b.getAttribute('aria-selected')), ['false', 'false', 'true']);
  assert.deepEqual(bs.map((b) => b.tabIndex), [-1, -1, 0]);
  assert.ok(bs.every((b) => b.getAttribute('aria-controls') === 't-panel'));
  assert.equal(panel.getAttribute('aria-labelledby'), 't-c');
  assert.equal(panel.innerHTML, '<p>c</p>');
  // the tallest page (b) holds the box, whatever tab shows
  assert.equal(box.style.minHeight, '300px');
  // keyboard: Right from the last tab wraps to the first; only the panel is redrawn
  list._fire('keydown', { target: bs[2], key: 'ArrowRight', preventDefault() {} });
  assert.equal(panel.innerHTML, '<p>a</p>');
  assert.deepEqual(bs.map((b) => b.getAttribute('aria-selected')), ['true', 'false', 'false']);
  assert.deepEqual(bs.map((b) => b.tabIndex), [0, -1, -1]);
  assert.ok(bs[0]._focused);
  assert.equal(host.children[1], panel, 'the same panel element');
  assert.equal(box.style.minHeight, '300px');
  // a click on a tab selects it too
  list._fire('click', { target: { closest: () => bs[1] } });
  assert.equal(panel.innerHTML, '<p>bbb</p>');
  assert.equal(panel.getAttribute('aria-labelledby'), 't-b');
});

test('closing a part from the keyboard leaves focus on the opening card, not on the page', () => {
  const s = scope();
  s.run('__app.scene = { glass: 0, anatomy: "atlas", clearHighlights() {}, resetView() {}, highlight() {} };');
  s.card('broca');
  const panel = s.document.getElementById('explain-panel');
  const link = { focused: false, focus() { link.focused = true; } };
  s.document.activeElement = { id: 'explain-close' };
  panel.contains = () => true;
  s.document.querySelector = (sel) => (sel === '#explain-panel .atlas-all-parts' ? link : null);
  s.run('atlasWholeBrain(__app)');
  assert.equal(link.focused, true);
  assert.match(s.card('hippocampus').body, /<p class="atlas-view" aria-live="off" hidden>/, 'the view line is never read out mid-flight');
});

test('switching a part off moves the highlight to it, and a pick from the list turns the brain to it', () => {
  const s = scope();
  // a scene that records what the mode asks of it
  s.run(`var __log = [];
    __app.scene = { glass: 0, anatomy: 'atlas', cut: null,
      clearHighlights() { __log.push('clear'); }, highlight(id) { __log.push('hi:' + id); },
      setLesion(id, on) { __log.push('lesion:' + id + ':' + on); },
      flyTo(id) { __log.push('fly:' + id); }, flyToPose() { __log.push('flyPose'); }, setCut(c) { __log.push('cut:' + c); },
      viewFor() { return null; } };
    atlasSelect('v1', __app); __log.length = 0;`);
  // from the list (or Enter on the list cursor): the old highlight goes, the new part is lit and flown to
  s.run(`atlasToggleLesion('broca', __app, { fly: true })`);
  const fromList = s.run('__log.slice()');
  assert.deepEqual([...fromList], ['lesion:broca:true', 'clear', 'hi:broca', 'fly:broca']);
  assert.equal(s.run('__app.selection'), 'broca');
  assert.match(s.document.getElementById('explain-body').innerHTML, /Switch back on/);
  // a click on the brain itself: the highlight still moves, the brain does not turn
  s.run(`__log.length = 0; atlasToggleLesion('wernicke', __app)`);
  assert.deepEqual([...s.run('__log.slice()')], ['lesion:wernicke:true', 'clear', 'hi:wernicke']);
});

test('a deep part\'s Where page offers one quiet "Show what is around it" link; a surface part has none', () => {
  const s = scope();
  const deep = pages(s, 'hippocampus', '{ deep: true, around: false }');
  // the label says what the button does next; no aria-pressed, which made a reader announce
  // "Hide what is around it, pressed"
  assert.match(deep.html.where, /class="link-btn atlas-around" type="button">Show what is around it</);
  const open = pages(s, 'hippocampus', '{ deep: true, around: true }');
  assert.match(open.html.where, /class="link-btn atlas-around" type="button">Hide what is around it</);
  assert.ok(!/aria-pressed/.test(open.html.where), 'a changing label and aria-pressed contradict each other');
  assert.ok(!/atlas-around/.test(pages(s, 'broca', '{ deep: false }').html.where), 'a surface part has no neighbours to show');
});

test('"Show it again" is not on the card until the chosen part is turned away, then it joins the state line', () => {
  const s = scope();
  const c = s.card('v1');
  assert.ok(!/Show it again/.test(c.body));
  const away = s.card('v1', 'atlasTagAway = true');
  assert.match(away.body, /<div class="atlas-state">.*atlas-show-again[^>]*>Show it again</);
  s.run('atlasTagAway = false');
});

test('"Show it again" follows the name tag: offered only while the view is still and the part turned away', () => {
  const s = scope();
  const next = (state, away) => s.run(`atlasAwayNext(${JSON.stringify(state)}, ${away})`);
  assert.equal(next('away', false), true);
  assert.equal(next('shown', true), false);
  assert.equal(next('hidden', true), false, 'nothing chosen or no room: no offer');
  assert.equal(next('moving', true), true, 'a drag or a flight keeps the offer as it was');
  assert.equal(next('moving', false), false);
  // the card through a turn away and back: still and away -> the link; the flight back (moving) keeps it;
  // in view again -> gone (the in-place repaint itself is checked in the browser)
  for (const [state, want] of [['moving', false], ['away', true], ['moving', true], ['shown', false]]) {
    const c = s.card('v1', `atlasTagAway = atlasAwayNext(${JSON.stringify(state)}, atlasTagAway)`);
    assert.equal(/atlas-show-again/.test(c.body), want, state);
  }
  s.run('atlasTagAway = false');
});

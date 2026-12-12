// modes/atlas.js — browse the 28 regions, read what each one does, and lesion them.
// No top-level side effects; all state lives on `app` or in module-level `let` slots that
// are only written from enter()/exit().

import { explain, setSidePanel, hoverLabel, registerDrawerTab, toast, uiPanelDone, uiPanelHintHtml, setPanelCollapsed, uiNarrow, uiTabs, openDrawer } from '../ui/panels.js';
import { askTogglePanel } from '../ui/ask.js';
import { rtagUpdate, rtagRemove, rtagBox } from '../ui/region-tag.js';
import { llmStoredKey } from '../llm/openrouter.js';
import { PLX_PLAIN_NAMES } from '../data/plasticity-examples.js';
import { REGIONS } from '../data/regions.js';
import { regionRestColor } from '../brain/geometry.js';
import { i18nT, i18nTC, i18nK, i18nTK, i18nLang } from '../lib/i18n.js';
import { i18nRegionName, i18nPlainName, i18nGroup, i18nConn, i18nRegionKeywords } from '../lib/i18n-data.js';

/* ------------------------------------------------------------------ grouping */
// REGIONS[].group is free text ("frontal lobe (language-dominant hemisphere)"), so the
// panel headings are derived from it by an ordered set of substring rules. Order matters:
// "basal ganglia (ventral striatum) / limbic" must land under Basal ganglia, and
// "frontal/temporal (folded cortex)" (the insula) under Frontal.
const ATLAS_GROUP_RULES = [
  [i18nK('Basal ganglia'), ['basal ganglia']],
  [i18nK('White matter'), ['white matter', 'commissure']],
  [i18nK('Brainstem & cerebellum'), ['brainstem', 'cerebellum']],
  [i18nK('Subcortical & limbic'), ['diencephalon', 'limbic/subcortical']],
  [i18nK('Occipital lobe'), ['occipit']],
  [i18nK('Frontal lobe'), ['frontal']],
  [i18nK('Parietal lobe'), ['parietal']],
  [i18nK('Temporal lobe'), ['temporal']],
];
const ATLAS_GROUP_ORDER = [
  'Frontal lobe', 'Parietal lobe', 'Temporal lobe', 'Occipital lobe',
  'Subcortical & limbic', 'Basal ganglia', 'Brainstem & cerebellum', 'White matter',
];

export function atlasGroupOf(region) {
  const g = String(region.group || '').toLowerCase();
  for (const [label, needles] of ATLAS_GROUP_RULES) {
    for (const n of needles) if (g.includes(n)) return label;
  }
  return i18nK('Other');
}

/* ------------------------------------------------------ text helpers / matching */

function atlasEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
/** Everyday name first ("Memory hub"); the science name stays one line below it. */
function atlasPlain(r) { return (r && i18nPlainName(r.id, PLX_PLAIN_NAMES[r.id])) || atlasShortName(r ? i18nRegionName(r) : ''); }

function atlasCss(hex) { return '#' + (hex >>> 0).toString(16).padStart(6, '0'); }
function atlasNorm(s) { return atlasFold(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
/** In Turkish, letters are folded to ASCII first ("hafıza" -> "hafiza", "İşitme" -> "isitme") so they survive atlasNorm. */
function atlasFold(s) {
  const t = String(s || '');
  if (i18nLang() !== 'tr') return t;
  return t.replace(/İ/g, 'I').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Every string that should resolve to this region ("V4", "ffa", "posterior parietal cortex"). */
function atlasKeys(r) {
  const keys = new Set();
  keys.add(atlasNorm(r.id));
  keys.add(atlasNorm(r.name));
  keys.add(atlasNorm(r.name.replace(/\s*\([^)]*\)\s*/g, ' ')));
  const parens = r.name.match(/\(([^)]*)\)/g) || [];
  for (const p of parens) for (const part of p.slice(1, -1).split(/[\/,+]/)) {
    const k = atlasNorm(part); if (k) keys.add(k);
  }
  keys.delete('');
  return [...keys];
}

/** Longest name that fits the list row before it gets ellipsised. */
const ATLAS_NAME_MAX = 34;

/**
 * A list label for a name too long to survive the row, tried in this order:
 *   1. a trailing parenthesised abbreviation that is itself two-part
 *      ("Ventromedial Prefrontal Cortex / Orbitofrontal Cortex (vmPFC/OFC)" -> "vmPFC / OFC"),
 *      because that is the compact way to say a two-part name;
 *   2. the name with its trailing parenthetical stripped, if that now fits
 *      ("Dorsolateral Prefrontal Cortex (dlPFC)" -> "Dorsolateral Prefrontal Cortex") —
 *      a single abbreviation on its own says less than the words it stands for;
 *   3. whatever comes before " / ".
 * The FULL name always stays reachable: it is the row's title attribute, the row's
 * screen-reader text, and the heading of the Explain card.
 */
export function atlasShortName(name) {
  const s = String(name == null ? '' : name).trim();
  if (s.length <= ATLAS_NAME_MAX) return s;
  const paren = s.match(/\(([^()]+)\)\s*$/);
  if (paren && /[\/,+]/.test(paren[1])) {
    const abbr = paren[1].trim().replace(/\s*\/\s*/g, ' / ');
    if (abbr && abbr.length < s.length) return abbr;
  }
  if (paren) {
    const stripped = s.slice(0, s.length - paren[0].length).trim();
    if (stripped && stripped.length <= ATLAS_NAME_MAX) return stripped;
  }
  const head = s.split(' / ')[0].trim();
  if (head && head.length < s.length) return head;
  return s;
}

/**
 * Resolve a free-text connection label ("Thalamus (LGN)", "FFA/fusiform gyrus") to a
 * region id, or null when nothing matches well enough.
 */
export function atlasMatchRegion(text) {
  const base = atlasNorm(String(text).replace(/\s*\([^)]*\)\s*/g, ' '));
  if (!base) return null;
  let exact = null, contained = null;
  for (const r of REGIONS) {
    for (const k of atlasKeys(r)) {
      if (k === base) { exact = r.id; break; }
      if (!contained) {
        const asWord = new RegExp('(^| )' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '( |$)');
        if (k.length >= 2 && asWord.test(base)) contained = r.id;
        else if (base.length >= 4 && k.includes(base)) contained = r.id;
      }
    }
    if (exact) break;
  }
  return exact || contained;
}

/* -------------------------------------------------------------- module state */

let atlasBody = null;
let atlasListEl = null;
let atlasSearchEl = null;
let atlasLesionBtn = null;
let atlasLesionBar = null;
let atlasVisible = [];        // ordered region ids currently shown in the list
let atlasCursor = -1;         // keyboard cursor into atlasVisible
let atlasLesionMode = false;
let atlasChipHandler = null;
let atlasHovered = null;      // region id currently under the cursor (3D hover highlight)
let atlasOpen = false;        // "Tell me more" is open; kept from part to part, reset by the ✕
let atlasTab = null;          // the last tab chosen behind "Tell me more"; reset by the ✕
let atlasViewShown = null;    // the view line last written into the card (null: redraw it)
let atlasAround = false;      // "Show what is around it": a deep part's neighbours shown again; reset per part
let atlasTagAway = false;     // the chosen part is turned away (the card offers "Show it again")

/* ------------------------------------------------------------------ rendering */

function atlasRenderList(app, query) {
  const q = atlasNorm(query || '');
  const matches = REGIONS.filter((r) => {
    if (!q) return true;
    const parts = [r.name, PLX_PLAIN_NAMES[r.id] || '', r.id, r.group, r.one_liner, r.plain || '', (r.functions || []).join(' ')];
    // in Turkish the Turkish names, group and search words join the English ones (both languages find a part)
    if (i18nLang() === 'tr') parts.push(i18nRegionName(r), i18nPlainName(r.id, ''), i18nGroup(r.group), i18nRegionKeywords(r.id));
    const hay = atlasNorm(parts.join(' '));
    return hay.includes(q);
  });
  const byGroup = new Map();
  for (const r of matches) {
    const g = atlasGroupOf(r);
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g).push(r);
  }
  const order = ATLAS_GROUP_ORDER.filter((g) => byGroup.has(g))
    .concat([...byGroup.keys()].filter((g) => !ATLAS_GROUP_ORDER.includes(g)));

  atlasVisible = [];
  let html = '';
  for (const g of order) {
    html += `<h3>${atlasEsc(i18nTK(g))}</h3><div class="list">`;
    for (const r of byGroup.get(g)) {
      atlasVisible.push(r.id);
      const les = app.lesions.has(r.id);
      const plain = atlasPlain(r);
      const hit = atlasSciHit(r, query);
      // One name per row: the everyday one. Screen readers also get the full textbook name, and a search
      // that found the row only by its textbook name shows that name as a small grey second line.
      html += `<div class="list-item${app.selection === r.id ? ' active' : ''}${les ? ' atlas-lesioned' : ''}"`
        + ` data-region="${atlasEsc(r.id)}" style="--dot:${atlasCss(regionRestColor(r.id))}">`
        + `<span class="dot"></span><span class="atlas-names"><span class="atlas-name">${atlasEsc(plain)}</span>`
        + (hit ? `<span class="atlas-hit" aria-hidden="true">${atlasEsc(hit)}</span>` : '') + '</span>'
        + `<span class="atlas-full">, ${atlasEsc(i18nRegionName(r))}</span>`
        + (les ? `<span class="atlas-flag">${i18nT('off')}</span>` : '') + '</div>';
    }
    html += '</div>';
  }
  if (!matches.length) html = `<p class="muted">${i18nT('No region matches that.')}</p>`;
  atlasListEl.innerHTML = html;
  if (atlasCursor >= atlasVisible.length) atlasCursor = atlasVisible.length - 1;
  atlasPaintCursor();
}

/**
 * The textbook name to show under a list row when the search matched it only there ("broca" finds
 * Speech area through "Broca's Area"); '' when the everyday name matched, or the match was elsewhere.
 */
export function atlasSciHit(r, query) {
  const q = atlasNorm(query || '');
  if (!q) return '';
  const tr = i18nLang() === 'tr';
  const plain = atlasNorm([PLX_PLAIN_NAMES[r.id] || '', tr ? i18nPlainName(r.id, '') : ''].join(' '));
  if (plain.includes(q)) return '';
  const sci = atlasNorm([r.name, tr ? i18nRegionName(r) : ''].join(' '));
  return sci.includes(q) ? i18nRegionName(r) : '';
}

function atlasPaintCursor() {
  if (!atlasListEl) return;
  atlasListEl.querySelectorAll('.list-item').forEach((el) => el.classList.remove('atlas-cursor'));
  const id = atlasVisible[atlasCursor];
  if (!id) return;
  const el = atlasListEl.querySelector(`.list-item[data-region="${id}"]`);
  if (el) { el.classList.add('atlas-cursor'); el.scrollIntoView({ block: 'nearest' }); }
}

function atlasSyncActive(app) {
  if (!atlasListEl) return;
  atlasListEl.querySelectorAll('.list-item').forEach((el) => {
    const id = el.dataset.region;
    el.classList.toggle('active', id === app.selection);
    const les = app.lesions.has(id);
    el.classList.toggle('atlas-lesioned', les);
    let flag = el.querySelector('.atlas-flag');
    if (les && !flag) { flag = document.createElement('span'); flag.className = 'atlas-flag'; flag.textContent = i18nT('off'); el.appendChild(flag); }
    if (!les && flag) flag.remove();
  });
}

/* ------------------------------------------------------------- explain cards */

/**
 * "Works with": the connected parts by their everyday names. A chip selects that part; its science phrase
 * is the chip's tooltip and part of its accessible name. A connection that is not one of the 28 stays a
 * dashed chip with the science text.
 */
function atlasWorksWith(r) {
  const seen = new Set();
  const chips = [];
  for (const c of r.key_connections || []) {
    const id = atlasMatchRegion(c);
    const sci = i18nConn(c);
    const o = id && id !== r.id ? REGIONS.find((x) => x.id === id) : null;
    if (o) {
      if (seen.has(id)) continue;
      seen.add(id);
      const name = atlasPlain(o);
      chips.push(`<button class="atlas-chip" type="button" data-region="${atlasEsc(id)}" title="${atlasEsc(sci)}" aria-label="${atlasEsc(name + ', ' + sci)}">${atlasEsc(name)}</button>`);
    } else chips.push(`<span class="atlas-chip is-plain">${atlasEsc(sci)}</span>`);
  }
  if (!chips.length) return '';
  return `<h4 class="atlas-h">${i18nT('Works with')}</h4><div class="atlas-chips">${chips.join('')}</div>`;
}

/* Where a part is, in one plain sentence: shared strings by list group (no per-region prose), with an
   override where the group says too little. */
const ATLAS_PLACE_BY_ID = {
  insula: i18nK('Hidden inside a deep fold at the side of the brain.'),
  cerebellum: i18nK('Under the back of the brain.'),
};
const ATLAS_PLACE_BY_GROUP = {
  'Frontal lobe': i18nK('In the frontal lobe, at the front of the brain.'),
  'Parietal lobe': i18nK('In the parietal lobe, at the top of the brain towards the back.'),
  'Temporal lobe': i18nK('In the temporal lobe, at the side of the brain near the ear.'),
  'Occipital lobe': i18nK('In the occipital lobe, at the very back of the brain.'),
  'Subcortical & limbic': i18nK('Deep inside the brain, under the outer layer.'),
  'Basal ganglia': i18nK('Deep inside the brain, near the middle.'),
  'Brainstem & cerebellum': i18nK('In the brainstem, the stalk that joins the brain to the spinal cord.'),
  'White matter': i18nK('Deep in the middle, joining the left and right halves.'),
};
export function atlasPlaceText(r) {
  const key = ATLAS_PLACE_BY_ID[r.id] || ATLAS_PLACE_BY_GROUP[atlasGroupOf(r)];
  if (!key) return '';
  const t = i18nTK(key);
  return /language-dominant/.test(String(r.group || '')) ? t + ' ' + i18nT('Usually only on the left side.') : t;
}

/**
 * The four short pages behind "Tell me more": Where, If it stops, Science words, How we know.
 * ctx: {view: {cut, glass}, lesioned, keyed (an AI key is saved), anatomy}. A page with nothing to show
 * is left out; How we know always exists (it carries the honesty line). Pure: node-tested.
 */
export function atlasSections(r, ctx = {}) {
  const out = [];
  const view = atlasViewLine(ctx.view);
  const place = atlasPlaceText(r);
  out.push({ id: 'where', label: i18nT('Where'), html: [
    place ? `<p>${atlasEsc(place)}</p>` : '',
    // always there (hidden when empty), so the line can be filled in once the camera has landed
    `<p class="atlas-view" aria-live="off"${view ? '' : ' hidden'}>${atlasEsc(view)}</p>`,
    // a deep part is shown alone; this quiet link brings the parts round it back (and hides them again)
    ctx.deep ? `<p class="atlas-tab-act"><button class="link-btn atlas-around" type="button">${ctx.around ? i18nT('Hide what is around it') : i18nT('Show what is around it')}</button></p>` : '',
    atlasWorksWith(r),
  ].join('') });
  if (r.lesion_plain && ctx.lesioned) {
    // switched off, the card's head already says what breaks, says the honest line and has "Switch back on":
    // this page only goes on from there, so nothing on the open card is said twice
    out.push({ id: 'stops', label: i18nT('If it stops'), html:
      `<p>${i18nT('Damage crosses region boundaries, cuts passing fibres, and the rest of the network reorganises over months. So read this as "what tends to break", not "what will happen".')}</p>` });
  } else if (r.lesion_plain) {
    out.push({ id: 'stops', label: i18nT('If it stops'), html: [
      `<p>${atlasEsc(r.lesion_plain)}</p>`,
      `<p class="atlas-tab-act"><button class="text-btn atlas-lesion-toggle" type="button" data-region="${atlasEsc(r.id)}">${i18nT('Switch it off and see')}</button></p>`,
      `<p class="muted">${i18nT('Real injuries are never this clean.')}</p>`,
    ].join('') });
  }
  const fns = (r.functions || []).map((f) => `<li>${atlasEsc(f)}</li>`).join('');
  const kv = (r.approx_location ? `<dt>${i18nT('Location')}</dt><dd>${atlasEsc(r.approx_location)}</dd>` : '')
    + (r.lesion_effects ? `<dt>${i18nT('If damaged')}</dt><dd>${atlasEsc(r.lesion_effects)}</dd>` : '');
  if (r.one_liner || fns || kv) {
    out.push({ id: 'science', label: i18nTC('atlas tab', 'Science words'), html: [
      r.one_liner ? `<p>${atlasEsc(r.one_liner)}</p>` : '',
      fns ? `<ul>${fns}</ul>` : '',
      kv ? `<dl class="kv atlas-kv">${kv}</dl>` : '',
    ].join('') });
  }
  out.push({ id: 'know', label: i18nTC('atlas tab', 'How we know'), html: [
    // a part with no famous case still gets a plain answer, so the tab never promises evidence and shows none
    r.famous_case_or_evidence ? `<p>${atlasEsc(r.famous_case_or_evidence)}</p>`
      : `<p>${i18nT('No single famous case here. What we know comes mostly from brain scans, from people with damage or illness here, and from studies in animals.')}</p>`,
    `<p class="muted">${i18nT('Simplified: real jobs are shared across many parts, and the coloured borders are approximate.')}</p>`,
    atlasDrawingNote(r, ctx.anatomy),
    `<p class="atlas-tab-act"><button class="link-btn atlas-about" type="button">${i18nT('About this model')}</button>`
      + (ctx.keyed ? `<button class="text-btn atlas-ask" type="button">${i18nT('Ask AI about this')}</button>` : '') + '</p>',
  ].join('') });
  return out;
}

/** True when an AI key is saved (the Ask button shows only then). */
function atlasKeyed() {
  try { return typeof llmStoredKey === 'function' && !!llmStoredKey(); } catch (err) { return false; }
}
function atlasCtx(r, app) {
  const sc = app && app.scene;
  return { view: atlasViewState(app), lesioned: !!(app && app.lesions && app.lesions.has(r.id)), keyed: atlasKeyed(), anatomy: sc && sc.anatomy,
    deep: !!(sc && sc.isDeep && sc.isDeep(r.id)), around: atlasAround };
}

/** Draw the tabs into the open card. Each page is built when it is shown, so it reads the scene as it is then. */
function atlasMountTabs(r, app, focus) {
  const host = document.getElementById('atlas-more');
  if (!host) return;
  const ids = atlasSections(r, atlasCtx(r, app)).map((x) => ({ id: x.id, label: x.label }));
  const sections = ids.map((x) => ({ ...x, html: () => (atlasSections(r, atlasCtx(r, app)).find((y) => y.id === x.id) || {}).html || '' }));
  uiTabs(host, sections, {
    selected: atlasTab || 'where', label: atlasPlain(r), idPrefix: 'atlas-tab', focus, steady: document.getElementById('explain-panel'),
    onSelect: (id) => { atlasTab = id; atlasViewShown = null; },
  });
}

/** Glass above this counts as "see-through" for the view line. */
const ATLAS_GLASS_SHOWN = 0.5;

/**
 * The one muted line that says why the brain looks the way it does: cut open, or see-through.
 * Chosen from what the scene is doing ({cut, glass}), never from region data; '' for a plain view.
 */
export function atlasViewLine(view) {
  const v = view || {};
  if (v.cut) return i18nT('Cut down the middle to show the inner wall.');
  if (typeof v.glass === 'number' && v.glass >= ATLAS_GLASS_SHOWN) return i18nT('The outer layer is see-through so you can look inside.');
  return '';
}
/** What the scene is doing now. `cut` exists only on scenes that can cut the brain open. */
function atlasViewState(app) {
  const sc = app && app.scene;
  return { cut: !!(sc && sc.cut), glass: sc && typeof sc.glass === 'number' ? sc.glass : 0 };
}
function atlasViewLineHtml(app) {
  const line = atlasViewLine(atlasViewState(app));
  // changed in place as the camera lands: never read out mid-flight on top of the card
  return `<p class="atlas-view" aria-live="off"${line ? '' : ' hidden'}>${atlasEsc(line)}</p>`;
}
/**
 * Keep the view line true to the scene. Called every frame: the shell turns to glass (or back) as the
 * camera lands, so the line follows what the scene ends up doing; the DOM is touched only on a change.
 */
function atlasPaintView(app) {
  if (!app || !app.selection) return;
  const line = atlasViewLine(atlasViewState(app));
  if (line === atlasViewShown) return;
  atlasViewShown = line;
  const body = document.getElementById('explain-body');
  if (!body) return;
  body.querySelectorAll('.atlas-view').forEach((el) => { el.textContent = line; el.hidden = !line; });
}

/** The one expand control: "Tell me more", which turns into "Show less" in place. */
function atlasMoreBtn(open, quiet) {
  return `<button class="${quiet ? 'link-btn atlas-more-quiet' : 'text-btn'} atlas-more-btn" type="button" aria-expanded="${open ? 'true' : 'false'}"${open ? ' aria-controls="atlas-more"' : ''}>`
    + `<span>${open ? i18nT('Show less') : i18nT('Tell me more')}</span>`
    + '<svg class="atlas-chev" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg></button>';
}

/**
 * The state the reader created (switching off is on, N parts off), under a hairline, only while it applies;
 * and "Show it again" while the chosen part is turned out of view (filled in by lateUpdate).
 */
function atlasStateHtml(app) {
  const lines = atlasLesionLine(app);
  const again = atlasTagAway ? atlasAgainHtml() : '';
  return lines || again ? `<div class="atlas-state">${lines}${again}</div>` : '';
}
function atlasAgainHtml() {
  return `<p class="atlas-lesion-line atlas-again"><button class="link-btn atlas-show-again" type="button">${i18nT('Show it again')}</button></p>`;
}
/**
 * Whether the card offers "Show it again", from the name tag's state this frame (rtagUpdate) and the
 * offer as it stands: only a still view with the chosen part turned out of it ('away': neither copy is
 * seen, solid or through the glass) offers it; while the camera moves the offer stays as it was, so it
 * does not flicker during a drag or a flight; 'shown' and 'hidden' (nothing chosen, no room) withdraw it.
 * Pure: node-tested.
 */
export function atlasAwayNext(state, away) {
  if (state === 'moving') return !!away;
  return state === 'away';
}
/** Add or remove "Show it again" in place, without redrawing the card (focus and tabs stay put). */
function atlasPaintAway(away) {
  if (away === atlasTagAway) return;
  atlasTagAway = away;
  const body = document.getElementById('explain-body');
  if (!body || !body.querySelector) return;
  const p = body.querySelector('.atlas-again');
  if (!away) {
    if (!p) return;
    const box = p.parentElement;
    p.remove();
    if (box && box.classList.contains('atlas-state') && !box.children.length) box.remove();
    return;
  }
  if (p) return;
  let box = body.querySelector('.atlas-state');
  if (!box) { box = document.createElement('div'); box.className = 'atlas-state'; body.appendChild(box); }
  box.insertAdjacentHTML('beforeend', atlasAgainHtml());
}

/** True when keyboard focus is inside the card, so a redraw can put it back on the same control. */
function atlasCardHasFocus() {
  const p = document.getElementById('explain-panel');
  return !!(p && typeof document !== 'undefined' && document.activeElement && p.contains && p.contains(document.activeElement));
}
function atlasFocusCard(sel) {
  const el = document.querySelector('#explain-panel ' + sel);
  if (el && typeof el.focus === 'function') { try { el.focus({ preventScroll: true }); } catch (err) { /* old browser */ } }
}

/** "Tell me more" / "Show less": the open state is remembered across parts until the ✕ resets it. */
function atlasToggleMore(app) {
  atlasOpen = !atlasOpen;
  // from a switched-off part, "Tell me more" opens on what breaks
  if (atlasOpen && app.selection && app.lesions.has(app.selection)) atlasTab = 'stops';
  atlasRefreshCard(app);
  // opening puts focus on the chosen tab; closing back on the button
  atlasFocusCard(atlasOpen ? '[role="tab"][aria-selected="true"]' : '.atlas-more-btn');
}

/**
 * What every region card shares: the everyday name as the title, the textbook name read after it by
 * screen readers only, no kicker line, and the round close button (Escape too) back to the whole brain.
 */
function atlasCardShell(r, app) {
  return { title: atlasPlain(r), titleSr: ', ' + i18nRegionName(r), kicker: '', onClose: () => atlasWholeBrain(app), card: 'region' };
}

/**
 * A region's card, first look: the everyday name, the one plain sentence, the view line when the brain is
 * cut or see-through, "Tell me more", and the reader's own state line. Everything else waits behind the button.
 */
function atlasRegionCard(r, app) {
  atlasViewShown = null;
  const refocus = atlasCardHasFocus();
  const open = atlasOpen;
  const html = [
    open ? `<p class="atlas-sub" aria-hidden="true">${atlasEsc(i18nRegionName(r))}</p>` : '',
    `<p class="atlas-lede">${atlasEsc(r.plain || r.one_liner || '')}</p>`,
    open ? '' : atlasViewLineHtml(app),
    `<div class="explain-actions atlas-actions">${atlasMoreBtn(open)}</div>`,
    open ? '<div id="atlas-more" class="atlas-tabs"></div>' : '',
    atlasStateHtml(app),
  ].join('');
  explain({
    ...atlasCardShell(r, app),
    card: open ? 'region-open' : 'region',
    html,
  });
  if (open) atlasMountTabs(r, app, refocus);
  else if (refocus) atlasFocusCard('.atlas-more-btn');
}

/**
 * A switched-off part has the same shape: its name with a "Switched off" badge by the ✕, what tends to
 * break in plain words, one honest muted line, "Switch back on" and the quiet "Tell me more".
 */
function atlasLesionCard(r, app) {
  atlasViewShown = null;
  const refocus = atlasCardHasFocus();
  const open = atlasOpen;
  const html = [
    open ? `<p class="atlas-sub" aria-hidden="true">${atlasEsc(i18nRegionName(r))}</p>` : '',
    `<p class="atlas-lede">${atlasEsc(r.lesion_plain || r.lesion_effects || i18nT('No lesion description available.'))}</p>`,
    `<p class="atlas-quiet">${i18nT('Real injuries are never this clean.')}</p>`,
    '<div class="explain-actions atlas-actions">'
      + `<button class="text-btn primary atlas-lesion-toggle" type="button" data-region="${atlasEsc(r.id)}">${i18nT('Switch back on')}</button>`
      + atlasMoreBtn(open, true) + '</div>',
    open ? '<div id="atlas-more" class="atlas-tabs"></div>' : '',
    atlasStateHtml(app),
  ].join('');
  explain({
    ...atlasCardShell(r, app),
    card: open ? 'region-open' : 'region',
    html,
    badge: i18nT('Switched off'),
    badgeClass: 'danger atlas-off-badge',
  });
  if (open) atlasMountTabs(r, app, refocus);
  else if (refocus) atlasFocusCard('.atlas-lesion-toggle');
}

/** True when the brain on screen is the atlas-derived mesh, not the procedural fallback. */
function atlasIsRealShape(app) { return !!(app && app.scene && app.scene.anatomy === 'atlas'); }

// What is approximate about one region's drawing, in the card's "How we know". The wording
// follows the brain on screen: the atlas mesh and the procedural fallback differ.
const ATLAS_APPROX_NOTES = {
  v4: i18nK('V4 has no border of its own in the atlas, so it is shown as an approximate patch (the whole fusiform gyrus at the back of the brain).'),
  mt_v5: i18nK('MT/V5 has no border of its own in the atlas, so it is shown as an approximate round patch at its usual position.'),
  ffa: i18nK('The face area has no border of its own in the atlas, so it is shown as an approximate round patch at its usual position.'),
  locus_coeruleus: i18nK('The locus coeruleus is a thin strip, about as long as a fingernail but only a couple of millimetres wide, and neither atlas labels it, so it is a thickened marker placed by hand in the brainstem.'),
};
function atlasDrawingNote(r, anatomy) {
  if (anatomy === 'atlas') {
    if (r.id === 'insula') return `<p class="muted">${i18nT('Where it is: the insula is buried inside a deep fold at the side of the brain (the lateral sulcus), hidden by the lobes around it. That is why the outer layer turns see-through to show it.')}</p>`;
    return ATLAS_APPROX_NOTES[r.id] ? `<p class="muted">${i18nT('Drawing note: {note}', { note: i18nTK(ATLAS_APPROX_NOTES[r.id]) })}</p>` : '';
  }
  return r.id === 'insula'
    ? `<p class="muted">${i18nT('Drawing note: the insula is shown here as a small exposed patch. In a real brain it is completely buried inside the lateral sulcus, hidden by the frontal, parietal and temporal opercula.')}</p>`
    : '';
}

function atlasIntroCard(app) {
  // One sentence, the coloured patches as the thing to do, and one quiet link to the full list.
  explain({
    title: i18nT('Explore the brain'),
    html: [
      `<p class="pw-lede">${i18nT('Each colour marks a part. Tap one to see what it helps with.')}</p>`,
      `<p class="muted atlas-how">${i18nT('Drag to turn it<span class="only-wide">, scroll to zoom</span>')}</p>`,
      '<div class="atlas-tools">',
      `<button class="link-btn atlas-all-parts" type="button" data-open-panel>${i18nT('See all {n} parts', { n: REGIONS.length })}</button>`,
      atlasLesionMode ? '' : `<button class="link-btn atlas-lesion-mode-on" type="button" aria-keyshortcuts="L" title="${i18nT('Click a region to see what breaks (L)')}">${i18nT('Switch off regions')}</button>`,
      '</div>',
      uiPanelHintHtml('atlas'),
      atlasLesionLine(app),
      `<details class="more"><summary>${i18nT('More: about this model')}</summary>`,
      `<p>${i18nT('Twenty-eight regions: thirteen patches painted onto the outer layer (cortex), fifteen deeper structures modelled as their own shapes underneath. The eye button in the corner makes the outer layer see-through.')}</p>`,
      atlasIsRealShape(app)
        ? `<p class="muted">${i18nT('The shape comes from open brain atlases: 3D maps that scientists made from scans of real human brains. The coloured areas are simplified teaching regions, not exact borders. Three of them (V4, MT/V5 and the face area) are approximate patches, and the locus coeruleus is a thickened marker placed by hand, because the real one is too thin to see at this size. The colours are chosen so the parts stay easy to tell apart, not because brains look like that.')}</p>`
        : `<p class="muted">${i18nT('This is the simple fallback brain, drawn by code: parts sit in roughly the right places, but nothing was measured from a real brain. Colours are chosen so the structures stay distinguishable, not because brains look like that.')}</p>`,
      '</details>',
    ].join(''),
  });
}

/**
 * State the reader created stays on the card with its undo, whatever is folded: while any part is
 * switched off, every Atlas card says how many and offers to switch them all back on.
 */
function atlasLesionLine(app) {
  const n = app && app.lesions ? app.lesions.size : 0;
  // switching off is a mode the reader turned on (L or the panel toggle): it is named here with its
  // undo, because the panel toggle that shows it may be folded away
  const mode = atlasLesionMode
    ? `<p class="atlas-lesion-line">${i18nT('Switching off is on: tap a part to see what breaks')} · <button class="link-btn atlas-lesion-mode-off" type="button">${i18nT('Turn it off')}</button></p>`
    : '';
  if (!n) return mode;
  return mode + `<p class="atlas-lesion-line">${i18nT('{n} switched off', { n })} · <button class="link-btn atlas-lesion-all" type="button">${i18nT('Switch all back on')}</button></p>`;
}

/** Redraw whichever card is showing, so a change of mode or count is on it at once. */
function atlasRefreshCard(app) {
  const r = app.selection && REGIONS.find((x) => x.id === app.selection);
  if (!r) atlasIntroCard(app);
  else if (app.lesions.has(r.id)) atlasLesionCard(r, app);
  else atlasRegionCard(r, app);
}

/** True while the side panel (the list, the search box, the switch-off toggle) is out of sight. */
function atlasPanelFolded() {
  const p = document.getElementById('side-panel');
  return !!(p && p.classList && p.classList.contains('collapsed'));
}

/** Switch every part back on (the card line and the panel bar share this), then redraw the card. */
function atlasResetLesions(app) {
  app.lesions.clear();
  app.scene.clearLesions();
  atlasSyncActive(app);
  atlasUpdateLesionChrome(app);
  const r = app.selection && REGIONS.find((x) => x.id === app.selection);
  if (r) atlasRegionCard(r, app); else atlasIntroCard(app);
  toast(i18nT('All regions switched back on'));
}

/* ------------------------------------------------------------------ selection */

/** "Show what is around it" / "Hide what is around it" for a deep part: the neighbours come back as quiet ghosts. */
function atlasToggleAround(app) {
  atlasAround = !atlasAround;
  if (app.scene.setFocusStyle) app.scene.setFocusStyle(atlasAround ? 'context' : 'only');
  const b = document.querySelector('#explain-body .atlas-around');
  if (b) { b.textContent = atlasAround ? i18nT('Hide what is around it') : i18nT('Show what is around it'); }
}

/** Back to the opening card: nothing chosen, every part coloured again, the home view. Switched-off parts stay off. */
function atlasWholeBrain(app) {
  const refocus = atlasCardHasFocus();   // the ✕ or a tab had focus, and is about to go
  app.selection = null;
  atlasOpen = false;
  atlasTab = null;
  atlasAround = false;
  atlasTagAway = false;
  if (app.scene.setFocusStyle) app.scene.setFocusStyle('only');
  app.scene.clearHighlights();
  atlasHovered = null;
  app.scene.resetView({ ifMoved: true });
  hoverLabel(null);
  atlasSyncActive(app);
  atlasIntroCard(app);
  // a keyboard reader is not dropped at the top of the page: focus goes to the opening card's link
  if (refocus) atlasFocusCard('.atlas-all-parts');
}

/** Camera distance for a deep part: about the home distance, so the outline of the whole brain shows where it sits. */
const ATLAS_DEEP_DISTANCE = 4.2;

/** Turn the camera to the part: the view that shows it (V1 at the back, the ACC on the cut), or a flight to it. */
function atlasFly(id, app, again) {
  // a part hidden from the usual angles (V1 at the back, FFA and V4 underneath) gets the view that shows it on the solid brain
  const view = app.scene.viewFor ? app.scene.viewFor([id], { distance: 3.5, focus: 0.8 }) : null;
  if (view) { app.scene.flyToPose(view.pos, view.target, { duration: 0.85, fit: true }); if (app.scene.setCut) app.scene.setCut(view.cut || null); }
  // a deep part is seen from further back, so the whole see-through brain round it stays in the picture
  // "Show it again" aims as from the home view, since the reader turned the part away from the current one
  else app.scene.flyTo(id, { distance: app.scene.isDeep && app.scene.isDeep(id) ? ATLAS_DEEP_DISTANCE : 3.5, duration: 0.85, fromHome: !!again });
  hoverLabel(null);   // the name under the pointer goes stale as the view moves
}

function atlasSelect(id, app, { fly = true } = {}) {
  const r = REGIONS.find((x) => x.id === id);
  if (!r) return;
  if (id !== app.selection) {
    // a new part starts alone again (a deep part's neighbours hidden), and is in view until shown otherwise
    atlasAround = false;
    atlasTagAway = false;
    if (app.scene.setFocusStyle) app.scene.setFocusStyle('only');
  }
  app.selection = id;
  app.scene.clearHighlights();   // also wipes the hover glow, so forget it
  atlasHovered = null;
  app.scene.highlight(id, 1, AtlasMode.accent);
  if (fly) atlasFly(id, app);
  if (app.lesions.has(id)) atlasLesionCard(r, app); else atlasRegionCard(r, app);
  atlasSyncActive(app);
  const i = atlasVisible.indexOf(id);
  if (i >= 0) { atlasCursor = i; atlasPaintCursor(); }
}

function atlasToggleLesion(id, app, { fly = false } = {}) {
  const r = REGIONS.find((x) => x.id === id);
  if (!r) return;
  if (app.lesions.has(id)) {
    app.lesions.delete(id);
    app.scene.setLesion(id, false);
    toast(i18nT('{name} switched back on', { name: atlasPlain(r) }));
  } else {
    app.lesions.add(id);
    app.scene.setLesion(id, true);
  }
  // The brain follows the card: the highlight leaves the part chosen before, and a part picked from the
  // list (which may be on the far side) is turned into view. A click on the brain itself does not move it.
  atlasSelect(id, app, { fly });
  atlasUpdateLesionChrome(app);
}

function atlasUpdateLesionChrome(app) {
  if (atlasLesionBtn) {
    atlasLesionBtn.textContent = atlasLesionMode ? i18nT('On') : i18nT('Off');
    atlasLesionBtn.setAttribute('aria-pressed', atlasLesionMode ? 'true' : 'false');
    atlasLesionBtn.classList.toggle('active', atlasLesionMode);
  }
  if (atlasLesionBar) {
    atlasLesionBar.hidden = app.lesions.size === 0;
    const c = atlasLesionBar.querySelector('.atlas-lesion-count');
    if (c) c.textContent = i18nT('{n} switched off', { n: app.lesions.size });
  }
  if (atlasBody) atlasBody.classList.toggle('atlas-lesion-on', atlasLesionMode);
}

function atlasSetLesionMode(on, app) {
  atlasLesionMode = !!on;
  atlasUpdateLesionChrome(app);
  toast(atlasLesionMode ? i18nT('Switching off is on: click a region to see what breaks') : i18nT('Switching off is off'));
  if (app && app.mode && app.mode.id === 'atlas') atlasRefreshCard(app);
}

/* ----------------------------------------------------------------- the mode */

export const AtlasMode = {
  id: 'atlas',
  label: 'Atlas',
  accent: 0xf2a93b,

  enter(app) {
    atlasRegisterRenderingTab(app.scene && app.scene.anatomy, app.scene?.brain?.surface);
    atlasBody = setSidePanel([
      '<div class="panel-title">Atlas</div>',
      `<input class="search atlas-search" type="search" placeholder="${atlasEsc(i18nT('Search, e.g. memory, faces, movement'))}" aria-label="${atlasEsc(i18nT('Search regions'))}" autocomplete="off" spellcheck="false">`,
      '<div class="toggle-row atlas-toggle">',
      `  <span><span class="atlas-toggle-label">${i18nT('Switch off regions')}</span><span class="muted atlas-toggle-sub">${i18nT('Click a region to see what breaks (L)')}</span></span>`,
      `  <button class="text-btn atlas-lesion-btn" type="button" aria-pressed="false">${i18nT('Off')}</button>`,
      '</div>',
      `<div class="atlas-lesion-bar" hidden><span class="atlas-lesion-count">${i18nT('{n} switched off', { n: 0 })}</span>`,
      `  <button class="text-btn atlas-lesion-reset" type="button">${i18nT('Switch all back on')}</button></div>`,
      '<div class="atlas-list"></div>',
    ].join(''));

    atlasListEl = atlasBody.querySelector('.atlas-list');
    atlasSearchEl = atlasBody.querySelector('.atlas-search');
    atlasLesionBtn = atlasBody.querySelector('.atlas-lesion-btn');
    atlasLesionBar = atlasBody.querySelector('.atlas-lesion-bar');

    atlasSearchEl.addEventListener('input', () => { atlasCursor = -1; atlasRenderList(app, atlasSearchEl.value); });
    // Escape in the search field: first clear it, then (on a phone, where the list is a drawer) close the list
    atlasSearchEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (atlasSearchEl.value) { atlasSearchEl.value = ''; atlasCursor = -1; atlasRenderList(app, ''); return; }
      uiPanelDone();   // phones only; focus goes back to the list button
    });
    atlasLesionBtn.addEventListener('click', () => atlasSetLesionMode(!atlasLesionMode, app));
    atlasBody.querySelector('.atlas-lesion-reset').addEventListener('click', () => atlasResetLesions(app));
    atlasListEl.addEventListener('click', (e) => {
      const el = e.target.closest('.list-item');
      if (!el) return;
      const id = el.dataset.region;
      if (atlasLesionMode) atlasToggleLesion(id, app, { fly: true }); else { uiPanelDone(); atlasSelect(id, app); }
    });

    // connection chips inside the Explain card select the connected region
    atlasChipHandler = (e) => {
      if (e.target.closest('.atlas-lesion-all')) { e.preventDefault(); atlasResetLesions(app); return; }
      if (e.target.closest('.atlas-lesion-mode-on, .atlas-lesion-mode-off')) {
        const on = !!e.target.closest('.atlas-lesion-mode-on');
        atlasSetLesionMode(on, app);
        atlasFocusCard(on ? '.atlas-lesion-mode-off' : (app.selection ? '.atlas-more-btn' : '.atlas-lesion-mode-on'));
        return;
      }
      if (e.target.closest('.atlas-more-btn')) { e.preventDefault(); atlasToggleMore(app); return; }
      if (e.target.closest('.atlas-about')) { e.preventDefault(); openDrawer('rendering'); return; }
      if (e.target.closest('.atlas-ask')) { e.preventDefault(); askTogglePanel(true); return; }
      if (e.target.closest('.atlas-show-again')) { e.preventDefault(); if (app.selection) atlasFly(app.selection, app, true); return; }
      if (e.target.closest('.atlas-around')) { e.preventDefault(); atlasToggleAround(app); return; }
      const t = e.target.closest('.atlas-lesion-toggle[data-region]');
      if (t) { e.preventDefault(); atlasToggleLesion(t.dataset.region, app); return; }
      const b = e.target.closest('.atlas-chip[data-region]');
      if (!b) return;
      e.preventDefault();
      atlasSelect(b.dataset.region, app);
    };
    document.getElementById('explain-body').addEventListener('click', atlasChipHandler);

    // a chosen deep part is shown alone (the other deep parts hidden, the outer layer a faint outline)
    atlasAround = false;
    if (app.scene.setFocusStyle) app.scene.setFocusStyle('only');
    // re-apply whatever was lesioned last time we were in this mode
    for (const id of app.lesions) app.scene.setLesion(id, true);
    atlasRenderList(app, '');
    atlasUpdateLesionChrome(app);
    if (app.selection && REGIONS.some((r) => r.id === app.selection)) {
      atlasSelect(app.selection, app, { fly: false });
    } else {
      atlasIntroCard(app);
    }
  },

  exit(app) {
    hoverLabel(null);
    rtagRemove();
    atlasTagAway = false;
    if (app.scene.setFocusStyle) app.scene.setFocusStyle('context');
    app.scene.clearHighlights();
    app.scene.clearLesions();          // visual only — app.lesions keeps the state
    if (atlasChipHandler) {
      const el = document.getElementById('explain-body');
      if (el) el.removeEventListener('click', atlasChipHandler);
      atlasChipHandler = null;
    }
    atlasBody = atlasListEl = atlasSearchEl = atlasLesionBtn = atlasLesionBar = null;
    atlasVisible = []; atlasCursor = -1; atlasHovered = null;
  },

  update(dt, app) { atlasPaintView(app); },

  clearSelection(app) {
    if (app.selection) atlasWholeBrain(app);
  },
  reveal(app) {
    if (app.selection) atlasFly(app.selection, app, true);
  },

  // after the camera moved: the chosen part's name on the brain, and "Show it again" when it is turned away
  lateUpdate(dt, app) {
    const r = app.selection ? REGIONS.find((x) => x.id === app.selection) : null;
    const state = rtagUpdate(dt, app, r ? r.id : null, r ? atlasPlain(r) : '');
    atlasPaintAway(atlasAwayNext(state, atlasTagAway));
  },

  onPick(id, app) {
    if (!id) return;
    if (atlasLesionMode) atlasToggleLesion(id, app); else atlasSelect(id, app);
  },

  onHover(id, app, pos) {
    const r = (id && REGIONS.find((x) => x.id === id)) || null;
    const next = r ? r.id : null;
    if (next !== atlasHovered) {
      // Drop the old hover glow, then raise the new one — but never touch the SELECTED
      // region: it owns a full-strength highlight and hovering it must not dim it.
      if (atlasHovered && atlasHovered !== app.selection) app.scene.highlight(atlasHovered, 0);
      if (next && next !== app.selection) app.scene.highlight(next, 0.35, AtlasMode.accent);
      atlasHovered = next;
    }
    // A lesioned region still answers with its name — that is how you find out what you broke.
    // Plain name only; the science name waits on the card.
    // the chosen part is already named on the brain (and on the card): the pointer label only names others,
    // and steps below the tag when the two would meet
    const show = r && r.id !== app.selection;
    const box = show ? rtagBox() : null;
    const at = box && pos.x > box.left - 16 && pos.x < box.right + 16 && pos.y > box.top - 14 && pos.y < box.bottom + 14
      ? { x: pos.x, y: box.bottom + 18 } : pos;
    hoverLabel(show ? (app.lesions.has(r.id) ? i18nT('{name} (switched off)', { name: atlasPlain(r) }) : atlasPlain(r)) : null, at);
  },

  onKey(e, app) {
    // panels.js passes Escape on only when nothing else (menu, drawer, popover, Ask) wanted it
    if (e.key === 'Escape') {
      if (!app.selection) return false;
      atlasWholeBrain(app);
      return true;
    }
    if (e.key === 'l' || e.key === 'L') { atlasSetLesionMode(!atlasLesionMode, app); return true; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!atlasVisible.length) return false;
      // the cursor lives in the list: on desktop, show the list first (a key press is not a stored choice)
      if (atlasPanelFolded() && !uiNarrow()) setPanelCollapsed(false);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      if (atlasCursor < 0) atlasCursor = step > 0 ? 0 : atlasVisible.length - 1;
      else atlasCursor = (atlasCursor + step + atlasVisible.length) % atlasVisible.length;
      atlasPaintCursor();
      return true;
    }
    if (e.key === 'Enter') {
      const id = atlasVisible[atlasCursor];
      if (!id || atlasPanelFolded()) return false;   // never act on a list nobody can see
      if (atlasLesionMode) atlasToggleLesion(id, app, { fly: true }); else atlasSelect(id, app);
      return true;
    }
    return false;
  },
};

/* ------------------------------------------------ "How this works" drawer tab */

export function atlasRegisterRenderingTab(anatomy, surface) {
  registerDrawerTab('rendering', i18nT('Rendering'), anatomy === 'atlas' ? [
    '<ul>',
    surface === 'colin27' ? `<li>${i18nT("<strong>One person’s surface, approximate labels.</strong> The outer folds are estimated from the Colin27 2008 MRI template. Region labels, the cerebellum and deeper parts come from the Allen Human Reference Atlas and MASSP 2.0. The credit on the model opens the sources.")}</li>` :
      `<li>${i18nT("<strong>The shape comes from real brains.</strong> The folds of the outer layer are taken from the MNI ICBM 2009b template, an average of many MRI scans. Which part is which, the cerebellum and the deep parts come from two free, open brain atlases: 3D maps that scientists made from scans of real human brains (the Allen Human Reference Atlas and MASSP 2.0). The small credit line over the brain opens to the full citation.")}</li>`,
    `<li>${i18nT("<strong>Smoothed and simplified</strong> so it runs in a browser: the surfaces are smoothed and thinned out, and one half of the brain is mirrored to make the other. A real cortex has finer, deeper folds.")}</li>`,
    `<li>${i18nT("<strong>The coloured areas are teaching regions</strong>, not exact borders: the atlas's many small labels are grouped into twenty-eight parts. V4, MT/V5 and the face area are approximate patches, and the locus coeruleus is a thickened marker placed by hand.")}</li>`,
    `<li>${i18nT("<strong>The outer layer turns see-through</strong> by itself when a deep part matters, so you can look inside. The <strong>See-through</strong> slider under the eye button does it by hand.")}</li>`,
    `<li>${i18nT("<strong>Things further away are dimmer and bluer</strong>, so the deep parts sit inside a head instead of on the glass. Whatever you select is drawn solid, in the mode's colour, with a thin outline.")}</li>`,
    `<li>${i18nT("<strong>The colours are invented.</strong> Real tissue is mostly pinkish grey and white, with a few darker spots. The thirteen outer patches are coloured only so you can tell them apart; the deeper parts stay a quiet grey until you choose one.")}</li>`,
    `<li>${i18nT("<strong>Left out:</strong> ventricles, nerves and most of the wiring are not drawn at all.")}</li>`,
    '</ul>',
    `<p class="muted">${i18nT("If the brain model cannot load, the app shows a simpler brain drawn by code instead, and this tab says so.")}</p>`,
  ].join('') : [
    '<ul>',
    `<li>${i18nT("<strong>This is the simple fallback brain.</strong> The model made from real brain scans could not load (or <code>?brain=procedural</code> is in the address), so this one is used instead.")}</li>`,
    `<li>${i18nT("<strong>Nothing here was scanned.</strong> Every surface is drawn by code when the page opens — about 108,000 triangles of spheres, tubes and one lathe-turned stem.")}</li>`,
    `<li>${i18nT("<strong>The folds are computer-generated</strong>, and smooth and shallow on purpose. What makes them readable is painted-in shade: grooves carry their own darkness, ridges catch a slightly warmer light.")}</li>`,
    `<li>${i18nT("<strong>The outer surface is see-through</strong> so you can look inside it. The <strong>See-through</strong> slider under the eye button decides how see-through.")}</li>`,
    `<li>${i18nT("<strong>Things further away are dimmer and bluer</strong>, so the deep parts sit inside a head instead of on the glass. Whatever you select is drawn solid, in the mode's colour, with a thin outline.")}</li>`,
    `<li>${i18nT("<strong>The colours are invented.</strong> Real tissue is mostly pinkish grey and white, with a few darker spots. The thirteen outer patches are coloured only so you can tell them apart; the deeper parts stay a quiet grey until you choose one.")}</li>`,
    `<li>${i18nT("<strong>Simplified on purpose:</strong> positions are proportional, not measured; a real cortex folds far more; the insula is really buried inside a fold; ventricles, nerves and most wiring are not drawn at all.")}</li>`,
    '</ul>',
  ].join(''));
}

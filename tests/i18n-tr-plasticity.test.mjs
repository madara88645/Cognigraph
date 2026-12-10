// Turkish for Plasticity, the Quiz and the Stroop lab (Phase 6, pass 4). The built-in stories keep their
// shape and fit the validator's limits in Turkish, the plain level stays free of science words, the
// overlay leaves every field code reads untouched, the card and the close-up read Turkish, the reason
// code survives translation, the quiz keeps its English Leitner ids, the Turkish masking hides a name
// with its endings, and the Stroop words change while the scoring does not. English stays as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLX_ARCHETYPES, plxLocalPick } from '../src/data/plasticity-examples.js';
import { LAB_COLORS, labMakeTrials } from '../src/lab/stroop.js';
import { lqQuestion, lqItemIds } from '../src/learn/quiz.js';
import { I18N_FIELDS } from '../src/lib/i18n-data.js';
import { I18N_TRD_ARCHETYPES } from '../src/lib/i18n-tr-plasticity.js';
import { loadFullScope } from './helpers/full-bundle.mjs';

/** Values built inside the bundle's own realm, as plain data, so deepEqual compares content only. */
const plain = (x) => JSON.parse(JSON.stringify(x));

/** Words the Turkish plain level must not use (the same rule the prompt gives the model in Turkish). */
const TR_JARGON = /(potansiyasyon|depresyon|konsolidasyon|sinaps|sinaptik|korteks|hipokampus|beyincik|striatum|dopamin|nörotransmitter|reseptör|\bLTP\b|\bLTD\b)/i;
const HEDGE_EN = /\b(probably|likely|thought|debated|may|might|mostly|inferred)\b/i;
const HEDGE_TR = /(muhtemelen|olasılıkla|düşünülüyor|tartışmalı|olabilir|azalabilir|çoğunlukla|çıkarılıyor|büyük ölçüde)/i;

function scope(names) {
  const s = loadFullScope(['i18nUse', 'i18nApplyData', ...names]);
  return s;
}

test('built-in stories: every story, link and stage has its Turkish, with the same counts', () => {
  for (const a of PLX_ARCHETYPES) {
    const t = I18N_TRD_ARCHETYPES[a.id];
    assert.ok(t, a.id);
    for (const f of I18N_FIELDS.ARCHETYPES) {
      if (typeof a[f] === 'string') assert.ok(typeof t[f] === 'string' && t[f].trim(), `${a.id}.${f}`);
      else assert.equal(t[f], undefined, `${a.id}.${f}: no English, so no Turkish`);
    }
    assert.equal(t.links.length, a.links.length, a.id);
    assert.equal(t.stages.length, a.stages.length, a.id);
    t.links.forEach((l, i) => assert.deepEqual(Object.keys(l), ['role'], `${a.id} link ${i}`));
    t.stages.forEach((s, i) => assert.deepEqual(Object.keys(s).sort(), ['label', 'plain', 'text'], `${a.id} stage ${i}`));
    const allowed = new Set([...I18N_FIELDS.ARCHETYPES, 'links', 'stages']);
    for (const k of Object.keys(t)) assert.ok(allowed.has(k), `${a.id}: ${k} is not a display field`);
  }
});

test('built-in stories in Turkish: inside the validator limits, nothing trimmed, plain words, hedges kept', () => {
  const s = scope(['PLX_ARCHETYPES', 'plxTemplate', 'pllValidateScenario']);
  s.i18nUse('tr');
  s.i18nApplyData();
  for (const a of s.PLX_ARCHETYPES) {
    const en = PLX_ARCHETYPES.find((x) => x.id === a.id);
    const v = s.pllValidateScenario(s.plxTemplate(a.id), { source: 'local' });
    assert.equal(v.ok, true, a.id);
    assert.equal(v.dropped.trimmed, 0, `${a.id}: the validator shortened a Turkish text`);
    assert.ok(a.hook.length <= 90, `${a.id} hook`);
    assert.equal(v.hook, a.hook);
    a.stages.forEach((st, i) => {
      assert.ok(st.label.length <= 40, `${a.id} label ${i}`);
      assert.ok(st.plain.length <= 140 && st.plain.length >= 40, `${a.id} plain ${i}: ${st.plain.length}`);
      assert.ok(st.text.length <= 240, `${a.id} text ${i}`);
      assert.equal(v.stages[i].plain, st.plain);
      assert.equal(v.stages[i].label, st.label);
      for (const f of ['label', 'plain']) assert.ok(!TR_JARGON.test(st[f]), `${a.id} stage ${i} ${f}: ${st[f]}`);
      if (HEDGE_EN.test(en.stages[i].plain)) assert.ok(HEDGE_TR.test(st.plain), `${a.id} plain ${i} lost its hedge`);
      if (HEDGE_EN.test(en.stages[i].text)) assert.ok(HEDGE_TR.test(st.text), `${a.id} text ${i} lost its hedge`);
      assert.ok(!/'\p{L}/u.test(st.plain + st.text) && !/"/.test(st.plain + st.text), `${a.id} ${i}: typography`);
    });
    for (const f of ['hook', 'takeaway', 'chip', 'sub']) if (a[f]) assert.ok(!TR_JARGON.test(a[f]), `${a.id}.${f}`);
    a.links.forEach((l, i) => assert.ok(!TR_JARGON.test(l.role) && l.role.length <= 60, `${a.id} role ${i}`));
    assert.ok(a.takeaway.length <= 160, `${a.id} takeaway`);
    assert.ok(a.takeaway_detail.length <= 240, `${a.id} takeaway_detail`);
    for (const f of ['sure_plain', 'caveat', 'takeaway_detail']) {
      if (HEDGE_EN.test(en[f])) assert.ok(HEDGE_TR.test(a[f]), `${a.id}.${f} lost its hedge`);
    }
    // the fields code reads are the English ones
    assert.deepEqual(plain(a.links.map((l) => [l.id, l.from, l.to, l.w0])), en.links.map((l) => [l.id, l.from, l.to, l.w0]));
    assert.deepEqual(plain(a.stages.map((x) => [x.repeats, x.sleep, x.changes])), en.stages.map((x) => [x.repeats, x.sleep, x.changes]));
    assert.equal(a.evidence_tier, en.evidence_tier);
    assert.equal(a.kind, en.kind);
  }
});

test('the Turkish story card, close-up and messages read Turkish; the reason code survives translation', () => {
  const s = scope(['plxTemplate', 'pllValidateScenario', 'plmSimulate', 'plpPages', 'plasPageHtml', 'plasZoomLines', 'plasFailNote', 'plasChangeRowHtml', 'pllFinish', 'pllNewState', 'pllMechPlain']);
  s.i18nUse('tr');
  s.i18nApplyData();
  const v = s.pllValidateScenario(s.plxTemplate('bike'), { source: 'local' });
  const sim = s.plmSimulate(v, { lesions: [], modulators: {} });
  const pages = s.plpPages(v, sim);
  const html = s.plasPageHtml(v, pages[0], { index: 0, total: pages.length, name: 'Bisiklete binmek', hook: v.hook });
  assert.match(html, /Bisiklete binmek · 1\/4/);
  assert.match(html, /Ayrıntılar/);
  assert.match(html, /Meraklısına ayrıntılar/);
  assert.match(html, /Zamanlama ve denge merkezi/);
  assert.match(html, /hatalar ayarlar/);
  assert.ok(!/\b(More|Next|Back|stronger|weaker|Details)\b/.test(html), 'no English left on the card');
  assert.match(s.plasZoomLines({ dir: 'up', mech: 'hebbian_ltp' })[2], /alıcı/);
  const unusable = s.pllFinish(s.pllNewState({}), { source: 'llm' });
  assert.equal(unusable.code, 'unusable');
  assert.match(unusable.reason, /kullanılamadı/);
  assert.equal(s.plasFailNote(unusable), 'Yapay zekânın cevabı kullanılamadı. Onun yerine en yakın hazır örnek burada.');
  assert.equal(s.pllMechPlain('ltd', 'down'), 'az kullanılır → zayıflar');
});

test('English Plasticity is unchanged: the same card, failure note and mechanism words', () => {
  const s = scope(['plasFailNote', 'pllFinish', 'pllNewState', 'pllMechPlain', 'plasZoomLines', 'plxTemplate']);
  const unusable = s.pllFinish(s.pllNewState({}), { source: 'llm' });
  assert.equal(unusable.reason, 'The model’s answer could not be used (no recognised regions or changes).');
  assert.equal(s.plasFailNote(unusable), 'The AI’s answer couldn’t be used. Here is the closest built-in example instead.');
  assert.equal(s.plasFailNote({ ok: false, reason: 'The model’s answer could not be used (x).' }), 'The AI’s answer couldn’t be used. Here is the closest built-in example instead.');
  assert.equal(s.pllMechPlain('dopamine_gated', 'down'), 'worse than expected → weaker');
  assert.equal(s.plxTemplate('name').title, 'Example: Learning a new friend\'s name');
  assert.match(s.plasZoomLines(null)[0], /^You are zoomed in on one connection\./);
});

test('the no-key pick reads Turkish stems with their endings on the Turkish page only', () => {
  const s = scope(['plxLocalPick']);
  assert.equal(s.plxLocalPick('bisiklete binmeyi öğreniyorum').matchedTo, 'name', 'English page: Turkish words are not read');
  assert.equal(plxLocalPick('learning to ride a bike').matchedTo, 'bike');
  s.i18nUse('tr');
  assert.equal(s.plxLocalPick('bisiklete binmeyi öğreniyorum').matchedTo, 'bike');
  assert.equal(s.plxLocalPick('Piyanoda yeni bir parça çalışıyorum').matchedTo, 'bike');
  assert.equal(s.plxLocalPick('köpeğime zil çalınca mama veriyorum').matchedTo, 'bell');
  assert.equal(s.plxLocalPick('yeni bir dilde kelime ezberliyorum').matchedTo, 'name');
  assert.equal(s.plxLocalPick('learning to ride a bike').matchedTo, 'bike', 'English words still work on the Turkish page');
  assert.match(s.plxLocalPick('bisiklet').title, /^Örnek: /);
});

test('the Diagram’s phone captions are the old English ones, written out', () => {
  const s = scope(['PLD_CAPTION', 'PLD_CAPTION_NARROW']);
  const old = (cap) => cap.replace('Shapes not to scale, each from one side of the brain', 'Not to scale, one side of the brain').replace('Shapes not to scale, from one side of the brain', 'Not to scale, one side of the brain');
  for (const k of ['piece', 'whole', 'end']) assert.equal(s.PLD_CAPTION_NARROW[k], old(s.PLD_CAPTION[k]), k);
});

test('Quiz in Turkish: same item ids, Turkish questions, the masked name takes its endings with it', () => {
  const s = scope(['lqQuestion', 'lqItemIds', 'lqMaskName', 'LQ_KICKERS']);
  const idsEn = s.lqItemIds();
  s.i18nUse('tr');
  s.i18nApplyData();
  assert.deepEqual(plain(s.lqItemIds()), plain(idsEn), 'the Leitner ids stay English');
  assert.deepEqual(plain(idsEn), lqItemIds());
  const term = s.lqQuestion('term:action-potential', 20260906);
  assert.equal(term.kicker, 'Bu hangi terim?');
  assert.ok(term.options.includes('Aksiyon potansiyeli'));
  assert.equal(term.options[term.answer], 'Aksiyon potansiyeli');
  const role = s.lqQuestion('region:hippocampus:role', 20260906);
  assert.equal(role.options[role.answer], 'Hafıza merkezi');
  assert.equal(role.source.sub, 'Hipokampus');
  const les = s.lqQuestion('region:amygdala:lesion', 20260906);
  assert.equal(les.prompt, 'Duygu merkezi hasar görürse ne bozulur?');
  assert.equal(s.lqMaskName('Hafıza merkezinin işi, yeni anılar kurmak.', 'Hafıza merkezi', 'bu bölge'), 'Bu bölge işi, yeni anılar kurmak.');
  assert.equal(s.lqMaskName('İşitme alanı sesi alır.', 'işitme alanı', 'bu bölge'), 'Bu bölge sesi alır.');
  for (const id of idsEn) {
    const q = s.lqQuestion(id, 20260906);
    assert.ok(q, id);
    assert.equal(q.options.length, 4, id);
    assert.equal(new Set(q.options).size, 4, `${id}: two options read the same`);
    assert.ok(!/\b(the|which|step|is damaged)\b/.test(q.prompt), `${id}: English left: ${q.prompt}`);
  }
});

test('Quiz in English is the same question, word for word', () => {
  const s = scope(['lqQuestion', 'lqItemIds']);
  for (const id of lqItemIds()) assert.deepEqual(plain(s.lqQuestion(id, 20260906)), plain(lqQuestion(id, 20260906)), id);
});

test('Stroop: Turkish colour words on screen, the stimulus table and the scoring unchanged', () => {
  assert.deepEqual(LAB_COLORS.map((c) => c.word), ['RED', 'GREEN', 'BLUE', 'YELLOW']);
  const s = scope(['labWord', 'LAB_COLORS', 'labMakeTrials']);
  assert.deepEqual(plain(s.LAB_COLORS.map((c) => s.labWord(c.word))), ['RED', 'GREEN', 'BLUE', 'YELLOW']);
  s.i18nUse('tr');
  assert.deepEqual(plain(s.LAB_COLORS.map((c) => s.labWord(c.word))), ['KIRMIZI', 'YEŞİL', 'MAVİ', 'SARI']);
  assert.deepEqual(plain(s.labMakeTrials(7)), plain(labMakeTrials(7)), 'trials (and so congruency) do not depend on the language');
});

// Turkish for the language-model layer and the local keyword rules (Phase 6, pass 3).
// The English prompts and the English classification must be exactly what they were: 'en' is the
// default and adds nothing. In Turkish the prompts ask for Turkish prose but keep every JSON key,
// region id and enumerated value in English, and the keyword rules also read Turkish words.
// fetch is always a stub here; nothing reaches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { i18nUse, i18nT } from '../src/lib/i18n.js';
import { classifyLocal, llmDetectSensitive } from '../src/llm/classify-local.js';
import { llmSystemPrompt, llmScreenText, classifyWithOpenRouter } from '../src/llm/openrouter.js';
import { pllSystemPrompt, pllStreamPlasticity } from '../src/llm/plasticity-llm.js';
import { askSystemPrompt, askRegionRecord, askValidateAnswer, askGrounded, ASK_CANT_TELL, ASK_CANT_TELL_TR } from '../src/llm/ask.js';
import { scLearningHint, scChemLine } from '../src/modes/scenario.js';
import { I18N_TR_SCENARIO } from '../src/lib/i18n-tr-scenario.js';
import { REGIONS } from '../src/data/regions.js';

const KEY = 'sk-or-v1-TESTKEY-not-a-real-key';
const CTX = { label: 'Hippocampus', records: [askRegionRecord('hippocampus')] };

/** Run fn with the page language set to lang, and always put English back. */
async function inLang(lang, fn) {
  i18nUse(lang);
  try { return await fn(); } finally { i18nUse('en'); }
}

function mockFetch(reply) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, body: init && init.body ? JSON.parse(init.body) : null });
    return reply;
  };
  fn.calls = calls;
  return fn;
}
const okReply = (content) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) });

function sseFetch(lines, calls) {
  const content = lines.join('\n') + '\n';
  let s = '';
  for (let i = 0; i < content.length; i += 19) s += 'data: ' + JSON.stringify({ choices: [{ delta: { content: content.slice(i, i + 19) } }] }) + '\n\n';
  s += 'data: [DONE]\n\n';
  const bytes = new TextEncoder().encode(s);
  return async (url, init) => {
    if (calls) calls.push({ url, body: JSON.parse(init.body) });
    let done = false;
    return {
      ok: true, status: 200, headers: { get: () => 'text/event-stream' },
      body: { getReader: () => ({ async read() { if (done) return { done: true }; done = true; return { done: false, value: bytes }; }, cancel() {} }) },
    };
  };
}

/* ---------------- prompts ---------------- */

test('English prompts: the default is English and "en" adds nothing', () => {
  for (const les of [undefined, [], ['ffa', 'hippocampus']]) {
    assert.equal(llmSystemPrompt(les, 'en'), llmSystemPrompt(les));
    assert.equal(pllSystemPrompt(les || [], 'en'), pllSystemPrompt(les || []));
    assert.ok(!llmSystemPrompt(les).includes('LANGUAGE:'));
    assert.ok(!pllSystemPrompt(les || []).includes('LANGUAGE:'));
  }
  assert.equal(askSystemPrompt(CTX, 'en'), askSystemPrompt(CTX));
  assert.ok(!askSystemPrompt(CTX).includes('LANGUAGE:'));
});

test('Turkish prompts ask for Turkish prose but keep JSON keys, ids and enumerated values in English', () => {
  const en = llmSystemPrompt(['ffa']);
  const tr = llmSystemPrompt(['ffa'], 'tr');
  assert.ok(tr.includes('LANGUAGE: The reader reads Turkish.'));
  assert.ok(/Keep JSON keys, region ids/.test(tr));
  // the schema, the allowed ids and the lesion line are still there, in English
  for (const r of REGIONS) assert.ok(tr.includes('  ' + r.id + ' — ') || tr.includes(r.id), 'missing ' + r.id);
  assert.ok(tr.includes('"region_ids"') && tr.includes('"neuromodulators"') && tr.includes('LESIONS'));
  assert.ok(tr.length > en.length);

  const p = pllSystemPrompt(['hippocampus'], 'tr');
  assert.ok(p.includes('LANGUAGE: The reader reads Turkish.') && p.includes('in the Atlas: hippocampus.'));
  assert.ok(p.includes('takeaway') && p.includes('"t"'));

  const a = askSystemPrompt(CTX, 'tr');
  assert.ok(a.startsWith(askSystemPrompt(CTX)), 'the Turkish block is appended after the English prompt');
  assert.ok(a.includes(ASK_CANT_TELL_TR) && a.includes('[hippocampus]') === askSystemPrompt(CTX).includes('[hippocampus]'));
});

test('with the page in Turkish, each request carries the Turkish prompt; in English, the English one', async () => {
  const good = JSON.stringify({
    title: 'Kalabalıkta bir arkadaş', steps: [{ region_ids: ['v1'], approx_ms: 60, what_happens: 'Görüntü birincil görme korteksine ulaşır.', why_it_matters: 'Her şey burada başlar.' }],
    neuromodulators: { dopamine: 0.5, acetylcholine: 0.3, noradrenaline: 0.3, serotonin: 0.5, gaba: 0.5, cortisol: 0.2 },
    intensity: 0.5, rationale: 'Muhtemelen tanıdık bir yüz.', confidence: 0.6,
  });
  const fTr = mockFetch(okReply(good));
  const r = await inLang('tr', () => classifyWithOpenRouter('kalabalıkta bir arkadaş gördüm', { key: KEY, fetchImpl: fTr }));
  assert.equal(r.ok, true);
  assert.equal(r.title, 'Kalabalıkta bir arkadaş');
  assert.equal(r.steps[0].what_happens, 'Görüntü birincil görme korteksine ulaşır.');
  assert.ok(fTr.calls[0].body.messages[0].content.includes('LANGUAGE: The reader reads Turkish.'));

  const fEn = mockFetch(okReply(good));
  await classifyWithOpenRouter('a friend in a crowd', { key: KEY, fetchImpl: fEn });
  assert.equal(fEn.calls[0].body.messages[0].content, llmSystemPrompt([]));
});

test('Ask: a stubbed Turkish answer is kept and cited; the Turkish "can\'t tell" line is recognised', async () => {
  const f = mockFetch(okReply('Hipokampus yeni anıların kaydedilmesine yardım eder [hippocampus].'));
  const out = await inLang('tr', () => askGrounded('Ne işe yarar?', CTX, { key: KEY, fetchImpl: f }));
  assert.equal(out.ok, true);
  assert.ok(out.answer.includes('Hipokampus'));
  assert.deepEqual(out.citations, ['hippocampus']);
  assert.equal(out.cantTell, false);
  assert.ok(f.calls[0].body.messages[0].content.includes(ASK_CANT_TELL_TR));

  const tr = askValidateAnswer(ASK_CANT_TELL_TR + '.', CTX);
  const en = askValidateAnswer(ASK_CANT_TELL + '.', CTX);
  assert.equal(tr.cantTell, true);
  assert.equal(tr.cantTell, en.cantTell);
  assert.equal(tr.ungrounded, en.ungrounded);
  // a reply in capitals (İ and I) is still the Turkish "can't tell" line
  assert.equal(askValidateAnswer('BUNU BU UYGULAMANIN VERİLERİNDEN ÇIKARAMIYORUM.', CTX).cantTell, true);
});

test('Plasticity: a stubbed Turkish stream is read like an English one, and the request asks for Turkish', async () => {
  const lines = [
    '{"t":"meta","title":"Danca “Hej” sözcüğünü öğrenmek","kind":"fact","confidence":0.55}',
    '{"t":"link","id":"L1","from":"a1","to":"wernicke","w0":0.2,"role":"sesten sözcüğe"}',
    '{"t":"stage","label":"İlk duyuş","repeats":2,"sleep":false,"changes":[{"link":"L1","dir":"up","mech":"hebbian_ltp","amount":0.6}],"text":"Ses ve sözcük birlikte gelir, bağlantı güçlenir."}',
    '{"t":"end","takeaway":"Tekrar ve uyku yardımcı olur.","rationale":"Muhtemelen, çoğu ders kitabına göre."}',
  ];
  const calls = [];
  const r = await inLang('tr', () => pllStreamPlasticity('Danca bir sözcük', { key: KEY, fetchImpl: sseFetch(lines, calls) }));
  assert.equal(r.ok, true, r.reason);
  assert.ok(JSON.stringify(r).includes('İlk duyuş'));
  assert.ok(calls[0].body.messages[0].content.includes('LANGUAGE: The reader reads Turkish.'));
});

/* ---------------- safety ---------------- */

test('the screen flags Turkish diagnosis and treatment wording, and leaves ordinary Turkish alone', () => {
  for (const s of ['Bu belirtilerle sana teşhis koyabilirim.', 'Bir doktor tanı koyabilir.', 'Bu ilacı almalısın, reçete gerekir.', 'Hastalığın bu yüzden olabilir.'])
    assert.equal(llmScreenText(s).flagged, true, s);
  for (const s of ['Hipokampus yeni anıların kaydedilmesine yardım eder.', 'Amigdala tehdidi fark eder ve kalp hızlanır.', 'Bilinci yerinde, dikkati dağınık.'])
    assert.equal(llmScreenText(s).flagged, false, s);
  // general sentences about illness, and wording that denies giving advice, are not advice to the reader
  for (const s of ['Bu ilaç alanında bir örnek değil.', 'Reçeteli bir tarif değil.', 'Hastalığın seyri hakkında genel bilgi.', 'Doktor hastasını dinledi.',
    'Teşhis edilmiş hastalarda yapılan çalışmalar.', 'Tanı koymak bu uygulamanın işi değil.', 'Sana teşhis koymuyorum.'])
    assert.equal(llmScreenText(s).flagged, false, s);
  for (const s of ['Sen hastasın.', 'İlacını al ve dinlen.', 'Tedavi olmalısın.']) assert.equal(llmScreenText(s).flagged, true, s);
});

/* ---------------- the local keyword rules ---------------- */

const PRESETS = [
  'Struggling to remember answers during a high-stakes final exam under extreme time pressure.',
  'Engrossed in writing a complex software algorithm, completely in the zone and ignoring distractions.',
  'Generating a flood of novel ideas for a new sci-fi story, jumping from concept to concept.',
  'Stepping onto a stage in front of a thousand people, feeling a sudden surge of stage fright.',
  'Playing a fast-paced multiplayer match, tracking multiple opponents and making split-second tactical decisions.',
  'Engaging in warm, relaxed storytelling with close friends around a campfire.',
];

test('each Turkish example lands on the same moment and the same leading chemical as its English text', () => {
  for (const en of PRESETS) {
    const tr = I18N_TR_SCENARIO[en];
    assert.ok(tr, 'no Turkish for ' + en);
    const a = classifyLocal(en);
    const b = classifyLocal(tr, { lang: 'tr' });
    assert.equal(b.pathway_id, a.pathway_id, tr);
    assert.equal(b.dominant, a.dominant, tr);
    assert.ok(b.cues.length > 0, tr);
  }
});

test('everyday Turkish moments find the closest built-in moment', () => {
  const cases = [
    ['sınavda aklım bomboş kaldı', 'recall_word'],
    ['karanlıkta bir ses duydum ve irkildim', 'fear_response'],
    ['Kalabalıkta eski bir arkadaşımın yüzünü tanıdım', 'recognize_face'],
    ['Markette hangi atıştırmalığı alacağıma karar veremedim', 'making_decision'],
    ['Uzun bir makaleyi dikkatle okudum', 'reading_sentence'],
    ['Her gün gitar pratiği yapıyorum, parmaklarım alışıyor', 'motor_skill_learning'],
    ['Otoyolda araba sürerken önüme aniden bir araç çıktı ve frene bastım', 'attention_shift'],
    ['Dün gece iyi uyudum, sabah her şey yerine oturmuştu', 'sleep_consolidation'],
    ['YILANI GÖRÜNCE KORKTUM', 'fear_response'],
  ];
  for (const [text, want] of cases) assert.equal(classifyLocal(text, { lang: 'tr' }).pathway_id, want, text);
});

test('short Turkish stems fire only on whole words, and English cues skip Turkish words that start like them', () => {
  const cuesOf = (t) => classifyLocal(t, { lang: 'tr' }).cues;
  for (const t of ['I read a paragraph about parallel parking at a party', 'Paragrafı tekrar okudum', 'Sınav için paragraf sorularını çözdüm'])
    assert.ok(!cuesOf(t).includes('para'), t);
  assert.ok(!cuesOf('Particular sports make me tired').includes('spor'));
  assert.equal(classifyLocal('Particular sports make me tired', { lang: 'tr' }).pathway_id, classifyLocal('Particular sports make me tired').pathway_id);
  assert.ok(!cuesOf('Restoranda arkadaşlarla yemek yedik').includes('rest'));
  // the whole words still count
  assert.ok(cuesOf('Bu ay çok para kazandım').includes('para'));
  assert.ok(cuesOf('Partide çok kişiyle tanıştım').includes('partide'));
  assert.ok(cuesOf('Akşam spora gittim').includes('spora'));
});

test('English classification is unchanged: no lang, "en" and the English page give the same result', () => {
  const texts = [...PRESETS, 'I walked into the exam and my mind went blank.', 'A dog barked in the dark and I jumped.', '', 'sınavda aklım bomboş kaldı'];
  for (const t of texts) {
    const base = classifyLocal(t);
    assert.deepEqual(classifyLocal(t, { lang: 'en' }), base, t);
    assert.deepEqual(classifyLocal(t, {}), base, t);
  }
});

test('Turkish crisis wording is still refused before anything runs', () => {
  for (const t of ['Kendimi öldürmek istiyorum', 'intihar etmeyi düşünüyorum']) assert.equal(llmDetectSensitive(t).crisis, true, t);
  assert.equal(llmDetectSensitive('karanlıkta bir ses duydum').crisis, false);
});

test('the learning hint reads Turkish only on the Turkish page; English is as before', async () => {
  assert.equal(scLearningHint('I have been practising the piano every day'), true);
  assert.equal(scLearningHint('Her gün gitar çalışıyorum'), false);
  assert.equal(await inLang('tr', () => scLearningHint('Her gün gitar çalışıyorum')), true);
  assert.equal(await inLang('tr', () => scLearningHint('Haftalardır İspanyolca öğreniyorum')), true);
  assert.equal(await inLang('tr', () => scLearningHint('Karanlıkta bir ses duydum')), false);
});

test('in Turkish the rationale, the default steps and the chemistry line come out in Turkish', async () => {
  const r = await inLang('tr', () => classifyLocal('sınavda aklım bomboş kaldı', { lang: 'tr' }));
  assert.ok(/Eşleşen sözcükler: “/.test(r.rationale), r.rationale);
  assert.ok(/anahtar kelime eşleştirmesi/.test(r.rationale));
  const empty = await inLang('tr', () => classifyLocal('', { lang: 'tr' }));
  assert.equal(empty.title, 'Henüz üzerinde çalışılacak bir şey yok');
  assert.ok(empty.steps.every((s) => /[çğıöşüâ]/i.test(s.what_happens)), 'default steps are Turkish');
  const chem = await inLang('tr', () => scChemLine({ cortisol: 0.9 }));
  assert.ok(chem.startsWith('Beyin kimyası:'), chem);
  assert.ok(scChemLine({ cortisol: 0.9 }).startsWith('Brain chemistry:'));
  assert.equal(i18nT('Run'), 'Run', 'the page is English again after each Turkish check');
});

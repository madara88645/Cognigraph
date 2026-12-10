// Plasticity mode's built-in stories: three hand-written archetypes in exactly the schema the language
// model is asked for (so they go through the same validator and the same animation), plus the honesty
// fields a template owes the reader. Only the first two are offered as story cards; the third exists
// so the tiny no-key heuristic can cover "a cue predicts a reward".
//
// Every story has two levels of text. The plain level (`hook`, stage `label` / `plain`, link `role`,
// `takeaway`, `sure_plain`) is what a curious beginner reads by default: everyday words, no
// abbreviations. The detail level (stage `text`, `takeaway_detail`, `tier_reason`, `caveat`) carries
// the proper terms and the citations, one tap away under "More". Plain words, never wrong words.
// Turkish: the display text is laid over these objects at boot (I18N_TRD_ARCHETYPES, i18n-data.js).
import { i18nT, i18nLang } from '../lib/i18n.js';

export const PLX_ARCHETYPES = [
  { id: 'name', chip: 'Learning a new name', sub: 'a fact', kind: 'fact',
    title: 'Learning a new friend\'s name',
    hook: 'You meet someone new and hear their name.',
    evidence_tier: 'human_direct',
    sure_plain: 'That the memory hub is needed to learn new facts is shown in people whose memory hub was damaged. The picture of single connections getting stronger comes mostly from animal brain tissue. Whether old memories ever stop needing the hub is still debated.',
    tier_reason: 'That the hippocampus is needed is shown in patients (H.M., Scoville & Milner 1957); the synapse-level LTP picture comes from rodent slices (Bliss & Lømo 1973).',
    caveat: 'Whether memories ever fully stop needing the hippocampus is still debated (standard consolidation vs multiple-trace theory).',
    links: [
      { id: 'L1', from: 'ffa', to: 'hippocampus', w0: 0.2, role: 'face → memory hub' },
      { id: 'L2', from: 'wernicke', to: 'hippocampus', w0: 0.2, role: 'heard name → memory hub' },
      { id: 'L3', from: 'ffa', to: 'wernicke', w0: 0.1, role: 'face → name, a direct link' }],
    stages: [
      { label: 'You hear it once', repeats: 1, sleep: false,
        changes: [{ link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.7 }, { link: 'L2', dir: 'up', mech: 'hebbian_ltp', amount: 0.7 }],
        plain: 'The face and the name arrive at the same moment, so the links carrying both into the memory hub get stronger.',
        text: 'The memory hub is the hippocampus; the face comes from the fusiform face area, the name from Wernicke\'s area. Connections active at the same moment strengthen: long-term potentiation (LTP).' },
      { label: 'You say it back', repeats: 2, sleep: false,
        changes: [{ link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.4 }, { link: 'L2', dir: 'up', mech: 'hebbian_ltp', amount: 0.4 }],
        plain: 'Each time you say the name, the same links fire again and get a little stronger.',
        text: 'Recalling the name (retrieval practice) likely re-activates the same face and word inputs to the hippocampus, strengthening them further (LTP).' },
      { label: 'That night, asleep', repeats: 2, sleep: true,
        changes: [{ link: 'L3', dir: 'up', mech: 'replay_consolidation', amount: 0.6 }],
        plain: 'While you sleep, the memory hub replays the face and the name. This probably helps a direct face-to-name link grow.',
        text: 'In deep sleep the hippocampus replays recent experiences (memory replay). This is thought to help the cortex link face and name more directly (systems consolidation).' },
      { label: 'A week later', repeats: 1, sleep: false,
        changes: [{ link: 'L3', dir: 'up', mech: 'hebbian_ltp', amount: 0.3 }, { link: 'L1', dir: 'down', mech: 'ltd', amount: 0.3 }],
        plain: 'Now the face can bring up the name more on its own, and the link into the memory hub may matter a little less.',
        text: 'Recall leans more on the direct cortical route, and the hippocampal input fades somewhat (long-term depression, LTD). How complete this hand-over is remains debated.' }],
    takeaway: 'A new name is first held by a memory hub. With sleep and use, the rest of the brain learns it too.',
    takeaway_detail: 'Hippocampus first, then systems consolidation into the cortex. Evidence: patient H.M. and rodent LTP studies; how complete the hand-over is remains debated.',
    rationale: 'Built-in example, written by hand for this app. It follows the textbook consolidation account.' },

  { id: 'bike', chip: 'Riding a bike', sub: 'a skill', kind: 'skill',
    title: 'Learning to ride a bike',
    hook: 'You get on a bike for the first time.',
    evidence_tier: 'animal_inferred',
    sure_plain: 'Most of this comes from animal studies of eye movements, reaching and lever pressing. Nobody has studied bike riding connection by connection.',
    tier_reason: 'Cerebellar error-driven learning and dopamine-gated corticostriatal plasticity come mainly from animal studies of eye movements, reaching and lever pressing.',
    caveat: 'Bike riding itself has never been studied synapse by synapse. Inside the cerebellum the change is mostly LTD at parallel-fibre synapses; here it is drawn on the input link.',
    links: [
      { id: 'L1', from: 's1', to: 'cerebellum', w0: 0.4, role: 'body feel → balance centre' },
      { id: 'L2', from: 'cerebellum', to: 'm1', w0: 0.2, role: 'timing fixes → movement area' },
      { id: 'L3', from: 'm1', to: 'striatum', w0: 0.2, role: 'movement area → action-choice hub' }],
    stages: [
      { label: 'Wobbles', repeats: 2, sleep: false,
        changes: [{ link: 'L1', dir: 'down', mech: 'error_driven', amount: 0.6 }],
        plain: 'Each wobble is a mistake, and a mistake signal weakens the links that led to it. Weakening is part of learning too.',
        text: 'The error reaches the cerebellum (through climbing fibres) and weakens inputs active just before the mistake: error-driven learning. In the cerebellum this is mostly LTD at parallel-fibre synapses.' },
      { label: 'Staying up feels good', repeats: 2, sleep: false,
        changes: [{ link: 'L3', dir: 'up', mech: 'dopamine_gated', amount: 0.5 }],
        plain: 'Staying up is better than you expected. That good surprise helps the moves that worked get stronger.',
        text: 'A better-than-expected outcome brings a burst of dopamine, which lets recently active motor cortex → striatum connections strengthen (a three-factor rule). The evidence is mostly from animals.' },
      { label: 'Getting the hang of it', repeats: 3, sleep: false,
        changes: [{ link: 'L2', dir: 'up', mech: 'hebbian_ltp', amount: 0.5 }, { link: 'L3', dir: 'up', mech: 'dopamine_gated', amount: 0.4 }],
        plain: 'Your balance and timing centre now corrects you before you wobble, and its link to the movement area gets stronger with every ride.',
        text: 'Cerebellar output to motor cortex (through the thalamus) is drawn strengthening (LTP), and dopamine keeps reinforcing the motor cortex → striatum route.' },
      { label: 'It runs on its own', repeats: 2, sleep: false,
        changes: [{ link: 'L3', dir: 'up', mech: 'hebbian_ltp', amount: 0.3 }],
        plain: 'After many rides the movement becomes a habit. It runs with little attention and no longer needs the good surprise.',
        text: 'With lots of practice, control is thought to shift toward habit circuits in the striatum that no longer depend on reward (drawn as LTP on motor cortex → striatum).' }],
    takeaway: 'Skills are tuned by mistakes and good surprises, mostly without the memory hub that holds names.',
    takeaway_detail: 'Cerebellar error-driven learning and dopamine-gated learning in the striatum. Patient H.M. could still learn a new motor skill (mirror drawing, Milner 1962) without his hippocampi.',
    rationale: 'Built-in example, written by hand for this app. H.M. could still learn new motor skills (mirror drawing, Milner 1962), which is why this route avoids the hippocampus.' },

  { id: 'bell', chip: null, sub: 'a link', kind: 'association',
    title: 'Learning that a cue predicts a reward',
    hook: 'You hear a bell, and then food arrives.',
    evidence_tier: 'animal_inferred',
    sure_plain: 'This comes mostly from animal studies of reward signals. Brain scans in people show similar signals, but the connection-level story is inferred from animals.',
    tier_reason: 'Dopamine neurons shift their firing from reward to cue as learning proceeds in monkeys (Schultz et al. 1997); amygdala cue learning comes from rodent conditioning.',
    caveat: 'Human imaging shows similar signals, but the synaptic story is inferred from animals.',
    links: [
      { id: 'L1', from: 'a1', to: 'amygdala', w0: 0.15, role: 'the sound → emotion hub' },
      { id: 'L2', from: 'amygdala', to: 'nucleus_accumbens', w0: 0.2, role: 'emotion hub → reward hub' },
      { id: 'L3', from: 'vta', to: 'nucleus_accumbens', w0: 0.3, role: 'good-surprise signal → reward hub' }],
    stages: [
      { label: 'Bell, then food', repeats: 3, sleep: false,
        changes: [{ link: 'L1', dir: 'up', mech: 'dopamine_gated', amount: 0.6 }, { link: 'L2', dir: 'up', mech: 'dopamine_gated', amount: 0.5 }],
        plain: 'Food after the bell is a nice surprise. That surprise lets the bell\'s links get stronger.',
        text: 'Food after the bell is better than expected; the dopamine burst lets the bell\'s connections into the amygdala and nucleus accumbens strengthen (a three-factor rule).' },
      { label: 'The bell alone', repeats: 2, sleep: false,
        changes: [{ link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.3 }],
        plain: 'Now the bell predicts the food, so the food is no longer a surprise. The surprise signal comes at the bell instead.',
        text: 'Once the bell predicts food, the dopamine burst moves to the bell and the response to the food itself shrinks (reward prediction error). An expected reward teaches little.' }],
    takeaway: 'Surprise drives learning: once a reward is expected, it teaches less.',
    takeaway_detail: 'Reward prediction error: dopamine neurons fire for unexpected rewards and shift to the cue once it predicts them (Schultz et al. 1997).',
    rationale: 'Built-in example, written by hand for this app.' },
];

/**
 * Plain, everyday names for every region the app knows, used on screen instead of the science name
 * (which moves to "More"). The app maps ids to these itself, so a language model cannot put
 * "dlPFC" back on screen. Short enough to sit on a 3D label.
 */
export const PLX_PLAIN_NAMES = Object.freeze({
  v1: 'Main vision area', v4: 'Colour vision area', mt_v5: 'Motion vision area', ffa: 'Face area',
  a1: 'Hearing area', wernicke: 'Word area', broca: 'Speech area', s1: 'Body-sense area',
  m1: 'Movement area', ppc: 'Where-things-are area', dlpfc: 'Planning area', vmpfc_ofc: 'Value area',
  acc: 'Mistake-checking area', insula: 'Body-feelings area', corpus_callosum: 'Bridge between halves',
  thalamus: 'Relay station', hypothalamus: 'Body-control hub', amygdala: 'Emotion hub',
  hippocampus: 'Memory hub', striatum: 'Action-choice hub', globus_pallidus: 'Movement brake',
  stn: 'Stop switch', nucleus_accumbens: 'Reward hub', vta: 'Good-surprise signal source',
  substantia_nigra: 'Movement-signal source', cerebellum: 'Balance & timing centre',
  locus_coeruleus: 'Alertness source', raphe_nuclei: 'Mood-signal source',
});

const PLX_SKILL_WORDS = ['ride', 'riding', 'bike', 'bicycle', 'swim', 'swimming', 'drive', 'driving', 'play', 'playing',
  'piano', 'guitar', 'dance', 'dancing', 'type', 'typing', 'throw', 'kick', 'juggle', 'juggling', 'skate', 'skating',
  'ski', 'skiing', 'balance', 'draw', 'drawing', 'write by hand'];
const PLX_ASSOC_WORDS = ['bell', 'reward', 'treat', 'food', 'dog', 'cue', 'habit', 'notification', 'smell',
  'conditioned', 'coffee'];
// Turkish stems (Turkish page only), folded like the text; matched with a left boundary only, because
// Turkish adds its endings to the word ("bisiklete", "köpeğim").
const PLX_SKILL_WORDS_TR = ['bisiklet', 'yüzme', 'yüzmey', 'araba kullan', 'araba sür', 'piyano', 'gitar', 'keman', 'bateri',
  'dans', 'klavye', 'fırlat', 'tekme', 'paten', 'kaykay', 'kayak', 'denge', 'çizim', 'resim yap', 'jonglör', 'tenis',
  'futbol', 'basketbol', 'voleybol', 'yüzücü', 'kas hafıza'];
const PLX_ASSOC_WORDS_TR = ['zil', 'ödül', 'mama', 'köpek', 'köpeğ', 'ipucu', 'alışkanlık', 'bildirim', 'koku', 'şartlan', 'kahve',
  'ikram', 'zili'];

/** Lower-case, Turkish dotted/dotless i mapped by hand, accents stripped — the llmFold approach. */
function plxFold(s) {
  return String(s == null ? '' : s)
    .replace(/İ/g, 'I').replace(/ı/g, 'i')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function plxHits(text, words) {
  let n = 0;
  for (const w of words) {
    const re = new RegExp('(^|[^a-z])' + w.replace(/ /g, '\\s+') + '([^a-z]|$)');
    if (re.test(text)) n++;
  }
  return n;
}

/** Turkish stems: a left word boundary only (the stem may carry any ending). */
function plxHitsTr(text, words) {
  let n = 0;
  for (const w of words) {
    const re = new RegExp('(^|[^a-z])' + plxFold(w).replace(/ /g, '\\s+'));
    if (re.test(text)) n++;
  }
  return n;
}

/**
 * The no-key fallback: count keyword hits and hand back the closest of the three examples. It never
 * pretends to have analysed the reader's words — the title says "Example:".
 * @returns {object} a deep copy of one archetype, with title 'Example: …', source 'local', matchedTo id
 */
export function plxLocalPick(text) {
  const t = plxFold(text);
  const tr = i18nLang() === 'tr';
  const skill = plxHits(t, PLX_SKILL_WORDS) + (tr ? plxHitsTr(t, PLX_SKILL_WORDS_TR) : 0);
  const assoc = plxHits(t, PLX_ASSOC_WORDS) + (tr ? plxHitsTr(t, PLX_ASSOC_WORDS_TR) : 0);
  let id = 'name';
  if (skill > 0 && skill > assoc) id = 'bike';
  else if (assoc > 0 && assoc > skill) id = 'bell';
  return plxTemplate(id);
}

/** A deep copy of one archetype by id (falls back to the first), marked as a hand-written example. */
export function plxTemplate(id) {
  const a = PLX_ARCHETYPES.find((x) => x.id === id) || PLX_ARCHETYPES[0];
  const c = JSON.parse(JSON.stringify(a));
  c.title = i18nT('Example: {title}', { title: a.title });
  c.source = 'local';
  c.matchedTo = a.id;
  return c;
}

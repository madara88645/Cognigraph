// Plasticity mode's built-in stories: three hand-written archetypes in exactly the schema the language
// model is asked for (so they go through the same validator and the same animation), plus the honesty
// fields a template owes the reader. Only the first two are offered as example chips; the third exists
// so the tiny no-key heuristic can cover "a cue predicts a reward". Deliberately small: generating a
// story for the reader's own words is the main path, and it needs their OpenRouter key.

export const PLX_ARCHETYPES = [
  { id: 'name', chip: 'Learning a new name', kind: 'fact',
    title: 'Learning a new friend\'s name',
    evidence_tier: 'human_direct',
    tier_reason: 'That the hippocampus is needed is shown in patients (H.M., Scoville & Milner 1957); the synapse-level LTP picture comes from rodent slices (Bliss & Lømo 1973).',
    caveat: 'Whether memories ever fully stop needing the hippocampus is still debated (standard consolidation vs multiple-trace theory).',
    links: [
      { id: 'L1', from: 'ffa', to: 'hippocampus', w0: 0.2, role: 'the face, into the memory index' },
      { id: 'L2', from: 'wernicke', to: 'hippocampus', w0: 0.2, role: 'the spoken name, into the index' },
      { id: 'L3', from: 'ffa', to: 'wernicke', w0: 0.1, role: 'face to name, cortex to cortex (via temporal relays)' }],
    stages: [
      { label: 'Hearing it once', repeats: 1, sleep: false,
        changes: [{ link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.7 }, { link: 'L2', dir: 'up', mech: 'hebbian_ltp', amount: 0.7 }],
        text: 'Face and name arrive together, so the hippocampus links them: connections used at the same moment get stronger (LTP).' },
      { label: 'Using the name', repeats: 2, sleep: false,
        changes: [{ link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.4 }, { link: 'L2', dir: 'up', mech: 'hebbian_ltp', amount: 0.4 }],
        text: 'Saying the name back (retrieval practice) re-activates the same links and strengthens them further.' },
      { label: 'That night, asleep', repeats: 2, sleep: true,
        changes: [{ link: 'L3', dir: 'up', mech: 'replay_consolidation', amount: 0.6 }],
        text: 'During deep sleep the hippocampus replays the pairing, and the direct cortical link slowly strengthens (systems consolidation).' },
      { label: 'A week later', repeats: 1, sleep: false,
        changes: [{ link: 'L3', dir: 'up', mech: 'hebbian_ltp', amount: 0.3 }, { link: 'L1', dir: 'down', mech: 'ltd', amount: 0.3 }],
        text: 'The cortex can now recall the name more on its own; the hippocampal link is needed less and fades a little.' }],
    takeaway: 'New facts are bound by the hippocampus first, then copied into cortex during sleep.',
    rationale: 'Built-in template, written by hand for this app. It follows the textbook consolidation account.' },

  { id: 'bike', chip: 'Riding a bike', kind: 'skill',
    title: 'Learning to ride a bike',
    evidence_tier: 'animal_inferred',
    tier_reason: 'Cerebellar error-driven learning and dopamine-gated corticostriatal plasticity come mainly from animal studies of eye movements, reaching and lever pressing.',
    caveat: 'Bike riding itself has never been studied synapse by synapse. Inside the cerebellum the change is mostly LTD at parallel-fibre synapses; here it is drawn on the input link.',
    links: [
      { id: 'L1', from: 's1', to: 'cerebellum', w0: 0.4, role: 'balance and touch feedback in (via brainstem)' },
      { id: 'L2', from: 'cerebellum', to: 'm1', w0: 0.2, role: 'timing corrections out (via thalamus)' },
      { id: 'L3', from: 'm1', to: 'striatum', w0: 0.2, role: 'which movement to pick' }],
    stages: [
      { label: 'Wobbly first tries', repeats: 3, sleep: false,
        changes: [{ link: 'L1', dir: 'down', mech: 'error_driven', amount: 0.6 }, { link: 'L3', dir: 'up', mech: 'dopamine_gated', amount: 0.5 }],
        text: 'Each wobble is an error signal; the cerebellum weakens the inputs that led to it. Staying up feels better than expected, so dopamine helps the good choices stick.' },
      { label: 'Getting the hang of it', repeats: 3, sleep: false,
        changes: [{ link: 'L2', dir: 'up', mech: 'hebbian_ltp', amount: 0.5 }, { link: 'L3', dir: 'up', mech: 'dopamine_gated', amount: 0.4 }],
        text: 'Corrections now arrive on time, and the routes that keep you balanced get stronger with every ride.' },
      { label: 'Automatic', repeats: 2, sleep: false,
        changes: [{ link: 'L3', dir: 'up', mech: 'hebbian_ltp', amount: 0.3 }],
        text: 'With enough practice the movement becomes a habit: it runs without needing a reward or much attention.' }],
    takeaway: 'Skills are tuned by errors (cerebellum) and rewards (striatum), not by the hippocampus.',
    rationale: 'Built-in template, written by hand for this app. H.M. could still learn new motor skills (mirror drawing, Milner 1962), which is why this route avoids the hippocampus.' },

  { id: 'bell', chip: null, kind: 'association',
    title: 'Learning that a cue predicts a reward',
    evidence_tier: 'animal_inferred',
    tier_reason: 'Dopamine neurons shift their firing from reward to cue as learning proceeds in monkeys (Schultz et al. 1997); amygdala cue learning comes from rodent conditioning.',
    caveat: 'Human imaging shows similar signals, but the synaptic story is inferred from animals.',
    links: [
      { id: 'L1', from: 'a1', to: 'amygdala', w0: 0.15, role: 'the sound, into the value system' },
      { id: 'L2', from: 'amygdala', to: 'nucleus_accumbens', w0: 0.2, role: 'cue value to motivation' },
      { id: 'L3', from: 'vta', to: 'nucleus_accumbens', w0: 0.3, role: 'dopamine "better than expected"' }],
    stages: [
      { label: 'Bell, then food', repeats: 3, sleep: false,
        changes: [{ link: 'L1', dir: 'up', mech: 'dopamine_gated', amount: 0.6 }, { link: 'L2', dir: 'up', mech: 'dopamine_gated', amount: 0.5 }],
        text: 'Food after the bell is a pleasant surprise; the dopamine burst lets the bell\'s connections strengthen.' },
      { label: 'The bell alone', repeats: 2, sleep: false,
        changes: [{ link: 'L1', dir: 'up', mech: 'hebbian_ltp', amount: 0.3 }, { link: 'L3', dir: 'down', mech: 'dopamine_gated', amount: 0.3 }],
        text: 'Now the bell itself predicts food, so the food is no longer a surprise and the dopamine response to it shrinks.' }],
    takeaway: 'Learning is driven by surprise: once a reward is predicted, it teaches less.',
    rationale: 'Built-in template, written by hand for this app.' },
];

const PLX_SKILL_WORDS = ['ride', 'riding', 'bike', 'bicycle', 'swim', 'swimming', 'drive', 'driving', 'play', 'playing',
  'piano', 'guitar', 'dance', 'dancing', 'type', 'typing', 'throw', 'kick', 'juggle', 'juggling', 'skate', 'skating',
  'ski', 'skiing', 'balance', 'draw', 'drawing', 'write by hand'];
const PLX_ASSOC_WORDS = ['bell', 'reward', 'treat', 'food', 'dog', 'cue', 'habit', 'notification', 'smell',
  'conditioned', 'coffee'];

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

/**
 * The no-key fallback: count keyword hits and hand back the closest of the three templates. It never
 * pretends to have analysed the reader's words — the title says "Template:".
 * @returns {object} a deep copy of one archetype, with title 'Template: …', source 'local', matchedTo id
 */
export function plxLocalPick(text) {
  const t = plxFold(text);
  const skill = plxHits(t, PLX_SKILL_WORDS);
  const assoc = plxHits(t, PLX_ASSOC_WORDS);
  let id = 'name';
  if (skill > 0 && skill > assoc) id = 'bike';
  else if (assoc > 0 && assoc > skill) id = 'bell';
  return plxTemplate(id);
}

/** A deep copy of one archetype by id (falls back to the first), marked as a template. */
export function plxTemplate(id) {
  const a = PLX_ARCHETYPES.find((x) => x.id === id) || PLX_ARCHETYPES[0];
  const c = JSON.parse(JSON.stringify(a));
  c.title = 'Template: ' + a.title;
  c.source = 'local';
  c.matchedTo = a.id;
  return c;
}

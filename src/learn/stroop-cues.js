// One held-out stimulus. Both cues are supplied explicitly, never extracted from pixels.
// The unit learns which cue to choose, not four separate colour names. A reader's
// guesses are kept in the activity state and never passed to the fitting function.
export const CUE_TEST = { word: 'red', ink: 'blue' };

export const CUE_PRIMER = [
  { word: 'green', ink: 'red' },
  { word: 'yellow', ink: 'blue' },
  { word: 'red', ink: 'yellow' },
];

export const CUE_LESSONS = [
  { word: 'blue', ink: 'green' },
  { word: 'green', ink: 'yellow' },
];

// Softmax over [word, ink], cross-entropy loss, learning rate 1. On an
// incongruent card each colour identifies exactly one cue. No update is
// possible when the two cues agree or the label matches neither cue.
export function cueStep(scores, card, label) {
  if (card.word === card.ink || (label !== card.word && label !== card.ink)) return scores;
  const delta = Number(label === card.word) - cueWordShare(scores);
  return { word: scores.word + delta, ink: scores.ink - delta };
}

export function cueWordShare(scores) {
  return 1 / (1 + Math.exp(scores.ink - scores.word));
}

export function cuePrediction(scores, card) {
  if (card.word === card.ink) return card.word;
  if (scores.word === scores.ink) return null;
  return scores.word > scores.ink ? card.word : card.ink;
}

/** Recompute from zero so going back or changing the labels never trains twice. */
export function cueFit(count = 0, rule = 'ink') {
  let scores = { word: 0, ink: 0 };
  for (const card of CUE_PRIMER) scores = cueStep(scores, card, card.word);
  for (const card of CUE_LESSONS.slice(0, Math.max(0, count))) {
    scores = cueStep(scores, card, card[rule]);
  }
  return scores;
}

export const CUE_PAGES = ['ink', 'word', 'vision', 'conflict', 'goal', 'model', 'first', 'second', 'retest'];

export function cueBegin() {
  return { page: 'ink', answers: {}, rule: 'ink' };
}

/** All navigation is explicit. An answer locks until Back. No clock or storage. */
export function cueAdvance(state, action) {
  const { page, answers } = state;
  const i = CUE_PAGES.indexOf(page);
  const reading = page === 'ink' || page === 'word';
  if (action === 'restart') return cueBegin();
  if (action === 'back') {
    if (reading && answers[page]) {
      const rest = { ...answers };
      delete rest[page];
      return { ...state, answers: rest };
    }
    if (i > 0) return { ...state, page: CUE_PAGES[i - 1], rule: 'ink' };
  }
  if (reading && !answers[page]) {
    if (['red', 'blue', 'yellow', 'green'].includes(action)) {
      return { ...state, answers: { ...answers, [page]: action } };
    }
    return state;
  }
  if (page === 'retest' && (action === 'word' || action === 'ink')) return { ...state, rule: action };
  if (action === 'next' && i >= 0 && i < CUE_PAGES.length - 1) return { ...state, page: CUE_PAGES[i + 1] };
  return state;
}

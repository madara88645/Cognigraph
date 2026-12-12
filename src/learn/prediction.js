// One artificial neuron, one cue (bell, x=1), no bias. The outcome sequence
// changes once. Its labels, never the reader's guesses, train the neuron.
const PREDICT_FOOD = [1, 1, 1, 1, 0, 0, 0, 0];
// The second example recodes the same binary observation as finishing a song.
// Change only the final three outcomes so the two histories agree through song 5.
const PREDICT_EXCEPTION = [1, 1, 1, 1, 0, 1, 1, 1];
export const PREDICT_COUNT = PREDICT_FOOD.length;
export const PREDICT_RATES = [.5, 1.6, 3.2];

export function predictStart() {
  return { guesses: [], phase: 'guess', speed: 1 };
}

// A guess commits exactly one observation. Changing the learning rate at
// the end replays the same outcomes without modifying the human record.
export function predictAdvance(state, action) {
  const { guesses, phase } = state;
  if (action === 'restart') return predictStart();
  if (phase === 'guess' && guesses.length < PREDICT_COUNT && (action === 'yes' || action === 'no')) {
    return { ...state, phase: 'feedback', guesses: [...guesses, action === 'yes' ? 1 : 0] };
  }
  if (phase === 'feedback' && action === 'next') {
    return { ...state, phase: guesses.length === PREDICT_COUNT ? 'review' : 'guess' };
  }
  if (phase === 'review' && action === 'music') return { ...state, phase: 'music', skips: 1 };
  if (phase === 'music') {
    if (action === 'back') return { guesses, speed: state.speed, phase: 'review' };
    if (action === 'once' || action === 'repeat') return { ...state, skips: action === 'once' ? 1 : 4 };
  }
  if (phase === 'review' || phase === 'music') {
    const speed = ['slow', 'normal', 'fast'].indexOf(action);
    if (speed !== -1) return { ...state, speed };
  }
  return state;
}

function predictProbability(w) { return 1 / (1 + Math.exp(-w)); }

export function predictHistory({ guesses, speed, phase, skips }) {
  const rate = PREDICT_RATES[speed];
  const music = phase === 'music';
  const labels = music && skips === 1 ? PREDICT_EXCEPTION : PREDICT_FOOD;
  let weight = 0;
  return labels.slice(0, guesses.length).map((outcome, i) => {
    const guess = music ? null : guesses[i];
    const before = predictProbability(weight);
    const error = outcome - before;
    const oldWeight = weight;
    // Gradient descent on binary cross entropy with a sigmoid output.
    weight += rate * error;
    return { guess, outcome, before, after: predictProbability(weight), error, oldWeight, weight, rate };
  });
}

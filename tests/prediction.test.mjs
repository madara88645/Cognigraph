import test from 'node:test';
import assert from 'node:assert/strict';
import { predictAdvance, predictStart, predictHistory, PREDICT_COUNT, PREDICT_RATES } from '../src/learn/prediction.js';

function play(choices) {
  let s = predictStart();
  for (const choice of choices) s = predictAdvance(predictAdvance(s, choice), 'next');
  return s;
}

test('the first outcome trains a single sigmoid weight after the prediction', () => {
  const s = predictAdvance(predictStart(), 'no');
  assert.equal(s.phase, 'feedback');
  const [row] = predictHistory(s);
  assert.equal(row.guess, 0);
  assert.equal(row.outcome, 1);
  assert.equal(row.before, .5);
  assert.equal(row.error, .5);
  assert.equal(row.oldWeight, 0);
  assert.equal(row.weight, .8);
  assert.ok(Math.abs(row.after - .6899744811) < 1e-9);
});

test('taps cannot skip a prediction, reveal two outcomes, or change live training', () => {
  const s = predictStart();
  assert.equal(predictAdvance(s, 'next'), s);
  assert.equal(predictAdvance(s, 'fast'), s);
  assert.deepEqual(predictHistory(s), []);
  const t = predictAdvance(s, 'yes');
  assert.equal(predictAdvance(t, 'no'), t);
  assert.deepEqual(s.guesses, []);
  assert.equal(predictAdvance(t, 'next').phase, 'guess');
});

test('only observed outcomes train the model. Predictions have no access to future labels', () => {
  const positive = predictHistory(play(Array(PREDICT_COUNT).fill('yes')));
  const negative = predictHistory(play(Array(PREDICT_COUNT).fill('no')));
  assert.equal(positive.length, 8);
  assert.deepEqual(positive.map(r => r.outcome), [1,1,1,1,0,0,0,0]);
  positive.forEach((row, i) => {
    assert.equal(row.before, i ? positive[i - 1].after : .5);
    assert.equal(row.weight, negative[i].weight);
    assert.equal(row.after > row.before, i < 4);
    assert.ok(row.after > 0 && row.after < 1);
  });
  assert.ok(positive[3].error < positive[0].error);
  assert.ok(Math.abs(positive[4].error) > positive[0].error);
});

test('review replays alternate rates on the same data. A restart clears the round and weight', () => {
  const s = play(['yes','no','yes','yes','yes','no','no','no']);
  assert.equal(s.phase, 'review');
  assert.equal(predictAdvance(s, 'yes'), s);
  const rows = ['slow','normal','fast'].map((k, i) => {
    const replay = predictAdvance(s, k);
    assert.deepEqual(replay.guesses, s.guesses);
    const data = predictHistory(replay);
    assert.equal(data[0].rate, PREDICT_RATES[i]);
    return data;
  });
  assert.deepEqual(rows.map(a => a.findIndex((r, i) => i >= 4 && r.before < .5)), [7,6,5]);
  assert.deepEqual(predictAdvance(s, 'restart'), predictStart());
});

test('music changes the evidence, never the reader’s guesses or earlier predictions', () => {
  const start = predictStart();
  assert.equal(predictAdvance(start, 'music'), start);
  const s = play(['no','yes','yes','yes','no','yes','no','yes']);
  const music = predictAdvance(s, 'music');
  const once = predictHistory(music);
  const repeated = predictHistory(predictAdvance(music, 'repeat'));
  assert.deepEqual(once.map(r => r.outcome), [1,1,1,1,0,1,1,1]);
  assert.ok(once.every(r => r.guess === null));
  assert.deepEqual(once.slice(0, 5), repeated.slice(0, 5));
  assert.equal(once[5].before, repeated[5].before);
  assert.ok(once[5].after > .5 && repeated[5].after < .5);
  assert.deepEqual(repeated.map(r => r.after), predictHistory(s).map(r => r.after));
  assert.deepEqual(predictAdvance(music, 'back'), s);
});

test('the rate changes the reaction to one skipped song and to a persistent change', () => {
  const music = predictAdvance(play(Array(PREDICT_COUNT).fill('no')), 'music');
  const fast = predictAdvance(music, 'fast'), slow = predictAdvance(music, 'slow');
  assert.ok(predictHistory(fast)[4].after < .5);
  assert.ok(predictHistory(slow)[4].after > .5);
  const skips = state => predictHistory(predictAdvance(state, 'repeat')).at(-1).after;
  assert.ok(skips(fast) < skips(slow));
  assert.equal(predictAdvance(fast, 'back').speed, fast.speed);
  assert.deepEqual(predictAdvance(fast, 'restart'), predictStart());
});

// The teaching chart shows the artificial neuron's probabilities. The brain
// illustrates the cue and reward circuitry and is never driven by the weights.
import { PREDICT_COUNT, predictHistory } from '../learn/prediction.js';
import { i18nT, i18nN, i18nLang } from '../lib/i18n.js';

function plcPercent(p) {
  const n = i18nN(100 * p);
  return i18nLang() === 'tr' ? '%' + n : n + '%';
}

function plcChart(rows, music = false) {
  const label = music ? i18nT('Chance of finishing the next song') : i18nT('Model’s estimate of food arriving');
  const points = [.5, ...rows.map(r => r.after)];
  const p = points.at(-1);
  const xy = (x, y) => (14 + x * 40) + ',' + (80 - y * 72).toFixed(2);
  const path = points.map((v, i) => xy(i, v)).join(' ');
  const ticks = Array.from({ length: PREDICT_COUNT + 1 }, (_, i) => {
    const x = 14 + i * 40;
    const change = i === 5 && rows.length >= 5 ? ' class="plc-shift"' : '';
    return `<path${change} d="M${x},8v72"/><text x="${x}" y="98">${i}</text>`;
  }).join('');
  const dots = points.map((v, i) => `<circle transform="translate(${xy(i, v)})" r="${i === rows.length ? 4 : 2.5}"/>`).join('');
  return `<figure class="plc-plot">
    <figcaption><span>${label}</span><b>${rows.length ? `<small>${plcPercent(rows.at(-1).before)} → </small>` : ''}${plcPercent(p)}</b></figcaption>
    <svg viewBox="0 0 348 103" role="img" aria-label="${i18nT('Model estimate after each round, starting at 50%')} (${points.map(plcPercent).join(', ')})">
      <defs><linearGradient id="plc-wash" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      <g class="plc-grid">${ticks}</g>
      <path d="M14 44H334" stroke="currentColor" stroke-opacity=".42" stroke-dasharray="3 4"/>
      <polygon points="14,80 ${path} ${xy(rows.length, 0)}" fill="url(#plc-wash)"/>
      <polyline points="${path}" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/>
      <g fill="currentColor">${dots}</g>
    </svg></figure>`;
}

function plcInsight(n) {
  if (n === 1) return i18nT('One meal raised the model’s estimate. Your first guess could also draw on past experience.');
  if (n === 3) return i18nT('You may already expect food when you hear the bell. The artificial neuron expresses its expectation as a number.');
  if (n <= 4) return i18nT('The same meal changes the estimate less each time. The prediction is already close.');
  if (n === 5) return i18nT('The pattern changed. The model expected food, so missing it caused a large correction.');
  if (n === 6) return i18nT('Now the model expects no food. When did you change your mind?');
  return i18nT('Each new outcome still matters, but the prediction error is shrinking again.');
}

function plcDetails(r, music) {
  return `<details class="more plc-math"><summary>${i18nT('How did it learn?')}</summary>
    ${music ? `<p>${i18nT('The same neuron starts over. One genre is the cue. Finishing a song counts as 1 and skipping counts as 0. It updates the weight after each track, exactly as it did for the bell.')}</p>`
      : `<p>${i18nT('One artificial neuron hears the same bell each time. Its input is always 1. It starts with weight 0 and a 50% estimate.')}</p>
    <p>${i18nT('Food counts as 1 and no food as 0. The model subtracts its estimate from that outcome, then adds the error times the learning rate to its weight.')}</p>`}
    <p class="plc-formula">p = 1 / (1 + exp(−w))<br>w′ = w + η × (y − p)</p>
    ${r ? `<p>${i18nT('Last update with learning rate {rate} and error {error}. The weight went from {old} to {next}.',
      { rate: i18nN(r.rate, 2), error: i18nN(r.error, 2), old: i18nN(r.oldWeight, 2), next: i18nN(r.weight, 2) })}</p>` : ''}
    <p>${i18nT('In people, attention, memory and prior experience also shape expectations. The picture shows example brain areas. Only the artificial neuron uses this equation.')}</p>
    <p>${i18nT('The model runs on this device. Your guesses stay in this exercise.')}</p>
  </details>`;
}

function plcRateButtons(speed) {
  const choices = [i18nT('Slow'), i18nT('Medium'), i18nT('Fast')];
  const rates = ['slow', 'normal', 'fast'].map((id, i) =>
    `<button class="text-btn" type="button" data-act="pred-${id}" aria-pressed="${i === speed}">${choices[i]}</button>`).join('');
  return `<div class="plc-speeds" role="group" aria-label="${i18nT('Learning rate')}"><span>${i18nT('Learning rate')}</span>${rates}</div>`;
}

// Apply the same rule to a new setting. The signal is an observed action,
// which gives the model no way to tell why a song was skipped.
function plcMusic(rows, state) {
  const once = state.skips === 1;
  const change = i18nT('After the first skip, the estimate fell from {a} to {b}.', {
    a: plcPercent(rows[4].before), b: plcPercent(rows[4].after),
  });
  return `<h2 class="plc-title">${i18nT('Did your music taste change?')}</h2>
    <p>${i18nT('Imagine finishing four songs of the same genre. Now skip one and finish the next three, or skip all four.')}</p>
    <div class="plc-skips" role="group" aria-label="${i18nT('Listening pattern')}">
      <button class="text-btn" type="button" data-act="pred-once" aria-pressed="${once}">${i18nT('Skip one')}</button>
      <button class="text-btn" type="button" data-act="pred-repeat" aria-pressed="${!once}">${i18nT('Skip four')}</button>
    </div>
    ${plcRateButtons(state.speed)}
    ${plcChart(rows, true)}
    <p class="plc-lesson" aria-live="polite">${change} ${once
      ? i18nT('A fast learner can overreact to a single skip. You might just have taken a call.')
      : i18nT('If the change lasts, a faster learner picks up the new pattern sooner.')}</p>
    <button class="text-btn primary" type="button" data-act="pred-back">${i18nT('Back to my results')}</button>`;
}

function plcReview(rows, speed) {
  const correct = rows.slice(4).filter(r => r.guess === r.outcome).length;
  const switched = rows.findIndex((r, i) => i >= 4 && r.before < .5) + 1;
  const line = (name, cells) => `<tr><th scope="row">${name}</th>${cells.map(x => `<td>${x}</td>`).join('')}</tr>`;
  return `<h2 class="plc-title">${i18nT('What changed after round four?')}</h2>
    <p>${i18nT('You predicted no food in {count} of the last four rounds. At this speed the model first favoured no food in round {n}.', { count: correct, n: switched })}</p>
    ${plcRateButtons(speed)}
    ${plcChart(rows)}
    <p class="plc-lesson">${speed === 0 ? i18nT('Small updates let earlier experience linger. The model takes longer to change its prediction.')
      : speed === 2 ? i18nT('Large updates pick up a change quickly. A single exception can also mislead the model.')
        : i18nT('Try another learning rate. The same eight meals and omissions can produce different expectations.')}</p>
    <button class="text-btn primary" type="button" data-act="pred-music">${i18nT('Try it with music')}</button>
    <button class="link-btn" type="button" data-act="pred-restart">${i18nT('Try again')}</button>
    <button class="link-btn" type="button" data-act="pred-story">${i18nT('See the bell story in the brain')}</button>
    <details class="more plc-record"><summary>${i18nT('All eight predictions')}</summary>
    <table class="plc-table">
      <thead><tr><th>${i18nT('Round')}</th>${rows.map((_, i) => `<th scope="col">${i+1}</th>`).join('')}</tr></thead>
      <tbody>${line(i18nT('Your guess'), rows.map(r => r.guess ? '+' : '−'))}
      ${line(i18nT('Food'), rows.map(r => r.outcome ? '+' : '−'))}
      ${line(i18nT('Model'), rows.map(r => plcPercent(r.before)))}</tbody>
    </table>
    <p class="plc-note">${i18nT('+ means food, − means no food. Each percentage is the model’s estimate before the result.')}</p></details>`;
}

export function plcHtml(state) {
  const rows = predictHistory(state);
  const n = rows.length, r = rows[n - 1];
  const guessing = state.phase === 'guess', review = state.phase === 'review', music = state.phase === 'music';
  const index = String(n + Number(guessing)).padStart(2, '0');
  const top = `<div class="plc-head">
    <button class="link-btn" data-act="pred-home" type="button">${i18nT('← Stories')}</button>
    <span>${i18nT('You and AI')}</span><span>${index} / ${String(PREDICT_COUNT).padStart(2, '0')}</span></div>`;
  let content;
  if (music) content = plcMusic(rows, state);
  else if (review) content = plcReview(rows, state.speed);
  else if (guessing) {
    content = `<h2 class="plc-title">${i18nT('A bell rings. Will food follow?')}</h2>
      <p>${n ? i18nT('Make your next prediction. The model learns from the outcomes, independently of your choices.')
        : i18nT('Imagine hearing the same bell eight times. Make a prediction each time and see how a single artificial neuron learns alongside you.')}</p>
      <div class="plc-guess">
        <button class="text-btn" type="button" data-act="pred-yes">${i18nT('Food will come')}</button>
        <button class="text-btn" type="button" data-act="pred-no">${i18nT('No food')}</button>
      </div>
      ${n ? plcChart(rows) : ''}`;
  } else {
    const title = r.outcome ? i18nT('Food arrived.') : i18nT('No food this time.');
    const answer = r.guess ? i18nT('You expected food.') : i18nT('You expected no food.');
    content = `<h2 class="plc-title">${title}</h2><p><strong>${answer}</strong> ${plcInsight(n)}</p>
      ${plcChart(rows)}
      <button class="text-btn primary" type="button" data-act="pred-next">${n < PREDICT_COUNT ? i18nT('Next bell') : i18nT('Compare your predictions')} →</button>`;
  }
  return `<div class="plas-body plc-body${review || music ? ' plc-review' : ''}">${top}${content}
    <p class="plc-note">${music ? i18nT('These are invented listening histories. The model only sees finishes and skips.')
      : i18nT('Brain areas are illustrative. The numbers describe only the artificial neuron.')}</p>
    ${plcDetails(r, music)}</div>`;
}

// Reader-paced companion to the timed Stroop lab. Keep presentation separate
// from the state machine so the film and the app can use the same calculations.
import { CUE_TEST, CUE_LESSONS, CUE_PRIMER, cueFit, cueWordShare, cuePrediction } from '../learn/stroop-cues.js';
import { LAB_COLORS } from '../lab/stroop.js';
import { i18nT, i18nTK } from '../lib/i18n.js';

function pwCueColor(id) { return LAB_COLORS.find((c) => c.id === id); }
function pwCueName(id) { return i18nTK(pwCueColor(id).word); }

function pwCueCard(card, small = false) {
  const word = pwCueName(card.word);
  const ink = pwCueName(card.ink);
  const label = i18nT('The word {word} in {ink} ink', { word, ink });
  return `<div role="img" aria-label="${label}" class="cue-stimulus${small ? ' cue-small' : ''}" style="color:${pwCueColor(card.ink).hex}" dir="ltr">${word}</div>`;
}

function pwCueButton(action, text, cls = '') {
  return `<button class="text-btn ${cls}" type="button" data-cue="${action}">${text}</button>`;
}

function pwCueNav(next) {
  return `<div class="cue-nav">${pwCueButton('back', i18nT('Back'), 'cue-back')}
    ${pwCueButton('next', next, 'primary')}</div>`;
}

function pwCueTask(state) {
  const ink = state.page === 'ink';
  const answer = state.answers[state.page];
  const target = CUE_TEST[state.page];
  const right = target === answer;
  const prompt = ink ? i18nT('Name the ink colour') : i18nT('Read the word');
  const next = ink ? i18nT('Switch the rule') : i18nT('Explore the brain');
  const choices = LAB_COLORS.map((c) => pwCueButton(c.id, `<kbd aria-hidden="true">${c.key.toUpperCase()}</kbd>${i18nTK(c.word)}`, 'cue-answer')).join('');
  const result = answer && (right
    ? i18nT('Correct. You chose {answer}.', { answer: pwCueName(answer) })
    : ink ? i18nT('You chose {answer}. The ink is {ink}.', { answer: pwCueName(answer), ink: pwCueName(target) })
      : i18nT('You chose {answer}. The word is {word}.', { answer: pwCueName(answer), word: pwCueName(target) }));
  return {
    title: prompt, kicker: ink ? i18nT('Stroop · Your turn') : i18nT('Stroop · Same card'),
    html: `${pwCueCard(CUE_TEST)}
      ${answer
        ? `<div class="cue-response"><p class="${right ? 'cue-yes' : 'cue-no'}" role="status">${result}</p>${pwCueNav(next)}</div>`
        : `<div class="cue-answers" role="group" aria-label="${prompt}">${choices}</div>${ink ? '' : pwCueButton('back', i18nT('Back'), 'cue-task-back')}`}`,
  };
}

function pwCueBrain(state, lesions) {
  const ink = pwCueName(CUE_TEST.ink), word = pwCueName(CUE_TEST.word);
  let title, text, extra, next, regions;
  if (state.page === 'vision') {
    title = i18nT('One card, two clues');
    text = i18nT('Visual areas help you see both the {ink} ink and the shapes of the letters. The picture stayed the same.', { ink });
    extra = i18nT('The primary visual cortex (V1) responds to features such as edges. V4 is one of several areas involved in colour perception. Its boundary here is approximate.');
    next = i18nT('Why do we hesitate?');
    regions = ['v1', 'v4'];
  } else if (state.page === 'conflict') {
    title = i18nT('The Stroop effect');
    text = i18nT('Reading {word} can slow you down when you try to say {ink}. The anterior cingulate cortex helps detect the conflict.', { word, ink });
    extra = i18nT('We often read familiar words automatically. To measure interference, compare many matching and mismatching trials. A single card cannot tell you how much you slowed down.');
    next = i18nT('How do we choose?');
    regions = ['acc'];
  } else {
    title = i18nT('Keeping the goal in mind');
    text = i18nT('Prefrontal networks help you focus on the rule. For the ink, say {ink}. For the word, say {word}.', { word, ink });
    extra = i18nT('The dorsolateral prefrontal cortex helps maintain a task goal. These areas work together with others, often at the same time.');
    next = i18nT('Try it with AI');
    regions = ['dlpfc'];
  }
  const off = regions.some((id) => lesions && lesions.has(id));
  const flag = off ? i18nT('A highlighted area is switched off in Atlas. This explanation describes its usual role.')
    : i18nT('Illustration only. Your brain activity is not measured.');
  return {
    title, kicker: i18nT('Stroop · The brain'), regions,
    html: `${pwCueCard(CUE_TEST, true)}<p>${text}</p>
      <p class="cue-note">${flag}</p>${pwCueNav(next)}
      <details class="more cue-detail"><summary>${i18nT('Research behind this view')}</summary>
        <p>${extra}</p><p>${i18nT('The order is for teaching. The highlights show selected regions, with no timing information.')}</p>
        <cite>Stroop (1935) · MacDonald et al. (2000)</cite></details>`,
  };
}

function pwCueScale(scores) {
  const word = Math.round(cueWordShare(scores) * 100);
  return `<div class="cue-scale">
    <div class="cue-split"><span>${i18nT('Word {n}%', { n: word })}</span><span>${i18nT('Ink {n}%', { n: 100 - word })}</span></div>
    <div class="cue-track" aria-hidden="true"><i style="width:${word}%"></i></div></div>`;
}

function pwCueModelInfo() {
  const primers = CUE_PRIMER.map((c) => `<div>${pwCueCard(c, true)}<span aria-hidden="true">→</span><strong>${pwCueName(c.word)}</strong></div>`).join('');
  return `<details class="more cue-detail"><summary>${i18nT('How this model learns')}</summary>
    <p>${i18nT('The model receives the word and ink as two colour names. It cannot see the image. We first marked the word as correct on these cards.')}</p>
    <div class="cue-primers">${primers}</div>
    <p>${i18nT('Two scores start at zero. Softmax converts them to choice probabilities. After each example, the model adds 1 minus the probability of the correct clue to its score and subtracts the same amount from the other score.')}</p>
    <p>${i18nT('The model picks the more likely clue. The percentages belong to this model alone. It never trains on your answers or the first card.')}</p></details>`;
}

function pwCueResults(state) {
  const rows = ['ink', 'word'].map((rule) => {
    const target = cuePrediction(cueFit(CUE_LESSONS.length, rule), CUE_TEST);
    return `<tr><th scope="row">${rule === 'ink' ? i18nT('Ink colour') : i18nT('Word')}</th>
      <td>${pwCueName(state.answers[rule])}</td><td>${pwCueName(target)}</td></tr>`;
  }).join('');
  return `<details class="more cue-detail"><summary>${i18nT('Compare your answers')}</summary>
    <p>${i18nT('On the first card, you got two instructions. The model saw the two practice cards labelled by ink in one run and by word in the other.')}</p>
    <table class="cue-report"><thead><tr>
      <th scope="col">${i18nT('Rule')}</th><th scope="col">${i18nT('Your answer')}</th><th scope="col">${i18nT('Model')}</th>
    </tr></thead><tbody>${rows}</tbody></table>
    <p>${i18nT('This card was untimed. To compare your reaction times across many cards, use the keyboard test.')}</p>
    ${pwCueButton('timed', i18nT('Timed Stroop test · keyboard'))}
    ${pwCueModelInfo()}</details>`;
}

function pwCueModel(state) {
  const retest = state.page === 'retest';
  const training = state.page === 'first' || state.page === 'second';
  const count = retest ? CUE_LESSONS.length : state.page === 'second' ? 1 : 0;
  const card = training ? CUE_LESSONS[count] : CUE_TEST;
  const scores = cueFit(count, state.rule);
  const guess = pwCueName(cuePrediction(scores, card));
  const label = pwCueName(card.ink);
  const title = retest ? i18nT('Back to the first card')
    : training ? i18nT('Teach the ink colour') : i18nT('Which clue will AI use?');
  const kicker = training ? i18nT('AI · Example {n} of 2', { n: count + 1 }) : i18nT('Stroop · A small AI model');
  const result = i18nT('Model picks {guess}', { guess });
  let text, actions;
  if (retest) {
    const ink = state.rule === 'ink';
    text = ink
      ? i18nT('You can switch by following a new instruction. This model switched after two examples labelled by ink.')
      : i18nT('With the same two examples labelled by word, the model keeps reading the word. Only the labels changed.');
    const controls = ['ink', 'word'].map((id) => `<button type="button" class="text-btn" data-cue="${id}" aria-pressed="${id === state.rule}">${id === 'ink' ? i18nT('By ink') : i18nT('By word')}</button>`).join('');
    actions = `<div class="cue-labels">${i18nT('Label those two examples')}</div>
      <div class="cue-toggle" role="group" aria-label="${i18nT('Label those two examples')}">${controls}</div>
      <div class="cue-nav">${pwCueButton('back', i18nT('Back'), 'cue-back')}${pwCueButton('restart', i18nT('Start over'), 'cue-back')}${pwCueButton('close', i18nT('Done'), 'primary')}</div>`;
  } else {
    text = training
      ? (count === 0
        ? i18nT('A different card. This time we mark the ink as correct. Watch how the probabilities change.')
        : i18nT('The word still has a slight lead. Label one more card by its ink, then try the first card again.'))
      : i18nT('We gave it two clues, the word and the ink. On three other cards we taught it to choose the word. Can we change its answer?');
    actions = pwCueNav(training ? i18nT('Teach {label}', { label }) : i18nT('Show new examples'));
  }
  return {
    title, kicker,
    html: `<div class="cue-pair">${pwCueCard(card, true)}<span aria-hidden="true">→</span><strong role="status">${result}</strong></div>
      ${pwCueScale(scores)}<p>${text}</p>${actions}${retest ? pwCueResults(state) : pwCueModelInfo()}`,
  };
}

export function pwCuePage(state, lesions) {
  if (state.page === 'ink' || state.page === 'word') return pwCueTask(state);
  if (['vision', 'conflict', 'goal'].includes(state.page)) return pwCueBrain(state, lesions);
  return pwCueModel(state);
}

import { Converter } from './vendor/opencc-t2cn.js';

const simplify = Converter({ from: 'twp', to: 'cn' });
const pair = { from: 'zh', to: 'en' };
const pending = new Map();
let worker, model, idleTimer, nextId = 0, active = 0;

function stop(error) {
  worker?.terminate();
  worker = model = undefined;
  for (const { reject, timer } of pending.values()) {
    clearTimeout(timer);
    reject(error);
  }
  pending.clear();
}

function run(name, ...args) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => stop(new Error('translation timed out')), 120_000);
    pending.set(id, { resolve, reject, timer });
    worker.postMessage({ id, name, args });
  });
}

async function load() {
  worker = new Worker('vendor/bergamot/translator-worker.js');
  worker.addEventListener('message', ({ data }) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    clearTimeout(request.timer);
    if (data.error) request.reject(new Error(data.error.message));
    else request.resolve(data.result);
  });
  worker.addEventListener('error', () => stop(new Error('translation worker failed')));
  const [weights, shortlist, vocab] = await Promise.all([
    fetch('models/model.bin').then(response => response.arrayBuffer()),
    fetch('models/lex.bin').then(response => response.arrayBuffer()),
    fetch('models/vocab.spm').then(response => response.arrayBuffer()),
    run('initialize', { cacheSize: 0 }),
  ]);
  await run('loadTranslationModel', pair, { model: weights, shortlist, vocabs: [vocab] });
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'XUA_TRANSLATE_LOCAL' || sender.id !== chrome.runtime.id || sender.tab) return false;
  clearTimeout(idleTimer);
  active++;
  model ||= load().catch(error => {
    stop(error);
    throw error;
  });
  model
    .then(() => run('translate', {
      models: [pair],
      texts: message.paragraphs.map(text => ({ text: simplify(text), html: false })),
    }))
    .then(results => respond({ translations: results.map(result => result.target.text) }),
      () => respond({ error: 'engine' }))
    .finally(() => {
      active--;
      if (active === 0) idleTimer = setTimeout(() => stop(new Error('idle')), 60_000);
    });
  return true;
});

const offscreen = 'translation/offscreen.html';
let creatingDocument;

async function ensureDocument() {
  const page = chrome.runtime.getURL(offscreen);
  const exists = typeof chrome.runtime.getContexts === 'function'
    ? (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [page] })).length > 0
    : await chrome.offscreen.hasDocument();
  if (exists) return;
  creatingDocument ||= chrome.offscreen.createDocument({
    url: offscreen,
    reasons: ['WORKERS'],
    justification: 'Run the packaged translation model in a local worker.',
  }).finally(() => { creatingDocument = undefined; });
  await creatingDocument;
}

function fromComposer(sender) {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.url) return false;
  if (sender.url === chrome.runtime.getURL('suite/index.html#studio')) return true;
  try {
    const { origin } = new URL(sender.url);
    return origin === 'https://x.com' || origin === 'https://twitter.com';
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'XUA_TRANSLATE_DRAFT' || !fromComposer(sender)) return false;
  const { paragraphs } = message;
  if (!Array.isArray(paragraphs) || !paragraphs.length || paragraphs.length > 6000
      || paragraphs.some(value => typeof value !== 'string' || !value || !/\p{Script=Han}/u.test(value))
      || paragraphs.reduce((total, value) => total + value.length, 0) > 25_000) {
    respond({ error: 'invalid' });
    return false;
  }
  ensureDocument()
    .then(() => chrome.runtime.sendMessage({ type: 'XUA_TRANSLATE_LOCAL', paragraphs }))
    .then(result => respond(result ?? { error: 'engine' }), () => respond({ error: 'engine' }));
  return true;
});

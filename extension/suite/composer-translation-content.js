(() => {
  const translation = globalThis.XSuiteComposerTranslation;
  if (!translation || globalThis.__xuaComposerTranslationAttached) return;
  globalThis.__xuaComposerTranslationAttached = true;

  const editors = [
    '[data-testid^="tweetTextarea_"][contenteditable="true"]',
    '[data-testid^="tweetTextarea_"] [contenteditable="true"]',
    '[data-testid="dmComposerTextInput"]:is(textarea, [contenteditable="true"])',
    '[data-testid="dmComposerTextInput"] :is(textarea, [contenteditable="true"])',
    '[role="dialog"] .DraftEditor-root [role="textbox"][contenteditable="true"]',
  ].join(',');
  const mounts = new Map();
  let frame;

  function scan() {
    frame = undefined;
    for (const [editor, control] of mounts) {
      if (editor.isConnected && control.bar.isConnected) continue;
      control.dispose();
      mounts.delete(editor);
    }
    for (const editor of document.querySelectorAll(editors)) {
      if (editor.parentElement?.isContentEditable || mounts.has(editor)) continue;
      const anchor = editor.closest('[data-testid$="RichTextInputContainer"], .DraftEditor-root') || editor;
      mounts.set(editor, translation.mount(editor, anchor));
    }
    for (const control of mounts.values()) control.refresh();
  }

  const observer = new MutationObserver(records => {
    if (frame !== undefined || records.every(record => record.target.parentElement?.closest('.xua-translate') || record.target.closest?.('.xua-translate'))) return;
    frame = requestAnimationFrame(scan);
  });
  observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
  scan();
})();

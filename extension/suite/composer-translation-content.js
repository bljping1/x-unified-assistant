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
  const actionButton = [
    '[data-testid="tweetButton"]',
    '[data-testid="tweetButtonInline"]',
    '[data-testid="dmComposerSendButton"]',
  ].join(',');
  const mounts = new Map();
  let frame;

  function placement(editor, composerEditors) {
    const field = editor.closest('[data-testid$="RichTextInputContainer"], .DraftEditor-root') || editor;
    const boundary = editor.closest('[role="dialog"], main');
    for (let root = field.parentElement; root && root !== document.body; root = root.parentElement) {
      if (composerEditors.some(other => other !== editor && root.contains(other))) break;
      const actions = root.querySelectorAll(actionButton);
      if (actions.length === 1) {
        const publish = actions[0];
        const toolbar = publish.closest('[data-testid="toolBar"]');
        const actionGroup = toolbar && Array.from(toolbar.children).find(child => child.contains(publish));
        return actionGroup || publish;
      }
      if (root === boundary) break;
    }
    return field;
  }

  function scan() {
    frame = undefined;
    const composerEditors = Array.from(document.querySelectorAll(editors))
      .filter(editor => !editor.parentElement?.isContentEditable);
    for (const [editor, control] of mounts) {
      if (composerEditors.includes(editor)) continue;
      control.dispose();
      mounts.delete(editor);
    }
    for (const editor of composerEditors) {
      const anchor = placement(editor, composerEditors);
      const control = mounts.get(editor);
      if (control) {
        control.place(anchor, true);
        control.refresh();
      } else {
        mounts.set(editor, translation.mount(editor, anchor, true));
      }
    }
  }

  const observer = new MutationObserver(records => {
    if (frame !== undefined || records.every(record => record.target.parentElement?.closest('.xua-translate') || record.target.closest?.('.xua-translate'))) return;
    frame = requestAnimationFrame(scan);
  });
  observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['contenteditable', 'data-testid'] });
  scan();
})();

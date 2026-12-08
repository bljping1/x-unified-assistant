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
  let frame, layerFrame;

  function lower({ bar, slot }) {
    if (!bar.hasAttribute('popover')) return;
    if (bar.matches(':popover-open')) bar.hidePopover();
    bar.removeAttribute('popover');
    slot.style.removeProperty('min-height');
  }

  function syncLayers() {
    layerFrame = undefined;
    if (typeof HTMLElement.prototype.showPopover !== 'function') return;
    const dialog = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]'))
      .findLast(node => node.getClientRects().length && !node.closest('[aria-hidden="true"], [inert]'));
    for (const [editor, control] of mounts) {
      const { bar, slot } = control;
      if (!slot.classList.contains('xua-translate--footer') || (dialog && !dialog.contains(editor))) {
        lower(control);
        continue;
      }
      const button = bar.querySelector('button:not([hidden])');
      const box = button?.getBoundingClientRect();
      const stack = box ? document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2) : [];
      const slotIndex = stack.indexOf(slot);
      const covered = slotIndex >= 0 && stack.slice(0, slotIndex).some(node => !slot.contains(node));
      if (!covered) {
        lower(control);
        continue;
      }
      const boxInFooter = slot.getBoundingClientRect();
      if (!bar.hasAttribute('popover')) {
        slot.style.minHeight = boxInFooter.height + 'px';
        bar.setAttribute('popover', 'manual');
      }
      bar.style.setProperty('--xua-left', boxInFooter.left + 'px');
      bar.style.setProperty('--xua-top', boxInFooter.top + 'px');
      bar.style.setProperty('--xua-width', boxInFooter.width + 'px');
      if (!bar.matches(':popover-open')) bar.showPopover();
    }
  }

  function scheduleLayers() {
    if (layerFrame === undefined) layerFrame = requestAnimationFrame(syncLayers);
  }

  function footerAnchor(toolbar, editor) {
    let row = toolbar;
    while (row.parentElement) {
      const style = getComputedStyle(row.parentElement);
      const horizontal = style.display.includes('flex') && style.flexDirection.startsWith('row');
      if (!horizontal && !style.display.includes('grid')) return row;
      if (row.parentElement.contains(editor)) break;
      row = row.parentElement;
    }
    return null;
  }

  function placement(editor, composerEditors) {
    const field = editor.closest('[data-testid$="RichTextInputContainer"], .DraftEditor-root') || editor;
    const boundary = editor.closest('[role="dialog"], main');
    for (let root = field.parentElement; root && root !== document.body; root = root.parentElement) {
      if (composerEditors.some(other => other !== editor && root.contains(other))) break;
      const actions = root.querySelectorAll(actionButton);
      if (actions.length === 1) {
        // Some composer variants render the media toolbar beside the submit group.
        const media = actions[0].closest('[data-testid="toolBar"]') || root.querySelector('[data-testid="toolBar"]');
        const anchor = media && root.contains(media) && footerAnchor(media, editor);
        if (anchor) return { anchor, position: 'footer' };
        break;
      }
      if (root === boundary) break;
    }
    return { anchor: field, position: 'before' };
  }

  function scan() {
    frame = undefined;
    const composerEditors = Array.from(document.querySelectorAll(editors))
      .filter(editor => !editor.parentElement?.isContentEditable);
    for (const [editor, control] of mounts) {
      if (composerEditors.includes(editor)) continue;
      layout.unobserve(control.bar);
      control.dispose();
      mounts.delete(editor);
    }
    for (const editor of composerEditors) {
      const { anchor, position } = placement(editor, composerEditors);
      const control = mounts.get(editor);
      if (control) {
        control.place(anchor, position);
        control.refresh();
      } else {
        const mounted = translation.mount(editor, anchor, position);
        mounts.set(editor, mounted);
        layout.observe(mounted.bar);
      }
    }
    scheduleLayers();
  }

  const layout = new ResizeObserver(scheduleLayers);
  window.addEventListener('scroll', scheduleLayers, { capture: true, passive: true });
  window.addEventListener('resize', scheduleLayers, { passive: true });
  const observer = new MutationObserver(records => {
    if (frame !== undefined || records.every(record => record.target.parentElement?.closest('.xua-translate-slot') || record.target.closest?.('.xua-translate-slot'))) return;
    frame = requestAnimationFrame(scan);
  });
  observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['contenteditable', 'data-testid'] });
  scan();
})();

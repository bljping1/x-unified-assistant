(() => {
  if (globalThis.XSuiteComposerTranslation) return;

  const han = /\p{Script=Han}/u;
  const protectedText = /(\n|https?:\/\/[^\s<>\u3000-\u303f\uff00-\uffef]+|(?<![\w@])@[A-Za-z0-9_]{1,15}\b|(?<![\p{L}\p{N}#])#[\p{L}\p{N}_]+)/giu;
  const containsChinese = text => text.split(protectedText).some((part, index) => index % 2 === 0 && han.test(part));

  async function translateDraft(text) {
    const parts = text.split(protectedText);
    const indices = [];
    for (let index = 0; index < parts.length; index += 2) {
      if (han.test(parts[index])) indices.push(index);
    }
    const paragraphs = indices.map(index => parts[index].trim());
    const response = await chrome.runtime.sendMessage({ type: 'XUA_TRANSLATE_DRAFT', paragraphs });
    if (!Array.isArray(response?.translations) || response.translations.length !== indices.length) {
      throw new Error(response?.error || 'engine');
    }
    for (const [position, index] of indices.entries()) {
      const part = parts[index];
      const translated = response.translations[position]?.trim();
      if (!translated) throw new Error('empty');
      parts[index] = part.match(/^\s*/)[0] + translated + part.match(/\s*$/)[0];
      const isToken = value => /^(?:https?:|[@#])/i.test(value ?? '');
      if (isToken(parts[index + 1]) && !/\s$/.test(parts[index])) parts[index] += ' ';
      if (isToken(parts[index - 1]) && !/^\s|^[,.!?;:]/.test(parts[index])) parts[index] = ' ' + parts[index];
    }
    return parts.join('');
  }

  function readDraft(editor) {
    if (editor.tagName === 'TEXTAREA') return editor.value;
    const blocks = editor.querySelectorAll('[data-block="true"]');
    if (!blocks.length && !editor.querySelector('img[alt]')) return editor.innerText.replace(/\u200b/g, '');
    const textWithEmoji = root => Array.from(root.childNodes, node => {
      if (node.nodeType === Node.TEXT_NODE) return node.data;
      if (node.nodeName === 'IMG') return node.getAttribute('alt') || '';
      if (node.nodeName === 'BR') return node.parentNode.childNodes.length === 1 ? '' : '\n';
      return textWithEmoji(node);
    }).join('');
    return (blocks.length ? Array.from(blocks, textWithEmoji).join('\n') : textWithEmoji(editor)).replace(/\u200b/g, '');
  }

  function selectDraft(editor, selection) {
    const contents = editor.querySelector('[data-contents="true"]') || editor;
    const range = document.createRange();
    range.selectNodeContents(contents);
    const leaves = contents.querySelectorAll('[data-text="true"]');
    function point(leaf, end) {
      const text = end ? leaf?.lastChild : leaf?.firstChild;
      if (text?.nodeType === Node.TEXT_NODE) return [text, end ? text.length : 0];
      const offsetKey = leaf?.closest('[data-offset-key]');
      return offsetKey && [offsetKey, end && leaf.tagName !== 'BR' ? offsetKey.childNodes.length : 0];
    }
    const start = point(leaves[0], false);
    const end = point(leaves[leaves.length - 1], true);
    if (start && end) {
      range.setStart(...start);
      range.setEnd(...end);
    }
    selection.removeAllRanges();
    selection.addRange(range);
    return range;
  }

  async function replaceDraft(editor, before, value) {
    if (!editor.isConnected || readDraft(editor) !== before) return false;
    if (editor.tagName === 'TEXTAREA') {
      if (editor.maxLength >= 0 && value.length > editor.maxLength) throw new Error('length');
      editor.setRangeText(value, 0, editor.value.length, 'end');
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      return editor.value === value;
    }

    editor.focus({ preventScroll: true });
    if (!editor.isConnected || readDraft(editor) !== before || document.activeElement !== editor) return false;
    const selection = document.getSelection();
    if (!selection) return false;
    const entireDraft = selectDraft(editor, selection);
    const controlled = !!editor.querySelector('[data-contents="true"]');
    if (controlled) {
      // Draft.js updates its own selection on selectionchange before handling paste.
      document.dispatchEvent(new Event('selectionchange'));
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    if (!editor.isConnected || document.activeElement !== editor || readDraft(editor) !== before
        || selection.rangeCount !== 1 || selection.isCollapsed) return false;
    const selected = selection.getRangeAt(0);
    if (selected.compareBoundaryPoints(Range.START_TO_START, entireDraft) !== 0
        || selected.compareBoundaryPoints(Range.END_TO_END, entireDraft) !== 0) return false;

    // Draft.js and other controlled editors should update their own model from paste.
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: clipboard });
    editor.dispatchEvent(event);
    if (event.defaultPrevented) await new Promise(resolve => requestAnimationFrame(resolve));
    else if (!controlled && editor.isConnected && readDraft(editor) === before) document.execCommand('insertText', false, value);
    return readDraft(editor) === value;
  }

  const errors = {
    invalid: '草稿太长，或缺少可翻译的中文。',
    length: '译文超过此输入框的长度上限。',
  };

  function mount(editor, anchor = editor, position = 'after') {
    const slot = document.createElement('div');
    slot.className = 'xua-translate-slot';
    const bar = document.createElement('div');
    bar.className = 'xua-translate';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '中译英';
    button.title = '输入中文后，翻译并替换整段草稿';
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.textContent = '恢复中文';
    const status = document.createElement('span');
    status.className = 'xua-translate__status';
    status.setAttribute('role', 'status');
    bar.append(button, undo, status);
    slot.append(bar);
    function place(target, position) {
      if (position !== 'after') {
        if (target.previousElementSibling !== slot) target.before(slot);
      } else if (target.nextElementSibling !== slot) target.after(slot);
      slot.classList.toggle('xua-translate--footer', position === 'footer');
    }
    place(anchor, position);

    let busy = false, composing = false, revision = 0, original = null, result = null;
    function say(message) {
      if (status.textContent !== message) status.textContent = message;
    }
    function refresh() {
      const text = readDraft(editor);
      const canUndo = original !== null && text === result;
      button.hidden = canUndo;
      button.disabled = busy || composing || !containsChinese(text);
      undo.hidden = !canUndo;
      undo.disabled = busy || composing;
    }
    function edited() {
      revision++;
      if (!busy) say('');
      refresh();
    }
    function composition(event) {
      composing = event.type === 'compositionstart';
      edited();
    }
    editor.addEventListener('input', edited);
    editor.addEventListener('compositionstart', composition);
    editor.addEventListener('compositionend', composition);
    for (const control of [button, undo]) control.addEventListener('mousedown', event => event.preventDefault());

    button.addEventListener('click', async event => {
      if (!event.isTrusted || busy || composing) return;
      const before = readDraft(editor);
      if (!containsChinese(before)) return;
      const startedAt = revision;
      busy = true;
      say('正在翻译…');
      refresh();
      try {
        const english = await translateDraft(before);
        if (!bar.isConnected || !editor.isConnected) return;
        if (revision !== startedAt || composing || readDraft(editor) !== before) {
          say('草稿已修改，请重新翻译。');
        } else if (english === before) {
          say('未取得可替换的译文。');
        } else if (await replaceDraft(editor, before, english)) {
          original = before;
          result = english;
          say('已替换为英文');
        } else {
          say('未能替换整段草稿，请重试。');
        }
      } catch (error) {
        say(errors[error.message] || errors[error.name] || '翻译失败，请重试。');
      } finally {
        busy = false;
        if (bar.isConnected) refresh();
      }
    });

    undo.addEventListener('click', async event => {
      if (!event.isTrusted || busy || composing || original === null || readDraft(editor) !== result) return;
      busy = true;
      refresh();
      try {
        if (await replaceDraft(editor, result, original)) {
          original = result = null;
          say('已恢复中文');
        } else say('未能恢复中文，请重试。');
      } catch {
        say('未能恢复中文，请重试。');
      } finally {
        busy = false;
        refresh();
      }
    });

    refresh();
    return { bar, slot, place, refresh, dispose() {
      editor.removeEventListener('input', edited);
      editor.removeEventListener('compositionstart', composition);
      editor.removeEventListener('compositionend', composition);
      slot.remove();
    } };
  }

  globalThis.XSuiteComposerTranslation = Object.freeze({ mount });
})();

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
    if (!editor.querySelector('img[alt]')) return editor.innerText.replace(/\u200b/g, '');
    const blocks = editor.querySelectorAll('[data-block="true"]');
    const textWithEmoji = root => Array.from(root.childNodes, node => {
      if (node.nodeType === Node.TEXT_NODE) return node.data;
      if (node.nodeName === 'IMG') return node.getAttribute('alt') || '';
      if (node.nodeName === 'BR') return '\n';
      return textWithEmoji(node);
    }).join('');
    return (blocks.length ? Array.from(blocks, textWithEmoji).join('\n') : textWithEmoji(editor)).replace(/\u200b/g, '');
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
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection.removeAllRanges();
    selection.addRange(range);

    // Draft.js and other controlled editors should update their own model from paste.
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: clipboard });
    editor.dispatchEvent(event);
    if (event.defaultPrevented) await new Promise(resolve => requestAnimationFrame(resolve));
    else if (editor.isConnected && readDraft(editor) === before) document.execCommand('insertText', false, value);
    return readDraft(editor) === value;
  }

  const errors = {
    invalid: '草稿太长，或缺少可翻译的中文。',
    length: '译文超过此输入框的长度上限。',
  };

  function mount(editor, anchor = editor) {
    const bar = document.createElement('div');
    bar.className = 'xua-translate';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '中译英';
    button.title = '在本机翻译并替换当前草稿';
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.textContent = '恢复中文';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    bar.append(button, undo, status);
    anchor.after(bar);

    let busy = false, composing = false, revision = 0, original = null, result = null;
    function say(message) {
      if (status.textContent !== message) status.textContent = message;
    }
    function refresh() {
      const text = readDraft(editor);
      const canUndo = original !== null && text === result;
      button.hidden = !containsChinese(text) && !busy;
      button.disabled = busy || composing;
      undo.hidden = !canUndo;
      undo.disabled = busy || composing;
      bar.hidden = button.hidden && undo.hidden && !status.textContent;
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
          say('已回填英文');
        } else {
          say('未能回填译文，请重试。');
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
    return { bar, refresh, dispose() {
      editor.removeEventListener('input', edited);
      editor.removeEventListener('compositionstart', composition);
      editor.removeEventListener('compositionend', composition);
      bar.remove();
    } };
  }

  globalThis.XSuiteComposerTranslation = Object.freeze({ mount });
})();

/* Only presentation preferences are stored. Dragging never invokes page/account actions. */
(() => {
  'use strict';
  const KEY = 'xSuite.floatingToolbar.v1', MARGIN = 8;
  globalThis.XSuiteFloatingToolbar = {
    mount(host, api = globalThis.chrome) {
      const abort = new AbortController();
      let position = null, collapsed = false, touched = false, disposed = false, drag = null, writes = Promise.resolve();
      const savedPosition = value => value && Number.isFinite(value.x) && Number.isFinite(value.y) && value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1 ? { x: value.x, y: value.y } : null;
      const children = [...host.childNodes];
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `
        :host{color-scheme:dark;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif}
        *{box-sizing:border-box}button{font:inherit;appearance:none;cursor:pointer}button:focus-visible{outline:2px solid #ffd27a;outline-offset:2px}
        .dock{padding:7px;background:#102c36;color:#eefafa;border:1px solid #477b85;border-radius:14px;box-shadow:0 4px 18px #0003;overflow:hidden}
        .handle-row{display:flex;align-items:center;gap:3px;margin-bottom:5px}
        .handle{flex:1;min-width:0;border:0;border-radius:6px;background:transparent;color:#a6c4cb;padding:3px 0;cursor:grab;touch-action:none;user-select:none;font-size:11px}
        .handle:active{cursor:grabbing}.toggle{border:0;border-radius:5px;background:#284852;color:#d8ecee;width:23px;height:23px;padding:0;font-size:16px;line-height:1}
        .body{display:flex;flex-direction:column;gap:6px;max-height:calc(100dvh - 70px);overflow:auto;scrollbar-width:thin}
        .body>button{display:block;flex:none;width:100%;min-height:32px;height:auto;margin:0;border:1px solid #7ba7b0;background:#e8f6f5;color:#163f49;border-radius:8px;padding:6px 3px;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;white-space:nowrap;writing-mode:horizontal-tb}
        .body>button:hover{background:#cdece9}.body>button:disabled{opacity:.6;cursor:wait}.xsr-live{display:block;max-height:70px;overflow:auto;font-size:10px;line-height:1.5;overflow-wrap:anywhere;color:#b8d1d7;padding:1px 2px}
        .dock[data-collapsed=true] .handle-row{margin-bottom:0}[hidden]{display:none!important}
      `;
      const dock = document.createElement('div'); dock.className = 'dock';
      const head = document.createElement('div'); head.className = 'handle-row';
      const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'handle'; handle.textContent = '⠿ 移动';
      handle.setAttribute('aria-label', '移动 X 助手工具栏'); handle.title = '拖动移动；方向键微调，Home 或双击复位';
      const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'toggle';
      toggle.setAttribute('aria-controls', 'xsr-dock-body');
      const body = document.createElement('div'); body.id = 'xsr-dock-body'; body.className = 'body'; body.append(...children);
      head.append(handle, toggle); dock.append(head, body); shadow.append(style, dock);
      host.setAttribute('role', 'region'); host.setAttribute('aria-label', 'X 助手悬浮工具栏');
      const css = { all: 'initial', position: 'fixed', display: 'block', width: '112px', 'max-width': 'calc(100vw - 16px)', height: 'auto', margin: '0', padding: '0', border: '0', right: 'auto', bottom: 'auto', 'box-sizing': 'border-box', 'z-index': '2147483600', transform: 'none' };
      for (const [key, value] of Object.entries(css)) host.style.setProperty(key, value, 'important');
      function bounds() {
        const rect = host.getBoundingClientRect();
        return { x: Math.max(MARGIN, innerWidth - rect.width - MARGIN), y: Math.max(MARGIN, innerHeight - rect.height - MARGIN) };
      }
      function layout() {
        if (disposed || !host.isConnected) return;
        const limit = bounds();
        const left = position ? MARGIN + position.x * (limit.x - MARGIN) : Math.max(MARGIN, limit.x - MARGIN);
        const top = position ? MARGIN + position.y * (limit.y - MARGIN) : (MARGIN + limit.y) / 2;
        host.style.setProperty('left', `${Math.round(left)}px`, 'important');
        host.style.setProperty('top', `${Math.round(top)}px`, 'important');
      }
      function place(left, top) {
        const limit = bounds();
        position = { x: Math.max(0, Math.min(1, (left - MARGIN) / Math.max(1, limit.x - MARGIN))), y: Math.max(0, Math.min(1, (top - MARGIN) / Math.max(1, limit.y - MARGIN))) };
        layout();
      }
      function save() {
        const value = { version: 1, position: position && { ...position }, collapsed };
        writes = writes.catch(() => {}).then(() => {
          if (!disposed && api.runtime?.id) return api.storage.local.set({ [KEY]: value });
        }).catch(() => { handle.title = '位置未保存；本页仍可拖动。刷新插件后重试。'; });
      }
      function paint() {
        body.hidden = collapsed; dock.dataset.collapsed = String(collapsed);
        toggle.textContent = collapsed ? '+' : '−'; toggle.setAttribute('aria-label', collapsed ? '展开 X 助手工具栏' : '收起 X 助手工具栏'); toggle.setAttribute('aria-expanded', String(!collapsed));
        layout();
      }
      function reset() { touched = true; position = null; layout(); save(); }
      const listen = (node, event, fn) => node.addEventListener(event, fn, { signal: abort.signal });
      listen(handle, 'pointerdown', event => {
        if (!event.isTrusted || !event.isPrimary || event.button !== 0 || disposed) return;
        event.preventDefault(); event.stopPropagation(); touched = true;
        const rect = host.getBoundingClientRect();
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, original: position && { ...position }, moved: false };
        handle.focus({ preventScroll: true }); handle.setPointerCapture(event.pointerId);
      });
      listen(handle, 'pointermove', event => {
        if (!event.isTrusted || !drag || drag.id !== event.pointerId) return;
        event.preventDefault(); event.stopPropagation();
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 3) return;
        drag.moved = true; place(drag.left + dx, drag.top + dy);
      });
      const finish = (event, cancel = false) => {
        if (!event.isTrusted || !drag || event.pointerId !== drag.id) return;
        const previous = drag; drag = null;
        if (cancel) { position = previous.original; layout(); } else if (previous.moved) save();
        if (handle.hasPointerCapture(previous.id)) handle.releasePointerCapture(previous.id);
      };
      listen(handle, 'pointerup', event => finish(event)); listen(handle, 'pointercancel', event => finish(event, true)); listen(handle, 'lostpointercapture', event => finish(event));
      listen(handle, 'dblclick', event => { if (event.isTrusted) { event.preventDefault(); reset(); } });
      listen(handle, 'keydown', event => {
        if (!event.isTrusted) return;
        if (event.key === 'Escape' && drag) { const previous = drag; drag = null; position = previous.original; layout(); if (handle.hasPointerCapture(previous.id)) handle.releasePointerCapture(previous.id); event.preventDefault(); return; }
        if (event.key === 'Home') { event.preventDefault(); event.stopPropagation(); reset(); return; }
        const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }, direction = directions[event.key];
        if (!direction) return;
        event.preventDefault(); event.stopPropagation(); touched = true;
        const rect = host.getBoundingClientRect(), step = event.shiftKey ? 40 : 10;
        place(rect.left + direction[0] * step, rect.top + direction[1] * step); save();
      });
      listen(toggle, 'click', event => { if (!event.isTrusted) return; event.preventDefault(); event.stopPropagation(); touched = true; collapsed = !collapsed; paint(); save(); });
      listen(window, 'resize', layout);
      const observer = new ResizeObserver(layout); observer.observe(host);
      paint();
      Promise.resolve().then(() => api.storage.local.get(KEY)).then(value => {
        if (disposed || touched) return;
        const saved = value?.[KEY]; if (saved?.version !== 1) return;
        position = savedPosition(saved.position); collapsed = saved.collapsed === true; paint();
      }).catch(() => {});
      return { dispose() { disposed = true; abort.abort(); observer.disconnect(); drag = null; } };
    }
  };
})();

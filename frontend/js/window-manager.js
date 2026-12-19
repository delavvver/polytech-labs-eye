/* POLYTECH LABS / EYE CONTROL — Custom Window Manager */
'use strict';

window.PL = window.PL || {};

window.PL.windows = (function () {
  const STORAGE_KEY = 'polytech_window_layout_v1';
  let topZ = 30;
  let focusedId = null;
  const windows = new Map();

  function getWorkspace() {
    return document.getElementById('workspace');
  }

  function saveLayout() {
    const layout = {};
    for (const [id, win] of windows.entries()) {
      const rect = win.getBoundingClientRect();
      const wsRect = getWorkspace().getBoundingClientRect();
      layout[id] = {
        open: !win.classList.contains('hidden'),
        minimized: win.classList.contains('minimized'),
        maximized: win.classList.contains('maximized'),
        left: Math.round(win.offsetLeft),
        top: Math.round(win.offsetTop),
        width: Math.round(win.offsetWidth || rect.width),
        height: Math.round(win.offsetHeight || rect.height),
        wsW: Math.round(wsRect.width),
      };
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    } catch (_) {
      // ignore storage errors
    }
  }

  function loadLayout() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function clampToWorkspace(win) {
    const ws = getWorkspace();
    if (!ws || win.classList.contains('maximized')) return;
    const maxW = ws.clientWidth;
    const maxH = ws.clientHeight;
    const w = Math.min(win.offsetWidth || 360, Math.max(260, maxW));
    const h = Math.min(win.offsetHeight || 260, Math.max(180, maxH));
    let left = win.offsetLeft;
    let top = win.offsetTop;

    if (left + 80 > maxW) left = Math.max(8, maxW - w - 12);
    if (left < 0) left = 8;
    if (top + 36 > maxH) top = Math.max(8, maxH - h - 12);
    if (top < 0) top = 8;

    win.style.left = `${left}px`;
    win.style.top = `${top}px`;
  }

  function syncTaskbar() {
    document.querySelectorAll('.launcher-btn[data-window]').forEach((btn) => {
      const id = btn.dataset.window;
      const win = windows.get(id);
      if (!win) return;
      const isOpen = !win.classList.contains('hidden');
      const isMin = win.classList.contains('minimized');
      const isFocus = isOpen && !isMin && id === focusedId;
      btn.classList.toggle('open', isOpen);
      btn.classList.toggle('minimized', isOpen && isMin);
      btn.classList.toggle('focused', isFocus);
    });
  }

  function focus(id) {
    const win = windows.get(id);
    if (!win) return;
    topZ += 1;
    win.style.zIndex = String(topZ);
    focusedId = id;
    for (const [wid, el] of windows.entries()) {
      el.classList.toggle('focused', wid === id);
    }
    syncTaskbar();
  }

  function open(id) {
    const win = windows.get(id);
    if (!win) return;
    win.classList.remove('hidden', 'minimized');
    clampToWorkspace(win);
    focus(id);
    saveLayout();
  }

  function close(id) {
    const win = windows.get(id);
    if (!win) return;
    win.classList.add('hidden');
    win.classList.remove('focused', 'minimized');
    if (focusedId === id) focusedId = null;
    syncTaskbar();
    saveLayout();
  }

  function minimize(id) {
    const win = windows.get(id);
    if (!win) return;
    win.classList.add('minimized');
    win.classList.remove('focused');
    if (focusedId === id) focusedId = null;
    syncTaskbar();
    saveLayout();
  }

  function toggleMaximize(id) {
    const win = windows.get(id);
    if (!win) return;
    win.classList.toggle('maximized');
    focus(id);
    saveLayout();
  }

  function toggleFromTaskbar(id) {
    const win = windows.get(id);
    if (!win) return;
    const isHidden = win.classList.contains('hidden');
    const isMin = win.classList.contains('minimized');
    if (isHidden || isMin) {
      open(id);
    } else if (focusedId === id) {
      minimize(id);
    } else {
      focus(id);
    }
  }

  function makeDraggable(win, handle) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    handle.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.win-btn')) return;
      if (win.classList.contains('maximized')) return;
      dragging = true;
      focus(win.id);
      startX = e.clientX;
      startY = e.clientY;
      origLeft = win.offsetLeft;
      origTop = win.offsetTop;
      win.style.right = 'auto';
      win.style.bottom = 'auto';
      win.style.left = `${origLeft}px`;
      win.style.top = `${origTop}px`;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });

    handle.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const ws = getWorkspace();
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const nextLeft = Math.max(-win.offsetWidth + 80, Math.min(ws.clientWidth - 80, origLeft + dx));
      const nextTop = Math.max(0, Math.min(ws.clientHeight - 32, origTop + dy));
      win.style.left = `${nextLeft}px`;
      win.style.top = `${nextTop}px`;
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      saveLayout();
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
  }

  function makeResizable(win, handle) {
    let resizing = false;
    let startX = 0;
    let startY = 0;
    let startW = 0;
    let startH = 0;

    handle.addEventListener('pointerdown', (e) => {
      if (win.classList.contains('maximized')) return;
      resizing = true;
      focus(win.id);
      startX = e.clientX;
      startY = e.clientY;
      startW = win.offsetWidth;
      startH = win.offsetHeight;
      win.style.right = 'auto';
      win.style.bottom = 'auto';
      win.style.left = `${win.offsetLeft}px`;
      win.style.top = `${win.offsetTop}px`;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
      e.stopPropagation();
    });

    handle.addEventListener('pointermove', (e) => {
      if (!resizing) return;
      const ws = getWorkspace();
      const maxW = ws.clientWidth - win.offsetLeft;
      const maxH = ws.clientHeight - win.offsetTop;
      const nextW = Math.max(260, Math.min(maxW, startW + (e.clientX - startX)));
      const nextH = Math.max(180, Math.min(maxH, startH + (e.clientY - startY)));
      win.style.width = `${nextW}px`;
      win.style.height = `${nextH}px`;
    });

    const endResize = () => {
      if (!resizing) return;
      resizing = false;
      saveLayout();
    };
    handle.addEventListener('pointerup', endResize);
    handle.addEventListener('pointercancel', endResize);
  }

  function wireTabs(win) {
    win.querySelectorAll('.win-tabs').forEach((bar) => {
      bar.querySelectorAll('.win-tab').forEach((tab) => {
        tab.addEventListener('click', () => {
          const target = tab.dataset.tab;
          bar.querySelectorAll('.win-tab').forEach((t) => t.classList.toggle('active', t === tab));
          win.querySelectorAll('.tab-pane').forEach((pane) => {
            pane.classList.toggle('active', pane.dataset.tabPane === target);
          });
        });
      });
    });
  }

  function init() {
    const saved = loadLayout();
    document.querySelectorAll('.lab-window').forEach((win) => {
      windows.set(win.id, win);
      win.addEventListener('pointerdown', () => focus(win.id));

      const header = win.querySelector('.win-header');
      if (header) {
        makeDraggable(win, header);
        header.addEventListener('dblclick', (e) => {
          if (!e.target.closest('.win-btn')) toggleMaximize(win.id);
        });
      }

      const resizeHandle = win.querySelector('.win-resize-se');
      if (resizeHandle) makeResizable(win, resizeHandle);

      win.querySelectorAll('.win-btn[data-action]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const act = btn.dataset.action;
          if (act === 'minimize') minimize(win.id);
          else if (act === 'maximize') toggleMaximize(win.id);
          else if (act === 'close') close(win.id);
        });
      });

      wireTabs(win);

      if (saved && saved[win.id]) {
        const s = saved[win.id];
        win.style.right = 'auto';
        win.style.bottom = 'auto';
        if (Number.isFinite(s.left)) win.style.left = `${s.left}px`;
        if (Number.isFinite(s.top)) win.style.top = `${s.top}px`;
        if (Number.isFinite(s.width)) win.style.width = `${s.width}px`;
        if (Number.isFinite(s.height)) win.style.height = `${s.height}px`;
        win.classList.toggle('hidden', !s.open);
        win.classList.toggle('minimized', !!s.minimized);
        win.classList.toggle('maximized', !!s.maximized);
        clampToWorkspace(win);
      }
    });

    document.querySelectorAll('.launcher-btn[data-window]').forEach((btn) => {
      btn.addEventListener('click', () => toggleFromTaskbar(btn.dataset.window));
    });

    window.addEventListener('resize', () => {
      for (const win of windows.values()) {
        if (!win.classList.contains('hidden')) clampToWorkspace(win);
      }
    });

    focus('win-eye-settings');
    syncTaskbar();
  }

  return {
    init,
    open,
    close,
    minimize,
    focus,
    toggleMaximize,
  };
})();

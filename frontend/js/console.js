/* POLYTECH LABS / EYE CONTROL — Debug Console Module */
'use strict';

window.PL = window.PL || {};

window.PL.console = (function () {
  const $ = (id) => document.getElementById(id);
  const MAX_ENTRIES = 300;
  let entries = [];
  let activeFilter = 'ALL';

  function fmtTime(ts) {
    const d = ts ? new Date(ts) : new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function matchesFilter(entry) {
    if (activeFilter === 'ALL') return true;
    if (activeFilter === 'ERROR') return entry.level === 'error' || entry.level === 'warn';
    return String(entry.source || '').toUpperCase() === activeFilter;
  }

  function createRow(entry) {
    const row = document.createElement('div');
    row.className = `log-row lvl-${entry.level || 'info'}`;

    const t = document.createElement('span');
    t.className = 'log-time';
    t.textContent = fmtTime(entry.ts);

    const s = document.createElement('span');
    s.className = 'log-src';
    s.textContent = String(entry.source || 'SYS').toUpperCase();

    const l = document.createElement('span');
    l.className = 'log-lvl';
    l.textContent = String(entry.level || 'info').toUpperCase();

    const m = document.createElement('span');
    m.className = 'log-msg';
    m.textContent = String(entry.message || '');

    row.appendChild(t);
    row.appendChild(s);
    row.appendChild(l);
    row.appendChild(m);
    return row;
  }

  function renderAll() {
    const area = $('console-log-area');
    if (!area) return;
    area.innerHTML = '';
    for (const entry of entries) {
      if (matchesFilter(entry)) area.appendChild(createRow(entry));
    }
    area.scrollTop = area.scrollHeight;
  }

  function push(entry) {
    entries.push(entry);
    if (entries.length > MAX_ENTRIES) entries.shift();

    const area = $('console-log-area');
    if (!area || !matchesFilter(entry)) return;
    const atBottom = (area.scrollHeight - area.scrollTop - area.clientHeight) < 36;
    area.appendChild(createRow(entry));
    while (area.children.length > MAX_ENTRIES) {
      area.removeChild(area.firstChild);
    }
    if (atBottom) area.scrollTop = area.scrollHeight;
  }

  function loadHistory(list) {
    entries = Array.isArray(list) ? list.slice(-MAX_ENTRIES) : [];
    renderAll();
  }

  async function clear() {
    entries = [];
    renderAll();
    try {
      await fetch('/api/logs', { method: 'DELETE' });
    } catch (_) {}
  }

  function init() {
    document.querySelectorAll('#console-filters .filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.filter || 'ALL';
        document.querySelectorAll('#console-filters .filter-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        renderAll();
      });
    });

    $('console-clear-btn')?.addEventListener('click', clear);
  }

  return {
    init,
    push,
    loadHistory,
    clearLocal: () => { entries = []; renderAll(); },
  };
})();

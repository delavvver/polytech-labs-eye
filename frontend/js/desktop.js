/* POLYTECH LABS / EYE CONTROL — Desktop Shell, Clock, Indicators & Toasts */
'use strict';

window.PL = window.PL || {};

window.PL.desktop = (function () {
  const $ = (id) => document.getElementById(id);

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatUptime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return `${pad2(h)}:${pad2(m)}:${pad2(r)}`;
  }

  function updateClock() {
    const now = new Date();
    const el = $('sys-clock');
    if (el) {
      el.textContent = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
    }
  }

  function updateViewportBadge() {
    const el = $('corner-res');
    if (el) el.textContent = `${window.innerWidth} × ${window.innerHeight}`;
  }

  function setWsIndicator(online) {
    const dot = $('top-ws-dot');
    const label = $('top-ws-label');
    if (dot) dot.className = 'status-dot ' + (online ? 'online' : 'error');
    if (label) label.textContent = online ? 'WS ONLINE' : 'WS RECONNECTING';
  }

  function setCameraIndicator(status) {
    const dot = $('tb-cam-dot');
    const val = $('tb-cam-val');
    const corner = $('corner-cam');
    const running = !!(status && status.running);
    const isErr = status && status.status === 'ERROR';

    if (dot) dot.className = 'status-dot ' + (running ? 'online' : (isErr ? 'error' : ''));
    const txt = running ? `${Number(status.fps || 0).toFixed(0)} FPS` : (isErr ? 'ERR' : 'OFF');
    if (val) val.textContent = txt;
    if (corner) corner.textContent = running ? `STREAM ${status.resolution}` : (status?.status || 'OFFLINE');
  }

  function setAiIndicator(status) {
    const dot = $('tb-ai-dot');
    const val = $('tb-ai-val');
    const corner = $('corner-ai');
    const st = (typeof status === 'string' ? status : (status && status.status)) || 'DISCONNECTED';

    if (dot) {
      dot.className = 'status-dot ' + (
        st === 'CONNECTED' ? 'online' :
        st === 'ERROR' ? 'error' :
        st === 'CONFIGURED' ? 'warn' : ''
      );
    }
    const shortMap = {
      CONNECTED: 'ON',
      CONFIGURED: 'CFG',
      ERROR: 'ERR',
      DISCONNECTED: 'OFF',
    };
    if (val) val.textContent = shortMap[st] || st.slice(0, 3);
    if (corner) corner.textContent = st;
  }

  function setEyeIndicator(state) {
    const s = String(state || 'idle').toUpperCase();
    const dot = $('tb-eye-dot');
    const val = $('tb-eye-val');
    const top = $('top-eye-state');

    if (val) val.textContent = s;
    if (top) top.textContent = s;
    if (dot) {
      dot.className = 'status-dot ' + (
        s === 'ERROR' ? 'error' :
        s === 'DISCONNECTED' ? '' :
        s === 'PROCESSING' || s === 'LISTENING' ? 'warn' : 'online'
      );
    }
  }

  function setUptime(seconds) {
    const el = $('top-uptime');
    if (el) el.textContent = formatUptime(seconds);
  }

  function notify(source, message, level = 'info', duration = 3200) {
    const container = $('toast-container');
    if (!container) return;

    const el = document.createElement('div');
    el.className = 'toast' + (level === 'error' ? ' error' : '');

    const srcSpan = document.createElement('span');
    srcSpan.className = 'toast-src';
    srcSpan.textContent = `[${source}]`;

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;

    el.appendChild(srcSpan);
    el.appendChild(msgSpan);
    container.appendChild(el);

    requestAnimationFrame(() => el.classList.add('show'));

    while (container.children.length > 4) {
      container.removeChild(container.firstChild);
    }

    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 220);
    }, duration);
  }

  function runBootSequence() {
    const overlay = $('boot-overlay');
    const fill = $('boot-bar-fill');
    const log = $('boot-log');
    if (!overlay) return;

    const steps = [
      { p: 28, t: 'LOADING DESKTOP SHELL...' },
      { p: 62, t: 'INITIALIZING NGC-6543 OPTICAL CORE...' },
      { p: 90, t: 'CONNECTING TELEMETRY BUS...' },
      { p: 100, t: 'SYSTEM READY' },
    ];

    let i = 0;
    const tick = () => {
      const s = steps[i++];
      if (s) {
        if (fill) fill.style.width = s.p + '%';
        if (log) log.textContent = s.t;
        setTimeout(tick, i === steps.length ? 220 : 180);
      } else {
        overlay.classList.add('done');
        setTimeout(() => overlay.remove(), 500);
      }
    };
    setTimeout(tick, 100);
  }

  function init() {
    updateClock();
    setInterval(updateClock, 1000);
    updateViewportBadge();
    window.addEventListener('resize', updateViewportBadge);
    runBootSequence();
  }

  return {
    init,
    formatUptime,
    setWsIndicator,
    setCameraIndicator,
    setAiIndicator,
    setEyeIndicator,
    setUptime,
    notify,
  };
})();

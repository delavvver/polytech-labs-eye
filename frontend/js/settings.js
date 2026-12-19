/* POLYTECH LABS / EYE CONTROL — Eye Settings & Calibration Module */
'use strict';

window.PL = window.PL || {};

window.PL.settings = (function () {
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'polytech_eye_settings_v1';

  const APPEARANCE_PARAMS = [
    { key: 'size', label: 'SIZE', min: 180, max: 560, step: 4, unit: 'px' },
    { key: 'scale', label: 'SCALE', min: 0.5, max: 1.8, step: 0.05, unit: '×' },
    { key: 'offsetX', label: 'POSITION X', min: -360, max: 360, step: 2, unit: 'px' },
    { key: 'offsetY', label: 'POSITION Y', min: -240, max: 240, step: 2, unit: 'px' },
    { key: 'glowIntensity', label: 'GLOW INTENSITY', min: 0, max: 1, step: 0.05, unit: '' },
    { key: 'detailLevel', label: 'DETAIL LEVEL', min: 1, max: 4, step: 1, unit: '' },
    { key: 'animationSpeed', label: 'ANIMATION SPEED', min: 0.2, max: 2.5, step: 0.05, unit: '×' },
  ];

  const BEHAVIOR_PARAMS = [
    { key: 'pupilSpeed', label: 'PUPIL SPEED', min: 0.1, max: 2.0, step: 0.05, unit: '' },
    { key: 'pupilAmplitude', label: 'GAZE AMPLITUDE', min: 0, max: 1.0, step: 0.05, unit: '' },
    { key: 'blinkInterval', label: 'BLINK INTERVAL', min: 1.5, max: 15, step: 0.2, unit: 's' },
    { key: 'blinkDuration', label: 'BLINK DURATION', min: 0.08, max: 0.5, step: 0.01, unit: 's' },
    { key: 'reactivity', label: 'REACTIVITY', min: 0, max: 1.0, step: 0.05, unit: '' },
  ];

  let saveTimer = null;
  let calX = 0;
  let calY = 0;

  function formatVal(param, v) {
    const num = Number(v);
    if (param.step >= 1) return `${Math.round(num)}${param.unit}`;
    if (param.step >= 0.05 && param.step < 1) return `${num.toFixed(2)}${param.unit}`;
    return `${num.toFixed(2)}${param.unit}`;
  }

  function buildSliders(containerId, defs) {
    const container = $(containerId);
    if (!container) return;
    container.innerHTML = '';

    for (const p of defs) {
      const wrap = document.createElement('div');
      wrap.className = 'param-item';

      const head = document.createElement('div');
      head.className = 'param-head';
      head.innerHTML = `<span class="param-name">${p.label}</span><span class="param-val" id="val-${p.key}">—</span>`;

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'slider';
      input.id = `ctrl-${p.key}`;
      input.min = String(p.min);
      input.max = String(p.max);
      input.step = String(p.step);

      input.addEventListener('input', () => {
        const val = Number(input.value);
        $(`val-${p.key}`).textContent = formatVal(p, val);
        const patch = { [p.key]: val };
        window.PL.eye.applySettings(patch);
        persistLocal(window.PL.eye.getSettings());
        scheduleServerSave(patch);
      });

      wrap.appendChild(head);
      wrap.appendChild(input);
      container.appendChild(wrap);
    }
  }

  function persistLocal(settings) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (_) {}
  }

  function loadLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function scheduleServerSave(patch) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (window.PL.ws && window.PL.ws.isConnected()) {
        window.PL.ws.send('update_eye_settings', patch);
      }
    }, 180);
  }

  function syncUiFromSettings(settings) {
    if (!settings) return;
    for (const p of [...APPEARANCE_PARAMS, ...BEHAVIOR_PARAMS]) {
      const input = $(`ctrl-${p.key}`);
      const valEl = $(`val-${p.key}`);
      if (input && settings[p.key] !== undefined) {
        if (document.activeElement !== input) input.value = String(settings[p.key]);
        if (valEl) valEl.textContent = formatVal(p, settings[p.key]);
      }
    }

    const idleToggle = $('eye-idle-toggle');
    if (idleToggle && settings.idleBehavior !== undefined) {
      idleToggle.checked = !!settings.idleBehavior;
    }

    if (settings.calibration) {
      calX = Number(settings.calibration.centerX || 0);
      calY = Number(settings.calibration.centerY || 0);
      $('cal-inv-x').checked = !!settings.calibration.invertX;
      $('cal-inv-y').checked = !!settings.calibration.invertY;
      updateCalPadVisual();
      $('cal-status-note').textContent = settings.calibration.calibrated
        ? `Calibrated offset saved (${calX.toFixed(2)}, ${calY.toFixed(2)})`
        : 'Calibration not saved yet.';
      $('cal-status-note').className = 'notice-box' + (settings.calibration.calibrated ? ' ok' : '');
    }
  }

  function syncStateButtons(activeState) {
    document.querySelectorAll('#eye-state-buttons [data-eye-state]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.eyeState === activeState);
    });
  }

  function updateCalPadVisual() {
    const pad = $('cal-pad');
    const knob = $('cal-knob');
    if (!pad || !knob) return;
    const half = (pad.clientWidth || 176) / 2 - 10;
    knob.style.transform = `translate(-50%, -50%) translate(${(calX * half).toFixed(1)}px, ${(calY * half).toFixed(1)}px)`;
    $('cal-x-val').textContent = calX.toFixed(2);
    $('cal-y-val').textContent = calY.toFixed(2);
  }

  function wireCalPad() {
    const pad = $('cal-pad');
    if (!pad) return;
    let active = false;

    const handleMove = (e) => {
      const rect = pad.getBoundingClientRect();
      const half = Math.max(1, rect.width / 2 - 10);
      calX = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width / 2)) / half));
      calY = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height / 2)) / half));
      updateCalPadVisual();
      window.PL.eye.applySettings({
        calibration: { centerX: Number(calX.toFixed(3)), centerY: Number(calY.toFixed(3)) },
      });
    };

    pad.addEventListener('pointerdown', (e) => {
      active = true;
      try { pad.setPointerCapture(e.pointerId); } catch (_) {}
      handleMove(e);
      e.preventDefault();
    });
    pad.addEventListener('pointermove', (e) => {
      if (!active) return;
      handleMove(e);
    });
    const end = () => { active = false; };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
  }

  async function saveAllToServer() {
    const settings = window.PL.eye.getSettings();
    persistLocal(settings);
    try {
      const resp = await fetch('/api/eye/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      window.PL.desktop.notify('EYE', 'Parameters saved to backend');
    } catch (err) {
      window.PL.desktop.notify('EYE', `Saved locally (backend error: ${err.message})`, 'error');
    }
  }

  async function resetDefaults() {
    try {
      const resp = await fetch('/api/eye/settings/reset', { method: 'POST' });
      const defaults = await resp.json();
      window.PL.eye.applySettings(defaults);
      syncUiFromSettings(defaults);
      persistLocal(defaults);
      window.PL.desktop.notify('EYE', 'Settings reset to defaults');
    } catch (err) {
      window.PL.desktop.notify('EYE', `Reset failed: ${err.message}`, 'error');
    }
  }

  function setEyeState(state) {
    window.PL.eye.setState(state);
    syncStateButtons(state);
    fetch('/api/eye/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state, reason: 'Manual selection' }),
    }).catch(() => {});
  }

  function init() {
    buildSliders('eye-appearance-controls', APPEARANCE_PARAMS);
    buildSliders('eye-behavior-controls', BEHAVIOR_PARAMS);

    const local = loadLocal();
    if (local) {
      window.PL.eye.applySettings(local);
    }
    syncUiFromSettings(window.PL.eye.getSettings());
    syncStateButtons(window.PL.eye.getState());

    document.querySelectorAll('#eye-state-buttons [data-eye-state]').forEach((btn) => {
      btn.addEventListener('click', () => setEyeState(btn.dataset.eyeState));
    });

    $('eye-idle-toggle')?.addEventListener('change', (e) => {
      const patch = { idleBehavior: e.target.checked };
      window.PL.eye.applySettings(patch);
      persistLocal(window.PL.eye.getSettings());
      scheduleServerSave(patch);
    });

    $('eye-blink-now-btn')?.addEventListener('click', () => window.PL.eye.triggerBlink());
    $('eye-center-btn')?.addEventListener('click', () => window.PL.eye.center());

    $('eye-cal-mode')?.addEventListener('change', (e) => {
      window.PL.eye.setCalibrationMode(e.target.checked);
      if (e.target.checked) window.PL.eye.center();
    });

    $('cal-inv-x')?.addEventListener('change', (e) => {
      window.PL.eye.applySettings({ calibration: { invertX: e.target.checked } });
    });
    $('cal-inv-y')?.addEventListener('change', (e) => {
      window.PL.eye.applySettings({ calibration: { invertY: e.target.checked } });
    });

    $('cal-save-btn')?.addEventListener('click', async () => {
      window.PL.eye.applySettings({
        calibration: {
          calibrated: true,
          centerX: Number(calX.toFixed(3)),
          centerY: Number(calY.toFixed(3)),
          invertX: $('cal-inv-x').checked,
          invertY: $('cal-inv-y').checked,
        },
      });
      await saveAllToServer();
      syncUiFromSettings(window.PL.eye.getSettings());
    });

    $('cal-reset-btn')?.addEventListener('click', () => {
      calX = 0;
      calY = 0;
      $('cal-inv-x').checked = false;
      $('cal-inv-y').checked = false;
      updateCalPadVisual();
      window.PL.eye.applySettings({
        calibration: { calibrated: false, centerX: 0, centerY: 0, invertX: false, invertY: false },
      });
      syncUiFromSettings(window.PL.eye.getSettings());
    });

    $('eye-save-btn')?.addEventListener('click', saveAllToServer);
    $('eye-reset-btn')?.addEventListener('click', resetDefaults);

    wireCalPad();
  }

  return {
    init,
    syncUiFromSettings,
    syncStateButtons,
  };
})();

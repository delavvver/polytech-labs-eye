/* POLYTECH LABS / EYE CONTROL — Optional ESP32 Hardware Bridge Module */
'use strict';

window.PL = window.PL || {};

window.PL.hardware = (function () {
  const $ = (id) => document.getElementById(id);
  let lastCmdAt = 0;

  function render(snap) {
    if (!snap) return;
    const urlInput = $('hw-url');
    if (urlInput && document.activeElement !== urlInput && snap.base_url) {
      urlInput.value = snap.base_url;
    }

    $('hw-link').textContent = snap.connected ? 'CONNECTED' : (snap.configured ? 'OFFLINE' : 'UNCONFIGURED');

    const stat = snap.status || {};
    $('hw-rssi').textContent = Number.isFinite(stat.rssi) ? `${stat.rssi} dBm` : '—';
    $('hw-peak').textContent = Number.isFinite(stat.peak) ? String(Math.round(stat.peak)) : '—';
    $('hw-avg').textContent = Number.isFinite(snap.mic_peak_avg) ? String(Math.round(snap.mic_peak_avg)) : '—';

    const eye = snap.eye || {};
    $('hw-accel').textContent = Number.isFinite(eye.g) ? `${Number(eye.g).toFixed(2)} g` : '—';
    $('hw-gyro').textContent = Number.isFinite(eye.gyro) ? `${Number(eye.gyro).toFixed(1)} °/s` : '—';

    const srv = snap.servo || {};
    if (srv.s1 && Number.isFinite(srv.s1.pos)) {
      $('hw-s1-val').textContent = `${Number(srv.s1.pos).toFixed(0)}°`;
      if (document.activeElement !== $('hw-s1-slider')) {
        $('hw-s1-slider').value = String(Math.round(srv.s1.target ?? srv.s1.pos));
      }
    }
    if (srv.s2 && Number.isFinite(srv.s2.pos)) {
      $('hw-s2-val').textContent = `${Number(srv.s2.pos).toFixed(0)}°`;
      if (document.activeElement !== $('hw-s2-slider')) {
        $('hw-s2-slider').value = String(Math.round(srv.s2.target ?? srv.s2.pos));
      }
    }

    const note = $('hw-note');
    if (note) {
      if (snap.error) {
        note.textContent = snap.error;
        note.className = 'notice-box error';
      } else if (snap.connected) {
        note.textContent = `Linked to ${snap.base_url}`;
        note.className = 'notice-box ok';
      } else {
        note.innerHTML = 'Optional module compatible with ESP32-S3 Mic panel endpoints (<code>/eye.json</code>, <code>/servo.json</code>, <code>/status.json</code>).';
        note.className = 'notice-box';
      }
    }
  }

  async function saveUrl() {
    const base_url = $('hw-url').value.trim();
    try {
      const resp = await fetch('/api/esp32/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_url }),
      });
      const snap = await resp.json();
      render(snap);
      if (base_url) await pollNow();
    } catch (err) {
      window.PL.desktop.notify('ESP32', err.message, 'error');
    }
  }

  async function pollNow() {
    try {
      const resp = await fetch('/api/esp32/poll', { method: 'POST' });
      const snap = await resp.json();
      render(snap);
    } catch (err) {
      window.PL.desktop.notify('ESP32', err.message, 'error');
    }
  }

  async function sendServo(id, angle) {
    const now = performance.now();
    if (now - lastCmdAt < 50) return;
    lastCmdAt = now;
    try {
      const resp = await fetch('/api/esp32/servo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, angle: Math.round(angle) }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.detail || `HTTP ${resp.status}`);
      }
    } catch (err) {
      window.PL.desktop.notify('ESP32', err.message, 'error');
    }
  }

  async function homeServos() {
    try {
      const resp = await fetch('/api/esp32/servo/home', { method: 'POST' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      $('hw-s1-slider').value = '90';
      $('hw-s2-slider').value = '90';
      $('hw-s1-val').textContent = '90°';
      $('hw-s2-val').textContent = '90°';
      const knob = $('hw-joy-knob');
      if (knob) knob.style.transform = 'translate(-50%, -50%)';
    } catch (err) {
      window.PL.desktop.notify('ESP32', err.message, 'error');
    }
  }

  function wireJoystick() {
    const pad = $('hw-joy-pad');
    const knob = $('hw-joy-knob');
    if (!pad || !knob) return;
    let active = false;

    const handle = (e) => {
      const rect = pad.getBoundingClientRect();
      const half = Math.max(1, rect.width / 2 - 10);
      const nx = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width / 2)) / half));
      const ny = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height / 2)) / half));
      knob.style.transform = `translate(-50%, -50%) translate(${(nx * half).toFixed(1)}px, ${(ny * half).toFixed(1)}px)`;

      const a1 = Math.round(((nx + 1) / 2) * 180);
      const a2 = Math.round(((-ny + 1) / 2) * 180);
      $('hw-s1-slider').value = String(a1);
      $('hw-s2-slider').value = String(a2);
      $('hw-s1-val').textContent = `${a1}°`;
      $('hw-s2-val').textContent = `${a2}°`;

      // Mirror joystick gaze onto the central digital eye too!
      window.PL.eye.setExternalTarget(nx, ny);
      sendServo(1, a1);
      sendServo(2, a2);
    };

    pad.addEventListener('pointerdown', (e) => {
      active = true;
      try { pad.setPointerCapture(e.pointerId); } catch (_) {}
      handle(e);
      e.preventDefault();
    });
    pad.addEventListener('pointermove', (e) => {
      if (active) handle(e);
    });
    const stop = () => { active = false; };
    pad.addEventListener('pointerup', stop);
    pad.addEventListener('pointercancel', stop);
  }

  function init() {
    $('hw-connect-btn')?.addEventListener('click', saveUrl);
    $('hw-poll-btn')?.addEventListener('click', pollNow);
    $('hw-home-btn')?.addEventListener('click', homeServos);

    $('hw-s1-slider')?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('hw-s1-val').textContent = `${v}°`;
      sendServo(1, v);
    });
    $('hw-s2-slider')?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('hw-s2-val').textContent = `${v}°`;
      sendServo(2, v);
    });

    wireJoystick();
  }

  return {
    init,
    render,
  };
})();

/* POLYTECH LABS / EYE CONTROL — Camera Monitor Module */
'use strict';

window.PL = window.PL || {};

window.PL.camera = (function () {
  const $ = (id) => document.getElementById(id);
  let lastStatus = null;

  function renderStatus(status) {
    if (!status) return;
    lastStatus = status;

    const viewport = $('cam-viewport');
    const img = $('cam-stream-img');
    const startBtn = $('cam-start-btn');
    const stopBtn = $('cam-stop-btn');
    const errBox = $('cam-error-box');

    $('cam-stat-status').textContent = status.status || 'UNKNOWN';
    $('cam-stat-fps').textContent = Number(status.fps || 0).toFixed(1);
    $('cam-stat-conn').textContent = status.connection || 'OFFLINE';
    $('cam-stat-res').textContent = status.running ? (status.resolution || '—') : '—';
    $('cam-stat-dev').textContent = status.source_mode === 'eye_stream'
      ? 'EYE STREAM'
      : `#${status.device_index ?? 0}`;
    const cvEl = $('cam-stat-cv');
    if (cvEl) cvEl.textContent = 'STANDBY';

    if (startBtn) startBtn.disabled = !!status.running;
    if (stopBtn) stopBtn.disabled = !status.running;

    if (status.error) {
      errBox.textContent = status.error;
      errBox.classList.remove('hidden');
    } else {
      errBox.classList.add('hidden');
      errBox.textContent = '';
    }

    if (status.running) {
      viewport.classList.add('streaming');
      if (!img.dataset.active || img.dataset.active !== '1') {
        img.src = `/api/camera/stream?t=${Date.now()}`;
        img.dataset.active = '1';
      }
    } else {
      viewport.classList.remove('streaming');
      if (img.dataset.active === '1') {
        img.removeAttribute('src');
        img.dataset.active = '0';
      }
    }

    if (window.PL.desktop) window.PL.desktop.setCameraIndicator(status);
  }

  async function scanDevices() {
    const select = $('cam-device');
    if (!select) return;
    select.innerHTML = '<option value="0">Scanning...</option>';
    try {
      const resp = await fetch('/api/camera/devices');
      const data = await resp.json();
      select.innerHTML = '';

      if (!data.opencv) {
        select.innerHTML = '<option value="0">OpenCV not installed</option>';
        return;
      }

      if (!data.devices || data.devices.length === 0) {
        select.innerHTML = '<option value="0">No camera detected (try #0)</option>';
        return;
      }

      for (const dev of data.devices) {
        const opt = document.createElement('option');
        opt.value = String(dev.index);
        opt.textContent = dev.name || `Camera #${dev.index}`;
        if (lastStatus && lastStatus.device_index === dev.index) opt.selected = true;
        select.appendChild(opt);
      }
    } catch (err) {
      select.innerHTML = '<option value="0">Scan failed</option>';
      window.PL.desktop.notify('CAMERA', `Device scan failed: ${err.message}`, 'error');
    }
  }

  async function startCamera() {
    const sourceMode = $('cam-source-mode')?.value || 'local';
    const streamUrl = ($('cam-stream-url')?.value || '').trim();
    const devIndex = parseInt($('cam-device').value, 10) || 0;
    const resStr = $('cam-res').value || '1280x720';
    const [w, h] = resStr.split('x').map((n) => parseInt(n, 10));

    $('cam-start-btn').disabled = true;
    try {
      const resp = await fetch('/api/camera/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_index: devIndex,
          width: w || 1280,
          height: h || 720,
          source_mode: sourceMode,
          stream_url: streamUrl,
        }),
      });
      const status = await resp.json();
      renderStatus(status);
      if (status.running) {
        window.PL.desktop.notify('CAMERA', `Streaming (${status.resolution})`);
      } else {
        window.PL.desktop.notify('CAMERA', status.error || 'Unable to start camera', 'error');
      }
    } catch (err) {
      window.PL.desktop.notify('CAMERA', err.message, 'error');
      $('cam-start-btn').disabled = false;
    }
  }

  async function stopCamera() {
    try {
      const resp = await fetch('/api/camera/stop', { method: 'POST' });
      const status = await resp.json();
      renderStatus(status);
      window.PL.desktop.notify('CAMERA', 'Stream stopped');
    } catch (err) {
      window.PL.desktop.notify('CAMERA', err.message, 'error');
    }
  }

  function syncSourceModeUi() {
    const mode = $('cam-source-mode')?.value || 'local';
    $('cam-local-wrap')?.classList.toggle('hidden', mode !== 'local');
    $('cam-url-wrap')?.classList.toggle('hidden', mode !== 'eye_stream');
  }

  function init() {
    $('cam-source-mode')?.addEventListener('change', syncSourceModeUi);
    $('cam-start-btn')?.addEventListener('click', startCamera);
    $('cam-stop-btn')?.addEventListener('click', stopCamera);
    $('cam-refresh-btn')?.addEventListener('click', scanDevices);

    $('cam-stream-img')?.addEventListener('error', () => {
      if (lastStatus && lastStatus.running) {
        $('cam-stream-img').dataset.active = '0';
      }
    });

    syncSourceModeUi();
    scanDevices();
  }

  return {
    init,
    renderStatus,
    scanDevices,
  };
})();

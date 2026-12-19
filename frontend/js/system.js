/* POLYTECH LABS / EYE CONTROL — System Monitor Module */
'use strict';

window.PL = window.PL || {};

window.PL.system = (function () {
  const $ = (id) => document.getElementById(id);

  function renderTelemetry(payload) {
    if (!payload) return;
    const sys = payload.system || payload;

    $('sys-backend').textContent = 'ONLINE';
    $('sys-ws').textContent = window.PL.ws.isConnected() ? 'CONNECTED' : 'RECONNECTING';

    if (payload.camera) {
      $('sys-cam').textContent = payload.camera.running
        ? `STREAM (${Number(payload.camera.fps || 0).toFixed(0)} FPS)`
        : (payload.camera.status || 'OFFLINE');
    }
    if (payload.ai_status) {
      $('sys-ai').textContent = payload.ai_status;
    }

    if (sys.uptime_s !== undefined) {
      const up = window.PL.desktop.formatUptime(sys.uptime_s);
      $('sys-uptime').textContent = up;
      window.PL.desktop.setUptime(sys.uptime_s);
    }

    if (sys.python) {
      $('sys-runtime').textContent = `Py ${sys.python}`;
    }

    if (payload.ws_clients !== undefined) {
      $('sys-clients').textContent = String(payload.ws_clients);
    }

    const cpuVal = $('sys-cpu-val');
    const cpuBar = $('sys-cpu-bar');
    if (sys.cpu_percent !== null && sys.cpu_percent !== undefined) {
      cpuVal.textContent = `${sys.cpu_percent.toFixed(1)}%` + (sys.cpu_cores ? ` · ${sys.cpu_cores}C` : '');
      cpuBar.style.width = `${Math.min(100, sys.cpu_percent)}%`;
    } else {
      cpuVal.textContent = 'N/A';
      cpuBar.style.width = '0%';
    }

    const memVal = $('sys-mem-val');
    const memBar = $('sys-mem-bar');
    if (sys.memory_percent !== null && sys.memory_percent !== undefined) {
      memVal.textContent = `${sys.memory_percent.toFixed(1)}% (${Math.round(sys.memory_used_mb)}/${Math.round(sys.memory_total_mb)} MB)`;
      memBar.style.width = `${Math.min(100, sys.memory_percent)}%`;
    } else {
      memVal.textContent = 'N/A';
      memBar.style.width = '0%';
    }

    $('sys-rss').textContent = (sys.process_memory_mb !== null && sys.process_memory_mb !== undefined)
      ? `${sys.process_memory_mb.toFixed(1)} MB`
      : 'N/A';

    const note = $('sys-psutil-note');
    if (note) note.classList.toggle('hidden', !!sys.psutil);
  }

  function setOffline() {
    $('sys-backend').textContent = 'OFFLINE';
    $('sys-ws').textContent = 'DISCONNECTED';
  }

  return {
    renderTelemetry,
    setOffline,
  };
})();

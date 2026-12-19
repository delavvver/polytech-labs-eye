/* POLYTECH LABS / EYE CONTROL — Main Bootstrap & Event Bus Wiring */
'use strict';

(function () {
  function applyFullState(state) {
    if (!state) return;

    if (state.eye) {
      if (state.eye.settings) {
        window.PL.eye.applySettings(state.eye.settings);
        window.PL.settings.syncUiFromSettings(state.eye.settings);
      }
      if (state.eye.state) {
        window.PL.eye.setState(state.eye.state);
        window.PL.settings.syncStateButtons(state.eye.state);
      }
    }

    if (state.camera) {
      window.PL.camera.renderStatus(state.camera);
    }

    if (state.ai) {
      window.PL.ai.renderStatus(state.ai);
    }

    if (state.system) {
      window.PL.system.renderTelemetry({
        system: state.system,
        camera: state.camera,
        ai_status: state.ai?.status,
        ws_clients: state.ws_clients,
      });
    }

    if (state.esp32) {
      window.PL.hardware.render(state.esp32);
    }
  }

  function bindWebSocket() {
    const ws = window.PL.ws;

    ws.on('status', ({ connected }) => {
      window.PL.desktop.setWsIndicator(connected);
      if (!connected) {
        window.PL.system.setOffline();
        window.PL.console.push({
          ts: Date.now(),
          source: 'WS',
          level: 'warn',
          message: 'WebSocket disconnected — attempting reconnect...',
        });
      }
    });

    ws.on('init', (data) => {
      if (data?.logs) window.PL.console.loadHistory(data.logs);
      if (data?.state) applyFullState(data.state);
    });

    ws.on('telemetry', (data) => {
      window.PL.system.renderTelemetry(data);
      if (data?.camera) window.PL.camera.renderStatus(data.camera);
      if (data?.ai_status) window.PL.desktop.setAiIndicator(data.ai_status);
      if (data?.eye_state && data.eye_state !== window.PL.eye.getState()) {
        window.PL.eye.setState(data.eye_state);
        window.PL.settings.syncStateButtons(data.eye_state);
      }
    });

    ws.on('eye_state', (snap) => {
      if (snap?.state) {
        window.PL.eye.setState(snap.state);
        window.PL.settings.syncStateButtons(snap.state);
      }
    });

    ws.on('eye_settings', (settings) => {
      if (settings) {
        window.PL.eye.applySettings(settings);
        window.PL.settings.syncUiFromSettings(settings);
      }
    });

    ws.on('eye_target', (target) => {
      if (target) window.PL.eye.setExternalTarget(target.x, target.y);
    });

    ws.on('camera_status', (status) => {
      window.PL.camera.renderStatus(status);
    });

    ws.on('ai_status', (status) => {
      window.PL.ai.renderStatus(status);
    });

    ws.on('esp32_update', (snap) => {
      window.PL.hardware.render(snap);
    });

    ws.on('log', (entry) => {
      window.PL.console.push(entry);
    });

    ws.on('logs_cleared', () => {
      window.PL.console.clearLocal();
    });

    ws.connect();
  }

  function boot() {
    window.PL.shell.init();
    window.PL.desktop.init();
    window.PL.eye.init();
    window.PL.windows.init();
    window.PL.settings.init();
    window.PL.camera.init();
    window.PL.ai.init();
    window.PL.console.init();
    window.PL.hardware.init();
    bindWebSocket();

    // Initial HTTP fallback state fetch in case WS handshake is delayed
    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((state) => {
        if (state) applyFullState(state);
      })
      .catch(() => {
        window.PL.console.push({
          ts: Date.now(),
          source: 'UI',
          level: 'warn',
          message: 'Backend API not reachable yet — running standalone shell until connected.',
        });
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

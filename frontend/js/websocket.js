/* POLYTECH LABS / EYE CONTROL — Reconnecting WebSocket Client */
'use strict';

window.PL = window.PL || {};

window.PL.ws = (function () {
  let socket = null;
  let reconnectTimer = null;
  let pingTimer = null;
  let attempt = 0;
  let connected = false;
  const listeners = new Map();

  function on(eventType, handler) {
    if (!listeners.has(eventType)) listeners.set(eventType, new Set());
    listeners.get(eventType).add(handler);
  }

  function emit(eventType, data) {
    const handlers = listeners.get(eventType);
    if (!handlers) return;
    for (const fn of handlers) {
      try {
        fn(data);
      } catch (err) {
        console.error('[WS handler error]', eventType, err);
      }
    }
  }

  function setStatus(isConnected) {
    connected = isConnected;
    emit('status', { connected: isConnected, attempt });
  }

  function send(type, data) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify({ type, data: data || {} }));
      return true;
    } catch (_) {
      return false;
    }
  }

  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    const delay = Math.min(8000, 600 * Math.pow(1.45, Math.min(attempt, 8)));
    attempt += 1;
    reconnectTimer = setTimeout(connect, delay);
  }

  function connect() {
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws`;

    try {
      socket = new WebSocket(url);
    } catch (_) {
      setStatus(false);
      scheduleReconnect();
      return;
    }

    socket.onopen = () => {
      attempt = 0;
      setStatus(true);
      clearInterval(pingTimer);
      pingTimer = setInterval(() => send('ping', { ts: Date.now() }), 15000);
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg && msg.type) emit(msg.type, msg.data);
      } catch (_) {
        // Ignore malformed messages
      }
    };

    socket.onerror = () => {
      // onclose will trigger reconnect
    };

    socket.onclose = () => {
      clearInterval(pingTimer);
      pingTimer = null;
      socket = null;
      setStatus(false);
      scheduleReconnect();
    };
  }

  return {
    connect,
    send,
    on,
    isConnected: () => connected,
  };
})();

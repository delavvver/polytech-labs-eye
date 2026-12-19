/* POLYTECH LABS / EYE CONTROL — AI Connection Module */
'use strict';

window.PL = window.PL || {};

window.PL.ai = (function () {
  const $ = (id) => document.getElementById(id);
  let providersMeta = {};
  let chatHistory = [];
  let chatBusy = false;

  function appendChatMsg(role, text, meta) {
    const area = $('ai-chat-messages');
    if (!area) return;
    const box = document.createElement('div');
    box.className = `chat-msg ${role}`;

    if (role === 'user' || role === 'assistant') {
      const rLabel = document.createElement('div');
      rLabel.className = 'chat-role';
      rLabel.textContent = meta ? `${role.toUpperCase()} · ${meta}` : role.toUpperCase();
      box.appendChild(rLabel);
    }

    const body = document.createElement('div');
    body.textContent = text;
    box.appendChild(body);
    area.appendChild(box);
    area.scrollTop = area.scrollHeight;
  }

  async function sendChatMessage() {
    if (chatBusy) return;
    const input = $('ai-chat-input');
    const btn = $('ai-chat-send-btn');
    const meta = $('ai-chat-meta');
    const text = (input?.value || '').trim();
    if (!text) return;

    input.value = '';
    appendChatMsg('user', text);
    chatBusy = true;
    if (btn) btn.disabled = true;
    if (meta) meta.textContent = 'PROCESSING...';

    try {
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: chatHistory.slice(-12),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || `HTTP ${resp.status}`);

      chatHistory.push({ role: 'user', content: text });
      chatHistory.push({ role: 'assistant', content: data.text });
      appendChatMsg('assistant', data.text, `${data.model} · ${data.latency_ms}ms`);
      if (meta) meta.textContent = `OK · ${data.latency_ms} ms`;
    } catch (err) {
      appendChatMsg('system', `ERROR: ${err.message}`);
      if (meta) meta.textContent = 'ERROR';
      window.PL.desktop.notify('AI', err.message, 'error');
    } finally {
      chatBusy = false;
      if (btn) btn.disabled = false;
      input?.focus();
    }
  }

  function clearChat() {
    chatHistory = [];
    const area = $('ai-chat-messages');
    if (area) {
      area.innerHTML = '<div class="chat-msg system">Chat history cleared.</div>';
    }
    const meta = $('ai-chat-meta');
    if (meta) meta.textContent = 'READY';
  }

  function populateProviders(meta, active) {
    providersMeta = meta || {};
    const sel = $('ai-provider');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '';
    for (const [key, info] of Object.entries(providersMeta)) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = info.label || key;
      if (key === (active || prev)) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  function renderStatus(data) {
    if (!data) return;
    if (data.providers) populateProviders(data.providers, data.provider);

    $('ai-stat-status').textContent = data.status || 'DISCONNECTED';
    $('ai-stat-latency').textContent = Number.isFinite(data.latency_ms) ? `${data.latency_ms} ms` : '—';
    $('ai-stat-provider').textContent = data.provider_label || data.provider || '—';
    $('ai-stat-model').textContent = data.model || '—';

    if (document.activeElement !== $('ai-model')) $('ai-model').value = data.model || '';
    if (document.activeElement !== $('ai-base-url')) $('ai-base-url').value = data.base_url || '';

    const ind = $('ai-key-indicator');
    if (ind) {
      ind.textContent = data.has_key ? `STORED: ${data.key_masked}` : (data.requires_key ? 'KEY REQUIRED' : 'OPTIONAL');
    }

    const msgBox = $('ai-message-box');
    if (data.error) {
      msgBox.textContent = data.error;
      msgBox.className = 'notice-box error';
    } else if (data.status === 'CONNECTED') {
      msgBox.textContent = `Connected to ${data.provider_label} (${data.effective_base_url}).`;
      msgBox.className = 'notice-box ok';
    } else {
      msgBox.textContent = 'API keys are saved strictly on the Python backend and never returned in plaintext.';
      msgBox.className = 'notice-box';
    }

    const wrap = $('ai-models-wrap');
    const list = $('ai-models-list');
    const models = (data.available_models && data.available_models.length)
      ? data.available_models
      : (providersMeta[data.provider]?.models || []);

    if (models.length && list && wrap) {
      wrap.classList.remove('hidden');
      list.innerHTML = '';
      for (const m of models) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.textContent = m;
        chip.addEventListener('click', () => {
          $('ai-model').value = m;
        });
        list.appendChild(chip);
      }
    }

    if (window.PL.desktop) window.PL.desktop.setAiIndicator(data);
  }

  async function saveConfig(clearKey = false) {
    const keyInput = $('ai-api-key');
    const body = {
      provider: $('ai-provider').value,
      model: $('ai-model').value.trim(),
      base_url: $('ai-base-url').value.trim(),
      clear_key: clearKey,
    };
    if (!clearKey && keyInput.value.trim()) {
      body.api_key = keyInput.value.trim();
    }

    try {
      const resp = await fetch('/api/ai/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || `HTTP ${resp.status}`);
      keyInput.value = '';
      renderStatus(data);
      window.PL.desktop.notify('AI', clearKey ? 'Stored API key cleared' : 'Configuration saved');
    } catch (err) {
      window.PL.desktop.notify('AI', err.message, 'error');
    }
  }

  async function testConnection() {
    const btn = $('ai-test-btn');
    btn.disabled = true;
    btn.textContent = 'TESTING...';
    try {
      // Save unsaved form fields before testing
      await saveConfig(false);
      const resp = await fetch('/api/ai/test', { method: 'POST' });
      const data = await resp.json();
      renderStatus(data);
      if (data.status === 'CONNECTED') {
        window.PL.desktop.notify('AI', `Connected (${data.latency_ms} ms)`);
      } else {
        window.PL.desktop.notify('AI', data.error || 'Connection failed', 'error');
      }
    } catch (err) {
      window.PL.desktop.notify('AI', err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'TEST CONNECTION';
    }
  }

  function init() {
    $('ai-provider')?.addEventListener('change', (e) => {
      const info = providersMeta[e.target.value];
      if (info && info.models && info.models.length) {
        $('ai-model').value = info.models[0];
      }
    });
    $('ai-save-btn')?.addEventListener('click', () => saveConfig(false));
    $('ai-test-btn')?.addEventListener('click', testConnection);
    $('ai-clear-key-btn')?.addEventListener('click', () => saveConfig(true));
    $('ai-chat-send-btn')?.addEventListener('click', sendChatMessage);
    $('ai-chat-clear-btn')?.addEventListener('click', clearChat);
    $('ai-chat-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendChatMessage();
      }
    });
  }

  return {
    init,
    renderStatus,
  };
})();

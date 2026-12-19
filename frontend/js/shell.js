/* POLYTECH LABS / EYE CONTROL — Shell Settings (Theme, Performance Mode, Logo Size, RU/EN i18n) */
'use strict';

window.PL = window.PL || {};

window.PL.shell = (function () {
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'polytech_shell_prefs_v1';

  const I18N = {
    en: {
      'win.ai': 'AI ASSISTANT',
      'win.shell': 'SHELL SETTINGS',
      'tb.cam': 'CAM',
      'tb.eye': 'EYE',
      'tb.ai': 'AI',
      'tb.sys': 'SYS',
      'tb.log': 'LOG',
      'tb.hw': 'HW',
      'tb.shell': 'SHELL',
      'cam.source': 'SOURCE',
      'cam.sourceLocal': 'LOCAL (OPENCV)',
      'cam.sourceEye': 'EYE STREAM (URL)',
      'cam.resolution': 'RESOLUTION',
      'cam.device': 'DEVICE',
      'cam.streamUrl': 'EYE CAMERA STREAM URL',
      'cam.start': 'START',
      'cam.stop': 'STOP',
      'cam.scan': 'SCAN',
      'ai.tabConfig': 'CONFIG',
      'ai.tabChat': 'CHAT',
      'ai.provider': 'PROVIDER',
      'ai.model': 'MODEL',
      'ai.baseUrl': 'BASE URL (OPTIONAL)',
      'ai.saveConfig': 'SAVE CONFIG',
      'ai.test': 'TEST CONNECTION',
      'ai.clearKey': 'CLEAR KEY',
      'ai.send': 'SEND',
      'ai.clearChat': 'CLEAR',
      'ai.chatHint': 'Configure your API key in CONFIG tab, then send a message to talk directly with the model.',
      'ai.chatPlaceholder': 'Message...',
      'shell.theme': 'THEME',
      'shell.themeDark': 'BLACK',
      'shell.themeLight': 'WHITE',
      'shell.language': 'LANGUAGE',
      'shell.perfTitle': 'PERFORMANCE MODE',
      'shell.perfDesc': 'Disable blur, shadows, glow & orbital animations',
      'shell.logoSize': 'LOGO SIZE',
      'shell.resetLayout': 'RESET WINDOW LAYOUT',
    },
    ru: {
      'win.ai': 'ИИ-АССИСТЕНТ',
      'win.shell': 'НАСТРОЙКИ ОБОЛОЧКИ',
      'tb.cam': 'КАМ',
      'tb.eye': 'ГЛАЗ',
      'tb.ai': 'ИИ',
      'tb.sys': 'СИС',
      'tb.log': 'ЛОГ',
      'tb.hw': 'ЖЕЛЕЗО',
      'tb.shell': 'ОБОЛОЧКА',
      'cam.source': 'ИСТОЧНИК',
      'cam.sourceLocal': 'ЛОКАЛЬНАЯ (OPENCV)',
      'cam.sourceEye': 'ПОТОК ИЗ ГЛАЗА (URL)',
      'cam.resolution': 'РАЗРЕШЕНИЕ',
      'cam.device': 'УСТРОЙСТВО',
      'cam.streamUrl': 'URL ПОТОКА КАМЕРЫ ГЛАЗА',
      'cam.start': 'СТАРТ',
      'cam.stop': 'СТОП',
      'cam.scan': 'ПОИСК',
      'ai.tabConfig': 'НАСТРОЙКА',
      'ai.tabChat': 'ЧАТ',
      'ai.provider': 'ПРОВАЙДЕР',
      'ai.model': 'МОДЕЛЬ',
      'ai.baseUrl': 'BASE URL (ОПЦИОНАЛЬНО)',
      'ai.saveConfig': 'СОХРАНИТЬ',
      'ai.test': 'ПРОВЕРИТЬ СВЯЗЬ',
      'ai.clearKey': 'УДАЛИТЬ КЛЮЧ',
      'ai.send': 'ОТПРАВИТЬ',
      'ai.clearChat': 'ОЧИСТИТЬ',
      'ai.chatHint': 'Укажите API-ключ во вкладке «НАСТРОЙКА», затем отправьте сообщение модели.',
      'ai.chatPlaceholder': 'Сообщение...',
      'shell.theme': 'ТЕМА',
      'shell.themeDark': 'ЧЁРНАЯ',
      'shell.themeLight': 'БЕЛАЯ',
      'shell.language': 'ЯЗЫК',
      'shell.perfTitle': 'РЕЖИМ ПРОИЗВОДИТЕЛЬНОСТИ',
      'shell.perfDesc': 'Отключить блюр, тени, свечение и фоновые вращения',
      'shell.logoSize': 'РАЗМЕР ЛОГОТИПА',
      'shell.resetLayout': 'СБРОСИТЬ ОКНА',
    },
  };

  let prefs = {
    theme: 'dark',
    lang: 'ru',
    perf: false,
    logoSize: 22,
  };

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.theme === 'light' || parsed.theme === 'dark') prefs.theme = parsed.theme;
          if (parsed.lang === 'en' || parsed.lang === 'ru') prefs.lang = parsed.lang;
          if (typeof parsed.perf === 'boolean') prefs.perf = parsed.perf;
          if (Number.isFinite(parsed.logoSize)) prefs.logoSize = Math.max(16, Math.min(32, Math.round(parsed.logoSize)));
        }
      }
    } catch (_) {}
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  function applyTheme(theme) {
    prefs.theme = theme === 'light' ? 'light' : 'dark';
    document.body.dataset.theme = prefs.theme;
    $('theme-dark-btn')?.classList.toggle('active', prefs.theme === 'dark');
    $('theme-light-btn')?.classList.toggle('active', prefs.theme === 'light');
    savePrefs();
  }

  function applyPerf(enabled) {
    prefs.perf = !!enabled;
    document.body.dataset.perf = prefs.perf ? 'true' : 'false';
    const toggle = $('shell-perf-toggle');
    if (toggle) toggle.checked = prefs.perf;
    savePrefs();
  }

  function applyLogoSize(px) {
    prefs.logoSize = Math.max(16, Math.min(32, Math.round(Number(px) || 22)));
    const img = $('topbar-logo');
    if (img) img.style.height = `${prefs.logoSize}px`;
    const slider = $('shell-logo-size');
    if (slider && document.activeElement !== slider) slider.value = String(prefs.logoSize);
    const val = $('shell-logo-size-val');
    if (val) val.textContent = `${prefs.logoSize}px`;
    savePrefs();
  }

  function applyLang(lang) {
    prefs.lang = lang === 'en' ? 'en' : 'ru';
    document.documentElement.lang = prefs.lang;
    const dict = I18N[prefs.lang];

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      if (dict[key]) el.textContent = dict[key];
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.dataset.i18nPlaceholder;
      if (dict[key]) el.setAttribute('placeholder', dict[key]);
    });

    $('lang-ru-btn')?.classList.toggle('active', prefs.lang === 'ru');
    $('lang-en-btn')?.classList.toggle('active', prefs.lang === 'en');
    savePrefs();
  }

  function init() {
    loadPrefs();
    applyTheme(prefs.theme);
    applyPerf(prefs.perf);
    applyLogoSize(prefs.logoSize);
    applyLang(prefs.lang);

    $('theme-dark-btn')?.addEventListener('click', () => applyTheme('dark'));
    $('theme-light-btn')?.addEventListener('click', () => applyTheme('light'));
    $('lang-ru-btn')?.addEventListener('click', () => applyLang('ru'));
    $('lang-en-btn')?.addEventListener('click', () => applyLang('en'));

    $('shell-perf-toggle')?.addEventListener('change', (e) => {
      applyPerf(e.target.checked);
      window.PL.desktop?.notify(
        'SHELL',
        e.target.checked
          ? (prefs.lang === 'ru' ? 'Режим производительности включён' : 'Performance mode enabled')
          : (prefs.lang === 'ru' ? 'Визуальные эффекты включены' : 'Visual effects enabled')
      );
    });

    $('shell-logo-size')?.addEventListener('input', (e) => {
      applyLogoSize(e.target.value);
    });

    $('shell-reset-layout-btn')?.addEventListener('click', () => {
      try { localStorage.removeItem('polytech_window_layout_v1'); } catch (_) {}
      location.reload();
    });
  }

  return {
    init,
    applyTheme,
    applyLang,
    applyPerf,
    getPrefs: () => ({ ...prefs }),
  };
})();

/* POLYTECH LABS / EYE CONTROL — Central Digital Eye Engine (NGC 6543 Aesthetic) */
'use strict';

window.PL = window.PL || {};

window.PL.eye = (function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);

  let state = 'idle';
  let settings = {
    size: 340,
    scale: 1.0,
    offsetX: 0,
    offsetY: -18,
    glowIntensity: 0.45,
    detailLevel: 3,
    animationSpeed: 1.0,
    pupilSpeed: 0.6,
    pupilAmplitude: 0.65,
    blinkInterval: 4.8,
    blinkDuration: 0.16,
    reactivity: 0.8,
    idleBehavior: true,
    calibration: {
      calibrated: false,
      centerX: 0,
      centerY: 0,
      rangeX: 1,
      rangeY: 1,
      invertX: false,
      invertY: false,
    },
  };

  // Runtime animation state
  let gazeX = 0;
  let gazeY = 0;
  let targetX = 0;
  let targetY = 0;
  let pointerX = 0;
  let pointerY = 0;
  let lastPointerMove = 0;
  let pupilRadius = 26;
  let targetPupilRadius = 26;

  let blinkPhase = 0; // 0 = open, 1 = closed
  let isBlinking = false;
  let blinkStart = 0;
  let nextBlinkAt = performance.now() + 3600;
  let nextSaccadeAt = performance.now() + 1800;
  let lastFrame = performance.now();
  let lastDetailBuilt = -1;

  function makeEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function rebuildDetailGeometry(level) {
    const lv = Math.max(1, Math.min(4, Math.round(level)));
    if (lv === lastDetailBuilt) return;
    lastDetailBuilt = lv;

    const outerTicks = $('eye-outer-ticks');
    if (outerTicks) {
      outerTicks.innerHTML = '';
      const count = lv === 1 ? 12 : lv === 2 ? 24 : lv === 3 ? 48 : 72;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const major = i % (count / 12) === 0;
        const r1 = 178;
        const r2 = major ? 189 : (lv >= 3 && i % 2 === 0 ? 184 : 181);
        outerTicks.appendChild(
          makeEl('line', {
            x1: (200 + Math.cos(ang) * r1).toFixed(1),
            y1: (200 + Math.sin(ang) * r1).toFixed(1),
            x2: (200 + Math.cos(ang) * r2).toFixed(1),
            y2: (200 + Math.sin(ang) * r2).toFixed(1),
            stroke: major ? 'rgba(255,255,255,0.52)' : 'rgba(255,255,255,0.2)',
            'stroke-width': major ? '1' : '0.6',
          })
        );
      }
    }

    const irisFibers = $('eye-iris-fibers');
    if (irisFibers) {
      irisFibers.innerHTML = '';
      const count = lv === 1 ? 16 : lv === 2 ? 32 : lv === 3 ? 48 : 72;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const major = i % 4 === 0;
        const r1 = major ? 36 : 42;
        const r2 = major ? 74 : (lv >= 3 && i % 2 === 0 ? 68 : 62);
        irisFibers.appendChild(
          makeEl('line', {
            x1: (200 + Math.cos(ang) * r1).toFixed(1),
            y1: (200 + Math.sin(ang) * r1).toFixed(1),
            x2: (200 + Math.cos(ang) * r2).toFixed(1),
            y2: (200 + Math.sin(ang) * r2).toFixed(1),
            stroke: major ? 'rgba(255,255,255,0.44)' : 'rgba(255,255,255,0.16)',
            'stroke-width': major ? '0.85' : '0.5',
          })
        );
      }
    }
  }

  function applyVisualSettings() {
    const svg = $('eye-svg');
    const mount = $('eye-mount');
    if (!svg || !mount) return;

    svg.setAttribute('width', String(settings.size));
    svg.setAttribute('height', String(settings.size));
    mount.style.transform = `translate(${settings.offsetX}px, ${settings.offsetY}px) scale(${settings.scale})`;
    mount.style.setProperty('--eye-glow', (settings.glowIntensity * 0.36).toFixed(3));
    mount.style.setProperty('--eye-speed', String(settings.animationSpeed || 1));

    rebuildDetailGeometry(settings.detailLevel);

    const blinkLabel = $('corner-blink');
    if (blinkLabel) blinkLabel.textContent = `${settings.blinkInterval.toFixed(1)}S`;
  }

  function setLidOpenness(openRatio) {
    // openRatio: 1.0 = open, 0.04 = closed
    const topCtrl = 200 - 108 * openRatio;
    const botCtrl = 200 + 108 * openRatio;
    const d = `M 38 200 C 102 ${topCtrl.toFixed(1)}, 298 ${topCtrl.toFixed(1)}, 362 200 C 298 ${botCtrl.toFixed(1)}, 102 ${botCtrl.toFixed(1)}, 38 200 Z`;
    const clipPath = $('eye-lid-path');
    const strokePath = $('eye-lid-stroke');
    if (clipPath) clipPath.setAttribute('d', d);
    if (strokePath) strokePath.setAttribute('d', d);
  }

  function triggerBlink() {
    if (state === 'disconnected') return;
    isBlinking = true;
    blinkStart = performance.now();
  }

  function scheduleNextBlink(now) {
    const baseMs = Math.max(1500, settings.blinkInterval * 1000);
    const jitter = baseMs * (0.65 + Math.random() * 0.7);
    nextBlinkAt = now + jitter;
  }

  function setState(newState) {
    const normalized = String(newState || 'idle').toLowerCase();
    state = normalized;
    const mount = $('eye-mount');
    const badgeText = $('eye-state-text');
    const badgeDot = $('eye-state-dot');

    if (mount) mount.dataset.state = normalized;
    if (badgeText) badgeText.textContent = normalized.toUpperCase();
    if (badgeDot) {
      badgeDot.className = 'status-dot ' + (
        normalized === 'error' ? 'error' :
        normalized === 'disconnected' ? '' :
        normalized === 'processing' || normalized === 'listening' ? 'warn' : 'online'
      );
    }

    if (window.PL.desktop) window.PL.desktop.setEyeIndicator(normalized);
    if (normalized === 'disconnected') {
      targetX = 0;
      targetY = 0;
    }
  }

  function applySettings(patch) {
    settings = {
      ...settings,
      ...patch,
      calibration: {
        ...settings.calibration,
        ...(patch.calibration || {}),
      },
    };
    applyVisualSettings();
  }

  function setExternalTarget(x, y) {
    const cal = settings.calibration || {};
    let nx = Number(x) || 0;
    let ny = Number(y) || 0;
    if (cal.invertX) nx = -nx;
    if (cal.invertY) ny = -ny;
    targetX = Math.max(-1, Math.min(1, nx * (cal.rangeX || 1) + (cal.centerX || 0)));
    targetY = Math.max(-1, Math.min(1, ny * (cal.rangeY || 1) + (cal.centerY || 0)));
  }

  function setCalibrationMode(enabled) {
    const mount = $('eye-mount');
    if (mount) mount.classList.toggle('calibrating', !!enabled);
  }

  function updateFrame(now) {
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;

    // Decide desired gaze target
    const pointerRecent = (now - lastPointerMove) < 2600 && settings.reactivity > 0.02;
    const cal = settings.calibration || {};

    if (state === 'disconnected') {
      targetX = cal.centerX || 0;
      targetY = cal.centerY || 0;
    } else if (state === 'processing') {
      const t = now * 0.0022 * settings.animationSpeed;
      targetX = Math.sin(t * 2.1) * 0.24 * settings.pupilAmplitude + (cal.centerX || 0);
      targetY = Math.cos(t * 1.4) * 0.12 * settings.pupilAmplitude + (cal.centerY || 0);
    } else if (pointerRecent) {
      let rx = pointerX * settings.reactivity;
      let ry = pointerY * settings.reactivity;
      if (cal.invertX) rx = -rx;
      if (cal.invertY) ry = -ry;
      targetX = Math.max(-1, Math.min(1, rx + (cal.centerX || 0)));
      targetY = Math.max(-1, Math.min(1, ry + (cal.centerY || 0)));
    } else if (settings.idleBehavior && now >= nextSaccadeAt) {
      const amp = settings.pupilAmplitude * (state === 'listening' ? 0.3 : 0.72);
      targetX = (Math.random() * 2 - 1) * amp + (cal.centerX || 0);
      targetY = (Math.random() * 2 - 1) * (amp * 0.55) + (cal.centerY || 0);
      nextSaccadeAt = now + (1800 + Math.random() * 3400) / Math.max(0.3, settings.animationSpeed);
    }

    // Smooth gaze interpolation
    const smoothRate = Math.max(0.8, settings.pupilSpeed * 9.5);
    const alpha = 1 - Math.exp(-dt * smoothRate);
    gazeX += (targetX - gazeX) * alpha;
    gazeY += (targetY - gazeY) * alpha;

    // Pupil dilation based on state + organic breathing
    const breath = Math.sin(now * 0.0018 * settings.animationSpeed) * 1.4;
    if (state === 'active') targetPupilRadius = 29 + breath;
    else if (state === 'listening') targetPupilRadius = 33 + Math.sin(now * 0.005) * 2.2;
    else if (state === 'processing') targetPupilRadius = 21 + Math.sin(now * 0.008) * 2.6;
    else if (state === 'error') targetPupilRadius = 17 + Math.sin(now * 0.015) * 1.2;
    else if (state === 'disconnected') targetPupilRadius = 24;
    else targetPupilRadius = 25.5 + breath;

    pupilRadius += (targetPupilRadius - pupilRadius) * (1 - Math.exp(-dt * 6));

    // Apply gaze transform & pupil radius
    const maxShiftX = 48 * Math.max(0.1, settings.pupilAmplitude);
    const maxShiftY = 26 * Math.max(0.1, settings.pupilAmplitude);
    const gx = gazeX * maxShiftX;
    const gy = gazeY * maxShiftY;

    const gazeGroup = $('eye-gaze-group');
    if (gazeGroup) {
      gazeGroup.setAttribute('transform', `translate(${gx.toFixed(2)}, ${gy.toFixed(2)})`);
    }

    const pupil = $('eye-pupil');
    const halo = $('eye-pupil-halo');
    const inner = $('eye-pupil-inner');
    if (pupil) pupil.setAttribute('r', pupilRadius.toFixed(2));
    if (halo) halo.setAttribute('r', (pupilRadius + 8).toFixed(2));
    if (inner) inner.setAttribute('r', Math.max(4, pupilRadius * 0.36).toFixed(2));

    // Blinking animation
    if (!isBlinking && state !== 'disconnected' && now >= nextBlinkAt) {
      triggerBlink();
      scheduleNextBlink(now);
    }

    if (isBlinking) {
      const durMs = Math.max(80, settings.blinkDuration * 1000);
      const elapsed = now - blinkStart;
      const p = elapsed / durMs;
      if (p >= 1) {
        isBlinking = false;
        blinkPhase = 0;
      } else {
        // Fast close, smooth open
        blinkPhase = p < 0.42 ? (p / 0.42) : (1 - (p - 0.42) / 0.58);
      }
      setLidOpenness(Math.max(0.03, 1 - blinkPhase));
    } else if (state === 'disconnected') {
      setLidOpenness(0.32);
    } else if (state === 'error') {
      setLidOpenness(0.84);
    } else {
      setLidOpenness(1.0);
    }

    // Update coordinate readouts
    const coords = $('eye-coords');
    const sx = (gazeX >= 0 ? '+' : '') + gazeX.toFixed(2);
    const sy = (gazeY >= 0 ? '+' : '') + gazeY.toFixed(2);
    if (coords) coords.textContent = `X ${sx} · Y ${sy} · PUPIL ${pupilRadius.toFixed(1)}PX`;

    const cvec = $('corner-vec');
    if (cvec) {
      const vx = (gazeX >= 0 ? '+' : '') + gazeX.toFixed(3);
      const vy = (gazeY >= 0 ? '+' : '') + gazeY.toFixed(3);
      cvec.textContent = `${vx}, ${vy}`;
    }

    requestAnimationFrame(updateFrame);
  }

  function init() {
    applyVisualSettings();
    setState(state);

    // Subtle pointer tracking across workspace
    document.addEventListener('pointermove', (e) => {
      const ws = $('workspace');
      if (!ws) return;
      const rect = ws.getBoundingClientRect();
      const cx = rect.left + rect.width / 2 + (settings.offsetX || 0);
      const cy = rect.top + rect.height / 2 + (settings.offsetY || 0);
      pointerX = Math.max(-1, Math.min(1, (e.clientX - cx) / Math.max(120, rect.width * 0.42)));
      pointerY = Math.max(-1, Math.min(1, (e.clientY - cy) / Math.max(120, rect.height * 0.42)));
      lastPointerMove = performance.now();
    });

    // Clicking the eye triggers a crisp blink
    const mount = $('eye-mount');
    if (mount) {
      mount.addEventListener('click', () => triggerBlink());
    }

    requestAnimationFrame(updateFrame);
  }

  return {
    init,
    setState,
    getState: () => state,
    applySettings,
    getSettings: () => JSON.parse(JSON.stringify(settings)),
    setExternalTarget,
    setCalibrationMode,
    triggerBlink,
    center: () => {
      lastPointerMove = 0;
      targetX = settings.calibration?.centerX || 0;
      targetY = settings.calibration?.centerY || 0;
    },
  };
})();

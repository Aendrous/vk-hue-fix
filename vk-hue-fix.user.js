// ==UserScript==
// @name         VK Video — hue-rotate color fix
// @namespace    vk-hue-fix
// @version      2.2.0
// @description  VK Video color fix: scene presets (street/interior) for the upload's varying hue/saturation/brightness shift; applies hue-rotate + saturate + brightness to the main playing video. Shadow DOM, no iframe reloads.
// @match        https://vkvideo.ru/*
// @match        https://vk.com/video*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/Aendrous/vk-hue-fix/main/vk-hue-fix.user.js
// @downloadURL  https://raw.githubusercontent.com/Aendrous/vk-hue-fix/main/vk-hue-fix.user.js
// ==/UserScript==

(function () {
  'use strict';

  const STORE_KEY = 'vk-hue-fix-v2';
  const PANEL_ID = 'vk-hue2-panel';
  const ANGLE_ID = 'vk-hue2-angle';
  const SAT_ID = 'vk-hue2-sat';
  const BRI_ID = 'vk-hue2-bri';
  const BUTTON_ID = 'vk-hue2-button';
  const OUT_ID = 'vk-hue2-angle-out';
  const SAT_OUT_ID = 'vk-hue2-sat-out';
  const BRI_OUT_ID = 'vk-hue2-bri-out';
  const HIDE_OLD_ID = 'vk-hue2-hide-old';
  const OLD_IDS = ['vk-gb-swap-style', 'vk-gb-swap-filter', 'vk-gb-swap-button'];
  const OLD_HUE_STORE = 'vk-hue-fix';
  const OLD_GB_STORE = 'vk-gb-swap-mode';

  // Auto-enable for the uploader/channel -234262894 (and its video-ext iframe URL).
  const AUTO_RE = /video-234262894_|oid=-?234262894|234262894.*456304769/;

  const PRESETS = {
    street: { angle: 95, saturate: 0.45, brightness: 0.55 },
    interior: { angle: -5, saturate: 0.85, brightness: 0.88 }
  };

  // Recommended values for the reference source
  // vkvideo.ru/video-221125343_456247264:
  // the target upload has the hue rotated AND saturation/brightness boosted.
  let cfg = { mode: 'auto', angle: 95, saturate: 0.45, brightness: 0.55 };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    if (saved.mode === 'auto' || saved.mode === 'on' || saved.mode === 'off') cfg.mode = saved.mode;
    if (typeof saved.angle === 'number' && isFinite(saved.angle)) cfg.angle = saved.angle;
    if (typeof saved.saturate === 'number' && isFinite(saved.saturate)) cfg.saturate = saved.saturate;
    if (typeof saved.brightness === 'number' && isFinite(saved.brightness)) cfg.brightness = saved.brightness;
  } catch (e) {}

  let currentVideo = null;
  let appliedVideo = null;
  let videoObserver = null;
  let scheduled = null;
  let migrationTries = 0;
  const originalFilters = new WeakMap();

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(cfg)); } catch (e) {}
  }

  function isTop() {
    try { return window.top === window; } catch (e) { return false; }
  }

  function autoMatch() {
    return AUTO_RE.test(location.href) || AUTO_RE.test(location.pathname);
  }

  function enabled() {
    if (cfg.mode === 'on') return true;
    if (cfg.mode === 'off') return false;
    return autoMatch();
  }

  function filterValue() {
    return 'hue-rotate(' + Number(cfg.angle) + 'deg) saturate(' +
      Number(cfg.saturate) + ') brightness(' + Number(cfg.brightness) + ')';
  }

  // Walks documents, open shadow roots and same-origin iframes.
  function forEachRoot(fn) {
    const visit = function (root, depth) {
      if (!root || depth > 8) return;
      fn(root);
      let all;
      try { all = root.querySelectorAll('*'); } catch (e) { return; }
      for (let i = 0; i < all.length; i++) {
        const el = all[i];
        if (el.shadowRoot) visit(el.shadowRoot, depth + 1);
        if (el.tagName === 'IFRAME') {
          let d = null;
          try { d = el.contentDocument; } catch (e) {}
          if (d) visit(d, depth + 1);
        }
      }
    };
    visit(document, 0);
  }

  // Turn off any older script that is still installed alongside this one:
  // the G/B userscript and the previous hue-rotate userscript (v2.0).
  function neutraliseOldScripts() {
    try { localStorage.setItem(OLD_GB_STORE, 'off'); } catch (e) {}
    try {
      const old = JSON.parse(localStorage.getItem(OLD_HUE_STORE) || '{}');
      localStorage.setItem(OLD_HUE_STORE, JSON.stringify({
        mode: 'off',
        angle: typeof old.angle === 'number' ? old.angle : 95
      }));
    } catch (e) {}

    const gbBtn = document.getElementById('vk-gb-swap-button');
    if (gbBtn && gbBtn.textContent && gbBtn.textContent.indexOf('вкл') !== -1) {
      try { gbBtn.click(); } catch (e) {}
    }
    const hueBtn = document.getElementById('vk-hue-button');
    if (hueBtn && hueBtn.textContent && hueBtn.textContent.indexOf('вкл') !== -1) {
      try { hueBtn.click(); } catch (e) {}
    }
  }

  function cleanupOld() {
    const hasOld = !!document.getElementById('vk-gb-swap-style') ||
                   !!document.getElementById('vk-gb-swap-filter') ||
                   !!document.getElementById('vk-gb-swap-button');
    if (hasOld) {
      forEachRoot(function (root) {
        for (let i = 0; i < OLD_IDS.length; i++) {
          const el = root.querySelector('#' + OLD_IDS[i]);
          if (el) el.remove();
        }
        let vids;
        try { vids = root.querySelectorAll('video'); } catch (e) { vids = []; }
        for (let i = 0; i < vids.length; i++) {
          const v = vids[i];
          const f = v.style.getPropertyValue('filter');
          if (f && f.indexOf('vk-gb-swap-filter') !== -1) v.style.removeProperty('filter');
        }
      });
    }

    neutraliseOldScripts();

    if (!document.getElementById(HIDE_OLD_ID)) {
      const st = document.createElement('style');
      st.id = HIDE_OLD_ID;
      // hide the old G/B button and the old v2.0 hue panel/button
      st.textContent = '#vk-gb-swap-button, #vk-hue-panel, #vk-hue-button { display:none !important }';
      (document.head || document.documentElement).appendChild(st);
    }
  }

  // Finds the largest visible <video> in the page (including shadow roots and
  // same-origin iframes). This is the player's output video, not thumbnails.
  function findMainVideo() {
    let best = null;
    let bestArea = 0;

    const visit = function (root, depth) {
      if (!root || depth > 8) return;
      let vids;
      try { vids = root.querySelectorAll('video'); } catch (e) { vids = []; }
      for (let i = 0; i < vids.length; i++) {
        const v = vids[i];
        const r = v.getBoundingClientRect();
        const area = r.width * r.height;
        if (area <= bestArea || r.width < 80 || r.height < 45) continue;
        let cs;
        try { cs = getComputedStyle(v); } catch (e) { cs = null; }
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) continue;
        best = v;
        bestArea = area;
      }

      let all;
      try { all = root.querySelectorAll('*'); } catch (e) { return; }
      for (let i = 0; i < all.length; i++) {
        const el = all[i];
        if (el.shadowRoot) visit(el.shadowRoot, depth + 1);
        if (el.tagName === 'IFRAME') {
          let d = null;
          try { d = el.contentDocument; } catch (e) {}
          if (d) visit(d, depth + 1);
        }
      }
    };

    visit(document, 0);
    return best;
  }

  function applyToVideo(v) {
    if (!v) return;
    if (appliedVideo && appliedVideo !== v) clearVideo(appliedVideo);

    if (!originalFilters.has(v)) {
      let value = v.style.getPropertyValue('filter');
      if (value && (value.indexOf('vk-gb-swap-filter') !== -1 || value.indexOf('hue-rotate(') !== -1)) {
        value = '';
      }
      originalFilters.set(v, {
        value: value,
        priority: value ? v.style.getPropertyPriority('filter') : ''
      });
    }

    const want = filterValue();
    if (v.style.getPropertyValue('filter') !== want || v.style.getPropertyPriority('filter') !== 'important') {
      v.style.setProperty('filter', want, 'important');
    }

    if (appliedVideo !== v) {
      appliedVideo = v;
      observeVideoStyle(v);
    } else if (!videoObserver) {
      observeVideoStyle(v);
    }
  }

  function clearVideo(v) {
    if (!v) return;
    const orig = originalFilters.get(v);
    if (orig) {
      if (orig.value) v.style.setProperty('filter', orig.value, orig.priority || '');
      else v.style.removeProperty('filter');
      originalFilters.delete(v);
    } else {
      v.style.removeProperty('filter');
    }
    if (appliedVideo === v) {
      appliedVideo = null;
      if (videoObserver) {
        videoObserver.disconnect();
        videoObserver = null;
      }
    }
  }

  // If the player clears/rewrites the inline style, put the filter back.
  function observeVideoStyle(v) {
    if (videoObserver) {
      videoObserver.disconnect();
      videoObserver = null;
    }
    if (!v) return;
    try {
      videoObserver = new MutationObserver(function () {
        if (!enabled() || appliedVideo !== v) return;
        const want = filterValue();
        if (v.style.getPropertyValue('filter') !== want || v.style.getPropertyPriority('filter') !== 'important') {
          v.style.setProperty('filter', want, 'important');
        }
      });
      videoObserver.observe(v, { attributes: true, attributeFilter: ['style'] });
    } catch (e) {}
  }

  function ensure() {
    if (!enabled()) {
      if (appliedVideo) clearVideo(appliedVideo);
      currentVideo = null;
      return;
    }

    // Cheap path: the player video is still present and visible.
    if (currentVideo && currentVideo.isConnected) {
      const r = currentVideo.getBoundingClientRect();
      if (r.width >= 80 && r.height >= 45) {
        applyToVideo(currentVideo);
        return;
      }
      clearVideo(currentVideo);
      currentVideo = null;
    }

    // The full search is only needed when the video is missing/replaced.
    const v = findMainVideo();
    if (v) {
      currentVideo = v;
      applyToVideo(v);
    }
  }

  function scheduleEnsure() {
    if (scheduled) return;
    scheduled = setTimeout(function () {
      scheduled = null;
      ensure();
    }, 350);
  }

  function updatePanel() {
    if (!isTop() || !document.body) return;

    let panel = document.getElementById(PANEL_ID);
    if (panel && (!document.getElementById(SAT_ID) || !document.getElementById(BRI_ID))) {
      panel.remove();
      panel = null;
    }
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PANEL_ID;
      panel.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483647;display:flex;align-items:center;flex-wrap:wrap;gap:8px;max-width:640px;' +
        'padding:6px 10px;border:1px solid #666;border-radius:8px;background:#181818;color:#eee;' +
        'font:12px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;opacity:.9;';

      const btn = document.createElement('button');
      btn.id = BUTTON_ID;
      btn.type = 'button';
      btn.title = 'Включить/выключить исправление цвета';
      btn.style.cssText = 'padding:4px 8px;border:1px solid #666;border-radius:6px;background:#181818;color:#eee;font:inherit;cursor:pointer;';
      btn.addEventListener('click', function () {
        cfg.mode = enabled() ? 'off' : 'on';
        save();
        ensure();
        updatePanel();
      });
      panel.appendChild(btn);

      const presetDefs = [
        { label: 'Улица', title: 'Светлая сцена: hue 95°, sat 0.45, bri 0.55', values: PRESETS.street },
        { label: 'Интерьер', title: 'Тёмный интерьер: hue -5°, sat 0.85, bri 0.88', values: PRESETS.interior }
      ];
      for (const pd of presetDefs) {
        const pb = document.createElement('button');
        pb.type = 'button';
        pb.textContent = pd.label;
        pb.title = pd.title;
        pb.style.cssText = 'padding:3px 7px;border:1px solid #666;border-radius:6px;background:#202020;color:#eee;font:inherit;cursor:pointer;';
        pb.addEventListener('click', function () {
          cfg.mode = 'on';
          cfg.angle = pd.values.angle;
          cfg.saturate = pd.values.saturate;
          cfg.brightness = pd.values.brightness;
          save();
          ensure();
          updatePanel();
        });
        panel.appendChild(pb);
      }

      function addSlider(labelText, id, outId, min, max, step, prop, formatter, title) {
        const label = document.createElement('label');
        label.textContent = labelText;
        label.title = title;
        const input = document.createElement('input');
        input.id = id;
        input.type = 'range';
        input.min = String(min);
        input.max = String(max);
        input.step = String(step);
        input.value = String(cfg[prop]);
        input.title = title;
        input.style.width = '86px';
        input.addEventListener('input', function () {
          cfg[prop] = Number(input.value);
          save();
          if (enabled()) ensure();
          updatePanel();
        });
        const out = document.createElement('span');
        out.id = outId;
        out.textContent = formatter(cfg[prop]);
        panel.appendChild(label);
        panel.appendChild(input);
        panel.appendChild(out);
      }

      addSlider('Угол', ANGLE_ID, OUT_ID, -180, 180, 1, 'angle',
        function (v) { return Math.round(v) + '°'; }, 'Поворот оттенка (hue-rotate)');
      addSlider('Насыщ.', SAT_ID, SAT_OUT_ID, 0, 1.5, 0.01, 'saturate',
        function (v) { return Number(v).toFixed(2); }, 'Насыщенность (saturate)');
      addSlider('Ярк.', BRI_ID, BRI_OUT_ID, 0.3, 1.3, 0.01, 'brightness',
        function (v) { return Number(v).toFixed(2); }, 'Яркость (brightness)');

      document.body.appendChild(panel);
    }

    const btn = document.getElementById(BUTTON_ID);
    const angle = document.getElementById(ANGLE_ID);
    const angleOut = document.getElementById(OUT_ID);
    const sat = document.getElementById(SAT_ID);
    const satOut = document.getElementById(SAT_OUT_ID);
    const bri = document.getElementById(BRI_ID);
    const briOut = document.getElementById(BRI_OUT_ID);
    const on = enabled();

    if (btn) {
      btn.textContent = on ? 'Hue: вкл' : 'Hue: выкл';
      btn.style.borderColor = on ? '#4caf50' : '#666';
    }
    if (angle && document.activeElement !== angle) angle.value = String(cfg.angle);
    if (sat && document.activeElement !== sat) sat.value = String(cfg.saturate);
    if (bri && document.activeElement !== bri) bri.value = String(cfg.brightness);
    if (angleOut) angleOut.textContent = Math.round(cfg.angle) + '°';
    if (satOut) satOut.textContent = Number(cfg.saturate).toFixed(2);
    if (briOut) briOut.textContent = Number(cfg.brightness).toFixed(2);
  }

  function boot() {
    cleanupOld();
    ensure();
    updatePanel();

    // Catch the old v1 script's button if it appears a bit later.
    const migrationTimer = setInterval(function () {
      migrationTries++;
      neutraliseOldScripts();
      if (migrationTries > 20) clearInterval(migrationTimer);
    }, 500);

    // Lightweight check: only verifies the current video is still there and
    // reapplies the filter to it. The full DOM/shadow search is not repeated
    // while the player video exists.
    setInterval(function () {
      ensure();
      updatePanel();
    }, 2500);

    const domObserver = new MutationObserver(function () {
      if (!currentVideo || !currentVideo.isConnected) scheduleEnsure();
    });
    try { domObserver.observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();

// Paste into DevTools Console in the TOP frame of the VK video page.
// Applies the "Street" preset: hue-rotate(95deg) saturate(0.45) brightness(0.55)
// to the main visible <video>, including a video inside a shadow root.
// For dark interiors set ANGLE=-5, SATURATE=0.85, BRIGHTNESS=0.88 below.
// Reload the page to undo. For permanent use, install vk-hue-fix.user.js.
(() => {
  const ANGLE = 95;
  const SATURATE = 0.45;
  const BRIGHTNESS = 0.55;
  const FILTER = 'hue-rotate(' + ANGLE + 'deg) saturate(' + SATURATE + ') brightness(' + BRIGHTNESS + ')';
  const OLD_IDS = ['vk-gb-swap-style', 'vk-gb-swap-filter', 'vk-gb-swap-button'];

  // Disable old scripts (G/B and the previous v2.0 hue script) if they are
  // still active in this session.
  function neutraliseOld() {
    try { localStorage.setItem('vk-gb-swap-mode', 'off'); } catch (e) {}
    try {
      const old = JSON.parse(localStorage.getItem('vk-hue-fix') || '{}');
      localStorage.setItem('vk-hue-fix', JSON.stringify({
        mode: 'off',
        angle: typeof old.angle === 'number' ? old.angle : 95
      }));
    } catch (e) {}

    const gb = document.getElementById('vk-gb-swap-button');
    if (gb && gb.textContent && gb.textContent.indexOf('вкл') !== -1) {
      try { gb.click(); } catch (e) {}
    }
    const hue = document.getElementById('vk-hue-button');
    if (hue && hue.textContent && hue.textContent.indexOf('вкл') !== -1) {
      try { hue.click(); } catch (e) {}
    }
  }
  neutraliseOld();

  if (!window.__vkHueOldCheck) {
    let tries = 0;
    window.__vkHueOldCheck = setInterval(function () {
      tries++;
      neutraliseOld();
      if (tries > 20) clearInterval(window.__vkHueOldCheck);
    }, 500);
  }

  if (!document.getElementById('vk-hue2-hide-old')) {
    const st = document.createElement('style');
    st.id = 'vk-hue2-hide-old';
    st.textContent = '#vk-gb-swap-button, #vk-hue-panel, #vk-hue-button { display:none !important; }';
    (document.head || document.documentElement).appendChild(st);
  }

  function eachRoot(fn) {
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

  // Remove the old G/B script's DOM/inline filters if they are still present.
  eachRoot(function (root) {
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

  function findMainVideo() {
    let best = null;
    let bestArea = 0;
    eachRoot(function (root) {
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
    });
    return best;
  }

  let cur = null;
  function apply() {
    if (!cur || !cur.isConnected) {
      cur = findMainVideo();
      window.__vkHueVideo = cur;
    }
    if (!cur || !cur.isConnected) return;
    const r = cur.getBoundingClientRect();
    if (r.width < 80 || r.height < 45) {
      cur = findMainVideo();
      window.__vkHueVideo = cur;
      if (!cur) return;
    }
    if (cur.style.getPropertyValue('filter') !== FILTER || cur.style.getPropertyPriority('filter') !== 'important') {
      cur.style.setProperty('filter', FILTER, 'important');
    }
  }

  apply();
  if (!window.__vkHueTimer) window.__vkHueTimer = setInterval(apply, 2000);
  console.log('VK hue fix applied: ' + FILTER + '; target=' + (window.__vkHueVideo ? 'video' : 'not found'));
})();

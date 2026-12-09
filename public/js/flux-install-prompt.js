/**
 * "Put Flux on your home screen": a small card, shown to people using Flux in
 * a phone or tablet browser, that gets them to the installed app.
 *
 *   Android, Chrome/Edge/Samsung: the browser hands us beforeinstallprompt, so
 *     the card's button opens the real install dialog.
 *   iPhone and iPad: Apple gives websites no such button, so the card walks
 *     through Share → Add to Home Screen instead.
 *   Inside another app (Instagram, Discord…): those browsers cannot add
 *     anything to the home screen, so the first step is opening a real one.
 *
 * Never shown in the installed app, on a computer, or over something else that
 * is open. "Not now" hides it for two weeks, a second "Not now" for good.
 * The answer belongs to the device, not the account, so it is kept in plain
 * localStorage and never synced.
 */
(function () {
  'use strict';
  if (window.FluxInstallPrompt) return;

  const KEY = 'flux_install_prompt_v1'; // { no: times declined, at: ms, done: bool }
  const SNOOZE_MS = 14 * 86400000;
  const FIRST_LOOK_MS = 6000; // let them see the planner first
  const RETRY_MS = 5000;
  const CARD_ID = 'fluxInstallCard';

  const ua = navigator.userAgent || '';
  // iPadOS calls itself a Mac; no real Mac has a touch screen.
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  const inOtherApp = /Instagram|FBAN|FBAV|Snapchat|musical_ly|TikTok|Discord|Line\/|GSA\//.test(ua)
    || (isAndroid && /; wv\)/.test(ua))
    || (isIOS && !/Safari\//.test(ua));

  let nativePrompt = null;
  let timer = 0;

  function installed() {
    return navigator.standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches;
  }
  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; }
  }
  function write(v) {
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (_) {}
  }
  function wanted() {
    if (!(isIOS || isAndroid) || installed() || window.top !== window.self) return false;
    const s = read();
    return !s.done && !(s.no >= 2) && !(s.no && Date.now() - s.at < SNOOZE_MS);
  }

  /** The planner is on screen with nothing over it, and nobody is mid-sentence. */
  function clear() {
    const app = document.getElementById('app');
    if (!app?.classList.contains('visible') || document.hidden) return false;
    if (window.FluxOverlays?.anyOpen() || document.querySelector('.ftour')) return false;
    if (document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]')) return false;
    const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return !!top && app.contains(top) && !top.closest('[role="dialog"], .modal-overlay');
  }

  const SHARE = '<svg class="fip-glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m0 0L8 7m4-4 4 4M7 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';

  function steps() {
    const list = [];
    if (inOtherApp) list.push(`Open this page in <b>${isIOS ? 'Safari' : 'Chrome'}</b>. The app you are in now can’t do this.`);
    if (isIOS) {
      list.push(`Tap <b>Share</b> ${SHARE}. If you don’t see it, tap <b>•••</b> first.`);
      list.push('Scroll down and tap <b>Add to Home Screen</b>. It may be under <b>More</b>.');
      list.push('Tap <b>Add</b>, then open Flux from its new icon and sign in once.');
    } else {
      list.push('Open your browser’s menu (<b>⋮</b> or <b>≡</b>).');
      list.push('Tap <b>Add to Home screen</b> or <b>Install app</b>, then confirm.');
    }
    return `<ol class="fip-steps">${list.map((s) => `<li><span>${s}</span></li>`).join('')}</ol>`;
  }

  function close() {
    document.getElementById(CARD_ID)?.remove();
  }
  function notNow() {
    write({ no: (read().no || 0) + 1, at: Date.now() });
    close();
  }
  function finish() {
    write({ done: true });
    close();
  }

  function showSteps(card) {
    card.querySelector('.fip-sub').remove();
    card.querySelector('.fip-actions').insertAdjacentHTML('beforebegin', steps());
    card.querySelector('.fip-actions').innerHTML =
      '<button type="button" class="btn-sec" data-fip="no">Not now</button><button type="button" class="btn-primary" data-fip="done">Done</button>';
    card.querySelector('[data-fip="done"]').focus({ preventScroll: true });
  }

  async function go(card) {
    if (!nativePrompt) { showSteps(card); return; }
    const p = nativePrompt;
    nativePrompt = null; // the browser lets each one be used once
    try {
      await p.prompt();
      const { outcome } = await p.userChoice;
      if (outcome === 'accepted') finish(); else notNow();
    } catch (_) {
      showSteps(card);
    }
  }

  function show() {
    if (document.getElementById(CARD_ID)) return;
    const card = document.createElement('section');
    card.id = CARD_ID;
    card.className = 'flux-install-card';
    card.setAttribute('aria-labelledby', 'fluxInstallTitle');
    card.innerHTML = `
      <div class="fip-head">
        <img src="icons/icon-192.png" alt="" width="44" height="44">
        <div>
          <div class="fip-title" id="fluxInstallTitle">Put Flux on your home screen</div>
          <div class="fip-sub">It opens full screen, like a normal app.</div>
        </div>
      </div>
      <div class="fip-actions">
        <button type="button" class="btn-sec" data-fip="no">Not now</button>
        <button type="button" class="btn-primary" data-fip="go">${nativePrompt ? 'Add Flux' : 'Show me how'}</button>
      </div>`;
    card.addEventListener('click', (e) => {
      const act = e.target.closest('[data-fip]')?.dataset.fip;
      if (act === 'no') notNow();
      else if (act === 'done') finish();
      else if (act === 'go') go(card);
    });
    document.body.appendChild(card);
  }

  function tryShow() {
    if (!wanted()) return;
    if (clear()) show();
    else timer = setTimeout(tryShow, RETRY_MS);
  }

  function boot() {
    // Other tests drive the planner at phone size and must not meet this card.
    if (/[?&]e2e=1/.test(location.search) && !window.__FLUX_INSTALL_PROMPT_TEST) return;
    if (!wanted()) return;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); // our card asks instead of the browser's own bar
      nativePrompt = e;
      const btn = document.querySelector(`#${CARD_ID} [data-fip="go"]`);
      if (btn) btn.textContent = 'Add Flux';
    });
    window.addEventListener('appinstalled', () => { clearTimeout(timer); finish(); });
    timer = setTimeout(tryShow, FIRST_LOOK_MS);
  }
  boot();

  window.FluxInstallPrompt = { wanted };
})();

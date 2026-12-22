/**
 * Settings → Reminders: every way Flux can remind a student before work is
 * due, in one place.
 *
 *   Phone notifications  flag enable_web_push       (flux-web-push.js)
 *   Phone calendar       flag enable_ical_subscribe (flux-ical-subscribe.js)
 *   Telegram / Discord   flag enable_chat_bots      (chat-bot edge function)
 *
 * Sending is all server-side (notify-push: at most one reminder a day, after
 * school, only when something is due today or tomorrow). This module only
 * sets channels up. The tab stays hidden until at least one flag is on.
 *
 * After a student connects Canvas it also offers, once, to set reminders up.
 */
(function () {
  'use strict';
  if (window.FluxReminders) return;

  /* Public, not secret. Fill in after creating each bot; an empty value
     hides that row. VAPID: the PUBLIC half only — the private half is the
     VAPID_PRIVATE_KEY function secret. */
  const CONFIG = {
    telegramBot: '', // bot username without @, e.g. FluxPlannerBot
    discordInvite: 'https://discord.gg/9H6WvuDJH', // invite link to the Flux Discord server
    vapidPublicKey: '',
  };
  if (CONFIG.vapidPublicKey && !window.FLUX_VAPID_PUBLIC_KEY) window.FLUX_VAPID_PUBLIC_KEY = CONFIG.vapidPublicKey;

  const NUDGE_KEY = 'flux_reminders_nudged_v1';
  let links = { telegram: false, discord: false };
  let pendingDiscordCode = '';

  const flag = (k) => {
    try { return !!window.FluxFeatureFlags?.isEnabled(k, false); } catch (_) { return false; }
  };
  const client = () => (typeof window.getSB === 'function' ? window.getSB() : null);
  const user = () => (typeof currentUser !== 'undefined' ? currentUser : window.currentUser) || null;
  const toast = (m, k) => { try { window.showToast?.(m, k || 'info'); } catch (_) {} };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const pushOn = () => flag('enable_web_push') && !!window.FluxWebPush;
  const calendarOn = () => flag('enable_ical_subscribe') && !!window.FluxIcalSubscribe;
  const telegramOn = () => flag('enable_chat_bots') && !!CONFIG.telegramBot;
  const discordOn = () => flag('enable_chat_bots') && !!CONFIG.discordInvite;
  /* While the live calendar link is off, a calendar file still works: it needs
     no server and no other account. */
  const fileOn = () => !calendarOn() && !!window.FluxIcalSubscribe?.downloadIcs;
  const anyOn = () => pushOn() || calendarOn() || telegramOn() || discordOn() || fileOn();

  function isIOSBrowserTab() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
    return ios && !standalone;
  }

  async function refreshLinks() {
    const sb = client();
    const u = user();
    if (!sb || !u?.id || !(telegramOn() || discordOn())) return;
    try {
      const { data } = await sb.from('flux_chat_links').select('platform').eq('user_id', u.id);
      const have = new Set((data || []).map((r) => r.platform));
      links = { telegram: have.has('telegram'), discord: have.has('discord') };
    } catch (_) {}
  }

  async function newCode(platform) {
    const sb = client();
    if (!sb || !user()?.id) { toast('Sign in first to connect reminders.', 'warning'); return ''; }
    const { data, error } = await sb.rpc('flux_new_chat_link_code', { p_platform: platform });
    if (error || !data) { toast('Could not get a code. Try again in a moment.', 'error'); return ''; }
    return String(data);
  }

  async function disconnect(platform) {
    const sb = client();
    const u = user();
    if (!sb || !u?.id) return;
    const { error } = await sb.from('flux_chat_links').delete().eq('user_id', u.id).eq('platform', platform);
    if (error) { toast('Could not disconnect. Try again.', 'error'); return; }
    links[platform] = false;
    toast(`${platform === 'telegram' ? 'Telegram' : 'Discord'} reminders off`, 'success');
  }

  /* ── Rows ── */

  function row(label, sub, actionsHtml, extra) {
    return `<div class="srow flux-rem-row">
      <div><div class="slabel">${label}</div><div class="ssub">${sub}</div>${extra || ''}</div>
      <div class="flux-rem-actions">${actionsHtml}</div>
    </div>`;
  }

  async function pushRow() {
    const W = window.FluxWebPush;
    if (!W.supported()) {
      return row('📱 Phone notifications', isIOSBrowserTab()
        ? 'On iPhone, first add Flux to your Home Screen: tap Share, then “Add to Home Screen”. Open Flux from there and come back here.'
        : 'This browser can’t show notifications. Try Chrome, Edge, or Safari.', '');
    }
    const on = !!(await W.currentSubscription());
    return row('📱 Phone notifications', on
      ? 'On for this device. A pop-up like a text when something is due soon.'
      : 'A pop-up like a text when something is due soon — even with Flux closed.',
    `<button type="button" class="btn-sec" data-rem="push">${on ? 'Turn off' : 'Turn on'}</button>`);
  }

  function calendarRow() {
    const token = window.FluxIcalSubscribe.getCloudSlice?.().token;
    return row('📅 Phone calendar', token
      ? 'Your Flux tasks are in your calendar, with an alert the day before. They update on their own.'
      : 'Put your Flux tasks in your phone’s calendar (Apple or Google), with an alert the day before.',
    `<button type="button" class="btn-sec" data-rem="calendar">${token ? 'Add again' : 'Add to calendar'}</button>
     ${token ? '<button type="button" class="btn-sec" data-rem="calendar-copy">Copy link</button>' : ''}`,
    token ? '<div class="ssub flux-rem-hint">Google Calendar: open calendar.google.com → Other calendars → + → From URL, and paste the link.</div>' : '');
  }

  function calendarFileRow() {
    return row('📅 Calendar file', 'Puts your open tasks in Apple, Google or Outlook Calendar, each with an alert the day before. No other account needed. It is a copy from today, so download it again after you add tasks.',
      '<button type="button" class="btn-sec" data-rem="calendar-file">Download</button>');
  }

  function telegramRow() {
    return row('✈️ Telegram', links.telegram
      ? 'Connected. Message the Flux bot <b>/due</b> any time to see your week.'
      : 'Get a message from the Flux bot when something is due. Free — you need the Telegram app.',
    links.telegram
      ? '<button type="button" class="btn-sec" data-rem="telegram-off">Disconnect</button>'
      : '<button type="button" class="btn-sec" data-rem="telegram">Connect</button>');
  }

  function discordRow() {
    const steps = pendingDiscordCode && !links.discord
      ? `<ol class="ssub flux-rem-steps">
          <li><a href="${esc(CONFIG.discordInvite)}" target="_blank" rel="noopener">Join the Flux Discord server</a> (the bot can only message people in it).</li>
          <li>In any channel there, type <code>/link ${esc(pendingDiscordCode)}</code> and press Enter.</li>
          <li>Come back and press <b>Check</b>. The code works for 15 minutes.</li>
        </ol>`
      : '';
    return row('💬 Discord', links.discord
      ? 'Connected. The Flux bot will DM you; use <b>/due</b> in the Flux server any time.'
      : 'Get a DM from the Flux bot when something is due. Free — you need a Discord account (13+).',
    links.discord
      ? '<button type="button" class="btn-sec" data-rem="discord-off">Disconnect</button>'
      : pendingDiscordCode
        ? '<button type="button" class="btn-sec" data-rem="discord-check">Check</button>'
        : '<button type="button" class="btn-sec" data-rem="discord">Connect</button>',
    steps);
  }

  /* ── Card ── */

  let rendering = false;
  async function render() {
    // Until the switches arrive every channel reads as off and the tab hides.
    try { if (user()?.id) await window.FluxFeatureFlags?.load?.(); } catch (_) {}
    const tab = document.getElementById('stab-reminders');
    const mount = document.getElementById('fluxRemindersMount');
    const on = anyOn();
    if (tab) tab.hidden = !on;
    if (!mount || !on || rendering) return;
    rendering = true;
    try {
      await refreshLinks();
      const rows = [];
      if (pushOn()) rows.push(await pushRow());
      if (calendarOn()) rows.push(calendarRow());
      if (fileOn()) rows.push(calendarFileRow());
      if (telegramOn()) rows.push(telegramRow());
      if (discordOn()) rows.push(discordRow());
      mount.innerHTML = `<h3>Reminders</h3>
        <p class="ssub flux-rem-lede">Get a heads-up before things are due.${pushOn() || telegramOn() || discordOn() ? ' Flux sends at most one reminder a day, after school, and only when something is due today or tomorrow.' : ''}${rows.length > 1 ? ' Use whichever suits you.' : ''}</p>
        ${user()?.id ? rows.join('') : '<p class="ssub">Sign in to set up reminders.</p>'}`;
    } finally {
      rendering = false;
    }
  }

  async function onAction(kind, btn) {
    if (btn) btn.disabled = true;
    try {
      if (kind === 'push') {
        const on = !!(await window.FluxWebPush.currentSubscription());
        const r = on ? await window.FluxWebPush.unsubscribe() : await window.FluxWebPush.subscribe();
        if (!r.ok) toast(r.error, 'warning');
        else toast(on ? 'Phone notifications off' : 'Phone notifications on', 'success');
      } else if (kind === 'calendar') {
        const ok = await window.FluxIcalSubscribe.publishFeed({});
        const token = window.FluxIcalSubscribe.getCloudSlice?.().token;
        // webcal:// opens the phone's calendar app with "Subscribe?" ready.
        if (ok && token) window.location.href = window.FluxIcalSubscribe.webcalUrl(token);
      } else if (kind === 'calendar-copy') {
        const token = window.FluxIcalSubscribe.getCloudSlice?.().token;
        if (token) {
          await navigator.clipboard?.writeText(window.FluxIcalSubscribe.feedUrl(token));
          toast('Calendar link copied', 'success');
        }
      } else if (kind === 'calendar-file') {
        window.FluxIcalSubscribe.downloadIcs();
      } else if (kind === 'telegram') {
        const code = await newCode('telegram');
        // The bot receives "/start CODE" and links this chat.
        if (code) window.open(`https://t.me/${encodeURIComponent(CONFIG.telegramBot)}?start=${code}`, '_blank', 'noopener');
      } else if (kind === 'discord') {
        pendingDiscordCode = await newCode('discord');
      } else if (kind === 'discord-check') {
        await refreshLinks();
        if (links.discord) { pendingDiscordCode = ''; toast('Discord connected!', 'success'); }
        else toast('Not connected yet — type the /link command in the Flux server first.', 'info');
      } else if (kind === 'telegram-off') {
        await disconnect('telegram');
      } else if (kind === 'discord-off') {
        await disconnect('discord');
      }
    } catch (e) {
      toast(String(e?.message || e), 'error');
    } finally {
      if (btn) btn.disabled = false;
      render();
    }
  }

  function open() {
    try {
      if (typeof window.nav === 'function') window.nav('settings', document.querySelector('[data-tab="settings"]'));
      setTimeout(() => {
        const tab = document.getElementById('stab-reminders');
        if (tab && !tab.hidden && typeof window.switchStab === 'function') window.switchStab('reminders', tab);
        render();
      }, 300);
    } catch (_) {}
  }

  /* ── One-time offer after Canvas is connected ── */

  function maybeNudge() {
    try {
      if (!user()?.id || !anyOn()) return;
      const load = typeof window.load === 'function' ? window.load : (k, d) => {
        try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; }
      };
      const save = typeof window.save === 'function' ? window.save : (k, v) => {
        try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {}
      };
      if (load(NUDGE_KEY, false) || !load('flux_canvas_token', '')) return;
      // Not during first-time setup: wait until the planner itself is showing.
      const app = document.getElementById('app');
      if (!app || getComputedStyle(app).display === 'none') return;
      save(NUDGE_KEY, true);
      window.showToast?.('Canvas is connected. Want a reminder before work is due? Tap to set it up.', 'info', 10000, { onClick: open });
    } catch (_) {}
  }

  function addStyles() {
    if (document.getElementById('fluxRemindersCss')) return;
    const st = document.createElement('style');
    st.id = 'fluxRemindersCss';
    st.textContent = `
      #fluxRemindersMount .flux-rem-row { gap: 14px; align-items: flex-start; }
      #fluxRemindersMount .flux-rem-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; flex-shrink: 0; }
      #fluxRemindersMount .flux-rem-actions button { padding: 6px 12px; font-size: .78rem; white-space: nowrap; width: auto; }
      #fluxRemindersMount .flux-rem-lede { margin: 0 0 6px; }
      #fluxRemindersMount .flux-rem-hint { margin-top: 6px; opacity: .85; }
      #fluxRemindersMount .flux-rem-steps { margin: 8px 0 0; padding-left: 18px; line-height: 1.6; }
      #fluxRemindersMount code { font-weight: 700; }
      @media (max-width: 560px) { #fluxRemindersMount .flux-rem-row { flex-direction: column; } #fluxRemindersMount .flux-rem-actions { justify-content: flex-start; } }`;
    document.head.appendChild(st);
  }

  function boot() {
    addStyles();
    document.addEventListener('click', (e) => {
      const btn = e.target.closest?.('#fluxRemindersMount [data-rem]');
      if (btn) onAction(btn.dataset.rem, btn);
    });
    document.addEventListener('flux-nav', (e) => {
      const panel = e?.detail?.panel;
      if (panel === 'settings') setTimeout(render, 300);
      else setTimeout(maybeNudge, 1500);
    });
    setTimeout(render, 2500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.FluxReminders = { CONFIG, render, open, anyOn };
})();

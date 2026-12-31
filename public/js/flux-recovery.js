/**
 * flux-recovery.js — recovery email and "forgot my password" by email.
 *
 * The browser side of supabase/functions/account-recovery. Three jobs:
 *
 *   1. Settings → Account → "Recovery email": add or change the one
 *      real address kept beside an account. It is used for reset links and
 *      "your password was changed" notices, nothing else, and it only counts
 *      once the person has clicked the confirmation link sent to it. Until
 *      then a bar at the top of the planner says so (syncBar).
 *   2. The links in those emails land on index.html#flux-verify=… and
 *      index.html#flux-reset=…  They are handled here, and the token is taken
 *      out of the address bar straight away so it is not left in history.
 *   3. requestReset(name), called by the sign-in screen's "Forgot your
 *      password?" step.
 *
 * The browser keeps one thing: when someone last chose Later. Every button here carries a class: the
 * planner turns a class-less button into a primary pill.
 */
(function () {
  'use strict';
  if (window.FluxRecovery) return;

  var MODAL_ID = 'fluxRecoveryModal';
  var lastStatusAt = 0;

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** POST to the function. Never throws: { ok:false, error } on any failure. */
  async function call(action, payload, signedIn) {
    try {
      var token = SB_ANON;
      if (signedIn) {
        var sb = typeof getSB === 'function' ? getSB() : null;
        var s = sb && sb.auth ? await sb.auth.getSession() : null;
        token = s && s.data && s.data.session ? s.data.session.access_token : '';
        if (!token) return { ok: false, error: 'You need to be signed in.' };
      }
      var res = await fetch(SB_URL + '/functions/v1/account-recovery', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, apikey: SB_ANON, 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ action: action }, payload || {})),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        // A signed-in call refused as unauthorised: the browser is holding a
        // sign-in the server has ended. Refreshing does not clear it.
        if (signedIn && res.status === 401) {
          return { ok: false, error: 'Your sign-in has expired. Sign out of Flux, sign back in, then try again.' };
        }
        return Object.assign({}, data, { ok: false, error: data.error || 'Something went wrong. Try again in a moment.' });
      }
      return Object.assign({ ok: true }, data);
    } catch (e) {
      return { ok: false, error: 'Could not reach Flux. Check your internet connection.' };
    }
  }

  /* ── 1. Settings card ─────────────────────────────────────────────────── */

  function setMsg(text, kind) {
    var m = el('recMsg');
    if (!m) return;
    m.textContent = text || '';
    m.classList.toggle('ok', kind === 'ok');
    m.classList.toggle('bad', kind === 'bad');
  }

  function paint(st) {
    var status = el('recStatus');
    var input = el('recEmail');
    var save = el('recSaveBtn');
    if (!status || !input) return;
    var has = !!(st && st.email);
    if (!has) {
      status.textContent = 'Add an email so you can reset a forgotten password yourself. It is used for that, and to tell you if your password changes. Nothing else.';
    } else if (st.verified) {
      status.textContent = 'Reset links go to ' + st.email + '. Confirmed.';
    } else if (st.canSend === false || st.sent === false) {
      status.textContent = 'Saved: ' + st.email + '. A link to confirm it will be sent soon; save again here to send it.';
    } else {
      status.textContent = 'Waiting for you to click the link sent to ' + st.email + '. Not there? Check your spam folder. Until then it cannot be used. Save again to send a new link.';
    }
    if (has && document.activeElement !== input) input.value = st.email;
    if (save) save.textContent = has ? 'Save and send a new link' : 'Save and send confirmation';
  }

  async function refresh(force) {
    if (!el('fluxRecoveryCard')) return;
    if (!force && Date.now() - lastStatusAt < 20000) return;
    lastStatusAt = Date.now();
    var r = await call('status', null, true);
    if (r.ok) { paint(r); syncBar(r); }
  }

  async function withButton(id, busyText, fn) {
    var b = el(id);
    var prev = b ? b.textContent : '';
    if (b) { b.disabled = true; b.textContent = busyText; }
    try { return await fn(); } finally { if (b) { b.disabled = false; if (b.textContent === busyText) b.textContent = prev; } }
  }

  function save() {
    var email = (el('recEmail') && el('recEmail').value || '').trim();
    var password = el('recPassword') ? el('recPassword').value : '';
    if (!email) { setMsg('Type the email address first.', 'bad'); return; }
    if (!password) { setMsg('Type your current password too, so we know it is you.', 'bad'); return; }
    setMsg('');
    return withButton('recSaveBtn', 'Sending…', async function () {
      var r = await call('set_email', { email: email, password: password }, true);
      if (el('recPassword')) el('recPassword').value = '';
      if (!r.ok && r.code !== 'send_failed') { setMsg(r.error, 'bad'); return; }
      paint(r);
      syncBar(r);
      if (r.ok && r.verified) setMsg('That address is already confirmed.', 'ok');
      else if (r.ok && r.sent === false) setMsg('Saved.', 'ok');
      else if (r.ok) setMsg('Check ' + r.email + ' and click the link to confirm it. If it is not in your inbox, look in your spam folder.', 'ok');
      else setMsg(r.error, 'bad');
    });
  }

  // The address typed at sign-up, and the save of it while that is running.
  var signupEmail = '';
  var signupSave = null;

  /** Right after sign-up, with the password the person has just typed. */
  function setAfterSignup(email, password) {
    email = String(email || '').trim();
    if (!email) return Promise.resolve({ ok: false, skipped: true });
    signupEmail = email;
    signupSave = call('set_email', { email: email, password: password }, true);
    return signupSave;
  }

  /* ── 4. Asking accounts that have no email yet ───────────────────────── */

  var promptedFor = '';
  var LATER_KEY = 'flux_recovery_later_v1';
  var ASK_AGAIN_MS = 7 * 864e5;

  function laterAt(userId) {
    try { return Number((JSON.parse(localStorage.getItem(LATER_KEY) || '{}') || {})[userId]) || 0; } catch (e) { return 0; }
  }

  function rememberLater(userId) {
    try {
      var all = JSON.parse(localStorage.getItem(LATER_KEY) || '{}') || {};
      all[userId] = Date.now();
      localStorage.setItem(LATER_KEY, JSON.stringify(all));
    } catch (e) {}
  }

  /**
   * Called on every sign-in and app open. Accounts made before an email was
   * required (and any sign-up whose email did not save) get a dialog asking
   * for one. "Later" closes it and it asks again after a week, so a student in
   * the middle of a lesson can get to their planner. If Flux cannot be reached
   * the dialog is not shown.
   */
  function promptIfMissing(userId) {
    if (!userId || promptedFor === userId) return;
    promptedFor = userId;
    syncBar(null);
    /* Let sign-up finish saving the address it was given first. The save also
       sends the confirmation email and can take over 6 seconds, so wait for
       the save itself: a fixed delay asked people for the email they had just
       typed. The delay is for sign-in, which starts this before the save. */
    setTimeout(async function () {
      if (signupSave) {
        var s = await signupSave;
        if (s.ok || s.code === 'send_failed') { syncBar(s); return; } // saved either way
      }
      if (el(MODAL_ID)) return;
      var r = await call('status', null, true);
      if (!r.ok) return;
      if (r.email) syncBar(r);
      else if (Date.now() - laterAt(userId) >= ASK_AGAIN_MS) showAddEmail();
    }, 4000);
  }

  /** `current` is the address being replaced; without it this is the first-time question, which Later puts off. */
  function showAddEmail(current) {
    var ov = modal(current ? 'Change your email' : 'Add an email to your account',
      '<p class="frc-text">' + (current ? '' : 'If you forget your password, Flux can email you a link to set a new one. ') +
        'The address is only used to reset your password and to tell you if it changes.' +
        (current ? '' : ' Without one, only the person who runs Flux can get you back in.') + '</p>' +
      '<label class="frc-field">Email<input type="email" class="frc-input" id="frcEmail" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="you@example.com"></label>' +
      '<label class="frc-field">Your Flux password<input type="password" class="frc-input" id="frcPw" autocomplete="current-password"></label>' +
      '<div class="frc-msg" id="frcMsg" role="status" aria-live="polite"></div>' +
      '<div class="frc-foot">' +
        (current ? '<button type="button" class="frc-btn frc-btn--ghost" id="frcCancel">Cancel</button>'
          : '<button type="button" class="frc-btn frc-btn--ghost" id="frcLater">Later</button>') +
        '<button type="button" class="frc-btn frc-btn--primary" id="frcSave">Save email</button></div>');
    var msg = ov.querySelector('#frcMsg');
    var btn = ov.querySelector('#frcSave');
    ov.querySelector('#frcEmail').value = current || signupEmail; // typed once already, if sign-up could not save it
    if (current) ov.querySelector('#frcCancel').addEventListener('click', closeModal);
    async function submit() {
      var email = ov.querySelector('#frcEmail').value.trim();
      var pw = ov.querySelector('#frcPw').value;
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) { msg.textContent = 'Type a real email address.'; return; }
      if (!pw) { msg.textContent = 'Type your password too, so we know it is you.'; return; }
      msg.textContent = '';
      btn.disabled = true; btn.textContent = 'Saving…';
      var r = await call('set_email', { email: email, password: pw }, true);
      btn.disabled = false; btn.textContent = 'Save email';
      // send_failed still saved the address; the Settings card can resend.
      if (!r.ok && r.code !== 'send_failed') { msg.textContent = r.error; return; }
      lastStatusAt = 0;
      syncBar(r);
      if (r.sent) note('Check your email', 'We sent a link to ' + email + '. Click it to confirm the address. If it is not in your inbox, look in your spam folder.');
      else closeModal();
    }
    function later() { rememberLater(promptedFor); closeModal(); }
    if (!current) ov.querySelector('#frcLater').addEventListener('click', later);
    btn.addEventListener('click', submit);
    ov.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (current) closeModal(); else later(); } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); submit(); } });
    try { ov.querySelector(signupEmail && !current ? '#frcPw' : '#frcEmail').focus(); } catch (e) {}
  }

  /* ── 5. "Confirm your email" bar ─────────────────────────────────────── */

  var BAR_ID = 'fluxConfirmEmailBar';
  var barClosed = false; // closed for this visit; it is back on the next open
  var barCheckedAt = 0;

  /**
   * Show or remove the bar to match a status or set_email reply. A reset link
   * only ever goes to a confirmed address, so an unconfirmed one is as good as
   * none, and the person would find that out only once locked out.
   */
  function syncBar(st) {
    var bar = el(BAR_ID);
    var email = st && st.email;
    var needed = !!email && !st.verified && st.canSend !== false && !(st.ok && st.sent === false);
    if (!needed) { if (bar) bar.remove(); return; }
    if (bar && bar.getAttribute('data-email') === email) return;
    if (bar) bar.remove();
    var host = el('noticesSubbar');
    if (barClosed || !host) return;
    bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.className = 'frc-bar';
    bar.setAttribute('data-email', email);
    bar.innerHTML =
      '<div class="frc-bar-text" role="status"><strong>Confirm your email.</strong> ' +
        '<span id="frcBarMsg">Click the link sent to ' + esc(email) + ', or you cannot reset a forgotten password. Not there? Check spam.</span></div>' +
      '<div class="frc-bar-actions">' +
        '<button type="button" class="frc-bar-btn" id="frcBarSend">Send again</button>' +
        '<button type="button" class="frc-bar-btn" id="frcBarChange">Change email</button>' +
        '<button type="button" class="frc-bar-btn" id="frcBarClose">Not now</button>' +
      '</div>';
    host.appendChild(bar);
    el('frcBarSend').addEventListener('click', resend);
    el('frcBarChange').addEventListener('click', function () { showAddEmail(email); });
    el('frcBarClose').addEventListener('click', function () { barClosed = true; bar.remove(); });
  }

  /** Another confirmation email to the address already saved. No password: it
      changes nothing, and the server takes the address from the account. */
  async function resend() {
    var btn = el('frcBarSend');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Sending…';
    var r = await call('resend_verify', null, true);
    var msg = el('frcBarMsg');
    if (!btn.isConnected || !msg) return;
    if (r.ok && r.verified) { syncBar(r); return; }
    msg.textContent = r.ok ? 'Sent to ' + r.email + '. Only the newest link works. Look in your spam folder too.' : r.error;
    btn.textContent = r.ok ? 'Sent' : 'Send again';
    // Long enough for the email to arrive before asking for another.
    setTimeout(function () { btn.disabled = false; btn.textContent = 'Send again'; }, r.ok ? 60000 : 3000);
  }

  /* The link usually opens in another tab: look again on the way back here. */
  document.addEventListener('visibilitychange', async function () {
    if (document.hidden || !el(BAR_ID) || Date.now() - barCheckedAt < 5000) return;
    barCheckedAt = Date.now();
    var r = await call('status', null, true);
    if (r.ok) syncBar(r);
  });

  /** After a password change made while signed in: the server emails a notice. */
  function passwordChanged() { return call('password_changed', null, true); }

  /* The card asks for its status when it scrolls into view, so it needs no
     hook into how Settings is opened. */
  function watchCard() {
    var card = el('fluxRecoveryCard');
    if (!card || !('IntersectionObserver' in window)) return;
    new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) refresh(false);
    }).observe(card);
  }

  /* ── 3. Sign-in screen ────────────────────────────────────────────────── */

  function requestReset(username) { return call('request_reset', { username: username }, false); }

  /* ── 2. Links from the emails ─────────────────────────────────────────── */

  function closeModal() { var m = el(MODAL_ID); if (m) m.remove(); }

  function modal(title, bodyHtml) {
    closeModal();
    var ov = document.createElement('div');
    ov.id = MODAL_ID;
    ov.className = 'modal-overlay frc-overlay';
    ov.style.display = 'flex';
    // The sign-in screen is itself a full-page layer; this has to sit above it.
    ov.style.zIndex = '2147483000';
    ov.setAttribute('data-flux-no-dismiss', '');
    ov.innerHTML =
      '<div class="modal frc-modal" role="dialog" aria-modal="true" aria-labelledby="frcTitle">' +
        '<h3 class="frc-title" id="frcTitle">' + esc(title) + '</h3>' + bodyHtml +
      '</div>';
    document.body.appendChild(ov);
    return ov;
  }

  function note(title, text) {
    var ov = modal(title,
      '<p class="frc-text">' + esc(text) + '</p>' +
      '<div class="frc-foot"><button type="button" class="frc-btn frc-btn--primary" id="frcOk">OK</button></div>');
    ov.querySelector('#frcOk').addEventListener('click', closeModal);
    try { ov.querySelector('#frcOk').focus(); } catch (e) {}
  }

  async function handleVerify(token) {
    var r = await call('verify_email', { token: token }, false);
    if (r.ok) {
      note('Email confirmed', 'Reset links for your Flux account will go to ' + r.email + '. You can close this and carry on.');
      lastStatusAt = 0;
      syncBar(null);
      refresh(true);
    } else {
      note('That link did not work', r.error + ' You can send a new one from Settings, under Account.');
    }
  }

  /** A new-password box with its Show button (flux-password-fields.js). */
  function newPasswordField(label, id, rulesId) {
    return '<div class="frc-field"><label for="' + id + '">' + label + '</label><span class="fpw">' +
      '<input type="password" class="frc-input" id="' + id + '" autocomplete="new-password"' +
        (rulesId ? ' data-pw-rules="' + rulesId + '" aria-describedby="' + rulesId + '"' : '') + '>' +
      '<button type="button" class="fpw-toggle" data-pw-toggle aria-label="Show password">Show</button></span></div>';
  }

  async function handleReset(token) {
    var check = await call('confirm_reset', { token: token }, false);
    if (!check.ok) {
      note('That link did not work', check.error + ' Use "Forgot your password?" on the sign-in screen to get another.');
      return;
    }
    var ov = modal('Choose a new password',
      '<p class="frc-text">For the Flux account <strong>' + esc(check.username) + '</strong>.</p>' +
      '<ol class="lx-steps"><li class="done">Your name</li><li class="done">Check email</li><li class="on" aria-current="step">New password</li></ol>' +
      newPasswordField('New password', 'frcPw1', 'frcPwRules') +
      '<ul class="fpw-rules" id="frcPwRules" aria-label="Your password needs"></ul>' +
      newPasswordField('Type it again', 'frcPw2') +
      '<div class="frc-msg" id="frcMsg" role="status" aria-live="polite"></div>' +
      '<div class="frc-foot">' +
        '<button type="button" class="frc-btn frc-btn--ghost" id="frcCancel">Cancel</button>' +
        '<button type="button" class="frc-btn frc-btn--primary" id="frcSave">Save password</button>' +
      '</div>');
    var msg = ov.querySelector('#frcMsg');
    var saveBtn = ov.querySelector('#frcSave');
    if (window.FluxPasswordFields) window.FluxPasswordFields.paint(ov.querySelector('#frcPw1'));
    ov.querySelector('#frcCancel').addEventListener('click', closeModal);
    async function submit() {
      var a = ov.querySelector('#frcPw1').value;
      var b = ov.querySelector('#frcPw2').value;
      if (!a) { msg.textContent = 'Type a new password.'; return; }
      if (a !== b) { msg.textContent = 'Those two passwords are not the same.'; return; }
      var weak = typeof window.fluxWeakPasswordReason === 'function' ? window.fluxWeakPasswordReason(a, check.username) : '';
      if (weak) { msg.textContent = weak; return; }
      msg.textContent = '';
      saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
      var r = await call('confirm_reset', { token: token, password: a }, false);
      if (!r.ok) {
        msg.textContent = r.error;
        saveBtn.disabled = false; saveBtn.textContent = 'Save password';
        return;
      }
      /* Every device was signed out on the server. Drop this browser's copy of
         the old session too, then reload so the sign-in screen is what shows. */
      try { var sb = typeof getSB === 'function' ? getSB() : null; if (sb) await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
      var okOv = modal('Password changed',
        '<p class="frc-text">Sign in as <strong>' + esc(r.username) + '</strong> with your new password. Every device that was signed in has been signed out.</p>' +
        '<div class="frc-foot"><button type="button" class="frc-btn frc-btn--primary" id="frcOk">Go to sign in</button></div>');
      okOv.querySelector('#frcOk').addEventListener('click', function () {
        try { sessionStorage.setItem('flux_reset_name', r.username); } catch (e) {}
        location.href = location.pathname;
      });
    }
    saveBtn.addEventListener('click', submit);
    ov.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); submit(); } });
    try { ov.querySelector('#frcPw1').focus(); } catch (e) {}
  }

  /** Reads #flux-verify= / #flux-reset= and removes it from the address bar. */
  function takeLinkToken() {
    var m = String(location.hash || '').match(/^#flux-(verify|reset)=([A-Za-z0-9_-]{20,100})$/);
    if (!m) return null;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    return { kind: m[1], token: m[2] };
  }

  function boot() {
    watchCard();
    // After a reset, put the name back in the sign-in box.
    try {
      var name = sessionStorage.getItem('flux_reset_name');
      if (name) {
        sessionStorage.removeItem('flux_reset_name');
        var box = el('loginUsername');
        if (box && !box.value) box.value = name;
      }
    } catch (e) {}
    if (link) (link.kind === 'verify' ? handleVerify : handleReset)(link.token);
  }

  // Taken before anything else runs, so no other code sees the token in the URL.
  var link = takeLinkToken();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.FluxRecovery = {
    save: save, refresh: refresh, promptIfMissing: promptIfMissing,
    requestReset: requestReset, setAfterSignup: setAfterSignup, passwordChanged: passwordChanged,
  };
})();

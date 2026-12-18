/* ============================================================================
   FLUX  ·  flux-partner-login.js
   One login for every partner app, in that app's own name.

   Partner apps (JREP, Synara, Aorta, Lumen) use Flux accounts, and people sign
   in on the planner's login screen. Opened as

       index.html?for=jrep          log in
       index.html?for=jrep&new=1    sign up

   that screen shows the partner's logo, colors and words instead of Flux's.
   After a sign-up it says that a Flux account was made too, then sends the
   person to the app. After a log-in it goes straight there.

   The account rules (names, passwords, invite codes, the reset email) all stay
   in app.js; this file only dresses the form and decides where to go next.

   Loaded as a plain blocking script in <head>, so Flux's screen never flashes
   first. Without a known ?for= it does nothing and loads nothing.

   TO ADD A PARTNER: add one line to APPS. `page` is a fixed file name, never
   something read from the address bar.
   ========================================================================== */
(function () {
  'use strict';

  var APPS = {
    jrep: { name: 'JREP', page: 'jrep-portal.html', logo: 'public/partners/jrep/logo.png', color: '#0b1f3a', tint: '#1b7f99',
      login: 'Log in to your research classroom.', signup: 'Sign up for your research classroom.' },
    synara: { name: 'Synara', page: 'synara.html', logo: 'public/synara/icons/mark-128.png', color: '#5b3fc4', tint: '#9c7aff',
      login: 'Log in to keep your devices in step.', signup: 'Sign up to keep your devices in step.' },
    aorta: { name: 'Aorta', page: 'aorta.html', logo: 'public/partners/aorta/logo.png', color: '#a3182f', tint: '#d9485f',
      login: 'Log in to see your family’s readings.', signup: 'Sign up to keep your family’s readings safe.' },
    lumen: { name: 'Lumen', page: 'lumen-companion.html', logo: 'public/partners/lumen/logo.svg', color: '#1c1710', tint: '#8f6c16',
      login: 'Log in to see your care record.', signup: 'Sign up to keep your care record safe.' },
  };

  var params = new URLSearchParams(location.search);
  var id = params.get('for');
  var app = id && Object.prototype.hasOwnProperty.call(APPS, id) ? APPS[id] : null;
  if (!app) return;

  // The address decides where to go, so a half-finished trip from another app
  // in this tab must not send this person there.
  try { sessionStorage.removeItem('flux_return_to'); } catch (e) { /* storage blocked */ }

  var root = document.documentElement;
  root.classList.add('partner-login');
  root.style.setProperty('--pl', app.color);
  root.style.setProperty('--pl-tint', app.tint);
  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'public/css/flux-partner-login.css';
  document.head.appendChild(css);

  function $(x) { return document.getElementById(x); }
  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function logo(cls) {
    var i = make('img', cls);
    i.src = app.logo;
    i.alt = '';
    return i;
  }

  function dress() {
    document.title = app.name + ': log in or sign up';
    var card = document.querySelector('#loginScreen .lx-auth-card');
    var mark = document.querySelector('#loginScreen .lx-auth-mark');
    if (!card || !mark) return;
    mark.textContent = '';
    mark.appendChild(logo());
    card.parentNode.setAttribute('aria-label', app.name);

    var art = make('div', 'pl-art');
    art.setAttribute('aria-hidden', 'true');
    art.appendChild(logo());
    card.parentNode.appendChild(art);

    var foot = document.querySelector('#loginScreen .lx-fineprint');
    if (foot) foot.textContent = app.name + ' runs on Flux. Signing up also makes you a free Flux account with the same name and password.';
    words(mode); // app.js may already have opened the sign-up form
  }

  var mode = 'signin';
  /** Called by toggleAuthMode() in app.js after it swaps the form. */
  function words(m) {
    mode = m;
    var up = mode === 'signup';
    var set = function (x, t) { var e = $(x); if (e) e.textContent = t; };
    set('loginAuthTitle', (up ? 'Sign up for ' : 'Log in to ') + app.name);
    set('loginAuthSub', up ? app.signup : app.login);
    set('loginToggleText', up ? 'Already use ' + app.name + ' or Flux?' : 'First time here?');
    set('loginToggleAction', up ? 'Log in' : 'Sign up for ' + app.name);
    var label = document.querySelector('#loginEmailBtn .login-email-btn-label');
    if (label) label.textContent = up ? 'Sign up' : 'Log in';
  }

  function go() { location.href = app.page; }

  /**
   * Shown once, right after an account is made.
   * `saving` is the reset-email save, which is still running: leaving the page
   * early would cancel it, so the button waits for it.
   */
  function welcome(username, email, saving) {
    var card = document.querySelector('#loginScreen .lx-auth-card');
    if (!card) { go(); return; }
    var box = make('div', 'pl-done');
    box.setAttribute('role', 'status');
    box.appendChild(logo('pl-done-logo'));
    var h = make('h2', null, 'Your ' + app.name + ' account is ready.');
    h.tabIndex = -1;
    box.appendChild(h);

    var flux = make('div', 'pl-flux');
    var fl = make('img');
    fl.src = 'icons/icon-192.png';
    fl.alt = '';
    flux.appendChild(fl);
    var t = make('div');
    t.appendChild(make('b', null, 'You got a Flux account too'));
    t.appendChild(make('p', null, 'We made it automatically. The same name and password open Flux Planner, a free school planner.'));
    flux.appendChild(t);
    box.appendChild(flux);

    var who = make('p', 'pl-who', 'You log in as ');
    who.appendChild(make('b', null, username));
    who.appendChild(document.createTextNode('.'));
    box.appendChild(who);
    var mail = make('p', 'pl-mail', 'Saving your email…');
    box.appendChild(mail);

    var btn = make('button', 'lx-submit', 'One moment…');
    btn.type = 'button';
    btn.disabled = true;
    btn.addEventListener('click', go);
    box.appendChild(btn);

    card.textContent = '';
    card.appendChild(box);
    h.focus();

    var opened = false;
    function open() {
      if (opened) return;
      opened = true;
      btn.disabled = false;
      btn.textContent = 'Open ' + app.name;
    }
    // Never trap someone here because the email service is slow.
    setTimeout(open, 12000);
    Promise.resolve(saving).catch(function () { return null; }).then(function (r) {
      mail.textContent = r && r.ok && r.sent
        ? 'Check ' + email + ' (and spam) and click the link, so you can reset a forgotten password.'
        : r && (r.ok || r.code === 'send_failed')
          ? 'Your email is saved for password resets.'
          : 'Your email did not save. Flux Planner will ask for it again when you open it.';
      open();
    });
  }

  window.FluxPartnerLogin = { name: app.name, startNew: params.get('new') === '1', words: words, go: go, welcome: welcome };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', dress, { once: true });
  else dress();
})();

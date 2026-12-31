/**
 * flux-password-fields.js — the Show button and the live checklist on password
 * boxes. Used by the sign-in screen (index.html) and the dialogs in
 * flux-recovery.js.
 *
 *   <span class="fpw"><input type="password" data-pw-rules="listId">
 *     <button type="button" class="fpw-toggle" data-pw-toggle>Show</button></span>
 *   <ul class="fpw-rules" id="listId"></ul>
 *
 * Listeners sit on the document, so boxes added later work with no set-up.
 * The rules themselves come from fluxPasswordRules in app.js, the same list
 * that refuses a weak password when the form is sent.
 */
(function () {
  'use strict';
  if (window.FluxPasswordFields) return;

  function setShown(btn, shown) {
    var input = btn.parentNode.querySelector('input');
    if (!input) return;
    input.type = shown ? 'text' : 'password';
    btn.textContent = shown ? 'Hide' : 'Show';
    btn.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
  }

  /** Redraw one box's checklist. Safe to call on a box that has none. */
  function paint(input) {
    var list = input && document.getElementById(input.getAttribute('data-pw-rules') || '');
    if (!list || typeof window.fluxPasswordRules !== 'function') return;
    list.textContent = '';
    window.fluxPasswordRules(input.value).forEach(function (rule) {
      var li = document.createElement('li');
      li.textContent = rule.label;
      if (rule.ok) {
        li.className = 'ok';
        var done = document.createElement('span');
        done.className = 'fpw-sr';
        done.textContent = ' (done)';
        li.appendChild(done);
      }
      list.appendChild(li);
    });
  }

  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest && e.target.closest('[data-pw-toggle]');
    if (btn) setShown(btn, btn.textContent === 'Show');
  });
  document.addEventListener('input', function (e) {
    if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-pw-rules')) paint(e.target);
  });
  // Back to dots before the form goes, so the browser never remembers the
  // password as ordinary typed text.
  document.addEventListener('submit', function (e) {
    e.target.querySelectorAll('[data-pw-toggle]').forEach(function (b) { setShown(b, false); });
  }, true);

  window.FluxPasswordFields = { paint: paint };
})();

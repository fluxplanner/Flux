/* ============================================================================
   FLUX  ·  flux-clean-url.js
   Shows each page at its short address: fluxplanner.app/synara instead of
   fluxplanner.app/synara.html, and the planner at fluxplanner.app/ instead of
   /index.html. GitHub Pages serves a page at both addresses, so this only
   rewrites what the address bar shows (and what people copy and share); it
   never reloads the page.

   Links inside Flux keep their .html names on purpose: the hide-apps rules in
   flux-app-visibility.js and the bundle build both match on them.

   Loaded as a plain blocking script at the top of <head>. The short address
   is in the same folder as the long one, so relative links resolve the same.
   Local servers are skipped: python's http.server has no short addresses.
   ========================================================================== */
(function () {
  try {
    if (!/^https?:$/.test(location.protocol) || !window.history || !history.replaceState) return;
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
    var m = location.pathname.match(/^(.*\/)(?:index|([^\/]+))\.html$/i);
    if (!m) return;
    history.replaceState(history.state, '', m[1] + (m[2] || '') + location.search + location.hash);
  } catch (e) { /* an old browser keeps the long address; nothing breaks */ }
})();

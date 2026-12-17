/*
 * Bracketed character reveal — vanilla port of the 21st.dev "Skiper31".
 * <p data-char-reveal="v1|v2|v3">text</p>: each letter fades in (v2 also rises, v3 also unblurs)
 * as the block scrolls from 85% down the screen to 35%. Brackets are added unless data-bracket="false".
 */
(function () {
  'use strict';
  var BR = {
    left: 'M13 1H5a4 4 0 0 0-4 4v18a4 4 0 0 0 4 4h8',
    right: 'M1 1h8a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H1'
  };
  function bracket(side) {
    return '<svg width="14" height="28" viewBox="0 0 14 28" aria-hidden="true" style="flex-shrink:0"><path d="' + BR[side] +
      '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  }
  function init() {
    var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var blocks = [].slice.call(document.querySelectorAll('[data-char-reveal]')).map(function (p) {
      var variant = p.getAttribute('data-char-reveal') || 'v1', text = p.textContent.trim();
      p.setAttribute('aria-label', text);
      // Letters sit in per-word nowrap spans so a word never breaks across lines.
      p.innerHTML = text.split(' ').map(function (w) {
        return '<span style="white-space:nowrap" aria-hidden="true">' +
          w.split('').map(function (c) { return '<span class="cr" style="display:inline-block">' + c + '</span>'; }).join('') + '</span>';
      }).join('<span class="cr" aria-hidden="true"> </span>');
      var wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;align-items:center;gap:12px;justify-content:center';
      p.parentNode.insertBefore(wrap, p);
      if (p.getAttribute('data-bracket') !== 'false') wrap.insertAdjacentHTML('beforeend', bracket('left'));
      wrap.appendChild(p);
      if (p.getAttribute('data-bracket') !== 'false') wrap.insertAdjacentHTML('beforeend', bracket('right'));
      return { el: wrap, chars: [].slice.call(p.querySelectorAll('.cr')), v: variant };
    });
    if (!blocks.length) return;
    function update() {
      var vh = innerHeight;
      blocks.forEach(function (b) {
        var r = b.el.getBoundingClientRect();
        var p = reduce ? 1 : Math.min(1, Math.max(0, (vh * 0.85 - r.top) / (vh * 0.5 + r.height)));
        var n = b.chars.length;
        b.chars.forEach(function (c, i) {
          var t = Math.min(1, Math.max(0, p * n - i)); // this letter's own 0→1
          c.style.opacity = 0.18 + 0.82 * t;
          if (b.v === 'v2') c.style.transform = 'translateY(' + (12 * (1 - t)) + 'px)';
          if (b.v === 'v3') c.style.filter = t < 1 ? 'blur(' + (6 * (1 - t)) + 'px)' : '';
        });
      });
    }
    addEventListener('scroll', update, { passive: true });
    addEventListener('resize', update);
    update();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

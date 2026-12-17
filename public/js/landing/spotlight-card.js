/*
 * Spotlight glow cards — vanilla port of the 21st.dev "GlowCard" (spotlight-card).
 * Mark a card with data-glow-card="blue|purple|green|red|orange" and optional data-glow-size="sm|md|lg".
 * One pointer listener drives every card, so the light slides across a whole grid of them.
 */
(function () {
  'use strict';
  var CSS = [
    '[data-glow]::before,[data-glow]::after{pointer-events:none;content:"";position:absolute;inset:calc(var(--border-size)*-1px);',
    'border:calc(var(--border-size)*1px) solid transparent;border-radius:calc(var(--radius)*1px);background-attachment:fixed;',
    'background-size:calc(100% + (2px*var(--border-size))) calc(100% + (2px*var(--border-size)));background-repeat:no-repeat;',
    'background-position:50% 50%;-webkit-mask:linear-gradient(transparent,transparent),linear-gradient(white,white);',
    '-webkit-mask-clip:padding-box,border-box;-webkit-mask-composite:source-in,xor;',
    'mask:linear-gradient(transparent,transparent) border-box padding-box intersect,linear-gradient(white,white)}',
    '[data-glow]::before{background-image:radial-gradient(calc(var(--spotlight-size)*.75px) calc(var(--spotlight-size)*.75px) at ',
    'calc(var(--x,0)*1px) calc(var(--y,0)*1px),hsl(var(--hue,210) calc(var(--saturation,100)*1%) calc(var(--lightness,50)*1%)/var(--border-spot-opacity,1)),transparent 100%);',
    'filter:brightness(2)}',
    '[data-glow]::after{background-image:radial-gradient(calc(var(--spotlight-size)*.5px) calc(var(--spotlight-size)*.5px) at ',
    'calc(var(--x,0)*1px) calc(var(--y,0)*1px),hsl(0 100% 100%/var(--border-light-opacity,1)),transparent 100%)}',
    '[data-glow] [data-glow]{position:absolute;inset:0;will-change:filter;opacity:var(--outer,1);border-radius:calc(var(--radius)*1px);',
    'filter:blur(calc(var(--border-size)*10px));background:none;pointer-events:none;border:none}',
    '[data-glow]>[data-glow]::before{inset:-10px;border-width:10px}',
    '[data-glow-card]{position:relative;background:rgba(23,23,23,.6);padding:24px;',
    'background-image:radial-gradient(calc(var(--spotlight-size)*1px) calc(var(--spotlight-size)*1px) at calc(var(--x,0)*1px) calc(var(--y,0)*1px),',
    'hsl(var(--hue) 100% 70%/.08),transparent);background-attachment:fixed}',
    '[data-glow-card]>.glow-body{position:relative;z-index:1;height:100%}'
  ].join('');
  var HUES = { blue: 210, purple: 270, green: 140, red: 0, orange: 30 };
  var SIZES = { sm: [8, 110, 2], md: [16, 160, 3], lg: [24, 220, 4] };

  function init() {
    var cards = [].slice.call(document.querySelectorAll('[data-glow-card]'));
    if (!cards.length) return;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    cards.forEach(function (el) {
      var d = SIZES[el.dataset.glowSize] || SIZES.md;
      el.setAttribute('data-glow', '');
      el.style.borderRadius = d[0] + 'px';
      el.style.setProperty('--radius', d[0]);
      el.style.setProperty('--spotlight-size', d[1]);
      el.style.setProperty('--border-size', d[2]);
      el.style.setProperty('--hue', HUES[el.dataset.glowCard] != null ? HUES[el.dataset.glowCard] : 210);
      el.style.setProperty('--lightness', 60);
      var body = document.createElement('div'); body.className = 'glow-body';
      while (el.firstChild) body.appendChild(el.firstChild);
      var inner = document.createElement('div'); inner.setAttribute('data-glow', ''); inner.setAttribute('aria-hidden', 'true');
      el.appendChild(inner); el.appendChild(body);
    });
    // background-attachment:fixed means the gradient centre is in viewport pixels.
    document.addEventListener('pointermove', function (e) {
      for (var i = 0; i < cards.length; i++) {
        cards[i].style.setProperty('--x', e.clientX);
        cards[i].style.setProperty('--y', e.clientY);
      }
    }, { passive: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

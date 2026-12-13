/* ─────────────────────────────────────────────────────────────────────────
 * Flux home — the sign-in screen in index.html is the landing page now:
 * before/after week, one tab at a time (Students, Study tools, Teachers,
 * All apps), the ASCII finale, and the logo intro that docks in the top bar.
 * Styles: public/css/flux-home.css (scoped to #loginScreen .lp).
 *
 * The sign-in screen scrolls inside #loginScreen, not the window, so every
 * position here is measured against it. Nothing runs until the screen is
 * shown: a signed-in visitor never pays for any of it.
 * ────────────────────────────────────────────────────────────────────────*/
(function(){
  'use strict';
  var root=document.documentElement;
  try{
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&!sessionStorage.getItem('flux-logo-intro'))root.classList.add('lg-pending');
  }catch(e){}
  var SC=null,booted=false;
  function boot(){
    SC=document.getElementById('loginScreen');
    if(booted||!SC||!SC.classList.contains('visible'))return;
    booted=true;
    run();
  }
  function run(){

  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $=function(s,r){return (r||SC).querySelector(s)};
  var $$=function(s,r){return [].slice.call((r||SC).querySelectorAll(s))};

  /* Visible-on-screen check by scroll position, not IntersectionObserver:
     the observer never fires in a page the browser isn't painting (preview
     panes, some in-app browsers). Same reasoning as flux-scroll-story.js. */
  var watchers=[];
  function onScreen(el,fn,once){watchers.push({el:el,fn:fn,once:once!==false,was:null})}
  function check(){
    var vh=innerHeight;
    watchers=watchers.filter(function(w){
      var r=w.el.getBoundingClientRect(),v=r.top<vh*.88&&r.bottom>vh*.08;
      if(v!==w.was){w.was=v;if(v||!w.once)w.fn(v)}
      return !(w.once&&v);
    });
  }
  var q=false;
  function tick(){if(q)return;q=true;var run=function(){if(!q)return;q=false;check()};requestAnimationFrame(run);setTimeout(run,120)}
  // The sign-in screen scrolls inside #loginScreen: listen in the capture
  // phase, which hears every scroller.
  document.addEventListener('scroll',tick,{passive:true,capture:true});addEventListener('resize',tick);


  /* primary buttons: the fill spreads from where the pointer came in */
  $$('[data-venom]').forEach(function(b){
    b.addEventListener('pointerenter',function(e){var r=b.getBoundingClientRect();b.style.setProperty('--mx',(e.clientX-r.left)+'px');b.style.setProperty('--my',(e.clientY-r.top)+'px')});
  });

  /* ── the visitor's own week in the Flux mock ── */
  (function(){
    var now=new Date(),dow=now.getDay(),mon=new Date(now);
    // On a weekend, show the week that's coming.
    mon.setDate(now.getDate()-((dow+6)%7)+(dow===0||dow===6?7:0));
    var todayIdx=(dow>=1&&dow<=5)?dow-1:0;
    var names=['Monday','Tuesday','Wednesday','Thursday','Friday'];
    $$('[data-week] .fx-col').forEach(function(col,i){
      var d=new Date(mon);d.setDate(mon.getDate()+i);
      $('.fx-day b',col).textContent=d.getDate();
      col.classList.toggle('today',i===todayIdx);
    });
    var tn=$('[data-today-name]');if(tn)tn.textContent=names[todayIdx];
  })();

  /* ── before / after ── */
  (function(){
    var ba=$('#ba');if(!ba)return;
    var range=$('.ba-range',ba),knob=$('.ba-knob',ba),x=62,intro=null;
    function set(v,user){
      x=Math.max(3,Math.min(97,v));ba.style.setProperty('--x',x+'%');range.value=Math.round(x);
      if(user){ba.classList.add('touched');if(intro){cancelAnimationFrame(intro);intro=null}}
    }
    function fromEvent(e){var r=ba.getBoundingClientRect();return (e.clientX-r.left)/r.width*100}
    knob.addEventListener('pointerdown',function(e){
      e.preventDefault();knob.setPointerCapture(e.pointerId);ba.classList.add('dragging');set(fromEvent(e),true);
      function mv(ev){set(fromEvent(ev),true)}
      function up(){ba.classList.remove('dragging');knob.removeEventListener('pointermove',mv);knob.removeEventListener('pointerup',up);knob.removeEventListener('pointercancel',up)}
      knob.addEventListener('pointermove',mv);knob.addEventListener('pointerup',up);knob.addEventListener('pointercancel',up);
    });
    // Anywhere on the messy side (nothing to click there) moves the line too.
    ba.addEventListener('click',function(e){
      if(e.target.closest('.ba-after,.ba-knob,.ba-done'))return;
      set(fromEvent(e),true);
    });
    range.addEventListener('input',function(){set(+range.value,true)});
    // Focusing the hidden range from the keyboard: show where it is.
    knob.addEventListener('click',function(){range.focus({preventScroll:true})});

    // Once on screen: the line sweeps across, so the week sorts itself.
    onScreen(ba,function(){
      ba.classList.remove('paused');
      if(reduce||ba.classList.contains('touched')){set(reduce?40:x);return}
      var from=90,to=window.innerWidth<760?30:40,t0=null,dur=1900;
      setTimeout(function(){
        function step(t){
          if(!t0)t0=t;var k=Math.min(1,(t-t0)/dur);
          // ease-out with a small overshoot past the target, then settle
          var c1=1.4,e=1+(c1+1)*Math.pow(k-1,3)+c1*Math.pow(k-1,2);
          set(from+(to-from)*e);
          if(k<1)intro=requestAnimationFrame(step);else intro=null;
        }
        set(from);intro=requestAnimationFrame(step);
      },450);
    });
    // Stop the fidgeting when the stage is off screen.
    onScreen(ba,function(v){ba.classList.toggle('paused',!v)},false);

    /* the checklist */
    var items=$$('.fx-item',ba),ring=$('.fx-ring',ba),cnt=$('.cnt',ba),toast=$('.ba-done',ba),tTimer;
    function left(){return items.filter(function(li){return !$('input',li).checked}).length}
    function setCount(n){
      var old=$('span[data-left]',cnt);if(old&&old.textContent===String(n))return;
      var s=document.createElement('span');s.className='new';s.textContent=n;s.setAttribute('data-left','');
      if(old){old.className='old';old.removeAttribute('data-left');setTimeout(function(){old.remove()},450)}
      cnt.appendChild(s);
    }
    function update(src){
      var n=left(),done=items.length-n;
      items.forEach(function(li){li.classList.toggle('done',$('input',li).checked)});
      ring.style.setProperty('--pct',Math.round(done/items.length*100));
      setCount(n);
      if(n===0&&src){burst(src);openToast()}
    }
    items.forEach(function(li){var i=$('input',li);i.addEventListener('change',function(){update(i.checked?$('.box',li):null)})});
    function openToast(){clearTimeout(tTimer);ba.classList.add('touched');toast.classList.add('open');tTimer=setTimeout(function(){toast.classList.remove('open')},3600)}
    function burst(from){
      if(reduce)return;
      var br=ba.getBoundingClientRect(),r=from.getBoundingClientRect();
      var ox=r.left-br.left+r.width/2,oy=r.top-br.top+r.height/2;
      var cols=['#58a6ff','#5865F2','#3fb950','#e3b341','#a371f7','#f78166','#e8eef6'];
      for(var i=0;i<46;i++){
        var c=document.createElement('i');c.className='confetti';
        c.style.left=ox+'px';c.style.top=oy+'px';c.style.background=cols[i%cols.length];
        if(i%3===0){c.style.width='7px';c.style.height='7px';c.style.borderRadius='50%'}
        ba.appendChild(c);
        var a=-Math.PI/2+(Math.random()-.5)*2.4,v=120+Math.random()*200,dx=Math.cos(a)*v,dy=Math.sin(a)*v,rot=(Math.random()-.5)*900,d=1100+Math.random()*700;
        var an=c.animate([
          {transform:'translate(-50%,-50%) rotate(0) scale(1)',opacity:1},
          {transform:'translate('+dx*.75+'px,'+dy*.75+'px) rotate('+rot*.5+'deg) scale(1)',opacity:1,offset:.35},
          {transform:'translate('+dx+'px,'+(dy+260)+'px) rotate('+rot+'deg) scale(.7)',opacity:0}
        ],{duration:d,easing:'cubic-bezier(.15,.7,.35,1)'});
        an.onfinish=(function(el){return function(){el.remove()}})(c);
      }
    }
  })();

  /* ── odometer: each digit rolls into place ── */
  $$('[data-odo]').forEach(function(el){
    var val=el.getAttribute('data-odo');
    if(reduce)return;
    el.textContent='';el.setAttribute('aria-label',val);
    var cols=val.split('').map(function(ch,i){
      var col=document.createElement('span');col.className='col';col.style.setProperty('--i',i);col.setAttribute('aria-hidden','true');
      for(var n=0;n<=9;n++){var d=document.createElement('i');d.textContent=n;col.appendChild(d)}
      // spin past a couple of full turns before landing
      var c2=col.cloneNode(true);[].slice.call(c2.childNodes).forEach(function(d){col.appendChild(d)});
      el.appendChild(col);return {col:col,to:10+(+ch)};
    });
    onScreen(el,function(){cols.forEach(function(c){c.col.style.transform='translateY(-'+c.to+'em)'})});
  });

  /* ── "tomorrow" → "tonight", and highlights ── */
  // The swap box starts as wide as "tomorrow" and narrows to "tonight", so the
  // full stop closes up behind the new word.
  $$('[data-swap]').forEach(function(el){
    var was=$('.was',el),now=$('.now',el);
    function w(){return [was.getBoundingClientRect().width,now.getBoundingClientRect().width]}
    onScreen(el,function(){var ws=w();el.style.width=ws[0]+'px';el.offsetWidth;el.classList.add('on');el.style.width=ws[1]+'px'});
  });
  $$('.hl').forEach(function(el){onScreen(el,function(){el.classList.add('on')})});

  /* ── accordion ── */
  (function(){
    var acc=$('[data-acc]');if(!acc)return;
    var ps=$$('.acc-p',acc),hoverT;
    function open(p){ps.forEach(function(o){o.setAttribute('aria-expanded',o===p?'true':'false')})}
    ps.forEach(function(p){
      p.addEventListener('click',function(){open(p)});
      p.addEventListener('focus',function(){open(p)});
      p.addEventListener('pointerenter',function(e){if(e.pointerType!=='mouse')return;clearTimeout(hoverT);hoverT=setTimeout(function(){open(p)},120)});
      p.addEventListener('pointerleave',function(){clearTimeout(hoverT)});
      p.addEventListener('keydown',function(e){
        var i=ps.indexOf(p),n=e.key==='ArrowRight'||e.key==='ArrowDown'?i+1:e.key==='ArrowLeft'||e.key==='ArrowUp'?i-1:null;
        if(n===null)return;e.preventDefault();ps[(n+ps.length)%ps.length].focus();
      });
    });
  })();

  /* ── work / personal ── */
  (function(){
    var seg=$('[data-seg]');if(!seg)return;
    var tabs=$$('[role=tab]',seg);
    function show(mode,focus){
      seg.setAttribute('data-mode',mode);
      tabs.forEach(function(t){
        var on=t.id==='tab-'+mode;t.setAttribute('aria-selected',on);t.tabIndex=on?0:-1;
        var p=document.getElementById(t.getAttribute('aria-controls'));
        if(on){p.hidden=false;p.classList.add('enter');requestAnimationFrame(function(){requestAnimationFrame(function(){p.classList.remove('enter')})});setTimeout(function(){p.classList.remove('enter')},60);if(focus)t.focus()}
        else p.hidden=true;
      });
    }
    tabs.forEach(function(t){
      t.addEventListener('click',function(){show(t.id.slice(4))});
      t.addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();show(t.id==='tab-work'?'personal':'work',true)}});
    });
    show('work');
  })();

  /* ── finale copy that knows what day it is ── */
  (function(){
    var h=$('[data-end-title]'),p=$('[data-end-sub]');if(!h)return;
    var d=new Date().getDay(),hr=new Date().getHours();
    var lines={
      0:['It’s Sunday. <em>Plan the week before it plans you.</em>','Ten minutes tonight and Monday already knows what to do.'],
      1:['The week just started. <em>Get ahead of it today.</em>','Put in what’s due and Flux spreads it out before Friday gets close.'],
      5:['It’s Friday. <em>Make Monday easy.</em>','Set Flux up now and next week is planned before you need it.'],
      6:['It’s Saturday. <em>Ten minutes now saves Sunday night.</em>','Put in what’s due and Flux spreads it out across the week.']
    };
    var l=lines[d]||['Whatever’s due Friday, <em>start it tonight.</em>','Flux turns it into small sessions between now and then, so Thursday night stays free.'];
    if(hr>=22||hr<4)l[1]='It’s late. Put it in Flux now and go to sleep knowing tomorrow is planned.';
    h.innerHTML=l[0];p.textContent=l[1];
  })();

  /* ── the Flux mark, drawn in characters ── */
  (function(){
    var pre=$('[data-ascii]');if(!pre)return;
    var D='M0,0 C18,-52 148,-52 148,0 C148,52 18,52 0,0 C-52,-110 -252,-110 -252,0 C-252,110 -52,110 0,0 Z';
    var ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    path.setAttribute('d',D);svg.appendChild(path);svg.style.cssText='position:absolute;width:0;height:0;visibility:hidden';SC.appendChild(svg);
    var L=path.getTotalLength(),S=600,pts=[];
    for(var i=0;i<S;i++){var p=path.getPointAtLength(i/S*L);pts.push([p.x+52,p.y])} // re-centre: the mark spans x −252…148
    svg.remove();
    var RAMP=' .,:;-=+*#%@',cw=7.22,ch=14,cols=0,rows=0,field,scale=1,mx=-1e4,my=-1e4,running=false,last=0,t=0,raf=0;
    var N=1500,seeds=[];
    // Lanes bunch toward the middle of the ribbon, so the loop has a bright core.
    for(i=0;i<N;i++){var g=(Math.random()+Math.random()+Math.random())/1.5-1;seeds.push({u:Math.random(),lane:g,sp:.03+Math.random()*.025,b:.6+Math.random()*.5})}
    function measure(){
      var s=document.createElement('span');s.textContent='MMMMMMMMMM';pre.appendChild(s);cw=s.getBoundingClientRect().width/10||7.22;s.remove();
      var r=pre.getBoundingClientRect();cols=Math.ceil(r.width/cw);rows=Math.ceil(r.height/ch);
      field=new Float32Array(cols*rows);
      scale=Math.min(r.width*.86/400,r.height*.78/170);
    }
    function draw(){
      field.fill(0);
      var w=cols*cw,h=rows*ch,cx=w/2,cy=h/2;
      for(var i=0;i<N;i++){
        var s=seeds[i],u=(s.u+t*s.sp)%1,k=u*S,a=Math.floor(k),f=k-a,p0=pts[a],p1=pts[(a+1)%S];
        var px=p0[0]+(p1[0]-p0[0])*f,py=p0[1]+(p1[1]-p0[1])*f;
        var tx=p1[0]-p0[0],ty=p1[1]-p0[1],tl=Math.hypot(tx,ty)||1;
        var off=s.lane*(9+6*Math.sin(u*Math.PI*6+t*.9));
        var X=cx+(px-ty/tl*off)*scale,Y=cy+(py+tx/tl*off)*scale;
        // the pointer pushes the stream aside
        var dx=X-mx,dy=Y-my,dd=dx*dx+dy*dy;
        if(dd<14400){var push=(1-Math.sqrt(dd)/120)*34;var dl=Math.sqrt(dd)||1;X+=dx/dl*push;Y+=dy/dl*push}
        var c=Math.floor(X/cw),r=Math.floor(Y/ch);
        if(c<0||r<0||c>=cols||r>=rows)continue;
        var v=s.b*(1-Math.abs(s.lane)*.55);
        field[r*cols+c]+=v;
        if(c+1<cols)field[r*cols+c+1]+=v*.35;
      }
      var out='',R=RAMP.length-1;
      for(var r2=0;r2<rows;r2++){
        var line='';
        for(var c2=0;c2<cols;c2++){var val=field[r2*cols+c2];line+=val<=0?' ':RAMP[Math.min(R,1+Math.floor(val*3))]}
        out+=line+'\n';
      }
      pre.textContent=out;
    }
    function frame(ts){
      if(!running){raf=0;return}
      raf=requestAnimationFrame(frame);
      if(ts-last<33)return; // ~30 fps is plenty for characters
      var dt=Math.min(.1,(ts-last)/1000);last=ts;t+=dt;draw();
    }
    function start(){if(running||reduce||document.hidden)return;running=true;last=performance.now();raf=requestAnimationFrame(frame)}
    function stop(){running=false}
    measure();t=3;draw();
    onScreen(pre.parentNode,function(v){v?start():stop()},false);
    document.addEventListener('visibilitychange',function(){if(document.hidden)stop();else{watchers.forEach(function(w){w.was=null});check()}});
    var fin=pre.parentNode;
    fin.addEventListener('pointermove',function(e){var r=pre.getBoundingClientRect();mx=e.clientX-r.left;my=e.clientY-r.top});
    fin.addEventListener('pointerleave',function(){mx=my=-1e4});
    var rt;addEventListener('resize',function(){clearTimeout(rt);rt=setTimeout(function(){measure();draw()},150)});
  })();

  /* ── tabs ── */
  (function(){
    var bar=$('#tabsBar');if(!bar)return;
    var tabs=$$('[role=tab]',bar),ink=$('.tab-ink',bar),ids=tabs.map(function(a){return a.getAttribute('aria-controls')});
    function cur(){return tabs.filter(function(a){return a.getAttribute('aria-selected')==='true'})[0]}
    function ink2(a){if(!a)return;var pd=parseFloat(getComputedStyle(a).paddingLeft)||0;ink.style.width=(a.offsetWidth-2*pd)+'px';ink.style.transform='translateX('+(a.offsetLeft+pd)+'px)'}
    function top(){var h=$('.lx-topbar').offsetHeight;return bar.getBoundingClientRect().top-SC.getBoundingClientRect().top+SC.scrollTop-h}
    function select(id,how){
      if(ids.indexOf(id)<0)id='students';
      tabs.forEach(function(a){
        var on=a.getAttribute('aria-controls')===id,p=document.getElementById(a.getAttribute('aria-controls'));
        a.setAttribute('aria-selected',on);a.tabIndex=on?0:-1;
        if(on){if(p.hidden){p.hidden=false;p.classList.remove('enter');void p.offsetWidth;p.classList.add('enter')}ink2(a)}else p.hidden=true;
      });
      $$('.lx-navlink').forEach(function(n){n.classList.toggle('on',n.getAttribute('href')==='#'+id)});
      if(window.FluxScrollStory)FluxScrollStory.refresh();
      if(how&&how.scroll)SC.scrollTo({top:top(),behavior:reduce?'auto':'smooth'});
      setTimeout(check,60);
    }
    // Every link to a tab (top bar, tabs, "See how it works") picks it.
    document.addEventListener('click',function(e){
      var a=e.target.closest('a[href^="#"]');if(!a)return;
      var id=a.getAttribute('href').slice(1);if(ids.indexOf(id)<0)return;
      e.preventDefault();history.replaceState(null,'','#'+id);select(id,{scroll:true});
      if(a.getAttribute('role')==='tab')a.focus({preventScroll:true});
    });
    bar.addEventListener('keydown',function(e){
      var i=tabs.indexOf(document.activeElement);if(i<0)return;
      var n=e.key==='ArrowRight'?i+1:e.key==='ArrowLeft'?i-1:null;if(n===null)return;
      e.preventDefault();var a=tabs[(n+tabs.length)%tabs.length];a.focus();a.click();
    });
    var h=location.hash.slice(1),deep=ids.indexOf(h)>=0;
    select(deep?h:'students');
    if(deep)setTimeout(function(){SC.scrollTo(0,top())},80);
    addEventListener('resize',function(){ink2(cur())});
    if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){ink2(cur())});
  })();

  check();
  setTimeout(check,300);

  /* ── Logo intro: on the first scroll the Flux mark rises in the middle, a
     light runs once round its loop and lights up what Flux holds, then it
     flies into the top bar and stays there as the corner logo. Once per visit. */
  (function(){
    var root=document.documentElement,mark=$('.lx-brand-mark');
    if(!mark||!root.classList.contains('lg-pending'))return;
    var P='M0,0 C18,-52 148,-52 148,0 C148,52 18,52 0,0 C-52,-110 -252,-110 -252,0 C-252,110 -52,110 0,0 Z';
    var el=document.createElement('div');el.className='lg-intro';el.setAttribute('aria-hidden','true');
    el.innerHTML='<div class="lg-box"><svg viewBox="-270 -115 430 230"><defs><linearGradient id="lgMark" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#00C2FF" stop-opacity="0"/><stop offset="38%" stop-color="#00C2FF"/><stop offset="62%" stop-color="#7C5CFF"/><stop offset="100%" stop-color="#7C5CFF" stop-opacity="0"/></linearGradient></defs>'
      +['lg-base','lg-halo','lg-trace','lg-comet-h','lg-comet'].map(function(c){return '<path class="'+c+'"'+(c==='lg-base'?'':' pathLength="1"')+' d="'+P+'"/>'}).join('')
      +'<circle class="lg-dot" cx="0" cy="0" r="14"/></svg></div>';
    SC.appendChild(el);
    var box=$('.lg-box',el),svg=$('svg',box),comet=$('.lg-comet',svg),started=false,pins=[];
    var PINS=[['Canvas',.07,'#E72429'],['Calendar',.25,'#58a6ff'],['Study tools',.43,'#3fb950'],['Grades',.56,'#e3b341'],['Focus timer',.76,'#f78166'],['Reading log',.9,'#a371f7']];
    function show(){root.classList.remove('lg-pending')}
    function build(){
      var len=comet.getTotalLength(),vb=svg.viewBox.baseVal;
      PINS.forEach(function(p){
        var pt=comet.getPointAtLength(len*p[1]),d=document.createElement('span');
        d.className='lg-pin'+(pt.y>0?' below':'');
        d.style.setProperty('--x',((pt.x-vb.x)/vb.width*100)+'%');d.style.setProperty('--y',((pt.y-vb.y)/vb.height*100)+'%');d.style.setProperty('--k',p[2]);
        d.innerHTML='<i></i><b></b>';d.querySelector('b').textContent=p[0];
        box.appendChild(d);pins.push([d,p[1]]);
      });
    }
    function ease(t){return t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2}
    function play(){
      if(started)return;started=true;
      try{sessionStorage.setItem('flux-logo-intro','1')}catch(e){}
      document.removeEventListener('scroll',onScroll,true);clearTimeout(fallback);
      build();el.classList.add('on');
      var t0=performance.now()+450,LAP=1700;
      (function lap(now){
        var c=Math.max(0,Math.min(1,(now-t0)/LAP)),e=ease(c);
        svg.style.setProperty('--c',e.toFixed(4));
        for(var i=0;i<pins.length;i++)pins[i][0].classList.toggle('on',c>0&&e>=pins[i][1]);
        if(c<1)requestAnimationFrame(lap);else setTimeout(fly,420);
      })(performance.now());
    }
    // Fly onto the corner mark: in its 680-wide drawing the loop spans 400.
    function fly(){
      var from=$('.lg-base',svg).getBoundingClientRect(),to=mark.getBoundingClientRect(),b=box.getBoundingClientRect();
      var s=(to.width*400/680)/from.width;
      var dx=(to.left+to.width/2)-(b.left+(from.left-b.left+from.width/2)*s),dy=(to.top+to.height/2)-(b.top+(from.top-b.top+from.height/2)*s);
      el.classList.add('fly');box.style.animation='none';
      box.style.transition='transform .85s cubic-bezier(.65,0,.25,1)';
      box.style.transform='translate('+dx+'px,'+dy+'px) scale('+s+')';
      setTimeout(function(){show();el.classList.add('done')},700);
      setTimeout(function(){el.remove()},1100);
    }
    function onScroll(){if(SC.scrollTop>30)play()}
    document.addEventListener('scroll',onScroll,{passive:true,capture:true});
    // Never leave the corner empty: if nobody scrolls, play it anyway.
    var fallback=setTimeout(play,9000);
  })();

  /* ── "Create a free account" / "Sign in": back to the card, in that mode ── */
  SC.addEventListener('click',function(e){
    var a=e.target.closest('a[href="#signup"],a[href="#signin"]');if(!a)return;
    e.preventDefault();
    var want=a.getAttribute('href')==='#signup'?'Sign up':'Sign in';
    // The toggle offers the other mode: "Sign up" shows while signing in.
    var act=document.getElementById('loginToggleAction');
    if(act&&act.textContent.trim()===want&&typeof window.toggleAuthMode==='function')window.toggleAuthMode();
    var card=$('.lx-auth'),h=$('.lx-topbar').offsetHeight;
    if(card)SC.scrollTo({top:Math.max(0,card.getBoundingClientRect().top-SC.getBoundingClientRect().top+SC.scrollTop-h-12),behavior:reduce?'auto':'smooth'});
    var f=document.getElementById('loginUsername');if(f)setTimeout(function(){f.focus({preventScroll:true})},reduce?0:500);
  });

  }
  // showLoginScreen() adds .visible; until then (and for signed-in visitors) nothing runs.
  function watch(){
    boot();if(booted)return;
    var ls=document.getElementById('loginScreen');
    if(!ls){setTimeout(watch,200);return}
    new MutationObserver(function(_,o){boot();if(booted)o.disconnect()}).observe(ls,{attributes:true,attributeFilter:['class','style']});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',watch);else watch();
})();

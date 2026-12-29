(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // logo intro: plays on the first page of a visit, then fades once the page has loaded
  const loader = $('#loader');
  if (loader && !document.documentElement.classList.contains('intro-seen')) {
    const t0 = performance.now(), MIN = reduce ? 300 : 2900;
    let gone = false;
    const hide = () => {
      if (gone) return; gone = true;
      try { sessionStorage.setItem('yaal-intro', '1'); } catch (e) {}
      setTimeout(() => { loader.classList.add('done'); setTimeout(() => loader.remove(), 900); }, Math.max(0, MIN - (performance.now() - t0)));
    };
    if (document.readyState === 'complete') hide(); else addEventListener('load', hide);
    setTimeout(hide, 5500); // never hold the page longer than this
    loader.addEventListener('click', hide);
  } else loader?.remove();

  // header: solid after scrolling past the hero
  const header = $('.site-header');
  if (header && header.classList.contains('over-hero')) {
    const onScroll = () => header.classList.toggle('scrolled', scrollY > 80);
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
  }

  // mobile menu
  const burger = $('.burger'), menu = $('.menu');
  burger?.addEventListener('click', () => {
    const open = menu.classList.toggle('open');
    document.body.classList.toggle('menu-open', open);
    document.body.style.overflow = open ? 'hidden' : '';
    burger.setAttribute('aria-expanded', open);
  });

  // reveal on scroll
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { threshold: 0.12 });
  $$('.reveal').forEach((el) => io.observe(el));

  // autoplay muted videos only while visible (saves data + battery)
  const vio = new IntersectionObserver((es) => es.forEach((e) => {
    const v = e.target;
    if (e.isIntersecting) {
      if (v.dataset.src && !v.src) { v.src = v.dataset.src; }
      if (!reduce) v.play().catch(() => {});
    } else v.pause();
  }), { threshold: 0.25 });
  $$('video[data-autoplay]').forEach((v) => { v.muted = true; v.playsInline = true; vio.observe(v); });

  // lightbox for videos (with sound) and images
  const lb = document.createElement('div');
  lb.className = 'lightbox';
  lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true');
  lb.innerHTML = '<button class="close" aria-label="Close">×</button><div class="lb-content"></div>';
  document.body.appendChild(lb);
  const content = $('.lb-content', lb);
  let lastFocus = null;
  const close = () => { lb.classList.remove('open'); content.innerHTML = ''; document.body.style.overflow = ''; lastFocus?.focus(); };
  lb.addEventListener('click', (e) => { if (e.target === lb || e.target.classList.contains('close')) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && lb.classList.contains('open')) close(); });
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-lightbox]');
    if (!t) return;
    e.preventDefault();
    lastFocus = t;
    const src = t.dataset.lightbox;
    const isVideo = t.dataset.type === 'video' || /\.(mp4|webm|mov)$/i.test(src);
    if (isVideo) {
      const v = document.createElement('video');
      v.src = src; v.controls = true; v.autoplay = true; v.playsInline = true;
      if (t.dataset.poster) v.poster = t.dataset.poster;
      content.replaceChildren(v);
    } else {
      const img = document.createElement('img'); img.src = src; img.alt = t.dataset.alt || '';
      content.replaceChildren(img);
    }
    lb.classList.add('open'); document.body.style.overflow = 'hidden';
    $('.close', lb).focus();
  });

  // gallery / reel filters
  $$('[data-filter-group]').forEach((group) => {
    const target = $(group.dataset.filterGroup);
    group.addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      $$('.chip', group).forEach((c) => c.classList.toggle('active', c === b));
      const f = b.dataset.filter;
      $$('[data-tags]', target).forEach((it) => { it.hidden = f !== '*' && !it.dataset.tags.split('|').includes(f); });
    });
  });

  // ---------- online shop ----------
  // confirm before destructive actions (cancel order, delete address)
  document.addEventListener('submit', (e) => { const m = e.target.dataset.confirm; if (m && !confirm(m)) e.preventDefault(); });
  // prevent double orders
  $$('[data-once]').forEach((b) => b.form?.addEventListener('submit', (e) => { if (!e.defaultPrevented) setTimeout(() => { b.disabled = true; b.textContent = 'Placing your order…'; }, 0); }));
  // sort / quantity dropdowns submit straight away
  $$('select[data-autosubmit]').forEach((s) => s.addEventListener('change', () => s.form.submit()));
  // filters drawer on phones
  $$('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
    const t = $(b.dataset.toggle); const open = t.classList.toggle('open'); b.setAttribute('aria-expanded', open);
  }));
  // checkout: show the new-address form only when chosen
  const newAddr = $('#new-addr');
  if (newAddr) $$('input[name=address_id]').forEach((r) => r.addEventListener('change', () => { newAddr.hidden = r.value !== 'new' || !r.checked; }));
  // product gallery thumbnails
  const main = $('#pdp-img');
  $$('.pdp-thumbs button').forEach((b) => b.addEventListener('click', () => {
    main.src = b.dataset.img; main.closest('[data-lightbox]').dataset.lightbox = b.dataset.img;
    $$('.pdp-thumbs button').forEach((x) => x.classList.toggle('on', x === b));
  }));
})();

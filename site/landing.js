(() => {
  const page = document.documentElement;
  const preferred = (navigator.languages?.[0] || navigator.language || 'es').toLowerCase();
  const requested = new URLSearchParams(location.search).get('lang');
  const en = requested === 'en' || (requested !== 'es' && !preferred.startsWith('es'));
  const language = en ? 'en' : 'es';
  page.lang = language;
  const one = selector => document.querySelector(selector);
  const all = selector => Array.from(document.querySelectorAll(selector));

  if (en) {
    document.title = 'Leído · Kindle reading cards for your profile';
    one('meta[name=description]').content = 'Share your current Kindle read on your GitHub profile, post a picture on X or embed a widget on your website. Try the free demo.';
    for (const el of all('[data-en]')) el.textContent = el.dataset.en;
    for (const el of all('[data-label]')) el.setAttribute('aria-label', el.dataset.label);
    for (const el of all('[data-alt]')) {
      el.alt = el.dataset.alt;
      el.src = el.src.replace('-es.svg', '-en.svg');
    }
    for (const el of all('.demo')) {
      const target = new URL(el.href);
      target.searchParams.set('lang', 'en');
      el.href = target.href;
    }
    one('.guide').href = one('.guide').href.replace('inicio.md', 'getting-started.md');
  }
  for (const link of all('.languages a')) {
    if (link.lang === language) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
    link.addEventListener('click', () => { link.hash = location.hash; });
  }

  const images = all('#shots img');
  const names = en ? ['Reading now', 'Your year', 'Reading time'] : ['Lectura actual', 'Tu año', 'Tiempo de lectura'];
  const state = one('#view');
  let active = 0;
  function flip(by) {
    active = (active + by + images.length) % images.length;
    images.forEach((image, i) => { image.hidden = i !== active; });
    state.textContent = '0' + (active + 1) + ' / 0' + names.length + ' · ' + names[active];
  }
  flip(0);
  for (const button of all('[data-step]')) button.addEventListener('click', () => flip(Number(button.dataset.step)));
  one('.reader').addEventListener('keydown', ev => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    ev.preventDefault();
    flip(ev.key === 'ArrowLeft' ? -1 : 1);
  });
  const reader = one('#shots');
  let start;
  reader.addEventListener('touchstart', event => { start = event.touches.length === 1 ? event.touches[0] : null; }, { passive: true });
  reader.addEventListener('touchend', event => {
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.clientX;
    const dy = event.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) flip(dx < 0 ? 1 : -1);
    start = null;
  }, { passive: true });

  const desktop = navigator.userAgentData?.platform || navigator.platform;
  const preferredOS = /^Win/i.test(desktop) ? 'windows' : /^Linux/i.test(desktop) && !/Android/i.test(navigator.userAgent) ? 'linux' : 'macos';
  for (const item of all('[data-os]')) item.open = item.dataset.os === preferredOS;
  const copy = one('.copy');
  const normal = copy.textContent;
  copy.addEventListener('click', async () => {
    const code = one('.platforms code');
    try {
      await navigator.clipboard.writeText(code.textContent);
      copy.textContent = en ? 'Copied' : 'Copiado';
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(code);
      copy.textContent = en ? 'Select and copy' : 'Selecciona y copia';
    }
    setTimeout(() => { copy.textContent = normal; }, 2500);
  });
  page.classList.add('js');
})();

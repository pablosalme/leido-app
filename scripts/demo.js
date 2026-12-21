(() => {
  'use strict';
  const LeidoModel = (() => {
    const DASHBOARD = './dashboard.json';
    /* reader:model */
    return { DASHBOARD, view, loader, figureSize };
  })();
  const LeidoText = {
    en: {
      /* reader:en */
      locale: 'en-US', title: 'Reading demo · Leído', heading: 'My reading', sample: 'Demo · Sample data',
      install: 'Install Leído', loading: 'Loading sample data…', retry: 'Try again', neverSynced: 'Sample data',
      errorTitle: 'The demo could not load', errorText: 'Check your connection and try again.',
      share: 'Share', examples: 'Examples', json: 'Sample JSON', back: 'Back to top',
      widgetIntro: 'Choose a view and change its appearance to see how the widget would look on your website.',
      view: 'View', appearance: 'Appearance', light: 'Light', dark: 'Dark', frame: 'Show frame',
      cardsIntro: 'Open any card to see the full-size SVG with sample data.',
    },
    es: {
      /* reader:es */
      locale: 'es-ES', title: 'Demo de lectura · Leído', heading: 'Mis lecturas', sample: 'Demo · Datos de ejemplo',
      install: 'Instalar Leído', loading: 'Cargando datos de ejemplo…', retry: 'Reintentar', neverSynced: 'Datos de ejemplo',
      errorTitle: 'No se ha podido cargar la demo', errorText: 'Comprueba tu conexión e inténtalo de nuevo.',
      share: 'Compartir', examples: 'Ejemplos', json: 'JSON de ejemplo', back: 'Volver arriba',
      widgetIntro: 'Elige una vista y cambia su aspecto para ver cómo quedaría el widget en tu web.',
      view: 'Vista', appearance: 'Aspecto', light: 'Claro', dark: 'Oscuro', frame: 'Mostrar marco',
      cardsIntro: 'Abre cualquier tarjeta para ver el SVG a tamaño completo con datos de ejemplo.',
    },
  };
  /* reader:draw */

  $('home').href = `/?lang=${lang}`;
  for (const link of document.querySelectorAll('.install')) link.href = `/?lang=${lang}#install`;

  /* reader:cards */
  const widgetUrl = new URL('./widget.js', location.href).href;
  function drawYearParts(year) {
    const choose = LeidoShare.mount({ el, root: $('share'), lang, text: t, year,
      paths: cards[lang].map(image => image.src), script: widgetUrl, demo: true,
    });
    $('card-list').replaceChildren(...cards[lang].map((image, index) => {
      const label = t.cardNames[index];
      const name = typeof label === 'function' ? label(year) : label;
      const share = el('button', { type: 'button', text: t.share, 'aria-label': t.share + ' · ' + name });
      share.addEventListener('click', () => choose(index));
      return el('div', { class: 'card-shell' }, [
        el('a', { class: 'card', href: image.src }, [
          el('h3', {}, [name, el('span', { 'aria-hidden': 'true', text: '↗' })]),
          watchImage(el('img', { ...image, alt: '', loading: 'lazy', decoding: 'async' })),
        ]),
        share,
      ]);
    }));
  }

  const views = ['current', 'stats', 'books', 'books', 'heatmap'];
  $('view').replaceChildren(...t.widgetNames.map((text, index) => el('option', { value: index, text })));
  $('widget-list').replaceChildren(...views.map((view, index) => el('leido-widget', {
    view, lang, layout: index === 3 ? 'list' : null, hidden: index !== 0,
  })));
  function updateWidget() {
    const theme = document.querySelector('input[name=theme]:checked').value;
    const frame = $('frame').checked ? '1' : '0';
    $('widget-code').textContent = LeidoShare.embed(widgetUrl, $('view').selectedIndex, lang, theme, frame);
    $('widget-result').textContent = '';
    for (const [index, widget] of document.querySelectorAll('#widget-list leido-widget').entries()) {
      widget.hidden = index !== $('view').selectedIndex;
      widget.setAttribute('theme', theme);
      widget.setAttribute('frame', frame);
    }
  }
  $('copy-widget').textContent = LeidoShare.words[lang].html;
  $('copy-widget').addEventListener('click', () => LeidoShare.copy(
    $('widget-code').textContent, $('widget-code'), $('widget-result'), LeidoShare.words[lang],
  ));
  $('controls').addEventListener('change', updateWidget);
  updateWidget();
})();

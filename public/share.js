// Same share controls for a local dashboard and the static, fictional library.
// Only the two URLs supplied by the page can produce live snippets. A private
// installation exports a plain filename next to the user's README or HTML.
const LeidoShare = (() => {
  const copy = async (value, node, result, strings) => {
    try {
      await navigator.clipboard.writeText(value);
      result.textContent = strings.ok;
    } catch {
      node.hidden = false;
      node.focus();
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      result.textContent = strings.manual;
    }
  };

  const words = {
    es: {
      title: 'Comparte tu lectura', sample: 'Datos de ejemplo', destination: 'Destino', web: 'Mi web',
      card: 'Tarjeta', view: 'Vista del widget', markdown: 'Copiar Markdown', html: 'Copiar HTML',
      save: 'Descargar PNG', saving: 'Preparando…', done: 'Imagen preparada.', svg: 'Abrir SVG',
      failed: 'No se pudo crear el PNG. Abre el SVG para guardar la tarjeta.', widget: 'Personalizar el widget',
      ok: 'Copiado.', manual: 'El texto está seleccionado. Usa el comando de copiar de tu dispositivo.',
      githubDemo: 'Pega esta línea en el README de tu perfil. Verás la tarjeta de ejemplo con datos ficticios.',
      githubLive: 'Pega esta línea en tu README. La tarjeta conserva la misma URL aunque cambies de libro. GitHub puede tardar en actualizar la imagen.',
      githubFile: 'Guarda el PNG junto al README de tu perfil y pega esta línea. Para actualizarlo, sustituye la imagen por otra con el mismo nombre.',
      x: 'Descarga la imagen y adjúntala a tu post en X. Solo se comparte lo que aparece en esta imagen cuando tú la publicas.',
      webDemo: 'Pega este código en tu página para probar el widget con cinco libros de ejemplo.',
      webLive: 'Pega este código en tu página. El widget consultará los datos de tu instalación pública.',
      webFile: 'Coloca el PNG junto a tu página HTML y pega este código para mostrar una imagen fija.',
      private: 'Para una tarjeta o un widget en vivo, activa el acceso público y abre tu instalación desde su URL HTTPS pública. Quien tenga acceso podrá ver tus lecturas.',
      public: 'Esta dirección permite consultar las lecturas visibles de tu instalación. Comprueba qué quieres mostrar antes de compartirla.',
      example: 'Los datos de la demo son ficticios. Instala Leído para usar los tuyos.',
    },
    en: {
      title: 'Share your reading', sample: 'Sample data', destination: 'Destination', web: 'My site',
      card: 'Card', view: 'Widget view', markdown: 'Copy Markdown', html: 'Copy HTML',
      save: 'Download PNG', saving: 'Preparing…', done: 'Image ready.', svg: 'Open SVG',
      failed: 'Could not create the PNG. Open the SVG to save this card.', widget: 'Customize the widget',
      ok: 'Copied.', manual: 'The text is selected. Use the copy command on your device.',
      githubDemo: 'Paste this line in your profile README to try the card with sample data.',
      githubLive: 'Paste this line in your README. The URL stays the same when you switch books. GitHub may take a while to refresh the image.',
      githubFile: 'Save the PNG next to your profile README and paste this line. To update it, replace the image using the same filename.',
      x: 'Download the image and attach it to your post on X. You decide when to post it and share only what’s in the picture.',
      webDemo: 'Paste this into your page to try the widget with five sample books.',
      webLive: 'Paste this into your page. The widget will read from your public installation.',
      webFile: 'Save the PNG alongside your HTML page and paste this code to show a still image.',
      private: 'For a live card or widget, enable public access and open your installation at its public HTTPS URL. Anyone with access can see your reading.',
      public: 'This address gives access to your visible reading data. Review what you want others to see before sharing it.',
      example: 'The demo uses fictional data. Install Leído to use your own.',
    },
  };
  const views = ['current', 'stats', 'books', 'books', 'heatmap'];
  const fileNames = ['current', 'poster', 'badge', 'books', 'list', 'finished', 'collection', 'stats', 'heatmap', 'time', 'accent'];
  function embed(script, index, lang, theme = 'auto', frame = '1') {
    const attrs = [ 'view="' + views[index] + '"', 'lang="' + lang + '"' ];
    if (index === 3) attrs.push('layout="list"');
    if (theme !== 'auto') attrs.push('theme="' + theme + '"');
    if (frame === '0') attrs.push('frame="0"');
    return '<script src="' + script + '" crossorigin="anonymous" defer></script>\n<leido-widget ' + attrs.join(' ') + '></leido-widget>';
  }

  // Draw only the card already visible in the preview. No upload, third-party
  // service or additional API request. Cap the canvas for unusually large grids.
  async function savePNG(image, filename) {
    await image.decode();
    const w = image.naturalWidth, h = image.naturalHeight;
    if (!w || !h) throw new Error('Empty image');
    const scale = Math.min(4, 1600 / w, 3000 / h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG encoding failed');
    const link = document.createElement('a');
    link.download = filename;
    link.href = URL.createObjectURL(blob);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }

  function mount({ el, root, lang, text, year, paths, script, demo }) {
    const s = words[lang];
    const label = (tag, value, props) => el(tag, { ...props, text: value });
    const button = (name, id) => label('button', name, { type: 'button', id });
    const formats = text.cardNames.map(name => typeof name === 'function' ? name(year) : name);
    let destination = 'github', selected = 0, view = 0;
    const picker = el('select', { id: 'share-format' });
    const caption = label('label', s.card, { for: 'share-format' });
    const preview = el('div', { class: 'share-preview' });
    const details = el('p', { class: 'share-details' });
    const safety = el('p', { class: 'share-safety' });
    const code = el('code', { id: 'share-code', tabindex: 0 });
    const download = button(s.save, 'share-png');
    const copyCode = button(s.markdown, 'share-copy');
    const open = label('a', s.svg, { id: 'share-svg' });
    const result = el('p', { class: 'share-result', role: 'status' });
    const tabs = { github: button('GitHub', 'share-github'), x: button('X', 'share-x'), site: button(s.web, 'share-web') };
    const mode = () => destination === 'site' && !!script;
    let png, filename;
    const render = () => {
      const widget = mode();
      const github = destination === 'github';
      const x = destination === 'x';
      const chosen = formats[selected];
      result.textContent = '';
      for (const [key, tab] of Object.entries(tabs)) tab.setAttribute('aria-pressed', String(key === destination));
      caption.textContent = widget ? s.view : s.card;
      const source = paths[selected];
      filename = 'leido-' + fileNames[selected] + '.png';
      details.textContent = x ? s.x : github
        ? (demo ? s.githubDemo : script ? s.githubLive : s.githubFile)
        : (demo ? s.webDemo : script ? s.webLive : s.webFile);
      safety.textContent = demo ? s.example : x ? '' : script ? s.public : s.private;
      safety.hidden = !safety.textContent;
      code.hidden = copyCode.hidden = x;
      download.hidden = widget;
      copyCode.textContent = github ? s.markdown : s.html;
      if (widget) {
        preview.replaceChildren(el('leido-widget', { view: views[view], lang, layout: view === 3 ? 'list' : null }));
        code.textContent = embed(script, view, lang);
        open.href = '#widget';
        open.textContent = s.widget;
      } else {
        png = el('img', { alt: chosen, src: source });
        preview.replaceChildren(png);
        const description = demo ? chosen + ' · ' + s.sample : chosen;
        const url = script ? new URL(source, location.href).href : filename;
        code.textContent = x ? '' : github ? '![' + description + '](' + url + ')' : '<img src="' + filename + '" alt="' + chosen + '">';
        open.href = source;
        open.textContent = s.svg;
      }
    };
    function change(next, index) {
      destination = next;
      if (index !== undefined) selected = index;
      picker.replaceChildren(...(mode() ? text.widgetNames : formats).map((name, i) => label('option', name, { value: i })));
      picker.selectedIndex = mode() ? view : selected;
      render();
    }
    for (const [key, tab] of Object.entries(tabs)) tab.addEventListener('click', () => change(key));
    picker.addEventListener('change', () => {
      if (mode()) view = picker.selectedIndex;
      else selected = picker.selectedIndex;
      render();
    });
    copyCode.addEventListener('click', () => copy(code.textContent, code, result, s));
    download.addEventListener('click', async () => {
      if (download.disabled || download.hidden) return;
      const card = png;
      download.disabled = true;
      download.textContent = s.saving;
      try {
        await savePNG(card, filename);
        if (card === png && !mode()) result.textContent = s.done;
      } catch {
        if (card === png && !mode()) result.textContent = s.failed;
      } finally {
        download.disabled = false;
        download.textContent = s.save;
      }
    });
    root.replaceChildren(
      el('header', { class: 'masthead' }, [label('h2', s.title, { id: 'share-title' }), label('p', demo ? s.sample : 'PNG · SVG · HTML')]),
      el('div', { class: 'share-layout' }, [
        el('div', { class: 'share-choices' }, [
          el('div', { class: 'share-tabs', role: 'group', 'aria-label': s.destination }, Object.values(tabs)),
          el('div', { class: 'share-picker' }, [caption, picker]),
        ]),
        preview,
        el('div', { class: 'share-tools' }, [
          details, code,
          el('div', { class: 'share-actions' }, [copyCode, download, open]),
          result, safety,
        ]),
      ]),
    );
    const requested = new URLSearchParams(location.search).get('to');
    change(requested === 'x' || requested === 'site' ? requested : 'github', requested === 'x' ? 3 : 0);
    root.hidden = false;
    return index => {
      change('github', index);
      root.scrollIntoView({ block: 'start' });
      picker.focus({ preventScroll: true });
    };
  }
  return { mount, embed, copy, words };
})();

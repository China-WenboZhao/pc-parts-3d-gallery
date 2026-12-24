// Group the published cards that have an explicit family relationship. Each link
// continues to select the exact job, so the same family can contain different hardware.
export function groupCatalogFamilies(document, families) {
  const cards = new Map();
  const viewerPage = new URL('viewer/index.html', document.baseURI).pathname;
  for (const card of document.querySelectorAll('.cards > a.card[href]')) {
    const url = new URL(card.href);
    if (url.origin === document.location.origin && url.pathname === viewerPage) {
      cards.set(url.searchParams.get('job'), card);
    }
  }

  const element = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };

  for (const {name, filters, variants} of families) {
    const published = variants.flatMap(variant => {
      const card = cards.get(variant.job);
      return card ? [{variant, card}] : [];
    });
    if (published.length < 2 || published.some(({card}) => card.parentNode !== published[0].card.parentNode)) continue;

    const family = element('article');
    family.className = 'card catalog-family';
    const preview = element('img');
    preview.alt = '';
    preview.loading = 'lazy';
    const panel = element('div');
    panel.className = 'catalog-family-panel';
    const heading = element('h3', name);
    const controls = element('div');
    controls.className = 'catalog-family-filters';
    const fields = filters.map(({key, label}) => {
      const control = element('label', label);
      const select = element('select');
      const all = element('option', 'All');
      all.value = '';
      select.append(all);
      for (const value of new Set(published.map(({variant}) => variant[key]))) {
        const option = element('option', value);
        option.value = value;
        select.append(option);
      }
      control.append(select);
      controls.append(control);
      return {key, select};
    });

    const models = element('ul');
    models.className = 'catalog-family-models';
    const entries = published.map(({variant, card}) => {
      const item = element('li');
      const link = element('a', filters.map(({key}) => variant[key]).join(' · '));
      link.href = card.href;
      const status = card.querySelector('small')?.textContent;
      item.append(link, element('small', variant.sku));
      if (status) item.append(element('small', status));
      models.append(item);
      return {variant, card, item};
    });

    function update() {
      const matches = (variant, except) => fields.every(({key, select}) =>
        key === except || !select.value || variant[key] === select.value);
      for (const {key, select} of fields) {
        for (const option of select.options) {
          option.disabled = Boolean(option.value) && !published.some(({variant}) =>
            variant[key] === option.value && matches(variant, key));
        }
      }
      for (const {variant, item} of entries) item.hidden = !matches(variant);
      const thumbnail = entries.find(({item}) => !item.hidden)?.card.querySelector('img')?.src;
      if (thumbnail) preview.src = thumbnail;
    }

    panel.append(heading, controls, models);
    family.append(preview, panel);
    published[0].card.before(family);
    for (const {variant, card} of published) {
      card.remove();
      cards.delete(variant.job);
    }
    controls.addEventListener('change', update);
    update();
  }
}

if (globalThis.document) {
  try {
    const response = await fetch(new URL('./product-families.json', import.meta.url));
    if (!response.ok) throw Error('Product families returned HTTP ' + response.status);
    groupCatalogFamilies(document, await response.json());
  } catch (error) {
    console.error('Could not load product families', error);
  }
}

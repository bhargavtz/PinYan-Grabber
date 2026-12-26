/*
 * Thumbnail grid. Renders in chunks (sentinel + IntersectionObserver) so
 * thousands of items stay responsive. Uses textContent only; page data never
 * goes through innerHTML.
 */
(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  const NS = root.PinYan || (root.PinYan = {});
  const CHUNK = 120;

  /**
   * container: element that holds the cards; sentinel: element after it.
   * handlers: { onToggle(item, visibleIndex, event), onOpenInfo? }
   */
  function createGrid(container, sentinel, handlers) {
    let list = [];
    let rendered = 0;
    let selected = handlers.isSelected || (() => false);
    const cards = new Map();
    const observer = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          if (entries.some((e) => e.isIntersecting)) appendChunk();
        })
      : null;

    function sizeText(item) {
      if (item.width && item.height) return item.width + '×' + item.height;
      return 'size ?';
    }

    function makeCard(item, index) {
      const card = document.createElement('div');
      card.className = 'card';
      card.setAttribute('role', 'listitem');
      card.dataset.id = item.id;

      const pick = document.createElement('label');
      pick.className = 'pick';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.setAttribute('aria-label', 'Select image ' + (index + 1));
      box.addEventListener('click', (event) => {
        handlers.onToggle(item, index, event);
      });
      pick.appendChild(box);
      card.appendChild(pick);

      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      if (NS.lib.urls.isHttpUrl(item.thumbUrl)) img.src = item.thumbUrl;
      card.appendChild(img);

      const meta = document.createElement('div');
      meta.className = 'meta';
      const size = document.createElement('span');
      size.className = 'size';
      const status = document.createElement('span');
      status.className = 'status';
      meta.appendChild(size);
      meta.appendChild(status);
      if (item.sourcePage && NS.lib.urls.isHttpUrl(item.sourcePage)) {
        const link = document.createElement('a');
        link.href = item.sourcePage;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'source';
        link.setAttribute('aria-label', 'Open source page for image ' + (index + 1));
        meta.appendChild(link);
      }
      card.appendChild(meta);
      cards.set(item.id, { card, box, size, status, item, index });
      paint(item, index);
      return card;
    }

    function paint(item, index) {
      const entry = cards.get(item.id);
      if (!entry) return;
      entry.item = item;
      entry.index = index;
      entry.box.checked = selected(item.id);
      entry.box.setAttribute('aria-label', 'Select image ' + (index + 1));
      entry.card.classList.toggle('selected', entry.box.checked);
      entry.size.textContent = sizeText(item);
      entry.size.classList.toggle('unknown', !(item.width && item.height));
      entry.status.textContent = item.status || 'found';
      entry.status.dataset.status = item.status || 'found';
      entry.status.title = item.error || '';
    }

    function appendChunk() {
      if (!list.length) return;
      const frag = document.createDocumentFragment();
      const end = Math.min(list.length, rendered + CHUNK);
      for (let i = rendered; i < end; i++) frag.appendChild(makeCard(list[i], i));
      container.appendChild(frag);
      rendered = end;
      if (rendered >= list.length && observer) observer.unobserve(sentinel);
    }

    function sameStart(prev, next) {
      if (next.length < prev.length) return false;
      for (let i = 0; i < prev.length; i++) {
        if (prev[i].id !== next[i].id) return false;
      }
      return true;
    }

    /**
     * Shows `items`. When the new list only extends the old one (collection in
     * progress), the rendered cards stay put so the user's scroll position holds.
     */
    function setItems(items) {
      const keepDom = sameStart(list, items);
      list = items.slice();
      if (!keepDom) {
        container.textContent = '';
        cards.clear();
        rendered = 0;
      }
      if (observer) {
        observer.unobserve(sentinel);
        if (rendered < list.length) observer.observe(sentinel);
      }
      if (rendered < list.length) appendChunk();
      refresh();
    }

    /** Re-paints existing cards (selection, status, size) without rebuilding. */
    function refresh(isSelected) {
      if (isSelected) selected = isSelected;
      for (let i = 0; i < list.length; i++) {
        const entry = cards.get(list[i].id);
        if (entry) paint(list[i], i);
      }
    }

    function scrollToTop() {
      container.parentElement && container.parentElement.scrollTo && container.parentElement.scrollTo(0, 0);
    }

    return { setItems, refresh, scrollToTop, sizeText, get rendered() { return rendered; } };
  }

  NS.grid = { createGrid };
  if (typeof module === 'object' && module.exports) module.exports = NS.grid;
})();

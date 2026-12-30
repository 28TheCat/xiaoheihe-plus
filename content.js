(() => {
  // 在 Vue Router 读取地址前恢复列表路由。只处理弹窗创建的历史项，直达链接仍由原站打开。
  const state = history.state;
  const post = state?.bxhPost;
  if (state?.bxhDetail && post?.url === location.href && /^\/app\/bbs\/link\/\d+\/?$/.test(location.pathname) &&
      ['reload', 'back_forward'].includes(performance.getEntriesByType('navigation')[0]?.type)) {
    const home = URL.parse(post.home);
    if (home?.origin === location.origin && /^\/app\/bbs\/home\/?$/.test(home.pathname)) {
      const { bxhDetail, bxhPost, ...listState } = state;
      globalThis.bxhPendingPost = post;
      history.replaceState(listState, '', home.href);
    }
  }

  const LIST_SELECTOR = '.bbs-home__content-list';
  const ITEM_SELECTOR = '.bbs-home__content-item';
  const SEARCH_MODULE_SELECTOR = '.bbs-community__search-module:not(.bxh-topbar-native-search), #page-bbs-list > .search-wrapper';
  const GAP = 16;
  const CARD_WIDTH = { min: 360, target: 400, max: 440 };

  const DEFAULT_SETTINGS = {
    enabled: true,
    hideSidebar: true,
    openArticlesInNewTab: true,
    columns: 'auto',
  };

  let settings = { ...DEFAULT_SETTINGS };
  const extensionStorage = bxhExt.storage;
  const cacheStorage = bxhExt.asyncStorage?.local;

  // Vue Router 首次导航会主动读取 scroll，浏览器的 manual 模式无法阻止它。
  // 只清除首页重载的旧坐标，保留路由索引、前进后退和详情页状态。
  function clearReloadPosition() {
    if (location.hash || !/^\/app\/bbs\/home\/?$/.test(location.pathname) ||
        performance.getEntriesByType('navigation')[0]?.type !== 'reload') return;
    const state = history.state;
    if (state?.scroll?.top && state.current === location.pathname + location.search) {
      history.replaceState({ ...state, scroll: null }, '');
    }
  }

  let activeContainer = null;
  const heights = new Map();
  const imageSelector = '.bbs-content__imgs-wrapper .bbs-content__image';
  const dimensions = new Map();
  const dimensionKey = 'bxhImageSizes';
  const maxAge = 7 * 86400000;
  let saveTimer;

  function saveDimensions() {
    clearTimeout(saveTimer);
    saveTimer = null;
    cacheStorage?.set({[dimensionKey]: [...dimensions]}).catch(() => {});
  }

  function updateImage(box) {
    const img = box.matches('img') ? box : box.querySelector('img');
    const url = img?.getAttribute('srcset') ? img.currentSrc : img?.src;
    if (!url || !/^https?:/.test(url) || url.length > 2048) {
      box.style.removeProperty('--bxh-image-ratio');
      return;
    }
    let size = dimensions.get(url);
    if (size && Date.now() - size[2] >= maxAge) size = null;
    if (img.complete && img.naturalWidth && img.naturalHeight &&
        (size?.[0] !== img.naturalWidth || size?.[1] !== img.naturalHeight)) {
      size = [img.naturalWidth, img.naturalHeight, Date.now()];
      dimensions.delete(url);
      dimensions.set(url, size);
      if (dimensions.size > 500) dimensions.delete(dimensions.keys().next().value);
      if (!saveTimer) saveTimer = setTimeout(saveDimensions, 1000);
    }
    // 限制长图和超宽图的占位比例，多图仍由原有方格样式控制。
    if (size) box.style.setProperty('--bxh-image-ratio', Math.max(0.75, Math.min(2.4, size[0] / size[1])));
    else box.style.removeProperty('--bxh-image-ratio');
  }

  function scanImages(node) {
    node.querySelectorAll(imageSelector).forEach(updateImage);
  }

  cacheStorage?.get(dimensionKey).then(data => {
    for (const [url, size] of data[dimensionKey] || []) {
      if (dimensions.size >= 500) break;
      if (!dimensions.has(url) && Date.now() - size[2] < maxAge) dimensions.set(url, size);
    }
    if (activeContainer && settings.enabled) scanImages(activeContainer);
  }).catch(() => {});
  window.addEventListener('pagehide', () => {
    if (saveTimer) saveDimensions();
  });
  let resizeObserver = null;
  let listMutationObserver = null;
  let rootMutationObserver = null;
  let rafId = null;
  let standaloneSearchEl = null;
  let nativeActions = null;
  const actionsObserver = new ResizeObserver(() => {
    if (!standaloneBar?.isConnected) return;
    const actionsWidth = nativeActions?.offsetWidth ?? 92;
    standaloneBar.style.setProperty('--bxh-actions-width', actionsWidth + 'px');
    const brand = standaloneBar.querySelector('.bxh-topbar-brand');
    const style = getComputedStyle(standaloneBar);
    const available = standaloneBar.clientWidth - parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight) - brand.offsetWidth - actionsWidth - 2 * parseFloat(style.columnGap);
    standaloneBar.style.setProperty('--bxh-panel-width', Math.max(0, available) + 'px');
  });
  let standaloneBar = null;
  let nativeSearchPlaceholder = null;
  let searchFallbackTimer = null;

  function createStandaloneSearch() {
    const form = document.createElement('form');
    form.className = 'bxh-standalone-search';
    form.autocomplete = 'off';
    form.innerHTML = '<input type="search" aria-label="搜索小黑盒" placeholder="搜索"><button type="submit" aria-label="搜索"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg></button>';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const query = form.querySelector('input').value.trim();
      if (query) window.location.href = `/app/search/list?q=${encodeURIComponent(query)}`;
    });
    form.querySelector('input').addEventListener('focus', () => loadSearchPanel(form), { once: true });
    return form;
  }

  // 帖子页和个人页没有搜索组件。首次聚焦时加载同源搜索页，保留原站的事件和建议数据。
  function loadSearchPanel(form) {
    const frame = document.createElement('iframe');
    frame.className = 'bxh-search-panel';
    frame.title = '小黑盒搜索';
    frame.src = '/app/search/list';
    frame.hidden = true;
    const fallback = form.querySelector('input');
    frame.addEventListener('load', () => {
      const doc = frame.contentDocument;
      if (!doc || !form.isConnected) return;
      const win = doc.defaultView;
      const mount = () => {
        const wrapper = doc.querySelector('#page-bbs-list > .search-wrapper');
        const input = wrapper?.querySelector('input');
        if (!input) return;
        ready.disconnect();
        const style = doc.createElement('style');
        style.textContent = `
          html, body { margin:0!important; min-width:0!important; height:100vh!important; overflow:hidden!important; background:transparent!important; }
          body > #app { display:none!important; }
          body > .search-wrapper { position:relative!important; inset:auto!important; width:100%!important; margin:0!important; }
          .search-input-wrap, .el-autocomplete, .el-input, .el-input__wrapper { width:100%!important; height:34px!important; box-sizing:border-box; }
          .search-input-wrap .el-input { display:flex; width:var(--bxh-input-width)!important; margin-inline:auto; }
          .search__pull-list, .search-input-popper { width:100%!important; left:0!important; box-sizing:border-box; }
          .el-input__wrapper { background:transparent!important; box-shadow:none!important; border:0!important; padding:0 8px 0 12px!important; gap:6px; }
          .el-input__inner { font-size:13px!important; color:var(--bxh-text, #14191e)!important; }
          .el-input__inner::placeholder { color:var(--bxh-muted, #8a9299)!important; }
          .search-input__action--search .hb-icon { font-size:16px!important; color:var(--bxh-muted, #59636e)!important; }
          .search-input__action--search:hover { background:var(--bxh-raised, #e9edf1); border-radius:6px; }
          .search__pull-list, .search-input-popper { max-height:var(--panel-limit)!important; overflow-y:auto; }
          .search__pull-list:has(.search__suggestion) { height:auto!important; }
          .search__pull-list:has(> .search__suggestion:only-child:empty) { display:none!important; }
        `;
        doc.head.append(style);
        doc.body.prepend(wrapper);
        const resize = () => {
          doc.documentElement.style.setProperty('--bxh-input-width', form.clientWidth + 'px');
          frame.style.setProperty('--bxh-input-half', form.clientWidth / 2 + 'px');
          const limit = Math.max(80, window.innerHeight - form.getBoundingClientRect().bottom - 24);
          doc.documentElement.style.setProperty('--panel-limit', limit + 'px');
          let height = form.clientHeight;
          for (const panel of wrapper.querySelectorAll('.search__pull-list, .search-input-popper')) {
            height = Math.max(height, Math.ceil(panel.getBoundingClientRect().bottom));
          }
          frame.style.height = Math.min(height, limit + 54) + 'px';
        };
        const observer = new win.MutationObserver(resize);
        observer.observe(wrapper, { childList:true, subtree:true, attributes:true });
        win.addEventListener('resize', resize);
        win.addEventListener('blur', () => {
          input.blur();
          frame.style.height = form.clientHeight + 'px';
        });
        input.addEventListener('focus', resize);
        const navigate = () => {
          const url = new URL(win.location.href);
          if (url.origin === location.origin && url.pathname.startsWith('/app/') &&
              (url.pathname !== '/app/search/list' || url.searchParams.has('q'))) {
            location.assign(url.href);
          }
        };
        win.navigation?.addEventListener('currententrychange', navigate);
        const focused = document.activeElement === fallback;
        frame.hidden = false;
        fallback.hidden = true;
        form.querySelector('button').hidden = true;
        if (focused) input.focus();
        if (fallback.value) {
          input.value = fallback.value;
          input.dispatchEvent(new win.Event('input', { bubbles:true }));
        }
        resize();
      };
      const ready = new win.MutationObserver(mount);
      ready.observe(doc.body, { childList:true, subtree:true });
      mount();
    }, { once:true });
    form.append(frame);
  }

  function releaseSearch() {
    clearTimeout(searchFallbackTimer);
    searchFallbackTimer = null;
    if (!standaloneSearchEl) return;
    standaloneSearchEl.classList.remove('bxh-topbar-native-search');
    if (nativeSearchPlaceholder?.parentNode) {
      nativeSearchPlaceholder.replaceWith(standaloneSearchEl);
    } else {
      standaloneSearchEl.remove();
    }
    nativeSearchPlaceholder = null;
    standaloneSearchEl = null;
  }

  function syncSearch(allowFallback = false) {
    // root observer 与设置变化都会触发导航栏同步；栏尚未挂载或已被移除时不处理搜索框。
    if (!standaloneBar?.isConnected) return;
    if (nativeSearchPlaceholder?.isConnected && standaloneSearchEl.parentNode === standaloneBar) return;
    const source = document.querySelector(SEARCH_MODULE_SELECTOR);
    if (!source && !nativeSearchPlaceholder && standaloneSearchEl?.parentNode === standaloneBar) return;
    // 首页顶栏已有固定高度，等待原生搜索框，避免先显示临时表单再替换。
    if (!source && !allowFallback && /^\/app\/bbs\/home\/?$/.test(location.pathname)) {
      if (standaloneSearchEl) releaseSearch();
      searchFallbackTimer ??= setTimeout(() => syncSearch(true), 5000);
      return;
    }
    const previous = standaloneSearchEl?.querySelector('input');
    const typing = previous && previous === document.activeElement;
    releaseSearch();
    if (source) {
      nativeSearchPlaceholder = document.createComment('bxh-native-search');
      source.before(nativeSearchPlaceholder);
      source.classList.add('bxh-topbar-native-search');
    }
    standaloneSearchEl = source || createStandaloneSearch();
    standaloneBar.append(standaloneSearchEl);
    if (typing) {
      const input = standaloneSearchEl.querySelector('input');
      input?.focus();
      if (input && previous.value) {
        input.value = previous.value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  function applyRootClasses() {
    const html = document.documentElement;
    html.classList.toggle('bxh-enabled', Boolean(settings.enabled));
    html.classList.toggle('bxh-disabled', !settings.enabled);
    html.classList.toggle('bxh-inline-articles', !settings.openArticlesInNewTab);
    html.classList.toggle('bxh-hide-sidebar', Boolean(settings.enabled && settings.hideSidebar));
    html.classList.toggle('bxh-has-nav-search', Boolean(settings.enabled && standaloneBar && standaloneBar.isConnected));
  }

  const floating = document.createElement('div');
  floating.className = 'bxh-floating';
  floating.innerHTML = `<button type="button" class="bxh-back-top" title="回到顶部" aria-label="回到顶部" hidden>
    <svg width="22" height="26" viewBox="0 0 22 26" aria-hidden="true"><path stroke-width="4.2" d="M2.1 11.9 11 2.2l8.9 9.7M11 2.2v21.7"/></svg>
    </button><button type="button" class="bxh-refresh" title="刷新帖子 (R)" aria-label="刷新帖子">
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><path stroke-width="3.6" d="M22.5 10a10 10 0 1 0-.6 7.5M22.5 3v7h-7"/></svg>
    </button><span class="bxh-refresh-status" role="status"></span>`;
  const refresh = floating.querySelector('.bxh-refresh');
  const backTop = floating.querySelector('.bxh-back-top');
  function syncBackTop() {
    const hidden = window.scrollY <= 500;
    if (backTop.hidden !== hidden) backTop.hidden = hidden;
  }
  window.addEventListener('scroll', syncBackTop, { passive: true });
  backTop.addEventListener('click', event => {
    if (event.detail && backTop.dataset.dragged) return;
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  });

  let position;
  let drag;

  function placeTools() {
    if (!floating.isConnected) return;
    const maxX = document.documentElement.clientWidth - refresh.offsetWidth - 12;
    const maxY = window.innerHeight - refresh.offsetHeight - 12;
    const x = Math.min(maxX, Math.max(12, position?.x ?? maxX - 20));
    const y = Math.min(maxY, Math.max(76 + refresh.offsetHeight + 10, position?.y ?? maxY - 76));
    floating.style.left = x + 'px';
    floating.style.top = y + 'px';
    floating.classList.toggle('bxh-left', x < window.innerWidth / 2);
  }

  extensionStorage?.local?.get('refreshPosition', ({ refreshPosition } = {}) => {
    if (!position && Number.isFinite(refreshPosition?.x) && Number.isFinite(refreshPosition?.y)) {
      position = refreshPosition;
      placeTools();
    }
  });
  window.addEventListener('resize', placeTools);
  floating.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    event.preventDefault();
    delete button.dataset.dragged;
    const rect = refresh.getBoundingClientRect();
    drag = { button, id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
    button.setPointerCapture(event.pointerId);
  });
  floating.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.button.dataset.dragged && Math.hypot(dx, dy) < 6) return;
    drag.button.dataset.dragged = 'true';
    position = { x: drag.left + dx, y: drag.top + dy };
    placeTools();
  });
  floating.addEventListener('lostpointercapture', event => {
    if (drag?.id !== event.pointerId) return;
    const { button } = drag;
    drag = null;
    if (button.dataset.dragged) {
      position = { x: floating.offsetLeft, y: floating.offsetTop };
      extensionStorage?.local?.set({ refreshPosition: position });
    }
  });

  function syncNavSearch() {
    const shouldMove = Boolean(settings.enabled && document.querySelector('#app'));

    if (shouldMove) {
      if (!standaloneBar) {
        standaloneBar = document.createElement('header');
        standaloneBar.className = 'bxh-topbar';
        const logo = document.createElement('a');
        logo.className = 'bxh-topbar-brand';
        logo.href = '/app/bbs/home';
        logo.setAttribute('aria-label', '小黑盒社区首页');
        logo.textContent = '小黑盒';
        standaloneBar.appendChild(logo);
        logo.addEventListener('click', event => {
          if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey &&
              /^\/app\/bbs\/home\/?$/.test(location.pathname)) event.preventDefault();
        });
      }
      if (/^\/app\/bbs\/home\/?$/.test(location.pathname) && document.querySelector(LIST_SELECTOR)) {
        if (!floating.isConnected) {
          syncBackTop();
          document.body.append(floating);
          placeTools();
        }
      } else floating.remove();
      // 保留原站账号组件及其事件，按登录状态变化为它预留宽度。
      const actions = document.querySelector('nav.nav .nav-content > .nav-actions');
      if (actions !== nativeActions || !standaloneBar.isConnected) {
        actionsObserver.disconnect();
        actionsObserver.observe(standaloneBar);
        actionsObserver.observe(standaloneBar.querySelector('.bxh-topbar-brand'));
        nativeActions = actions;
        if (actions) actionsObserver.observe(actions);
        else standaloneBar.style.removeProperty('--bxh-actions-width');
      }
      const brand = standaloneBar.querySelector('.bxh-topbar-brand');
      if (!brand.firstElementChild) {
        const svg = document.querySelector('nav.nav a.nav-icon svg.nav-content-left-logo, nav.nav a.nav-icon svg');
        if (svg?.querySelector('path')) brand.replaceChildren(svg.cloneNode(true));
      }
      const app = document.querySelector('#app');
      if (standaloneBar.parentElement !== app) app.prepend(standaloneBar);
      syncSearch();
      applyRootClasses();
      return;
    }
    actionsObserver.disconnect();
    nativeActions = null;
    releaseSearch();
    standaloneBar?.remove();
    floating.remove();
    standaloneBar = null;
    applyRootClasses();
  }

  function clearMasonryStyles(container) {
    if (!container) return;
    for (const item of heights.keys()) resizeObserver?.unobserve(item);
    heights.clear();
    container.classList.remove('bxh-masonry-container');
    container.style.height = '';

    const items = container.querySelectorAll(ITEM_SELECTOR);
    items.forEach((item) => {
      item.classList.remove('bxh-card');
      item.style.width = '';
      item.style.left = '';
      item.style.top = '';
      item.style.transform = '';
    });
  }

  function scheduleLayout() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
    }
    rafId = requestAnimationFrame(() => {
      rafId = null;
      runLayout();
    });
  }

  function runLayout() {
    const container = document.querySelector(LIST_SELECTOR);
    if (!container) return;

    if (!settings.enabled) {
      clearMasonryStyles(container);
      return;
    }

    const containerWidth = container.clientWidth;
    if (containerWidth <= 0) return;

    container.classList.add('bxh-masonry-container');

    const items = Array.from(container.children).filter((el) =>
      el.matches(ITEM_SELECTOR) && !el.hasAttribute('data-bxh-blocked')
    );
    for (const item of heights.keys()) {
      if (item.parentElement !== container || !item.matches(ITEM_SELECTOR) || item.hasAttribute('data-bxh-blocked')) {
        resizeObserver.unobserve(item);
        heights.delete(item);
      }
    }

    if (!items.length) {
      container.style.height = '';
      return;
    }

    const { colCount, colWidth, offset } = window.XiaoheiheMasonryLayout.resolveGrid(
      containerWidth, settings.columns, GAP, CARD_WIDTH
    );

    // 第一遍：先设置宽度并标记 class，让浏览器计算各卡片自然高度
    items.forEach((item) => {
      if (!heights.has(item)) {
        scanImages(item);
        resizeObserver.observe(item, {box:'border-box'});
      }
      item.classList.add('bxh-card');
      if (item.style.width !== `${colWidth}px`) item.style.width = `${colWidth}px`;
    });

    const measured = items.map((item) => {
      let cached = heights.get(item);
      if (cached?.width !== colWidth) {
        cached = {el:item, width:colWidth, height:Math.ceil(item.getBoundingClientRect().height)};
        heights.set(item, cached);
      }
      return cached;
    });

    const { positions, totalHeight } = window.XiaoheiheMasonryLayout.computeMasonry(
      measured,
      colCount * colWidth + (colCount - 1) * GAP,
      colCount,
      GAP
    );

    // 第二遍：应用瀑布流整数像素坐标，避免亚像素与 GPU 合成层导致字体发虚
    for (let i = 0; i < measured.length; i++) {
      const pos = positions[i];
      measured[i].el.style.left = `${offset + pos.x}px`;
      measured[i].el.style.top = `${pos.y}px`;
    }

    container.style.height = `${totalHeight}px`;
  }

  const summarySelector = '.bbs-content__content';

  function markSummary(summary) {
    // 列表没有可靠的截断标记。仅给较长、没有句末标点的摘要补省略号。
    const text = summary.textContent.trim();
    const unfinished = text.length >= 64 && !/[。！？!?….～~」』”’）》】)\]]$/u.test(text);
    summary.toggleAttribute('data-bxh-unfinished', unfinished);
  }

  function attachContainer(container) {
    if (activeContainer === container) return;
    detachContainer();
    activeContainer = container;

    if (resizeObserver) resizeObserver.disconnect();
    let lastWidth;
    resizeObserver = new ResizeObserver(entries => {
      let changed = false;
      for (const entry of entries) {
        if (entry.target === container) {
          const width = entry.contentRect.width;
          if (lastWidth !== width) changed = true;
          lastWidth = width;
          continue;
        }
        const cached = heights.get(entry.target);
        if (!cached) continue;
        const height = Math.ceil(entry.borderBoxSize[0].blockSize);
        if (height !== cached.height) {
          cached.height = height;
          changed = true;
        }
      }
      if (changed) scheduleLayout();
    });
    resizeObserver.observe(container);

    container.querySelectorAll(summarySelector).forEach(markSummary);
    if (listMutationObserver) listMutationObserver.disconnect();
    listMutationObserver = new MutationObserver((mutations) => {
      let needsLayout = false;
      for (const m of mutations) {
        if (m.type === 'characterData' || m.type === 'childList') {
          const summary = (m.type === 'characterData' ? m.target.parentElement : m.target)?.closest(summarySelector);
          if (summary) markSummary(summary);
          if (m.type === 'characterData') continue;
          for (const node of m.addedNodes) {
            if (node.nodeType !== 1) continue;
            if (node.matches(summarySelector)) markSummary(node);
            node.querySelectorAll(summarySelector).forEach(markSummary);
          }
        }
        if (m.attributeName === 'data-bxh-blocked') {
          scheduleLayout();
        } else if ((m.target === container && m.type === 'childList') ||
            (m.attributeName === 'href' && m.target.matches('a.hb-cpt__bbs-content'))) {
          needsLayout = true;
        } else if (settings.enabled) {
          const box = m.target.closest(imageSelector);
          if (box) updateImage(box);
          for (const node of m.addedNodes) {
            if (node.nodeType !== 1) continue;
            if (node.matches(imageSelector)) updateImage(node);
            scanImages(node);
          }
        }
      }
      if (needsLayout) {
        document.dispatchEvent(new Event('bxh-classify'));
        scheduleLayout();
      }
    });
    listMutationObserver.observe(container, {
      childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:['src','srcset','href','data-bxh-blocked']
    });

    // 图片只更新尺寸，实际高度变化由 ResizeObserver 合并处理。
    container.addEventListener('load', onMediaLoad, true);
    document.dispatchEvent(new Event('bxh-classify'));
    scheduleLayout();
  }

  function detachContainer() {
    heights.clear();
    if (activeContainer) {
      activeContainer.removeEventListener('load', onMediaLoad, true);
      activeContainer = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (listMutationObserver) {
      listMutationObserver.disconnect();
      listMutationObserver = null;
    }
  }

  function onMediaLoad(e) {
    if (settings.enabled && e.target?.tagName === 'IMG') {
      const box = e.target.closest(imageSelector);
      if (box) updateImage(box);
    }
  }

  function checkAndBind() {
    if (!document.body) return;
    syncNavSearch();
    const container = document.querySelector(LIST_SELECTOR);
    if (container) {
      attachContainer(container);
    } else if (activeContainer && !document.contains(activeContainer)) {
      detachContainer();
    }
  }

  function init() {
    let rootCheckRaf = 0;
    rootMutationObserver = new MutationObserver(() => {
      if (rootCheckRaf) return;
      rootCheckRaf = requestAnimationFrame(() => {
        rootCheckRaf = 0;
        checkAndBind();
      });
    });

    if (!extensionStorage?.sync) {
      clearReloadPosition();
      rootMutationObserver.observe(document, { childList: true, subtree: true });
      applyRootClasses();
      checkAndBind();
      return;
    }
    extensionStorage.sync.get(DEFAULT_SETTINGS, (items) => {
      settings = { ...DEFAULT_SETTINGS, ...items };
      clearReloadPosition();
      rootMutationObserver.observe(document, { childList: true, subtree: true });
      applyRootClasses();
      checkAndBind();
    });

    extensionStorage?.onChanged?.addListener((changes, area) => {
      if (area !== 'sync') return;
      if (changes.enabled) settings.enabled = changes.enabled.newValue;
      if (changes.hideSidebar) settings.hideSidebar = changes.hideSidebar.newValue;
      if (changes.openArticlesInNewTab) {
        settings.openArticlesInNewTab = changes.openArticlesInNewTab.newValue ?? DEFAULT_SETTINGS.openArticlesInNewTab;
      }
      if (changes.columns) settings.columns = changes.columns.newValue;

      syncNavSearch();
      scheduleLayout();
    });

    window.addEventListener('resize', scheduleLayout, { passive: true });
  }

  init();
})();

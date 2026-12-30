(() => {
  const cards = '.bbs-home__content-item > a.hb-cpt__bbs-content';
  const enabled = () => document.documentElement.classList.contains('bxh-enabled');
  const opensInNewTab = card => card.dataset.bxhType === 'article' &&
    !document.documentElement.classList.contains('bxh-inline-articles');
  const valid = a => a.origin === location.origin && /^\/app\/bbs\/link\/\d+\/?$/.test(a.pathname);
  const session = crypto.randomUUID();
  const pool = new Map();
  const idleLimit = 5 * 60 * 1000;
  const progressKey = 'bxh:reading:v1';
  const rail = 'html.bxh-scroll-reply .hb-bbs-link, html:not(.bxh-scroll-reply) .hb-bbs-link__container';
  let positions = new Map();
  try {
    positions = new Map(JSON.parse(sessionStorage.getItem(progressKey) || '[]'));
  } catch { /* 存储不可用时只在内存中保留进度。 */ }

  function remember(entry) {
    if (entry.stopRestore) return;
    const scroller = entry.view.contentDocument?.querySelector(rail);
    if (!scroller?.clientHeight || !entry.ready) return;
    positions.delete(entry.id);
    if (scroller.scrollTop > 0) positions.set(entry.id, scroller.scrollTop);
    if (positions.size > 100) positions.delete(positions.keys().next().value);
    try { sessionStorage.setItem(progressKey, JSON.stringify([...positions])); } catch {}
  }

  function restore(entry) {
    const top = positions.get(entry.id);
    if (!Number.isFinite(top) || top <= 0) return;
    const doc = entry.view.contentDocument;
    const controller = new AbortController();
    const stop = () => {
      controller.abort();
      clearTimeout(timer);
      observer.disconnect();
      entry.stopRestore = null;
    };
    const apply = () => {
      const scroller = doc.querySelector(rail);
      if (!scroller?.clientHeight) return;
      scroller.scrollTop = top;
      if (scroller.scrollTop >= top - 1) stop();
    };
    // 评论分批挂载时继续恢复，用户开始操作后立即让出滚动控制。
    const observer = new MutationObserver(apply);
    const timer = setTimeout(stop, 5000);
    entry.stopRestore = stop;
    observer.observe(doc.body, {childList:true, subtree:true});
    for (const type of ['wheel','pointerdown','keydown','touchstart']) {
      doc.addEventListener(type, stop, {capture:true, signal:controller.signal});
    }
    doc.addEventListener('load', apply, {capture:true, signal:controller.signal});
    apply();
  }

  function discard(entry) {
    clearTimeout(entry.timer);
    entry.stopRestore?.();
    entry.observer?.disconnect();
    pool.delete(entry.url);
    entry.view.remove();
    if (!dialog && !pool.size) panel.remove();
  }

  function park() {
    if (!frame) return;
    const entry = pool.get(frame.src);
    const view = frame;
    frame = null;
    const doc = view.contentDocument;
    if (!enabled() || !entry.ready || doc?.URL !== entry.url ||
        !document.querySelector('.bbs-home__content-list')) return discard(entry);
    remember(entry);
    // 切换过排序的弹窗关闭后不复用，避免下次打开仍沿用临时排序。
    if (view.dataset.bxhTemporarySort) return discard(entry);
    entry.stopRestore?.();
    view.hidden = true;
    view.style.display = 'none';
    doc.querySelectorAll('audio,video').forEach(media => media.pause());
    entry.expires = Date.now() + idleLimit;
    entry.timer = setTimeout(() => discard(entry), idleLimit);
  }

  window.addEventListener('pagehide', () => {
    if (frame) remember(pool.get(frame.src));
  });
  let dialog, current, frame, opener, scrollYBefore, closing, closeTimer;
  let listEntry;
  bxhExt.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === 'bxh-original-post') {
      respond(dialog && !closing && valid(location) ? location.href : null);
    }
  });
  const panel = document.createElement('dialog');
  panel.className = 'bxh-detail';
  panel.setAttribute('aria-label', '帖子详情');
  panel.innerHTML = `
    <div class="bxh-window">
      <button class="bxh-dismiss" aria-label="关闭帖子" title="关闭 (Esc)">×</button>
      <div class="bxh-sheet"></div>
    </div>`;
  const sheet = panel.querySelector('.bxh-sheet');
  const help = document.createElement('dialog');
  help.className = 'bxh-shortcuts';
  help.setAttribute('aria-label', '键盘快捷键');
  help.innerHTML = `
    <button type="button" aria-label="关闭帮助">×</button>
    <h2>键盘快捷键</h2>
    <p><kbd>J</kbd> / <kbd>K</kbd> 下一帖 / 上一帖</p>
    <p><kbd>↓</kbd> / <kbd>↑</kbd> 弹窗切帖</p>
    <p><kbd>←</kbd> / <kbd>→</kbd> 上一张 / 下一张</p>
    <p><kbd>R</kbd> 刷新首页推荐</p>
    <p><kbd>F</kbd> 切换沉浸模式</p>
    <p><kbd>H</kbd> 隐藏当前帖或鼠标悬停的帖子</p>
    <p><kbd>T</kbd> 回到顶部</p>
    <p><kbd>Esc</kbd> 关闭弹窗</p>
    <p><kbd>?</kbd> 显示或关闭帮助</p>
    <small>重新加载页面可恢复手动隐藏的帖子。</small>`;
  help.onclick = e => {
    if (e.target === help || e.target.closest('button')) help.close();
  };
  help.onclose = () => { if (!help.open) help.remove(); };

  function resetShortcuts() {
    help.close();
    panel.classList.remove('bxh-immersive');
    document.documentElement.classList.toggle('bxh-immersive', false);
  }

  const options = { ...BXH_DETAIL_DEFAULTS };
  // 只读列表已有的尺寸，不发请求，也不等待图片解码或视频元数据。
  function previewRatio(card) {
    const video = card.dataset.bxhType === 'video';
    const player = video && card.querySelector('video');
    if (player?.videoWidth && player.videoHeight) return player.videoWidth / player.videoHeight;
    const box = card.querySelector(video
      ? '.bbs-content__video-cover'
      : '.bbs-content__imgs-wrapper .bbs-content__image');
    const image = box?.matches('img') ? box : box?.querySelector('img');
    if (image?.naturalWidth && image.naturalHeight) return image.naturalWidth / image.naturalHeight;
    return Number(box?.style.getPropertyValue('--bxh-image-ratio')) || (video ? 16 / 9 : 1);
  }

  // 125% 缩放时每 4 个 CSS 像素正好对应 5 个物理像素。限制步长，避免罕见比例大幅改变尺寸。
  function alignPanel() {
    const scale = window.devicePixelRatio;
    let step = 1;
    for (let n = 1; n <= 10; n++) {
      if (Math.abs(n * scale - Math.round(n * scale)) < 0.001) {
        step = n;
        break;
      }
    }
    panel.style.setProperty('--bxh-pixel-step', step + 'px');
  }
  window.addEventListener('resize', () => {
    if (dialog) alignPanel();
  });

  // 外框只在打开时定一次宽，切帖和缓存恢复只更新内部内容。
  function sizePanel(card) {
    alignPanel();
    const type = card.dataset.bxhType;
    const text = type === 'text' || type === 'article';
    panel.classList.toggle('bxh-article', type === 'article');
    panel.classList.toggle('bxh-text', text);
    panel.classList.toggle('bxh-fit', !text && options.fitMedia);
    panel.style.setProperty('--ratio', text ? 1 : previewRatio(card));
  }

  function layout(entry) {
    if (!entry || frame !== entry.view) return;
    const root = frame.contentDocument?.documentElement;
    if (!root) return;
    const previous = root.querySelector(rail);
    const top = previous?.scrollTop;
    root.classList.toggle('bxh-pin-author', options.pinAuthor);
    root.classList.toggle('bxh-scroll-reply', !options.pinReply);
    root.dataset.bxhBackground = options.mediaBackground;
    const next = root.querySelector(rail);
    if (previous && next && previous !== next) {
      previous.scrollTop = 0;
      next.scrollTop = top;
    }
  }

  bxhExt.storage.sync.get(BXH_DETAIL_DEFAULTS, values => {
    Object.assign(options, values);
    if (frame) layout(pool.get(frame.src));
  });
  bxhExt.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !Object.keys(options).some(key => changes[key])) return;
    for (const key of Object.keys(options)) {
      if (changes[key]) options[key] = changes[key].newValue ?? BXH_DETAIL_DEFAULTS[key];
    }
    if (dialog && changes.fitMedia) {
      panel.classList.toggle('bxh-fit', !panel.classList.contains('bxh-text') && options.fitMedia);
    }
    if (!options.keyboardShortcuts) resetShortcuts();
    if (frame) layout(pool.get(frame.src));
  });

  function styleImage(image) {
    if (!image.naturalWidth) return;
    const box = image.closest('.header-image__item-image');
    if (!box) return;
    box.classList.toggle('bxh-long', image.naturalHeight > image.naturalWidth * 2.5);
    box.style.setProperty('--bxh-image', 'url(' + JSON.stringify(image.currentSrc || image.src) + ')');
  }

  function neighbors() {
    document.dispatchEvent(new Event('bxh-classify'));
    const items = [...document.querySelectorAll(cards)].filter(a =>
      valid(a) && (a === current || (!current.isConnected && a.href === current.href) ||
        (!opensInNewTab(a) && !a.closest('[data-bxh-blocked]')))
    );
    const i = current.isConnected ? items.indexOf(current) : items.findIndex(a => a.href === current.href);
    return i < 0 ? [] : [items[i - 1], items[i + 1]];
  }

  function step(delta) {
    if (!current) {
      document.dispatchEvent(new Event('bxh-classify'));
      const items = [...document.querySelectorAll(cards)].filter(a =>
        a.dataset.bxhType && valid(a) && !opensInNewTab(a) && !a.closest('[data-bxh-blocked]'));
      if (delta < 0) items.reverse();
      const item = items.find(a => {
        const rect = a.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < innerHeight && rect.height > 0;
      });
      if (item) open(item, 'pushState');
      return;
    }
    const item = neighbors()[delta > 0 ? 1 : 0];
    if (item && !closing) open(item, 'replaceState');
  }

  function destroy() {
    if (!dialog || !closing) return;
    clearTimeout(closeTimer);
    closeTimer = null;
    if (location.href === current.href && history.state?.bxhDetail === session) {
      history.replaceState(listEntry.state, '', listEntry.url);
    }
    park();
    panel.close();
    // 保持 dialog 挂载，移除祖先节点会销毁所有 iframe 的浏览上下文。
    if (!pool.size) panel.remove();
    document.documentElement.classList.remove('bxh-reading');
    document.documentElement.style.removeProperty('--bxh-scrollbar');
    opener?.focus({preventScroll:true});
    window.scrollTo({top:scrollYBefore, behavior:'instant'});
    dialog = current = frame = opener = null;
    closing = false;
  }

  function finishClose() {
    if (!dialog || closeTimer) return;
    help.close();
    panel.classList.remove('bxh-immersive');
    closing = true;
    panel.classList.add('bxh-closing');
    closeTimer = window.setTimeout(destroy, 300);
  }

  function close() {
    if (!dialog || closing) return;
    finishClose();
    // 直接回到列表，避免 iframe 的内部导航消耗一次后退。
    if (history.state?.bxhDetail === session) {
      if (listEntry.key && window.navigation) {
        window.navigation.traverseTo(listEntry.key).finished.catch(() => {
          if (dialog && closing && location.href === current.href) {
            history.replaceState(listEntry.state, '', listEntry.url);
          }
        });
      } else history.back();
    } else if (location.href === current.href) {
      history.replaceState(listEntry.state, '', listEntry.url);
    }
  }

  function keys(e) {
    if (!enabled() || !options.keyboardShortcuts || closing || e.defaultPrevented || e.repeat ||
        e.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey ||
        (e.shiftKey && e.key !== '?')) return;
    const key = e.key.toLowerCase();
    if (!['j','k','r','f','h','t','?','escape','arrowup','arrowdown','arrowleft','arrowright'].includes(key)) return;
    if (help.open) {
      if (key === '?' || key === 'escape') {
        e.preventDefault();
        help.close();
      }
      return;
    }
    const home = /^\/app\/bbs\/home\/?$/.test(location.pathname);
    if (!dialog && !home && !valid(location)) return;
    const doc = e.target.ownerDocument || document;
    if (doc.fullscreenElement || doc.designMode === 'on' ||
        e.composedPath().some(el => el.isContentEditable || el.matches?.(
          'textarea,input,select,video,.video-js,[role="slider"],[role="textbox"],[role="searchbox"],[role="combobox"],.link-comment__reply,.hb-bbs-link__reply-target'
        )) || doc.querySelector(':popover-open, .el-image-viewer__wrapper, .el-overlay:not([style*="display: none"]), dialog[open]:not(.bxh-detail), [role="dialog"]:not(.bxh-detail)')) return;

    if (key === '?') {
      document.body.append(help);
      help.showModal();
    } else if (key === 'escape' && dialog) {
      close();
    } else if (((home || dialog) && (key === 'j' || key === 'k')) ||
               (dialog && (key === 'arrowup' || key === 'arrowdown'))) {
      step(key === 'j' || key === 'arrowdown' ? 1 : -1);
    } else if (dialog && (key === 'arrowleft' || key === 'arrowright')) {
      const side = key === 'arrowright' ? 'right' : 'left';
      frame.contentDocument?.querySelector('.header-image__' + side + '-btn:not(.forbidden)')?.click();
    } else if (key === 'r' && home && !dialog) {
      document.dispatchEvent(new Event('bxh-refresh-feed'));
    } else if (key === 'f') {
      (dialog || document.documentElement).classList.toggle('bxh-immersive');
    } else if (key === 'h') {
      const card = current || document.querySelector(cards + ':hover') || document.activeElement?.closest(cards);
      if (!card || !valid(card)) return;
      document.dispatchEvent(new CustomEvent('bxh-hide-post', {detail:card.pathname}));
      if (dialog) {
        const [prev, next] = neighbors();
        if (next || prev) open(next || prev, 'replaceState');
        else close();
      }
    } else if (key === 't') {
      if (frame) pool.get(frame.src)?.stopRestore?.();
      const scroller = frame ? frame.contentDocument?.querySelector(rail) : window;
      scroller?.scrollTo({top:0, behavior:'instant'});
    } else return;
    e.preventDefault();
  }

  function wheel(e) {
    if (!dialog || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const doc = e.target.ownerDocument || document;
    if (doc.fullscreenElement || doc.querySelector('.el-image-viewer__wrapper, .el-overlay:not([style*="display: none"]), [role="dialog"]:not(.bxh-detail)')) return;
    const image = e.target.closest?.('.header-image__hover-container,.header-image__container,.header-image__item-image,.swiper-slide');
    if (!image) return;
    const long = doc.querySelector('.swiper-slide-active .bxh-long') || doc.querySelector('.header-image__container:not(:has(.swiper-slide-active)) .bxh-long');
    if (long && long.scrollHeight > long.clientHeight && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      long.scrollTop += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      return;
    }
    const side = e.deltaY > 0 || e.deltaX > 0 ? 'right' : 'left';
    const button = frame.contentDocument?.querySelector('.header-image__' + side + '-btn:not(.forbidden)');
    if (button) {
      e.preventDefault();
      button.click();
    }
  }

  function open(card, method) {
    if (method === 'pushState') {
      listEntry = {url:location.href, state:history.state, key:window.navigation?.currentEntry?.key};
    }
    clearTimeout(closeTimer);
    closeTimer = null;
    closing = false;
    panel.classList.remove('bxh-closing');
    if (!dialog) {
      scrollYBefore = window.scrollY;
      opener = card;
      sizePanel(card);
      dialog = panel;
      const gutter = window.innerWidth - document.documentElement.clientWidth;
      document.documentElement.style.setProperty('--bxh-scrollbar', gutter + 'px');
      document.documentElement.classList.add('bxh-reading');
      if (!panel.isConnected) document.body.append(panel);
      panel.showModal();
    }
    park();
    current = card;
    if (method) {
      const bxhPost = {
        url:card.href, type:card.dataset.bxhType, home:listEntry.url, key:listEntry.key,
        ratio:panel.style.getPropertyValue('--ratio')
      };
      history[method]({...history.state, bxhDetail:session, bxhPost}, '', card.href);
    }
    const cached = pool.get(card.href);
    if (cached && cached.view.contentDocument?.URL === card.href &&
        cached.view.isConnected && Date.now() < cached.expires) {
      clearTimeout(cached.timer);
      pool.delete(card.href);
      pool.set(card.href, cached);
      frame = cached.view;
      layout(cached);
      frame.hidden = false;
      frame.style.display = '';
      frame.contentWindow.dispatchEvent(new Event('resize'));
      restore(cached);
      return;
    }
    if (cached) discard(cached);
    while (pool.size >= 3) discard(pool.values().next().value);
    const view = document.createElement('iframe');
    const entry = {view, url:card.href, id:card.pathname.split('/').filter(Boolean).pop()};
    pool.set(entry.url, entry);
    frame = view;
    view.title = '小黑盒帖子正文和评论';
    view.allowFullscreen = true;
    // 等内嵌页面的滚动条隐藏样式安装后再显示，避免首次导航闪出原站滚动条。
    view.style.visibility = 'hidden';
    // DOM 就绪即可接管正文。load 仅作兜底，同一文档只初始化一次。
    let initialized;
    const initialize = () => {
      const doc = view.contentDocument;
      if (doc && doc === initialized) return;
      if (view !== frame) {
        if (pool.get(entry.url) === entry) discard(entry);
        return;
      }
      if (!doc?.body) return;
      initialized = doc;
      entry.observer?.disconnect();
      entry.stopRestore?.();
      entry.ready = false;
      doc.addEventListener('play', event => {
        if (frame !== view) event.target.pause?.();
      }, true);
      const style = doc.createElement('style');
      style.textContent = frameCSS;
      doc.head.append(style);
      layout(entry);
      doc.documentElement.classList.toggle('split', ['gallery', 'video'].includes(card.dataset.bxhType));
      doc.documentElement.classList.toggle('bxh-long-read', card.dataset.bxhType === 'article');
      doc.addEventListener('load', event => {
        if (event.target.tagName === 'IMG') styleImage(event.target);
      }, true);
      view.style.visibility = 'visible';
      doc.addEventListener('keydown', keys);
      doc.addEventListener('wheel', wheel, {passive:false});
      doc.addEventListener('click', e => {
        const link = e.target.closest('a[href]');
        if (link && link.origin === location.origin && link.pathname !== new URL(entry.url).pathname) {
          link.target = '_blank';
          link.rel = 'noopener';
        }
      }, true);
      const adapt = () => {
        if (frame !== view) return observer.disconnect();
        const post = doc.querySelector('.hb-bbs-image-text,.hb-bbs__video,.hb-bbs-post');
        // 空容器可能先于正文挂载，评论区和媒体下载均不参与就绪判断。
        if (!post || (!post.textContent.trim() &&
            !post.querySelector('img,video,.image-text__header-image,.bbs-video__video-container'))) return;
        observer.disconnect();
        const media = post.querySelector('.image-text__header-image,.bbs-video__video-container');
        entry.ready = true;
        doc.documentElement.classList.add('bxh-post-ready');
        media?.querySelectorAll('.header-image__item-image img').forEach(styleImage);
        doc.documentElement.classList.toggle('split', !!media);
        doc.defaultView.dispatchEvent(new Event('resize'));
        restore(entry);
      };
      const observer = new MutationObserver(adapt);
      entry.observer = observer;
      observer.observe(doc.body,{childList:true,characterData:true,subtree:true});
      adapt();
    };
    view.addEventListener('bxh-detail-dom-ready', initialize);
    view.addEventListener('load', initialize);
    view.src = card.href;
    sheet.append(view);
  }

  // Esc 由 keys 统一处理，避免浏览器在编辑评论或禁用快捷键时直接关闭 dialog。
  panel.addEventListener('cancel', e => e.preventDefault());
  panel.addEventListener('animationend', e => {
    if (e.target === panel && e.animationName === 'bxh-backdrop-out') destroy();
  });
  panel.addEventListener('click', e => {
    if (e.target === panel) close();
  }, true);
  panel.querySelector('.bxh-dismiss').onclick = close;
  document.addEventListener('keydown', keys);
  document.addEventListener('click', e => {
    if (!enabled() || dialog || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const card = e.target.closest('a');
    if (!card?.matches(cards) || !valid(card) || e.target.closest('button,[role="button"],input,video')) return;
    document.dispatchEvent(new Event('bxh-classify'));
    if (!card.dataset.bxhType) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (opensInNewTab(card)) window.open(card.href, '_blank', 'noopener');
    else open(card, 'pushState');
  }, true);

  // 刷新后推荐列表可能已变化，仍可用历史项中的类型和比例打开原帖。
  function reopen(post) {
    document.dispatchEvent(new Event('bxh-classify'));
    let item = [...document.querySelectorAll(cards)].find(a => a.href === post.url);
    if (!item?.dataset.bxhType) {
      item = document.createElement('a');
      item.href = post.url;
      item.dataset.bxhType = post.type;
    }
    open(item, 'replaceState');
    if (post.ratio) panel.style.setProperty('--ratio', post.ratio);
  }

  const initialURL = location.href;
  let pending = globalThis.bxhPendingPost;
  delete globalThis.bxhPendingPost;
  function restoreDialog() {
    if (!pending || !document.documentElement.matches('.bxh-enabled, .bxh-disabled')) return;
    const post = pending;
    pending = null;
    if (location.href !== post.home && location.href !== post.url) return;
    if (!enabled()) {
      if (location.href === post.home) location.replace(post.url);
      else location.reload();
      return;
    }
    const { bxhDetail, bxhPost, ...state } = history.state || {};
    listEntry = {url:post.home, state, key:post.key};
    reopen(post);
  }

  // 首页刷新后 session 会变化，前进时仍可识别从该首页打开的帖子。
  window.addEventListener('popstate', e => {
    pending = null;
    const post = e.state?.bxhPost;
    if (e.state?.bxhDetail && post?.url === location.href && valid(location) &&
        (e.state.bxhDetail === session || post.home === initialURL) &&
        !document.documentElement.classList.contains('bxh-disabled')) {
      e.stopImmediatePropagation();
      pending = post;
      restoreDialog();
    } else if (dialog) {
      if (/^\/app\/bbs\/home\/?$/.test(location.pathname)) e.stopImmediatePropagation();
      finishClose();
    }
  }, true);

  let article, toc;
  function syncArticle() {
    restoreDialog();
    if (!enabled() || (!dialog && !valid(location) && !/^\/app\/bbs\/home\/?$/.test(location.pathname))) {
      resetShortcuts();
    }
    if (dialog && !enabled()) close();
    if (!enabled() || !document.querySelector('.bbs-home__content-list')) {
      for (const entry of pool.values()) {
        if (entry.view !== frame) discard(entry);
      }
    }
    const post = enabled() && document.querySelector('#page-bbs-link .hb-bbs-post .post__content');
    if (post === article && toc?.isConnected) return;
    toc?.remove();
    article = post;
    if (!post) return;
    const headings = [...post.querySelectorAll('h1,h2,h3,h4,[role="heading"]')].filter(h => h.textContent.trim());
    if (!headings.length) return;
    toc = document.createElement('aside');
    toc.className = 'bxh-toc';
    toc.textContent = '文章目录';
    for (const h of headings) {
      const button = document.createElement('button');
      button.textContent = h.textContent.trim();
      button.onclick = () => h.scrollIntoView({behavior:'smooth'});
      toc.append(button);
    }
    document.body.append(toc);
  }
  let syncArticleRaf = 0;
  const scheduleSyncArticle = () => {
    if (syncArticleRaf) return;
    syncArticleRaf = requestAnimationFrame(() => {
      syncArticleRaf = 0;
      syncArticle();
    });
  };
  const watch = new MutationObserver(scheduleSyncArticle);
  watch.observe(document.body,{subtree:true,childList:true});
  watch.observe(document.documentElement,{attributes:true,attributeFilter:['class']});

  const frameCSS = `
    html.bxh-post-ready body .website-loading {display:none!important}
    html,body,#app,#app>main,#page-bbs-link,#page-bbs-link>.content,#page-bbs-link>.content>.list,.hb-bbs-link {
      margin:0!important;padding:0!important;min-width:0!important;max-width:none!important;width:100%!important;
      height:auto!important;min-height:0!important;box-sizing:border-box!important;background:var(--bxh-surface, #fff)!important;
    }
    html,body {height:100%!important;overflow:hidden!important;overscroll-behavior:contain}
    body {--rail:100%; display:block!important}
    #app,#app>main,#page-bbs-link {height:100%!important;min-height:0!important;overflow:hidden!important}
    nav.nav,.cpt-right-side,.hb-bbs-link__header .page-header__back-btn,.bbs-link__related-recommend {display:none!important}
    /* 直接贴合弹窗视口，避开原站导航占位和页面顶部偏移。 */
    #app #page-bbs-link>.content {
      position:fixed!important;inset:0!important;display:flex!important;align-items:stretch!important;
      width:100%!important;height:100%!important;max-height:none!important;overflow:hidden!important;
    }
    #page-bbs-link>.content>.list {position:relative!important;width:var(--rail)!important;height:100%!important;margin:0 0 0 auto!important;flex:0 0 var(--rail)!important;overflow:hidden!important}
    #page-bbs-link .hb-bbs-link {height:100%!important;display:flex!important;flex-direction:column!important;overflow:hidden!important}
    #page-bbs-link .hb-bbs-link__header {display:none!important}
    /* 原站单独绘制的列表边缘遮罩会盖住弹窗内的作者和评论栏。 */
    #page-bbs-link :is([data-mask="top-bg"],[data-mask="top-edge"],
                       [data-mask="bottom-bg"],[data-mask="bottom-edge"]) {display:none!important}
    #page-bbs-link>.content>.list,#page-bbs-link .hb-bbs-link {
      inset:auto!important;max-height:none!important;transform:none!important;border-radius:0!important;
    }
    #page-bbs-link .hb-bbs-link__container {
      box-sizing:border-box!important;margin:0!important;padding:16px 20px 80px!important;
      flex:1 1 0!important;min-height:0!important;height:0!important;overflow-y:auto!important;
      overscroll-behavior:contain!important;scrollbar-width:none!important;
    }
    #page-bbs-link .image-text__container {margin-top:0!important;padding:4px 0 16px!important}
    #page-bbs-link .link-section-user {position:static!important;margin-top:0!important}
    #page-bbs-link .link-section-user .link-user__info {display:flex!important;flex-direction:column;justify-content:center!important}
    #page-bbs-link .link-section-user .user-info__line-2 {display:none!important}
    #page-bbs-link .link-comment .comment__comment-header {position:relative!important;top:auto!important}
    #page-bbs-link .link-comment__comment-item:hover {
      background-color:rgba(20,25,30,.016)!important
    }
    /* The site expands the divider into a full hover overlay. */
    #page-bbs-link .link-comment__comment-item:hover:before {content:none!important}
    #page-bbs-link .link-comment__comment-item+.link-comment__comment-item:before {
      content:""!important;left:12px!important;width:calc(100% - 24px)!important;
      height:1px!important;transform:scaleY(.5)!important;background:#cbd1d8!important
    }
    #page-bbs-link .hb-bbs-link__reply-target {position:relative!important;inset:auto!important;flex:none!important;padding:8px 14px!important;background:var(--bxh-surface, white);box-shadow:0 -1px 0 var(--bxh-line, #edf0f3);box-sizing:border-box}
    #page-bbs-link .hb-bbs-link__container::-webkit-scrollbar {display:none!important;width:0!important}
    #page-bbs-link .link-comment__reply {margin:0!important}
    /* 计数和翻页箭头共用悬浮层，只让箭头随鼠标淡出。 */
    .image-text__header-image .header-image__hover-container:has(.header-image__indicator) {
      opacity:1!important
    }
    @media(hover:hover) and (pointer:fine) {
      .image-text__header-image .header-image__container:not(:hover):not(:focus-within)
      .header-image__hover-container:has(.header-image__indicator) :is(.header-image__left-btn,.header-image__right-btn) {
        opacity:0!important
      }
    }
    .bxh-pin-author #page-bbs-link .hb-bbs-link:has(.link-section-user) {
      padding-top:68px!important;box-sizing:border-box!important
    }
    .bxh-pin-author #page-bbs-link .link-section-user {
      position:fixed!important;inset:0 0 auto auto!important;width:var(--rail)!important;height:68px!important;
      display:flex!important;align-items:center!important;padding:0 20px!important;box-sizing:border-box!important;z-index:20;
      background:var(--bxh-surface,white)!important;border-bottom:1px solid var(--bxh-line,#edf0f3)
    }
    .bxh-pin-author #page-bbs-link .hb-bbs-link__container {padding-top:4px!important}
    .bxh-scroll-reply #page-bbs-link .hb-bbs-link {overflow-y:auto!important;scrollbar-width:none;overscroll-behavior:contain}
    .bxh-scroll-reply #page-bbs-link .hb-bbs-link__container {
      flex:none!important;height:auto!important;overflow:visible!important;padding-bottom:16px!important
    }
    /* 从宽图切到文字时，仅收窄内层阅读区。 */
    html:not(.split) body {--rail:min(100%,680px)}
    html.bxh-long-read:not(.split) body {--rail:min(100%,800px)}
    html:not(.split) #page-bbs-link>.content>.list {margin-inline:auto!important}
    html.bxh-pin-author:not(.split) #page-bbs-link .link-section-user {left:0!important;margin-inline:auto!important}
    @media(min-width:680px){
      .split body {--rail:clamp(360px,calc(100vw - 320px),464px);--media-bg:#111315}
      .split[data-bxh-background="theme"] body {--media-bg:var(--bxh-page,#f1f3f5)}
      .split .image-text__header-image,.split .bbs-video__video-container:not(:fullscreen) {
        position:fixed!important;inset:0 auto 0 0!important;width:calc(100% - var(--rail))!important;
        height:auto!important;max-height:none!important;box-sizing:border-box!important;
        padding:0!important;margin:0!important;background:var(--media-bg);
      }
      .split .image-text__header-image,.split .image-text__header-image .header-image__container,
      .split .image-text__header-image .header-image__item,.split .image-text__header-image .swiper-slide,
      .split .image-text__header-image .header-image__item-image,
      .split .bbs-video__video-container:not(:fullscreen),.split .bbs-video__video-box:not(:fullscreen) {
        border-radius:0!important
      }
      .split .header-image__container,.split .header-image__item,.split .header-image__item-image {
        width:100%!important;height:100%!important;max-height:none!important;background:var(--media-bg)!important
      }
      .split .header-image__container .swiper-slide {background:var(--media-bg)!important}
      .split .header-image__item-image {position:relative;overflow:hidden;isolation:isolate}
      .split .header-image__item-image img {
        width:100%!important;height:100%!important;object-fit:contain!important;position:relative
      }
      .split[data-bxh-background="blur"] .header-image__item-image:not(.bxh-long)::before {
        content:"";position:absolute;inset:-32px;background:var(--bxh-image) center/cover;
        filter:blur(24px) brightness(.55);pointer-events:none
      }
      .split .header-image__item-image.bxh-long {
        display:block!important;overflow-y:auto!important;overscroll-behavior:contain;scrollbar-width:thin
      }
      .split .header-image__item-image.bxh-long img {height:auto!important;max-height:none!important}
      .split .bbs-video__video-box video {object-fit:contain!important}
      .split .header-image-pagination {position:absolute;bottom:18px;width:100%;z-index:10}
      .split .swiper-pagination-bullet {background:white!important}
      .split .header-image__hover-container :is(.header-image__left-btn,.header-image__right-btn) {
        padding:12px!important;background:#0007!important
      }
      .split .bbs-video__video-box:not(:fullscreen) {position:absolute!important;inset:0!important;width:100%!important;height:100%!important;padding:0!important}
    }
  `;
  syncArticle();
})();

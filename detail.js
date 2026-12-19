(() => {
  const cards = '.bbs-home__content-item > a.hb-cpt__bbs-content';
  const enabled = () => document.documentElement.classList.contains('bxh-enabled');
  const valid = a => a.origin === location.origin && /^\/app\/bbs\/link\/\d+\/?$/.test(a.pathname);
  const session = crypto.randomUUID();
  const pool = new Map();
  const idleLimit = 5 * 60 * 1000;
  const progressKey = 'bxh:reading:v1';
  const rail = '.hb-bbs-link__container';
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
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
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

  function neighbors() {
    document.dispatchEvent(new Event('bxh-classify'));
    const items = [...document.querySelectorAll(cards)].filter(a => valid(a) && a.dataset.bxhType !== 'article');
    const i = items.indexOf(current);
    return i < 0 ? [] : [items[i - 1], items[i + 1]];
  }

  function step(delta) {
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
    if (!dialog || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const doc = e.target.ownerDocument || document;
    if (doc.fullscreenElement || doc.querySelector('.el-image-viewer__wrapper, .el-overlay:not([style*="display: none"]), [role="dialog"]:not(.bxh-detail)')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (!e.repeat && !e.target.isContentEditable && !e.target.closest?.('textarea,input,select,video,.video-js,[role="slider"]')) {
      if (['ArrowUp','ArrowDown'].includes(e.key)) {
        e.preventDefault();
        step(e.key === 'ArrowDown' ? 1 : -1);
      } else if (['ArrowLeft','ArrowRight'].includes(e.key)) {
        const side = e.key === 'ArrowRight' ? 'right' : 'left';
        frame.contentDocument?.querySelector('.header-image__' + side + '-btn:not(.forbidden)')?.click();
      }
    }
  }

  function wheel(e) {
    if (!dialog || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const doc = e.target.ownerDocument || document;
    if (doc.fullscreenElement || doc.querySelector('.el-image-viewer__wrapper, .el-overlay:not([style*="display: none"]), [role="dialog"]:not(.bxh-detail)')) return;
    const image = e.target.closest?.('.header-image__hover-container,.header-image__container,.header-image__item-image,.swiper-slide');
    if (!image) return;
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
      dialog = panel;
      const gutter = window.innerWidth - document.documentElement.clientWidth;
      document.documentElement.style.setProperty('--bxh-scrollbar', gutter + 'px');
      document.documentElement.classList.add('bxh-reading');
      if (!panel.isConnected) document.body.append(panel);
      panel.showModal();
    }
    park();
    current = card;
    if (method) history[method]({...history.state, bxhDetail:session}, '', card.href);
    panel.classList.toggle('bxh-text', card.dataset.bxhType === 'text');
    const cached = pool.get(card.href);
    if (cached && cached.view.contentDocument?.URL === card.href &&
        cached.view.isConnected && Date.now() < cached.expires) {
      clearTimeout(cached.timer);
      pool.delete(card.href);
      pool.set(card.href, cached);
      frame = cached.view;
      panel.classList.toggle('bxh-text', cached.text);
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
        entry.text = !media;
        panel.classList.toggle('bxh-text', entry.text);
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

  panel.addEventListener('cancel', e => { e.preventDefault(); close(); });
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
    if (card.dataset.bxhType === 'article') window.open(card.href, '_blank', 'noopener');
    else open(card, 'pushState');
  }, true);

  // 仅接管本次列表创建的历史项，防止 Vue 路由重建瀑布流。
  window.addEventListener('popstate', e => {
    if (e.state?.bxhDetail === session && enabled()) {
      const item = [...document.querySelectorAll(cards)].find(a => a.href === location.href);
      if (!item) return;
      e.stopImmediatePropagation();
      open(item);
    } else if (dialog) {
      if (/^\/app\/bbs\/home\/?$/.test(location.pathname)) e.stopImmediatePropagation();
      finishClose();
    }
  }, true);

  let article, toc;
  function syncArticle() {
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
  const watch = new MutationObserver(syncArticle);
  watch.observe(document.body,{subtree:true,childList:true});
  watch.observe(document.documentElement,{attributes:true,attributeFilter:['class']});

  const frameCSS = `
    html.bxh-post-ready body .website-loading {display:none!important}
    html,body,#app,#app>main,#page-bbs-link,#page-bbs-link>.content,#page-bbs-link>.content>.list,.hb-bbs-link {
      margin:0!important;padding:0!important;min-width:0!important;max-width:none!important;width:100%!important;
      height:auto!important;min-height:0!important;box-sizing:border-box!important;background:#fff!important;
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
    #page-bbs-link .hb-bbs-link__reply-target {position:relative!important;inset:auto!important;flex:none!important;padding:8px 14px!important;background:white;box-shadow:0 -1px 0 #edf0f3;box-sizing:border-box}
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
    @media(min-width:760px){
      .split body {--rail:clamp(360px,38vw,464px)}
      .split .image-text__header-image,.split .bbs-video__video-container:not(:fullscreen) {
        position:fixed!important;inset:0 auto 0 0!important;width:calc(100% - var(--rail))!important;
        height:100%!important;padding:0!important;margin:0!important;background:#111315;
      }
      .split .image-text__header-image,.split .image-text__header-image .header-image__container,
      .split .image-text__header-image .header-image__item,.split .image-text__header-image .swiper-slide,
      .split .image-text__header-image .header-image__item-image,
      .split .bbs-video__video-container:not(:fullscreen),.split .bbs-video__video-box:not(:fullscreen) {
        border-top-right-radius:0!important;border-bottom-right-radius:0!important
      }
      .split .header-image__container,.split .header-image__item,.split .header-image__item-image {
        width:100%!important;height:100%!important;max-height:none!important;background:#111315!important
      }
      .split .header-image__container .swiper-slide {background:#111315!important}
      .split .header-image__item-image img {object-fit:contain!important}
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

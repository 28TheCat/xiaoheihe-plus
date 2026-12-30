(() => {
  if (window.frameElement?.classList.contains('bxh-search-panel')) return;

  const defaults = {
    hideReadPosts: false, blockVideos: false, blockRootCy: false, blockReplyCy: false,
    postKeywords: [], commentKeywords: [], commentKeywordsEnabled: true,
  };
  const post = '.bbs-home__content-item';
  const link = 'a.hb-cpt__bbs-content, a.hb-cpt__bbs-list-content';
  const root = '.link-comment__comment-item';
  const reply = '.comment-children-item';
  const video = '[data-bxh-type="video"], .bbs-content__video_wrapper, .bbs-content__video-cover, .bbs-content__video-play-btn, video, source[type^="video/"]';
  const fields = '.bbs-content__title, .bbs-content__content, .content-tag-text, .bbs-new-style-bottom__rich-stack .bbs-new-style-bottom__rich-node';
  let settings = { ...defaults };
  let targets;
  // 每帖独立存储，避免多个标签页同时打开帖子时覆盖彼此的记录。
  const readPrefix = 'bxhRead:';
  const readPosts = new Map();
  const hiddenPosts = new Set();
  const blockPrefix = 'bxhBlock:';
  const blocks = new Set();
  const readLimit = 5000;
  const postId = path => /^\/app\/bbs\/link\/(\d+)\/?$/.exec(path)?.[1];
  let lastPath;

  function recordVisit() {
    if (lastPath === location.pathname) return;
    lastPath = location.pathname;
    const id = postId(lastPath);
    if (!id) return;
    markRead(id);
  }

  function markRead(id) {
    const time = Date.now();
    readPosts.set(id, time);
    bxhExt.storage.local.set({ [readPrefix + id]: time });
    if (readPosts.size > readLimit) {
      const oldest = [...readPosts].sort((a, b) => a[1] - b[1]).slice(0, readPosts.size - readLimit);
      for (const [key] of oldest) readPosts.delete(key);
      bxhExt.storage.local.remove(oldest.map(([key]) => readPrefix + key));
    }
  }

  const moreButton = post + ' .list-cotent__operation-btn';
  const nativeMenu = 'body > .hb-cpt__popover-menu';

  function positionMenu(panel) {
    if (!panel.isConnected) return;
    panel.style.top = Math.max(6, Math.min(panel.offsetTop, innerHeight - panel.offsetHeight - 6)) + 'px';
    panel.style.left = Math.max(6, Math.min(panel.offsetLeft, innerWidth - panel.offsetWidth - 6)) + 'px';
  }

  // 原站在入场动画后才响应外部点击，快速操作时等动画结束再收起。
  function closeMenu(panel) {
    const dismiss = () => {
      if (panel.isConnected) document.body.click();
    };
    dismiss();
    if (panel.isConnected) setTimeout(dismiss, 250);
  }

  function authorId(card) {
    return card?.dataset.bxhAuthorId ||
      card?.querySelector('.header__user')?.pathname?.match(/^\/app\/user\/profile\/(\d+)\/?$/)?.[1];
  }

  function extendMenu(panel, card, id, selected) {
    document.dispatchEvent(new Event('bxh-classify'));
    panel.querySelector('.bxh-post-menu')?.remove();
    const menu = document.createElement('div');
    menu.className = 'bxh-post-menu';
    panel.append(menu);

    function action(label, callback, hint = '') {
      const button = document.createElement('div');
      button.className = 'hb-cpt__popover-menu-item plain';
      button.setAttribute('role', 'button');
      button.textContent = label;
      button.title = hint;
      if (callback) {
        button.tabIndex = 0;
        button.onclick = callback;
        button.onkeydown = event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          button.click();
        };
      } else {
        button.setAttribute('aria-disabled', 'true');
      }
      menu.append(button);
    }

    const author = authorId(card);
    const name = card.dataset.bxhAuthorName || card.querySelector('.list-content__username')?.textContent.trim();
    const { bxhCommunities } = card.dataset;
    let communities = [];
    try {
      const data = JSON.parse(bxhCommunities || '[]');
      if (Array.isArray(data)) communities = data.filter(t => typeof t?.id === 'string' && t.id && typeof t.name === 'string');
    } catch { /* 页面数据暂不可用 */ }

    function block(kind, key, label) {
      closeMenu(panel);
      bxhExt.storage.local.set({ [blockPrefix + kind + ':' + key]: label });
    }
    action('不感兴趣', () => {
      const title = card.querySelector('.bbs-content__title, .bbs-content__content')?.textContent.trim();
      block('post', id, title?.slice(0, 60) || id);
    }, '仅隐藏这篇帖子');
    action('屏蔽该作者', author ? () => block('author', author, name || author) : null,
      name || author || '暂无作者信息');
    action('屏蔽该社区', communities.length ? () => {
      const select = topic => block('community', topic.id, topic.name);
      if (communities.length === 1) return select(communities[0]);
      menu.replaceChildren();
      for (const topic of communities) action(topic.name, () => select(topic));
      positionMenu(panel);
      menu.firstChild.focus({ preventScroll: true });
    } : null, communities.map(t => t.name).join('、') || '暂无社区信息');
    action('屏蔽关键词', () => {
      menu.replaceChildren();
      const input = document.createElement('input');
      input.placeholder = '输入帖子关键词';
      input.value = selected;
      input.setAttribute('aria-label', input.placeholder);
      menu.append(input);
      const submit = () => {
        const word = input.value.trim();
        if (!word) return input.focus();
        closeMenu(panel);
        bxhExt.storage.local.get({ postKeywords: [] }, ({ postKeywords }) => {
          if (postKeywords.some(w => w.trim().toLowerCase() === word.toLowerCase())) return;
          bxhExt.storage.local.set({ postKeywords: [...postKeywords, word] });
        });
      };
      input.onkeydown = event => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        submit();
      };
      action('确认屏蔽', submit);
      positionMenu(panel);
      input.focus({ preventScroll: true });
      input.select();
    });
    const read = readPosts.has(id);
    action(read ? '标记为未读' : '标记为已读', () => {
      closeMenu(panel);
      if (read) bxhExt.storage.local.remove(readPrefix + id);
      else markRead(id);
    });
    positionMenu(panel);
  }

  document.addEventListener('mousedown', event => {
    if (event.button === 0 && event.target.closest?.(moreButton) && !window.getSelection()?.isCollapsed) {
      event.preventDefault();
    }
  }, true);

  document.addEventListener('click', event => {
    const button = event.target.closest?.(moreButton);
    if (!button) return;
    const card = button.closest(link);
    const id = postId(card?.pathname);
    if (!id) return;
    const selection = window.getSelection();
    const selected = selection && card.contains(selection.anchorNode) && card.contains(selection.focusNode)
      ? selection.toString().trim() : '';

    // 原站在按钮点击后把菜单挂到 body，等它完成渲染再追加操作。
    requestAnimationFrame(() => {
      const panel = Array.from(document.querySelectorAll(nativeMenu)).at(-1);
      if (panel && card.isConnected && postId(card.pathname) === id) {
        extendMenu(panel, card, id, selected);
      }
    });
  }, true);

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    const panel = document.querySelector(nativeMenu + ':has(> .bxh-post-menu)');
    if (panel) closeMenu(panel);
  });

  const escapeRegExp = str => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keywordPatterns = { postKeywords: null, commentKeywords: null };

  function matchesText(item, selector, pattern) {
    if (!pattern) return false;
    for (const field of item.querySelectorAll(selector)) {
      const text = field.dataset.bxhTopics ?? field.textContent;
      if (text && pattern.test(text)) return true;
    }
    return false;
  }

  function filter(item) {
    let blocked;
    if (item.matches(reply)) {
      blocked = (settings.blockReplyCy && !!item.querySelector('.children-item__comment-content.cy')) ||
        (settings.commentKeywordsEnabled && matchesText(item, '.children-item__comment-content', keywordPatterns.commentKeywords));
    } else if (item.matches(root)) {
      blocked = (settings.blockRootCy && !!item.querySelector('.comment-item__content.cy')) ||
        (settings.commentKeywordsEnabled && matchesText(item, '.comment-item__content', keywordPatterns.commentKeywords));
    } else {
      // 首页隐藏外层，其他列表直接隐藏帖子链接。
      const isLink = item.matches(link);
      if (isLink && item.closest(post)) return;
      const card = isLink ? item : item.querySelector(link);
      const id = postId(card?.pathname);
      const read = readPosts.has(id);
      item.toggleAttribute('data-bxh-read', read);
      blocked = hiddenPosts.has(id) || (settings.hideReadPosts && read) ||
        blocks.has('post:' + id) || blocks.has('author:' + authorId(card)) ||
        !!card?.dataset.bxhTopicIds?.split(',').some(topic => blocks.has('community:' + topic)) ||
        (settings.blockVideos && (item.matches(video) || !!item.querySelector(video))) ||
        matchesText(item, fields + ', [data-bxh-topics]', keywordPatterns.postKeywords);
    }
    item.toggleAttribute('data-bxh-blocked', blocked);
  }

  document.addEventListener('bxh-hide-post', event => {
    const id = postId(event.detail);
    if (!id) return;
    hiddenPosts.add(id);
    document.querySelectorAll(link).forEach(card => {
      if (postId(card.pathname) === id) filter(card.closest(post) || card);
    });
  });

  const observer = new MutationObserver(records => {
    recordVisit();
    const dirty = new Set();
    for (const record of records) {
      const element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const owner = element?.closest(targets);
      if (owner) dirty.add(owner.closest(post) || owner);
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches(targets)) dirty.add(node);
        node.querySelectorAll(targets).forEach(item => dirty.add(item));
      }
    }
    dirty.forEach(filter);
  });

  function configure(values) {
    observer.disconnect();
    for (const key of Object.keys(defaults)) {
      if (key in values) settings[key] = values[key] ?? defaults[key];
    }
    for (const key of ['postKeywords', 'commentKeywords']) {
      const words = settings[key].map(word => word.trim()).filter(Boolean);
      settings[key] = words;
      keywordPatterns[key] = words.length ? new RegExp(words.map(escapeRegExp).join('|'), 'i') : null;
    }
    const checkComments = settings.commentKeywordsEnabled && settings.commentKeywords.length > 0;
    targets = post + ', ' + link;
    if (checkComments || settings.blockRootCy || settings.blockReplyCy) targets += ', ' + root + ', ' + reply;
    document.querySelectorAll(targets + ', [data-bxh-blocked]').forEach(filter);
    const attributeFilter = ['href', 'class'];
    if (blocks.size) attributeFilter.push('data-bxh-author-id', 'data-bxh-topic-ids');
    if (settings.blockVideos) attributeFilter.push('data-bxh-type', 'type');
    if (settings.postKeywords.length) attributeFilter.push('data-bxh-topics');
    observer.observe(document, {
      subtree: true, childList: true, attributeFilter,
      characterData: checkComments || settings.postKeywords.length > 0,
    });
  }

  const loadInitial = callback => {
    if (bxhExt.storage.local.getKeys) {
      bxhExt.storage.local.getKeys(keys => {
        const needed = keys.filter(key =>
          key in defaults || key.startsWith(blockPrefix) || key.startsWith(readPrefix)
        );
        if (!needed.length) return callback({});
        bxhExt.storage.local.get(needed, callback);
      });
    } else {
      bxhExt.storage.local.get(null, callback);
    }
  };

  loadInitial(values => {
    for (const [key, time] of Object.entries(values)) {
      if (key.startsWith(blockPrefix)) blocks.add(key.slice(blockPrefix.length));
      if (key.startsWith(readPrefix)) readPosts.set(key.slice(readPrefix.length), time);
    }
    recordVisit();
    window.navigation?.addEventListener('currententrychange', recordVisit);
    configure(values);
  });
  bxhExt.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const changed = new Set();
    let blocksChanged = false;
    for (const [key, change] of Object.entries(changes)) {
      if (key.startsWith(blockPrefix)) {
        const rule = key.slice(blockPrefix.length);
        if (change.newValue == null) blocks.delete(rule);
        else blocks.add(rule);
        blocksChanged = true;
      }
      if (!key.startsWith(readPrefix)) continue;
      const id = key.slice(readPrefix.length);
      if (change.newValue == null) readPosts.delete(id);
      else readPosts.set(id, change.newValue);
      changed.add(id);
    }
    if (changed.size) {
      document.querySelectorAll(link).forEach(card => {
        if (changed.has(postId(card.pathname))) filter(card.closest(post) || card);
      });
    }
    const patch = {};
    for (const key of Object.keys(defaults)) {
      if (changes[key]) patch[key] = changes[key].newValue ?? defaults[key];
    }
    if (blocksChanged || Object.keys(patch).length) configure(patch);
  });
})();

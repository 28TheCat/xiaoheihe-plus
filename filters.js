(() => {
  const defaults = {
    blockVideos: false, blockRootCy: false, blockReplyCy: false,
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

  function matchesText(item, selector, words) {
    if (!words.length) return false;
    for (const field of item.querySelectorAll(selector)) {
      const text = (field.dataset.bxhTopics ?? field.textContent).toLowerCase();
      if (words.some(word => text.includes(word))) return true;
    }
    return false;
  }

  function filter(item) {
    let blocked;
    if (item.matches(reply)) {
      blocked = (settings.blockReplyCy && !!item.querySelector('.children-item__comment-content.cy')) ||
        (settings.commentKeywordsEnabled && matchesText(item, '.children-item__comment-content', settings.commentKeywords));
    } else if (item.matches(root)) {
      blocked = (settings.blockRootCy && !!item.querySelector('.comment-item__content.cy')) ||
        (settings.commentKeywordsEnabled && matchesText(item, '.comment-item__content', settings.commentKeywords));
    } else {
      // 首页隐藏外层，其他列表直接隐藏帖子链接。
      if (item.matches(link) && item.closest(post)) return;
      blocked = (settings.blockVideos && (item.matches(video) || !!item.querySelector(video))) ||
        matchesText(item, fields + ', [data-bxh-topics]', settings.postKeywords);
    }
    item.toggleAttribute('data-bxh-blocked', blocked);
  }

  const observer = new MutationObserver(records => {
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
    settings = { ...settings, ...values };
    for (const key of ['postKeywords', 'commentKeywords']) {
      settings[key] = settings[key].map(word => word.trim().toLowerCase()).filter(Boolean);
    }
    targets = [
      settings.blockVideos || settings.postKeywords.length ? post + ', ' + link : '',
      (settings.commentKeywordsEnabled && settings.commentKeywords.length) || settings.blockRootCy || settings.blockReplyCy ? root + ', ' + reply : '',
    ].filter(Boolean).join(', ');
    if (!targets) {
      document.querySelectorAll('[data-bxh-blocked]').forEach(item => item.removeAttribute('data-bxh-blocked'));
      return;
    }
    document.querySelectorAll(targets + ', [data-bxh-blocked]').forEach(filter);
    observer.observe(document, {
      subtree: true, childList: true, characterData: true,
      attributeFilter: ['data-bxh-type', 'data-bxh-topics', 'type', 'class'],
    });
  }

  chrome.storage.local.get(defaults, configure);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const patch = {};
    for (const key of Object.keys(defaults)) {
      if (changes[key]) patch[key] = changes[key].newValue ?? defaults[key];
    }
    if (Object.keys(patch).length) configure(patch);
  });
})();

// 在页面主环境中调用原站 Vue Query，沿用登录会话和原生分页逻辑。
(() => {
  const queryKey = ['bbsCommunityFeeds'];
  let busy = false;
  let messageTimer;

  const visibleTimes = new Set();
  let timeTimer;
  function updateTime(el) {
    const date = new Date(Number(el.dataset.published));
    const now = new Date();
    let text;
    if (date.toDateString() === now.toDateString()) {
      const minutes = Math.floor((now - date) / 60000);
      text = minutes < 1 ? '刚刚'
        : minutes < 60 ? minutes + '分钟前'
        : Math.floor(minutes / 60) + '小时前';
    } else {
      const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      text = date.toDateString() === yesterday.toDateString()
        ? '昨天 ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        : date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric',
            ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
    }
    if (el.textContent !== text) el.textContent = text;
  }

  function syncClock() {
    if (document.hidden || !visibleTimes.size) {
      clearInterval(timeTimer);
      timeTimer = null;
    } else if (!timeTimer) {
      timeTimer = setInterval(() => visibleTimes.forEach(updateTime), 60000);
    }
  }
  const timeObserver = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting && target.isConnected) {
        visibleTimes.add(target);
        updateTime(target);
      } else {
        visibleTimes.delete(target);
        if (!target.isConnected) timeObserver.unobserve(target);
      }
    }
    syncClock();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) visibleTimes.forEach(updateTime);
    syncClock();
  });

  function showPublishTime(card, seconds) {
    const spacer = card.querySelector('.bbs-new-style-bottom__spacer');
    if (!spacer) return;
    let el = spacer.querySelector('.bxh-publish-time');
    const ms = Number(seconds) * 1000;
    if (!Number.isFinite(ms) || ms <= 0 || ms > Date.now() + 60000) {
      el?.remove();
      return;
    }
    if (el?.dataset.published === String(ms)) return;
    if (!el) {
      el = document.createElement('time');
      el.className = 'bxh-publish-time';
      spacer.append(el);
      timeObserver.observe(el);
    }
    const date = new Date(ms);
    el.dataset.published = String(ms);
    el.dateTime = date.toISOString();
    el.title = date.toLocaleString('zh-CN', { hour12: false });
    updateTime(el);
  }

  // 索引跟随 Vue Query 的数据快照释放，不复制原帖或另发请求。
  const indexes = new WeakMap();
  function indexFeed(data) {
    if (!data?.pages) return;
    if (indexes.has(data)) return indexes.get(data);
    const posts = new Map();
    for (const page of data.pages) {
      for (const post of page.links || []) {
        if (post?.linkid == null) continue;
        const topics = Array.isArray(post.topics) ? post.topics : [];
        const names = new Set();
        for (const group of [topics, post.hashtags, post.act_hashtags]) {
          if (!Array.isArray(group)) continue;
          for (const tag of group) {
            if (typeof tag?.name === 'string' && tag.name.trim()) names.add(tag.name.trim());
          }
        }
        posts.set(String(post.linkid), {
          post,
          type: Number(post.has_video) ? 'video' : [26, 27, 28].includes(Number(post.link_tag))
            ? (post.imgs?.length ? 'gallery' : 'text') : 'article',
          names: [...names].join('\n'),
          ids: topics.map(t => t?.topic_id).filter(id => id != null).join(','),
          communities: JSON.stringify(topics.filter(t => t?.topic_id != null)
            .map(t => ({ id: String(t.topic_id), name: t.name || String(t.topic_id) }))),
        });
      }
    }
    indexes.set(data, posts);
    return posts;
  }

  function setField(card, key, value) {
    if (!value) {
      if (card.hasAttribute(key)) card.removeAttribute(key);
    } else if (card.getAttribute(key) !== value) card.setAttribute(key, value);
  }

  let cache, unsubscribe;
  const matched = new WeakMap();
  function classifyCards() {
    const client = document.querySelector('#app')?.__vue_app__?._context?.provides?.VUE_QUERY_CLIENT;
    const nextCache = client?.getQueryCache?.();
    if (cache !== nextCache) {
      unsubscribe?.();
      cache = nextCache;
      unsubscribe = cache?.subscribe?.(({ type, query, action }) => {
        if (query.queryKey.length !== 1 || query.queryKey[0] !== queryKey[0]) return;
        if (type === 'removed' || (type === 'updated' && action?.type === 'success')) {
          queueMicrotask(classifyCards);
        }
      });
    }
    const posts = indexFeed(client?.getQueryData(queryKey));
    const snapshot = posts ?? null;
    for (const card of document.querySelectorAll('.bbs-home__content-item > a.hb-cpt__bbs-content')) {
      const id = card.pathname.split('/').filter(Boolean).pop();
      const prev = matched.get(card);
      if (prev?.snapshot === snapshot && prev.id === id) continue;
      matched.set(card, { snapshot, id });
      const entry = posts?.get(id);
      setField(card, 'data-bxh-type', entry?.type);
      setField(card, 'data-bxh-topics', entry?.names);
      setField(card, 'data-bxh-topic-ids', entry?.ids);
      setField(card, 'data-bxh-communities', entry?.communities);
      const author = entry?.post.user;
      setField(card, 'data-bxh-author-id', String(entry?.post.userid ?? author?.userid ?? ''));
      setField(card, 'data-bxh-author-name', author?.username || author?.nickname);
      showPublishTime(card, entry?.post.create_at);
      const rich = card.querySelector('.bbs-new-style-bottom__rich');
      if (rich && (!rich.hasAttribute('title') || rich.hasAttribute('data-bxh-tooltip'))) {
        setField(rich, 'title', entry?.names);
        rich.toggleAttribute('data-bxh-tooltip', !!entry?.names);
      }
    }
  }
  document.addEventListener('bxh-classify', classifyCards);
  classifyCards();

  async function refreshFeed() {
    const nav = document.querySelector('.bxh-floating');
    if (!nav) return;
    const button = nav.querySelector('.bxh-refresh');
    const status = nav.querySelector('.bxh-refresh-status');
    const list = document.querySelector('.bbs-home__content-list');
    if (!button || !status || !list || busy) return;

    busy = true;
    button.disabled = true;
    clearTimeout(messageTimer);
    status.textContent = '';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const client = document.querySelector('#app').__vue_app__._context.provides.VUE_QUERY_CLIENT;
      const filter = { queryKey, exact: true };
      const query = client.getQueryCache().find(filter);
      // 先取首批数据，失败时不清空用户正在浏览的帖子。
      const page = await query.options.queryFn({
        client, queryKey, pageParam: 0, direction: 'forward', signal: controller.signal,
      });
      if (!page?.links?.some(link => link.content_type !== 18)) throw new Error('Empty feed');
      if (!list.isConnected || !nav.isConnected || !query.isActive()) return;
      // 防止旧列表正在加载的下一页覆盖新结果。
      await client.cancelQueries(filter);
      if (!list.isConnected || !nav.isConnected || !query.isActive()) return;
      client.setQueryData(queryKey, { pages: [page], pageParams: [0] });
      window.scrollTo({ top: 0, behavior: 'instant' });
      status.textContent = '帖子已刷新';
    } catch {
      if (list.isConnected) status.textContent = '刷新失败，请重试';
    } finally {
      clearTimeout(timeout);
      button.disabled = false;
      busy = false;
      messageTimer = setTimeout(() => { status.textContent = ''; }, 2000);
    }
  }

  document.addEventListener('click', event => {
    if (!event.isTrusted || event.button !== 0 || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.altKey || !/^\/app\/bbs\/home\/?$/.test(location.pathname)) return;
    const trigger = event.target.closest?.('.bxh-topbar-brand, .bxh-refresh, a.nav-icon');
    if (!document.querySelector('.bxh-topbar') || !trigger) return;
    event.preventDefault();
    // 拖动结束后浏览器仍会派发 click。
    if (event.detail && trigger.dataset.dragged) return;
    refreshFeed();
  }, true);

  document.addEventListener('bxh-refresh-feed', refreshFeed);
})();

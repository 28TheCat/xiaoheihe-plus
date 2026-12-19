// 在页面主环境中调用原站 Vue Query，沿用登录会话和原生分页逻辑。
(() => {
  const queryKey = ['bbsCommunityFeeds'];
  let busy = false;
  let messageTimer;

  // 列表链接不区分文章和图文。只把当前卡片的展示类型交给隔离环境。
  function classifyCards() {
    const client = document.querySelector('#app')?.__vue_app__?._context.provides.VUE_QUERY_CLIENT;
    const pages = client?.getQueryData(queryKey)?.pages || [];
    const types = new Map();
    for (const page of pages) {
      for (const post of page.links || []) {
        const imageText = [26, 27, 28].includes(Number(post.link_tag));
        const type = Number(post.has_video) ? 'video' : imageText
          ? (post.imgs?.length ? 'gallery' : 'text') : 'article';
        types.set(String(post.linkid), type);
      }
    }
    for (const card of document.querySelectorAll('.bbs-home__content-item > a.hb-cpt__bbs-content')) {
      const id = card.pathname.split('/').filter(Boolean).pop();
      const type = types.get(id) || '';
      if (card.dataset.bxhType !== type) card.dataset.bxhType = type;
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

  document.addEventListener('keydown', event => {
    if (!event.isTrusted || event.key.toLowerCase() !== 'r' || event.repeat || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.altKey || event.isComposing ||
        !/^\/app\/bbs\/home\/?$/.test(location.pathname) ||
        !document.querySelector('.bxh-topbar')) return;
    const target = event.target;
    if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '')) return;
    event.preventDefault();
    refreshFeed();
  }, true);
})();

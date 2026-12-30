(() => {
  const host = window.frameElement;
  if (host?.matches('dialog.bxh-detail .bxh-sheet > iframe')) {
    // body 出现后就交给弹窗观察正文，不等 defer 脚本和 DOMContentLoaded。
    const bodyObserver = new MutationObserver(() => {
      if (!document.body) return;
      bodyObserver.disconnect();
      host.dispatchEvent(new Event('bxh-detail-dom-ready'));
    });
    if (document.body) host.dispatchEvent(new Event('bxh-detail-dom-ready'));
    else bodyObserver.observe(document.documentElement, {childList:true});
  }
  // 插件内嵌页不加载 content.css，需在首次绘制前单独设置底色。
  if (window.frameElement?.matches('dialog.bxh-detail .bxh-sheet > iframe, iframe.bxh-search-panel')) {
    const style = document.createElement('style');
    style.textContent = `
      html body .website-loading { background-color: var(--bxh-surface, #fff) !important; }
    `;
    document.documentElement.append(style);
  }

  const postId = () => location.pathname.match(/^\/app\/bbs\/link\/(\d+)\/?$/)?.[1];
  const states = new Map();
  let displayed;

  // 仅在切换排序触发的这次重载中传递选项，读取后立即从历史记录移除。
  const pending = history.state?.bxhPendingSort;
  if (pending) {
    const { bxhPendingSort, ...rest } = history.state;
    history.replaceState(rest, '');
  }
  let returnToComments = !!pending && pending.id === postId();

  function receiveOptions(state, data) {
    const options = data?.result?.sort_filter;
    if (!Array.isArray(options) || !options.length || state.options.size) return;
    for (const item of options) {
      if (typeof item?.key !== 'string' && typeof item?.key !== 'number') continue;
      const key = String(item.key);
      state.options.set(key, String(item.text || item.name || item.label || key || '默认'));
    }
    if (!state.options.size) return;
    if (!state.options.has(state.mode)) {
      state.saved = null;
      state.mode = state.options.keys().next().value;
    }
    ensureControls();
  }

  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    if (String(method).toUpperCase() === 'GET' && String(url).includes('/bbs/app/link/tree')) {
      const request = new URL(url, document.baseURI);
      const id = request.searchParams.get('link_id');
      if (request.origin === 'https://api.xiaoheihe.cn' &&
          /^\/bbs\/app\/link\/tree\/?$/.test(request.pathname) && /^\d+$/.test(id)) {
        if (!states.has(id)) {
          const saved = pending?.id === id ? pending.mode : null;
          states.set(id, { id, saved, mode: saved ?? request.searchParams.get('sort_filter'), options: new Map() });
        }
        const state = states.get(id);
        if (state.saved !== null) {
          request.searchParams.set('sort_filter', state.saved);
          url = request.href;
        }
        const result = open.call(this, method, url, ...rest);
        this.addEventListener('loadend', () => {
          if (this.status !== 200 || state.options.size) return;
          let data;
          try {
            data = this.responseType === 'json' ? this.response : JSON.parse(this.responseText);
          } catch { return; }
          receiveOptions(state, data);
        }, { once: true });
        return result;
      }
    }
    return open.call(this, method, url, ...rest);
  };

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'bxh-comment-sort';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.innerHTML = `
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"
         stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M4 2v12m-3-3 3 3 3-3M8 3h7M8 7h5M9 11h2"/>
    </svg><span></span>`;

  const menu = document.createElement('dialog');
  menu.className = 'bxh-sort-menu';
  menu.setAttribute('aria-label', '评论排序');
  const error = document.createElement('div');
  error.setAttribute('role', 'alert');

  function renderOptions(state) {
    menu.replaceChildren();
    for (const [mode, label] of state.options) {
      const option = document.createElement('button');
      option.type = 'button';
      option.dataset.mode = mode;
      option.textContent = label;
      option.setAttribute('aria-pressed', String(mode === state.mode));
      menu.append(option);
    }
    error.textContent = '';
    menu.append(error);
    const label = state.options.get(state.mode);
    trigger.querySelector('span').textContent = label;
    trigger.setAttribute('aria-label', '评论排序，当前为' + label);
  }

  function positionMenu() {
    if (!menu.open) return;
    const rect = trigger.getBoundingClientRect();
    const {offsetWidth: width, offsetHeight: height} = menu;
    const top = rect.bottom + height + 14 <= innerHeight ? rect.bottom + 6 : rect.top - height - 6;
    menu.style.left = Math.max(8, Math.min(rect.right - width, innerWidth - width - 8)) + 'px';
    menu.style.top = Math.max(8, top) + 'px';
  }

  trigger.onclick = () => {
    if (!menu.isConnected) document.body.append(menu);
    menu.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    positionMenu();
    menu.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    window.addEventListener('resize', positionMenu);
    document.addEventListener('scroll', positionMenu, true);
  };
  menu.onclose = () => {
    trigger.setAttribute('aria-expanded', 'false');
    window.removeEventListener('resize', positionMenu);
    document.removeEventListener('scroll', positionMenu, true);
  };
  menu.onkeydown = event => {
    // 避免详情弹窗的方向键和 Esc 同时切换或关闭帖子。
    event.stopPropagation();
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const options = [...menu.querySelectorAll('[data-mode]')];
    const step = event.key === 'ArrowDown' ? 1 : -1;
    options[(options.indexOf(document.activeElement) + step + options.length) % options.length].focus();
  };
  menu.onclick = event => {
    const button = event.target.closest('button');
    if (!button) {
      const r = menu.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right ||
          event.clientY < r.top || event.clientY > r.bottom) menu.close();
      return;
    }
    const mode = button.dataset.mode;
    if (!displayed.options.has(mode)) return;
    if (mode === displayed.mode) return menu.close();
    try {
      history.replaceState({ ...history.state, bxhPendingSort: { id: displayed.id, mode } }, '');
    } catch {
      error.textContent = '暂时无法切换排序，请重试';
      return;
    }
    if (host) host.dataset.bxhTemporarySort = '1';
    menu.close();
    // 让站点清空旧游标并重新请求第一页；弹窗内只刷新当前 iframe。
    location.reload();
  };

  function ensureControls() {
    const state = states.get(postId());
    const header = document.querySelector('.link-comment .comment__comment-header');
    if (menu.open && (!header || state !== displayed)) menu.close();
    if (!header || !state?.options.size) {
      trigger.remove();
      displayed = null;
      return;
    }
    if (displayed !== state) {
      displayed = state;
      renderOptions(state);
    }
    if (trigger.parentElement !== header) header.append(trigger);
    if (returnToComments) {
      returnToComments = false;
      requestAnimationFrame(() => header.scrollIntoView({block:'start'}));
    }
  }

  const commentObserver = new MutationObserver(() => ensureControls());
  const startCommentControls = () => {
    if (!document.body) return;
    commentObserver.observe(document.body, { childList: true, subtree: true });
    ensureControls();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startCommentControls, { once: true });
  else startCommentControls();
})();

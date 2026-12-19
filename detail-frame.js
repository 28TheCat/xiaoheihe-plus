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
      html body .website-loading { background-color: #fff !important; }
    `;
    document.documentElement.append(style);
  }

  // The detail page has already fetched its comment JSON with the site's
  // authenticated client. Sort those rendered root comments locally so the
  // site's reply, like and report handlers remain attached to each item.
  const modes = [
    ['default', '默认'],
    ['latest', '最新'],
    ['author', '作者优先'],
  ];
  let activeMode = 'default';
  let list;
  let originalOrder = new WeakMap();
  let sequence = 0;

  function rootComments(container) {
    return [...container.children].filter(el => el.matches('.link-comment__comment-item'));
  }

  function vueComment(el) {
    // Vue wraps the comment component in an operation-menu component. Walk
    // the component ancestry to reuse its already-loaded JSON props.
    let component = el.__vueParentComponent;
    while (component) {
      const value = component.props?.comments;
      if (Array.isArray(value) && value[0]) return value[0];
      component = component.parent;
    }
    return null;
  }

  function authorId() {
    const profile = document.querySelector('.link-section-user a[href*="/user/"]');
    return profile?.getAttribute('href')?.match(/\/user\/(\d+)/)?.[1] || '';
  }

  function order(container) {
    if (list !== container) {
      list = container;
      originalOrder = new WeakMap();
      sequence = 0;
    }
    const items = rootComments(container);
    for (const item of items) {
      if (!originalOrder.has(item)) originalOrder.set(item, sequence++);
    }
    const author = authorId();
    const ordered = [...items].sort((a, b) => {
      const ca = vueComment(a), cb = vueComment(b);
      if (activeMode === 'author') {
        const ownA = ca?.is_link_owner === true || ca?.is_link_owner === 1 || ca?.is_link_owner === '1';
        const ownB = cb?.is_link_owner === true || cb?.is_link_owner === 1 || cb?.is_link_owner === '1';
        const userA = String(ca?.user?.userid ?? ca?.user?.user_id ?? '');
        const userB = String(cb?.user?.userid ?? cb?.user?.user_id ?? '');
        const priorityA = ownA || (!!author && userA === author);
        const priorityB = ownB || (!!author && userB === author);
        if (priorityA !== priorityB) return priorityA ? -1 : 1;
      }
      if (activeMode === 'latest') {
        const timeA = Number(ca?.create_at ?? ca?.create_time ?? 0);
        const timeB = Number(cb?.create_at ?? cb?.create_time ?? 0);
        if (timeA !== timeB) return timeB - timeA;
      }
      return originalOrder.get(a) - originalOrder.get(b);
    });
    if (ordered.some((item, index) => items[index] !== item)) ordered.forEach(item => container.append(item));
  }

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
  menu.innerHTML = modes.map(([mode, label]) =>
    `<button type="button" data-mode="${mode}">${label}</button>`).join('');

  function updateSelection() {
    for (const option of menu.querySelectorAll('[data-mode]')) {
      const selected = option.dataset.mode === activeMode;
      option.setAttribute('aria-pressed', String(selected));
      if (selected) {
        trigger.querySelector('span').textContent = option.textContent;
        trigger.setAttribute('aria-label', '评论排序，当前为' + option.textContent);
      }
    }
  }
  updateSelection();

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
    if (button.dataset.mode) {
      activeMode = button.dataset.mode;
      updateSelection();
      order(list);
    }
    menu.close();
  };

  function ensureControls() {
    const header = document.querySelector('.link-comment .comment__comment-header');
    const container = document.querySelector('.link-comment .link-comment__list');
    if (menu.open && (!header || !container || container !== list)) menu.close();
    if (!header || !container) return;
    if (trigger.parentElement !== header) header.append(trigger);
    order(container);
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

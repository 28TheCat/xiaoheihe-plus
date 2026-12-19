(() => {
  const base = 'https://www.xiaoheihe.cn';
  const converted = new WeakMap();
  const candidates = 'a[data-user-id], a[href*="heybox" i], a[href*="open_inapp" i]';
  const validId = value => (typeof value === 'string' || Number.isSafeInteger(value)) &&
    /^[1-9]\d*$/.test(value);

  function webPath(data) {
    if (!data || typeof data !== 'object') return;
    if (data.protocol_type === 'openGameDetail') {
      const type = data.game_type || 'pc';
      if (validId(data.app_id) && typeof type === 'string' && /^[a-z0-9_-]+$/i.test(type)) {
        return '/app/topic/game/' + type + '/' + data.app_id;
      }
      return;
    }
    const post = data.link?.linkid ?? data.linkid;
    if (validId(post)) return '/app/bbs/link/' + post;
    if (/^openUser(?:Profile|Detail|Info|Home)?$/i.test(data.protocol_type)) {
      const user = data.user_id ?? data.userid ?? data.user?.userid;
      if (validId(user)) return '/app/user/profile/' + user;
    }
  }

  function parseLink(raw) {
    let value = raw.trim();
    if (!/^heybox(?::|%)/i.test(value)) {
      if (!value.includes('open_inapp')) return;
      const url = new URL(value, location.href);
      if (!/^https?:$/.test(url.protocol) || !/(^|\.)xiaoheihe\.cn$/i.test(url.hostname) ||
          !/\/open_inapp\/?$/.test(url.pathname)) return;
      value = value.slice(value.indexOf('#') + 1);
    }
    // 有些链接只编码 JSON，有些连协议一起编码。先尝试解析，避免误解码正文中的百分号。
    for (let depth = 0; depth <= 2; depth++) {
      if (/^heybox:\/\//i.test(value)) {
        const payload = value.slice(9);
        if (payload.trimStart().startsWith('{')) return webPath(JSON.parse(payload));
      }
      if (!value.includes('%') || depth === 2) break;
      value = decodeURIComponent(value);
    }
  }

  function convert(link) {
    const raw = link.getAttribute('href') || '';
    const previous = converted.get(link);
    const user = link.getAttribute('data-user-id');
    if (previous && previous.href === raw && previous.user === user) return true;
    converted.delete(link);
    let path;
    try { path = parseLink(raw); } catch { return false; }
    if (!path && validId(user) && (!raw || raw.startsWith('#') || /^javascript:/i.test(raw) ||
        /^heybox:\/\//i.test(raw) || previous?.href === raw)) {
      path = '/app/user/profile/' + user;
    }
    if (!path) return false;
    const href = base + path;
    converted.set(link, { href, user });
    link.href = href;
    if (window !== window.top) link.target = '_blank';
    if (link.target === '_blank') link.relList.add('noopener');
    return true;
  }

  function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(candidates)) convert(node);
    node.querySelectorAll(candidates).forEach(convert);
  }
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') record.addedNodes.forEach(scan);
      else if (record.target.matches('a')) convert(record.target);
    }
  }).observe(document, { subtree: true, childList: true, attributeFilter: ['href', 'data-user-id'] });
  if (document.documentElement) scan(document.documentElement);

  // 阻止原站再次唤起 App，保留浏览器默认的链接跳转、修饰键和中键行为。
  function followWebLink(event) {
    const link = event.target.closest?.('a');
    if (link && convert(link)) event.stopPropagation();
  }
  window.addEventListener('click', followWebLink, true);
  window.addEventListener('auxclick', followWebLink, true);
})();

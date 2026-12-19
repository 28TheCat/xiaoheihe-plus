(() => {
  const COMMUNITY_HOME = 'https://www.xiaoheihe.cn/app/bbs/home';
  const TARGET_HOST = 'www.xiaoheihe.cn';

  const ALLOWED_PREFIXES = [
    '/app/bbs/',
    '/app/bbs',
    '/app/search/',
    '/app/search',
    '/app/user/',
    '/app/topic/game/',
    '/app/user',
    '/app/login',
    '/login',
    '/oauth',
    '/passport',
  ];

  const DEFAULT_SETTINGS = {
    enabled: true,
    redirectToCommunity: true,
  };

  let settings = { ...DEFAULT_SETTINGS };

  function isXiaoheiheHost(hostname) {
    return hostname === 'xiaoheihe.cn' || hostname.endsWith('.xiaoheihe.cn');
  }

  function isAllowedCommunityPath(pathname) {
    if (!pathname) return false;
    return ALLOWED_PREFIXES.some((prefix) =>
      prefix.endsWith('/')
        ? pathname.startsWith(prefix)
        : pathname === prefix || pathname.startsWith(`${prefix}/`)
    );
  }

  function getRedirectTarget(urlObj) {
    const { hostname, pathname, search, hash } = urlObj;
    if (!isXiaoheiheHost(hostname)) return null;

    const allowedPath = isAllowedCommunityPath(pathname);

    // 主域或子域名统一收敛到 www.xiaoheihe.cn
    if (hostname !== TARGET_HOST) {
      if (hostname === 'xiaoheihe.cn' && allowedPath) {
        return `https://${TARGET_HOST}${pathname}${search}${hash}`;
      }
      return COMMUNITY_HOME;
    }

    // www.xiaoheihe.cn 下的非社区路径跳转到社区首页
    if (!allowedPath) {
      return COMMUNITY_HOME;
    }

    return null;
  }

  function enforceCurrentUrl() {
    if (!settings.enabled || !settings.redirectToCommunity) return;
    try {
      const current = new URL(window.location.href);
      const target = getRedirectTarget(current);
      if (target && target !== window.location.href) {
        window.location.replace(target);
      }
    } catch (_) {
      // 忽略异常 URL
    }
  }

  function handleLinkAndNavClicks(e) {
    if (!settings.enabled || !settings.redirectToCommunity) return;
    const targetEl = e.target;
    if (!(targetEl instanceof Element)) return;

    // 1. 顶部 Logo（默认 href="/"）：跳转到社区首页
    const navLogo = targetEl.closest('a.nav-icon');
    if (navLogo) {
      if (/^\/app\/bbs\/home\/?$/.test(location.pathname) && document.querySelector('.bxh-topbar')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (window.location.href !== COMMUNITY_HOME) {
        window.location.href = COMMUNITY_HOME;
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    // 2. 其他非社区入口按钮（如右侧栏或导航的加速器/语音/工坊等）
    const appLinkItem = targetEl.closest('.app-link-item');
    if (appLinkItem) {
      e.preventDefault();
      e.stopPropagation();
      window.location.href = COMMUNITY_HOME;
      return;
    }

    const navLinkBtn = targetEl.closest('button.nav-link');
    if (navLinkBtn) {
      const text = (navLinkBtn.textContent || '').trim();
      if (text !== '社区') {
        e.preventDefault();
        e.stopPropagation();
        window.location.href = COMMUNITY_HOME;
      }
      return;
    }

    // 3. 站内 <a> 链接：指向非社区路径或子域名时跳转社区首页
    const anchor = targetEl.closest('a[href]');
    if (!anchor) return;

    const rawHref = anchor.getAttribute('href');
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) return;

    try {
      const parsed = new URL(rawHref, window.location.href);
      if (!isXiaoheiheHost(parsed.hostname)) return;

      const redirectTarget = getRedirectTarget(parsed);
      if (redirectTarget) {
        e.preventDefault();
        e.stopPropagation();
        window.location.href = redirectTarget;
      }
    } catch (_) {
      // 忽略无效链接
    }
  }

  function startUrlWatcher() {
    let lastHref = window.location.href;
    const checkUrlChange = () => {
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        enforceCurrentUrl();
      }
    };

    window.addEventListener('popstate', checkUrlChange);
    window.addEventListener('hashchange', checkUrlChange);

    // 定时轻量兜底检测 SPA pushState 路由切换
    setInterval(checkUrlChange, 300);
  }

  chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
    settings = { ...DEFAULT_SETTINGS, ...items };
    enforceCurrentUrl();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    if (changes.enabled) settings.enabled = changes.enabled.newValue;
    if (changes.redirectToCommunity) {
      settings.redirectToCommunity = changes.redirectToCommunity.newValue;
    }
    enforceCurrentUrl();
  });

  document.addEventListener('click', handleLinkAndNavClicks, true);
  startUrlWatcher();
})();

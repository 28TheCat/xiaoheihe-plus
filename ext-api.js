(() => {
  if (globalThis.bxhExt) return;
  const chromeApi = globalThis.chrome;
  const browserApi = globalThis.browser;
  globalThis.bxhExt = {
    // 回调风格 API：Chrome 与 Firefox 均支持 chrome.* 回调
    storage: chromeApi?.storage ?? browserApi?.storage,
    runtime: chromeApi?.runtime ?? browserApi?.runtime,
    // Promise 风格 API：Firefox 优先使用 browser.*
    asyncStorage: browserApi?.storage ?? chromeApi?.storage,
    tabs: browserApi?.tabs ?? chromeApi?.tabs,
  };
})();

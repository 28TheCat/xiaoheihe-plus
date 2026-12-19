(() => {
  const removed = new WeakSet();
  const gestures = new WeakMap();
  const player = '.video-js, .bbs-video__video-container, .hb-bbs__video, .bbs-content__video_wrapper, .xgplayer';
  const events = ['pointerdown', 'click', 'keydown'];
  let enabled = false;

  function markGesture(event) {
    if (!event.isTrusted || (event.type === 'keydown' && ![' ', 'Enter', 'k', 'K'].includes(event.key))) return;
    const target = event.target.closest?.(player + ', video');
    if (target) gestures.set(target, performance.now());
  }

  function guard(event) {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement)) return;
    const container = video.closest(player);
    const last = Math.max(gestures.get(video) ?? -Infinity, gestures.get(container) ?? -Infinity);
    if (performance.now() - last > 1200) video.pause();
  }

  function stripAutoplay(video) {
    if (!video.autoplay) return;
    removed.add(video);
    video.autoplay = false;
  }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.target.matches('video')) stripAutoplay(record.target);
        continue;
      }
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches('video')) stripAutoplay(node);
        node.querySelectorAll('video[autoplay]').forEach(stripAutoplay);
      }
    }
  });

  function setEnabled(value) {
    if (enabled === value) return;
    enabled = value;
    if (enabled) {
      for (const name of events) window.addEventListener(name, markGesture, true);
      window.addEventListener('play', guard, true);
      observer.observe(document, { childList: true, subtree: true, attributeFilter: ['autoplay'] });
      document.querySelectorAll('video').forEach(video => {
        stripAutoplay(video);
        if (!video.paused) video.pause();
      });
    } else {
      observer.disconnect();
      for (const name of events) window.removeEventListener(name, markGesture, true);
      window.removeEventListener('play', guard, true);
      document.querySelectorAll('video').forEach(video => {
        if (removed.delete(video)) video.autoplay = true;
      });
    }
  }

  chrome.storage.local.get({ disableAutoplay: false }, values => setEnabled(values.disableAutoplay));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.disableAutoplay) setEnabled(!!changes.disableAutoplay.newValue);
  });
})();

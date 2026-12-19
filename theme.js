(() => {
  const apply = dark => document.documentElement.classList.toggle('bxh-dark', dark === true);
  chrome.storage.sync.get({ darkMode: false }, ({ darkMode }) => apply(darkMode));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.darkMode) apply(changes.darkMode.newValue);
  });
})();

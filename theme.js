(() => {
  const apply = dark => document.documentElement.classList.toggle('bxh-dark', dark === true);
  bxhExt.storage.sync.get({ darkMode: false }, ({ darkMode }) => apply(darkMode));
  bxhExt.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.darkMode) apply(changes.darkMode.newValue);
  });
})();

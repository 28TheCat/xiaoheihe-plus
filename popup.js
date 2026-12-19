const DEFAULT_SETTINGS = {
  darkMode: false,
  enabled: true,
  hideSidebar: true,
  redirectToCommunity: true,
  columns: 'auto',
};

function loadSettings() {
  chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
    document.getElementById('darkMode').checked = items.darkMode;
    document.getElementById('enabled').checked = Boolean(items.enabled);
    document.getElementById('hideSidebar').checked = Boolean(items.hideSidebar);
    document.getElementById('redirectToCommunity').checked = Boolean(items.redirectToCommunity);
    document.getElementById('columns').value = String(items.columns ?? 'auto');
  });
}

function saveSetting(patch) {
  chrome.storage.sync.set(patch);
}

async function showOriginalLink() {
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  if (!tab?.id) return;
  const url = await chrome.tabs.sendMessage(tab.id, {type:'bxh-original-post'}).catch(() => null);
  if (!url) return;
  const link = document.getElementById('originalPost');
  link.href = url;
  link.hidden = false;
}

document.addEventListener('DOMContentLoaded', () => {
  loadSettings();

  document.getElementById('darkMode').addEventListener('change', (e) => {
    saveSetting({ darkMode: e.target.checked });
  });
  showOriginalLink();

  document.getElementById('enabled').addEventListener('change', (e) => {
    saveSetting({ enabled: e.target.checked });
  });

  document.getElementById('hideSidebar').addEventListener('change', (e) => {
    saveSetting({ hideSidebar: e.target.checked });
  });

  document.getElementById('redirectToCommunity').addEventListener('change', (e) => {
    saveSetting({ redirectToCommunity: e.target.checked });
  });

  document.getElementById('columns').addEventListener('change', (e) => {
    const val = e.target.value;
    saveSetting({ columns: val === 'auto' ? 'auto' : Number(val) });
  });
});

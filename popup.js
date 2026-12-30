const DEFAULT_SETTINGS = {
  ...BXH_DETAIL_DEFAULTS,
  darkMode: false,
  enabled: true,
  hideSidebar: true,
  openArticlesInNewTab: true,
  columns: 'auto',
};

function loadSettings() {
  bxhExt.storage.sync.get(DEFAULT_SETTINGS, (items) => {
    for (const [key, value] of Object.entries(BXH_DETAIL_DEFAULTS)) {
      const control = document.getElementById(key);
      const prop = typeof value === 'boolean' ? 'checked' : 'value';
      control[prop] = items[key];
      control.addEventListener('change', () => saveSetting({ [key]: control[prop] }));
    }
    document.getElementById('darkMode').checked = items.darkMode;
    document.getElementById('enabled').checked = Boolean(items.enabled);
    document.getElementById('hideSidebar').checked = Boolean(items.hideSidebar);
    document.getElementById('openArticlesInNewTab').checked = items.openArticlesInNewTab;
    document.getElementById('columns').value = String(items.columns ?? 'auto');
  });
}

function setupFilters() {
  const local = bxhExt.storage.local;
  const panel = document.getElementById('cardBlocks');
  const labels = { post: '帖子', author: '作者', community: '社区' };
  const getBlockEntries = callback => {
    if (local.getKeys) {
      local.getKeys(keys => {
        const blockKeys = keys.filter(key => key.startsWith('bxhBlock:'));
        if (!blockKeys.length) return callback({});
        local.get(blockKeys, callback);
      });
    } else {
      local.get(null, callback);
    }
  };
  getBlockEntries(values => {
    const tags = panel.querySelector('.tags');
    for (const [key, name] of Object.entries(values)) {
      if (!key.startsWith('bxhBlock:')) continue;
      const [, kind, id] = key.split(':');
      const button = document.createElement('button');
      button.textContent = labels[kind] + ' · ' + name + ' ×';
      button.title = '解除屏蔽（ID ' + id + '）';
      button.onclick = () => local.remove(key, () => {
        button.remove();
        panel.hidden = !tags.childElementCount;
      });
      tags.append(button);
    }
    panel.hidden = !tags.childElementCount;
  });
  const editor = document.getElementById('batchEditor');
  const area = document.getElementById('batchWords');
  local.get({ hideReadPosts: false, blockVideos: false, disableAutoplay: false, blockRootCy: false, blockReplyCy: false,
    commentKeywordsEnabled: true, postKeywords: [], commentKeywords: [] }, values => {
    for (const key of ['hideReadPosts', 'blockVideos', 'disableAutoplay', 'blockRootCy', 'blockReplyCy', 'commentKeywordsEnabled']) {
      const toggle = document.getElementById(key);
      toggle.checked = values[key];
      toggle.addEventListener('change', () => local.set({ [key]: toggle.checked }));
    }

    for (const form of document.querySelectorAll('.keywords')) {
      const input = form.querySelector('input:not([type="checkbox"])');
      const tags = form.querySelector('.tags');
      let words = values[input.id];
      form.querySelector('.batch').onclick = () => {
        document.getElementById('batchTitle').textContent = input.id === 'postKeywords' ? '帖子关键词' : '评论关键词';
        area.value = words.join('\n');
        editor.returnValue = '';
        editor.onclose = () => {
          if (editor.returnValue !== 'save') return;
          const seen = new Set();
          words = area.value.split(/\r?\n/).map(line => line.trim()).filter(word => {
            const key = word.toLowerCase();
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          local.set({ [input.id]: words });
          render();
        };
        editor.showModal();
      };
      function render() {
        tags.replaceChildren();
        words.forEach((word, i) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = word + ' ×';
          button.setAttribute('aria-label', '移除关键词 ' + word);
          button.onclick = () => {
            words.splice(i, 1);
            local.set({ [input.id]: words });
            render();
          };
          tags.append(button);
        });
      }
      form.addEventListener('submit', event => {
        event.preventDefault();
        const word = input.value.trim();
        if (word && !words.some(value => value.toLowerCase() === word.toLowerCase())) {
          words.push(word);
          local.set({ [input.id]: words });
          render();
        }
        input.value = '';
        input.focus();
      });
      render();
    }
  });
}

function saveSetting(patch) {
  bxhExt.storage.sync.set(patch);
}

async function showOriginalLink() {
  const tabs = bxhExt.tabs;
  const [tab] = await tabs.query({active:true, currentWindow:true});
  if (!tab?.id) return;
  const url = await tabs.sendMessage(tab.id, {type:'bxh-original-post'}).catch(() => null);
  if (!url) return;
  const link = document.getElementById('originalPost');
  link.href = url;
  link.hidden = false;
}

document.addEventListener('DOMContentLoaded', () => {
  loadSettings();
  setupFilters();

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

  document.getElementById('openArticlesInNewTab').addEventListener('change', (e) => {
    saveSetting({ openArticlesInNewTab: e.target.checked });
  });

  document.getElementById('columns').addEventListener('change', (e) => {
    const val = e.target.value;
    saveSetting({ columns: val === 'auto' ? 'auto' : Number(val) });
  });
});

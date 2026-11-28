// 黄果解析 · 收藏（本地版：只存浏览器 localStorage，永不连云端）
// 本地版：本机 localStorage 是唯一存储，不连云端；只有“从云端导入”会拉一次。
// 导入用的同步码仍是固定码 HUANG2026（只用于那一次拉取）。
// 收藏项形状与列表数据一致：{ vod_id, vod_name, vod_pic, vod_remarks, savedAt }
(function () {
  var KEY = 'huangguo_favs_local_v1'; // 本地版专用键，与云端版互不干扰
  var FIXED_CODE = 'HUANG2026';
  var API_BASE = location.hostname.endsWith('pages.dev')
    ? 'https://huangguo-parser.wainh99.workers.dev' : '';
  var configured = false; // 本地版：永不连云端，pull/push 均不跑
  var pushTimer = null;
  var syncing = false;

  function favEsc(s) {
    return String(s || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function load() {
    try {
      var list = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(list) ? list.filter(function (x) { return x && x.vod_id; }) : [];
    } catch (e) { return []; }
  }
  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {}
    updateCounts();
  }
  function code() { return FIXED_CODE; }
  function setSyncStatus(t) {
    document.querySelectorAll('[data-sync-status]').forEach(function (el) { el.textContent = t || ''; });
  }
  function isFav(id) {
    return load().some(function (x) { return String(x.vod_id) === String(id); });
  }
  function schedulePush() {
    if (!configured) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { pushFavs(); }, 600);
  }
  // 返回 true=已收藏，false=已取消
  function toggle(item) {
    var list = load();
    var id = String(item.vod_id);
    var i = list.findIndex(function (x) { return String(x.vod_id) === id; });
    if (i >= 0) { list.splice(i, 1); save(list); schedulePush(); return false; }
    list.unshift({
      vod_id: item.vod_id,
      vod_name: item.vod_name || '',
      vod_pic: item.vod_pic || '',
      vod_remarks: item.vod_remarks || '',
      savedAt: Date.now()
    });
    save(list);
    schedulePush();
    return true;
  }
  function remove(id) {
    save(load().filter(function (x) { return String(x.vod_id) !== String(id); }));
    schedulePush();
  }
  function clearAll() { save([]); schedulePush(); }

  // 带超时的 fetch：接口一旦挂起，状态不能永远卡在“正在同步…”上
  function fetchTimeout(url, opts, ms) {
    if (typeof AbortController === 'undefined') return fetch(url, opts);
    var ctl = new AbortController();
    var t = setTimeout(function () { ctl.abort(); }, ms || 10000);
    var o = opts || {};
    o.signal = ctl.signal;
    return fetch(url, o).finally(function () { clearTimeout(t); });
  }
  async function pullFavs() {
    if (!configured || syncing) return false;
    syncing = true;
    try {
      var r = await fetchTimeout(API_BASE + '/api/favs?code=' + encodeURIComponent(code()));
      if (r.status === 501) { configured = false; setSyncStatus('云端未配置，仅保存在本机'); return false; }
      if (!r.ok) { setSyncStatus('同步失败，仅保存在本机'); return false; }
      var d = await r.json();
      // 旧版 Worker 还没有 /favs 路由，会把请求当成分类返回——靠 source 识别，
      // 不是 favs 就当云端未配置，别把分类数据当收藏、也别谎报已同步。
      if (d.source !== 'favs') { configured = false; setSyncStatus('云端未配置，仅保存在本机'); return false; }
      var server = Array.isArray(d.list) ? d.list.filter(function (x) { return x && x.vod_id; }) : [];
      var local = load();
      if (server.length) {
        if (JSON.stringify(server) !== JSON.stringify(local)) {
          save(server);
          refreshAllFavButtons();
          document.dispatchEvent(new CustomEvent('favs-synced', { detail: { count: server.length } }));
        }
        setSyncStatus('已同步到 Cloudflare');
        return true;
      }
      if (local.length) { await pushFavs(); return true; }
      setSyncStatus('已同步到 Cloudflare');
      return true;
    } catch (e) {
      setSyncStatus('同步失败，仅保存在本机');
      return false;
    } finally { syncing = false; }
  }
  async function pushFavs() {
    if (!configured) return false;
    try {
      var r = await fetchTimeout(API_BASE + '/api/favs?code=' + encodeURIComponent(code()), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ list: load() })
      });
      if (r.status === 501) { configured = false; setSyncStatus('云端未配置，仅保存在本机'); return false; }
      if (!r.ok) { setSyncStatus('同步失败，仅保存在本机'); return false; }
      var pd = await r.json();
      if (pd.source !== 'favs' || !pd.ok) { configured = false; setSyncStatus('云端未配置，仅保存在本机'); return false; }
      setSyncStatus('已同步到 Cloudflare');
      return true;
    } catch (e) {
      setSyncStatus('同步失败，仅保存在本机');
      return false;
    }
  }

  // 本地版一次性导入：从云端拉一份收藏存到本机，之后不再同步
  async function importFromCloud() {
    try {
      var r = await fetchTimeout(API_BASE + '/api/favs?code=' + encodeURIComponent(code()));
      if (!r.ok) { setSyncStatus('导入失败：云端接口 ' + r.status); return false; }
      var d = await r.json();
      if (d.source !== 'favs') { setSyncStatus('导入失败：云端未返回收藏'); return false; }
      var server = Array.isArray(d.list) ? d.list.filter(function (x) { return x && x.vod_id; }) : [];
      save(server);
      refreshAllFavButtons();
      setSyncStatus('已从云端导入 ' + server.length + ' 部，仅保存在本浏览器');
      document.dispatchEvent(new CustomEvent('favs-synced', { detail: { count: server.length } }));
      return true;
    } catch (e) {
      setSyncStatus('导入失败：' + (e && e.message ? e.message : e));
      return false;
    }
  }

  function refreshAllFavButtons() {
    document.querySelectorAll('.fav-btn[data-id]').forEach(function (b) {
      var faved = isFav(b.dataset.id);
      b.classList.toggle('faved', faved);
      b.setAttribute('aria-pressed', faved ? 'true' : 'false');
      b.title = faved ? '取消收藏' : '收藏';
      b.textContent = faved ? '★ 已收藏' : '☆ 收藏';
    });
    updateCounts();
  }

  function buttonHtml(item) {
    var faved = isFav(item.vod_id);
    return '<button type="button" class="fav-btn' + (faved ? ' faved' : '') + '"'
      + ' data-id="' + favEsc(item.vod_id) + '"'
      + ' data-name="' + favEsc(item.vod_name || '') + '"'
      + ' data-pic="' + favEsc(item.vod_pic || '') + '"'
      + ' data-remarks="' + favEsc(item.vod_remarks || '') + '"'
      + ' aria-pressed="' + (faved ? 'true' : 'false') + '"'
      + ' title="' + (faved ? '取消收藏' : '收藏') + '">'
      + (faved ? '★ 已收藏' : '☆ 收藏') + '</button>';
  }
  // 同步页面上所有同 id 收藏按钮的状态；onChange(id, faved) 用于收藏页取消后移除卡片
  function syncButtons(id, faved) {
    document.querySelectorAll('.fav-btn[data-id]').forEach(function (b) {
      if (String(b.dataset.id) !== String(id)) return;
      b.classList.toggle('faved', faved);
      b.setAttribute('aria-pressed', faved ? 'true' : 'false');
      b.title = faved ? '取消收藏' : '收藏';
      b.textContent = faved ? '★ 已收藏' : '☆ 收藏';
    });
    updateCounts();
  }
  function bindButtons(root, onChange) {
    (root || document).querySelectorAll('.fav-btn').forEach(function (b) {
      if (b.dataset.favBound) return;
      b.dataset.favBound = '1';
      b.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var item = { vod_id: b.dataset.id, vod_name: b.dataset.name, vod_pic: b.dataset.pic, vod_remarks: b.dataset.remarks };
        var faved = toggle(item);
        syncButtons(item.vod_id, faved);
        if (onChange) onChange(item.vod_id, faved);
      });
    });
  }
  function updateCounts() {
    var n = load().length;
    document.querySelectorAll('[data-fav-count]').forEach(function (el) { el.textContent = n ? ' (' + n + ')' : ''; });
  }
  // 初始化：本脚本在 </body> 前加载，DOM 已就绪；不要只等 DOMContentLoaded——
  // 实测有浏览器环境里该事件在脚本执行前就已触发，等它等于永远等不到。
  // readyState 不是 loading 就立即跑，否则再等事件；跑两次用标记挡住。
  // 初始化一旦出错，把原因写进同步状态里，别静默卡在“正在同步…”上。
  function initSync() {
    if (initSync.done) return;
    initSync.done = true;
    try {
      updateCounts();
      setSyncStatus('仅保存在本浏览器，不上传云端');
    } catch (e) {
      setSyncStatus('同步异常：' + (e && e.message ? e.message : e));
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSync);
  } else {
    initSync();
  }

  window.Favs = {
    load: load, isFav: isFav, toggle: toggle, remove: remove, clearAll: clearAll,
    buttonHtml: buttonHtml, syncButtons: syncButtons, bindButtons: bindButtons,
    updateCounts: updateCounts, code: code,
    pullFavs: pullFavs, pushFavs: pushFavs, refreshAllFavButtons: refreshAllFavButtons, importFromCloud: importFromCloud
  };
})();

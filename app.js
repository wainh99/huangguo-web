// 黄果解析站 · 共享脚本
// 环境自适应：Cloudflare Pages 版用绝对地址；VPS 直连版（自有域名）用同源相对地址
const IS_CF_PAGES = location.hostname.endsWith('pages.dev');
const API_BASE = IS_CF_PAGES ? 'https://huangguo-parser.wainh99.workers.dev' : '';
const PAGE_SIZE = 50; // 一页 50 条

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
async function api(path) {
  const r = await fetch(API_BASE + '/api' + path);
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.json();
}
function cardHtml(x) {
  const pic = x.vod_pic ? `<img src="${API_BASE}${esc(x.vod_pic)}" loading="lazy" alt="${esc(x.vod_name)}">` : '<span>黄果</span>';
  const score = x.vod_score ? `<i class="score">${esc(String(x.vod_score))}</i>` : '';
  const fav = (typeof window.Favs !== 'undefined' && !/^topic_/.test(String(x.vod_id || ''))) ? window.Favs.buttonHtml(x) : '';
  return `<article class="card" data-id="${esc(x.vod_id)}"><div class="cover">${pic}${score}${fav}</div><div class="card-body"><h3>${esc(x.vod_name)}</h3><p>${esc(x.vod_remarks || '黄果短剧')}</p></div></article>`;
}
// 男同屏蔽：默认开启，localStorage 记忆；仅按标签精确匹配 '男同'（'同学'/'同事'不算）
// 收藏页与明确点开男同标签/搜索男同的视图不屏蔽（见各页传入的 noFilter）
const NT_TAG = '男同';
function ntHideOn() {
  try { return localStorage.getItem('hg_hide_nantong') !== '0'; } catch (e) { return true; }
}
function ntSetHide(on) {
  try { localStorage.setItem('hg_hide_nantong', on ? '1' : '0'); } catch (e) {}
}
function isNT(x) {
  return Array.isArray(x && x.vod_tags) && x.vod_tags.indexOf(NT_TAG) >= 0;
}
function applyNTFilter(list) {
  const src = list || [];
  if (!ntHideOn()) { applyNTFilter.lastHidden = 0; return src; }
  const kept = [];
  let hidden = 0;
  for (const x of src) { if (isNT(x)) hidden++; else kept.push(x); }
  applyNTFilter.lastHidden = hidden;
  return kept;
}
applyNTFilter.lastHidden = 0;
function gridHtml(list, opts) {
  const noFilter = opts && opts.noFilter;
  if (noFilter) { applyNTFilter.lastHidden = 0; return (list || []).map(cardHtml).join(''); }
  return applyNTFilter(list).map(cardHtml).join('');
}
// 视频卡片 -> 独立播放页；话题卡片 -> 专辑页
// 注意：话题卡片（topic_ 开头）不参与收藏，收藏按钮只在视频卡片上出现
function bindCards(el, onFavChange) {
  el.querySelectorAll('.card').forEach((c) => {
    c.onclick = () => {
      const id = c.dataset.id;
      if (/^topic_/.test(id)) location.href = 'topics.html?slug=' + encodeURIComponent(id.replace('topic_', ''));
      else location.href = 'play.html?id=' + encodeURIComponent(id) + '&ep=1';
    };
  });
  if (typeof window.Favs !== 'undefined') window.Favs.bindButtons(el, onFavChange);
}
function fill(el, list, empty) {
  el.innerHTML = list && list.length ? gridHtml(list) : `<div class="empty">${esc(empty || '暂无内容')}</div>`;
  bindCards(el);
}
function chips(el, items, activeKey, onPick) {
  el.innerHTML = (items || []).map((i) => `<button class="${i.v === activeKey ? 'active' : ''}" data-v="${esc(i.v)}">${esc(i.n)}</button>`).join('');
  el.querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      el.querySelectorAll('button').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      onPick(b.dataset.v);
    };
  });
}
function setStatus(el, t) {
  if (el) el.textContent = t || '';
}
const CATS_FALLBACK = [
  { type_id: 'ai-duanju', type_name: 'AI成人短剧' },
  { type_id: 'ai-manju', type_name: 'AI成人漫剧' },
  { type_id: 'ai-huanlian', type_name: 'AI换脸' },
  { type_id: 'ai-mogai', type_name: 'AI魔改' }
];
const SORTS_FALLBACK = [
  { n: '最新更新', v: 'latest' },
  { n: '当前热播', v: 'hot' },
  { n: '独家原创', v: 'original' },
  { n: '随机推荐', v: 'random' }
];
const RANK_TABS = [
  { n: '热播榜', v: 'hot' },
  { n: '推荐榜', v: 'recommend' },
  { n: '潜力榜', v: 'potential' }
];
const CHIGUA_TABS = [
  { n: '全部', v: 'all' },
  { n: '热门吃瓜', v: 'remen' },
  { n: 'AI原创', v: 'yuanchuang' }
];
async function loadMeta() {
  try {
    const m = await api('/categories');
    return {
      cats: (m.categories && m.categories.length) ? m.categories.filter((c) => ['ai-duanju', 'ai-manju', 'ai-huanlian', 'ai-mogai'].indexOf(c.type_id) >= 0) : CATS_FALLBACK,
      sorts: (m.sorts && m.sorts.length) ? m.sorts : SORTS_FALLBACK
    };
  } catch (e) {
    return { cats: CATS_FALLBACK, sorts: SORTS_FALLBACK };
  }
}

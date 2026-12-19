// Pure helpers shared by the popup UI and the Node test suite.
// Nothing in this file touches chrome.* or the DOM.

const RESTORABLE = /^(?:https?|file):\/\//i;
export const AI_MAX_TABS = 60;
export const AI_MAX_TAGS = 5;
const AI_MAX_INPUT_CHARS = 6000;

export function isRestorable(url) {
  return typeof url === 'string' && RESTORABLE.test(url);
}

export function hostOf(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') return '本地文件';
    return parsed.hostname.replace(/^www\./i, '') || '未知来源';
  } catch {
    return '未知来源';
  }
}

export function pathOf(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return '';
  }
}

function compactText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function clipText(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function pathnameOf(url) {
  try {
    return new URL(url).pathname || '/';
  } catch {
    return '';
  }
}

function locationOf(url) {
  const host = hostOf(url);
  const pathname = pathnameOf(url);
  return clipText(pathname && pathname !== '/' ? `${host}${pathname}` : host, 120);
}

function cleanTitle(value) {
  return clipText(compactText(value), 300);
}

function cleanTabs(tabs) {
  const seen = new Set();
  const result = [];
  for (const tab of Array.isArray(tabs) ? tabs : []) {
    if (!tab || !isRestorable(tab.url) || seen.has(tab.url)) continue;
    seen.add(tab.url);
    result.push({
      url: tab.url,
      title: cleanTitle(tab.title) || hostOf(tab.url),
    });
  }
  return result;
}

// What the "stash" button acts on: every normal tab in the current window,
// except the one you are looking at, pinned tabs, and tabs making sound.
export function collectTargets(tabs) {
  const targets = [];
  for (const tab of Array.isArray(tabs) ? tabs : []) {
    if (!tab || typeof tab.id !== 'number' || !isRestorable(tab.url)) continue;
    if (tab.active || tab.pinned || tab.audible) continue;
    targets.push({
      tabId: tab.id,
      url: tab.url,
      title: cleanTitle(tab.title) || hostOf(tab.url),
    });
  }
  return targets;
}

// Adds a shelf, moving matching URLs out of older shelves so a page is
// archived exactly once.
export function addShelf(shelves, tabs, { id, createdAt }) {
  if (typeof id !== 'string' || !id) throw new TypeError('addShelf: id is required');
  if (!Number.isFinite(createdAt)) throw new TypeError('addShelf: createdAt is required');
  const list = Array.isArray(shelves) ? shelves : [];
  const incoming = cleanTabs(tabs);
  if (!incoming.length) return list.slice();

  const incomingUrls = new Set(incoming.map((tab) => tab.url));
  const remaining = list
    .map((shelf) => ({
      ...shelf,
      tabs: shelf.tabs.filter((tab) => !incomingUrls.has(tab.url)),
    }))
    .filter((shelf) => shelf.tabs.length > 0);

  return [{ id, createdAt, tabs: incoming }, ...remaining];
}

export function removeTabs(shelves, shelfId, urls) {
  const doomed = new Set(urls);
  return (Array.isArray(shelves) ? shelves : [])
    .map((shelf) =>
      shelf.id === shelfId
        ? { ...shelf, tabs: shelf.tabs.filter((tab) => !doomed.has(tab.url)) }
        : shelf
    )
    .filter((shelf) => shelf.tabs.length > 0);
}

export function removeUrls(shelves, urls) {
  const doomed = new Set(urls ?? []);
  return (Array.isArray(shelves) ? shelves : [])
    .map((shelf) => ({
      ...shelf,
      tabs: shelf.tabs.filter((tab) => !doomed.has(tab.url)),
    }))
    .filter((shelf) => shelf.tabs.length > 0);
}

export function deleteShelf(shelves, shelfId) {
  return (Array.isArray(shelves) ? shelves : []).filter((shelf) => shelf.id !== shelfId);
}

export function looksLikeNaturalQuery(query) {
  const text = compactText(query);
  if (!text) return false;
  if (/\s/.test(text)) return true;
  return /打开|全部|所有|帮我|找出|找一下|选中|恢复|关掉|关闭|那些|关于|相关/.test(text);
}

const ACTION_WORDS =
  /打开|開啟|开启|全部|所有|帮我|幫我|找出|找一下|选中|選中|恢复|恢復|关掉|关闭|關閉|那些|关于|關於|相关|相關|一下|给我|給我|请|請|把|将|將|the|all|open|find|select|restore|show|get/gi;

export function extractSearchTokens(query) {
  return compactText(query)
    .replace(ACTION_WORDS, ' ')
    .toLowerCase()
    .split(/[\s,，、]+/)
    .map((token) => token.replace(/^[.]+|[.]+$/g, ''))
    .filter((token) => (/^[a-z0-9]+$/i.test(token) ? token.length >= 1 : token.length >= 2));
}

export function quickRetrieve(shelves, query) {
  const tokens = extractSearchTokens(query);
  if (!tokens.length) return null;
  if (tokens.join('').length > 24) return null;
  if (tokens.some((token) => /有关|相關|相关|那种|那個|那个|哪些|讨论|討論/.test(token))) {
    return null;
  }
  const results = [];
  for (const shelf of Array.isArray(shelves) ? shelves : []) {
    for (const tab of shelf.tabs ?? []) {
      if (!tabMatchesTokens(tab, tokens)) continue;
      results.push({
        id: `Q${results.length + 1}`,
        shelfId: shelf.id,
        url: tab.url,
        title: tab.title,
        host: hostOf(tab.url),
        path: pathnameOf(tab.url),
      });
    }
  }
  return {
    tokens,
    results,
    explanation: `本地匹配：${tokens.join('、')}`,
  };
}

function tabHaystack(tab) {
  return `${tab.title} ${tab.url} ${hostOf(tab.url)} ${pathnameOf(tab.url)}`.toLowerCase();
}

function tabMatchesTokens(tab, tokens) {
  const haystack = tabHaystack(tab);
  return tokens.every((token) => haystack.includes(token));
}

function aiMatchesTokens(ai, tokens) {
  if (!ai) return false;
  const haystack = `${ai.summary ?? ''} ${Array.isArray(ai.tags) ? ai.tags.join(' ') : ''}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function liveAi(shelf) {
  if (!shelf?.ai) return null;
  return shelf.ai.fingerprint === tabsFingerprint(shelf.tabs) ? shelf.ai : null;
}

export function filterShelves(shelves, query) {
  const list = Array.isArray(shelves) ? shelves : [];
  const tokens = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return list;
  return list
    .map((shelf) => {
      const ai = liveAi(shelf);
      const tabs = shelf.tabs.filter((tab) => tabMatchesTokens(tab, tokens));
      if (tabs.length) return { ...shelf, tabs };
      if (aiMatchesTokens(ai, tokens)) return { ...shelf, tabs: shelf.tabs.slice() };
      return { ...shelf, tabs: [] };
    })
    .filter((shelf) => shelf.tabs.length > 0);
}

export function collectHostArchive(shelves, host) {
  const wanted = compactText(host).toLowerCase();
  if (!wanted) return [];
  const result = [];
  for (const shelf of Array.isArray(shelves) ? shelves : []) {
    const tabs = (shelf.tabs ?? []).filter((tab) => hostOf(tab.url).toLowerCase() === wanted);
    if (!tabs.length) continue;
    result.push({
      id: shelf.id,
      createdAt: shelf.createdAt,
      tabs,
    });
  }
  return result;
}
export function groupByHost(tabs) {
  const groups = new Map();
  for (const tab of Array.isArray(tabs) ? tabs : []) {
    const host = hostOf(tab.url);
    if (!groups.has(host)) groups.set(host, []);
    groups.get(host).push(tab);
  }
  return [...groups.entries()].map(([host, groupedTabs]) => ({ host, tabs: groupedTabs }));
}

export function countTabs(shelves) {
  return (Array.isArray(shelves) ? shelves : []).reduce(
    (total, shelf) => total + shelf.tabs.length,
    0
  );
}

export function tabsFingerprint(tabs) {
  let hash = 2166136261;
  for (const tab of Array.isArray(tabs) ? tabs : []) {
    const key = `${tab.url}\n`;
    for (let index = 0; index < key.length; index += 1) {
      hash ^= key.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildAiPrompt(tabs) {
  const list = Array.isArray(tabs) ? tabs : [];
  const lines = [];
  let usedChars = 0;
  for (const tab of list) {
    if (lines.length >= AI_MAX_TABS) break;
    const title = clipText(cleanTitle(tab.title) || hostOf(tab.url), 80);
    const line = `${lines.length + 1}. ${title}（${locationOf(tab.url)}）`;
    if (lines.length > 0 && usedChars + line.length > AI_MAX_INPUT_CHARS) break;
    lines.push(line);
    usedChars += line.length + 1;
  }
  const included = lines.length;
  const tagRange = included >= 8 ? '4 到 5 个' : included >= 3 ? '2 到 4 个' : '1 到 2 个';
  const truncationNote =
    list.length > included
      ? `（这一批共有 ${list.length} 个标签页，下面只列出前 ${included} 个。）`
      : '';
  return {
    prompt: [
      '你是浏览器标签页整理助手。下面是一批已归档的标签页，只包含标题、域名和路径（不含正文和查询参数）。',
      '请用中文输出两项内容（先给 tags，再写 summary）：',
      `1. tags：给出 ${tagRange} 具体、可搜索的主题标签。优先使用标题中出现的项目、产品或明确用途（例如“Muse 技能”“Chrome 扩展调研”“临时邮箱”）；不要使用“AI”“人工智能”“工具”“平台”“服务”“开发”“开发环境”“代码库”这类宽泛词；不要重复同义标签。`,
      '2. summary：用一句中文直接概括这一批的具体内容，尽量控制在 60 字内。至少点名 2 个标题中出现过的具体项目、产品或主题名（单页批次至少一个）；不要只写“AI”“工具”“平台”“服务”“开发”等类别词；内容混合时可以写成“混合：A、B、C”。不要用“该批标签页主要关注”之类的套话。',
      '只返回 JSON，不要解释，不要编造未出现的内容。',
      '格式：{"tags":["主题一","主题二"],"summary":"一句话概括"}',
      truncationNote,
      '标签页：',
      ...lines,
    ]
      .filter(Boolean)
      .join('\n'),
    included,
    total: list.length,
  };
}

export function buildRetrievalPrompt(shelves, query) {
  const list = Array.isArray(shelves) ? shelves : [];
  const entries = [];
  const lines = [];
  let usedChars = 0;
  let total = 0;
  for (const shelf of list) {
    for (const tab of shelf.tabs ?? []) total += 1;
  }

  outer: for (const shelf of list) {
    for (const tab of shelf.tabs ?? []) {
      if (entries.length >= AI_MAX_TABS) break outer;
      const id = `T${entries.length + 1}`;
      const title = clipText(cleanTitle(tab.title) || hostOf(tab.url), 100);
      const line = `${id}. ${title}（${locationOf(tab.url)}）`;
      if (entries.length > 0 && usedChars + line.length > AI_MAX_INPUT_CHARS) break outer;
      entries.push({
        id,
        shelfId: shelf.id,
        url: tab.url,
        title: cleanTitle(tab.title) || hostOf(tab.url),
        host: hostOf(tab.url),
        path: pathnameOf(tab.url),
      });
      lines.push(line);
      usedChars += line.length + 1;
    }
  }

  const request = clipText(compactText(query), 300);
  const truncationNote =
    total > entries.length
      ? `（档案共有 ${total} 个页面，这里只列出前 ${entries.length} 个。）`
      : '';
  return {
    prompt: [
      '你是浏览器标签页检索助手。用户会用自然语言描述想找的页面；请求里的“打开、全部、帮我、选中”等动作词不是筛选条件。',
      '下面是所有已归档标签页的编号、标题、域名和路径（不含正文和查询参数）。请找出所有符合用户目标的页面。',
      '规则：',
      '- 只选明确相关的页面；拿不准的不要选。',
      '- 只使用下面给出的编号，不要编造编号。',
      '- 用户说“所有/全部”时，尽量列出全部符合项。',
      '- 只返回 JSON，不要解释，格式：{"explanation":"一句中文说明筛选条件","ids":["T1","T2"]}。',
      '- 找不到时 ids 返回空数组。',
      `用户请求：${request}`,
      truncationNote,
      '标签页：',
      ...lines,
    ]
      .filter(Boolean)
      .join('\n'),
    entries,
    included: entries.length,
    total,
  };
}

function extractJsonObject(raw) {
  if (typeof raw !== 'string') return null;
  let text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  text = text.slice(start, end + 1);
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function parseAiResponse(raw) {
  const data = extractJsonObject(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

  const summary =
    typeof data.summary === 'string' ? clipText(compactText(data.summary), 200) : '';
  if (!summary) return null;

  const tags = [];
  const seen = new Set();
  if (Array.isArray(data.tags)) {
    for (const rawTag of data.tags) {
      if (typeof rawTag !== 'string') continue;
      const tag = clipText(compactText(rawTag), 16);
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      tags.push(tag);
      if (tags.length === AI_MAX_TAGS) break;
    }
  }
  return { summary, tags };
}

export function parseRetrievalResponse(raw, allowedIds) {
  const data = extractJsonObject(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (!Array.isArray(data.ids)) return null;

  const allowed = Array.isArray(allowedIds) ? new Set(allowedIds) : null;
  const ids = [];
  const seen = new Set();
  for (const value of data.ids) {
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    let id = compactText(value).replace(/\s+/g, '').toUpperCase();
    if (/^\d+$/.test(id)) id = `T${id}`;
    if (!id || seen.has(id)) continue;
    if (allowed && !allowed.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  const explanation =
    typeof data.explanation === 'string' ? clipText(compactText(data.explanation), 160) : '';
  return { explanation, ids };
}

function cleanAi(ai) {
  if (!ai || typeof ai !== 'object') return null;
  const summary =
    typeof ai.summary === 'string' ? clipText(compactText(ai.summary), 200) : '';
  const fingerprint = typeof ai.fingerprint === 'string' ? ai.fingerprint : '';
  if (!summary || !fingerprint) return null;

  const tags = [];
  const seen = new Set();
  if (Array.isArray(ai.tags)) {
    for (const rawTag of ai.tags) {
      if (typeof rawTag !== 'string') continue;
      const tag = clipText(compactText(rawTag), 16);
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      tags.push(tag);
      if (tags.length === AI_MAX_TAGS) break;
    }
  }

  const result = { summary, tags, fingerprint };
  if (Number.isFinite(ai.createdAt)) result.createdAt = ai.createdAt;
  if (Number.isInteger(ai.included) && ai.included >= 0) result.included = ai.included;
  if (Number.isInteger(ai.total) && ai.total >= 0) result.total = ai.total;
  return result;
}

// Storage is user-writable; never trust it. Drop broken entries and keep the
// newest copy of each URL.
export function sanitizeShelves(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const result = [];
  const shelves = raw
    .filter(
      (shelf) =>
        shelf &&
        typeof shelf.id === 'string' &&
        shelf.id &&
        Number.isFinite(shelf.createdAt) &&
        Array.isArray(shelf.tabs)
    )
    .sort((a, b) => b.createdAt - a.createdAt);

  for (const shelf of shelves) {
    const tabs = cleanTabs(shelf.tabs).filter((tab) => !seen.has(tab.url));
    for (const tab of tabs) seen.add(tab.url);
    if (!tabs.length) continue;
    const entry = { id: shelf.id, createdAt: shelf.createdAt, tabs };
    const ai = cleanAi(shelf.ai);
    if (ai) entry.ai = ai;
    result.push(entry);
  }
  return result;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

export function formatShelfTime(timestamp, now = Date.now()) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '未知时间';
  const reference = new Date(now);
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const startOfDay = (value) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const dayDiff = Math.round(
    (startOfDay(reference) - startOfDay(date)) / (24 * 60 * 60 * 1000)
  );

  if (dayDiff === 0) return `今天 ${clock}`;
  if (dayDiff === 1) return `昨天 ${clock}`;
  if (date.getFullYear() === reference.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${clock}`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${clock}`;
}

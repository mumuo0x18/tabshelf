import {
  AI_MAX_TABS,
  addShelf,
  buildAiPrompt,
  buildRetrievalPrompt,
  collectHostArchive,
  collectTargets,
  countTabs,
  deleteShelf,
  filterShelves,
  formatShelfTime,
  groupByHost,
  hostOf,
  liveAi,
  looksLikeNaturalQuery,
  parseAiResponse,
  parseRetrievalResponse,
  pathOf,
  quickRetrieve,
  removeUrls,
  removeTabs,
  sanitizeShelves,
  tabsFingerprint,
} from './logic.mjs';

const BADGE_COLORS = [
  '#2563eb',
  '#7c3aed',
  '#0891b2',
  '#059669',
  '#b45309',
  '#dc2626',
  '#db2777',
  '#4f46e5',
  '#0d9488',
  '#be123c',
];

const state = {
  shelves: [],
  targets: [],
  busy: false,
  aiJob: null,
  aiExpanded: new Set(),
  openGroups: new Set(),
  retrieval: null,
  hostView: null,
  pendingDelete: null,
  pendingDeleteTimer: 0,
  selection: null,
  toastTimer: 0,
};

function aiSchemaFor(included) {
  const minTags = included >= 8 ? 4 : included >= 3 ? 2 : 1;
  const maxTags = included >= 8 ? 5 : included >= 3 ? 4 : 2;
  return {
    type: 'object',
    properties: {
      tags: {
        type: 'array',
        items: { type: 'string' },
        minItems: minTags,
        maxItems: maxTags,
      },
      summary: { type: 'string' },
    },
    required: ['tags', 'summary'],
    additionalProperties: false,
  };
}

const RETRIEVAL_SCHEMA = {
  type: 'object',
  properties: {
    explanation: { type: 'string' },
    ids: { type: 'array', items: { type: 'string' } },
  },
  required: ['explanation', 'ids'],
  additionalProperties: false,
};

const els = {
  action: document.getElementById('action'),
  actionLabel: document.getElementById('actionLabel'),
  actionHint: document.getElementById('actionHint'),
  summary: document.getElementById('summary'),
  searchWrap: document.getElementById('searchWrap'),
  search: document.getElementById('search'),
  clearSearch: document.getElementById('clearSearch'),
  aiSearch: document.getElementById('aiSearch'),
  list: document.getElementById('list'),
  toast: document.getElementById('toast'),
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function badgeColor(host) {
  let hash = 0;
  for (const char of host) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return BADGE_COLORS[hash % BADGE_COLORS.length];
}

function firstGlyph(host) {
  return [...host][0]?.toUpperCase() ?? '·';
}

function toast(message) {
  window.clearTimeout(state.toastTimer);
  els.toast.textContent = message;
  els.toast.hidden = false;
  state.toastTimer = window.setTimeout(() => {
    els.toast.hidden = true;
  }, 3000);
}

function hasLocalAi() {
  return typeof LanguageModel === 'function';
}

function aiIsActive() {
  return Boolean(state.aiJob && state.aiJob.phase !== 'error');
}

function shortError(error) {
  const message = String(error?.message ?? error ?? '未知错误')
    .replace(/\s+/g, ' ')
    .trim();
  return message.length > 180 ? `${message.slice(0, 179)}…` : message;
}

function aiPercent(loaded) {
  const fraction = Number.isFinite(loaded) ? Math.min(1, Math.max(0, loaded)) : 0;
  return Math.round(fraction * 100);
}

function renderSummary() {
  const total = countTabs(state.shelves);
  els.summary.textContent = total
    ? `已收起 ${total} 个页面 · ${state.shelves.length} 批`
    : '还没有收起任何标签';
}

function renderAction() {
  const count = state.targets.length;
  const overlayActive = Boolean(state.retrieval || state.hostView);
  els.action.disabled = state.busy || count === 0 || overlayActive;
  if (state.busy) {
    els.actionLabel.textContent = '处理中…';
  } else if (state.retrieval) {
    els.actionLabel.textContent = '先完成或取消 AI 检索';
  } else if (state.hostView) {
    els.actionLabel.textContent = '正在查看域名历史';
  } else if (count) {
    els.actionLabel.textContent = `收起另外 ${count} 个标签`;
  } else {
    els.actionLabel.textContent = '现在没有要收起的标签';
  }
  els.actionHint.textContent = state.retrieval
    ? '在结果中勾选页面，再点“打开所选”'
    : state.hostView
      ? '点批次时间可回到全部货架；点页面即可打开'
      : count
        ? '仅当前窗口 · 留下当前、置顶和出声的页面'
        : '打开更多页面后，再回来点一下';
}

function renderSearch() {
  const hasShelves = state.shelves.length > 0;
  const selecting = Boolean(state.selection || state.hostView);
  const retrievalBusy =
    state.retrieval?.phase === 'checking' || state.retrieval?.phase === 'searching';
  els.searchWrap.hidden = !hasShelves;
  els.searchWrap.classList.toggle('locked', selecting);
  if (!hasShelves) els.search.value = '';
  els.search.disabled = selecting;
  els.clearSearch.disabled = selecting;
  els.search.title = selecting
    ? state.hostView
      ? '先返回全部货架，再搜索'
      : '先完成或取消当前选择，再搜索'
    : '输入关键词即时筛选；输入自然语言后按 Enter 或点 AI 检索';
  els.clearSearch.hidden = els.search.value.length === 0;
  els.aiSearch.hidden = !hasLocalAi();
  els.aiSearch.disabled = !hasShelves || selecting || retrievalBusy || state.busy;
  els.aiSearch.textContent = retrievalBusy ? '检索中…' : '✦ AI 检索';
  els.aiSearch.title = '用本机 AI 按自然语言查找并预选标签页（例如：打开所有 Grok）';
}

function emptyView(title, body) {
  const wrapper = element('div', 'empty');
  const art = element('div', 'empty-art');
  art.setAttribute('aria-hidden', 'true');
  wrapper.append(art, element('p', 'empty-title', title), element('p', 'empty-body', body));
  return wrapper;
}

function aiMark() {
  const mark = element('span', 'ai-mark', '✦');
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

function renderAiPanel(shelf, ai, job) {
  if (job) {
    const panel = element('div', job.phase === 'error' ? 'ai-panel error' : 'ai-panel');
    panel.dataset.aiShelf = shelf.id;

    if (job.phase === 'confirm') {
      const line = element('div', 'ai-line');
      const copy = element(
        'span',
        'ai-copy',
        job.availability === 'downloading'
          ? 'Chrome 正在下载本地模型。点击继续，下载完成后会自动归纳这一批。'
          : `首次使用 AI 归纳需要 Chrome 下载本地模型（可能数 GB）。最多发送前 ${AI_MAX_TABS} 个标签页的标题、域名和路径（不含查询参数），不会发送正文。`
      );
      line.append(aiMark(), copy);

      const actions = element('div', 'ai-actions');
      const start = element('button', 'primary', '下载并归纳');
      start.type = 'button';
      start.dataset.action = 'ai-start';
      start.dataset.shelf = shelf.id;
      const cancel = element('button', 'plain', '暂不');
      cancel.type = 'button';
      cancel.dataset.action = 'ai-cancel';
      cancel.dataset.shelf = shelf.id;
      actions.append(start, cancel);
      panel.append(line, actions);
      return panel;
    }

    if (job.phase === 'downloading') {
      const percent = aiPercent(job.loaded);
      const line = element('div', 'ai-line');
      const copy = element(
        'span',
        'ai-copy',
        `正在下载 Chrome 本地模型 ${percent}% · 请保持窗口打开`
      );
      copy.dataset.aiCopy = '';
      line.append(aiMark(), copy);

      const track = element('div', 'ai-track');
      const fill = element('div', 'ai-fill');
      fill.dataset.aiFill = '';
      fill.style.width = `${percent}%`;
      track.append(fill);
      panel.append(line, track);
      return panel;
    }

    if (job.phase === 'prompting') {
      const line = element('div', 'ai-line');
      line.append(aiMark(), element('span', 'ai-copy', '正在用本机模型归纳这一批…'));
      panel.append(line);
      return panel;
    }

    if (job.phase === 'checking') {
      const line = element('div', 'ai-line');
      line.append(aiMark(), element('span', 'ai-copy', '正在检查 Chrome 本地模型…'));
      panel.append(line);
      return panel;
    }

    if (job.phase === 'error') {
      const line = element('div', 'ai-line');
      line.append(aiMark(), element('span', 'ai-copy', `AI 归纳失败：${job.error ?? '未知错误'}`));
      panel.append(line);
      return panel;
    }
  }

  if (!ai) return null;

  const expanded = state.aiExpanded.has(shelf.id);
  const panel = element(
    'div',
    expanded ? 'ai-panel ai-ready' : 'ai-panel ai-ready ai-collapsed'
  );
  panel.dataset.aiShelf = shelf.id;
  panel.title = '由 Chrome 内置模型生成；只使用标签页标题、域名和路径';

  const tagCount = Array.isArray(ai.tags) ? ai.tags.length : 0;
  const toggle = element('button', 'ai-toggle');
  toggle.type = 'button';
  toggle.dataset.action = 'ai-toggle';
  toggle.dataset.shelf = shelf.id;
  toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  toggle.title = expanded ? '收起 AI 摘要' : '展开 AI 摘要';
  toggle.append(
    aiMark(),
    element(
      'span',
      'ai-toggle-text',
      `AI 摘要${tagCount ? `（${tagCount} 个标签）` : ''}${expanded ? '' : ' · 点击展开'}`
    )
  );
  const chevron = element('span', 'ai-chevron');
  chevron.setAttribute('aria-hidden', 'true');
  toggle.append(chevron);
  panel.append(toggle);
  if (!expanded) return panel;

  const line = element('div', 'ai-line');
  line.append(aiMark(), element('span', 'ai-copy', ai.summary));
  panel.append(line);

  if (tagCount) {
    const tags = element('div', 'ai-tags');
    for (const tag of ai.tags) {
      const chip = element('button', 'ai-tag', tag);
      chip.type = 'button';
      chip.dataset.action = 'search-tag';
      chip.dataset.tag = tag;
      chip.title = `筛选：${tag}`;
      tags.append(chip);
    }
    panel.append(tags);
  }

  const meta =
    Number.isInteger(ai.included) &&
    Number.isInteger(ai.total) &&
    ai.included < ai.total
      ? `本机 Chrome AI · 基于前 ${ai.included}/${ai.total} 个页面`
      : '本机 Chrome AI';
  panel.append(element('div', 'ai-meta', meta));
  return panel;
}

function renderShelf(shelf) {
  const selection = state.selection?.shelfId === shelf.id ? state.selection : null;
  const fullShelf = state.shelves.find((item) => item.id === shelf.id) ?? shelf;
  const ai = liveAi(fullShelf);
  const aiJob = state.aiJob?.shelfId === shelf.id ? state.aiJob : null;
  const aiActive = aiIsActive();
  const section = element('section', selection ? 'shelf selecting' : 'shelf');

  const head = element('header', 'shelf-head');
  const titleBox = element('div', 'shelf-title');
  titleBox.append(
    element('strong', '', formatShelfTime(shelf.createdAt)),
    element('span', 'shelf-count', `${shelf.tabs.length} 个标签页`)
  );

  const actions = element('div', 'shelf-actions');

  if (selection) {
    const allSelected =
      selection.visibleUrls.size > 0 &&
      [...selection.visibleUrls].every((url) => selection.urls.has(url));

    const selectAll = element('button', '', allSelected ? '取消全选' : '全选');
    selectAll.type = 'button';
    selectAll.dataset.action = 'select-all';
    selectAll.dataset.shelf = shelf.id;
    selectAll.title = allSelected ? '取消选择当前显示的标签页' : '选择当前显示的全部标签页';

    const restoreSelected = element(
      'button',
      '',
      selection.urls.size ? `恢复所选 (${selection.urls.size})` : '恢复所选'
    );
    restoreSelected.type = 'button';
    restoreSelected.dataset.action = 'restore-selected';
    restoreSelected.dataset.shelf = shelf.id;
    restoreSelected.disabled = selection.urls.size === 0;
    restoreSelected.title = '打开选中的页面，并只从货架移除这些条目';

    const cancel = element('button', '', '取消');
    cancel.type = 'button';
    cancel.dataset.action = 'cancel-select';
    cancel.dataset.shelf = shelf.id;
    cancel.title = '退出选择模式';

    actions.append(selectAll, restoreSelected, cancel);
  } else {
    if (hasLocalAi()) {
      const aiButton = element('button', 'ai', aiActive && aiJob ? 'AI 中…' : 'AI 归纳');
      aiButton.type = 'button';
      aiButton.dataset.action = 'ai-summarize';
      aiButton.dataset.shelf = shelf.id;
      aiButton.disabled = aiActive;
      aiButton.title = ai
        ? `重新用 Chrome 本地模型归纳这一批（最多前 ${AI_MAX_TABS} 个页面，只发送标题、域名和路径）`
        : `用 Chrome 本地模型归纳这一批（最多前 ${AI_MAX_TABS} 个页面，只发送标题、域名和路径）`;
      actions.append(aiButton);
    }

    const select = element('button', '', '选择');
    select.type = 'button';
    select.dataset.action = 'select';
    select.dataset.shelf = shelf.id;
    select.title = '勾选部分标签页后恢复';

    const restoreAll = element('button', '', '恢复整批');
    restoreAll.type = 'button';
    restoreAll.dataset.action = 'restore-all';
    restoreAll.dataset.shelf = shelf.id;
    restoreAll.title = '在新标签页中全部打开，并从货架移除';

    const pending = state.pendingDelete === shelf.id;
    const remove = element('button', pending ? 'confirm' : 'danger', pending ? '确认删除' : '删除');
    remove.type = 'button';
    remove.dataset.action = 'delete';
    remove.dataset.shelf = shelf.id;
    remove.title = pending ? '再点一次永久删除这一批' : '永久删除这一批';

    actions.append(select, restoreAll, remove);
  }
  head.append(titleBox, actions);

  const aiPanel = renderAiPanel(shelf, ai, aiJob);

  const groups = element('div', 'groups');
  const searching = els.search.value.trim().length > 0;
  const groupsOpen = searching || Boolean(selection);
  for (const group of groupByHost(shelf.tabs)) {
    const groupKey = `${shelf.id}\n${group.host}`;
    const details = element('details', 'group');
    details.open = groupsOpen || state.openGroups.has(groupKey);
    details.addEventListener('toggle', () => {
      if (groupsOpen) return;
      if (details.open) state.openGroups.add(groupKey);
      else state.openGroups.delete(groupKey);
    });

    const summary = element('summary');
    const badge = element('span', 'site-badge', firstGlyph(group.host));
    badge.style.backgroundColor = badgeColor(group.host);
    const hostButton = element('button', 'group-host', group.host);
    hostButton.type = 'button';
    hostButton.dataset.action = 'open-host';
    hostButton.dataset.host = group.host;
    hostButton.title = `查看所有批次里的 ${group.host}`;
    summary.append(badge, hostButton, element('span', 'group-count', String(group.tabs.length)));

    const list = element('ul', 'tabs');
    for (const tab of group.tabs) {
      const item = element('li');
      const selected = Boolean(selection && selection.urls.has(tab.url));
      const openClass = selection
        ? `tab-row selectable${selected ? ' selected' : ''}`
        : 'tab-row';
      const open = element('button', openClass);
      open.type = 'button';
      open.dataset.action = selection ? 'toggle' : 'open';
      open.dataset.shelf = shelf.id;
      open.dataset.url = tab.url;
      open.title = tab.url;

      const text = element('span', 'tab-text');
      text.append(
        element('span', 'tab-title', tab.title),
        element('span', 'tab-path', pathOf(tab.url) || tab.url)
      );
      if (selection) {
        const check = element('span', 'check');
        check.setAttribute('aria-hidden', 'true');
        open.setAttribute('aria-pressed', selected ? 'true' : 'false');
        open.append(check, text);
      } else {
        open.append(text);
      }
      item.append(open);
      list.append(item);
    }

    details.append(summary, list);
    groups.append(details);
  }

  section.append(head, ...(aiPanel ? [aiPanel] : []), groups);
  return section;
}

function nlButton(label, action, className = 'plain', disabled = false) {
  const button = element('button', className, label);
  button.type = 'button';
  button.dataset.action = action;
  button.disabled = disabled;
  return button;
}

function renderRetrievalShelf(shelf, matches) {
  const job = state.retrieval;
  const section = element('section', 'shelf nl-shelf');
  const head = element('header', 'shelf-head');
  const titleBox = element('div', 'shelf-title');
  titleBox.append(
    element('strong', '', formatShelfTime(shelf.createdAt)),
    element('span', 'shelf-count', `${matches.length} 个匹配`)
  );
  head.append(titleBox);

  const list = element('ul', 'tabs');
  for (const result of matches) {
    const selected = Boolean(job?.selected.has(result.url));
    const row = element('button', `tab-row selectable${selected ? ' selected' : ''}`);
    row.type = 'button';
    row.dataset.action = 'nl-toggle';
    row.dataset.url = result.url;
    row.title = result.url;
    row.setAttribute('aria-pressed', selected ? 'true' : 'false');

    const check = element('span', 'check');
    check.setAttribute('aria-hidden', 'true');
    const text = element('span', 'tab-text');
    const location =
      result.path && result.path !== '/' ? `${result.host}${result.path}` : result.host;
    text.append(
      element('span', 'tab-title', result.title),
      element('span', 'tab-path', location)
    );
    row.append(check, text);
    const item = element('li');
    item.append(row);
    list.append(item);
  }

  section.append(head, list);
  return section;
}

function renderHostView() {
  const host = state.hostView;
  const view = element('div', 'host-view');
  if (!host) return view;

  const archive = collectHostArchive(state.shelves, host);
  const total = archive.reduce((sum, shelf) => sum + shelf.tabs.length, 0);

  const panel = element('div', 'ai-panel ai-ready');
  const line = element('div', 'ai-line');
  const copy = element('span', 'ai-copy', `${host} · ${total} 个已收纳页面`);
  line.append(element('span', 'site-badge', firstGlyph(host)), copy);
  line.querySelector('.site-badge').style.backgroundColor = badgeColor(host);

  const actions = element('div', 'ai-actions');
  const back = nlButton('返回货架', 'close-host', 'plain');
  back.title = '回到按批次查看';
  actions.append(back);
  panel.append(line, actions);
  panel.append(element('div', 'ai-meta', '这里汇总所有批次里这个域名的历史，不只是当前这一批。'));
  view.append(panel);

  if (!archive.length) {
    view.append(element('p', 'nl-empty', '这个域名下已经没有收纳的页面。'));
    return view;
  }

  for (const shelf of archive) {
    const section = element('section', 'shelf');
    const head = element('header', 'shelf-head');
    const titleBox = element('div', 'shelf-title');
    titleBox.append(
      element('strong', '', formatShelfTime(shelf.createdAt)),
      element('span', 'shelf-count', `${shelf.tabs.length} 个标签页`)
    );
    head.append(titleBox);

    const list = element('ul', 'tabs');
    for (const tab of shelf.tabs) {
      const item = element('li');
      const open = element('button', 'tab-row');
      open.type = 'button';
      open.dataset.action = 'open';
      open.dataset.shelf = shelf.id;
      open.dataset.url = tab.url;
      open.title = tab.url;
      const text = element('span', 'tab-text');
      text.append(
        element('span', 'tab-title', tab.title),
        element('span', 'tab-path', pathOf(tab.url) || tab.url)
      );
      open.append(text);
      item.append(open);
      list.append(item);
    }
    section.append(head, list);
    view.append(section);
  }
  return view;
}

function renderRetrieval() {
  const job = state.retrieval;
  const view = element('div', 'nl-view');
  if (!job) return view;

  if (job.phase === 'checking' || job.phase === 'searching') {
    const panel = element('div', 'ai-panel');
    const line = element('div', 'ai-line');
    line.append(
      aiMark(),
      element(
        'span',
        'ai-copy',
        job.phase === 'checking' ? '正在检查 Chrome 本地模型…' : '正在用本机模型检索标签页…'
      )
    );
    const actions = element('div', 'ai-actions');
    actions.append(nlButton('取消', 'nl-cancel', 'plain', state.busy));
    panel.append(line, actions);
    view.append(panel);
    return view;
  }

  if (job.phase === 'error') {
    const panel = element('div', 'ai-panel error');
    const line = element('div', 'ai-line');
    line.append(aiMark(), element('span', 'ai-copy', `AI 检索失败：${job.error ?? '未知错误'}`));
    const actions = element('div', 'ai-actions');
    actions.append(nlButton('取消', 'nl-cancel', 'plain', state.busy));
    panel.append(line, actions);
    view.append(panel);
    return view;
  }

  const panel = element('div', 'ai-panel ai-ready');
  const line = element('div', 'ai-line');
  line.append(
    aiMark(),
    element('span', 'ai-copy', job.explanation || '已按你的描述筛选标签页')
  );
  panel.append(line);

  const metaParts = [`匹配 ${job.results.length} 个`, `已选 ${job.selected.size} 个`];
  if (job.included < job.total) {
    metaParts.push(`仅扫描前 ${job.included}/${job.total} 个页面`);
  }
  panel.append(element('div', 'ai-meta', metaParts.join(' · ')));

  const allSelected =
    job.results.length > 0 && job.results.every((result) => job.selected.has(result.url));
  const actions = element('div', 'ai-actions');
  const selectAll = nlButton(
    allSelected ? '取消全选' : '全选',
    'nl-toggle-all',
    'plain',
    state.busy || job.results.length === 0
  );
  const open = nlButton(
    `打开所选 (${job.selected.size})`,
    'nl-open',
    'primary',
    state.busy || job.selected.size === 0
  );
  open.title = '打开已勾选的页面；当前不会自动打开';
  actions.append(selectAll, open, nlButton('取消', 'nl-cancel', 'plain', state.busy));
  panel.append(actions);
  panel.append(element('div', 'ai-meta', '勾选后点“打开所选”才会打开；AI 不会自动操作标签页。'));
  view.append(panel);

  if (!job.results.length) {
    view.append(
      element('p', 'nl-empty', '没有找到符合条件的页面。可以换个说法，再按 Enter 或点“AI 检索”。')
    );
    return view;
  }

  for (const shelf of state.shelves) {
    const matches = job.results.filter((result) => result.shelfId === shelf.id);
    if (matches.length) view.append(renderRetrievalShelf(shelf, matches));
  }
  return view;
}

function renderList() {
  if (state.aiJob && !state.shelves.some((item) => item.id === state.aiJob.shelfId)) {
    state.aiJob = null;
  }

  if (state.retrieval) {
    els.list.replaceChildren(renderRetrieval());
    return;
  }

  if (state.hostView) {
    els.list.replaceChildren(renderHostView());
    return;
  }

  if (!state.shelves.length) {
    els.list.replaceChildren(
      emptyView(
        '标签架是空的',
        '页面开得太多时，点上面的按钮把不是重点的标签收进来。需要时再点开，能原样找回。'
      )
    );
    return;
  }

  const visible = filterShelves(state.shelves, els.search.value.trim());
  if (!visible.length) {
    els.list.replaceChildren(
      emptyView('没有匹配的标签页', '换一个关键词试试。搜索会匹配标题、网址和域名。')
    );
    return;
  }
  els.list.replaceChildren(...visible.map(renderShelf));
}

function renderAll() {
  renderSummary();
  renderSearch();
  renderAction();
  renderList();
}

function currentVisibleShelf(shelfId) {
  const shelf = state.shelves.find((item) => item.id === shelfId);
  if (!shelf) return null;
  return filterShelves([shelf], els.search.value.trim())[0] ?? null;
}

function startSelection(shelfId) {
  if (state.busy || state.retrieval || state.hostView) return;
  const shelf = currentVisibleShelf(shelfId);
  if (!shelf) return;

  window.clearTimeout(state.pendingDeleteTimer);
  state.pendingDelete = null;
  state.selection = {
    shelfId,
    visibleUrls: new Set(shelf.tabs.map((tab) => tab.url)),
    urls: new Set(),
  };
  renderSearch();
  renderList();
}

function toggleSelection(shelfId, url) {
  const selection = state.selection;
  if (state.busy || !selection || selection.shelfId !== shelfId) return;
  if (selection.urls.has(url)) selection.urls.delete(url);
  else if (selection.visibleUrls.has(url)) selection.urls.add(url);
  renderList();
}

function toggleSelectAll(shelfId) {
  const selection = state.selection;
  if (state.busy || !selection || selection.shelfId !== shelfId) return;
  const allSelected =
    selection.visibleUrls.size > 0 &&
    [...selection.visibleUrls].every((url) => selection.urls.has(url));
  selection.urls = allSelected ? new Set() : new Set(selection.visibleUrls);
  renderList();
}

function cancelSelection() {
  if (state.busy || !state.selection) return;
  state.selection = null;
  renderSearch();
  renderList();
}

function openHostView(host) {
  if (state.busy || state.retrieval || state.selection) return;
  const archive = collectHostArchive(state.shelves, host);
  if (!archive.length) return;
  state.hostView = host;
  renderAll();
}

function closeHostView() {
  if (state.busy) return;
  state.hostView = null;
  renderAll();
}

function searchTag(tag) {
  if (state.busy || state.selection || state.retrieval) return;
  const value = String(tag ?? '').trim();
  if (!value) return;
  state.hostView = null;
  els.search.value = value;
  els.clearSearch.hidden = false;
  renderAll();
}

function failAiJob(shelfId, error) {
  state.aiJob = { shelfId, phase: 'error', error: shortError(error) };
  renderList();
}

function updateAiProgress() {
  const job = state.aiJob;
  if (!job || job.phase !== 'downloading') return;
  const panel = [...els.list.querySelectorAll('.ai-panel')].find(
    (node) => node.dataset.aiShelf === job.shelfId
  );
  if (!panel) return;
  const percent = aiPercent(job.loaded);
  const copy = panel.querySelector('[data-ai-copy]');
  if (copy) copy.textContent = `正在下载 Chrome 本地模型 ${percent}% · 请保持窗口打开`;
  const fill = panel.querySelector('[data-ai-fill]');
  if (fill) fill.style.width = `${percent}%`;
}

function cancelAi(shelfId) {
  if (!state.aiJob || state.aiJob.shelfId !== shelfId) return;
  if (state.aiJob.phase !== 'confirm' && state.aiJob.phase !== 'error') return;
  state.aiJob = null;
  renderList();
}

function toggleAiExpanded(shelfId) {
  if (state.aiExpanded.has(shelfId)) state.aiExpanded.delete(shelfId);
  else state.aiExpanded.add(shelfId);
  renderList();
}

async function requestAiSummarize(shelfId) {
  if (state.busy) return;
  if (!hasLocalAi()) {
    toast('当前 Chrome 不支持内置本地模型');
    return;
  }
  if (aiIsActive()) {
    toast('先等当前 AI 归纳完成');
    return;
  }
  if (!state.shelves.some((item) => item.id === shelfId)) return;

  state.aiJob = { shelfId, phase: 'checking', loaded: 0, error: null };
  renderList();

  let availability;
  try {
    availability = await LanguageModel.availability();
  } catch (error) {
    console.error('[TabShelf] AI availability check failed', error);
    failAiJob(shelfId, error);
    return;
  }

  if (!state.aiJob || state.aiJob.shelfId !== shelfId) return;

  if (availability === 'available') {
    await runAiSummarize(shelfId, false);
    return;
  }
  if (availability === 'downloadable' || availability === 'downloading') {
    state.aiJob.phase = 'confirm';
    state.aiJob.availability = availability;
    renderList();
    return;
  }
  failAiJob(
    shelfId,
    new Error(
      `本地模型不可用（${availability}）。请在 Chrome 设置（chrome://settings/ai）打开“设备端 AI”后重试。`
    )
  );
}

async function runAiSummarize(shelfId, needsDownload) {
  const job = state.aiJob;
  if (!job || job.shelfId !== shelfId) return;
  const shelf = state.shelves.find((item) => item.id === shelfId);
  if (!shelf) {
    state.aiJob = null;
    renderList();
    return;
  }

  const fingerprint = tabsFingerprint(shelf.tabs);
  const input = buildAiPrompt(shelf.tabs);
  if (!input.included) {
    failAiJob(shelfId, new Error('这一批没有可归纳的标签页'));
    return;
  }

  job.loaded = 0;
  job.phase = needsDownload ? 'downloading' : 'prompting';
  renderList();

  let session;
  try {
    const createOptions = needsDownload
      ? {
          monitor(m) {
            m.addEventListener('downloadprogress', (event) => {
              if (!state.aiJob || state.aiJob.shelfId !== shelfId) return;
              if (state.aiJob.phase !== 'downloading') return;
              if (event.loaded >= 0.999) {
                state.aiJob.phase = 'prompting';
                state.aiJob.loaded = 1;
                renderList();
                return;
              }
              state.aiJob.loaded = event.loaded;
              updateAiProgress();
            });
          },
        }
      : undefined;
    session = await LanguageModel.create(createOptions);

    if (!state.aiJob || state.aiJob.shelfId !== shelfId) {
      session.destroy();
      return;
    }
    if (state.aiJob.phase !== 'prompting') {
      state.aiJob.phase = 'prompting';
      renderList();
    }

    const answer = await session.prompt(input.prompt, {
      responseConstraint: aiSchemaFor(input.included),
    });
    const parsed = parseAiResponse(answer);
    if (!parsed) throw new Error('模型返回的内容无法解析');

    const currentShelf = state.shelves.find((item) => item.id === shelfId);
    if (!currentShelf || tabsFingerprint(currentShelf.tabs) !== fingerprint) {
      state.aiJob = null;
      renderAll();
      toast('标签页已变化，这次 AI 归纳没有保存');
      return;
    }

    const ai = {
      ...parsed,
      fingerprint,
      createdAt: Date.now(),
      included: input.included,
      total: input.total,
    };
    const next = state.shelves.map((item) =>
      item.id === shelfId ? { ...item, ai } : item
    );
    const saved = await commit(next, 'AI 归纳已完成，但保存失败');
    if (!saved) {
      state.aiJob = { shelfId, phase: 'error', error: '保存失败' };
    } else {
      state.aiExpanded.delete(shelfId);
      state.aiJob = null;
    }
    renderAll();
    if (saved) toast('AI 归纳完成');
  } catch (error) {
    console.error('[TabShelf] AI summarize failed', error);
    if (state.aiJob && state.aiJob.shelfId === shelfId) {
      state.aiJob = { shelfId, phase: 'error', error: shortError(error) };
      renderList();
    }
  } finally {
    try {
      session?.destroy();
    } catch (error) {
      console.error('[TabShelf] AI session cleanup failed', error);
    }
  }
}

async function startAiRetrieval() {
  const query = els.search.value.trim();
  if (!query) {
    toast('先输入想找的内容，例如：打开所有 Grok');
    return;
  }
  if (state.busy) return;
  if (state.selection) return;
  if (aiIsActive()) {
    toast('先等当前 AI 归纳完成');
    return;
  }
  if (
    state.retrieval &&
    (state.retrieval.phase === 'checking' || state.retrieval.phase === 'searching')
  ) {
    return;
  }

  window.clearTimeout(state.pendingDeleteTimer);
  state.pendingDelete = null;

  const quick = quickRetrieve(state.shelves, query);
  if (quick) {
    state.retrieval = {
      query,
      phase: 'results',
      error: null,
      explanation: quick.explanation,
      results: quick.results,
      selected: new Set(quick.results.map((entry) => entry.url)),
      included: countTabs(state.shelves),
      total: countTabs(state.shelves),
    };
    renderAll();
    return;
  }

  if (!hasLocalAi()) {
    toast('这句话需要本地模型。也可以改成更直接的关键词，例如 Grok');
    return;
  }

  const job = {
    query,
    phase: 'checking',
    error: null,
    explanation: '',
    results: [],
    selected: new Set(),
    included: 0,
    total: 0,
  };
  state.retrieval = job;
  renderAll();

  let availability;
  try {
    availability = await LanguageModel.availability();
  } catch (error) {
    console.error('[TabShelf] AI retrieval availability check failed', error);
    if (state.retrieval === job) {
      job.phase = 'error';
      job.error = shortError(error);
      renderAll();
    }
    return;
  }
  if (state.retrieval !== job) return;

  if (availability === 'available') {
    job.phase = 'searching';
    renderAll();
    await runRetrievalModel(job);
    return;
  }
  if (availability === 'downloading') {
    job.phase = 'error';
    job.error = '本地模型正在下载。请稍候，下载完成后点“AI 检索”重试。';
    renderAll();
    return;
  }
  if (availability === 'downloadable') {
    job.phase = 'error';
    job.error = '本地模型还没下载。请先在任一批次点“AI 归纳”并确认下载，完成后再试。';
    renderAll();
    return;
  }
  job.phase = 'error';
  job.error = `本地模型不可用（${availability}）。请在 Chrome 设置（chrome://settings/ai）打开“设备端 AI”后重试。`;
  renderAll();
}

async function runRetrievalModel(job) {
  let session;
  try {
    const catalog = buildRetrievalPrompt(state.shelves, job.query);
    job.included = catalog.included;
    job.total = catalog.total;
    if (!catalog.entries.length) throw new Error('没有可检索的页面');

    session = await LanguageModel.create();
    if (state.retrieval !== job) return;

    const answer = await session.prompt(catalog.prompt, {
      responseConstraint: RETRIEVAL_SCHEMA,
    });
    if (state.retrieval !== job) return;

    const parsed = parseRetrievalResponse(
      answer,
      catalog.entries.map((entry) => entry.id)
    );
    if (!parsed) throw new Error('模型返回的检索结果无法解析');

    const ids = new Set(parsed.ids);
    const results = catalog.entries.filter((entry) => ids.has(entry.id));
    job.phase = 'results';
    job.error = null;
    job.explanation = parsed.explanation;
    job.results = results;
    job.selected = new Set(results.map((entry) => entry.url));
    renderAll();
  } catch (error) {
    console.error('[TabShelf] AI retrieval failed', error);
    if (state.retrieval === job) {
      job.phase = 'error';
      job.error = shortError(error);
      renderAll();
    }
  } finally {
    try {
      session?.destroy();
    } catch (error) {
      console.error('[TabShelf] AI retrieval session cleanup failed', error);
    }
  }
}

function cancelRetrieval() {
  if (state.busy || !state.retrieval) return;
  state.retrieval = null;
  els.search.value = '';
  els.clearSearch.hidden = true;
  renderAll();
  els.search.focus();
}

function toggleRetrieval(url) {
  const job = state.retrieval;
  if (state.busy || !job || job.phase !== 'results') return;
  if (!job.results.some((result) => result.url === url)) return;
  if (job.selected.has(url)) job.selected.delete(url);
  else job.selected.add(url);
  renderList();
}

function toggleRetrievalAll() {
  const job = state.retrieval;
  if (state.busy || !job || job.phase !== 'results') return;
  const allSelected =
    job.results.length > 0 && job.results.every((result) => job.selected.has(result.url));
  job.selected = allSelected ? new Set() : new Set(job.results.map((result) => result.url));
  renderList();
}

async function openRetrievalSelected() {
  const job = state.retrieval;
  if (state.busy || !job || job.phase !== 'results') return;
  const selected = new Set(job.selected);
  const entries = job.results.filter((result) => selected.has(result.url));
  if (!entries.length) return;

  state.busy = true;
  renderAction();
  renderList();

  const results = await Promise.allSettled(
    entries.map((entry) => openOrFocusTab(entry.url))
  );
  const opened = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled' && result.value?.id != null) {
      opened.push({ entry: entries[index], tabId: result.value.id });
    }
  });

  let saved = true;
  if (opened.length) {
    saved = await commit(
      removeUrls(
        state.shelves,
        opened.map(({ entry }) => entry.url)
      ),
      '页面已打开，但归档更新失败'
    );
  }
  state.busy = false;

  if (!opened.length) {
    if (state.retrieval === job) renderAll();
    toast('没有页面能够打开，检索结果仍保留');
    return;
  }
  if (!saved) {
    if (state.retrieval === job) renderAll();
    return;
  }

  const openedSet = new Set(opened.map(({ entry }) => entry.url));
  job.results = job.results.filter((result) => !openedSet.has(result.url));
  job.selected = new Set([...job.selected].filter((url) => !openedSet.has(url)));
  if (!job.results.length) {
    state.retrieval = null;
    els.search.value = '';
    els.clearSearch.hidden = true;
  }
  renderAll();

  const failedCount = entries.length - opened.length;
  if (failedCount > 0) {
    toast(`已打开 ${opened.length} 个，${failedCount} 个没有打开`);
    return;
  }

  try {
    await chrome.tabs.update(opened[0].tabId, { active: true });
  } catch (error) {
    console.error('[TabShelf] could not focus restored tab', error);
  }
}

async function refreshTargets() {
  try {
    state.targets = collectTargets(await chrome.tabs.query({ currentWindow: true }));
  } catch (error) {
    console.error('[TabShelf] could not read tabs', error);
    state.targets = [];
  }
  renderAction();
}

async function openOrFocusTab(url) {
  try {
    const existing = (await chrome.tabs.query({})).find((tab) => tab.url === url);
    if (existing?.id != null) {
      if (existing.windowId != null) {
        try {
          await chrome.windows.update(existing.windowId, { focused: true });
        } catch {
          // Focusing the other window is best-effort.
        }
      }
      await chrome.tabs.update(existing.id, { active: true });
      return existing;
    }
  } catch (error) {
    console.error('[TabShelf] could not inspect open tabs', error);
  }
  return chrome.tabs.create({ url, active: false });
}

async function commit(next, errorMessage) {
  try {
    await chrome.storage.local.set({ shelves: next });
    state.shelves = next;
    return true;
  } catch (error) {
    console.error('[TabShelf] storage write failed', error);
    toast(errorMessage);
    return false;
  }
}

async function stashOthers() {
  if (state.busy || state.retrieval || state.hostView || !state.targets.length) return;
  state.busy = true;
  renderAction();

  const targets = state.targets;
  const next = addShelf(
    state.shelves,
    targets.map(({ url, title }) => ({ url, title })),
    { id: crypto.randomUUID(), createdAt: Date.now() }
  );

  if (!(await commit(next, '保存失败：本地空间不足，标签页没有关闭'))) {
    state.busy = false;
    renderAction();
    return;
  }

  const results = await Promise.allSettled(
    targets.map(({ tabId }) => chrome.tabs.remove(tabId))
  );
  const failed = results.filter((result) => result.status === 'rejected').length;

  state.busy = false;
  await refreshTargets();
  state.selection = null;
  renderAll();
  toast(
    failed
      ? `已收起 ${targets.length - failed} 个，${failed} 个没关上`
      : `已收起 ${targets.length} 个标签`
  );
}

async function restoreOne(shelfId, url) {
  if (state.busy) return;
  const shelf = state.shelves.find((item) => item.id === shelfId);
  const tab = shelf?.tabs.find((item) => item.url === url);
  if (!tab) return;

  state.busy = true;
  renderAction();

  let created;
  try {
    created = await openOrFocusTab(tab.url);
  } catch (error) {
    console.error('[TabShelf] could not open tab', error);
    state.busy = false;
    renderAction();
    toast('这个页面打不开，仍留在货架里');
    return;
  }

  const saved = await commit(
    removeTabs(state.shelves, shelfId, [url]),
    '页面已打开，但归档更新失败'
  );

  state.busy = false;
  renderAll();

  if (!saved) return;

  if (state.hostView && collectHostArchive(state.shelves, state.hostView).length === 0) {
    state.hostView = null;
    renderAll();
  }

  try {
    await chrome.tabs.update(created.id, { active: true });
  } catch (error) {
    console.error('[TabShelf] could not focus restored tab', error);
  }
}

async function restoreTabs(shelf, tabs) {
  state.busy = true;
  renderAction();

  const results = await Promise.allSettled(
    tabs.map((tab) => openOrFocusTab(tab.url))
  );
  const opened = [];
  const kept = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled' && result.value?.id != null) {
      opened.push({ tab: tabs[index], createdId: result.value.id });
    } else {
      kept.push(tabs[index]);
    }
  });

  let saved = true;
  if (opened.length) {
    saved = await commit(
      removeTabs(
        state.shelves,
        shelf.id,
        opened.map((entry) => entry.tab.url)
      ),
      '标签页已打开，但归档更新失败'
    );
  }

  state.busy = false;
  renderAll();

  if (!opened.length) {
    toast('这些页面都没能打开，已保留在货架');
    return;
  }
  if (!saved) return;
  if (kept.length) {
    toast(`已打开 ${opened.length} 个，${kept.length} 个未能打开（仍在货架）`);
  }

  try {
    await chrome.tabs.update(opened[0].createdId, { active: true });
  } catch (error) {
    console.error('[TabShelf] could not focus restored tab', error);
  }
}

async function restoreShelf(shelfId) {
  if (state.busy) return;
  const shelf = state.shelves.find((item) => item.id === shelfId);
  if (!shelf) return;
  await restoreTabs(shelf, shelf.tabs);
}

async function restoreSelected(shelfId) {
  if (state.busy) return;
  const selection = state.selection;
  if (!selection || selection.shelfId !== shelfId) return;
  const shelf = state.shelves.find((item) => item.id === shelfId);
  if (!shelf) {
    state.selection = null;
    renderAll();
    return;
  }
  const tabs = shelf.tabs.filter((tab) => selection.urls.has(tab.url));
  if (!tabs.length) return;

  state.selection = null;
  renderSearch();
  renderList();
  await restoreTabs(shelf, tabs);
}

async function deleteShelfById(shelfId) {
  const saved = await commit(deleteShelf(state.shelves, shelfId), '保存失败，未删除');
  if (!saved) return;
  renderAll();
  toast('已删除这一批，无法恢复');
}

function requestDelete(shelfId) {
  if (state.busy) return;
  if (state.pendingDelete === shelfId) {
    window.clearTimeout(state.pendingDeleteTimer);
    state.pendingDelete = null;
    void deleteShelfById(shelfId);
    return;
  }

  state.pendingDelete = shelfId;
  window.clearTimeout(state.pendingDeleteTimer);
  state.pendingDeleteTimer = window.setTimeout(() => {
    state.pendingDelete = null;
    renderList();
  }, 3000);
  renderList();
}

function clearSearch() {
  if (state.selection) return;
  const hadRetrieval = Boolean(state.retrieval);
  state.retrieval = null;
  els.search.value = '';
  els.clearSearch.hidden = true;
  if (hadRetrieval) renderAll();
  else renderList();
  els.search.focus();
}

els.action.addEventListener('click', () => {
  void stashOthers();
});

els.list.addEventListener(
  'click',
  (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || !els.list.contains(button)) return;
  const { action, shelf: shelfId, url } = button.dataset;
  if (action === 'open-host') {
    event.preventDefault();
    event.stopPropagation();
  }
  if (action === 'open' && url) void restoreOne(shelfId, url);
  else if (action === 'toggle' && url) toggleSelection(shelfId, url);
  else if (action === 'select') startSelection(shelfId);
  else if (action === 'select-all') toggleSelectAll(shelfId);
  else if (action === 'restore-selected') void restoreSelected(shelfId);
  else if (action === 'cancel-select') cancelSelection();
  else if (action === 'ai-summarize') void requestAiSummarize(shelfId);
  else if (action === 'ai-start') void runAiSummarize(shelfId, true);
  else if (action === 'ai-cancel') cancelAi(shelfId);
  else if (action === 'ai-toggle') toggleAiExpanded(shelfId);
  else if (action === 'search-tag') searchTag(button.dataset.tag);
  else if (action === 'open-host') openHostView(button.dataset.host);
  else if (action === 'close-host') closeHostView();
  else if (action === 'nl-toggle' && url) toggleRetrieval(url);
  else if (action === 'nl-toggle-all') toggleRetrievalAll();
  else if (action === 'nl-open') void openRetrievalSelected();
  else if (action === 'nl-cancel') cancelRetrieval();
  else if (action === 'restore-all') void restoreShelf(shelfId);
  else if (action === 'delete') requestDelete(shelfId);
  },
  true
);

els.search.addEventListener('input', () => {
  const hadRetrieval = Boolean(state.retrieval);
  if (hadRetrieval) state.retrieval = null;
  els.clearSearch.hidden = els.search.value.length === 0;
  if (hadRetrieval) renderAll();
  else renderList();
});

els.search.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && hasLocalAi() && looksLikeNaturalQuery(els.search.value)) {
    event.preventDefault();
    void startAiRetrieval();
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    clearSearch();
  }
});

els.clearSearch.addEventListener('click', clearSearch);
els.aiSearch.addEventListener('click', () => {
  void startAiRetrieval();
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (state.selection) {
    event.preventDefault();
    cancelSelection();
  } else if (state.retrieval) {
    event.preventDefault();
    cancelRetrieval();
  } else if (state.hostView) {
    event.preventDefault();
    closeHostView();
  }
});

async function init() {
  try {
    const stored = await chrome.storage.local.get('shelves');
    state.shelves = sanitizeShelves(stored.shelves);
  } catch (error) {
    console.error('[TabShelf] could not read shelves', error);
    state.shelves = [];
  }
  renderAll();
  await refreshTargets();
}

void init();

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AI_MAX_TAGS,
  AI_MAX_TABS,
  addShelf,
  buildAiPrompt,
  buildRetrievalPrompt,
  collectTargets,
  countTabs,
  deleteShelf,
  filterShelves,
  formatShelfTime,
  groupByHost,
  hostOf,
  isRestorable,
  looksLikeNaturalQuery,
  collectHostArchive,
  liveAi,
  extractSearchTokens,
  quickRetrieve,
  parseAiResponse,
  parseRetrievalResponse,
  pathOf,
  pathnameOf,
  removeUrls,
  removeTabs,
  sanitizeShelves,
  tabsFingerprint,
} from '../logic.mjs';

test('isRestorable only accepts pages Chrome can reopen', () => {
  assert.equal(isRestorable('https://example.com'), true);
  assert.equal(isRestorable('http://example.com/a'), true);
  assert.equal(isRestorable('file:///tmp/notes.html'), true);
  assert.equal(isRestorable('chrome://extensions'), false);
  assert.equal(isRestorable('javascript:alert(1)'), false);
  assert.equal(isRestorable('ftp://example.com'), false);
  assert.equal(isRestorable(''), false);
  assert.equal(isRestorable(null), false);
});

test('hostOf strips www and handles special cases', () => {
  assert.equal(hostOf('https://www.github.com/pulls'), 'github.com');
  assert.equal(hostOf('https://news.ycombinator.com/'), 'news.ycombinator.com');
  assert.equal(hostOf('file:///Users/me/a.html'), '本地文件');
  assert.equal(hostOf('not a url'), '未知来源');
});

test('pathOf keeps path and query', () => {
  assert.equal(pathOf('https://example.com/a/b?x=1'), '/a/b?x=1');
  assert.equal(pathOf('nonsense'), '');
});

test('collectTargets closes duplicates too, but keeps active, pinned, audible, and browser-internal tabs', () => {
  const tabs = [
    { id: 1, url: 'https://active.example', title: 'Active', active: true },
    { id: 2, url: 'https://pinned.example', title: 'Pinned', pinned: true },
    { id: 3, url: 'https://audio.example', title: 'Audio', audible: true },
    { id: 4, url: 'chrome://extensions', title: 'Extensions' },
    { id: 5, url: 'https://keep.example/page', title: '  Lots   of\nspace  ' },
    { id: 6, url: 'https://keep.example/page', title: 'Duplicate' },
    { id: 7, url: 'https://untitled.example/x', title: '' },
    { id: 8, url: 'javascript:void(0)', title: 'Bad' },
  ];

  assert.deepEqual(collectTargets(tabs), [
    { tabId: 5, url: 'https://keep.example/page', title: 'Lots of space' },
    { tabId: 6, url: 'https://keep.example/page', title: 'Duplicate' },
    { tabId: 7, url: 'https://untitled.example/x', title: 'untitled.example' },
  ]);
});

test('collectTargets tolerates empty and malformed input', () => {
  assert.deepEqual(collectTargets([]), []);
  assert.deepEqual(collectTargets(null), []);
  assert.deepEqual(collectTargets([null, { url: 'https://a.example' }]), []);
});

test('addShelf stores one copy and moves URLs out of older shelves', () => {
  const shelves = [
    {
      id: 'old',
      createdAt: 1,
      tabs: [
        { url: 'https://a.example/x', title: 'A' },
        { url: 'https://b.example/', title: 'B' },
      ],
    },
  ];
  const input = [
    { url: 'https://a.example/x', title: 'A again' },
    { url: 'https://c.example/', title: '' },
    { url: 'https://a.example/x', title: 'Duplicate' },
  ];

  const result = addShelf(shelves, input, { id: 'new', createdAt: 2 });

  assert.deepEqual(result, [
    {
      id: 'new',
      createdAt: 2,
      tabs: [
        { url: 'https://a.example/x', title: 'A again' },
        { url: 'https://c.example/', title: 'c.example' },
      ],
    },
    { id: 'old', createdAt: 1, tabs: [{ url: 'https://b.example/', title: 'B' }] },
  ]);
  // The input array is not mutated.
  assert.equal(shelves[0].tabs.length, 2);
});

test('addShelf drops empty shelves and ignores an empty batch', () => {
  const shelves = [{ id: 'old', createdAt: 1, tabs: [{ url: 'https://a.example', title: 'A' }] }];
  assert.deepEqual(addShelf(shelves, [], { id: 'new', createdAt: 2 }), shelves);
  assert.deepEqual(
    addShelf(shelves, [{ url: 'https://a.example', title: 'A' }], { id: 'new', createdAt: 2 }),
    [{ id: 'new', createdAt: 2, tabs: [{ url: 'https://a.example', title: 'A' }] }]
  );
});

test('addShelf validates its metadata', () => {
  assert.throws(() => addShelf([], [], {}), TypeError);
  assert.throws(() => addShelf([], [], { id: 'x', createdAt: 'yesterday' }), TypeError);
});

test('filterShelves matches every token against title, URL, or host', () => {
  const shelves = [
    {
      id: 's',
      createdAt: 1,
      tabs: [
        { url: 'https://github.com/org/repo/pull/1', title: 'Fix tab shelf' },
        { url: 'https://maps.google.com/', title: 'Maps' },
      ],
    },
  ];

  assert.deepEqual(filterShelves(shelves, 'github pull'), [
    {
      id: 's',
      createdAt: 1,
      tabs: [{ url: 'https://github.com/org/repo/pull/1', title: 'Fix tab shelf' }],
    },
  ]);
  assert.deepEqual(filterShelves(shelves, 'GITHUB'), [
    {
      id: 's',
      createdAt: 1,
      tabs: [{ url: 'https://github.com/org/repo/pull/1', title: 'Fix tab shelf' }],
    },
  ]);
  assert.deepEqual(filterShelves(shelves, 'maps'), [
    {
      id: 's',
      createdAt: 1,
      tabs: [{ url: 'https://maps.google.com/', title: 'Maps' }],
    },
  ]);
  assert.deepEqual(filterShelves(shelves, 'github maps'), []);
  assert.deepEqual(filterShelves(shelves, 'nothing'), []);
  assert.deepEqual(filterShelves(shelves, '   '), shelves);
});

test('groupByHost groups in order of first appearance', () => {
  const groups = groupByHost([
    { url: 'https://github.com/a', title: 'A' },
    { url: 'https://news.ycombinator.com/', title: 'HN' },
    { url: 'https://www.github.com/b', title: 'B' },
    { url: 'file:///tmp/a.html', title: 'Local' },
  ]);

  assert.deepEqual(
    groups.map((group) => [group.host, group.tabs.map((tab) => tab.title)]),
    [
      ['github.com', ['A', 'B']],
      ['news.ycombinator.com', ['HN']],
      ['本地文件', ['Local']],
    ]
  );
});

test('removeTabs removes matching URLs and empty shelves only', () => {
  const shelves = [
    { id: 'a', createdAt: 2, tabs: [{ url: 'https://x.example/1' }, { url: 'https://x.example/2' }] },
    { id: 'b', createdAt: 1, tabs: [{ url: 'https://y.example/' }] },
  ];

  assert.deepEqual(removeTabs(shelves, 'a', ['https://x.example/1']), [
    { id: 'a', createdAt: 2, tabs: [{ url: 'https://x.example/2' }] },
    { id: 'b', createdAt: 1, tabs: [{ url: 'https://y.example/' }] },
  ]);
  assert.deepEqual(removeTabs(shelves, 'b', ['https://y.example/']), [
    { id: 'a', createdAt: 2, tabs: [{ url: 'https://x.example/1' }, { url: 'https://x.example/2' }] },
  ]);
  assert.deepEqual(deleteShelf(shelves, 'a'), [shelves[1]]);
});

test('sanitizeShelves drops corrupt data and keeps the newest copy', () => {
  const raw = [
    { id: 'old', createdAt: 1, tabs: [{ url: 'https://a.example/', title: 'A' }] },
    {
      id: 'new',
      createdAt: 2,
      tabs: [
        { url: 'https://a.example/', title: 'A new' },
        { url: 'javascript:alert(1)', title: 'Bad' },
        { url: 'https://b.example/', title: 'B' },
      ],
    },
    { id: 'empty', createdAt: 3, tabs: [] },
    null,
    { id: 'bad-date', createdAt: 'x', tabs: [{ url: 'https://c.example/' }] },
  ];

  assert.deepEqual(sanitizeShelves(raw), [
    {
      id: 'new',
      createdAt: 2,
      tabs: [
        { url: 'https://a.example/', title: 'A new' },
        { url: 'https://b.example/', title: 'B' },
      ],
    },
  ]);
  assert.deepEqual(sanitizeShelves('nope'), []);
  assert.deepEqual(sanitizeShelves(null), []);
});

test('countTabs sums every shelf', () => {
  assert.equal(countTabs([{ tabs: [1, 2] }, { tabs: [3] }]), 3);
  assert.equal(countTabs([]), 0);
});

test('formatShelfTime uses today, yesterday, and absolute dates', () => {
  const now = new Date(2026, 11, 19, 11, 14).getTime();
  assert.equal(formatShelfTime(new Date(2026, 11, 19, 9, 5).getTime(), now), '今天 09:05');
  assert.equal(formatShelfTime(new Date(2026, 11, 18, 23, 50).getTime(), now), '昨天 23:50');
  assert.equal(formatShelfTime(new Date(2026, 10, 2, 8, 7).getTime(), now), '11月2日 08:07');
  assert.equal(
    formatShelfTime(new Date(2025, 11, 31, 0, 0).getTime(), now),
    '2025年12月31日 00:00'
  );
  assert.equal(formatShelfTime('garbage', now), '未知时间');
});

test('tabsFingerprint is stable for the same URLs and changes with the set or order', () => {
  const tabs = [
    { url: 'https://a.example/1', title: 'A' },
    { url: 'https://b.example/2', title: 'B' },
  ];
  assert.match(tabsFingerprint(tabs), /^[0-9a-f]{8}$/);
  assert.equal(tabsFingerprint(tabs), tabsFingerprint([...tabs]));
  assert.notEqual(tabsFingerprint(tabs), tabsFingerprint(tabs.slice(0, 1)));
  assert.notEqual(tabsFingerprint(tabs), tabsFingerprint([...tabs].reverse()));
  assert.notEqual(tabsFingerprint(tabs), tabsFingerprint([]));
});

test('buildAiPrompt includes titles and hosts and marks truncated batches', () => {
  const small = buildAiPrompt([
    { url: 'https://github.com/org/repo/pull/1', title: 'Chrome 扩展开发' },
    { url: 'https://www.example.com/docs', title: '  Docs\tpage ' },
  ]);
  assert.equal(small.included, 2);
  assert.equal(small.total, 2);
  assert.match(small.prompt, /Chrome 扩展开发（github\.com\/org\/repo\/pull\/1）/);
  assert.match(small.prompt, /Docs page（example\.com\/docs）/);
  assert.match(small.prompt, /给出 1 到 2 个/);
  assert.doesNotMatch(small.prompt, /这一批共有/);

  const many = Array.from({ length: AI_MAX_TABS + 1 }, (_, index) => ({
    url: `https://site${index}.example/`,
    title: `条目#${index}-结束`,
  }));
  const large = buildAiPrompt(many);
  assert.equal(large.included, AI_MAX_TABS);
  assert.equal(large.total, AI_MAX_TABS + 1);
  assert.match(
    large.prompt,
    new RegExp(`这一批共有 ${AI_MAX_TABS + 1} 个标签页，下面只列出前 ${AI_MAX_TABS} 个`)
  );
  assert.match(large.prompt, /给出 4 到 5 个/);
  assert.ok(large.prompt.includes(`条目#${AI_MAX_TABS - 1}-结束`));
  assert.ok(!large.prompt.includes(`条目#${AI_MAX_TABS}-结束`));
});

test('parseAiResponse accepts JSON, code fences, and surrounded prose', () => {
  assert.deepEqual(
    parseAiResponse(
      '{"summary":" Chrome 扩展调研 ","tags":["Chrome"," 扩展 ","Chrome","python","多余"]}'
    ),
    { summary: 'Chrome 扩展调研', tags: ['Chrome', '扩展', 'python', '多余'] }
  );
  assert.deepEqual(
    parseAiResponse('```json\n{"summary":"测试","tags":[]}\n```'),
    { summary: '测试', tags: [] }
  );
  assert.deepEqual(
    parseAiResponse('结果如下：{"summary":"测试","tags":["标签"]} 以上'),
    { summary: '测试', tags: ['标签'] }
  );
});

test('parseAiResponse rejects unusable answers', () => {
  assert.equal(parseAiResponse('没有 JSON'), null);
  assert.equal(parseAiResponse('{"tags":["标签"]}'), null);
  assert.equal(parseAiResponse('{"summary":"  ","tags":[]}'), null);
  assert.equal(parseAiResponse(null), null);
});

test('filterShelves searches AI summaries and tags only while they match the batch', () => {
  const tabs = [
    { url: 'https://a.example/', title: 'Alpha' },
    { url: 'https://b.example/', title: 'Beta' },
  ];
  const shelf = {
    id: 's',
    createdAt: 1,
    tabs,
    ai: {
      summary: '关于 Chrome 扩展的调研',
      tags: ['插件', '标签管理'],
      fingerprint: tabsFingerprint(tabs),
    },
  };

  assert.deepEqual(
    filterShelves([shelf], 'alpha').map((item) => item.tabs.map((tab) => tab.title)),
    [['Alpha']]
  );
  assert.equal(filterShelves([shelf], '标签管理')[0].tabs.length, 2);
  assert.equal(filterShelves([shelf], '扩展 插件')[0].tabs.length, 2);

  const stale = { ...shelf, ai: { ...shelf.ai, fingerprint: 'deadbeef' } };
  assert.deepEqual(filterShelves([stale], '标签管理'), []);
  assert.equal(filterShelves([stale], 'alpha')[0].tabs.length, 1);
});

test('sanitizeShelves keeps valid AI data and drops malformed AI data', () => {
  const tabs = [{ url: 'https://a.example/', title: 'A' }];
  const fingerprint = tabsFingerprint(tabs);
  const kept = sanitizeShelves([
    {
      id: 's',
      createdAt: 1,
      tabs,
      ai: {
        summary: '  摘要  ',
        tags: ['A', 'A', 'B'],
        fingerprint,
        createdAt: 5,
        included: 1,
        total: 2,
        extra: 'ignored',
      },
    },
  ]);
  assert.deepEqual(kept, [
    {
      id: 's',
      createdAt: 1,
      tabs,
      ai: {
        summary: '摘要',
        tags: ['A', 'B'],
        fingerprint,
        createdAt: 5,
        included: 1,
        total: 2,
      },
    },
  ]);

  const dropped = sanitizeShelves([
    { id: 's', createdAt: 1, tabs, ai: { summary: '没有指纹', tags: [] } },
  ]);
  assert.deepEqual(dropped, [{ id: 's', createdAt: 1, tabs }]);
});

test('pathnameOf strips search and hash, and removeUrls works across shelves', () => {
  assert.equal(pathnameOf('https://example.com/a/b?x=1#h'), '/a/b');
  assert.equal(pathnameOf('https://example.com'), '/');
  assert.equal(pathnameOf('nonsense'), '');

  const shelves = [
    { id: 'a', tabs: [{ url: 'https://a.example/1' }, { url: 'https://a.example/2' }] },
    { id: 'b', tabs: [{ url: 'https://b.example/1' }] },
  ];
  assert.deepEqual(removeUrls(shelves, ['https://a.example/1', 'https://b.example/1']), [
    { id: 'a', tabs: [{ url: 'https://a.example/2' }] },
  ]);
});

test('parseAiResponse allows up to five tags', () => {
  const tags = ['一', '二', '三', '四', '五', '六'].map((tag) => `"${tag}"`).join(',');
  assert.deepEqual(parseAiResponse(`{"summary":"测试","tags":[${tags}]}`), {
    summary: '测试',
    tags: ['一', '二', '三', '四', '五'],
  });
  assert.equal(AI_MAX_TAGS, 5);
});

test('buildRetrievalPrompt maps every page to an ID and stops at the catalog budget', () => {
  const shelves = [
    {
      id: 'new',
      tabs: [
        { url: 'https://www.grok.com/c/1?utm_source=x', title: 'Grok' },
        { url: 'https://chrome.google.com/webstore/x', title: 'ATO - AI Tab Organizer' },
      ],
    },
    {
      id: 'old',
      tabs: [{ url: 'https://mail.google.com/inbox', title: 'Gmail' }],
    },
  ];
  const result = buildRetrievalPrompt(shelves, '打开所有 Grok');
  assert.equal(result.total, 3);
  assert.equal(result.included, 3);
  assert.deepEqual(
    result.entries.map((entry) => [entry.id, entry.shelfId, entry.host, entry.path]),
    [
      ['T1', 'new', 'grok.com', '/c/1'],
      ['T2', 'new', 'chrome.google.com', '/webstore/x'],
      ['T3', 'old', 'mail.google.com', '/inbox'],
    ]
  );
  assert.match(result.prompt, /用户请求：打开所有 Grok/);
  assert.match(result.prompt, /T1\. Grok（grok\.com\/c\/1）/);
  assert.match(result.prompt, /只使用下面给出的编号/);

  const many = Array.from({ length: AI_MAX_TABS + 1 }, (_, index) => ({
    id: `s${index}`,
    tabs: [{ url: `https://site${index}.example/a`, title: `页面 ${index}` }],
  }));
  const truncated = buildRetrievalPrompt(many, '找页面');
  assert.equal(truncated.included, AI_MAX_TABS);
  assert.equal(truncated.total, AI_MAX_TABS + 1);
  assert.match(truncated.prompt, new RegExp(`档案共有 ${AI_MAX_TABS + 1} 个页面`));
});

test('parseRetrievalResponse validates IDs and accepts fenced JSON', () => {
  assert.deepEqual(
    parseRetrievalResponse(
      '```json\n{"explanation":"Grok 相关","ids":["t2"," T1 ","T9",2,"T1"]}\n```',
      ['T1', 'T2', 'T3']
    ),
    { explanation: 'Grok 相关', ids: ['T2', 'T1'] }
  );
  assert.deepEqual(
    parseRetrievalResponse('{"explanation":"没有","ids":[]}', ['T1']),
    { explanation: '没有', ids: [] }
  );
  assert.equal(parseRetrievalResponse('{"explanation":"x","ids":"no"}', ['T1']), null);
  assert.equal(parseRetrievalResponse('没有 JSON', ['T1']), null);
});

test('looksLikeNaturalQuery treats sentences and action phrases as AI search', () => {
  assert.equal(looksLikeNaturalQuery('Grok'), false);
  assert.equal(looksLikeNaturalQuery('google.com'), false);
  assert.equal(looksLikeNaturalQuery('Chrome扩展'), false);
  assert.equal(looksLikeNaturalQuery('打开所有 Grok'), true);
  assert.equal(looksLikeNaturalQuery('帮我找出临时邮箱'), true);
  assert.equal(looksLikeNaturalQuery('Muse 技能'), true);
  assert.equal(looksLikeNaturalQuery(''), false);
});

test('filterShelves prefers tab-level matches and only falls back to the whole shelf for AI-only tags', () => {
  const tabs = [
    { url: 'https://grok.com/c/1', title: 'Grok 对话' },
    { url: 'https://mail.google.com/inbox', title: 'Gmail' },
    { url: 'https://github.com/muse/skill', title: 'Muse video prompt skill' },
  ];
  const shelf = {
    id: 's',
    createdAt: 1,
    tabs,
    ai: {
      summary: 'Grok 对话、临时邮箱和 Muse 技能',
      tags: ['Grok', '临时邮箱', 'Muse 技能'],
      fingerprint: tabsFingerprint(tabs),
    },
  };

  assert.deepEqual(
    filterShelves([shelf], 'Grok')[0].tabs.map((tab) => tab.title),
    ['Grok 对话']
  );
  assert.deepEqual(
    filterShelves([shelf], '临时邮箱')[0].tabs.map((tab) => tab.title),
    ['Grok 对话', 'Gmail', 'Muse video prompt skill']
  );
});

test('collectHostArchive gathers one host across shelves and liveAi hides stale summaries', () => {
  const shelves = [
    {
      id: 'new',
      createdAt: 2,
      tabs: [
        { url: 'https://www.google.com/search?q=a', title: 'A' },
        { url: 'https://github.com/x', title: 'Repo' },
      ],
    },
    {
      id: 'old',
      createdAt: 1,
      tabs: [{ url: 'https://google.com/maps', title: 'Maps' }],
    },
  ];

  assert.deepEqual(
    collectHostArchive(shelves, 'google.com').map((shelf) => [
      shelf.id,
      shelf.tabs.map((tab) => tab.title),
    ]),
    [
      ['new', ['A']],
      ['old', ['Maps']],
    ]
  );
  assert.deepEqual(collectHostArchive(shelves, 'example.com'), []);

  const tabs = [{ url: 'https://a.example/', title: 'A' }];
  assert.equal(
    liveAi({
      tabs,
      ai: { summary: '摘要', tags: ['A'], fingerprint: tabsFingerprint(tabs) },
    }).summary,
    '摘要'
  );
  assert.equal(
    liveAi({
      tabs,
      ai: { summary: '摘要', tags: ['A'], fingerprint: 'deadbeef' },
    }),
    null
  );
});

test('extractSearchTokens strips action words and keeps the real target', () => {
  assert.deepEqual(extractSearchTokens('打开所有 Grok'), ['grok']);
  assert.deepEqual(extractSearchTokens('打开所有x'), ['x']);
  assert.deepEqual(extractSearchTokens('帮我找出临时邮箱'), ['临时邮箱']);
  assert.deepEqual(extractSearchTokens('open all grok.com'), ['grok.com']);
  assert.deepEqual(extractSearchTokens('Grok'), ['grok']);
});

test('quickRetrieve matches keyword queries locally and skips vague ones', () => {
  const shelves = [
    {
      id: 'new',
      createdAt: 2,
      tabs: [
        { url: 'https://grok.com/c/1', title: 'Grok 对话' },
        { url: 'https://x.com/home', title: 'x.com/home' },
      ],
    },
    {
      id: 'old',
      createdAt: 1,
      tabs: [{ url: 'https://grok.com/c/2', title: 'Grok Bot' }],
    },
  ];

  const grok = quickRetrieve(shelves, '打开所有 Grok');
  assert.deepEqual(
    grok.results.map((item) => item.title),
    ['Grok 对话', 'Grok Bot']
  );
  assert.match(grok.explanation, /本地匹配/);

  const x = quickRetrieve(shelves, '打开所有x');
  assert.deepEqual(
    x.results.map((item) => item.host),
    ['x.com']
  );

  assert.equal(quickRetrieve(shelves, '上周那个讨论标签页管理的帖子'), null);
  assert.equal(quickRetrieve(shelves, '帮我找出和这个任务有关的页面'), null);
});

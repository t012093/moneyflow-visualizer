/*
 * 作ったデータ：いまのデータに無い形（長い文字列、日付の無い項目、こわれた項目、年をまたぐ日時、続けて失敗した情報源など）も、型のとおりに
 * 出るか。同じ作ったデータを、それぞれの画面の部分（home.made・updates.made・find.made・about.made・chat.made）で開く
 */
const { BASE, check } = require('../../lib/kit.cjs');
/** 作ったデータで、その大きさのホームを開く。終わりは done()（コンソールの確かめをして、文脈を閉じる） */
async function openMade(R, size) {
  const { browser, NOW_MS, today } = R;
  const where = `作ったデータ/${size.name}`;
  console.log(`\n== ${where} ==`);
  const day = n => new Date(NOW_MS + 9 * 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);
  const base = { sourceId: 'syn', firstSeen: '2026-11-24T00:00:00.000Z', importance: 50, enriched: 'rules', links: [], summary: '', ministry: '' };
  const fragment = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm#:~:text=%E6%B3%95%E5%BE%8B%E6%A1%88';
  const long = 'https://www.example.go.jp/' + 'a'.repeat(260);
  const synUpdates = {
    generatedAt: '2026-12-31T15:30:00.000Z',
    items: [
      {
        ...base,
        id: 'syn:ai',
        date: today,
        type: 'law',
        theme: 'social',
        importance: 90,
        enriched: 'ai',
        title: '給付金の請求期限を延ばす法案',
        originalTitle: '特定の給付金の支給に関する特別措置法の一部を改正する法律案',
        summary: 'AIが整えた要約です。',
        ministry: '内閣提出の法案',
        amount: '約10億円',
        deadline: day(10),
        stage: { steps: ['提出', '審議', '成立'], index: 1, label: '審議中' },
        qa: { what: '請求できる期限が延びる。', who: '対象の人。', when: '成立すれば来年から。' },
        links: [
          { name: '衆議院 議案経過', url: fragment },
          { name: 'http のリンク', url: 'http://example.go.jp/' },
          { name: 'あぶないリンク', url: 'javascript:alert(1)' }
        ],
        // 資料：http の資料は捨て、知らない種類は「ファイル」、名前が無ければURLの最後から
        docs: [
          { title: '法律案の概要', url: 'https://www.example.go.jp/gaiyo.pdf', kind: 'pdf' },
          { title: 'http の資料', url: 'http://example.go.jp/a.pdf', kind: 'pdf' },
          { title: '新旧対照表', url: 'https://www.example.go.jp/taisho.xlsx', kind: 'sheet' },
          { title: '', url: 'https://www.example.go.jp/x.bin', kind: 'mystery' }
        ],
        // ポイント：捨てた資料を指すものと、文の無いものは出さない。資料の番号は、残った資料に合わせて付け直す
        points: [
          { text: '請求の期限を2年延ばします。', doc: 0, page: 3, quote: '請求期限を二年延長する' },
          { text: '対照表の点です。', doc: 2, page: null, quote: '対照表の文' },
          { text: 'http の資料の点', doc: 1, page: 2, quote: 'x' },
          { text: '', doc: 0, page: 1, quote: 'y' }
        ]
      },
      { ...base, id: 'syn:min', date: today, type: 'news', theme: 'other', importance: 10, title: 'いちばん少ない項目' },
      { ...base, id: 'syn:odd', date: today, type: 'mystery', theme: 'unknown', title: '知らない種類と分野の発表', summary: '要約。', ministry: 'どこかの省', links: [{ name: '発表', url: 'https://example.go.jp/a' }] },
      { ...base, id: 'syn:noise', date: today, type: 'news', theme: 'other', importance: 99, noise: true, title: '人事異動のお知らせ' },
      { ...base, id: 'syn:long', date: day(-1), type: 'news', theme: 'other', title: long, summary: 'X'.repeat(300), ministry: 'M'.repeat(90), amount: '9'.repeat(60) },
      { ...base, id: 'syn:today', date: day(-1), type: 'grant', theme: 'industry', title: 'きょうが締切の補助金', deadline: today, ministry: 'Jグランツ掲載' },
      { ...base, id: 'syn:past', date: day(-2), type: 'grant', theme: 'industry', title: '締切を過ぎた補助金', deadline: day(-1) },
      { ...base, id: 'syn:same', date: day(-2), type: 'law', theme: 'edu', title: '題と同じ正式な名前', originalTitle: '題と同じ正式な名前' },
      { title: 'IDのない、こわれた項目' },
      { ...base, id: 'syn:baddate', date: 'きのう', type: 'news', theme: 'other', title: '日付の読めない項目' },
      'もじれつ',
      null
    ]
  };
  const synBriefing = { date: today, generatedAt: synUpdates.generatedAt, method: 'ai', items: [{ id: 'syn:ai', text: 'AIがまとめた、きょうの動き。' }, { id: 'もう無い', text: '消えた動き' }] };
  const synRun = {
    startedAt: '2026-12-31T15:00:00.000Z',
    finishedAt: '2026-12-31T15:30:00.000Z',
    sources: [
      { id: 'syn', name: 'うまくいった収集元', kind: 'rss', url: 'https://example.go.jp/news.rdf', ok: true, fetched: 1234, added: 5, ms: 800, checkedAt: '2026-12-31T15:29:00.000Z', failures: 0, lastOk: '2026-12-31T15:29:00.000Z' },
      { id: 'ng', name: '失敗した収集元', kind: 'html', url: 'http://example.go.jp/', ok: false, fetched: 0, added: 0, error: 'HTTP 503 ' + 'e'.repeat(120), ms: 30000, checkedAt: '2026-12-31T15:29:30.000Z', failures: 3, lastOk: '2026-12-30T00:00:00.000Z' },
      { id: 'once', name: '1回だけ失敗した収集元', kind: 'html', url: '', ok: false, fetched: 0, added: 0, error: '時間切れ', ms: 30000, failures: 1 },
      { id: 'same', name: '変わっていない収集元', kind: 'rss', url: '', ok: true, fetched: 0, added: 0, unchanged: true, ms: 300, checkedAt: '2026-12-25T03:00:00.000Z' },
      { id: 'jgrants', name: 'APIの収集元', kind: 'api', url: '', ok: true, fetched: 10, added: 0, ms: 5 }
    ],
    totals: { fetched: 1244, added: 5, items: 6 }
  };
  const synDatasets = {
    startedAt: '2026-12-31T14:00:00.000Z',
    finishedAt: '2026-12-31T14:01:00.000Z',
    // held：いま載せている（取り込んだ）数。直近の収集が失敗しても、この数を出す
    sources: [{ id: 'rs', name: '事業のファイル', kind: 'file', url: 'https://rssystem.go.jp/download-csv', ok: false, fetched: 0, added: 0, error: 'HTTP 500', ms: 10, checkedAt: '2026-12-31T14:00:00.000Z', failures: 2, lastOk: '2026-12-01T00:00:00.000Z', held: { projects: 1234, payees: 5678 } }],
    totals: { fetched: 0, added: 0, items: 0 }
  };
  const prefs = '北海道 / 青森県 / 岩手県 / 宮城県 / 秋田県 / 山形県 / 福島県 / 茨城県 / 栃木県 / 群馬県 / 埼玉県 / 千葉県 / 東京都';
  const synJ = {
    generatedAt: synUpdates.generatedAt,
    items: [
      { id: 'j1', title: '上限が億円の補助金', area: '全国', maxAmount: 25000000000, start: day(-10), end: day(40), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/j1' },
      { id: 'j2', title: '地域がたくさんある補助金', area: prefs, maxAmount: 2000000, start: null, end: day(0), employees: '20名以下', url: 'http://example.go.jp/j2' },
      { id: 'j3', title: 'L'.repeat(200), area: 'A'.repeat(120), maxAmount: null, start: null, end: null, employees: null, url: '' },
      { id: 'j4', title: '受付が終わった補助金', area: '東京都', maxAmount: 100, start: null, end: day(-1), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/j4' },
      { id: 'j5', title: 'これから受付の補助金', area: '東京都', maxAmount: 123456789, start: day(5), end: day(400), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/j5' },
      { title: 'IDのない補助金' }
    ]
  };
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP' });
  const json = body => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (url.endsWith('/data/updates/latest.json')) return route.fulfill(json(synUpdates));
    if (url.endsWith('/data/briefing.json')) return route.fulfill(json(synBriefing));
    if (url.endsWith('/data/runs/latest.json')) return route.fulfill(json(synRun));
    if (url.includes('/data/runs/datasets.json')) return route.fulfill(json(synDatasets));
    if (url.endsWith('/data/programs/jgrants.json')) return route.fulfill(json(synJ));
    if (url.endsWith('/data/calendar.json')) return route.fulfill(json([{ date: day(3), when: '', title: 'when のない予定', note: '', updateId: 'syn:ai' }, { title: '日付のない予定' }]));
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  const noOverflow = async label => {
    const m = await page.evaluate(() => {
      const win = window.innerWidth;
      const wide = [];
      if (document.documentElement.scrollWidth > win) {
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (r.right > win + 1 && r.width > 0 && !el.closest('.flow-scroll, .tbl-wrap, .dock')) wide.push(`${el.tagName.toLowerCase()}.${el.className && el.className.baseVal === undefined ? el.className : ''} ${Math.round(r.right)}`);
        }
      }
      return { doc: document.documentElement.scrollWidth, win, wide: wide.slice(0, 6) };
    });
    check(where, `横にはみ出さない：${label}`, m.doc <= m.win, m);
  };
  const go = async view => {
    await page.evaluate(v => {
      window.location.hash = v;
    }, view);
    await page.waitForSelector(`section.view[data-view="${view}"]`);
    await page.waitForTimeout(100);
  };
  await page.goto(BASE + '#home');
  await page.waitForSelector('section.view[data-view="home"]');
  if (await page.locator('#shell.dock-open').count()) await page.click('.dock .icon-btn');
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { where, page, day, go, noOverflow, fragment, synRun, synDatasets, done };
}

module.exports = { openMade };

/*
 * 公募・意見募集の、きょうの状態と、AIが書いた文の札（実データに、作った動きを足して）
 * 同じ動きと案件を、それぞれの画面の部分（updates.calls・chat.calls・flow.calls・search.calls・watch.calls・find.calls・home.calls）で開く。
 *
 * 締切を過ぎた公募・意見募集は、どこでも「…は終了」と、その日（題は発表元の言葉のまま。状態は題の横の印で言う）。
 * 締切の日付の無い公募は、状態を言わない。AIが書いた題・要約・要点は、政策の動きのカードのほかでも（お金の流れの「関連する動き」・さがすの行
 * （動きと、その動きから題を写した追える案件）・ウォッチの案件・待ち受けに合った行・締切の行・前回からの動き・ホームの行・かんたん応答の答え）
 * 「AI要約」の札を付ける（「このサイトについて」の「札のないものは、発表元の文か、人が書いた文です」）。
 * いまの実データにはAIが書いた動きが無いので、1件を足して確かめる。追える案件（matters.json）にも、その動きと、締め切られた意見募集の案件を足す
 * （いまの段階が「意見募集」の案件は、実データにはまだ無い）
 */
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../../date-forms.cjs');
const cases = require('../../lib/cases.cjs');
const { STEP } = require('../../lib/steps.cjs');
const { lookedAt } = require('../../lib/visit.cjs');
const { BASE, HOUR_MS, DAY_MS, check, upFill } = require('../../lib/kit.cjs');
/** 受付中と読めることば */
const NOW_WORDS = /受付中|公募中|意見募集中/;

/** 足す動き（syn）・動きのまとめ（brief）・追える案件（synMatters）と、その題や日付 */
function callFacts(R) {
  const { data, NOW_MS, today } = R;
  const theme = data.budget.use[0].theme;
  const dayAt = n => new Date(Date.parse(today + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
  // 文と一覧の日（「12月20日（日）」。年がちがえば年から：docs/dates.md）
  const dl = ymd => forms.dayText(ymd, today);
  // 見つけた日時は、確かめの「いま」の1時間前（「確認ずみにする」のあとは、前回からの変化にしない）
  const base = { sourceId: 'syn', firstSeen: new Date(NOW_MS - HOUR_MS).toISOString(), date: today, theme, links: [{ name: '発表', url: 'https://www.example.go.jp/syn' }], ministry: '厚生労働省', importance: 60, enriched: 'rules' };
  const AI_T = 'AI題テスト：作った省令案への意見募集';
  const CLOSED_T = 'テストの補助金（三次公募）';
  const syn = [
    // AIが書いた題・要約・要点。意見募集は、あと3日
    { ...base, id: 'syn:ai-call', type: 'system', importance: 100, enriched: 'ai', title: AI_T, summary: 'AIが書いた要約の文です。', qa: { what: 'AIが書いた何が変わる', who: 'AIが書いただれに', when: 'AIが書いたいつ' }, stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, deadline: dayAt(3) },
    // 3日前に締め切られた公募（収集したときの段階の名前は「公募中」のまま）
    { ...base, id: 'syn:closed-call', type: 'grant', importance: 99, title: CLOSED_T, summary: 'Jグランツに掲載された補助金です。', stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' }, deadline: dayAt(-3) },
    // きのう締め切られた意見募集
    { ...base, id: 'syn:closed-comment', type: 'system', importance: 40, title: 'テストの告示案への意見募集', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, deadline: dayAt(-1) },
    // 締切の日付の無い公募（状態は言わない）
    { ...base, id: 'syn:nodate-call', type: 'grant', importance: 30, title: 'テストの締切の書かれていない公募', stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' } }
  ].map(u => ({ ...u, links: [{ name: '発表', url: `https://www.example.go.jp/${u.id}` }] })); // 公式のページは、動きごとに別（同じページの動きは、ホームの「新しい動き」では1つに数える）
  const brief = { date: today, generatedAt: `${today}T00:00:00.000Z`, method: 'rules', items: [{ id: 'syn:ai-call', text: '' }, { id: 'syn:closed-call', text: '' }] };
  // 動きから題と段階を写した案件（国会の議案と同じく、動きと同じID）。いまの段階は「意見募集」
  const matterOf = u => ({ id: u.id, title: u.title, type: u.type, theme: u.theme, steps: u.stage.steps, cur: u.stage.index, ...(u.summary ? { summary: u.summary } : {}), events: [{ date: today, at: 0, text: u.title, updateId: u.id, links: u.links }], links: u.links, updateIds: [u.id], origin: 'bill', updatedAt: today });
  // 未定の点の札を見る案件：同じ段階に、AIが整理した点（by: 'ai'）と、そのあとに人が整理した点を1つずつ（実データの点は、どれも人が整理した点）。
  // 「AIが整理」の札が2つの札のあいだに入るので、どちらの札の印かが、間の広さで分かるかも見る。
  // ウォッチはせず、#watch/案件 で上に出して見る。分野は書かない（お金の流れの「関連する動き」に並ばないように）
  const OPEN_M = 'syn:open-points';
  const OPEN_AI = '作った点：交付の時期';
  const OPEN_HUMAN = '作った点：対象の範囲';
  const openMatter = {
    id: OPEN_M,
    title: '作った案件：未定の点の札',
    type: 'system',
    steps: ['閣議決定', '国会に提出', '成立'],
    cur: 0,
    events: [{ date: today, at: 0, text: '作った案件の閣議決定', links: base.links }],
    open: [
      { q: OPEN_AI, s: '交付時期', at: 1, basis: 'silent', by: 'ai' },
      { q: OPEN_HUMAN, s: '対象', at: 1, basis: 'said', by: 'curated' }
    ],
    links: base.links,
    updateIds: [],
    origin: 'curated',
    updatedAt: today
  };
  const synMatters = [matterOf(syn[0]), matterOf(syn[2]), openMatter];
  // 人が書いた題で、要点のある動き（「AIに聞く」のボタンは、要点のある動きに出る）。データに無ければ、人が書いた実際の動きを写して
  // 要点を足したもの（cases.cjs の humanQaUpdate）を、この確かめの動きのファイルに足す
  const humanQaReal = cases.real(data.updates.items.find(x => x.qa && x.enriched !== 'ai' && !x.noise) || null);
  const humanQaC = humanQaReal ? null : cases.humanQaUpdate(data);
  const humanQa = humanQaReal || (humanQaC && humanQaC.item);
  const COMMENT_T = syn[2].title;
  return { dayAt, dl, AI_T, CLOSED_T, COMMENT_T, OPEN_M, OPEN_AI, OPEN_HUMAN, syn, brief, synMatters, humanQa, humanQaC };
}

/** 作った動きと案件を足したデータで、その大きさの「政策の動き」を開く。終わりは done()（コンソールの確かめをして、文脈を閉じる） */
async function openCalls(R, size) {
  const { browser, today } = R;
  const facts = callFacts(R);
  const { AI_T, OPEN_AI, syn, brief, synMatters, humanQaC } = facts;
  const where = `受付の状態とAIの札/${size.name}`;
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP' });
  // 最後に「ウォッチしたあと、データから消えた」を見るときは、AIが書いた動きと、その案件を外す（gone）。
  // そのあと、案件のファイルも読めなくする（mattersFail。ウォッチの案件は、控えの題だけで出る）
  let gone = false;
  let mattersFail = false;
  const kept = xs => (gone ? xs.filter(x => x.id !== 'syn:ai-call') : xs);
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (url.endsWith('/data/updates/latest.json')) {
      const res = await route.fetch();
      const j = await res.json();
      j.items = [...kept(syn), ...(humanQaC ? [humanQaC.item] : []), ...j.items];
      return route.fulfill({ response: res, json: j });
    }
    if (url.endsWith('/data/matters.json')) {
      if (mattersFail) return route.fulfill({ status: 500, contentType: 'text/plain', body: 'error' });
      const res = await route.fetch();
      const j = await res.json();
      j.items = [...kept(synMatters), ...j.items];
      return route.fulfill({ response: res, json: j });
    }
    if (url.endsWith('/data/briefing.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...brief, items: kept(brief.items) }) });
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    const at = m.location().url || '';
    // 案件のファイルをわざと読めなくしたあとの、その読み込みの失敗は数えない
    if ((m.type() === 'error' || m.type() === 'warning') && !at.startsWith('https://fonts.') && !(mattersFail && at.endsWith('/data/matters.json'))) errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  const go = async hash => {
    await page.evaluate(h => {
      window.location.hash = h;
    }, hash);
    await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
    await page.waitForTimeout(150);
  };
  const inner = async sel => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
  // 行の名前（h3。.row-t は前の形）と、その下の1行（行の部品 Row は .k-sub、ホームの池は h3 の次の p）の文（札の文字は除く）と、札ごとに、その行の始めから札までの文（札が、どの文字のすぐあとにあるか）
  const tagRows = sel =>
    page.locator(sel).evaluateAll(rs =>
      rs.map(r => {
        const plain = el => {
          const c = el.cloneNode(true);
          for (const t of c.querySelectorAll('.up-ai')) t.remove();
          return c.textContent;
        };
        const before = [...r.querySelectorAll('.up-ai')].map(tag => {
          const g = document.createRange();
          g.setStart(tag.closest('.row-t, .row-s, h3, .k-sub, .hm-pr h3+p') || r, 0);
          g.setEndBefore(tag);
          return g.toString();
        });
        return { t: plain(r.querySelector('.row-t, h3')), s: plain(r.querySelector('.row-s, .k-sub, .hm-pr h3+p')), ai: before.length > 0, before };
      })
    );
  /**
   * どの札も、AIが書いた題のすぐあと（「の締切」「が出ました」・日付など、サイトが書いた文の横には付けない）。
   * 題をかぎかっこで囲んだ文（「「題」が出ました」）では、閉じかっこのすぐあと（かっこの中には入れない）
   */
  const afterTitle = rows => rows.every(r => r.before.every(b => b.endsWith(AI_T) || b.endsWith(`${AI_T}」`)));
  // AIに聞く（狭い画面は下のタブの帯から、広い画面はヘッダーのボタンから開く）
  const setDock = async open => {
    if ((await page.locator('#shell.dock-open').count()) === (open ? 1 : 0)) return;
    if (open) await page.click(size.width < STEP.words ? '.tabbar button' : '.hdr .btn-ai');
    else await page.click('.dock .icon-btn');
    await page.waitForSelector(open ? '#shell.dock-open' : '#shell:not(.dock-open)');
  };
  const ask = async q => {
    const before = await page.locator('.dock .msg.ai').count();
    await page.fill('#q', q);
    // 開いたばかりの欄で、フォーカスが動いている途中でも送れるように、キーは入力の欄へ送る
    await page.press('#q', 'Enter');
    await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 }).catch(async e => {
      const now = await page.evaluate(() => ({ typed: document.querySelector('#q')?.value, focus: document.activeElement?.id, busy: document.querySelector('.dock .msgs')?.getAttribute('aria-busy') }));
      throw new Error(`「${q}」の答えが出ない（${JSON.stringify(now)}）：${e.message}`);
    });
    // 答えを出し終えるまで待つ（出しているあいだは、次の質問を送れない）
    await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
    return page.locator('.dock .msg.ai .bub').last().innerText();
  };
  // 読み上げに使う名前は、Chromium の読み上げの木（アクセシビリティツリー）で見る
  const cdp = await context.newCDPSession(page);
  /** sel に合う要素ごとの、Chromium が計算した名前（文書の順） */
  const axNames = async sel => {
    const { result } = await cdp.send('Runtime.evaluate', { expression: `Array.from(document.querySelectorAll(${JSON.stringify(sel)}))` });
    const { result: props } = await cdp.send('Runtime.getProperties', { objectId: result.objectId, ownProperties: true });
    const names = [];
    for (const p of props.filter(x => /^\d+$/.test(x.name)).sort((a, b) => Number(a.name) - Number(b.name))) {
      const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { objectId: p.value.objectId, fetchRelatives: false });
      names.push(nodes[0] && nodes[0].name ? nodes[0].name.value : '');
    }
    await cdp.send('Runtime.releaseObject', { objectId: result.objectId });
    return names;
  };
  /** 題のボタン（sel）ごとに、題の文（中の札の文字は除く）・札がボタンの中にあるか・Chromium の名前 */
  const lkRows = async sel => {
    const names = await axNames(sel);
    const rows = await page.locator(sel).evaluateAll(bs =>
      bs.map(b => {
        const c = b.cloneNode(true);
        for (const t of c.querySelectorAll('.up-ai')) t.remove();
        return { t: c.textContent, tag: !!b.querySelector('.up-ai') };
      })
    );
    return rows.map((r, i) => ({ ...r, name: names[i] }));
  };
  // 作ったAIの文（題・要約・要点・AIが整理した未定の点）。名前や説明がこれを引くなら、AIの印（「AI要約」「［AI要約］」「AIが整理」）が要る
  const flat = s => s.replace(/\s+/g, '');
  const AI_TEXTS = [AI_T, syn[0].summary.replace(/。$/, ''), ...Object.values(syn[0].qa), OPEN_AI];
  /**
   * いまの画面の読み上げの木の、名前と説明（文字だけの節は除く。リンク・ボタン・見出し・名前の付いた欄など）のうち、作ったAIの文を引くものの数と、
   * AIの印の無いもの。見えていないもの（折りたたまれた中身など）は木に無いので、見ない
   */
  const axAudit = async () => {
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const out = { n: 0, bad: [] };
    for (const x of nodes) {
      if (x.ignored || !x.role || ['StaticText', 'InlineTextBox', 'LineBreak'].includes(x.role.value)) continue;
      for (const [k, v] of [['名前', x.name && x.name.value], ['説明', x.description && x.description.value]]) {
        // 題は句の切れ目ごとに分けて描くので、Chromium の名前には句のあいだに空白が入る。空白を除いてくらべる
        if (!v || !AI_TEXTS.some(s => flat(v).includes(flat(s)))) continue;
        out.n++;
        if (!/AI要約|AIが整理/.test(v)) out.bad.push(`${x.role.value}の${k}「${v.replace(/\s+/g, ' ')}」`);
      }
    }
    return out;
  };
  /** 画面を移る（決まった時間は待たない。その画面と、待つもの（sel）が出るまで待つ） */
  const visit = async (hash, sel) => {
    await page.evaluate(h => {
      window.location.hash = h;
    }, hash);
    await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
    await page.waitForSelector(sel, { timeout: 8000 }).catch(() => undefined);
  };
  await page.goto(BASE + '#updates');
  await page.waitForSelector('section.view[data-view="updates"]');
  if (await page.locator('#shell.dock-open').count()) await page.click('.dock .icon-btn');
  const card = id => `[id="up-${id}"]`;
  /** 「いま見ている画面」の1行（札の数と、札の前までの文）と、質問の例 */
  const ctxNow = () =>
    page.evaluate(() => {
      const b = document.querySelector('.dock .ctx b');
      const tag = b.querySelector('.up-ai');
      const g = document.createRange();
      g.setStart(b, 0);
      if (tag) g.setEndBefore(tag);
      return {
        line: b.textContent,
        before: tag ? g.toString() : null,
        tags: b.querySelectorAll('.up-ai').length,
        mark: tag ? { tag: tag.tagName, href: tag.getAttribute('href'), name: tag.getAttribute('aria-label') } : null,
        sugg: [...document.querySelectorAll('.dock .sugg button')].map(x => x.textContent)
      };
    });
  /**
   * 札のうち、リンクやボタンの中に無いのに、札の説明（#about/about-rules）へのリンクでないもの（その札からは、説明へ行けない）。
   * 「このサイトについて」の札の説明の中で見せている札（説明そのもの）は除く
   */
  const loneMarks = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.up-ai')]
        .filter(t => !t.closest('#about-rules') && !(t.parentElement && t.parentElement.closest('a, button')) && !(t.matches('a') && t.getAttribute('href') === '#about/about-rules'))
        .map(t => `${(t.closest('[id]') || {}).id || ''} ${t.tagName}「${t.textContent}」`)
    );
  /** 画面のボタン（sel）で聞く：聞いた文（自分の吹き出し）・答え・そのときのアドレスと「いま見ている画面」の1行 */
  const pressAsk = async sel => {
    // 狭い画面では、開いた「AIに聞く」が画面をおおうので、閉じてから押す（押すと開く）
    await setDock(false);
    const before = await page.locator('.dock .msg.ai').count();
    await page.locator(sel).first().click();
    await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
    await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
    await page.waitForSelector('.dock .ctx b');
    return {
      q: (await page.locator('.dock .msg.user').last().innerText()).trim(),
      a: await page.locator('.dock .msg.ai .bub').last().innerText(),
      hash: await page.evaluate(() => decodeURIComponent(location.hash)),
      ...(await ctxNow())
    };
  };

  // 読み上げの名前（Chromium）の見回り：AIが書いた題・要約・要点や、AIが整理した点を引く名前と説明に、AIの印があるか。
  // 見るのは、ホーム・政策の動き（一覧と、開いた動き）・さがす・ウォッチ（一覧、ウォッチ中の案件、上に出した案件）・制度をさがす・お金の流れ・
  // AIに聞く（答えのあと）。制度をさがすは、いまは作った動きを出さない画面なので、引く名前が無いこと（0）も合格
  const tour = async (hash, sel) => {
    await visit(hash, sel);
    const a = await axAudit();
    check(where, `読み上げの名前（Chromium）：#${decodeURIComponent(hash)} の、AIが書いた文を引く名前と説明に、AIの印`, (hash === 'find' || a.n > 0) && a.bad.length === 0, a);
  };

  /** 作った動きをウォッチに足す（政策の動きのカードのボタンで。控えの題の印も、ボタンを押したときに残る）。AIが書いた動きは、締切もウォッチする（締切の行を見る） */
  const watchCall = async id => {
    await go('updates');
    await upFill(page, 'テスト');
    await page.locator(`${card(id)} .up-h`).click();
    await page.locator(`${card(id)} .up-acts button:has-text("ウォッチする")`).click();
    if (id === 'syn:ai-call') await page.locator(`${card(id)} .up-acts button:has-text("締切をウォッチ")`).click();
    await page.locator(`${card(id)} .up-h`).click();
    await upFill(page, '');
  };
  /** ウォッチの待ち受けに、ことばを1つ保存する */
  const standFor = async word => {
    await go('watch');
    await page.fill('#standInput', word);
    await page.press('#standInput', 'Enter');
    await page.click('#v-watch .w-draft button:has-text("保存する")');
    await page.waitForSelector('#w-stand .ws .k-when', { timeout: 8000 }).catch(() => undefined);
  };
  /** 前回見たのを20日前にして読み込み直す：前回からの変化（ウォッチ・ホーム）に、行が出る */
  const seenBack = async () => {
    await lookedAt(page, new Date(Date.parse(today + 'T03:00:00Z') - 20 * DAY_MS).toISOString());
    await page.reload();
    await page.waitForSelector('section.view[data-view="watch"]');
    await page.waitForSelector('#w-moved .w-mv', { timeout: 8000 }).catch(() => undefined);
  };
  // ウォッチしたあと、AIが書いた動き（と、その題を写した案件）がデータから消えたとき：ウォッチの控えの題だけが残る。
  // 控えた題がAIの題なら（控えの印 ai）、締切の行・「いまのデータには見当たりません」の案件・ホームの行・チャットの締切の行にも札
  const vanish = async () => {
    gone = true;
    await page.evaluate(() => (window.location.hash = 'watch'));
    await page.reload();
    await page.waitForSelector('section.view[data-view="watch"]');
    await page.waitForSelector('[id="wm-syn:ai-call"] .k-sub:has-text("いまのデータには見当たりません")', { timeout: 8000 }).catch(() => undefined);
  };
  // さらに、案件のファイルが読めないとき：ウォッチの案件は、控えの題だけで「この案件の中身を読み込めませんでした」。
  // 控えた題がAIの題なら（控えの印 ai）、その題にも、かんたん応答のウォッチの一覧と「その後どうなった？」の答えにも札
  const failMatters = async () => {
    mattersFail = true;
    await page.evaluate(() => (window.location.hash = 'watch'));
    await page.reload();
    await page.waitForSelector('section.view[data-view="watch"]');
    await page.waitForSelector('[id="wm-syn:ai-call"][aria-busy="false"]', { timeout: 15000 }).catch(() => undefined);
  };
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return {
    ...facts, where, page, go, inner, visit, card,
    tagRows, afterTitle, axNames, lkRows, axAudit, tour, loneMarks,
    setDock, ask, ctxNow, pressAsk,
    watchCall, standFor, seenBack, vanish, failMatters, done
  };
}

module.exports = { NOW_WORDS, callFacts, openCalls };

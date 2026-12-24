/*
 * 公募の動きと、同じ公募の人が確かめた制度の、締切より前に済ませる手順の期限（時計を、期限の前の日・当日・次の日に）
 * 同じ動きと制度を、それぞれの画面の部分（updates.cutoffs・flow.cutoffs・chat.cutoffs・watch.cutoffs・watch.cutoffChips）で開く。
 *
 * 同じ公募の制度（lib/callProgram.ts：同じJグランツの補助金のページか、同じ公式・申請のページで、しかも同じ回。制度の締切が動きの締切と同じ日）に
 * 手順の期限があれば、動きの状態の印は公式の状態（「公募中」）のまま、期限までは期限の札、期限を過ぎたら「依頼済みの人だけ」の印と
 * 「…で締め切られました。すでに依頼した人だけが申請できます。」（制度をさがすと同じことば）を、動きのカード・お金の流れの関連する動き・
 * かんたん応答で言う。カードから1回押すと、その制度（#find/<ID>）。同じ動きをウォッチすると、ウォッチの案件のカードも同じ印と期限の1行
 * （そこから1回押すと、その制度）で、かんたん応答の「その後どうなった？」「いま何をウォッチしている？」も同じ期限のことを言う。
 * さがすの行は scripts/browser-check-search.cjs で見る
 */
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../../date-forms.cjs');
const cases = require('../../lib/cases.cjs');
const { STEP } = require('../../lib/steps.cjs');
const { BASE, SIZES, DAY_MS, check, daysUntil } = require('../../lib/kit.cjs');
const CALL_STEP = { 公募中: 'call', 公募: 'call', 意見募集: 'comment' };
const callKindOf = u => (u.stage ? CALL_STEP[u.stage.steps[u.stage.index]] || CALL_STEP[u.stage.label] || null : null);
const jgIdOf = url => (/\/subsidy\/([A-Za-z0-9]+)/.exec(url || '') || [])[1] || null;

const where0 = '公募の動きと制度の手順の期限';
/**
 * 確かめる動き（u）と、同じ公募の制度（p）、動きの分野の予算の使いみち（use）、時計の日・大きさ・色の組（runs。見られるものが無ければ空）。
 * データに無ければ作る。どの部分も同じものを使う（えらぶのは1回だけ）
 */
let chosen = null;
function cutoffCase(R) {
  if (chosen) return chosen;
  const { data, today } = R;
  // lib/callProgram.ts と同じ決まり（ウォッチの索引の「同じ補助金」は、Jグランツの補助金のページの番号で見る。
  // どちらの決まりでも、同じ回（lib/updates.ts の sameRound：制度の締切が、動きの締切と同じ日）のものだけ）
  const progOfCall = u => {
    if (callKindOf(u) !== 'call' || !u.deadline) return null;
    const urls = new Set(u.links.map(l => l.url));
    const ids = new Set(u.links.map(l => jgIdOf(l.url)).filter(Boolean));
    return data.programs.find(p => p.deadline === u.deadline && ([p.link, ...(p.sources || [])].some(l => l && ids.has(jgIdOf(l.url))) || (p.link && urls.has(p.link.url)) || (p.apply && urls.has(p.apply.url)))) || null;
  };
  const firstCut = (u, p) => [...(p.cutoffs || [])].sort((a, b) => (a.date < b.date ? -1 : 1)).find(c => c.date < p.deadline && c.date < u.deadline) || null;
  // お金の流れの関連する動きも見るので、動きの分野に、予算の使いみちがあるもの
  const useOf = u => data.budget.use.find(x => x.theme === u.theme) || null;
  const realPick = cases.real(
    data.updates.items
      .filter(u => !u.noise && u.deadline)
      .map(u => ({ u, p: progOfCall(u) }))
      .find(({ u, p }) => p && p.status !== 'closed' && p.deadline && firstCut(u, p) && useOf(u))
  );
  // データに無ければ、公募中の実際の動きと手順の期限のある実際の制度を写して作り（cases.cjs の callWithCutoff）、どの文脈でも、
  // 制度のファイルと動きのファイルに足して答える
  const callC = realPick ? null : cases.callWithCutoff(data, today, data.budget.use.map(x => x.theme));
  const pick = realPick || (callC && { u: callC.item, p: callC.program });
  cases.ran(where0, '公募の動きの印・カード・関連する動き・かんたん応答で、手順の期限の前とあと', pick && pick.u, '同じ公募の制度に手順の期限があり、分野に予算の使いみちがある、公募中の動きが、データに無い', callC && callC.from);
  /** 作った場合は、制度のファイルを答え、動きのファイルに作った動きを足す（route の中で、ほかの書きかえの前に呼ぶ。答えたら true） */
  const callServe = (route, url) => (callC && url.endsWith('/data/programs/curated.json') ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(callC.files['programs/curated.json']) }).then(() => true) : Promise.resolve(false));
  const callItems = items => (callC ? [...items, callC.item] : items);
  if (!pick) check(where0, '公募の動きの印・カード・関連する動き・かんたん応答で、手順の期限の前とあと（作った場合）：データから、作るもとの動きと制度が見つかる', false, '公募中の動きか、手順の期限のある制度が無い');
  if (!pick) return (chosen = { runs: [] });
  const { u, p } = pick;
  const cut0 = firstCut(u, p);
  const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
  const days = [addDays(cut0.date, -1), cut0.date, addDays(cut0.date, 1)];
  const use = data.budget.use.find(x => x.theme === u.theme) || null;
  console.log(`\n${where0}：${u.id}（${u.title}）と ${p.id}、期限 ${cut0.date}（${cut0.what}）、時計 ${days.join(' / ')}`);
  const runs = [
    ...days.map(day => ({ day, size: SIZES[0], scheme: 'light' })),
    ...[days[0], days[2]].map(day => ({ day, size: SIZES[1], scheme: 'dark' })),
    // いちばん狭い幅でも、印と期限の1行がはみ出さない（期限の前は、関連する動きの行がいちばん長い）
    ...[days[0], days[2]].map(day => ({ day, size: { name: '320', width: 320, height: 700 }, scheme: 'light' }))
  ];
  return (chosen = { u, p, use, days, runs, callServe, callItems });
}

/** その日（day）の期限のこと：まだなら next（残りの日数つき）、過ぎたら passed。文は、その日の時計で書く */
function cutoffOn(R, { day, size, scheme }) {
  const { p } = cutoffCase(R);
  const where = `${where0} ${day}/${size.name}/${scheme}`;
  // 文の中の日付は、その回の時計の日から書く（docs/dates.md：同じ年なら「12月31日（木）」、ちがう年なら「2026年12月31日（木）」）
  const md = ymd => forms.dayText(ymd, day);
  const dlOn = (ymd, day) => forms.dayText(ymd, day);
  const flat = t => t.replace(/\s+/g, '');
  const nextText = c => (c.left === 0 ? `${c.what}は、きょう${md(c.date)}まで` : `${c.what}は${md(c.date)}まで（あと${c.left}日）`);
  /** 手順の期限の1文：「…の発行依頼は、12月31日（木）まで。あと1日です。」 */
  const nextChip = c => `${c.what}は、${md(c.date)}まで。${c.left === 0 ? 'きょうが最後の日です。' : `あと${c.left}日です。`}`;
  // その日の期限（制度をさがすの cutoffOf と同じ：期限の日までは「まだ」、次の日から「過ぎた」）
  const cuts = [...p.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1));
  const nx = cuts.find(c => c.date >= day);
  const next = nx ? { ...nx, left: daysUntil(day, nx.date) } : null;
  const passed = cuts.filter(c => c.date < day).pop() || null;
  return { where, next, passed, md, dlOn, flat, nextText, nextChip };
}

/** 時計をその日に止めて、動きのカード（#updates/<ID>）を開く。終わりは done()（コンソールの確かめをして、文脈を閉じる） */
async function openCutoff(R, run) {
  const { browser } = R;
  const { u, days, callServe, callItems } = cutoffCase(R);
  const { day, size, scheme } = run;
  const texts = cutoffOn(R, run);
  const { where, passed, md } = texts;
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' });
  // お金の流れの関連する動きは、その分野の、14日以内の重要度の高い2件。この動きをそこに出すために、確かめの中だけで、日付を期限の前の日、重要度を100にする
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (await callServe(route, url)) return;
    if (!url.endsWith('/data/updates/latest.json')) return route.continue();
    const res = await route.fetch();
    const j = await res.json();
    j.items = callItems(j.items).map(x => (x.id === u.id ? { ...x, date: days[0], importance: 100 } : x));
    return route.fulfill({ response: res, json: j });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  await page.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
  const wide = () => page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: document.documentElement.clientWidth }));
  const card = `[id="up-${u.id}"]`;
  await page.goto(BASE + '#updates/' + encodeURIComponent(u.id));
  await page.waitForSelector(`${card} .up-stage`);
  if (size.width < STEP.dock && (await page.locator('#shell.dock-open').count())) {
    await page.click('.dock .icon-btn');
    await page.waitForSelector('#shell:not(.dock-open)');
  }
  /**
   * 期限を過ぎたことの1文（.up-cut .fd-cutpast）の日付と短いかっこ書き（「12月4日」「（様式4）」）は、狭い画面でも途中で折れない：
   * 折らない囲み（.up-nw）に入り、それぞれ1つの四角に収まる。期限の日付と、文の中の短いかっこ書きは、どれもその囲みの中
   */
  const pastWhole = async sel => {
    const ps = await page.locator(`${sel} .up-cut .fd-cutpast`).evaluateAll(els =>
      els.map(p => {
        const nws = [...p.querySelectorAll('.up-nw')];
        return { text: p.textContent, kept: nws.map(s => s.textContent), broken: nws.filter(s => s.getClientRects().length !== 1).map(s => s.textContent) };
      })
    );
    const p0 = ps[0];
    // 日付の曜日（「（木）」）は日付の囲みの中なので、短いかっこ書きは日付を除いた文から拾う
    const want = p0 ? [md(passed.date), ...(p0.text.split(md(passed.date)).join('').match(/（[^（）]{1,10}）/g) || [])] : [];
    return { ok: ps.length === 1 && want.every(w => p0.kept.includes(w)) && p0.broken.length === 0, want, ps };
  };
  // 同じ動きを、カードの「ウォッチする」でウォッチの案件にする：ウォッチの案件の行も、動きの行と同じことばと、題の下の期限の1行
  const watchIt = async () => {
    await page.goto(BASE + '#updates/' + encodeURIComponent(u.id));
    await page.waitForSelector(`${card} .up-acts`);
    if (size.width < STEP.dock && (await page.locator('#shell.dock-open').count())) {
      await page.click('.dock .icon-btn');
      await page.waitForSelector('#shell:not(.dock-open)');
    }
    await page.locator(`${card} .up-acts button:has-text("ウォッチする")`).first().click();
    await page.evaluate(() => (window.location.hash = 'watch'));
    const wcard = `li[id="wm-${u.id}"]`;
    await page.waitForSelector(`${wcard} .k-when`, { timeout: 8000 }).catch(() => undefined);
    return wcard;
  };
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { ...texts, page, card, wide, pastWhole, watchIt, done };
}

module.exports = { cutoffCase, cutoffOn, openCutoff };

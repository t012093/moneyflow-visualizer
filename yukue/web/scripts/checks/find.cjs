/*
 * 部分「find」：制度をさがす（すべての制度・あなたに合う制度・受付中の補助金（Jグランツ））。
 */
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { STEP } = require('../lib/steps.cjs');
const { SHOTS, SIZES, DAY_MS, check, skip, LIVE, spyLive, liveLog, settleSay, listedGrants, norm, progRules } = require('../lib/kit.cjs');
const { openCalls } = require('./shared/calls.cjs');
const { openNoGrants } = require('./shared/late.cjs');
const { openMade } = require('./shared/made.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');
const { revealStops } = require('./shared/reveal.cjs');
/** 制度をさがす：設定がないとき → 例（会社員）→ 例（事業主）→ 答えると分かること → 従業員の数を変える → Jグランツ */
async function walk(v) {
  const { where, size, data, today, pinned, go, noOverflow, text, count, shot, caseOf } = v;
  let page = await v.open();
  v.onPage(p => (page = p));
  await go('find');
  const names = () => page.locator('#v-find .prog-name').allInnerTexts();
  const allNames = await names();
  check(where, 'すべての制度', allNames.length === data.programs.length, allNames.length);
  check(where, '設定がないときは「あなたに合う制度」を出さない', (await count('#v-find .seg button:has-text("あなたに合う制度")')) === 0, undefined);
  check(where, '設定がないときは、段階の印を出さない', (await count('#v-find .fd-lv')) === 0, undefined);
  await page.click('#v-find .chips[aria-label="立場"] button:has-text("NPO・団体")');
  check(where, '立場で絞る', (await names()).length === data.programs.filter(p => p.aud.includes('npo')).length, await names());
  await page.click('#v-find .chips[aria-label="立場"] button:has-text("すべて")');
  check(where, '制度をさがす：「サンプル」と書かない', !(await text('#v-find')).includes('サンプル'), undefined);
  // 例でためす：子育て中の会社員（設定がまだの人への案内は、狭い画面（760px 未満）では1行にたたんであるので、開いてから押す。
  // 広い画面では、はじめから開いている）
  if (size.width < STEP.phone) {
    check(where, '設定がないときの案内は、1行にたたんである（押すと開く）', (await page.locator('#v-find .fd-invite-t[aria-expanded="false"]').count()) === 1 && !(await page.locator('#v-find .fd-invite-b').isVisible()), undefined);
    await page.click('#v-find .fd-invite-t');
  } else check(where, '設定がないときの案内は、広い画面でははじめから開いている（押すとたためる）', (await page.locator('#v-find .fd-invite-t[aria-expanded="true"]').count()) === 1 && (await page.locator('#v-find .fd-invite-b').isVisible()), undefined);
  await page.click('#v-find button:has-text("例でためす：子育て中の会社員")');
  await page.waitForSelector('#v-find .seg button[aria-pressed="true"]:has-text("あなたに合う制度")');
  const person = await names();
  check(where, '例（会社員）：あなたに合う制度が上に並ぶ', person[0] === '児童手当' && person.length === data.programs.length, person.slice(0, 4));
  // 並べ方：段階 → 動くべき日の近い順（先に済ませる手順の期限がまだなら、その日。なければ締切）
  //   → 締切のないもの → 先の手順の期限を過ぎたもの → 受付が終わったもの・締切を過ぎたもの → データの順。数や条件は年ごとに変わるので、画面のなかのつじつまを見る
  const LVS = ['high', 'when', 'later', 'maybe', 'no'];
  const progOf = id => data.programs.find(p => p.id === id);
  const { isOverP, actByP, dueRank } = progRules(today);
  const cardOrder = () =>
    page.evaluate(lvs => [...document.querySelectorAll('#v-find .fd-card')].map(a => ({ id: a.id.slice(5), lv: lvs.find(l => a.classList.contains(l)) || '', over: a.classList.contains('over') })), LVS);
  const inOrder = list =>
    list.every((x, i) => {
      if (!i) return true;
      const a = list[i - 1];
      const pa = progOf(a.id);
      const pb = progOf(x.id);
      if (a.lv !== x.lv) return LVS.indexOf(a.lv) < LVS.indexOf(x.lv);
      if (dueRank(pa) !== dueRank(pb)) return dueRank(pa) < dueRank(pb);
      if (dueRank(pa) === 0 && actByP(pa) !== actByP(pb)) return actByP(pa) < actByP(pb);
      return data.programs.indexOf(pa) < data.programs.indexOf(pb);
    });
  const pOrder = await cardOrder();
  check(where, '例（会社員）：並べ方（段階 → 締切の近い順 → データの順）', pOrder.length === data.programs.length && inOrder(pOrder), pOrder.map(x => `${x.lv}:${x.id}`));
  check(where, '受付が終わった制度・締切を過ぎた制度だけに「終わった」印', pOrder.every(x => x.over === isOverP(progOf(x.id))), pOrder.filter(x => x.over).map(x => x.id));
  // 段階ごとの数（絞りこみの札）
  const chipCount = async lv => Number(await page.locator(`#v-find .fd-chips button:has(.fd-mk.${lv}) b`).innerText());
  const pCounts = {};
  for (const lv of LVS) pCounts[lv] = await chipCount(lv);
  check(
    where,
    '段階ごとの数：合計は制度の数、カードの印と同じ',
    LVS.reduce((n, lv) => n + pCounts[lv], 0) === data.programs.length && LVS.every(lv => pCounts[lv] === pOrder.filter(x => x.lv === lv).length) && Number(await text('#v-find .fd-chips button.all b')) === data.programs.length,
    pCounts
  );
  const pick = LVS.find(lv => lv !== 'high' && lv !== 'no' && pCounts[lv] > 0) || 'high';
  await page.click(`#v-find .fd-chips button:has(.fd-mk.${pick})`);
  check(
    where,
    `段階で絞る（${pick}）：押した状態を伝え、その段階のカードだけ`,
    (await page.locator(`#v-find .fd-chips button:has(.fd-mk.${pick})`).getAttribute('aria-pressed')) === 'true' && (await count('#v-find .fd-card')) === pCounts[pick] && (await count(`#v-find .fd-card.${pick}`)) === pCounts[pick],
    await count('#v-find .fd-card')
  );
  await page.click('#v-find .fd-chips button.all');
  check(where, '例（会社員）：対象外は折りたたむ', (await text('#v-find details.more summary')) === `対象外の見込みの制度（${pCounts.no}件）` && pCounts.no >= 1, await text('#v-find details.more summary'));
  check(where, 'めやすであることを、一覧の上に1回だけ', (await count('#v-find .fd-note')) === 1 && (await text('#v-find .fd-note')).includes('担当の窓口が決めます'), undefined);
  const highNames = () => page.locator('#v-find .fd-card.high .prog-name').allInnerTexts();
  const audOf = name => (data.programs.find(p => p.name === name) || { aud: [] }).aud;
  check(where, '例（会社員）：判定の段階が付く', (await count('#v-find .fd-lv')) === data.programs.length && pCounts.high >= 1, pCounts.high);
  check(where, '例（会社員）：対象の可能性が高いのは、個人・子育て世帯向けの制度だけ', (await highNames()).every(n => audOf(n).some(a => a === 'person' || a === 'family')), await highNames());
  check(where, '設定の要約', (await text('#v-find .pf-bar')).includes('個人 ・ 東京都 ・ 子ども：小・中学生 ・ 会社員・公務員'), await text('#v-find .pf-bar'));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.profile')));
  check(where, '設定はこのブラウザーに保存する（yukue.profile）', saved && saved.kind === 'person' && saved.pref === '東京都', saved);
  // カード：理由は3つまで。くわしい条件・自分で確かめること・公式ページ（確かめた日）・申請のしかたは、1回押すと開く
  // 確かめた日は、文と一覧の日の形（「12月2日（水）」。年がちがえば年から：docs/dates.md）
  const fullDate = ymd => forms.dayText(ymd, today);
  const cards = await page.evaluate(() => [...document.querySelectorAll('#v-find .fd-card')].map(a => ({ id: a.id.slice(5), ticks: a.querySelectorAll('.fd-ticks li').length, more: !!a.querySelector('.fd-tmore') })));
  check(where, 'カード：理由は3つまで見せる', cards.every(c => c.ticks <= 3), cards.filter(c => c.ticks > 3));
  const cp = data.programs.find(p => p.id === pOrder[0].id);
  const card = `[id="prog-${cp.id}"]`;
  check(where, 'カード：金額を大きく、締切か受付の状態', (await text(`${card} .fd-amt`)).startsWith(cp.amt) && (await count(`${card} .prog-top .fd-due, ${card} .prog-top .st`)) === 1, await text(`${card} .prog-top`));
  const tab = name => page.locator(`${card} .fd-tabs button:has-text("${name}")`);
  await tab('くわしい条件').click();
  check(
    where,
    'カード：くわしい条件（公式ページに書かれている条件）',
    (await tab('くわしい条件').getAttribute('aria-expanded')) === 'true' && (await count(`${card} .fd-pane ul li`)) === (cp.criteria || []).length && (await text(`${card} .fd-pane`)).includes(cp.who),
    await count(`${card} .fd-pane ul li`)
  );
  await noOverflow('find（カードを開く）');
  await shot('find-card');
  if ((cp.confirm || []).length) {
    await tab('自分で確かめること').click();
    check(where, 'カード：自分で確かめること', (await count(`${card} .fd-pane li`)) === new Set(cp.confirm).size && (await tab('くわしい条件').getAttribute('aria-expanded')) === 'false', undefined);
  } else skip(where, 'カード：自分で確かめること', `はじめの制度（${cp.id}）に、自分で確かめることが無い`);
  await tab('公式ページ').click();
  const srcLinks = await page.locator(`${card} .fd-pane a.srcl`).evaluateAll(as => as.map(a => ({ href: a.getAttribute('href'), target: a.getAttribute('target') })));
  const wantSrc = new Set([...(cp.sources || []), cp.link].map(l => l.url).filter(u => u.startsWith('https://'))).size;
  check(
    where,
    'カード：公式ページ（新しいタブ）と、確かめた日',
    srcLinks.length === wantSrc && srcLinks.every(l => l.href.startsWith('https://') && l.target === '_blank') && (await text(`${card} .fd-checked`)) === `公式ページで確かめた日：${fullDate(cp.checkedAt)}`,
    { srcLinks, checked: await text(`${card} .fd-checked`) }
  );
  await tab('申請のしかた').click();
  check(where, 'カード：申請のしかた', (await text(`${card} .fd-pane`)).includes(cp.apply ? cp.apply.where : '公式ページで確かめてください'), undefined);
  await tab('申請のしかた').click();
  check(where, 'カード：もう一度押すと閉じる', (await count(`${card} .fd-pane`)) === 0, undefined);
  await noOverflow('find（あなたに合う制度）');
  await shot('find-match');
  // 設定を消して、もう1つの例（同じ案内のボタンから。設定の無い、新しい文脈で）
  page = await v.open();
  await go('find');
  if (size.width < STEP.phone) await page.click('#v-find .fd-invite-t');
  await page.click('#v-find button:has-text("例でためす：創業2年の個人事業主")');
  await page.waitForSelector('#v-find .seg button[aria-pressed="true"]:has-text("あなたに合う制度")');
  await go('me');
  // 答えると分かること：設定がまだの項目を、マイページのその項目へのリンクで
  await page.fill('#pf-staff', '');
  await go('find');
  const askHrefs = await page.locator('#v-find .fd-asks a').evaluateAll(as => as.map(a => a.getAttribute('href')));
  check(where, '答えると分かること：設定がまだの項目へのリンク', askHrefs.includes('#me/staff') && askHrefs.every(h => /^#me\/(kids|work|koyo|income|bform|industry|years|staff|aims|oform)$/.test(h)) && new Set(askHrefs).size === askHrefs.length, askHrefs);
  await page.click('#v-find .fd-asks a[href="#me/staff"]');
  await page.waitForSelector('section.view[data-view="me"]');
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'pf-staff', null, { timeout: 3000 }).catch(() => {});
  check(where, '答えると分かること：押すと、マイページのその項目にフォーカスを移す', await page.evaluate(() => document.activeElement && document.activeElement.id === 'pf-staff'), await page.evaluate(() => document.activeElement && document.activeElement.id));
  await page.fill('#pf-staff', '3');
  await page.click('#v-me button:has-text("合う制度を見る")');
  await page.waitForSelector('section.view[data-view="find"]');
  const biz = await names();
  check(where, '例（事業主）：一覧が入れ替わる', audOf(biz[0]).includes('biz') && JSON.stringify(biz) !== JSON.stringify(person), biz.slice(0, 4));
  check(where, '例（事業主）：対象の可能性が高いのは、事業者向けの制度だけ', (await count('#v-find .fd-card.high')) >= 1 && (await highNames()).every(n => audOf(n).includes('biz')), await highNames());
  const bOrder = await cardOrder();
  check(where, '例（事業主）：並べ方（段階 → 締切の近い順 → データの順）', bOrder.length === data.programs.length && inOrder(bOrder), bOrder.map(x => `${x.lv}:${x.id}`));
  const overCards = bOrder.filter(x => x.over);
  // 受付が終わった札は、日によっては折りたたんだ「対象外の見込みの制度」の中にある（描かれていないので innerText は空）。中身の文字で見る
  const rawText = async sel => ((await page.locator(sel).first().textContent()) || '').trim();
  for (const x of overCards.slice(0, 2)) {
    const sel = `[id="prog-${x.id}"]`;
    check(
      where,
      `受付が終わった制度（${x.id}）：「受付終了」か「締切を過ぎました」と書き、申請の準備・締切のウォッチを出さない`,
      /^(受付終了|締切を過ぎました)$/.test(await rawText(`${sel} .fd-due`)) && (await count(`${sel} .prog-act button:has-text("申請の準備をする")`)) === 0 && (await count(`${sel} .prog-act button:has-text("締切をウォッチ")`)) === 0 && !(await rawText(`${sel} .prog-top`)).includes('受付中'),
      await rawText(`${sel} .prog-top`)
    );
  }
  const many = (await page.evaluate(() => [...document.querySelectorAll('#v-find .fd-card')].filter(a => a.querySelector('.fd-tmore')).map(a => a.id)))[0];
  if (many) {
    const before = await count(`[id="${many}"] .fd-ticks li`);
    await page.click(`[id="${many}"] .fd-tmore`);
    check(where, 'カード：「理由をすべて見る」で残りの理由を出す', (await count(`[id="${many}"] .fd-ticks li`)) > before && (await page.locator(`[id="${many}"] .fd-tmore`).getAttribute('aria-expanded')) === 'true', before);
  } else skip(where, 'カード：「理由をすべて見る」で残りの理由を出す', '「理由をすべて見る」のある制度のカードが無い');
  await noOverflow('find（事業者）');
  await shot('find-biz');
  // マイページ：項目を変えると、判定が変わる（従業員の数に上限のある制度が、対象外に回る）
  const bizHigh = await highNames();
  const staffCap = data.programs.filter(p => bizHigh.includes(p.name) && (p.rules || []).some(r => r.field === 'staff' && typeof r.max === 'number' && r.max < 30 && (r.otherwise || 'no') === 'no'));
  await go('me');
  await page.fill('#pf-staff', '30');
  await go('find');
  const afterHigh = await highNames();
  check(where, '従業員を30名にすると、従業員の数に上限のある制度は「対象の可能性が高い」から外れる', staffCap.length >= 1 && staffCap.every(p => !afterHigh.includes(p.name)) && afterHigh.length < bizHigh.length, { before: bizHigh, after: afterHigh });
  await go('me');
  await page.fill('#pf-staff', '3');
  // Jグランツ
  await go('find');
  await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
  // 同じ公募の、人が確かめた制度（制度のデータが、その補助金のページを書いていて、締切が同じ日。画面の lib/callProgram.ts の grantProgram）の、
  // 締切より前の手順の期限を過ぎた補助金も、Jグランツの締切までは一覧と数に入れる（ホーム・さがす・このサイトについて・AIのサーバーと同じ数）。
  // そのカードの札と文は、制度のカードと同じ（「依頼済みの人だけ」と、締め切られたことの文。画面の lib/jgrants.ts の held）で、制度のカードへのリンクがある
  const JG_PAGE_ID = /^https:\/\/(?:(?:www\.)?jgrants-portal\.go\.jp\/subsidy|api\.jgrants-portal\.go\.jp\/exp\/v\d+\/public\/subsidies\/id)\/([A-Za-z0-9]+)(?:[/?#]|$)/;
  const jgPageIdsOf = p => {
    const own = (JG_PAGE_ID.exec((p.link && p.link.url) || '') || [])[1];
    return own ? [own] : [...new Set((p.sources || []).map(x => (JG_PAGE_ID.exec(x.url || '') || [])[1]).filter(Boolean))];
  };
  const jgHeldProgOf = (g, programs = data.programs) =>
    programs.find(p => p.status !== 'closed' && !!g.end && p.deadline === g.end && p.deadline >= today && jgPageIdsOf(p).includes(g.id) && (p.cutoffs || []).some(c => c.date < today)) || null;
  const open = listedGrants(data, today);
  const jgHeld = open.filter(g => jgHeldProgOf(g));
  // 一覧のカード（アドレスで指した「この補助金」のカードは数えない）
  const LISTED = '#v-find > .progs > .prog';
  if (!open.length) {
    // 1件も集まっていないのか、集めたが受付中のものがないのかを分けて言う
    const none = await text('#v-find .fd-jg-none .empty');
    const want = data.jgrants.items.length ? `補助金${data.jgrants.items.length.toLocaleString('ja-JP')}件のうち、いま受付中のものはありません` : '補助金は、0件でした';
    check(where, 'Jグランツ：受付中のものが無いときの表示', none.includes(want) && (await count('#v-find .fd-jg-none a.srcl[href="https://www.jgrants-portal.go.jp/"]')) === 1, none);
  } else {
    check(where, 'Jグランツ：60件まで出す', (await count(LISTED)) === Math.min(60, open.length), { got: await count(LISTED), open: open.length });
    check(where, 'Jグランツ：件数', (await text('#v-find .ctrl [role="status"]')) === `${open.length.toLocaleString('ja-JP')}件`, await text('#v-find .ctrl [role="status"]'));
    const links = await page.locator('#v-find .prog a.srcl').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'Jグランツ：リンクは https だけ', links.length > 0 && links.every(h => h.startsWith('https://')), links.slice(0, 2));
    const card = await page.locator(LISTED).first().innerText();
    check(where, 'Jグランツ：上限額と締切', /上限 [\d,.]+(万|億)|上限額の記載なし/.test(card) && /締切\s*((\d{4}年)?\d+月\d+日（[日月火水木金土]）・(あと\d+日|きょうまで)|記載なし)/.test(card), card.slice(0, 200));
    const areas = await page.locator('#jgArea option').allInnerTexts();
    check(where, 'Jグランツ：地域の選択肢はデータから作る', areas.length >= 2 && areas[0] === 'すべての地域', areas.slice(0, 5));
    const area = areas.find(a => a !== 'すべての地域' && a !== '全国') || areas[1];
    await page.selectOption('#jgArea', area);
    const parts = g => (g.area || '').split(/[/／、,，]/).map(s => s.trim());
    const inArea = open.filter(g => parts(g).includes(area)).length;
    check(where, `Jグランツ：地域「${area}」で絞る`, (await count(LISTED)) === Math.min(60, inArea), { got: await count(LISTED), inArea });
    await page.selectOption('#jgArea', '');
    const word = open[0].title.replace(/[【】「」（）()\[\]［］]/g, ' ').split(/\s+/).filter(w => w.length >= 3)[0] || open[0].title.slice(0, 3);
    await page.fill('#jgQ', word);
    const hit = open.filter(g => norm(`${g.title}\n${g.area}`).includes(norm(word))).length;
    check(where, `Jグランツ：キーワード「${word}」で絞る`, (await count(LISTED)) === Math.min(60, hit), { got: await count(LISTED), hit });
    if (pinned != null) await spyLive(page);
    await page.fill('#jgQ', 'このことばはどこにもないはず');
    // 0件の知らせは、どの画面とも同じ形：何をさがしたかを言い、条件をはずすボタンを出す
    check(where, 'Jグランツ：合うものがないとき、何をさがしたかを言う', (await text('#v-find .nr .nr-text')) === '「このことばはどこにもないはず」に合う受付中の補助金は、ありません。', await text('#v-find .nr'));
    // 読み上げの欄にはしない。0件になったときに1回だけ「お知らせ」の欄で言い、0件のまま打ち足しても、どの読み上げの欄の文も変わらない
    // （件数の欄は「0件」のまま）
    if (pinned != null) {
      const nrLive = await page.locator('#v-find .nr').evaluate((el, live) => !!el.closest(live) || !!el.querySelector(live), LIVE);
      await settleSay(page);
      const first = await liveLog(page);
      const nrSaid = first.filter(x => x.at === 'ykSay');
      check(where, 'Jグランツ：0件は読み上げの欄ではなく、0件になったときに1回だけ「お知らせ」の欄で言う', !nrLive && JSON.stringify(nrSaid) === JSON.stringify([{ at: 'ykSay', text: '「このことばはどこにもないはず」に合う受付中の補助金は、ありません。' }]), { nrLive, first });
      await page.focus('#jgQ');
      await page.keyboard.press('End');
      await page.keyboard.type('zzzzzz');
      await page.waitForFunction(() => /zzzzzz」/.test(document.querySelector('#v-find .nr .nr-text').textContent));
      await settleSay(page);
      const typing = (await liveLog(page)).slice(first.length);
      check(where, 'Jグランツ：0件のまま打ち足しても、読み上げの欄の文は変わらない', typing.length === 0, typing);
    }
    await page.click('#v-find .nr .nr-clear:has-text("条件をはずす")');
    await page.waitForSelector('#v-find .nr', { state: 'detached' });
    check(where, 'Jグランツ：「条件をはずす」で一覧に戻り、フォーカスはことばの欄へ', (await page.inputValue('#jgQ')) === '' && (await count(LISTED)) === Math.min(60, open.length) && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'jgQ', await count(LISTED));
    await page.fill('#jgQ', '');
    if (open.length > 60) {
      await page.click('#v-find .feed-more button');
      check(where, 'Jグランツ：もっと見る', (await count(LISTED)) === Math.min(120, open.length), await count(LISTED));
    } else skip(where, 'Jグランツ：もっと見る', `受付中の補助金が60件より多くない（${open.length}件）`);
    await noOverflow('find（Jグランツ）');
    await shot('find-jgrants');
  }
  // データの日に、そういう補助金が無ければ、作った補助金と制度で見る（Jグランツの一覧を開いた、作った場合の文脈で）
  const heldC = await caseOf(
    'Jグランツ：同じ公募の制度の手順の期限を過ぎたものは、一覧と数に入れたまま、札と文が制度のカードと同じ',
    jgHeld[0],
    () => cases.heldGrant(data, today),
    `${today} に、制度の手順の期限を過ぎた補助金が、データに無い`,
    '#find',
    () => page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")')
  );
  for (const g of heldC.files ? [heldC.item] : jgHeld) {
    const p = jgHeldProgOf(g, heldC.files ? heldC.files['programs/curated.json'] : data.programs);
    if (!p) {
      check(where, `Jグランツ：同じ公募の制度の手順の期限を過ぎた補助金（${g.id}）に、結ぶ制度がある`, false, g.id);
      continue;
    }
    const cut = [...p.cutoffs].filter(c => c.date < today).sort((a, b) => (a.date < b.date ? -1 : 1)).pop();
    // 文と一覧の日（「12月16日（水）」：docs/dates.md）
    const mdOf = ymd => forms.dayText(ymd, today);
    // 札の締切は、画面の dayLabel と同じ決まり（データの日と年がちがえば年も付ける。年をまたぐ締切）
    const dayOf = ymd => forms.dayText(ymd, today);
    const flatOf = t => (t || '').replace(/\s+/g, '');
    // その補助金の題で絞る（締切の近い順の最初の60件に入るとは限らないので）。絞ったあとの画面にだけあるもの（そのカード）を待つ
    await page.fill('#jgQ', g.title);
    const sel = `${LISTED}[id="jg-${g.id}"]`;
    await page.waitForSelector(sel, { timeout: 5000 }).catch(() => undefined);
    const jc = (await count(sel))
      ? {
          st: flatOf(await text(`${sel} .prog-top .st`)),
          held: await page.locator(sel).evaluate(el => el.classList.contains('held')),
          past: (await count(`${sel} .fd-cutpast`)) ? flatOf(await text(`${sel} .fd-cutpast`)) : '',
          link: await count(`${sel} a.lnk[href="#find/${encodeURIComponent(p.id)}"]`)
        }
      : null;
    check(
      where,
      `Jグランツ：同じ公募の制度（${p.id}）の手順の期限を過ぎた補助金（${g.id}）は、一覧と数に入れたまま、札と文が制度のカードと同じで、制度のカードへのリンクがある`,
      !!jc &&
        jc.held &&
        jc.st === flatOf(`依頼済みの人だけ ・ ${dayOf(g.end)}まで`) &&
        jc.past === flatOf(`${cut.what}は${mdOf(cut.date)}で締め切られました。すでに依頼した人だけが申請できます。`) &&
        jc.link === 1,
      jc
    );
    await page.fill('#jgQ', '');
  }
  await heldC.done();
  await page.click('#v-find .seg button:has-text("すべての制度")');
}

/** 作ったデータ（checks/shared/made.cjs）で：Jグランツの補助金 */
async function made(R) {
  for (const size of SIZES) {
    const { where, page, go, noOverflow, done } = await openMade(R, size);
    // Jグランツ
    await go('find');
    await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
    const cards = await page.locator('#v-find .prog').allInnerTexts();
    check(where, 'Jグランツ：受付が終わったものと、こわれた項目は出さない', cards.length === 4, cards.length);
    check(where, 'Jグランツ：締切の近い順（締切のないものは最後）', cards[0].includes('地域がたくさんある補助金') && cards[3].includes('LLLL'), cards.map(c => c.slice(0, 30)));
    check(where, 'Jグランツ：万円と、きょうまで', cards[0].includes('上限 200万円') && cards[0].includes('・きょうまで') && cards[0].includes('北海道、青森県、ほか11地域') && cards[0].includes('20名以下'), cards[0]);
    check(where, 'Jグランツ：億円と、あとN日', cards[1].includes('上限 250億円') && cards[1].includes('・あと40日'), cards[1]);
    check(where, 'Jグランツ：これから受付', cards[2].includes('受付前') && cards[2].includes('上限 1億2,346万円'), cards[2]);
    check(where, 'Jグランツ：上限額や締切が分からないとき', cards[3].includes('上限額の記載なし') && cards[3].includes('受付中'), cards[3].slice(0, 80));
    const jHrefs = await page.locator('#v-find .prog a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'Jグランツ：https でないリンクは出さない', JSON.stringify(jHrefs) === JSON.stringify(['https://www.jgrants-portal.go.jp/subsidy/j1', 'https://www.jgrants-portal.go.jp/subsidy/j5']), jHrefs);
    const opts = await page.locator('#jgArea option').allInnerTexts();
    check(where, 'Jグランツ：地域の選択肢', opts[1] === '全国' && opts.includes('東京都') && opts.includes('宮城県') && opts.length === 16, opts);
    await page.selectOption('#jgArea', '宮城県');
    check(where, 'Jグランツ：並んだ地域の1つでも絞れる', (await page.locator('#v-find .prog').count()) === 1, undefined);
    await page.selectOption('#jgArea', '');
    await noOverflow('find（Jグランツ、長い文字列）');
    await page.screenshot({ path: SHOTS ? path.join(SHOTS, `synthetic-jgrants-${size.name}.png`) : undefined, fullPage: true });
    await done();
  }
}

/** 公募・意見募集とAIが書いた動きを足したデータ（checks/shared/calls.cjs）で：読み上げの名前 */
async function calls(R) {
  for (const size of SIZES) {
    const { tour, done } = await openCalls(R, size);
    await tour('find', '#v-find .ctrl [role="status"]');
    await done();
  }
}

/** アドレスの1件が、いまのデータに無いとき（checks/shared/nothere.cjs）：無い制度・補助金と、受付を終えた補助金 */
async function notHere(R) {
  const { today } = R;
  for (const [width, scheme] of FRAMES) {
    const { where, page, yesterday, ended, endedC, arrive, fromHome, count, once, sayOf, done } = await openNotHere(R, [width, scheme]);
    await fromHome();
    const title = 'この制度・補助金は、いまの一覧にありません。';
    const r = await arrive('find/zz-もう無い補助金', 'find');
    check(where, '制度をさがす：無いものを指すと、一覧の上に1行', r.lines === 1 && r.line.startsWith(title) && r.line.includes('受付中の補助金の一覧は、集めるたびに入れかわります。') && !r.line.includes('終わりました'), r);
    check(where, '制度をさがす：行き先は制度をさがすとサイト内をさがす', JSON.stringify(r.ways) === JSON.stringify([['#find', '制度をさがすへ'], ['#search', 'サイト内をさがす']]), r.ways);
    check(where, '制度をさがす：制度の一覧は、いつもどおり下に出る', (await count('#v-find .progs .prog')) > 0, undefined);
    check(where, '制度をさがす：アドレスは書きかえず、1回だけ読み上げる', r.hash === '#find/zz-もう無い補助金' && once(r.said, sayOf(title, '受付中の補助金の一覧は、集めるたびに入れかわります。')), r);
    cases.ran(where, '制度をさがす：受付を終えた補助金は、集めた記録の締切の日を言う', ended, '受付中の補助金が、データに無い', endedC && endedC.from);
    {
      const r2 = await arrive('find/' + encodeURIComponent(ended.id), 'find');
      // 日付は、文と一覧の日の形（「12月16日（水）」：docs/dates.md）
      const endedSaid = `この補助金は、もう一覧に並べていません。受付は${forms.dayText(yesterday, today)}で終わりました。`;
      check(where, '制度をさがす：受付を終えた補助金は、集めた記録の締切の日（きのう）を言う', r2.line.replace(/\s+/g, '').startsWith(endedSaid) && r2.lines === 1, r2.line);
      check(where, '制度をさがす：受付を終えた補助金のカードは出さない', (await page.locator(`#v-find [id="jg-${ended.id}"], #v-find .fd-landed`).count()) === 0, undefined);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-find-ended-${width}-${scheme}.png`) });
    }
    await done();
  }
}

/** 受付中の補助金（Jグランツ）のファイルが読めないとき */
async function failed(R) {
  const where = '読み込みの失敗';
  console.log(`\n== ${where}（受付中の補助金のファイルが無い） ==`);
  const { context, page } = await openNoGrants(R, 'find');
  // 必須でないファイル（Jグランツ）が無くても、画面は出る
  await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
  check(
    where,
    'Jグランツが読めなくても、ほかは動く（ファイルが無くても「読み込めませんでした」と伝え、読み直せる。運営の言い方「まだ集めていません」は出さない）',
    (await page.locator('#v-find .fd-jg-state h2').innerText()) === 'Jグランツの補助金を読み込めませんでした' &&
      (await page.locator('#v-find .fd-jg-state button:has-text("もう一度読み込む")').count()) === 1 &&
      !(await page.locator('#v-find').innerText()).includes('まだ集めていません'),
    await page.locator('#v-find .fd-jg-state').innerText()
  );
  await context.close();
}

/** 1件を見せる動きが止まる位置（checks/shared/reveal.cjs）：制度と、受付中の補助金 */
async function reveal(R) {
  const { data, today } = R;
  const where = '1件を見せて止まる位置';
  console.log(`\n== ${where} ==`);
  const kinds = [];
  const prog = data.programs[data.programs.length - 1];
  if (prog) kinds.push({ name: '制度（すべての制度の一覧の中）', addr: 'find/' + encodeURIComponent(prog.id), sel: `[id="prog-${prog.id}"]` });
  else skip(where, '制度', '制度が無い');
  // 補助金：その日に受付中のもの（受付の始まりと締切のあいだ。採択のあとの手続きは除く）。無ければ、実際の補助金を写して、
  // 受付中のものを1件つくる（scripts/lib/cases.cjs の openGrant と同じ形。確かめの文脈の中だけ）
  const ymd = s => String(s || '').slice(0, 10);
  const listed = data.jgrants.items.filter(g => !g.procedure && g.start && g.end && ymd(g.start) <= today && ymd(g.end) >= today);
  let grant = listed[listed.length - 1] || null;
  let grantFile = null;
  const src = grant ? null : data.jgrants.items.find(g => !g.procedure);
  if (src) {
    const shift = n => new Date(Date.parse(today + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
    const id = 'syn' + String(src.id).replace(/[^A-Za-z0-9]/g, '');
    grant = { ...JSON.parse(JSON.stringify(src)), id, title: '確かめ用：' + src.title, start: shift(-20), end: shift(30), url: `https://www.jgrants-portal.go.jp/subsidy/${id}` };
    delete grant.procedure;
    grantFile = { ...data.jgrants, items: [...data.jgrants.items, grant] };
  }
  if (grant) kinds.push({ name: '補助金（「この補助金」）', addr: 'find/' + encodeURIComponent(grant.id), sel: `[id="jg-${grant.id}"]` });
  else skip(where, '補助金', 'Jグランツの補助金が無い');
  await revealStops(R, where, kinds, grantFile);
}

module.exports = { walk, made, calls, notHere, failed, reveal };

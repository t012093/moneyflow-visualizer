/*
 * 部分「updates」：動きの一覧（#updates/list。全部の動き・絞り込み・1件を開いた中）。
 * 「政策の動き」のふだんのページ（#updates。何が、いつから、いくらに変わるか）は、部分「changes」が見る。
 */
const fs = require('fs');
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const {
  BASE, SHOTS, SIZES, check, skip, LIVE, spyLive, liveLog, settleSay, UP_LIST, upAt, listOnly, viewSel, upOpen, upFill, STOPPED, stopOf, agoAt, staleAt, norm, fontsSettled
} = require('../lib/kit.cjs');
const { STEP, COL, under, widths, PHONES } = require('../lib/steps.cjs');
const { NOW_WORDS, openCalls } = require('./shared/calls.cjs');
const { cutoffCase, openCutoff } = require('./shared/cutoffs.cjs');
const { openMade } = require('./shared/made.cjs');
const { HOWS, openMidnight } = require('./shared/midnight.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');
const { restOf, restAt, holdFonts, pressWithLateFonts, revealStops } = require('./shared/reveal.cjs');
const { STAGE_FRAMES, STOP_FRAMES, stageFacts, ranOnce, openStages } = require('./shared/stages.cjs');
/** 空白と改行を抜いた文字（行のいちばん左は、数・日付・段階が行を分けて並ぶ） */
const flat = s => (s || '').replace(/\s+/g, '');
/**
 * 行のいちばん左の、締切の言い方（docs/dates.md）：「きょう」「あした」「あと2〜99日」のあとに「締切 12月21日（月）」。
 * 100日より先は、日付だけ（「締切 2027年4月1日（木）」）。空白を抜いた形
 */
const dueWant = (date, today) => {
  const n = forms.daysBetween(today, date);
  return `${n === 0 ? 'きょう' : n === 1 ? 'あした' : n > 99 ? '' : `あと${n}日`}締切${forms.dayText(date, today)}`;
};
/**
 * 一覧の i 番めから前へさがした、はじめの、1件だけのアドレスが「この動き」の節に出る動き（kit.cjs の listOnly）。前に無ければ、うしろへ。
 * 法律・政府の案・おもな発表は、1件だけのアドレスだと、ふだんのページの行で開くので、「この動き」を見る確かめでは使えない
 */
const nearList = ({ data, visible }, i) => {
  const ok = u => listOnly(data, u);
  return visible.slice(0, i + 1).reverse().find(ok) || visible.slice(i + 1).find(ok) || null;
};
/** 動きの一覧：並び・絞り込み・0件・開いた中（要点・段階の線・資料・締切・AIの札）。ホームから1件を開く */
async function walk(v) {
  const { where, data, today, pinned, visible, go, noOverflow, text, count, lifeLine, openUp, caseOf } = v;
  let page = await v.open();
  v.onPage(p => (page = p));
  await go(UP_LIST);
  // 決まった言葉で新しさを言わない（「毎日更新」とは書かない）。この一覧を集めた日時を、ホーム・このサイトについてと同じ言い方で。
  // 1週間より前に集めたものなら、そのかわりに、いつまでの情報かと、そのあとの分のことを（電話の幅では短く）
  const old = staleAt(data.updates.generatedAt, today);
  const phone = page.viewportSize().width < 720;
  const upEyebrow = (await text(`#v-updates ${old ? '.k-stale' : '.eyebrow'}`)).replace(/\s+/g, old ? '' : ' ');
  check(
    where,
    old ? '帯の終わりの1行：集めた日が1週間より前なら、いつまでの情報か（何日前か）と、そのあとの分のこと' : '帯の終わりの1行：この一覧を集めた日時と、集めたところ（集めていない官報は書かない）',
    (old
      ? upEyebrow.startsWith(phone ? `${old.day}までの情報です。そのあとの分は、` : `載せている情報は、${old.day}までのものです（${old.age}日前）。そのあとの`)
      : upEyebrow === `集めた日時 ${agoAt(data.updates.generatedAt, today)} 各府省・国会・補助金の${phone ? '' : '申請システム'}「Jグランツ」から`) &&
      (await count('#v-updates .eyebrow, #v-updates .k-stale')) === 1,
    upEyebrow
  );
  check(where, '動きの一覧：「毎日更新」とは書かない', !(await text('#v-updates')).includes('毎日更新'), undefined);
  const shownAtFirst = await count('.up');
  check(where, '最初に出すのは60件まで', shownAtFirst === Math.min(60, visible.length), { shownAtFirst, visible: visible.length });
  check(where, '「もっと見る」', (await count('.feed-more button')) === (visible.length > 60 ? 1 : 0), undefined);
  // 同じ日のなかは、重要度の高い順
  const byId = new Map(data.updates.items.map(u => [u.id, u]));
  const order = await page.evaluate(() => [...document.querySelectorAll('.up')].map(a => a.id.slice(3)));
  let sorted = true;
  for (let i = 1; i < order.length; i++) {
    const a = byId.get(order[i - 1]);
    const b = byId.get(order[i]);
    if (!a || !b || a.date < b.date || (a.date === b.date && a.importance < b.importance)) sorted = false;
  }
  check(where, '新しい日付が先、同じ日は重要度の高い順', sorted, order.slice(0, 5));
  check(where, 'ふだんは人事・入札・会見などを出さない', order.every(id => !byId.get(id).noise), undefined);
  const dayHeads = await page.locator('.day-h').allInnerTexts();
  const hasToday = visible.some(u => u.date === today);
  check(where, 'きょうの日付に「きょう」を付ける', dayHeads.some(h => h.startsWith('きょう')) === hasToday, dayHeads.slice(0, 3));
  // 動きの題は、日付の見出し（h2）の下の見出し（h3）。見出しの名前は題だけ（種類・段階・要約・府省は見出しの外）で、
  // 見出しの中のボタンで開く・たたむ。読み上げの見出しの一覧には、題が並ぶ
  {
    const feedH3 = page.locator('#v-updates .feed').getByRole('heading', { level: 3 });
    const names = [];
    for (let i = 0; i < Math.min(8, await feedH3.count()); i++) {
      const m = /^- heading "(.*)" \[level=3\]/.exec(await feedH3.nth(i).ariaSnapshot());
      names.push(m ? m[1].replace(/\s+/g, '') : '');
    }
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('#v-updates .feed .up')].slice(0, 8).map(a => {
        const h = a.querySelector('h3');
        return {
          id: a.id.slice(3),
          title: ((a.querySelector('.up-title') || {}).textContent || '').replace(/\s+/g, ''),
          extra: !!h && !!h.querySelector('.up-type, .up-stage, .up-sum, .up-meta'),
          toggle: !!h && !!h.querySelector('button.up-h[aria-expanded]')
        };
      })
    );
    const ok =
      (await feedH3.count()) === shownAtFirst &&
      cards.length === names.length &&
      cards.every((c, i) => names[i] === c.title && c.title.startsWith(byId.get(c.id).title.replace(/\s+/g, '')) && !c.extra && c.toggle);
    check(where, '動きの一覧：動きの題は見出し（h3）で、名前は題だけ。開く・たたむボタンは見出しの中', ok, { h3: await feedH3.count(), shownAtFirst, names: names.slice(0, 3), cards: cards.slice(0, 3) });
  }
  if (visible.length > 60) {
    await page.click('.feed-more button');
    check(where, 'もっと見る：60件ずつふえる', (await count('.up')) === Math.min(120, visible.length), await count('.up'));
  } else skip(where, 'もっと見る：60件ずつふえる', `ふだん出す動きが60件より多くない（${visible.length}件）`);
  // 定例の発表も出す
  await upOpen(page);
  await page.locator('#upAll').check();
  const allShown = await count('.up');
  check(where, '「定例の発表も出す」', allShown === Math.min(60, data.updates.items.length), allShown);
  await upOpen(page);
  await page.locator('#upAll').uncheck();
  // 人事などが混ざる：ふだん外す発表のいちばん新しい1件は、ふだんは出ず、「定例の発表も出す」で出る（ことばの欄にその題を入れて見る。
  // 動きが60件より多いと、はじめの60件にふだん外す発表が入るとはかぎらないので、1件を決めて見る）。データに無ければ、ふだん外す発表でない、
  // いちばん新しい実際の動きを写して、ふだん外す印を付けたもので見る（cases.cjs の noiseUpdate）
  const nzC = await caseOf('定例の発表も出す：人事などが混ざる', data.updates.items.filter(u => u.noise).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0], () => cases.noiseUpdate(data), 'データに、ふだん外す発表が無い', '#' + UP_LIST);
  const nz = nzC.item;
  if (nz) {
    await upFill(page, nz.title);
    const usual = await count(`[id="up-${nz.id}"]`);
    await page.locator('#upAll').check();
    await page.waitForSelector(`[id="up-${nz.id}"]`, { timeout: 5000 }).catch(() => undefined);
    const all = await count(`[id="up-${nz.id}"]`);
    check(where, '定例の発表も出す：人事などが混ざる（ふだん外す発表の1件は、ふだんは出ず、「定例の発表も出す」で出る）', usual === 0 && all === 1, { usual, all });
    await page.locator('#upAll').uncheck();
    await upFill(page, '');
  }
  await nzC.done();
  // キーワード
  const sample = visible.find(u => u.ministry && u.ministry.length >= 3) || visible[0];
  const kw = sample.ministry || sample.title.slice(0, 4);
  await upFill(page, kw);
  const expected = visible.filter(u => norm(`${u.title}\n${u.summary}\n${u.ministry}`).includes(norm(kw))).length;
  check(where, `キーワード「${kw}」で絞る`, (await count('.up')) === Math.min(60, expected), { got: await count('.up'), expected });
  if (pinned != null) await spyLive(page);
  await upFill(page, 'このことばはどこにもないはず');
  // 0件の知らせは、どの画面とも同じ形：何をさがしたかを言い、条件を外すボタンを出す（はずすと一覧に戻り、フォーカスはことばの欄へ）
  check(where, '合うものがないとき、何をさがしたかを言う', (await text('#v-updates .nr .nr-text')) === '「このことばはどこにもないはず」に合う動きは、ありません。', await text('#v-updates .feed'));
  // 0件の知らせは、読み上げの欄にしない（打つたびに文が変わり、打つたびに読み上げてしまう）。0件になったときに1回だけ、
  // 打つ手が止まってから「お知らせ」の欄で読む。0件のまま打ち足しても読み直さず、押してえらぶ条件（種類）を変えたら1回読み直す
  if (pinned != null) {
    const nrLive = await page.locator('#v-updates .nr').evaluate((el, live) => !!el.closest(live) || !!el.querySelector(live), LIVE);
    await settleSay(page);
    const first = await liveLog(page);
    check(where, '0件：読み上げの欄ではなく、0件になったときに1回だけ「お知らせ」の欄で言う', !nrLive && JSON.stringify(first) === JSON.stringify([{ at: 'ykSay', text: '「このことばはどこにもないはず」に合う動きは、ありません。' }]), { nrLive, first });
    await upOpen(page);
    await page.focus('#upQ');
    await page.keyboard.press('End');
    await page.keyboard.type('zzzzzz');
    await page.waitForFunction(() => /zzzzzz」/.test(document.querySelector('#v-updates .nr .nr-text').textContent));
    await settleSay(page);
    const typing = (await liveLog(page)).slice(first.length);
    check(where, '0件：0件のまま打ち足しても、読み上げの欄の文は変わらない（打つたびに読み上げない）', typing.length === 0, typing);
    await upFill(page, 'このことばはどこにもないはず');
    await settleSay(page);
  }
  const beforeChip = pinned != null ? (await liveLog(page)).length : 0;
  await upOpen(page);
  await page.click('#v-updates .chips[aria-label="種類"] button:has-text("法律")');
  check(where, '合うものがないとき、効いている絞り込みを全部言う', (await text('#v-updates .nr .nr-text')) === '「法律」「このことばはどこにもないはず」に合う動きは、ありません。', await text('#v-updates .nr'));
  if (pinned != null) {
    await settleSay(page);
    const chip = (await liveLog(page)).slice(beforeChip);
    check(where, '0件：押してえらぶ条件を変えたら、1回だけ言い直す', JSON.stringify(chip) === JSON.stringify([{ at: 'ykSay', text: '「法律」「このことばはどこにもないはず」に合う動きは、ありません。' }]), chip);
  }
  await page.click('#v-updates .nr .nr-clear:has-text("条件を外す")');
  await page.waitForSelector('#v-updates .nr', { state: 'detached' });
  check(
    where,
    '「条件を外す」で、種類もことばも戻る',
    (await page.inputValue('#upQ')) === '' && (await count('.up')) === Math.min(60, visible.length) && (await page.locator('#v-updates .chips[aria-label="種類"] button[aria-pressed="true"]').allInnerTexts()).map(flat).join() === `すべて${visible.length.toLocaleString('ja-JP')}件` && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'upQ',
    await count('.up')
  );
  await upFill(page, '');
  // 種類と分野
  for (const [chip, type] of [['法律', 'law'], ['発表', 'news']]) {
    await upOpen(page);
    await page.click(`#v-updates .chips[aria-label="種類"] button:has-text("${chip}")`);
    const n = visible.filter(u => u.type === type).length;
    check(where, `種類「${chip}」で絞る`, (await count('.up')) === Math.min(60, n), { got: await count('.up'), n });
  }
  await upOpen(page);
  await page.click('#v-updates .chips[aria-label="種類"] button:has-text("すべて")');
  await noOverflow('updates（絞り込みのあと）');

  // 開く：要点（qa）のある項目
  const withQa = visible.find(u => u.qa);
  if (withQa) {
    await upFill(page, withQa.title);
    await openUp(withQa.id);
    const body = page.locator(`[id="up-${withQa.id}"] .up-body`);
    check(where, '要点のある項目：何が変わる／だれに関係／いつから', (await body.locator('.qa div').count()) === 3, undefined);
    const qaBtns = (await body.locator('.up-acts button').allInnerTexts()).map(t => t.trim());
    check(where, '要点のある項目：ウォッチする と AIに聞く のボタン', qaBtns[0] === 'ウォッチする' && qaBtns.includes('AIに聞く'), qaBtns);
    const hrefs = await body.locator('a.srcl').evaluateAll(as => as.map(a => a.getAttribute('href')));
    const want = withQa.links.filter(l => l.url.startsWith('https://')).map(l => l.url);
    check(where, '一次情報のリンク', JSON.stringify(hrefs) === JSON.stringify(want), { hrefs, want });
    await upFill(page, '');
  } else skip(where, '要点のある項目：何が変わる／だれに関係／いつから', 'データに、要点のある動きが無い');
  // 開く：要点のない項目（集めたままの発表）
  const noQa = visible.find(u => !u.qa && u.links.some(l => l.url.startsWith('https://')));
  if (noQa) {
    await upFill(page, noQa.title);
    await openUp(noQa.id);
    const body = page.locator(`[id="up-${noQa.id}"] .up-body`);
    // 要点のない項目にも「ウォッチする」（締切があれば「締切をウォッチ」）だけは出す
    const noQaBtns = (await body.locator('.up-acts button').allInnerTexts()).map(t => t.trim());
    const noQaWant = ['ウォッチする', ...(noQa.deadline && noQa.deadline >= today ? ['締切をウォッチ'] : [])];
    check(where, '要点のない項目：要点の枠は出さず、ボタンはウォッチだけ', (await body.locator('.qa').count()) === 0 && JSON.stringify(noQaBtns) === JSON.stringify(noQaWant), noQaBtns);
    check(where, '要点のない項目：一次情報を出す', (await body.locator('a.srcl').count()) === noQa.links.filter(l => l.url.startsWith('https://')).length, undefined);
    check(where, '要点のない項目：段階の線は、段階があるときだけ', (await body.locator('.up-life').count()) === (noQa.stage && noQa.stage.steps && noQa.stage.steps.length ? 1 : 0), undefined);
    check(where, '要約は見出しの下に出ている', !noQa.summary || (await text(`[id="up-${noQa.id}"] .up-sum`)) === noQa.summary.trim(), undefined);
    await upFill(page, '');
  } else skip(where, '要点のない項目：要点の枠は出さず、ボタンはウォッチだけ', 'データに、要点が無く、一次情報のリンクのある動きが無い');
  // 段階は、このサイトが「いまこの段階です」と言うこと。データに段階があるときだけ出す（収集の規則は、題か説明に段階を言うことばがあるときと、
  // 閣議で決めた案件にだけ段階を付ける：collector/src/classify.ts。前は、分からない制度の発表にも「検討」を付けていた）。
  // 段階の無い制度の発表は、行に段階の印（ことばの札と点）を出さず、開いた中に段階の線も出さない
  // データに無ければ、制度の実際の発表を写して段階を除いたもので見る（cases.cjs の bareSystem。作った場合の文脈）
  const bareC = await caseOf(
    '段階の無い制度の発表：行と開いた中に段階を出さない',
    visible.find(u => u.type === 'system' && !u.stage && u.links.some(l => l.url.startsWith('https://'))),
    () => cases.bareSystem(data),
    'データに、段階の無い制度の発表が無い',
    '#' + UP_LIST
  );
  const bare = bareC.item;
  if (bare) {
    const card = `[id="up-${bare.id}"]`;
    await upFill(page, bare.title);
    await openUp(bare.id);
    await page.waitForSelector(`${card} .up-body`);
    const all = await page.locator(card).innerText();
    check(where, '段階の無い制度の発表：行に段階の印（ことばの札と点）を出さない', (await page.locator(`${card} .up-stage, ${card} .sg`).count()) === 0, bare.id);
    check(where, '段階の無い制度の発表：開いた中に段階の線を出さない', !all.includes('段階：') && (await page.locator(`${card} .up-body .up-lifew, ${card} .up-body .up-life`).count()) === 0, all.slice(0, 200));
    check(where, '段階の無い制度の発表：種類は「制度」のまま', (await text(`${card} .up-type`)).trim() === '制度', undefined);
    await upFill(page, '');
  }
  await bareC.done();
  // 閣議で決めた・了解した制度の案件（集めたときの説明が「…の閣議で決定されました。」「…の閣議で了解されました。」）は、決める前の段階（検討・意見募集）を言わない。
  // 行の札があり、段階の点のいまの印は3つめ（決定）かそのあと。開いた中の段階の線にも、いまの段階が1つだけ（前は、規則が分からないときの「検討」を、
  // 「12月4日の閣議で決定。」のすぐ横に出していた）
  // データに無ければ、閣議の実際の案件を写して、閣議で決めた案件の形にしたもので見る（cases.cjs の decidedKakugi）
  const cabinetReal = visible.filter(u => u.sourceId === 'kakugi' && u.type === 'system' && /^\d+月\d+日の閣議で(決定|了解)されました。/.test(u.summary));
  const cabinetC = await caseOf(
    '閣議で決めた制度の案件：決める前の段階を言わない',
    cabinetReal[0],
    () => cases.decidedKakugi(data),
    'データに、閣議で決めた・了解した制度の案件（ふだん外す発表を除く）が無い',
    '#' + UP_LIST
  );
  const cabinet = cabinetC.files ? [cabinetC.item] : cabinetC.item ? cabinetReal : [];
  if (cabinet.length) {
    await upFill(page, '閣議で');
    await page.waitForSelector(`[id="up-${cabinet[0].id}"]`);
    const rows = await page.evaluate(ids =>
      ids.map(id => {
        const el = document.getElementById(`up-${id}`);
        if (!el) return { id, shown: false };
        const ticks = [...el.querySelectorAll('.up-stage .sg-d i')];
        return { id, shown: true, label: (el.querySelector('.up-stage .sg-w, .up-stage .up-st') || { textContent: '' }).textContent.trim(), cur: ticks.findIndex(i => i.classList.contains('cur') || i.classList.contains('go')), n: ticks.length };
      }),
      cabinet.map(u => u.id)
    );
    const listed = rows.filter(r => r.shown);
    // 「閣議で」で絞ると、60件より多くなければ、どれも並ぶ
    const matching = visible.filter(u => norm(`${u.title}\n${u.summary}\n${u.ministry}`).includes(norm('閣議で'))).length;
    check(where, '閣議で決めた制度の案件：「閣議で」で絞ると並ぶ', matching > 60 ? listed.length > 0 : listed.length === cabinet.length, { listed: listed.length, cabinet: cabinet.length, matching });
    const early = listed.filter(r => !r.label || /^(検討|意見募集)/.test(r.label) || r.cur < 2);
    check(where, `閣議で決めた制度の案件：行の段階は、決めた段階かそのあと（${listed.length}件）`, listed.length > 0 && early.length === 0, early);
    const first = listed[0];
    await openUp(first.id);
    // 開いた中の段階の線を「検討 → 意見募集 → 【閣議決定】 → 開始」の形に読む（【】は、いまの段階：aria-current）
    const track = await lifeLine(`[id="up-${first.id}"]`);
    check(where, '閣議で決めた制度の案件：開いた中の段階の線に、いまの段階が1つ（意見募集より先）', (track.match(/【/g) || []).length === 1 && track.indexOf('【') > track.indexOf('意見募集'), track);
    await upFill(page, '');
  }
  await cabinetC.done();
  // 閣議で配っただけの資料（ページの「配布」の欄。集めたときの説明は「…の閣議で、資料として配布されました。」）は、決めたことではない。
  // 行に段階の札と目盛りを出さず、開いた中にも「段階：」の行と「決定」を出さない（前は、印の無い案件をすべて「閣議で決定」と書き、
  // 「労働力調査報告」に閣議決定の札を付けていた）。定型の扱いなので、「定例の発表も出す」で見る
  const handedC = await caseOf(
    '閣議で配った資料：段階も「決定」も言わない',
    data.updates.items.find(u => u.sourceId === 'kakugi' && /^\d+月\d+日の閣議で、資料として配布されました。/.test(u.summary)),
    () => cases.cabinetHandout(data, today),
    'データに、閣議で配った資料が無い（定型の扱いで、7日で一覧から外れる）',
    '#' + UP_LIST
  );
  const handed = handedC.item;
  if (handed) {
    const card = `[id="up-${handed.id}"]`;
    await upOpen(page);
    await page.locator('#upAll').check();
    await upFill(page, handed.title);
    await page.waitForSelector(card);
    await openUp(handed.id);
    await page.waitForSelector(`${card} .up-body`);
    const all = await page.locator(card).innerText();
    check(where, '閣議で配った資料：行に段階の印を出さない', (await page.locator(`${card} .up-stage, ${card} .sg, ${card} .up-life`).count()) === 0, handed.id);
    check(where, '閣議で配った資料：「資料として配布」と言い、「決定」も「段階：」も言わない', all.includes('資料として配布') && !all.includes('決定') && !all.includes('段階：'), all.slice(0, 200));
    await upFill(page, '');
    await upOpen(page);
    await page.locator('#upAll').uncheck();
  }
  await handedC.done();
  // #:~:text= の付いたリンクは、そのまま
  const frag = visible.find(u => u.links.some(l => l.url.startsWith('https://') && l.url.includes('#:~:text=')));
  if (frag) {
    await upFill(page, frag.title);
    await openUp(frag.id);
    const hrefs = await page.locator(`[id="up-${frag.id}"] a.srcl`).evaluateAll(as => as.map(a => a.getAttribute('href')));
    const want = frag.links.filter(l => l.url.startsWith('https://')).map(l => l.url);
    check(where, '#:~:text= の付いたリンクは、書きかえずに出す', JSON.stringify(hrefs) === JSON.stringify(want), { hrefs, want });
    const attrs = await page.locator(`[id="up-${frag.id}"] a.srcl`).first().evaluate(a => [a.target, a.rel]);
    check(where, 'リンクは別のタブで開く', attrs[0] === '_blank' && attrs[1].includes('noopener'), attrs);
    await upFill(page, '');
  } else skip(where, '#:~:text= の付いたリンクは、書きかえずに出す', 'データに、#:~:text= の付いたリンクのある動きが無い');
  // 正式な名前
  const formal = visible.find(u => u.originalTitle && u.originalTitle !== u.title);
  if (formal) {
    await upFill(page, formal.title);
    await openUp(formal.id);
    const body = await page.locator(`[id="up-${formal.id}"] .up-body`).innerText();
    check(where, '「正式な名前」を出す', body.includes(`正式な名前：${formal.originalTitle}`), body.slice(0, 120));
    check(where, '見出しは短い題のまま', (await text(`[id="up-${formal.id}"] .up-title`)) === formal.title, undefined);
    await upFill(page, '');
  } else skip(where, '「正式な名前」を出す', 'データに、正式な名前が短い題とちがう動きが無い');
  // 締切
  // データに無ければ、締切のある実際の動きを写して、締切をデータの日の10日あと・10日前にしたもので見る（cases.cjs の deadlineUpdate）
  const dueC = await caseOf('締切を「あとN日」で出す', visible.find(u => u.deadline && u.deadline >= today), () => cases.deadlineUpdate(data, today, 10), `${today} より先に締切のある動きが、データに無い`, '#' + UP_LIST);
  const due = dueC.item;
  if (due) {
    await upFill(page, due.title);
    const when = flat(await text(`[id="up-${due.id}"] .up-when`));
    // 締切は、行のいちばん左に「あと16日」「締切 12月21日（月）」（docs/dates.md）
    check(where, '締切を「あとN日」で出す', when.startsWith(dueWant(due.deadline, today)), { when, want: dueWant(due.deadline, today) });
    await upFill(page, '');
  }
  await dueC.done();
  const pastC = await caseOf('過ぎた締切は「締切 …」と出さない', visible.find(u => u.deadline && u.deadline < today), () => cases.deadlineUpdate(data, today, -10), `${today} より前に締切のある動きが、データに無い`, '#' + UP_LIST);
  const past = pastC.item;
  if (past) {
    await upFill(page, past.title);
    const row = flat(await text(`[id="up-${past.id}"] .up-when`)) + flat(await text(`[id="up-${past.id}"] .up-meta`));
    check(where, '過ぎた締切は「締切 …」と出さない', !/締切(?!られ)/.test(row.replace('締め切', '')) && !/あと\d|きょう|あした/.test(row), row);
    await upFill(page, '');
  }
  await pastC.done();
  // AI要約の印。AIが要約した動きがデータに無ければ、ふだん外す発表でない実際の動きを写して、AIが要約した印を付けたもので見る
  // （cases.cjs の aiUpdate）。AIが要約していない動きは、データにある（無いときは見ない）
  const aiC = await caseOf('「AI要約」の札は題のすぐあと（ai）', visible.find(u => u.enriched === 'ai'), () => cases.aiUpdate(data), 'データに、AIが要約した動きが無い', '#' + UP_LIST);
  const notAi = visible.find(u => u.enriched !== 'ai');
  for (const [u, want] of [[aiC.item, 1], [notAi, 0]]) {
    if (!u) {
      if (!want) skip(where, '「AI要約」の札は題のすぐあと（AIでない）', 'データに、AIが要約していない動きが無い');
      continue;
    }
    await upFill(page, u.title);
    check(where, `「AI要約」の札は題のすぐあと（${u.enriched}）`, (await page.locator(`[id="up-${u.id}"] .up-title .up-ai`).count()) === want && (await page.locator(`[id="up-${u.id}"] .up-hw .up-ai`).count()) === want, undefined);
    await upFill(page, '');
    if (want) await aiC.done();
  }
  // ほかの画面から1件を開く（ホームの「新しい動き」）
  await go('home');
  if (await count('.brief-item')) {
    const id = decodeURIComponent((await page.locator('.brief-item').first().getAttribute('href')).replace('#updates/', ''));
    await page.locator('.brief-item').first().click();
    await page.waitForSelector('section.view[data-view="updates"]');
    // なめらかに動くので、止まるまで待つ。動く長さは、その日の1件めが一覧のどこにあるかで決まる：下のほうにあると、決めた 0.7 秒では
    // まだ動いている途中で、行の上端が画面の下の端のあたりにある（2026-12-11 のデータでは約 5,900px。測るたびに 576〜999px だった）。
    // 開いた行が画面の中にあって、位置が続けて同じになったら読む。そうならなければ、待ちきったあとの位置を読む（下の確かめが失敗する）。
    // 法律・政府の案・おもな発表は、ふだんのページの行（.chg-t）、そのほかの動きは、一覧の「この動き」の行（.up-h）で開く
    const openRow = () =>
      page.evaluate(id => {
        const row = document.getElementById(`up-${id}`);
        const b = row && row.querySelector(':is(.up-h, .chg-t)[aria-expanded="true"]');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, h: window.innerHeight, y: window.scrollY };
      }, id);
    const inView = o => !!o && o.bottom > 0 && o.top < o.h;
    let open = null;
    for (let last = null, i = 0; i < 40; i++) {
      await page.waitForTimeout(150);
      open = await openRow();
      if (inView(open) && open.y === last) break;
      last = open ? open.y : null;
    }
    check(where, 'ホームから1件を開くと、その件を開いて見える位置まで動く', inView(open), { id, ...open });
  } else skip(where, 'ホームから1件を開くと、その件を開いて見える位置まで動く', 'ホームの「新しい動き」に行が無い');
}

/** 作ったデータ（checks/shared/made.cjs）で：こわれた項目、AIが整えた項目、資料、締切、絞り込み */
async function made(R) {
  const { today } = R;
  for (const size of SIZES) {
    const { where, page, day, go, noOverflow, fragment, done } = await openMade(R, size);
    await go(UP_LIST);
    const idsShown = await page.evaluate(() => [...document.querySelectorAll('.up')].map(a => a.id));
    check(where, 'こわれた項目は捨て、ふだん外す発表は出さない', JSON.stringify(idsShown) === JSON.stringify(['up-syn:ai', 'up-syn:odd', 'up-syn:min', 'up-syn:long', 'up-syn:today', 'up-syn:past', 'up-syn:same']), idsShown);
    await noOverflow('updates（長い文字列）');
    const meta = await page.locator('[id="up-syn:ai"] .up-meta').innerText();
    const when = flat(await page.locator('[id="up-syn:ai"] .up-when').innerText());
    check(where, 'AIが整えた項目：金額、締切（「AI要約」の札は、下の行ではなく題のすぐあと）', !`${meta}${when}`.includes('AI要約') && meta.includes('約10億円') && when.startsWith(dueWant(day(10), today)), { meta, when });
    // 題は、折れ目（wbr と ja-t）で分かれているので、札のほかの文字をつないで読む。題と札のあいだは、空白1つ
    const aiTitle = await page.locator('[id="up-syn:ai"] .up-title').evaluate(t => {
      const tag = t.lastElementChild && t.lastElementChild.matches('span.up-ai') ? t.lastElementChild : null;
      return { last: tag && tag.textContent, before: [...t.childNodes].filter(n => n !== tag).map(n => n.textContent).join('') };
    });
    check(where, 'AIが整えた項目：「AI要約」の札は、題のすぐあと（行全体がボタンなので、札はリンクにしない）', aiTitle.last === 'AI要約' && aiTitle.before === '給付金の請求期限を延ばす法案 ', aiTitle);
    check(where, 'AIが整えた項目：段階の印は、いまの段階のことばと、段階の数の点', (await page.locator('[id="up-syn:ai"] .up-stage .sg-w').innerText({ timeout: 3000 }).catch(() => '')).trim() === '審議中' && (await page.locator('[id="up-syn:ai"] .up-stage .sg-d i').count()) === 3, undefined);
    await page.locator('[id="up-syn:ai"] .up-h').click();
    const aiBody = page.locator('[id="up-syn:ai"] .up-body');
    check(where, '正式な名前を出す', (await aiBody.innerText()).includes('正式な名前：特定の給付金の支給に関する特別措置法の一部を改正する法律案'), undefined);
    const hrefs = await aiBody.locator('.srcs a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'リンクは https だけ。#:~:text= はそのまま', JSON.stringify(hrefs) === JSON.stringify([fragment]), hrefs);
    // 資料と、資料のポイント
    const docRows = await aiBody.locator('ul.docs li').evaluateAll(lis =>
      lis.map(li => {
        const a = li.querySelector('a');
        return [li.querySelector('.doc-k').textContent, a.textContent.trim(), a.getAttribute('href'), a.target, a.rel];
      })
    );
    // 新しいタブで開くリンクは、名前のあとに読み上げだけのひと言（components/Bits.tsx の NewTab）
    const NEW_TAB = '（新しいタブで開きます）';
    const docWant = [
      ['PDF', '法律案の概要' + NEW_TAB, 'https://www.example.go.jp/gaiyo.pdf', '_blank', 'noopener'],
      ['表', '新旧対照表' + NEW_TAB, 'https://www.example.go.jp/taisho.xlsx', '_blank', 'noopener'],
      ['ファイル', 'x.bin' + NEW_TAB, 'https://www.example.go.jp/x.bin', '_blank', 'noopener']
    ];
    check(where, '資料：https だけ、種類の印、別のタブで開く（そのことを名前のあとに言う）', JSON.stringify(docRows) === JSON.stringify(docWant), docRows);
    const ptHead = await aiBody.locator('.up-docs').nth(1).locator('.d-sub').locator('..').innerText();
    check(where, '資料のポイント：「AIが作成」と、確かめてほしいこと', ptHead.includes('資料のポイント') && ptHead.includes('AIが作成') && ptHead.includes('元の文と照らして'), ptHead);
    const pts = await aiBody.locator('ul.pts li').evaluateAll(lis =>
      lis.map(li => {
        const a = li.querySelector('.pt-p');
        // 点の文（折れる切れ目が入っているので、リンクを除いた残りの字の全部）
        const own = li.querySelector('.pt-t').cloneNode(true);
        for (const x of own.querySelectorAll('.pt-p')) x.remove();
        return [own.textContent.trim(), a && a.textContent.trim(), a && a.getAttribute('href'), a && a.target, li.querySelector('.pt-q').textContent];
      })
    );
    const ptWant = [
      ['請求の期限を2年延ばします。', '法律案の概要・3ページ' + NEW_TAB, 'https://www.example.go.jp/gaiyo.pdf#page=3', '_blank', '「請求期限を二年延長する」'],
      ['対照表の点です。', '新旧対照表' + NEW_TAB, 'https://www.example.go.jp/taisho.xlsx', '_blank', '「対照表の文」']
    ];
    check(where, '資料のポイント：ページへのリンク（#page=N）と、元の文', JSON.stringify(pts) === JSON.stringify(ptWant), pts);
    // 開いた中の段階の線：いまの段階には、行の印と同じことば
    const aiLine = await page.locator('[id="up-syn:ai"] .up-life > li').evaluateAll(ls => ls.map(li => (li.getAttribute('aria-current') === 'step' ? `【${li.querySelector('.tk-l').textContent}】` : li.querySelector('.tk-l').textContent)).join(' → '));
    check(where, '段階の線（いまの段階は、行の印と同じことば）', aiLine === '提出 → 【審議中】 → 成立', aiLine);
    check(where, 'AIが書いた動きを開くと、札の説明の1行と、その説明へのリンク', (await aiBody.locator('.ai-help a[href="#about/about-rules"]').count()) === 1 && (await aiBody.locator('.ai-help').innerText()).includes('「AI要約」の札：'), await aiBody.locator('.ai-help').allInnerTexts());
    const odd = await page.locator('[id="up-syn:odd"]').innerText();
    check(where, '知らない種類は「発表」、知らない分野は「その他」', odd.includes('発表') && odd.includes('その他'), odd);
    check(where, '段階のない項目には、段階の目盛りを出さない', (await page.locator('[id="up-syn:odd"] .up-stage').count()) === 0, undefined);
    await page.locator('[id="up-syn:min"] .up-h').click();
    // 何もない項目でも「ウォッチする」は出す。要点・資料の枠は出さない
    const minBody = page.locator('[id="up-syn:min"] .up-body');
    const minBtns = (await minBody.locator('button').allInnerTexts()).map(t => t.trim());
    check(
      where,
      '何もない項目を開いたとき',
      JSON.stringify(minBtns) === JSON.stringify(['ウォッチする']) &&
        (await minBody.innerText()).trim().endsWith('この発表には、公式ページのリンクがありません。') &&
        (await minBody.locator('.qa, .up-docs').count()) === 0,
      await minBody.innerText()
    );
    const dueToday = flat(await page.locator('[id="up-syn:today"] .up-when').innerText());
    check(where, 'きょうが締切', dueToday === `きょう締切${forms.dayText(today, today)}補助金`, dueToday);
    // 公募の段階の無い動きの、過ぎた締切：何が終わったのかを言えないので、種類のことばだけ
    const duePast = flat(await page.locator('[id="up-syn:past"] .up-when').innerText());
    check(where, '過ぎた締切は出さない', duePast === '補助金' && !(await page.locator('[id="up-syn:past"] .up-meta').innerText()).includes('締切'), duePast);
    await page.locator('[id="up-syn:same"] .up-h').click();
    check(where, '題と同じ「正式な名前」は出さない', !(await page.locator('[id="up-syn:same"]').innerText()).includes('正式な名前：'), undefined);
    await upOpen(page);
    await page.locator('#upAll').check();
    check(where, '定例の発表も出す：人事なども出る（同じ日は重要度の高い順で先頭）', (await page.locator('.up').first().getAttribute('id')) === 'up-syn:noise', await page.locator('.up').first().getAttribute('id'));
    await upOpen(page);
    await page.locator('#upAll').uncheck();
    await upFill(page, 'どこかの省');
    check(where, 'キーワード：発表元でも見つかる', (await page.locator('.up').count()) === 1, undefined);
    await upFill(page, '');
    await noOverflow('updates（開いたあと）');
    await page.screenshot({ path: SHOTS ? path.join(SHOTS, `synthetic-updates-${size.name}.png`) : undefined, fullPage: true });
    await done();
  }
}

/** 公募・意見募集の、きょうの状態と、AIが書いた文の札（checks/shared/calls.cjs）：行、行の「AIに聞く」、読み上げの名前 */
async function calls(R) {
  for (const size of SIZES) {
    const { where, page, go, inner, card, dayAt, dl, AI_T, CLOSED_T, humanQa, humanQaC, setDock, pressAsk, axAudit, loneMarks, tour, done } = await openCalls(R, size);
    await upFill(page, 'テスト');
    const ai = { st: await inner(`${card('syn:ai-call')} .up-stage .up-st`), when: flat(await inner(`${card('syn:ai-call')} .up-when`)), tag: await page.locator(`${card('syn:ai-call')} .up-title .up-ai`).count() };
    check(where, '動きの一覧：受付中の意見募集は「意見募集中」と締切（あと3日）。AIが書いた動きに「AI要約」', ai.st === '意見募集中' && ai.when.startsWith(`あと3日締切${dl(dayAt(3))}意見募集中`) && ai.tag === 1, ai);
    const closed = { title: await inner(`${card('syn:closed-call')} .up-title`), st: await inner(`${card('syn:closed-call')} .up-stage .up-st`), cls: await page.locator(`${card('syn:closed-call')} .up-st.closed`).count(), all: await inner(card('syn:closed-call')) };
    check(
      where,
      '動きの一覧：締切を過ぎた公募は「公募は終了」とその日。題は発表元の言葉のまま、受付中とは言わない',
      closed.title === CLOSED_T && closed.st === '公募は終了' && closed.cls === 1 && closed.all.includes(`${dl(dayAt(-3))}で締め切られました`) && !NOW_WORDS.test(closed.all.replace(closed.title, '')),
      closed
    );
    const cc = await inner(card('syn:closed-comment'));
    check(where, '動きの一覧：締切を過ぎた意見募集は「意見募集は終了」とその日', cc.includes('意見募集は終了') && cc.includes(`${dl(dayAt(-1))}で締め切られました`) && !NOW_WORDS.test(cc), cc);
    const nd = await inner(card('syn:nodate-call'));
    check(where, '動きの一覧：締切の日付が無い公募は、状態を言わない（段階の名前だけ）', !NOW_WORDS.test(nd) && !nd.includes('終了') && (await page.locator(`${card('syn:nodate-call')} .up-st`).count()) === 0 && nd.includes('公募'), nd);
    // 開くと、段階の線も、状態を言わない名前（「公募中」→「公募」）
    await page.locator(`${card('syn:closed-call')} .up-h`).click();
    await page.waitForSelector(`${card('syn:closed-call')} .up-life > li`, { timeout: 8000 }).catch(() => undefined);
    const steps = await page.locator(`${card('syn:closed-call')} .up-life > li`).evaluateAll(ls => ls.map(li => (li.getAttribute('aria-current') === 'step' ? `【${li.querySelector('.tk-l').textContent}】` : li.querySelector('.tk-l').textContent)).join(' → '));
    check(where, '動きの一覧：段階の線は、状態を言わない名前', steps === '【公募】 → 採択', steps);
    await page.locator(`${card('syn:closed-call')} .up-h`).click();
    await upFill(page, '');

    // 政策の動きの行の「AIに聞く」：AIが書いた題は、聞いた文（自分の吹き出し。札を付けられない）に引かず、「この件」で聞く。
    // 答えは開いている動きのことで、画面の1行に、その題と札。人が書いた題なら、これまでどおり題で聞く
    await go('updates/' + encodeURIComponent('syn:ai-call'));
    const bAi = await pressAsk(`${card('syn:ai-call')} .up-body button:has-text("AIに聞く")`);
    check(
      where,
      '政策の動きの行の「AIに聞く」：AIが書いた題を聞いた文に引かず「この件」で聞く。答えはその動きのこと、画面の1行に題と札',
      bAi.q === 'この件をわかりやすく説明して' && bAi.a.includes('［AI要約］AIが書いた要約の文です。') && bAi.a.includes(`意見募集は${dl(dayAt(3))}まで（あと3日）です。`) && bAi.tags === 1 && bAi.before.endsWith(` › ${AI_T}`),
      bAi
    );
    // 人が書いた題で、要点のある動き（上の humanQa。データに無ければ作ったもの）。変わることが2つ以上ある動き（予算案・消費税の法律）は、
    // 行が変わること1つずつなので、題ではなく、その行の名前で聞く（components/updates/Acts.tsx の one）
    const humanLabel = '政策の動きの行の「AIに聞く」：人が書いた題か、行の名前で聞く（「「…」をわかりやすく説明して」）';
    cases.ran(where, humanLabel, humanQa, '人が書いた題で、要点のある動きが、データに無い', humanQaC && humanQaC.from);
    if (!humanQa) check(where, `${humanLabel}（作った場合）：データから、作るもとの動きが見つかる`, false, '人が書いた、ふだん外す発表でない動きが無い');
    else {
      await go('updates/' + encodeURIComponent(humanQa.id));
      // 人が中身を書いた動きは、ふだんのページの行で開く。そのほかは、一覧の「この動き」で
      await page.waitForSelector(`${card(humanQa.id)} .up-acts`, { timeout: 8000 }).catch(() => undefined);
      const bHuman = await pressAsk(`${card(humanQa.id)} .up-acts button:has-text("AIに聞く")`);
      const humanName = humanQa.changes && humanQa.changes.length > 1 ? humanQa.changes[0].name : humanQa.title;
      check(where, humanLabel, bHuman.q === `「${humanName}」をわかりやすく説明して` && bHuman.tags === 0, bHuman);
    }
    await setDock(false);
    await tour(UP_LIST, card('syn:ai-call'));
    await tour('updates/' + encodeURIComponent('syn:ai-call'), `${card('syn:ai-call')} .up-body`);
    // ふだんのページ：受付中の意見募集の、題のリンクの並びに。AIが書いた題には札があり、読み上げの名前にも印。札の説明へは、並びの前の1行から
    await go('updates');
    await page.waitForSelector('#chg-say');
    const restSay = page.locator('#v-updates button[aria-controls="chg-rest-say"]');
    if ((await restSay.count()) && (await restSay.getAttribute('aria-expanded')) !== 'true') await restSay.click();
    const link = page.locator('#chg-say a.chg-pl', { has: page.locator('.up-ai') });
    await link.first().waitFor({ timeout: 8000 }).catch(() => undefined);
    const says = { links: (await link.allInnerTexts()).map(flat), help: await page.locator('#chg-say .ai-help a[href="#about/about-rules"]').count(), names: await axAudit(), lone: await loneMarks() };
    check(where, 'ふだんのページの「意見を出せること」：AIが書いた題に札。読み上げの名前にも印があり、札の説明へ行ける', says.links.length === 1 && says.links[0].startsWith(flat(AI_T)) && says.help === 1 && says.names.n > 0 && !says.names.bad.length && !says.lone.length, says);
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await go(UP_LIST);
      await upFill(page, 'テスト');
      await page.screenshot({ path: path.join(SHOTS, `callstate-updates-${size.name}.png`), fullPage: false });
      await upFill(page, '');
    }
    await done();
  }
}

/** 公募の動きと、同じ公募の制度の、締切より前に済ませる手順の期限（checks/shared/cutoffs.cjs）：動きの行と、そこから制度へ */
async function cutoffs(R) {
  const { u, p, runs } = cutoffCase(R);
  for (const run of runs) {
    const { day, size, scheme } = run;
    const { where, page, card, next, passed, md, flat, nextChip, wide, pastWhole, done } = await openCutoff(R, run);
    const chips = await page.locator(`${card} .up-stage .up-st`).allTextContents();
    const cutLine = (await page.locator(`${card} .up-cut`).count()) ? flat(await page.locator(`${card} .up-cut`).textContent()) : '';
    const href = await page.locator(`${card} .up-cut a`).getAttribute('href').catch(() => null);
    check(
      where,
      passed ? '動きの行：印は「公募中」のまま、となりに「依頼済みの人だけ」' : '動きの行：期限まえは、印は「公募中」だけ（「依頼済みの人だけ」は出さない）',
      JSON.stringify(chips) === JSON.stringify(passed ? ['公募中', '依頼済みの人だけ'] : ['公募中']),
      chips
    );
    check(
      where,
      passed ? '動きの行：期限を過ぎたことと、すでに依頼した人だけが申請できること（制度をさがすと同じことば）' : `動きの行：期限の札（${next && next.left === 0 ? 'きょうまで' : `あと${next ? next.left : '-'}日`}）`,
      passed
        ? cutLine.includes(flat(`${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`))
        : !!next && cutLine.includes(flat(nextChip(next))),
      cutLine
    );
    const w1 = await wide();
    check(where, '動きの行：横にはみ出さない', w1.doc <= w1.win, w1);
    if (passed) {
      const pw = await pastWhole(card);
      check(where, '動きの行：期限を過ぎたことの1文の日付と短いかっこ書きは、途中で折れない', pw.ok, pw);
    }
    // 1回押すと、その制度の行（同じ期限の札か、注意の文）
    if (href) await page.click(`${card} .up-cut a`);
    await page.waitForSelector(`[id="prog-${p.id}"]`, { timeout: 8000 }).catch(() => undefined);
    const hashNow = await page.evaluate(() => decodeURIComponent(location.hash));
    const progCut = (await page.locator(`[id="prog-${p.id}"] ${passed ? '.fd-cutpast' : '.fd-cut'}`).count()) === 1;
    check(where, `動きの行から1回押すと、制度の行（#find/${p.id}）。そこにも同じ期限の${passed ? '注意の文' : '札'}`, decodeURIComponent(href || '') === `#find/${p.id}` && hashNow === `#find/${p.id}` && progCut, { href, hashNow, progCut });
    if (SHOTS && size.width <= 390) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.goto(BASE + '#updates/' + encodeURIComponent(u.id));
      await page.waitForSelector(`${card} .up-stage`);
      await page.locator(card).screenshot({ path: path.join(SHOTS, `callcut-${day}-${size.name}-${scheme}.png`) });
    }
    await done();
  }
}

/** 開いたままのタブで、日付が変わる（checks/shared/midnight.cjs）：行の状態と、読む人の場所・フォーカス・打った文字・開いた行 */
async function midnight(R) {
  for (const how of HOWS) {
    const { where, page, inner, D, D1, dl, dl0, cross, done } = await openMidnight(R, how);
    // 動きの一覧：打った文字・開いた行・フォーカス・スクロールを用意して、0時をまたぐ
    await page.goto(BASE + '#' + UP_LIST);
    await page.waitForSelector(viewSel(UP_LIST));
    // 起動のあとに届くファイルが、みな届いてから（届いたときの描き直しと、0時の描き直しを分けて見る）
    await page.waitForLoadState('networkidle');
    // 読み込み直したら消える印（下で、残っているかを見る）
    await page.evaluate(() => {
      window.__sameLoad = true;
    });
    await upFill(page, '日付テスト');
    await page.locator('[id="up-syn:due-tomorrow"] .up-h').click();
    await upOpen(page);
    await page.focus('#upQ');
    // 開いた中を読んでいるところ（開いた中の上の端が、上の帯のすぐ下）。0時に行の高さが変わる動き（きょうが締切だったもの）は、その上にある。
    // 位置は、スクロールが止まったときに履歴へ書く（App.tsx の useScrollPlace）
    const bodyTop = () => page.evaluate(() => document.querySelector('[id="up-syn:due-tomorrow"] .up-body').getBoundingClientRect().top);
    await page.evaluate(() => {
      const hdr = document.querySelector('.hdr').getBoundingClientRect();
      window.scrollBy(0, document.querySelector('[id="up-syn:due-tomorrow"] .up-body').getBoundingClientRect().top - hdr.bottom - 8);
    });
    await page.waitForTimeout(200);
    const when = async id => flat(await inner(`[id="up-${id}"] .up-when`));
    const st = id => inner(`[id="up-${id}"] .up-stage .up-st`);
    const u0 = { today: await when('syn:due-today'), todaySt: await st('syn:due-today'), tomorrow: await when('syn:due-tomorrow') };
    check(where, '動きの一覧（23時59分）：「きょう」と「あした」', u0.today.startsWith(`きょう締切${dl0(D)}意見募集中`) && u0.todaySt === '意見募集中' && u0.tomorrow.startsWith(`あした締切${dl0(D1)}公募中`), u0);
    const place0 = { y: await page.evaluate(() => window.scrollY), top: await bodyTop() };
    await cross(
      async () => {
        check(where, '（確かめの前提）0時の前は、まだ前の日のまま', (await when('syn:due-today')).startsWith('きょう締切'), await when('syn:due-today'));
      },
      async () => {
        check(where, '（確かめの前提）タイマーが動かないあいだは、前の日のまま', (await when('syn:due-today')).startsWith('きょう締切'), await when('syn:due-today'));
      }
    );
    const u1 = { today: await when('syn:due-today'), todaySt: await st('syn:due-today'), tomorrow: await when('syn:due-tomorrow'), tomorrowSt: await st('syn:due-tomorrow') };
    check(
      where,
      '動きの一覧（0時を過ぎて）：きょうが締切だった意見募集は「意見募集は終了」とその日、あしたが締切だった公募は「きょう」（読み込み直さない）',
      u1.todaySt === '意見募集は終了' && u1.today.includes(`${dl(D)}で締め切られました`) && !u1.today.includes('きょう') && u1.tomorrowSt === '公募中' && u1.tomorrow.startsWith(`きょう締切${dl(D1)}公募中`) && (await page.evaluate(() => window.__sameLoad === true)),
      u1
    );
    const place1 = await page.evaluate(() => ({
      y: window.scrollY,
      top: document.querySelector('[id="up-syn:due-tomorrow"] .up-body').getBoundingClientRect().top,
      focus: document.activeElement && document.activeElement.id,
      q: document.getElementById('upQ').value,
      open: document.querySelector('[id="up-syn:due-tomorrow"] .up-h').getAttribute('aria-expanded')
    }));
    check(
      where,
      '動きの一覧：日付が変わっても、読んでいた場所・フォーカス・打った文字・開いた行はそのまま',
      place0.y > 0 && Math.abs(place1.top - place0.top) <= 1 && place1.focus === 'upQ' && place1.q === '日付テスト' && place1.open === 'true',
      { place0, place1 }
    );
    await done();
  }
}

/** アドレスの1件が、いまのデータに無いとき（checks/shared/nothere.cjs） */
async function notHere(R) {
  const { visible } = R;
  for (const [width, scheme] of FRAMES) {
    const { where, page, arrive, count, once, sayOf, done } = await openNotHere(R, [width, scheme]);
    const title = 'この動きは、いまの一覧にありません。';
    const text = `政策の動きの一覧には、集めた日の${forms.dayText(forms.jstOf(R.data.updates.generatedAt).ymd, R.today)}までの、7〜60日の動きを並べています（大事な動きほど長く、国会の法案は1年あまり残します）。それより前の動きは、一覧から外れます。`;
    const r = await arrive('updates/zz-もう無い動き', 'updates');
    check(where, '政策の動き：無い動きを指すと、ページの上に1行（何が無いか・なぜか）', r.lines === 1 && r.line.startsWith(title) && r.line.includes(text) && r.first, r);
    check(where, '政策の動き：行き先は一覧とサイト内をさがす', JSON.stringify(r.ways) === JSON.stringify([['#updates/list', '動きの一覧へ'], ['#search', 'サイト内をさがす']]), r.ways);
    check(where, '政策の動き：ふだんのページは、いつもどおり下に出る（一覧は描かない）', (await count('#v-updates .chg-rows > .chg')) > 0 && (await count('#v-updates .up')) === 0, await count('#v-updates .chg-rows > .chg'));
    check(where, '政策の動き：アドレスは書きかえない', r.hash === '#updates/zz-もう無い動き', r.hash);
    check(where, '政策の動き：1回だけ、静かに読み上げる', once(r.said, sayOf(title, text)) && (await page.locator('#ykSay[role="status"]').count()) === 1 && (await page.locator('main .nh-line[role], main .nh-line [role="alert"]').count()) === 0, r.said);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-updates-${width}-${scheme}.png`) });
    await page.click('main .nh-line a[href="#updates/list"]');
    await page.waitForFunction(() => location.hash === '#updates/list');
    // アドレスが変わってから、画面が描き直されるのを待つ
    await page.waitForFunction(() => !document.querySelector('main .nh-line'), null, { timeout: 4000 }).catch(() => undefined);
    await page.waitForSelector('#v-updates .feed .up', { timeout: 8000 }).catch(() => undefined);
    check(where, '政策の動き：一覧へ行くと、1行は消えて、一覧が出る', (await page.locator('main .nh-line').count()) === 0 && (await count('#v-updates .feed .up')) === Math.min(60, visible.length), await count('#v-updates .feed .up'));
    // いまのデータにある動きを指すときは、1行を出さない（一覧の「この動き」に出る動きと、ふだんのページに行のある動き）
    for (const u of [nearList(R, 0), visible.find(x => x.changes && x.changes.length)].filter(Boolean)) {
      const r2 = await arrive('updates/' + encodeURIComponent(u.id), 'updates', `[id="up-${u.id}"]`);
      check(where, `政策の動き：いまのデータにある動きには、1行を出さない（${listOnly(R.data, u) ? '一覧の「この動き」' : 'ふだんのページの行'}）`, r2.lines === 0 && (await count(`[id="up-${u.id}"]`)) === 1, { id: u.id, ...r2 });
    }
    await done();
  }
}

/** 段階の印と線・段階の無い発表・札の形（checks/shared/stages.cjs） */
async function stages(R) {
  const { upById, dotsOf, newestOf, goingC, goingW, BARE0, BARE, bare, bareC } = stageFacts(R);
  for (const frame of STAGE_FRAMES) {
    const s = await openStages(R, frame);
    if (!s) continue;
    const { where, useCase, closeDock, markOf, done } = s;
    let page = s.page;
    s.onPage(p => (page = p));

    // 進めている段階の案件の、いちばん新しい動き：行の印と、開いた中の段階の線
    ranOnce(where, '進めている段階の案件の段階の線・かんたん応答・さがすの行・政策の動きの行', goingW, '実データに、着いた段階より先に出来事のある案件が無い', goingC && goingC.from);
    if (!goingW) check(where, '進めている段階の案件（作った場合）：データから、作るもとの案件と動きが見つかる', false, undefined);
    else {
      const going = goingW;
      const goingBack = goingC ? await useCase(goingC.files, [goingC.item], 'updates') : null;
      // 案件と同じ段階にある、案件の動き（政策の動きの行・開いた中の段階の線も、同じことばと形）
      const { ups, top } = newestOf(going);
      if (top) {
        await page.goto(BASE + '#' + upAt(top.id));
        await page.waitForSelector(`[id="up-${top.id}"] .up-body`, { timeout: 15000 });
        await closeDock();
        const [mk] = await markOf(`[id="up-${top.id}"] .up-stage .sg`);
        check(where, '政策の動きの行：案件のいちばん新しい動きは、段階の線と同じことばと点', !!mk && mk.word === going.word && mk.dots.join() === dotsOf(going).join(), mk);
        const line = await page.locator(`[id="up-${top.id}"] .up-life > li`).evaluateAll(ls =>
          ls.map(li => {
            const l = li.querySelector('.tk-l').cloneNode(true);
            for (const s of l.querySelectorAll('.sr')) s.remove();
            return { cls: li.className, cur: li.getAttribute('aria-current') === 'step', t: l.textContent };
          })
        );
        check(
          where,
          '政策の動きの開いた中の段階の線：着いた段階は塗り、進めている段階は半分の塗りの形で、行の印と同じことば',
          line.length === going.n && line.every((l, i) => l.cls === ({ on: 'done', nr: 'unrec', go: 'now go', cur: 'now', '': '' })[dotsOf(going)[i]] && l.cur === (i === going.at)) && line[going.at].t === going.word,
          line
        );
      } else check(where, `政策の動きの行：「${going.title}」の、進めている段階の動きが、政策の動きにある`, false, ups.map(u => u.id));
      if (goingBack) await goingBack();
    }

    // 段階の無い発表：行にも、開いた中にも、段階の印と線を出さない
    ranOnce(where, '段階の無い発表のウォッチの画面', bare, `${BARE0} が無いか、段階がある`, bareC && bareC.from);
    const bareBack = bareC ? await useCase(bareC.files, null, 'updates') : null;
    if (bare && !bare.stage) {
      await page.goto(BASE + '#' + upAt(BARE));
      await page.waitForSelector(`[id="up-${BARE}"] .up-body`, { timeout: 15000 });
      check(where, '段階の無い発表：政策の動きの行にも、開いた中にも、段階の印と線を出さない', (await page.locator(`[id="up-${BARE}"] .sg, [id="up-${BARE}"] .up-life`).count()) === 0, undefined);
    } else check(where, '段階の無い発表のウォッチの画面（作った場合）：データから、作るもとの発表が見つかる', false, BARE);
    if (bareBack) await bareBack();

    // 行の大きさの段階の印：段階の数の点と、いまの段階のことば。ことばの札は、公募の状態の札と同じ形
    await page.goto(BASE + '#' + UP_LIST);
    await page.waitForSelector(viewSel(UP_LIST));
    await closeDock();
    await page.waitForSelector('#v-updates .up');
    const rowsU = await page.locator('#v-updates .up').evaluateAll(cs =>
      cs.slice(0, 60).map(c => {
        const s = c.querySelector('.up-stage .sg');
        return { id: c.id.replace(/^up-/, ''), has: !!s, n: s ? s.querySelectorAll('.sg-d i').length : 0, word: s ? (s.querySelector('.sg-w, .up-st') || {}).textContent || '' : '' };
      })
    );
    const wrongU = rowsU.filter(r => {
      const u = upById.get(r.id);
      const n = u && u.stage && u.stage.steps ? u.stage.steps.length : 0;
      return r.has !== n > 0 || (n > 0 && (r.n !== n || !r.word));
    });
    check(where, '政策の動きの行：段階のある動きだけに、段階の数の点と、いまの段階のことば（段階の無い動きには出さない）', rowsU.some(r => r.has) && wrongU.length === 0, wrongU.slice(0, 5));
    // ことばの札と、公募の状態の札は、同じ形（大きさ・太さ・ふち・丸み・余白）。状態の点は、状態のある札だけ
    const looks = await page.evaluate(() => {
      const pick = el => {
        const s = getComputedStyle(el);
        return { font: s.fontSize, weight: s.fontWeight, border: `${s.borderTopWidth} ${s.borderTopStyle}`, radius: s.borderTopLeftRadius, pad: `${s.paddingLeft} ${s.paddingRight}`, line: s.lineHeight };
      };
      const w = document.querySelector('#v-updates .sg .sg-w');
      const c = document.querySelector('#v-updates .sg .up-st');
      // 公募の状態の札が一覧に無いときは、同じ場所に置いた札で比べる
      let made = null;
      if (w && !c) {
        made = document.createElement('span');
        made.className = 'st open up-st';
        made.textContent = '公募中';
        w.parentElement.insertBefore(made, w);
      }
      const r = w ? { word: pick(w), call: pick(c || made) } : null;
      if (made) made.remove();
      return r;
    });
    check(where, '段階のことばの札は、公募の状態の札と同じ形', !!looks && JSON.stringify(looks.word) === JSON.stringify(looks.call), looks);

    // AIの札の形：同じ行の、ほかのことば（段階・種類・分野・発表元）には無い、細いふちの丸い札。色だけでは分けない。字は15px以上で、題より小さい
    const shape = await page.evaluate(() => {
      const row = [...document.querySelectorAll('#v-updates .up')].find(a => a.querySelector('.up-stage') && a.querySelector('.up-meta span'));
      const host = row.querySelector('.up-title');
      const ai = document.createElement('span');
      ai.className = 'up-ai';
      ai.textContent = 'AI要約';
      host.append(ai);
      const of = el => {
        const s = getComputedStyle(el);
        return { border: s.borderTopStyle === 'none' ? 0 : parseFloat(s.borderTopWidth), radius: parseFloat(s.borderTopLeftRadius), h: el.getBoundingClientRect().height, font: parseFloat(s.fontSize) };
      };
      const r = { ai: of(ai), title: of(host), others: [...row.querySelectorAll('.up-stage .sg > span, .up-type, .up-meta > *')].map(of) };
      ai.remove();
      return r;
    });
    check(
      where,
      'AIの札は、行のほかのことばと形でちがう（細いふちの丸い札は、AIの札だけ。色だけでは分けない）',
      shape.ai.border > 0 && shape.ai.radius >= shape.ai.h / 2 - 1 && shape.ai.font >= 15 && shape.ai.font < shape.title.font && shape.others.length >= 3 && shape.others.every(o => o.border === 0),
      shape
    );
    await done();
  }
}

/*
 * 動きの一覧の段階の線と行の段階の点も、審議が止まった法案は、ウォッチの案件の段階の線と同じ止まった形（320px・1440px、ライト・ダーク）。
 * 見る法案は、上の止まった法案と同じ決まり（recordedStops）で選んだ法案の動き（案件と同じIDの動きか、人がその法案の中身を書いた動き）。
 * 一覧の中で開き（kit.cjs の upAt）、
 *   ・開いた中の段階の線（.up-life）：止まった段階がいまの段階（.now。進めているところの .go は無い）。その先の段階は .stp で、前の段階とつなぐ線が無く、
 *     点は着いていない段階よりうすい輪（点線にしない）。線の下に、ウォッチの案件の段階の線と同じ1文「審議が止まり、この先の段階には進んでいません。」が1回だけ
 *   ・行の段階の点（.sg-d）：止まった段階より先の点は .stp で、前の点とつなぐ線が無く、輪は着いていない点よりうすい
 * 動いている法案（止まっていない国会の議案の動きで、いまの段階より先の段階のあるもの。案件の並びの順で最初のもの）は、これまでどおり、
 * 先の段階も線でつなぎ、止まった形も、止まったことの1文も使わない
 */
async function stopped(R) {
  const { browser } = R;
  const { upById, staged, stopped } = stageFacts(R);
  const STOP_TEXT = '審議が止まり、この先の段階には進んでいません。';
  /** 止まった形の輪：形と太さはふつうの輪と同じで、色だけうすい（ringOf の「形 太さ 色 中の色」） */
  const faint = x => x.ring.startsWith('solid ') && x.ring !== x.plain && x.ring.split(' ').slice(0, 2).join() === x.plain.split(' ').slice(0, 2).join();
  /** 法案の動き：段階の並びが、案件と同じもの */
  const ownUpdate = m => [m.id, ...(m.updateIds || [])].map(id => upById.get(id)).find(u => u && u.stage && Array.isArray(u.stage.steps) && u.stage.steps.join() === m.steps.join()) || null;
  const stopUp = stopped ? ownUpdate(stopped) : null;
  const stopAt = stopUp && STOPPED.test(stopUp.stage.label || '') ? stopUp.stage.index : null;
  const movingUp = staged
    .filter(m => /^gian:/.test(m.id) && !stopOf(m))
    .map(ownUpdate)
    .find(u => u && u.stage.index < u.stage.steps.length - 1);
  for (const [width, scheme] of STOP_FRAMES) {
    const where = `政策の動きの止まった段階/${width}/${scheme}`;
    console.log(`\n== ${where} ==`);
    if (stopAt == null)
      skip(
        where,
        '止まった法案の動きの、段階の線と行の点の止まった形',
        stopped ? `止まった法案（${stopped.id}）の動きが、いまの動き（updates/latest.json）に、止まった審議状況のことばで無い` : '実データ（matters.json）に、止まったことを記録した法案が無い'
      );
    if (!movingUp) skip(where, '動いている法案の動きの、段階の線と行の点', '実データに、止まっていない国会の議案の動きで、いまの段階より先の段階のあるものが無い');
    if (stopAt == null && !movingUp) continue;
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    /** 一覧の中で開いた動きの行の、段階の線と行の点の形 */
    const shapeOf = async id => {
      await page.goto(BASE + '#' + upAt(id));
      const card = `[id="up-${id}"]`;
      await page.waitForSelector(`${card} .up-life > li`, { timeout: 15000 });
      if (await page.locator('#shell.dock-open').count()) {
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      }
      await fontsSettled(page);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.locator(card).screenshot({ path: path.join(SHOTS, `updates-stage-${id.replace(/[^\w-]/g, '_')}-${width}-${scheme}.png`) });
      }
      return page.locator(card).evaluate(a => {
        /** 点の形：輪の形・太さ・色と、中の色 */
        const ringOf = (el, pseudo) => {
          const cs = getComputedStyle(el, pseudo);
          return [cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor, cs.backgroundColor].join(' ');
        };
        /** class を外したときの点の形（着いていない段階の、ふつうの輪） */
        const plainOf = (el, pseudo) => {
          const was = el.className;
          el.className = '';
          const ring = ringOf(el, pseudo);
          el.className = was;
          return ring;
        };
        const lis = [...a.querySelectorAll('.up-life > li')];
        return {
          track: lis.map(li => ({
            cls: li.className,
            // 前の段階とつなぐ線は、前の段階が描く（1つめの段階には無い）。on は、この段階から先への線
            line: li.previousElementSibling ? getComputedStyle(li.previousElementSibling, '::before').display : '',
            on: getComputedStyle(li, '::before').display,
            ring: ringOf(li, '::after'),
            plain: plainOf(li, '::after'),
            sr: [...li.querySelectorAll('.sr')].map(x => x.textContent).join('')
          })),
          dots: [...a.querySelectorAll('.sg-d i')].map(i => ({ cls: i.className, line: getComputedStyle(i, '::before').display, ring: ringOf(i, null), plain: plainOf(i, null) })),
          cur: lis.findIndex(li => li.getAttribute('aria-current') === 'step'),
          said: [...a.querySelectorAll('.life-stop')].map(x => (x.previousElementSibling === a.querySelector('.up-life') ? x.innerText.replace(/\s+/g, '') : '線の下ではない')),
          part: (a.querySelector('.up-lifew') || a).textContent,
          wide: document.documentElement.scrollWidth <= document.documentElement.clientWidth
        };
      });
    };

    if (stopAt != null) {
      const g = await shapeOf(stopUp.id);
      const steps = stopUp.stage.steps;
      const later = g.track.slice(stopAt + 1);
      check(
        where,
        `止まった法案の動き（${stopUp.id}）：段階の線は、止まった段階（${steps[stopAt]}）がいまの段階で、その先を進めているところとしては描かない`,
        g.track.length === steps.length &&
          g.cur === stopAt &&
          // 止まった段階より前は、済み（記録のある段階）か記録なし（記録の無い段階：components/UpdateBits.tsx の stepForm）
          g.track.every((x, i) => !/\bgo\b/.test(x.cls) && (i < stopAt ? /\b(?:done|unrec)\b/.test(x.cls) : i === stopAt ? /\bnow\b/.test(x.cls) : !/\b(?:done|unrec|now)\b/.test(x.cls))),
        { stopAt, cls: g.track.map(x => x.cls), cur: g.cur }
      );
      check(
        where,
        `止まった法案の動き（${stopUp.id}）：止まった段階より先の段階（${steps.slice(stopAt + 1).join('・') || 'なし'}）は、ウォッチの案件の段階の線と同じ止まった形（.stp：前の段階とつなぐ線が無く、点は着いていない段階よりうすい輪）。線の下の1文「${STOP_TEXT}」は、見える所に1回だけ`,
        later.length === 0
          ? g.said.length === 0
          : later.every(x => /\bstp\b/.test(x.cls) && x.line === 'none' && x.on === 'none' && faint(x) && !x.sr) && g.said.join() === STOP_TEXT && g.part.split('審議が止まり').length === 2,
        { later, said: g.said }
      );
      check(
        where,
        `止まった法案の動き（${stopUp.id}）：行の段階の点も、止まった段階より先の点は止まった形（.stp：前の点とつなぐ線が無く、輪は着いていない点よりうすい）`,
        g.dots.length === steps.length &&
          g.dots.every((x, i) => (i > stopAt ? /\bstp\b/.test(x.cls) && x.line === 'none' && faint(x) : !/\bstp\b/.test(x.cls))),
        g.dots
      );
      check(where, '止まった法案の動きの行：横にはみ出さない', g.wide, undefined);
    }

    if (movingUp) {
      const g = await shapeOf(movingUp.id);
      check(
        where,
        `動いている法案の動き（${movingUp.id}）：段階の線は、これまでどおり、先の段階も前の段階と線でつなぎ（点はふつうの輪）、止まった形（.stp）も、止まったことの1文も使わない`,
        g.track.length === movingUp.stage.steps.length &&
          g.cur >= 0 &&
          g.cur < g.track.length - 1 &&
          g.track.every(x => !/\bstp\b/.test(x.cls)) &&
          g.said.length === 0 &&
          g.track.slice(1).every(x => x.line !== 'none') &&
          g.track.slice(g.cur + 1).every(x => x.ring === x.plain),
        g.track
      );
      check(
        where,
        `動いている法案の動き（${movingUp.id}）：行の段階の点も、これまでどおり、先の点も前の点と線でつなぎ、止まった形（.stp）は使わない`,
        g.dots.length === movingUp.stage.steps.length && g.dots.every(x => !/\bstp\b/.test(x.cls)) && g.dots.slice(1).every(x => x.line !== 'none'),
        g.dots
      );
      check(where, '動いている法案の動きの行：横にはみ出さない', g.wide, undefined);
    }
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

/** 「動きの一覧」のいま：アドレス・履歴の長さ・行の数・件数の文・条件の札・ことばの欄・開いた行・「この動き」の節があるか・位置 */
const state = page =>
  page.evaluate(() => ({
    hash: decodeURIComponent(location.hash),
    raw: location.hash,
    len: history.length,
    cards: document.querySelectorAll('#v-updates .feed article.up').length,
    cnt: (document.querySelector('#v-updates .up-cnt') || {}).textContent || null,
    conds: [...document.querySelectorAll('#v-updates .up-conds button')].map(b => b.getAttribute('aria-label')),
    q: (document.getElementById('upQ') || {}).value,
    open: [...document.querySelectorAll('#v-updates .feed .up-body')].map(b => b.closest('article.up').id),
    pt: !!document.querySelector('#v-updates .up-pt'),
    y: Math.round(scrollY)
  }));
/** 一覧が出るのを待つ */
const shown = page => page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]') && document.querySelector('#v-updates .feed article.up'));

/*
 * 絞り込みと開いた動きはアドレスに。件数は絞り込みの行に。
 * アドレス（state/route.ts の updatesArg）：押してえらぶ条件は履歴に積み、打ったことばと行の開け閉めは書きかえる。
 * 読み直し・「戻る」「進む」で、同じ条件・同じ開いた動き・同じ位置に戻る。
 * 件数：絞り込みの行の「35件」（数字が先。読み上げの欄ではない）。変わったら、打ち終わってから「お知らせ」の欄で1回だけ言う。
 * ことばの欄：日本語の変換中は、絞り込まない・アドレスを書かない・読み上げない（確定してから）。
 */
async function address(R) {
  const { browser, pinned, visible } = R;
  const where = '動きの一覧のアドレスと件数';
  console.log(`\n== ${where} ==`);
  const n = x => x.toLocaleString('ja-JP');
  const hits = (list, q) => list.filter(u => norm(`${u.title}\n${u.summary}\n${u.ministry}`).includes(norm(q)));
  const laws = visible.filter(u => u.type === 'law');
  // ことば：法律の動きの府省の名前（法律だけの一覧で、1件以上に合う）
  const lawWord = (laws.find(u => u.ministry) || {}).ministry || '';

  if (!laws.length || !lawWord) skip(where, '絞り込みとアドレス', '法律の動き（府省の名前つき）がデータに無い');
  else {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
    const page = await context.newPage();
    await page.goto(BASE + '#' + UP_LIST);
    await shown(page);
    if (await page.locator('#shell.dock-open').count()) {
      await page.click('.dock .icon-btn');
      await page.waitForSelector('#shell:not(.dock-open)');
    }
    const s0 = await state(page);
    // 件数は、帯の1文の中に、数字を先に。絞り込みのボタン（#upF）と同じ帯にあり、どちらも最初の画面に見える（条件を変えた結果が、その場で分かる）。
    // 読み上げの欄ではない
    const cntLine = await page.evaluate(LIVE => {
      const c = document.querySelector('#v-updates .up-cnt');
      const f = document.getElementById('upF');
      if (!c || !f) return null;
      const a = c.getBoundingClientRect();
      const b = f.getBoundingClientRect();
      const floor = document.querySelector('.tabbar').getBoundingClientRect().top;
      return { line: (c.closest('p, div') || c).textContent.trim(), sameBand: !!c.closest('.k-band') && c.closest('.k-band') === f.closest('.k-band'), seen: Math.min(a.top, b.top) >= 0 && Math.max(a.bottom, b.bottom) <= floor, live: !!c.closest(LIVE) || !!c.querySelector(LIVE), first: c.firstElementChild && c.firstElementChild.tagName };
    }, LIVE);
    check(where, '件数は、絞り込みのボタンと同じ帯に「N件」（数字が先。どちらも最初の画面に見える。読み上げの欄ではない）', s0.cnt === `${n(visible.length)}件` && !!cntLine && cntLine.line === `載せている動きは、${n(visible.length)}件。` && cntLine.sameBand && cntLine.seen && !cntLine.live && cntLine.first === 'B', { cnt: s0.cnt, cntLine });
    check(where, '絞り込みの欄は、ボタン（aria-expanded="false"）でたたんだ形から', (await page.getAttribute('#upF', 'aria-expanded')) === 'false' && (await page.locator('#upFP').isHidden()), undefined);

    // 押してえらぶ条件：アドレスに書いて、履歴に積む
    await upOpen(page);
    check(where, '絞り込みのボタンで欄が開く（aria-expanded="true"・aria-controls の欄が見える）', (await page.getAttribute('#upF', 'aria-expanded')) === 'true' && (await page.getAttribute('#upF', 'aria-controls')) === 'upFP' && (await page.locator('#upFP').isVisible()), undefined);
    await page.click('#v-updates .chips[aria-label="種類"] button:has-text("法律")');
    await page.waitForFunction(() => location.hash === '#updates/type=law');
    const s1 = await state(page);
    check(where, '種類をえらぶと、アドレスは #updates/type=law で、履歴に1つ積む', s1.len === s0.len + 1 && s1.cnt === `${n(laws.length)}件` && JSON.stringify(s1.conds) === JSON.stringify(['種類「法律」の条件を外す']), { s0: s0.len, s1 });
    check(where, '条件を変えても、絞り込みの欄は開いたまま', (await page.getAttribute('#upF', 'aria-expanded')) === 'true', undefined);

    // 打ったことば：履歴は積まずに書きかえる。件数は、打ち終わってから1回だけ言う（種類をえらんだときの読み上げは、先に出し切る）
    if (pinned != null) await settleSay(page);
    await spyLive(page);
    await page.focus('#upQ');
    await page.keyboard.type(lawWord);
    const want = hits(laws, lawWord);
    await page.waitForFunction(w => decodeURIComponent(location.hash) === `#updates/type=law&q=${w}`, lawWord);
    if (pinned != null) {
      await settleSay(page);
      const said = (await liveLog(page)).filter(x => x.at === 'ykSay');
      check(where, '件数は、打ち終わってから「お知らせ」の欄で1回だけ「N件」と言う（打つたびには言わない）', JSON.stringify(said) === JSON.stringify([{ at: 'ykSay', text: `${n(want.length)}件` }]), said);
    }
    const s2 = await state(page);
    check(where, 'ことばを打つと、アドレスに書くが、履歴は積まない', s2.len === s1.len && s2.cnt === `${n(want.length)}件` && s2.conds.includes(`ことば「${lawWord}」の条件を外す`), s2);

    // 行を開く：アドレスに open=…（履歴は積まない）。少し下へ動いてから、読み直す
    const target = want[Math.min(2, want.length - 1)];
    const sel = `[id="up-${target.id}"]`;
    await page.click(`${sel} .up-h`);
    await page.waitForSelector(`${sel} .up-body`);
    const openHash = `#updates/type=law&q=${lawWord}&open=${target.id}`;
    const s3 = await state(page);
    check(where, '行を開くと、アドレスに開いた動き（open=）を書く。履歴は積まない', s3.hash === openHash && s3.len === s1.len, s3);
    await page.evaluate(sel => {
      const el = document.querySelector(sel);
      window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + scrollY - 120));
    }, sel);
    await page.waitForFunction(() => scrollY > 0).catch(() => undefined);
    // 位置は、スクロールが止まったときに履歴の項目へ書く（App.tsx の useScrollPlace）。時計を進めて書かせる
    if (pinned != null) await page.clock.runFor(1000);
    // 同じ位置：開いた行が、画面の同じ高さに来る（読み直すと絞り込みの欄はたたんだ形から出るので、その分だけ scrollY は小さくなる。
    // スクロールの仕組みは、上に見えていた要素を同じ高さに戻す：lib/scrollMemory.ts）
    const topOf = sel => page.evaluate(sel => Math.round(document.querySelector(sel).getBoundingClientRect().top), sel);
    const yBefore = await page.evaluate(() => Math.round(scrollY));
    const topBefore = await topOf(sel);
    await page.reload();
    await page.waitForSelector(`${sel} .up-body`);
    await page.waitForFunction(([sel, top]) => Math.abs(document.querySelector(sel).getBoundingClientRect().top - top) <= 2, [sel, topBefore], { timeout: 8000 }).catch(() => undefined);
    const s4 = await state(page);
    const topAfter = await topOf(sel);
    check(
      where,
      '読み直すと、同じ条件（種類・ことば）・同じ開いた動き・同じ位置（開いた行が画面の同じ高さ）',
      s4.hash === openHash && s4.cnt === s3.cnt && JSON.stringify(s4.conds) === JSON.stringify(s3.conds) && JSON.stringify(s4.open) === JSON.stringify([`up-${target.id}`]) && s4.y > 0 && Math.abs(topAfter - topBefore) <= 2,
      { s4, yBefore, topBefore, topAfter }
    );
    // 欄はたたんだ形から出る（あることばは、帯の条件の札で見える）。開くと、打ったことばが入っている。このあとの「戻る」「進む」は、開いたままで
    check(where, '読み直したあとも、絞り込みの欄を開くと、打ったことばが入っている', (await page.locator('#upQ').count()) === 0 && (await upOpen(page), (await state(page)).q === lawWord), await state(page));
    // 「戻る」：種類をえらぶ前（#updates/list）へ。「進む」：同じ条件・同じ開いた動き
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#updates/list');
    await page.waitForFunction(() => !document.querySelector('#v-updates .feed .up-body'));
    const s5 = await state(page);
    check(where, '「戻る」で、種類をえらぶ前（条件なし・開いた動きなし）へ', s5.cnt === `${n(visible.length)}件` && s5.conds.length === 0 && s5.q === '' && s5.open.length === 0, s5);
    await page.goForward();
    await page.waitForFunction(h => decodeURIComponent(location.hash) === h, openHash);
    await page.waitForSelector(`${sel} .up-body`);
    const s6 = await state(page);
    check(where, '「進む」で、同じ条件と同じ開いた動き', s6.q === lawWord && JSON.stringify(s6.conds) === JSON.stringify(s3.conds) && JSON.stringify(s6.open) === JSON.stringify([`up-${target.id}`]), s6);
    // 条件の札で外す（えらんで外すので履歴に積む）。札は消えるので、フォーカスは絞り込みのボタンへ
    const len6 = s6.len;
    await page.click('#v-updates .up-conds button[aria-label^="種類"]');
    await page.waitForFunction(() => !location.hash.includes('type='));
    const s7 = await state(page);
    check(
      where,
      '条件の札を押すと、その条件だけを外す（履歴に積む）。フォーカスは絞り込みのボタンへ',
      !s7.hash.includes('type=') && s7.hash.includes(`q=${lawWord}`) && s7.len === len6 + 1 && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'upF',
      s7
    );
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(SHOTS, 'updates-conds-390-light.png') });
    }

    // 日本語の変換中は、絞り込まない・アドレスを書かない・読み上げない。確定したら、そのことばで絞る（履歴は積まない）。
    // 新しい文書で開く（同じ文書のままアドレスだけを #updates/list にすると、条件が変わったので件数を1回読み上げる。それは変換中のものではない）
    await page.goto('about:blank');
    await page.goto(BASE + '#' + UP_LIST);
    await shown(page);
    await upOpen(page);
    await spyLive(page);
    const cdp = await context.newCDPSession(page);
    await page.locator('#upQ').focus();
    const i0 = await state(page);
    const seen = [];
    for (const c of ['こ', 'こそ', 'こそだ', 'こそだて', '子育て']) {
      await cdp.send('Input.imeSetComposition', { text: c, selectionStart: c.length, selectionEnd: c.length });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const x = await state(page);
      seen.push({ c, value: x.q, cards: x.cards, hash: x.raw, nr: await page.locator('#v-updates .nr').count() });
    }
    if (pinned != null) await settleSay(page);
    const quiet = pinned != null ? await liveLog(page) : [];
    check(
      where,
      'ことばの欄：日本語の変換中は、欄に字を出すだけで、絞り込まない・アドレスを書かない・0件と言わない',
      seen.every(x => x.value === x.c && x.cards === i0.cards && x.hash === '#updates/list' && x.nr === 0) && quiet.length === 0,
      { seen, quiet }
    );
    await cdp.send('Input.insertText', { text: '子育て' });
    await page.waitForFunction(() => location.hash !== '#updates/list');
    const i1 = await state(page);
    const kids = hits(visible, '子育て');
    check(where, 'ことばの欄：確定すると、そのことばで絞り、アドレスに書く（履歴は積まない）', i1.hash === '#updates/q=子育て' && i1.len === i0.len && i1.cards === Math.min(60, kids.length), { i1, kids: kids.length });
    await context.close();
  }
}

/*
 * スマホの最初の画面に動きの題（docs/design.md：最初の一覧の1行めは、最初の画面に）。
 * 390×844・360×740、明暗。絞り込みの欄はたたんで出し、種類の切りかえは横に流れる1行。1つめの題の全部が、下のタブより上に見える。
 * 条件を1つえらんで、帯に札が出ているときも、1つめの題の1行めまで見える
 */
async function firstScreen(R) {
  const { browser, data, visible, today } = R;
  const where = '動きの一覧のアドレスと件数';
  console.log(`\n== ${where}（最初の画面） ==`);
  // 帯の終わりの行（集めた日時・出どころ。1週間より前に集めたものなら、いつまでの情報かの1文）：語のまとまりの途中で折り返さない
  // （「Jグ｜ランツ」「各府｜省」にならない）。語の文字の範囲が、画面の上で1行に収まっているかを見る（作り方によらない）
  const old = !!staleAt(data.updates.generatedAt, today);
  const eyebrowSplit = page =>
    page.evaluate(old => {
      const p = document.querySelector(`#v-updates ${old ? '.k-stale' : '.eyebrow'}`);
      if (!p) return ['（集めた日時の行が無い）'];
      const text = p.textContent;
      const words = old
        ? text.match(/\d+月\d+日（[日月火水木金土]）/g) || ['（日付が無い）']
        : ['集めた日時', '各府省', '国会', '補助金の', '申請システム', '「Jグランツ」から', ...(text.match(/(?:\d{4}年)?\d+月\d+日（[日月火水木金土]）\d+:\d+|（[^）]+）/g) || [])];
      const nodes = [];
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
      const at = i => {
        for (const t of nodes) {
          if (i <= t.length) return [t, i];
          i -= t.length;
        }
        return null;
      };
      const torn = [];
      for (const w of words) {
        const i = text.indexOf(w);
        if (i < 0) {
          torn.push(`（${w} が無い）`);
          continue;
        }
        const r = document.createRange();
        r.setStart(...at(i));
        r.setEnd(...at(i + w.length));
        const tops = new Set([...r.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top)));
        if (tops.size > 1) torn.push(w);
      }
      return torn;
    }, old);
  for (const [w, h] of [
    [390, 844],
    [360, 740]
  ]) {
    for (const scheme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, locale: 'ja-JP' });
      const page = await context.newPage();
      const look = () =>
        page.evaluate(() => {
          const floor = document.querySelector('.tabbar').getBoundingClientRect().top;
          const card = document.querySelector('#v-updates .feed article.up');
          const t = card.querySelector('.up-title');
          const box = t.getBoundingClientRect();
          // 種類の切りかえ：どの種類も同じ高さの1行に
          const kinds = new Set([...document.querySelectorAll('#v-updates .up-types li')].map(li => Math.round(li.getBoundingClientRect().top)));
          return {
            row: Math.round(card.getBoundingClientRect().top),
            title: [Math.round(box.top), Math.round(box.bottom)],
            line1: Math.round(t.closest('h3').getBoundingClientRect().top + parseFloat(getComputedStyle(t).lineHeight)),
            floor: Math.round(floor),
            folded: !document.getElementById('upFP'),
            kindRows: kinds.size,
            wide: document.documentElement.scrollWidth - document.documentElement.clientWidth
          };
        });
      await page.goto(BASE + '#' + UP_LIST);
      await shown(page);
      await fontsSettled(page);
      const m = await look();
      check(`${where}/${w}x${h}/${scheme}`, '最初の画面：絞り込みの欄はたたみ、種類は1行。1つめの動きの題が全部、下のタブより上に見える。横にはみ出さない', m.folded && m.kindRows === 1 && m.title[0] >= 0 && m.title[1] <= m.floor && m.wide <= 0, m);
      const torn = await eyebrowSplit(page);
      check(`${where}/${w}x${h}/${scheme}`, '集めた日時の行：集めた日時・出どころの名前は、語の途中で折り返さない', torn.length === 0, torn);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `updates-first-${w}x${h}-${scheme}.png`) });
      }
      // 種類を1つえらぶ：帯に条件の札が1行ふえても、1つめの題の1行めは最初の画面に。「法律」は、税の法律のありかの1行も出るので、いちばん下がる
      for (const type of new Set([(visible.find(u => u.type !== 'news') || visible[0]).type, ...visible.filter(u => u.type === 'law').slice(0, 1).map(u => u.type)])) {
        await page.goto('about:blank');
        await page.goto(`${BASE}#updates/type=${type}`);
        await shown(page);
        await page.waitForSelector('#v-updates .up-conds button');
        await fontsSettled(page);
        const c = await look();
        check(`${where}/${w}x${h}/${scheme}`, `条件を1つえらんだ最初の画面（${KINDS[type]}）：1つめの動きの題の1行めまで、下のタブより上に見える。横にはみ出さない`, c.folded && c.line1 <= c.floor && c.wide <= 0, c);
      }
      await context.close();
    }
  }
  // いちばん狭い幅（320）でも、集めた日時の行は語の途中で折り返さない
  {
    const context = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: 'ja-JP' });
    const page = await context.newPage();
    await page.goto(BASE + '#' + UP_LIST);
    await shown(page);
    await fontsSettled(page);
    const torn = await eyebrowSplit(page);
    check(`${where}/320x640`, '集めた日時の行：集めた日時・出どころの名前は、語の途中で折り返さない', torn.length === 0, torn);
    await context.close();
  }
}

/*
 * 1件を指すアドレスは「この動き」。
 * #updates/動き（ふだんのページに行の無い動き）：その動きだけを「この動き」の節に開いて、フォーカスはその題。一覧は上から60件（うしろのほうまで描かない）。
 * 一覧の中の場所へは、節のリンクを押したときだけ。「戻る」で来た画面へ
 */
async function pointed(R) {
  const { browser, visible, F, today } = R;
  const where = '動きの一覧のアドレスと件数';
  console.log(`\n== ${where}（#updates/動き） ==`);
  // #updates/動き：ほかの画面から、一覧のうしろのほうの動きを指して来る（うしろに60件ある動き。少なければ、いちばん下の動き）
  const far = visible.length > 60 ? nearList(R, Math.max(60, visible.length - 61)) : null;
  if (!far) skip(where, '#updates/動き（一覧のうしろのほうの動き）', '動きが60件より少ない');
  else {
    // faces 'first-visit'：書体がリンクを押したあとに届く形で、止まる位置を見る（初めて開いた人。書体は holdFonts で止めておく）
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', faces: 'first-visit' });
    const page = await context.newPage();
    const fonts = await holdFonts(F, context, page);
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    if (await page.locator('#shell.dock-open').count()) {
      await page.click('.dock .icon-btn');
      await page.waitForSelector('#shell:not(.dock-open)');
    }
    const len0 = await page.evaluate(() => history.length);
    const anchor = `[id="up-${far.id}"]`;
    await page.evaluate(id => (location.hash = 'updates/' + encodeURIComponent(id)), far.id);
    await page.waitForSelector(`#v-updates .up-pt${anchor} .up-body`);
    await page.waitForFunction(() => document.activeElement && document.activeElement.closest('.up-pt'), null, { timeout: 8000 }).catch(() => undefined);
    const r = await page.evaluate(sel => {
      const pt = document.querySelector('#v-updates .up-pt');
      const h = pt && document.getElementById(pt.getAttribute('aria-labelledby'));
      const a = document.activeElement;
      const feed = document.querySelector('#v-updates .feed');
      return {
        head: h ? h.textContent.trim() : null,
        inPt: pt ? pt.querySelectorAll('article.up').length : 0,
        open: pt ? pt.querySelectorAll('.up-body').length : 0,
        focus: a ? { h3: !!a.closest('h3'), up: !!a.closest('.up-pt'), cls: a.className, expanded: a.getAttribute('aria-expanded') } : null,
        feed: document.querySelectorAll('#v-updates .feed article.up').length,
        feedFirst: (document.querySelector('#v-updates .feed article.up') || {}).id || '',
        feedOpen: document.querySelectorAll('#v-updates .feed .up-body').length,
        ids: document.querySelectorAll(sel).length,
        above: !!pt && !!feed && pt.getBoundingClientRect().bottom <= feed.getBoundingClientRect().top && !!h && h.tagName === 'H2',
        note: pt ? (pt.querySelector('.k-note') || {}).textContent || '' : '',
        go: pt ? (pt.querySelector('.up-pt-go a') || {}).getAttribute?.('href') : null,
        top: pt ? Math.round(pt.getBoundingClientRect().top) : null
      };
    }, anchor);
    const goHref = '#updates/' + new URLSearchParams({ open: far.id }).toString();
    check(
      where,
      '#updates/動き：「この動き」の節に、その動きだけを開いて、一覧の上に、発表の日といっしょに出す。フォーカスは、その題のボタン',
      r.head === 'この動き' && r.inPt === 1 && r.open === 1 && r.ids === 1 && r.above && r.note === `${forms.dayText(far.date, today)}の発表です。` && !!r.focus && r.focus.h3 && r.focus.up && r.focus.expanded === 'true',
      r
    );
    // 一覧の1件目は、画面の並べ方（新しい日付が先、同じ日は重要度の高い順、同じなら元の順。lib/updates.ts の sortUpdates）で決まる。
    // collect と reclassify は、保存する一覧をこの並び（collector の store.ts の byNewest。collect は AIによる整形のあとにも並べ直す）で書き、
    // CI の reclassify --check がそれを確かめるので、保存した順の先頭とも同じになる。ここで確かめるのは画面の並べ方なので、保存した順にはよらずに求める
    const first = visible.reduce((a, u) => (u.date > a.date || (u.date === a.date && u.importance > a.importance) ? u : a), visible[0]);
    check(where, '#updates/動き：一覧は上から60件（うしろのほうまで描かない）。一覧の行は開かない', r.feed === 60 && r.feedFirst === `up-${first.id}` && r.feedOpen === 0, { ...r, first: first.id });
    check(where, '#updates/動き：一覧の中の場所へは、節のリンクで（条件の形 open=…）', r.go === goHref, { go: r.go, goHref });
    // 節のリンクで、一覧の中の場所へ（そこまで出して、そこまで動かす）。「戻る」で「この動き」、もう一度「戻る」で来た画面（ホーム）
    const late = await pressWithLateFonts(page, fonts, '#v-updates .up-pt-go a', `#v-updates .feed ${anchor}`);
    const at = visible.findIndex(u => u.id === far.id);
    // そこまで動かす：止まるのを待って、決まりの位置か（なめらかに動かしている途中で、足した行の書体が届いて上の行が縮んでも）
    const rest = await restOf(page);
    const j = await state(page);
    const seen = await restAt(page, `#v-updates .feed ${anchor}`);
    check(
      where,
      '#updates/動き：リンクを押すと、一覧の中のその動きを開いて、そこまで出し（60件ずつ。一覧の終わりまで）、そこまで動かして止まる（開いた行は見えている高さの真ん中に。高ければ上の端を上の帯の 16px 下に。節は消える）',
      !j.pt && j.cards === Math.min(visible.length, Math.ceil((at + 1) / 60) * 60) && JSON.stringify(j.open) === JSON.stringify([`up-${far.id}`]) && rest.ok && seen.ok && (!F.served(BASE) || late),
      { ...j, lateFonts: late, rest, seen }
    );
    await page.goBack();
    await page.waitForSelector(`#v-updates .up-pt${anchor}`);
    await page.goBack();
    await page.waitForSelector('section.view[data-view="home"]');
    check(where, '#updates/動き：「戻る」で「この動き」、もう一度「戻る」で来た画面（ホーム）へ', (await page.evaluate(() => location.hash)) === '#home' && (await page.evaluate(() => history.length)) === len0 + 2, await page.evaluate(() => location.hash));
    // 「この動き」がある形で一覧の行を押す：その行を開いて条件の形（open=…）に書きかえる（履歴は積まない）。押した行は同じ高さに残る
    await page.goForward();
    await page.waitForSelector(`#v-updates .up-pt${anchor}`);
    if (SHOTS) {
      // 書体が届いてから撮る（この文脈では、書体はリンクを押したあとに届く）
      await page.evaluate(() => document.fonts.ready);
      await restOf(page);
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, 'updates-pointed-390-light.png') });
    }
    const other = visible[3];
    const card = `#v-updates .feed [id="up-${other.id}"]`;
    await page.locator(card).scrollIntoViewIfNeeded();
    const before = await page.evaluate(sel => ({ top: Math.round(document.querySelector(sel).getBoundingClientRect().top), len: history.length }), card);
    await page.click(`${card} .up-h`);
    await page.waitForSelector(`${card} .up-body`);
    const after = await page.evaluate(sel => ({ top: Math.round(document.querySelector(sel).getBoundingClientRect().top), len: history.length, hash: location.hash, pt: !!document.querySelector('#v-updates .up-pt') }), card);
    check(
      where,
      '「この動き」がある形で一覧の行を押すと、その行を開き、アドレスは open=…（履歴は積まない）。節が消えても、押した行は同じ高さ',
      after.hash === '#updates/' + new URLSearchParams({ open: other.id }).toString() && after.len === before.len && !after.pt && Math.abs(after.top - before.top) <= 1,
      { before, after }
    );
    await context.close();
  }
}

// 「一覧の中で、この動きの場所を見る」で止まる位置：3つの大きさで、一覧のいちばん下の動き・うしろのほうの動き（うしろに60件ある）・
// 上から60件の中の動き。動きを減らす設定でも1回。どれも、ホームから「この動き」の節へ来て、止まってからリンクを押す。
// faces 'first-visit'：書体は、リンクを押して動きはじめてから届く（初めて開いた人が、すぐ押した形。holdFonts）
async function place(R) {
  const { browser, visible, F } = R;
  const where = '一覧の中の場所を見る（止まる位置）';
  console.log(`\n== ${where} ==`);
  const sizes = [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
    { width: 1440, height: 900 }
  ];
  const picks = [
    ['いちばん下の動き', visible.length > 60 ? nearList(R, visible.length - 1) : null],
    ['うしろのほうの動き', visible.length > 120 ? nearList(R, visible.length - 61) : null],
    ['上から60件の中の動き', visible.length > 60 ? nearList(R, 40) : null]
  ];
  const runs = [];
  for (const size of sizes) for (const [name, u] of picks) if (u) runs.push({ size, name, u, reduce: false });
  const back = picks[1][1] || picks[0][1];
  if (back) runs.push({ size: sizes[0], name: picks[1][1] ? picks[1][0] : picks[0][0], u: back, reduce: true });
  if (!runs.length) skip(where, '止まる位置', '動きが60件より少ない');
  for (const c of runs) {
    const label = `${c.size.width}×${c.size.height}${c.reduce ? '・動きを減らす設定' : ''}`;
    const context = await browser.newContext({ viewport: c.size, locale: 'ja-JP', reducedMotion: c.reduce ? 'reduce' : 'no-preference', faces: 'first-visit' });
    const page = await context.newPage();
    const fonts = await holdFonts(F, context, page);
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    if (await page.locator('#shell.dock-open').count()) {
      await page.click('.dock .icon-btn');
      await page.waitForSelector('#shell:not(.dock-open)');
    }
    await page.evaluate(id => (location.hash = 'updates/' + encodeURIComponent(id)), c.u.id);
    await page.waitForSelector('#v-updates .up-pt .up-pt-go a');
    const sel = `#v-updates .feed [id="up-${c.u.id}"]`;
    const late = await pressWithLateFonts(page, fonts, '#v-updates .up-pt-go a', sel);
    const rest = await restOf(page);
    const r = await restAt(page, sel);
    check(where, `${label}：${c.name}は、リンクを押して止まったとき、決まりの位置（見えている高さの真ん中・高ければ上の端を上の帯の 16px 下・ページの端では端）。書体を配るビルドでは、書体は動きはじめてから届いている`, rest.ok && r.ok && (!F.served(BASE) || late), { id: c.u.id, lateFonts: late, rest, at: r });
    await context.close();
  }
}

// 読む人が、動いている途中でホイールを回したら、読む人が勝つ（そこで止め、行の所へ戻さない）。390×844
async function wheel(R) {
  const { browser, visible } = R;
  const where = '一覧の中の場所を見る（途中で読む人が動かす）';
  console.log(`\n== ${where} ==`);
  const u = visible.length > 120 ? nearList(R, visible.length - 61) : visible.length > 60 ? nearList(R, visible.length - 1) : null;
  if (!u) skip(where, 'ホイールで止める', '動きが60件より少ない');
  else {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', reducedMotion: 'no-preference' });
    const page = await context.newPage();
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    if (await page.locator('#shell.dock-open').count()) {
      await page.click('.dock .icon-btn');
      await page.waitForSelector('#shell:not(.dock-open)');
    }
    await page.evaluate(id => (location.hash = 'updates/' + encodeURIComponent(id)), u.id);
    await page.waitForSelector('#v-updates .up-pt .up-pt-go a');
    await restOf(page);
    const sel = `#v-updates .feed [id="up-${u.id}"]`;
    // リンクを押したあとの最初のスクロール（アドレスが open=… になってから）と、ホイールが来たときの位置と行の位置を覚える
    await page.evaluate(sel => {
      window.__ykFirst = null;
      window.__ykWheel = null;
      addEventListener('scroll', () => {
        if (window.__ykFirst === null && /open=/.test(location.hash)) window.__ykFirst = scrollY;
      }, { passive: true });
      addEventListener('wheel', () => {
        if (window.__ykWheel !== null) return;
        const c = document.querySelector(sel);
        window.__ykWheel = { y: scrollY, below: !!c && c.getBoundingClientRect().top >= innerHeight };
      }, { capture: true, passive: true });
    }, sel);
    await page.click('#v-updates .up-pt-go a');
    await page.waitForFunction(() => window.__ykFirst !== null);
    await page.mouse.wheel(0, -400);
    const rest = await restOf(page);
    const w = await page.evaluate(() => window.__ykWheel);
    const r = await restAt(page, sel);
    check(
      where,
      'リンクを押して動いている途中に、ホイールを上へ回すと、そこで止まる（止まったあと、行の所へ戻さない）',
      rest.ok && !!w && w.below && r.y <= w.y + 1 && r.top >= r.band[1],
      { id: u.id, wheel: w, rest, at: r }
    );
    await context.close();
  }
}

/** 1件を見せる動きが止まる位置（checks/shared/reveal.cjs）：一覧の中の動きと、「この動き」の節 */
async function reveal(R) {
  const { visible } = R;
  const where = '1件を見せて止まる位置';
  console.log(`\n== ${where} ==`);
  const kinds = [];
  const deep = visible.length > 120 ? visible[visible.length - 61] : visible[visible.length - 1];
  if (deep) kinds.push({ name: '動きの一覧の中の動き（open=…）', addr: upAt(deep.id), sel: `#v-updates .feed [id="up-${deep.id}"]` });
  else skip(where, '動きの一覧の中の動き', '動きが無い');
  const lastUp = nearList(R, visible.length - 1);
  if (lastUp) kinds.push({ name: '「この動き」の節', addr: 'updates/' + encodeURIComponent(lastUp.id), sel: `#v-updates .up-pt[id="up-${lastUp.id}"]` });
  await revealStops(R, where, kinds);
}

/* ------------------------------------------------------------------------------------------------------------------
 * 新しい画面の約束：帯の数と行の数、日ごとの数、隠しているもののこと、段階のことば・点・線、AIの札、案件のファイルが遅いとき、幅
 * ---------------------------------------------------------------------------------------------------------------- */

/** 種類の切りかえのことば（帯の順）。知らない種類は「発表」 */
const KINDS = { law: '法律', budget: '予算', tax: '税', system: '制度', grant: '補助金', news: '発表' };
const kindOf = u => (KINDS[u.type] ? u.type : 'news');
/** 見る大きさと色 */
const NEW_FRAMES = [
  [1440, 900, 'light'],
  [390, 844, 'dark']
];

/**
 * 新しい文脈で「動きの一覧」を開く。items を渡せば、動きのファイルをそれに替える。matters は、案件のファイル（matters.json）の届き方：
 * 'hold' は release() を呼ぶまで届かない、'missing' は 404、'broken' は読めない中身
 */
async function openFeed(R, where, [width, height, scheme], { hash = '#' + UP_LIST, items, matters, touch = false } = {}) {
  const { browser, data } = R;
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, locale: 'ja-JP', ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  let release = () => undefined;
  const held = new Promise(r => (release = r));
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (items && url.includes('/data/updates/latest.json')) return route.fulfill({ json: { ...data.updates, items } });
    if (matters && url.includes('/data/matters.json')) {
      if (matters === 'missing') return route.fulfill({ status: 404, body: '' });
      if (matters === 'broken') return route.fulfill({ contentType: 'application/json', body: '{"items":[' });
      await held;
    }
    return route.continue().catch(() => undefined);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  await page.goto(BASE + hash);
  await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]') && document.querySelector('#v-updates .feed :is(article.up, .nr)'));
  if (!matters) await page.waitForLoadState('networkidle');
  await fontsSettled(page);
  const done = async () => {
    // 案件のファイルを読めなくしたときは、ブラウザーがそのことをコンソールに出す
    check(where, 'コンソールにエラーや警告がない', errors.filter(e => !matters || !/404|Failed to load resource|matters\.json/.test(e)).length === 0, errors.slice(0, 5));
    release();
    await context.close();
  };
  return { page, release, done };
}

/** 帯のいま：1文、件数、種類ごとの数（ことば・数・えらんでいるか）、条件の札、数に入れていない発表の1文 */
const bandOf = page =>
  page.evaluate(() => {
    const num = s => Number((s || '').replace(/[^\d]/g, ''));
    const v = document.querySelector('#v-updates');
    const cnt = v.querySelector('.up-cnt');
    return {
      line: (cnt.closest('p, div') || cnt).textContent.trim(),
      n: num(cnt.textContent),
      big: cnt.querySelectorAll('.n').length,
      kinds: [...v.querySelectorAll('.up-types button')].map(b => ({ name: b.textContent.replace(/[\d,]+件$/, '').trim(), n: num(b.textContent), on: b.getAttribute('aria-pressed') === 'true' })),
      conds: [...v.querySelectorAll('.up-conds button')].map(b => b.textContent.trim()),
      left: [...v.querySelectorAll('.up-left')].map(p => p.textContent.trim()).join('')
    };
  });

/** 日ごとの節：見出しの日付、節の件数、並んでいる行の数 */
const daysOf = page =>
  page.evaluate(() =>
    [...document.querySelectorAll('#v-updates .up-day')].map(d => ({
      head: d.querySelector('.day-h').textContent.trim().replace(/\s+/g, ' '),
      n: Number(d.querySelector('.k-cnt').textContent.replace(/[^\d]/g, '')),
      rows: d.querySelectorAll('article.up').length
    }))
  );

/** 「もっと見る」を、無くなるまで押す。押すたびに、数の1文・日ごとの数・足した最初の行へのフォーカスを見て、合わないものを返す */
async function openAll(page) {
  const wrong = [];
  for (let i = 0; i < 200; i++) {
    const before = await page.locator('#v-updates .feed article.up').count();
    const { n } = await bandOf(page);
    const days = await daysOf(page);
    const bad = days.filter((d, k) => (k < days.length - 1 ? d.n !== d.rows : d.n < d.rows));
    if (bad.length) wrong.push({ before, bad });
    const more = page.locator('#v-updates .feed-more button');
    if (!(await more.count())) {
      if (before !== n) wrong.push({ before, n, why: '「もっと見る」が無いのに、行の数が帯の数とちがう' });
      if (days.some(d => d.n !== d.rows)) wrong.push(days.filter(d => d.n !== d.rows));
      return { rows: before, days, wrong };
    }
    const cap = (await page.locator('#v-updates .feed-more .cap').innerText()).trim();
    if (cap !== `${n.toLocaleString('ja-JP')}件のうち、${before.toLocaleString('ja-JP')}件を表示しています`) wrong.push({ cap, n, before });
    await more.click();
    await page.waitForFunction(b => document.querySelectorAll('#v-updates .feed article.up').length > b, before);
    const at = await page.evaluate(() => [...document.querySelectorAll('#v-updates .feed article.up')].findIndex(a => a.contains(document.activeElement)));
    if (at !== before) wrong.push({ why: '足した最初の行へフォーカスが移らない', at, before });
  }
  return { rows: -1, days: [], wrong: [...wrong, '「もっと見る」が終わらない'] };
}

/** 帯の数：種類の数を足すと「すべて」になり、えらんだ種類の数・1文の数・「もっと見る」でたどれる行の数が同じ。日ごとの節の数は、その日の行の数 */
async function numbers(R) {
  const { visible, today } = R;
  const n = x => x.toLocaleString('ja-JP');
  for (const frame of NEW_FRAMES) {
    const where = `政策の動きの数/${frame[0]}/${frame[2]}`;
    console.log(`\n== ${where} ==`);
    const { page, done } = await openFeed(R, where, frame);
    const wantKinds = list => [['すべて', list.length], ...Object.entries(KINDS).map(([k, name]) => [name, list.filter(u => kindOf(u) === k).length])];
    const same = (band, list) => JSON.stringify(band.kinds.map(k => [k.name, k.n])) === JSON.stringify(wantKinds(list)) && band.kinds.slice(1).reduce((a, k) => a + k.n, 0) === band.kinds[0].n;

    const b0 = await bandOf(page);
    check(where, '帯の種類の数は、データの数と同じで、足すと「すべて」の数になる', same(b0, visible) && b0.n === visible.length && b0.kinds.filter(k => k.on).map(k => k.name).join() === 'すべて', b0);
    // どの種類も：えらぶと、1文の数＝その種類の数＝たどれる行の数。ほかの種類の数は変わらない
    for (const kind of b0.kinds) {
      await page.click(`#v-updates .up-types button:text-matches("^${kind.name}")`);
      await page.waitForFunction(name => (document.querySelector('#v-updates .up-types [aria-pressed="true"]') || { textContent: '' }).textContent.startsWith(name), kind.name);
      const b = await bandOf(page);
      const list = kind.name === 'すべて' ? visible : visible.filter(u => KINDS[kindOf(u)] === kind.name);
      check(where, `「${kind.name}」をえらぶと、1文の数は種類の数と同じで、種類の数はどれも変わらない`, b.n === kind.n && same(b, visible) && b.line === (kind.n ? `${kind.name === 'すべて' ? '載せている' : '条件に合う'}動きは、${n(kind.n)}件。` : '条件に合う動きは、0件です。'), b);
      // 1件の種類は1つなので、税の法律は「法律」の一覧に無い：「法律」のときだけ、その件数と、あるところを言う
      const taxed = kind.name === '法律' ? visible.filter(u => KINDS[kindOf(u)] === '税' && u.stage && u.stage.steps.includes('成立')).length : 0;
      const taxLine = (await page.locator('#v-updates .up-tax').allTextContents()).map(t => t.replace(/[\s\u200b]+/g, '')).join('');
      check(where, `「${kind.name}」：税の法律の件数と、あるところを言うのは、「法律」のときだけ`, taxLine === (taxed ? `税の法律と法案${n(taxed)}件は、種類の「税」に入れています。「税」を見る` : ''), taxLine);
      if (taxed) {
        await page.click('#v-updates .up-tax button');
        await page.waitForFunction(() => location.hash === '#updates/type=tax');
        const to = { b: await bandOf(page), at: await page.evaluate(() => document.activeElement.id) };
        check(where, '「「税」を見る」で、種類が「税」になり、フォーカスは絞り込みのボタンへ', to.b.kinds.filter(k => k.on).map(k => k.name).join() === '税' && to.b.n === visible.filter(u => KINDS[kindOf(u)] === '税').length && to.at === 'upF', to);
        await page.click('#v-updates .up-types button:text-matches("^法律")');
        await page.waitForFunction(() => location.hash === '#updates/type=law');
      }
      if (!list.length) continue;
      const all = await openAll(page);
      check(where, `「${kind.name}」：「もっと見る」でたどれる行の数は、1文の数と同じ（途中の「N件のうち、M件」と、足した最初の行へのフォーカスも）`, all.rows === kind.n && all.wrong.length === 0, all.wrong.slice(0, 3));
      const byDay = [];
      for (const u of [...list].sort((a, c) => (a.date < c.date ? 1 : a.date > c.date ? -1 : 0))) {
        const last = byDay[byDay.length - 1];
        if (last && last.date === u.date) last.n++;
        else byDay.push({ date: u.date, n: 1 });
      }
      const heads = byDay.map(d => [`${d.date === today ? 'きょう ' : ''}${forms.dayText(d.date, today)}`, d.n, d.n]);
      check(where, `「${kind.name}」：日ごとの節は、データの日ごとに1つで、節の件数は、その日の行の数と同じ`, JSON.stringify(all.days.map(d => [d.head, d.n, d.rows])) === JSON.stringify(heads), all.days.filter((d, i) => JSON.stringify([d.head, d.n, d.rows]) !== JSON.stringify(heads[i])).slice(0, 3));
    }
    await done();

    // ほかの条件（分野・ことば）があるとき：種類の数は、その条件に合うものの数で、足すと「すべて」になる
    const count = new Map();
    for (const u of visible) count.set(u.theme, (count.get(u.theme) || 0) + 1);
    const theme = [...count].sort((a, b) => b[1] - a[1])[0];
    const word = (visible.find(u => u.ministry && u.ministry.length >= 3) || visible[0]).ministry;
    for (const [name, arg, list] of [
      ['分野', { theme: theme[0] }, visible.filter(u => u.theme === theme[0])],
      ['ことば', { q: word }, visible.filter(u => norm(`${u.title}\n${u.summary}\n${u.ministry}`).includes(norm(word)))]
    ]) {
      const s = await openFeed(R, where, frame, { hash: '#updates/' + new URLSearchParams(arg).toString() });
      const b = await bandOf(s.page);
      const all = await openAll(s.page);
      check(where, `${name}の条件があるとき：種類の数は、その条件に合うものだけで、足すと「すべて」の数＝1文の数＝たどれる行の数`, same(b, list) && b.n === list.length && all.rows === list.length && all.wrong.length === 0, { arg, want: list.length, b, rows: all.rows, wrong: all.wrong.slice(0, 2) });
      await s.done();
    }
  }
}

/** 条件で隠しているものを言う：えらんでいる条件は、欄をたたんでいても帯に全部。人事・入札・会見などは、数に入れていない件数を帯で言う */
async function hidden(R) {
  const { data, visible } = R;
  const TITLE = '確かめ用の人事異動のお知らせ';
  // 人事などの発表3件（発表2件・制度1件）を足す。いちばん新しい日のもの
  const src = visible[0];
  const routine = ['news', 'news', 'system'].map((type, i) => ({ id: `syn:hide${i}`, sourceId: src.sourceId, firstSeen: src.firstSeen, date: src.date, type, theme: 'social', title: `${TITLE}${i + 1}`, summary: '', ministry: '確認省', importance: 1, enriched: 'rules', links: [], noise: true }));
  const items = [...routine, ...data.updates.items];
  const noise = items.filter(u => u.noise);
  const said = n => (n ? `定例の発表（人事・入札・会見など）${n.toLocaleString('ja-JP')}件は、数に入れていません。` : '');
  for (const frame of NEW_FRAMES) {
    const where = `政策の動きの隠しているもの/${frame[0]}/${frame[2]}`;
    console.log(`\n== ${where} ==`);
    const s = await openFeed(R, where, frame, { items });
    const { page } = s;
    const b0 = await bandOf(page);
    check(where, '人事などの発表は、ふだんの数に入れず、入れていない件数を帯で言う', b0.n === visible.length && b0.left === said(noise.length), b0);
    if (frame[0] < STEP.words) {
      const seen = await page.evaluate(() => ({ bottom: document.querySelector('#v-updates .feed .up-title').getBoundingClientRect().bottom, floor: document.querySelector('.tabbar').getBoundingClientRect().top }));
      check(where, 'その1文があっても、1つめの動きの題は、最初の画面に全部見える', seen.bottom <= seen.floor, seen);
    }
    for (const [kind, type] of [['発表', 'news'], ['法律', 'law']]) {
      await page.click(`#v-updates .up-types button:text-matches("^${kind}")`);
      await page.waitForFunction(t => location.hash === `#updates/type=${t}`, type);
      const b = await bandOf(page);
      check(where, `「${kind}」をえらぶと、入れていない件数も「${kind}」の分だけ（無ければ言わない）`, b.left === said(noise.filter(u => kindOf(u) === type).length) && b.n === visible.filter(u => kindOf(u) === type).length, b);
    }
    await page.click('#v-updates .up-types button:text-matches("^すべて")');
    await upOpen(page);
    await page.locator('#upAll').check();
    const b1 = await bandOf(page);
    check(where, '「定例の発表も出す」で、人事などの発表も数に入り、行にも出る。入れていないことの1文は消え、条件の札で言う', b1.left === '' && b1.n === items.length && b1.kinds[0].n === items.length && b1.conds.join() === '定例の発表も' && b1.line.startsWith('載せている動きは、'), b1);
    await upFill(page, TITLE);
    await page.waitForFunction(() => document.querySelectorAll('#v-updates .feed article.up').length === 3);
    await page.locator('#upAll').uncheck();
    await page.waitForSelector('#v-updates .nr');
    const b2 = await bandOf(page);
    const nr = (await page.locator('#v-updates .nr').innerText()).replace(/\s+/g, '');
    check(where, '条件に合うのが人事などの発表だけのとき：0件（大きな数にしない）と、入れていない3件と、並べる方法を言う', b2.line === '条件に合う動きは、0件です。' && b2.big === 0 && b2.left === said(3) && nr.includes(`「${TITLE}」に合う動きは、ありません。`) && nr.includes('定例の発表（人事・入札・会見など）は、「定例の発表も出す」で並べます。'), { b2, nr });
    // 出していない発表にも合わないことば：役に立たない切りかえを、すすめない
    await upFill(page, `${TITLE}（どこにもない）`);
    await page.waitForFunction(() => document.querySelector('#v-updates .nr')?.textContent.includes('どこにもない'));
    const none = (await page.locator('#v-updates .nr').innerText()).replace(/\s+/g, '');
    check(where, '人事などの発表にも合わないことばでは、「定例の発表も出す」をすすめない', !none.includes('定例の発表'), none);
    await s.done();

    // 実データのまま：人事などの発表が無ければ、何も言わない。条件は、欄をたたんでいても、4つとも帯の札で言う。札は1つずつ外せる
    const theme = visible.find(u => kindOf(u) === 'news').theme;
    const themeName = data.budget.themes[theme].name || data.budget.themes[theme].n || data.budget.themes[theme].label;
    const args = { type: 'news', theme, q: 'の', all: '1' };
    const r = await openFeed(R, where, frame, { hash: '#updates/' + new URLSearchParams(args).toString() });
    const match = { type: u => kindOf(u) === 'news', theme: u => u.theme === theme, q: u => norm(`${u.title}\n${u.summary}\n${u.ministry}`).includes('の'), all: () => true };
    const words = { type: '発表', theme: themeName, q: '「の」', all: '定例の発表も' };
    let on = ['type', 'theme', 'q', 'all'];
    for (;;) {
      const b = await bandOf(r.page);
      const pool = on.includes('all') ? data.updates.items : visible;
      const want = pool.filter(u => on.every(k => match[k](u))).length;
      const left = on.includes('all') ? 0 : data.updates.items.filter(u => u.noise && on.every(k => match[k](u))).length;
      check(
        where,
        `欄をたたんでいても、効いている条件を全部、帯で言う（${on.map(k => words[k]).join('・') || '条件なし'}）。数も、その条件のもの`,
        (await r.page.locator('#upFP').count()) === 0 && JSON.stringify(b.conds) === JSON.stringify(on.map(k => words[k])) && b.n === want && b.left === said(left) && b.line.startsWith(on.some(k => k !== 'all') ? '条件に合う動きは、' : '載せている動きは、'),
        { b, want, left }
      );
      if (!on.length) break;
      const k = on[0];
      const len = on.length;
      await r.page.locator('#v-updates .up-conds button').first().click();
      on = on.filter(x => x !== k);
      await r.page.waitForFunction(n => document.querySelectorAll('#v-updates .up-conds button').length === n, len - 1);
    }
    await r.done();
  }
}

/** 行の段階の点の class と、開いた中の段階の線の class の組（components/UpdateBits.tsx の DOT_CLASS・LINE_CLASS） */
const SAME_FORM = { on: 'done', unrec: 'unrec', cur: 'now', go: 'now go', stp: 'stp', '': '' };

/** 段階：行のことば・行の点・読み上げ・開いた中の線が、同じ段階を言う。実データの段階のある動きの、どの形も1つずつ開いて見る */
async function sameStep(R) {
  const { data } = R;
  const byId = new Map(data.updates.items.map(u => [u.id, u]));
  const CALL = { 公募中: '公募' };
  for (const frame of NEW_FRAMES) {
    const where = `政策の動きの段階/${frame[0]}/${frame[2]}`;
    console.log(`\n== ${where} ==`);
    const { page, done } = await openFeed(R, where, frame);
    const all = await openAll(page);
    // 行ごとに、段階のことば・点の形・読み上げ
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll('#v-updates .feed article.up')].map(a => {
        const s = a.querySelector('.up-stage .sg');
        return s && { id: a.id.slice(3), word: s.querySelector('.sg-w, .up-st').textContent.trim(), call: !!s.querySelector('.up-st'), dots: [...s.querySelectorAll('.sg-d i')].map(i => i.className), sr: s.querySelector('.sg-d .sr').textContent };
      }).filter(Boolean)
    );
    const staged = data.updates.items.filter(u => !u.noise && u.stage && u.stage.steps.length);
    check(where, '段階のある動きの、どの行にも、段階のことばと点がある', all.rows > 0 && rows.length === staged.length && rows.every(r => r.word && r.dots.length === byId.get(r.id).stage.steps.length), { rows: rows.length, staged: staged.length });
    const atOf = dots => dots.findIndex(c => c === 'cur' || c === 'go');
    const wrongAt = rows.filter(r => {
      const u = byId.get(r.id);
      const at = atOf(r.dots);
      const m = /(\d+)段階のうち(\d+)段階め(へ進めているところ)?/.exec(r.sr);
      return at !== Math.min(u.stage.steps.length - 1, Math.max(0, Math.round(u.stage.index))) || r.dots.filter(c => c === 'cur' || c === 'go').length !== 1 || !m || +m[1] !== r.dots.length || +m[2] !== at + 1 || !!m[3] !== (r.dots[at] === 'go');
    });
    check(where, 'どの行も、いまの段階の点は1つで、データの段階の位置にあり、読み上げの「N段階のうちM段階め」と同じ', wrongAt.length === 0, wrongAt.slice(0, 4));
    // 同じ形（段階の数・点の形・ことば）の行は1つだけ開いて、線とくらべる
    const picks = [...new Map(rows.map(r => [`${r.word}|${r.dots.join()}|${byId.get(r.id).stage.steps.join()}`, r])).values()];
    const lines = await page.evaluate(async ids => {
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const out = [];
      for (const id of ids) {
        const a = document.getElementById(`up-${id}`);
        a.querySelector('.up-h').click();
        for (let i = 0; i < 50 && !a.querySelector('.up-life'); i++) await frame();
        out.push(
          [...a.querySelectorAll('.up-life > li')].map(li => {
            const l = li.querySelector('.tk-l').cloneNode(true);
            for (const s of l.querySelectorAll('.sr')) s.remove();
            return { cls: li.className, cur: li.getAttribute('aria-current') === 'step', t: l.textContent.trim(), none: !!li.querySelector('.tk-unrec') };
          })
        );
        a.querySelector('.up-h').click();
        await frame();
      }
      return out;
    }, picks.map(p => p.id));
    const wrong = picks
      .map((p, i) => ({ p, line: lines[i], steps: byId.get(p.id).stage.steps }))
      .filter(({ p, line, steps }) => {
        const at = atOf(p.dots);
        const formOk = line.length === p.dots.length && line.every((l, i) => l.cls === SAME_FORM[p.dots[i]] && l.cur === (i === at) && l.none === (p.dots[i] === 'unrec'));
        // いまの段階のことばは、行と同じ。公募・意見募集の状態（「意見募集中」「公募は終了」）は、段階の名前（「意見募集」「公募」）で始まる
        const word = line[at] && line[at].t;
        const wordOk = p.call ? !!word && p.word.startsWith(word) : word === p.word;
        const restOk = line.every((l, i) => i === at || l.t === (CALL[steps[i]] || steps[i]));
        return !(formOk && wordOk && restOk);
      });
    check(where, `行の段階のことば・点と、開いた中の段階の線は、同じ段階を言う（形のちがう${picks.length}件を開いて）`, picks.length > 0 && wrong.length === 0, wrong.slice(0, 3));
    await done();
  }
}

/**
 * AIの札：AIが書いた題・要約・ポイントには「AI要約」「AIが作成」が付き、発表元の題と正式な名前には付かない。
 * 作った動き：題も要約もAIが書いたもの、題は発表元のままで要約だけAIが書いたもの、その2つと同じ件の知らせ
 */
async function marks(R) {
  const { data, visible, today } = R;
  const from = visible.find(u => u.stage && u.stage.steps.length > 2) || visible[0];
  const base = { sourceId: from.sourceId, firstSeen: from.firstSeen, date: today, theme: 'social', ministry: '確認省', importance: 99, stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 2, label: '決定' } };
  const AI_T = 'AIが書いた題の確認';
  const OFFICIAL = '発表元の題のままの確認';
  const qa = { what: 'AIが書いた答え1。', who: 'AIが書いた答え2。', when: 'AIが書いた答え3。' };
  const doc = [{ title: '概要の資料', url: 'https://www.example.go.jp/gaiyo.pdf', kind: 'pdf' }];
  const synAi = { ...base, id: 'syn:m-ai', type: 'system', title: AI_T, originalTitle: '確認のための正式な名前', summary: 'AIが書いた要約の文。', enriched: 'ai', qa, docs: doc, points: [{ text: 'AIが作ったポイント。', doc: 0, page: 2, quote: '元の文' }], links: [{ name: '発表', url: 'https://www.example.go.jp/m-ai' }] };
  const synOwn = { ...base, id: 'syn:m-own', type: 'system', title: OFFICIAL, originalTitle: OFFICIAL, summary: '題は発表元のまま、要約だけAIが書いた文。', enriched: 'ai', qa, links: [{ name: '発表', url: 'https://www.example.go.jp/m-own' }] };
  const synTwin = { ...base, id: 'syn:m-twin', type: 'system', title: '同じ件を知らせる発表元の題', summary: '発表元の文。', enriched: 'rules', links: [{ name: '発表', url: 'https://www.example.go.jp/m-twin' }, { name: '確認省（同じ件の知らせ）', url: 'https://www.example.go.jp/m-ai' }] };
  const synTwin2 = { ...synTwin, id: 'syn:m-twin2', title: '同じ件を知らせる発表元の題2', links: [{ name: '発表', url: 'https://www.example.go.jp/m-twin2' }, { name: '確認省（同じ件の知らせ）', url: 'https://www.example.go.jp/m-own' }] };
  const items = [synAi, synOwn, synTwin, synTwin2, ...data.updates.items];
  for (const frame of NEW_FRAMES) {
    const where = `政策の動きのAIの札/${frame[0]}/${frame[2]}`;
    console.log(`\n== ${where} ==`);
    const { page, done } = await openFeed(R, where, frame, { items });
    await openAll(page);
    // 一覧の全部：行の札は、AIが整えた動きだけに1つ
    const rows = await page.evaluate(() => [...document.querySelectorAll('#v-updates .feed article.up')].map(a => ({ id: a.id.slice(3), all: a.querySelectorAll('.up-ai').length, title: a.querySelectorAll('.up-title .up-ai').length, sum: a.querySelectorAll('.up-sum .up-ai').length, words: [...a.querySelectorAll('.up-ai')].map(t => t.textContent).join() })));
    const aiIds = new Set(items.filter(u => u.enriched === 'ai').map(u => u.id));
    const bad = rows.filter(r => r.all !== (aiIds.has(r.id) ? 1 : 0) || (r.all && r.words !== 'AI要約'));
    check(where, `一覧のどの行も、「AI要約」の札は、AIが整えた動きに1つだけ（${rows.length}件）`, rows.length === items.filter(u => !u.noise).length && bad.length === 0, bad.slice(0, 4));
    const rowOf = id => rows.find(r => r.id === id) || {};
    check(where, 'AIが書いた題には、題のすぐあとに札', rowOf('syn:m-ai').title === 1 && rowOf('syn:m-ai').sum === 0, rowOf('syn:m-ai'));
    check(where, '題が発表元のままなら、題に札を付けず、AIが書いた要約のあとに付ける', rowOf('syn:m-own').title === 0 && rowOf('syn:m-own').sum === 1, rowOf('syn:m-own'));
    const open = async id => {
      await page.click(`[id="up-${id}"] .up-h`);
      await page.waitForSelector(`[id="up-${id}"] .up-body`);
      return page.locator(`[id="up-${id}"] .up-body`).evaluate(b => ({
        help: (b.querySelector('.ai-help') || { textContent: '' }).textContent,
        tags: [...b.querySelectorAll('.up-ai')].map(t => t.textContent),
        points: (b.querySelector('.pts') ? b.querySelector('.pts').closest('.up-part').querySelector('.d-sub') : { textContent: '' }).textContent.trim(),
        formal: [...b.querySelectorAll('p')].filter(p => p.textContent.startsWith('正式な名前：')).map(p => [p.textContent, p.querySelectorAll('.up-ai').length]),
        twin: [...b.querySelectorAll('.up-twin')].map(p => [p.querySelector('a').textContent, p.querySelector('a').nextElementSibling ? p.querySelector('a').nextElementSibling.textContent : ''])
      }));
    };
    const ai = await open('syn:m-ai');
    check(where, 'AIが書いた動きを開くと、札の説明があり、資料のポイントには「AIが作成」。正式な名前には札が無い', ai.help.startsWith('「AI要約」の札：') && ai.points === '資料のポイント AIが作成' && ai.tags.join() === 'AIが作成' && JSON.stringify(ai.formal) === JSON.stringify([[`正式な名前：${synAi.originalTitle}`, 0]]), ai);
    // 押したあと（ウォッチ中）も、その動きの題を言うところ（見える文も、読み上げだけの名前も）には、札のことばが付いている
    await page.click('[id="up-syn:m-ai"] .up-acts button:has-text("ウォッチする")');
    await page.waitForSelector('[id="up-syn:m-ai"] .up-meta .w-on');
    const bare = await page.evaluate(t => {
      const out = [];
      for (const el of document.querySelectorAll('#shell [aria-label], #shell [title]')) for (const k of ['aria-label', 'title']) if ((el.getAttribute(k) || '').includes(t) && !/AI要約/.test(el.getAttribute(k))) out.push(`${k}: ${el.getAttribute(k)}`);
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, { acceptNode: el => ([...el.children].some(c => c.textContent.includes(t)) ? NodeFilter.FILTER_SKIP : el.textContent.includes(t) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
      for (let el = w.nextNode(); el; el = w.nextNode()) {
        if (/^(SCRIPT|TITLE)$/.test(el.tagName)) continue;
        // すぐあとの要素：文のまとまりの終わりなら、そのまとまりのすぐあと（「AIに聞く」の「いま見ている画面：…」）
        let last = el;
        while (!last.nextSibling && /^(?:SPAN|B|STRONG|EM|A)$/.test(last.parentElement.tagName)) last = last.parentElement;
        const next = last.nextElementSibling;
        if (!/AI要約/.test(el.textContent) && !(next && /AI要約/.test(next.textContent.slice(0, 12)))) out.push(`${el.tagName}.${el.className}: ${el.textContent.slice(0, 60)}`);
      }
      return out;
    }, AI_T);
    check(where, 'ウォッチしたあとも、AIが書いた題を言うところには、どこにも札のことばが付く（読み上げだけの名前も）', bare.length === 0, bare);
    const own = await open('syn:m-own');
    check(where, '題が発表元のままの動きを開いても、札の説明がある。同じ題を「正式な名前」としてくり返さない', own.help.startsWith('「AI要約」の札：') && own.tags.length === 0 && own.formal.length === 0, own);
    const twin = await open('syn:m-twin');
    check(where, '発表元の文だけの動きを開くと、札も札の説明も無い。同じ件の知らせの題をAIが書いていれば、その題のあとにだけ札', twin.help === '' && twin.tags.join() === 'AI要約' && JSON.stringify(twin.twin) === JSON.stringify([[AI_T, 'AI要約']]), twin);
    const twin2 = await open('syn:m-twin2');
    check(where, '同じ件の知らせの題が発表元のままなら、その題のあとに札を付けない', twin2.tags.length === 0 && JSON.stringify(twin2.twin) === JSON.stringify([[OFFICIAL, '']]), twin2);
    await done();
  }
}

/** 案件のファイル（matters.json）が遅いとき・読めないとき：前の段階を「記録なし」と言わない。そのことは、段階の線の下の1行で言う */
async function matters(R) {
  const { visible, data } = R;
  /** 画面で言うファイルの名前（src/lib/about.ts の DATA_NAMES） */
  const MATTERS = '法案と予算の案件';
  // 前の段階のある動き（いまの段階が2つめよりあと）で、案件にも前の段階の記録があるもの。無ければ、前の段階のある動き
  const mById = new Map((data.matters ? data.matters.items : []).flatMap(m => [m.id, ...(m.updateIds || [])].map(id => [id, m])));
  const late = visible.filter(u => u.stage && u.stage.index > 0 && u.stage.index < u.stage.steps.length);
  const u = late.find(x => mById.has(x.id) && mById.get(x.id).events.some(e => e.at < x.stage.index)) || late[0];
  const NONE = /記録なし|記録はありません|記録がありません/;
  for (const frame of NEW_FRAMES) {
    for (const [how, name] of [['hold', '届くまえ'], ['missing', '置かれていない'], ['broken', '読めない中身']]) {
      const where = `政策の動きと案件のファイル/${name}/${frame[0]}/${frame[2]}`;
      console.log(`\n== ${where} ==`);
      if (!u) {
        skip(where, '案件のファイルが無いあいだ、「記録なし」と言わない', '前の段階のある動きが、データに無い');
        continue;
      }
      const s = await openFeed(R, where, frame, { hash: '#updates/' + new URLSearchParams({ q: u.title, open: u.id }).toString(), matters: how });
      const { page } = s;
      await page.waitForSelector(`[id="up-${u.id}"] .up-life`);
      if (how !== 'hold') await page.waitForSelector(`[id="up-${u.id}"] .file-note[data-state="failed"]`, { timeout: 15000 }).catch(() => undefined);
      const read = () =>
        page.evaluate(id => {
          const v = document.querySelector('#v-updates');
          const a = document.getElementById(`up-${id}`);
          return {
            stages: [...v.querySelectorAll('.up-stage, .up-lifew')].map(e => e.textContent).join('｜'),
            note: [...a.querySelectorAll('.up-lifew .file-note')].map(e => [e.getAttribute('data-state'), e.textContent.trim()]),
            unrec: a.querySelectorAll('.up-life .tk-unrec').length,
            dotted: a.querySelectorAll('.up-life > li.unrec').length,
            word: a.querySelector('.up-stage .sg-w, .up-stage .up-st').textContent
          };
        }, u.id);
      const r = await read();
      const wantNote = how === 'hold' ? ['waiting', `${MATTERS}を読み込んでいます…`] : ['failed', `${MATTERS}を読み込めませんでした。`];
      check(where, '前の段階を「記録なし」と言わない（行の読み上げも、開いた中の線も）。段階のことばは出す', !NONE.test(r.stages) && r.unrec === 0 && !!r.word, r);
      check(where, '段階の線の下の1行で、案件のことがまだ分からないと言う', r.note.length === 1 && r.note[0][0] === wantNote[0] && r.note[0][1].startsWith(wantNote[1]), r.note);
      if (how === 'hold') {
        s.release();
        await page.waitForSelector(`[id="up-${u.id}"] .up-lifew .file-note`, { state: 'detached' });
        const after = await read();
        check(where, '届いたら、1行は消え、記録の無い前の段階だけを「記録なし」と言う', after.note.length === 0 && after.unrec === after.dotted && (after.dotted === 0 || NONE.test(after.stages)), after);
      }
      await s.done();
    }
  }
}

/** 幅：320〜1920px で、一覧・条件の札・絞り込みの欄・開いた動きが、横にはみ出さず、日付が折れず、字は15px以上。指で使う幅では、押すところが44px以上 */
async function fit(R) {
  const { data, today } = R;
  const at = n => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const long = '地方公共団体の情報システムの標準化に関する法律の一部を改正する法律の施行に伴う関係政令の整備等に関する政令案に対する意見募集について（令和8年度・第2回の募集に関するお知らせ）';
  const stage = { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' };
  const base = { sourceId: 'syn', firstSeen: `${today}T00:00:00.000Z`, date: today, type: 'system', theme: 'infra', ministry: '国土交通省・こども家庭庁・デジタル庁', enriched: 'rules', summary: '', links: [{ name: '発表', url: 'https://www.example.go.jp/fit' }] };
  const dues = [0, 1, 2, 14, 15, 99, 100, 400, -1];
  const syn = [
    { ...base, id: 'syn:fit', importance: 99, title: long, originalTitle: `${long}の正式な名前`, enriched: 'ai', summary: `${long}の要約です。`, amount: '約1兆2,345億円', deadline: at(12), stage, qa: { what: `${long}。`, who: '対象の人。', when: '2027年4月1日からです。' }, docs: [{ title: `${long}の概要`, url: 'https://www.example.go.jp/a.pdf', kind: 'pdf' }, { title: '新旧対照表', url: 'https://www.example.go.jp/a.xlsx', kind: 'sheet' }], points: [{ text: `${long}の点。`, doc: 0, page: 12, quote: long }] },
    ...dues.map((n, i) => ({ ...base, id: `syn:due${n}`, importance: 90 - i, title: `締切が${n}日あとの意見募集`, deadline: at(n), stage }))
  ];
  const items = [...syn, ...data.updates.items];
  // 広げていく順に、同じページの窓の幅を変える。指で使う端末の形は、1024px より狭い幅で別に見る
  for (const touch of [false, true]) {
    const list = widths(...PHONES, 430, under(STEP.words), STEP.words, under(COL.rows), COL.rows, 768, STEP.full, under(COL.side), ...(touch ? [] : [COL.side, STEP.dock, under(COL.amount), COL.amount, 1366, 1440, 1920]));
    const where = `政策の動きの幅${touch ? '（指）' : ''}`;
    console.log(`\n== ${where} ==`);
    const s = await openFeed(R, where, [list[0], 844, touch ? 'dark' : 'light'], { items, touch, hash: '#updates/' + new URLSearchParams({ theme: 'infra', q: '意見募集', open: 'syn:fit' }).toString() });
    const { page } = s;
    await page.waitForSelector('[id="up-syn:fit"] .up-body');
    await upOpen(page);
    for (const width of list) {
      await page.setViewportSize({ width, height: 900 });
      await fontsSettled(page);
      const r = await page.evaluate(touch => {
        const root = document.querySelector('#v-updates');
        const win = document.documentElement.clientWidth;
        const vis = el => el.getClientRects().length > 0 && !el.closest('.sr');
        const small = new Set();
        const cut = new Set();
        const torn = new Set();
        const texts = [];
        const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = tw.nextNode(); n; n = tw.nextNode()) {
          if (!n.data.trim() || !vis(n.parentElement)) continue;
          texts.push(n);
          if (parseFloat(getComputedStyle(n.parentElement).fontSize) < 15) small.add(n.data.trim().slice(0, 20));
          const r = document.createRange();
          r.selectNodeContents(n);
          // 種類の切りかえは、電話の幅では横に流れる（中だけが動く）
          if (!n.parentElement.closest('.up-types') && [...r.getClientRects()].some(b => b.width > 0 && (b.right > win + 1 || b.left < -1))) cut.add(n.data.trim().slice(0, 20));
          // 「12月17日（木）」は途中で折れない（年のあとでは折れてよい）
          for (const m of n.data.matchAll(/\d+月\d+日(?:（[日月火水木金土]）)?/g)) {
            r.setStart(n, m.index);
            r.setEnd(n, m.index + m[0].length);
            const tops = [...r.getClientRects()].filter(b => b.width > 0).map(b => b.top);
            if (tops.length && Math.max(...tops) - Math.min(...tops) > 4) torn.add(m[0]);
          }
        }
        // 押すところ：実際に押せる高さ（::after で広げた分も）。まんなかの縦の線の上で、続けて同じものに当たる長さ
        const low = [];
        if (touch)
          for (const el of root.querySelectorAll('button, a[href], input, label.up-all')) {
            if (!vis(el) || el.matches('#upAll')) continue;
            el.scrollIntoView({ block: 'center', behavior: 'instant' });
            const b = el.getClientRects()[0];
            const x = Math.min(win - 2, b.left + Math.min(b.width / 2, 60));
            const mid = (b.top + b.bottom) / 2;
            const hit = y => {
              const h = document.elementFromPoint(x, y);
              return !!h && (h === el || el.contains(h) || (h.closest('button, a[href], label') === el));
            };
            let h = 0;
            for (let y = mid; y > mid - 60 && hit(y); y--) h++;
            for (let y = mid + 1; y < mid + 60 && hit(y); y++) h++;
            if (h < 43) low.push(`${(el.textContent || el.id).trim().slice(0, 24)} ${h}`);
          }
        // 行の左の列と題の列が重ならない（電話の幅では、上下にならぶ）
        const over = [...root.querySelectorAll('.up-hw')].filter(hw => {
          const a = hw.querySelector('.up-when').getBoundingClientRect();
          const inner = [...hw.querySelectorAll('.up-when *')].filter(e => e.getClientRects().length && !e.closest('.sr')).map(e => e.getBoundingClientRect().right);
          const t = hw.querySelector('.up-n').getBoundingClientRect();
          return a.bottom > t.top + 1 && Math.max(a.left, ...inner) > t.left + 1 && t.left > a.left + 1;
        }).length;
        return { doc: document.documentElement.scrollWidth, win, small: [...small], cut: [...cut].slice(0, 4), torn: [...torn].slice(0, 4), low: low.slice(0, 6), over };
      }, touch);
      check(where, `${width}px：横にはみ出さず、字が切れず、日付が折れず、左の列と題が重ならず、字は15px以上${touch ? '、押すところは44px以上' : ''}`, r.doc <= r.win && !r.small.length && !r.cut.length && !r.torn.length && !r.low.length && r.over === 0, r);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `updates-fit-${width}${touch ? '-touch' : ''}.png`), fullPage: true });
    }
    // 締切：きょう・あした・2〜99日は残りの日数、100日より先は日付だけ、過ぎたら締め切られた日
    if (!touch) {
      await page.goto('about:blank');
      await page.goto(BASE + '#updates/' + new URLSearchParams({ q: '日あとの意見募集' }).toString());
      await page.waitForSelector('[id="up-syn:due-1"]');
      const got = {};
      for (const n of dues) {
        // 目で見える文字（段階の点の読み上げは除く）
        got[n] = await page.locator(`[id="up-syn:due${n}"] .up-when`).evaluate(e => {
          const c = e.cloneNode(true);
          for (const s of c.querySelectorAll('.sr')) s.remove();
          return c.textContent.replace(/\s+/g, '');
        });
      }
      const want = Object.fromEntries(dues.map(n => [n, n < 0 ? `意見募集は終了${forms.dayText(at(n), today)}で締め切られました制度` : `${dueWant(at(n), today)}意見募集中制度`]));
      const soon = await page.evaluate(ds => ds.filter(n => !!document.querySelector(`[id="up-syn:due${n}"] .is-soon`)), dues);
      check(where, '締切は、きょう・あした・あと2〜99日、100日より先は日付だけ、過ぎたら締め切られた日で言う', JSON.stringify(got) === JSON.stringify(want), { got, want });
      check(where, '朱（もうすぐ）は、締切まで14日までの行だけ', JSON.stringify(soon) === JSON.stringify([0, 1, 2, 14]), soon);
    }
    await s.done();
  }
}

module.exports = { walk, made, calls, cutoffs, midnight, notHere, stages, stopped, address, firstScreen, pointed, place, wheel, reveal, numbers, hidden, sameStep, marks, matters, fit };

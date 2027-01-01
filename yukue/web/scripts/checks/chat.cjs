/*
 * 部分「chat」：AIに聞く（サーバーの場所を入れずにビルドした画面の「かんたん応答」）。
 */
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { STEP, under } = require('../lib/steps.cjs');
const { BASE, SHOTS, SIZES, SCHEMES, JARGON, check, skip, daysUntil, fontsSettled, rested, progRules, upAt } = require('../lib/kit.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { NOW_WORDS, openCalls } = require('./shared/calls.cjs');
const { cutoffCase, openCutoff } = require('./shared/cutoffs.cjs');
const { lateMatterOf, lateWatch, openLate } = require('./shared/late.cjs');
const { openMade } = require('./shared/made.cjs');
const { answersOf, NOTHING, flat } = require('./shared/asks.cjs');
const { factsOf } = require('./shared/flow.cjs');
const { FIT, sectionCounts } = require('./shared/programs.cjs');
/** AIに聞く：答え方の表示 → 質問の例 → 画面を動かす・戻る → 入力して聞く → 設定を使った答え */
async function walk(v) {
  const { where, data, today, isOverlay, go, noOverflow, text, count, shot, openDock, closeDock } = v;
  // 「私に合う制度は？」に設定を使って答えるので、事業者の設定がある所から
  const page = await v.open({ 'yukue.profile': SAVED.biz });
  if (isOverlay) await closeDock();
  await go('home');
  await openDock();
  // サーバーの場所を入れずにビルドした画面：決まった規則で答える「かんたん応答」が答え、AIではないと名乗る
  // だれが答えるか（見出しの右。読み上げ用の説明は除く）
  const tagText = await page.locator('.dock .dock-t .ch-who').evaluate(el => el.firstChild.textContent);
  check(where, 'AIに聞く：答え方の表示', tagText === 'かんたん応答', tagText);
  check(where, 'AIに聞く：AIではなく決まった規則で答え、何も送らないと説明する', /AIではなく/.test(await text('.dock .dock-foot')) && /何も送りません/.test(await text('.dock .dock-foot')), await text('.dock .dock-foot'));
  const ctxLine = (await text('.dock .ctx')).replace(/\s+/g, '');
  check(where, 'AIに聞く：いま見ている画面', ctxLine === 'いま見ている画面：ホーム', ctxLine);
  const debt = data.budget.use.find(u => u.id === 'debt');
  await page.click('.dock .sugg button:has-text("国の借金の返済にいくら使っている？")');
  await page.waitForSelector('.dock .msg.ai .act', { timeout: 15000 });
  const answer = await page.locator('.dock .msg.ai .bub').last().innerText();
  check(where, 'チャット：質問の例に答える', debt ? answer.includes(`${debt.long || debt.name}は`) && answer.includes('兆円') : answer.length > 20, answer.slice(0, 80));
  const srcHrefs = await page.locator('.dock .msg.ai .ch-src a.srcl').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.getAttribute('target')]));
  check(where, 'チャット：答えに図と出典（公式のページへのリンク、新しいタブ）が付く', (await count('.dock .msg.ai .fig .hb')) >= 2 && srcHrefs.length >= 1 && srcHrefs.every(([h, t]) => h.startsWith('https://') && t === '_blank'), srcHrefs);
  // 使いみちの答えは、その使いみちのページを開く（1つの項目に1つのページ：src/lib/flowPage.ts）
  const debtHash = '#flow/debt';
  /** 開いているページの、いまいる場所の終わりと、見出しのすぐ下の大きな金額 */
  const pageOf = async () => ({
    cur: await text('#v-flow nav[aria-label="いまいる場所"] [aria-current="page"]'),
    h1: (await text('#v-flow h1')).replace(/\s+/g, ''),
    big: (await text('#v-flow .mn-big')).replace(/\s+/g, '')
  });
  check(where, 'チャット：画面を動かす（アドレスは、答えた使いみち）', (await page.evaluate(() => location.hash)) === debtHash && (await count('section.view[data-view="flow"]')) === 1, await page.evaluate(() => location.hash));
  if (debt) {
    const at = await pageOf();
    const cho = /約?([\d.,]+兆円)/.exec(answer);
    check(where, 'チャット：その使いみちのページを開く（いまいる場所・見出しが、その名前。大きな金額は、答えの金額と同じ）', at.cur === debt.name && at.h1.includes(debt.name) && !!cho && at.big.includes(cho[1]), { ...at, answer: cho && cho[1] });
  }
  // 「戻る」で、もとの画面（ホーム）へ（かぶさっている「AIに聞く」は閉じる：くわしくは inPlace）。「進む」で、同じ使いみちのページへ
  await page.goBack();
  await page.waitForSelector('section.view[data-view="home"]', { state: 'attached' });
  check(where, 'チャット：「戻る」で、もとの画面へ', (await page.evaluate(() => location.hash)) === '#home', await page.evaluate(() => location.hash));
  await page.goForward();
  await page.waitForSelector('section.view[data-view="flow"]', { state: 'attached' });
  check(where, 'チャット：「進む」で、同じ使いみちのページへ', (await page.evaluate(() => location.hash)) === debtHash && (!debt || (await pageOf()).cur === debt.name), await page.evaluate(() => location.hash));
  await openDock();
  // 使いみちのページの質問の例は、開いている使いみちについて（ホームの例とは変わる）
  {
    const sugg = await page.locator('.dock .sugg button').allInnerTexts();
    const want = debt ? [`${debt.name}は何に使われているの？`, `${debt.name}に関係する最近の動きは？`] : ['いちばん大きい支出は？'];
    check(where, 'チャット：質問の例が画面に合わせて変わる（開いている分野の名前で聞く）', want.every((q, i) => sugg[i] === q), sugg);
  }
  if (isOverlay) {
    await page.click('.dock .msg.ai .act');
    await page.waitForSelector('#shell:not(.dock-open)');
    check(where, 'チャット：答えのボタンで、かぶせた画面を閉じて見せる', (await count('section.view[data-view="flow"]')) === 1, undefined);
    await openDock();
  }
  // 入力して聞く
  await page.fill('#q', '最近の大きな動きをまとめて教えて');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.dock .msg.ai .act').length >= 2, null, { timeout: 15000 });
  check(where, 'チャット：入力して聞くと、政策の動きを開く', (await page.evaluate(() => location.hash)) === '#updates', await page.evaluate(() => location.hash));
  {
    // まとめの答えは、いつ集めたものかを書く（まとめの日がきょうでなくても「けさ」とは言わない）
    const lead = (await page.locator('.dock .msg.ai .bub').last().innerText()).split('\n')[0];
    const bday = data.briefing && /^\d{4}-\d{2}-\d{2}$/.test(data.briefing.date) ? data.briefing.date : null;
    // 動きを集めた日より後の大きな動き（法律・予算など）が入っていれば、そちらを答える：いつまでの情報かを、はじめに言う
    const dated = lead.includes('集めた中で') ? !!bday && lead.includes(forms.dayText(bday, today)) : /1週間に発表された|最近の動き|いちばん新しいまとめ|^載せている情報は、.+までのものです|までの動きのうち/.test(lead);
    check(where, 'チャット：まとめの答えは、集めた日を書く（「けさ」とは言わない）', !lead.includes('けさ') && dated, lead);
  }
  check(where, 'チャット：入力欄は空に戻る', (await page.locator('#q').inputValue()) === '', undefined);
  check(where, 'チャット：会話が積み重なる', (await count('.dock .msg.user')) === 2 && (await count('.dock .msg.ai')) === 3, undefined);
  // 設定を使った答え
  await page.fill('#q', '私に合う制度は？');
  await page.click('.dock .send');
  await page.waitForFunction(() => document.querySelectorAll('.dock .msg.ai .act').length >= 3, null, { timeout: 15000 });
  check(where, 'チャット：設定に合う制度を答えて、一覧を開く', (await page.evaluate(() => location.hash)) === '#find' && (await page.locator('.dock .msg.ai .bub').last().innerText()).includes('いまの設定（'), undefined);
  await noOverflow('find（チャットのあと）');
  await shot('chat');
  if (isOverlay) await closeDock();
}

/** チャットでウォッチに足すとき、名前が似ているだけの案件を足さず、制度の名前なら、その締切を足す（実データの題で。案件を1つウォッチしている所から聞く） */
async function walkNames(v) {
  const { where, data, today, isOverlay, go, count, openDock, closeDock, caseOf } = v;
  let page = await v.open();
  v.onPage(p => (page = p));
  await go('watch');
  await page.locator('#w-start .w-cand button[id^="wa-"]').first().click();
  await page.waitForSelector('#v-watch li.wm');
  await go('updates');
  // チャット（実データ）：種類だけが題と重なる「AIの補助金が決まったら教えて」は、題に「補助金」がある案件を足さず、待ち受けに足す。
  // 名前として似ているかは、種類・ありふれたことばでない字（AI）が題に重なるときだけ数える（chat/watch.ts の nameScorer）。
  // 題に「補助金」がある案件・段階の付いた動きが無ければ、この答えは確かめにならないので、題に「補助金」がある案件を作り（cases.cjs の titledMatter）、
  // ウォッチをこの文脈から写した、作った場合の文脈で聞く
  {
    const PH = 'AIの補助金';
    const what = `チャット（実データ）：「${PH}が決まったら教えて」は、題に「補助金」がある案件をウォッチに足さず、待ち受けに足す`;
    const withWord = [...(data.matters ? data.matters.items : []), ...data.updates.items.filter(u => u.stage && !u.noise)].map(x => x.title).filter(t => t && t.includes('補助金'));
    const wordC = await caseOf(what, withWord.length ? { id: withWord[0] } : null, () => cases.titledMatter(data, '補助金', ['AI']), '題に「補助金」がある案件・段階の付いた動きが、データに無い', '#watch');
    if (wordC.files) withWord.push(wordC.item.title);
    if (wordC.item) {
      const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
      const was = await kept();
      await openDock();
      const before = await count('.dock .msg.ai');
      await page.fill('#q', `${PH}が決まったら教えて`);
      await page.keyboard.press('Enter');
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelector('.dock .msgs[aria-busy="false"]'), before, { timeout: 15000 });
      const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
      const now = await kept();
      check(
        where,
        what,
        ans.split('\n')[0] === `待ち受けに足しました：「${PH}」` && !ans.includes('ウォッチに足しました') && JSON.stringify(now.matters) === JSON.stringify(was.matters) && now.conds.some(c => c.q === PH),
        { answer: ans.split('\n')[0], matters: now.matters.map(m => m.id), titles: withWord.slice(0, 2) }
      );
      if (isOverlay) await closeDock();
    }
    await wordC.done();
  }
  // チャット（実データ）：ふつうのことば（「支援」）だけが題と重なる「子育ての支援が決まったら教えて」は、話題（子育て）の無い案件を足さない。
  // 待ち受けに足すか、どの案件か分からないと言う（chat/watch.ts の nameScorer：「の」の前の話題も題に要る）。
  // 題に「支援」があり「子育て」が無い案件・段階の付いた動きが無ければ、この答えは確かめにならないので、そういう案件を作り（cases.cjs の titledMatter）、
  // 作った場合の文脈で聞く
  {
    const PH = '子育ての支援';
    const what = `チャット（実データ）：「${PH}が決まったら教えて」は、題に「子育て」の無い案件をウォッチに足さない（待ち受けに足すか、分からないと言う）`;
    const titles = [...(data.matters ? data.matters.items : []), ...data.updates.items.filter(u => u.stage && !u.noise)].map(x => x.title).filter(Boolean);
    const withWord = titles.filter(t => t.includes('支援') && !t.includes('子育'));
    const wordC = await caseOf(what, withWord.length ? { id: withWord[0] } : null, () => cases.titledMatter(data, '支援', ['子育']), '題に「支援」があり「子育て」が無い案件・段階の付いた動きが、データに無い', '#watch');
    if (wordC.files) withWord.push(wordC.item.title);
    if (wordC.item) {
      const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
      const was = await kept();
      await openDock();
      const before = await count('.dock .msg.ai');
      await page.fill('#q', `${PH}が決まったら教えて`);
      await page.keyboard.press('Enter');
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelector('.dock .msgs[aria-busy="false"]'), before, { timeout: 15000 });
      const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
      const now = await kept();
      const line = ans.split('\n')[0];
      // 足したなら、題に「子育て」がある案件だけ（そういう案件がデータにあれば、それは正しい答え）
      const added = /^ウォッチに足しました：「(.*)」$/.exec(line);
      const ok = added
        ? added[1].includes('子育')
        : (line === `待ち受けに足しました：「${PH}」` || line.startsWith('どの案件のことか、分かりませんでした。')) && JSON.stringify(now.matters) === JSON.stringify(was.matters);
      check(where, what, ok, { answer: line, matters: now.matters.map(m => m.id), titles: withWord.slice(0, 2) });
      if (isOverlay) await closeDock();
    }
    await wordC.done();
  }
  // チャット（実データ）：制度を名前で言って「ウォッチして」と頼むと、制度の行の「ウォッチする」と同じ締切が入る（名前の似た案件も、待ち受けも足さない）。
  // 決まった締切の無い制度なら、何も足さず、そう言って、その制度を開く。受付中で締切のある制度が無ければ、作る（cases.cjs の openProgramFor）
  {
    const what = 'チャット（実データ）：「（締切のある制度の名前）をウォッチして」は、その制度の締切をウォッチに足し、ウォッチの締切の行を見せる';
    const openOne = data.programs.find(p => p.status === 'open' && p.deadline && p.deadline >= today);
    const progC = await caseOf(what, openOne || null, () => cases.openProgramFor(data, today, 'all'), '受付中で締切のある制度が、データに無い', '#watch');
    const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
    const ask = async q => {
      await openDock();
      const before = await count('.dock .msg.ai');
      await page.fill('#q', q);
      await page.keyboard.press('Enter');
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelector('.dock .msgs[aria-busy="false"]'), before, { timeout: 15000 });
      const text = await page.locator('.dock .msg.ai .bub').last().innerText();
      if (isOverlay) await closeDock();
      return text;
    };
    if (progC.item) {
      const p = progC.item;
      const was = await kept();
      const ans = await ask(`${p.name}をウォッチして`);
      const now = await kept();
      const row = await page.evaluate(id => !!document.getElementById(id), `wd-prog:${p.id}`);
      check(
        where,
        what,
        ans.startsWith(`ウォッチに足しました：「${p.name}」の締切\n締切：${forms.dayText(p.deadline, today)}`) &&
          now.deadlines.length === was.deadlines.length + 1 &&
          now.deadlines.some(d => d.key === `prog:${p.id}`) &&
          JSON.stringify([now.matters, now.conds]) === JSON.stringify([was.matters, was.conds]) &&
          row,
        { answer: ans, deadlines: now.deadlines.map(d => d.key), row }
      );
    }
    await progC.done();
    const always = data.programs.find(p => !p.deadline && p.status === 'always');
    const none = 'チャット（実データ）：決まった締切の無い制度は、何も足さず、そう言って、制度をさがすのその制度を開く';
    if (always) {
      const was = await kept();
      const ans = await ask(`「${always.name}」をウォッチして`);
      check(
        where,
        none,
        ans.startsWith(`「${always.name}」には、決まった締切がありません。`) && JSON.stringify(await kept()) === JSON.stringify(was) && (await page.evaluate(() => location.hash)) === `#find/${always.id}`,
        { answer: ans, hash: await page.evaluate(() => location.hash) }
      );
    } else skip(where, none, '決まった締切の無い、通年の制度が、データに無い');
  }
}

/** 作ったデータ（checks/shared/made.cjs）で：1件の動きの説明 */
async function made(R) {
  for (const size of SIZES) {
    const { where, page, done } = await openMade(R, size);
    // チャット：作ったデータでも答える
    if (size.width < STEP.words) await page.click('.tabbar button');
    else await page.click('.hdr .btn-ai');
    await page.fill('#q', '「給付金の請求期限を延ばす法案」をわかりやすく説明して');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.dock .msg.ai .act');
    const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
    check(where, 'チャット：1件の動きを説明して開く', ans.includes('AIが整えた要約です。') && ans.includes('いまの段階は「審議中」です。') && (await page.evaluate(() => location.hash)).startsWith('#updates/'), ans + ' ／ ' + (await page.evaluate(() => location.hash)));
    await done();
  }
}

/** 公募・意見募集の、きょうの状態と、AIが書いた文の札（checks/shared/calls.cjs）：「いま見ている画面」の1行、質問の例、かんたん応答の答え */
async function calls(R) {
  for (const size of SIZES) {
    const {
      where, page, go, card, dayAt, dl, AI_T, CLOSED_T, humanQa, setDock, ask, ctxNow, pressAsk, loneMarks, visit, axAudit,
      watchCall, standFor, vanish, failMatters, done
    } = await openCalls(R, size);
    await watchCall('syn:ai-call');
    // ウォッチ中の案件が、AIが書いた動きから題を写した案件だけのとき：ウォッチの画面の質問の例は、その題を引かない
    // （質問の例は、押すとそのまま聞いた文になり、札を付けられない）。かわりに、ウォッチの一覧を聞く
    await go('watch');
    await setDock(true);
    await page.waitForSelector('.dock .sugg button');
    const ws = await page.locator('.dock .sugg button').allTextContents();
    check(where, 'AIに聞く：ウォッチの画面の質問の例に、AIが書いた題を引かない（「いま何をウォッチしている？」を聞く）', ws[0] === 'いま何をウォッチしている？' && !ws.some(q => q.includes(AI_T)), ws);
    await setDock(false);
    await watchCall('syn:closed-call');

    // AIに聞く：開いている動きの題がAIの題なら、「いま見ている画面」の1行で、その題のすぐあとに「AI要約」。人の題には付けない。
    // 質問の例にも、AIが書いたことばを引かない
    const dockLine = async id => {
      await go('updates/' + encodeURIComponent(id));
      await setDock(true);
      await page.waitForSelector('.dock .ctx b');
      return ctxNow();
    };
    const dAi = await dockLine('syn:ai-call');
    check(
      where,
      'AIに聞く：画面の1行で、開いている動きのAIが書いた題のすぐあとに「AI要約」。質問の例には、その題も要約も引かない',
      dAi.tags === 1 && dAi.before.endsWith(` › ${AI_T}`) && dAi.sugg.length > 0 && !dAi.sugg.some(q => q.includes(AI_T) || q.includes('AIが書いた')),
      dAi
    );
    // 「いま見ている画面」の1行は、リンクやボタンの外なので、札そのものが札の説明へのリンク（読み上げの名前つき）。
    // この画面（AIが書いた動きを開き、AIに聞くを開いたところ）の、リンクやボタンの外の札は、どれも札の説明へのリンク
    check(
      where,
      'AIに聞く：画面の1行の札は、リンクやボタンの外なので、札の説明（#about/about-rules）へのリンクで、読み上げの名前つき',
      !!dAi.mark && dAi.mark.tag === 'A' && dAi.mark.href === '#about/about-rules' && dAi.mark.name === 'AI要約：AIが、発表のページと資料から作った文です。札の説明を開きます',
      dAi.mark
    );
    const lone = await loneMarks();
    check(where, '札：リンクやボタンの外にある札は、どれも札の説明（#about/about-rules）へのリンク（政策の動きを開き、AIに聞くを開いたところ）', lone.length === 0, lone);
    // その札をキーボードで押すと、「このサイトについて」の札の説明の節へ移り、フォーカスもそこ（本文にかぶせて開いていた「AIに聞く」は閉じる）
    const dockMark = page.locator('.dock .ctx a.up-ai');
    if (await dockMark.count()) {
      await dockMark.focus();
      await page.keyboard.press('Enter');
      await page
        .waitForFunction(() => location.hash === '#about/about-rules' && !!document.activeElement && !!document.activeElement.closest('#about-rules'), null, { timeout: 8000 })
        .catch(() => undefined);
    }
    const fromDock = await page.evaluate(() => ({
      hash: location.hash,
      focus: document.activeElement ? `${document.activeElement.tagName}#${document.activeElement.id}` : null,
      inSection: !!document.activeElement && !!document.activeElement.closest('#about-rules'),
      dock: !!document.querySelector('#shell.dock-open')
    }));
    check(
      where,
      `AIに聞く：画面の1行の札をキーボードで押すと、札の説明の節へ移り、フォーカスもそこ${size.width < STEP.dock ? '（かぶせて開いていた「AIに聞く」は閉じる）' : ''}`,
      fromDock.hash === '#about/about-rules' && fromDock.inSection && fromDock.dock === size.width >= STEP.dock,
      fromDock
    );
    const dHuman = await dockLine('syn:closed-call');
    check(where, 'AIに聞く：人が書いた題の動きを開いているときは、画面の1行に札を付けない', dHuman.tags === 0 && dHuman.line.endsWith(` › ${CLOSED_T}`), dHuman);

    // 読み上げの名前（Chromium）の見回りの前に、画面のボタン（カードの「AIに聞く」・案件の「その後は？」）からの答えも、並べておく
    for (const id of ['syn:ai-call', ...(humanQa ? [humanQa.id] : [])]) {
      // 動きの一覧の中で開く（人が書いた動きは、ふだんのアドレスだと、ふだんのページの行が開く。その行のボタンは、部分 changes で見る）
      await go(upAt(id));
      await page.waitForSelector(`${card(id)} .up-body`, { timeout: 8000 }).catch(() => undefined);
      await pressAsk(`${card(id)} .up-body button:has-text("AIに聞く")`);
    }
    for (const id of ['syn:ai-call', 'syn:closed-call']) {
      await setDock(false);
      await go('watch');
      // 「その後は？」は、行を開いた中にある
      await page.waitForSelector(`li[id="wm-${id}"]`);
      await page.locator(`li[id="wm-${id}"] .k-act button[aria-expanded="false"]`).click();
      await pressAsk(`li[id="wm-${id}"] button:has-text("その後は")`);
    }
    await visit('watch/' + encodeURIComponent('syn:ai-call'), 'li[id="wm-syn:ai-call"]');
    await setDock(true);
    await ask('いま何をウォッチしている？');
    await ask('この件は、その後どうなった？');
    const dockAudit = await axAudit();
    check(where, '読み上げの名前（Chromium）：AIに聞く（ウォッチの一覧と、その後を聞いたあと）の、AIが書いた文を引く名前と説明に、AIの印', dockAudit.bad.length === 0, dockAudit);
    await setDock(false);

    // かんたん応答：題で聞く。AIが書いた要約・要点は［AI要約］から。締切を過ぎた公募は、終わったことと、その日を先に
    if (size.width >= STEP.dock) {
      await standFor('AI題テスト');
      await go('home');
      await setDock(true);
      const a1 = await ask(`「${AI_T}」について教えて`);
      check(where, 'かんたん応答：AIが書いた要約と要点の前に［AI要約］。受付中なら締切まで', a1.includes('［AI要約］AIが書いた要約の文です。') && a1.includes('AIが書いた何が変わる') && a1.includes(`意見募集は${dl(dayAt(3))}まで（あと3日）です。`), a1);
      const a2 = await ask(`「${CLOSED_T}」について教えて`);
      check(where, 'かんたん応答：締切を過ぎた公募は、終わったことと、その日（受付中とは言わない）', a2.includes(`公募は${dl(dayAt(-3))}で締め切られました。`) && !NOW_WORDS.test(a2) && !a2.includes('［AI要約］'), a2);
      const a3 = await ask('ウォッチ中の案件は？');
      check(where, 'かんたん応答：ウォッチ中の案件にも、AIの印と、きょうの状態', a3.includes(`［AI要約］${AI_T}（意見募集中・${dl(dayAt(3))}まで）`) && a3.includes(`${CLOSED_T}（公募は${dl(dayAt(-3))}で終了）`), a3);
      const a4 = await ask('締切が近いものは？');
      check(where, 'かんたん応答：締切の行も、AIが書いた題なら［AI要約］', a4.includes(`・［AI要約］${AI_T}：${dl(dayAt(3))}まで（あと3日）`), a4);
      const a5 = await ask(`「${AI_T}」は、その後どうなった？`);
      check(where, 'かんたん応答：これまでの動きの行も、AIが書いた題なら［AI要約］', /・\d+月\d+日（.） ［AI要約］AI題テスト/.test(a5) && a5.includes(`［AI要約］「${AI_T}」の意見募集は${dl(dayAt(3))}まで（あと3日）です。`), a5);

      // ウォッチしたあと、AIが書いた動きと、その案件がデータから消えたとき：控えの題で答える
      await vanish();
      await go('home');
      await setDock(true);
      const a6 = await ask('締切が近いものは？');
      check(where, 'かんたん応答（データから消えた）：控えの題の締切の行も［AI要約］から', a6.includes(`・［AI要約］${AI_T}：${dl(dayAt(3))}まで（あと3日）`), a6);
      // さらに、案件のファイルが読めないとき
      await failMatters();
      await setDock(true);
      const a7 = await ask('いま何をウォッチしている？');
      check(where, 'かんたん応答（案件のファイルが読めない）：ウォッチの一覧の、控えの題の行も［AI要約］から（人の題には付けない）', a7.includes(`・［AI要約］${AI_T}（中身を読み込めませんでした）`) && !a7.includes(`［AI要約］${CLOSED_T}`), a7);
      const a8 = await ask(`「${AI_T}」は、その後どうなった？`);
      check(where, 'かんたん応答（案件のファイルが読めない）：「その後どうなった？」の答えの、控えの題も［AI要約］から', a8.includes(`［AI要約］「${AI_T}」の中身（法案と予算の案件）を読み込めませんでした。`), a8);
    }
    await done();
  }
}

/** 公募の動きと、同じ公募の制度の、締切より前に済ませる手順の期限（checks/shared/cutoffs.cjs）：かんたん応答（横に並べて開く幅で） */
async function cutoffs(R) {
  const { u, p, runs } = cutoffCase(R);
  for (const run of runs.filter(x => x.size.width >= STEP.dock)) {
    const { day } = run;
    // 締切の日と、同じ公募の制度の文にある時刻
    const until = `${forms.dayText(u.deadline, day)}${forms.timeOf(p.statusText)}まで`;
    const { where, page, next, passed, md, nextText, watchIt, done } = await openCutoff(R, run);
    await page.evaluate(() => (window.location.hash = 'home'));
    await page.waitForSelector('section.view[data-view="home"]');
    // かんたん応答：公募の締切の文のあとに、手順の期限のこと
    if (!(await page.locator('#shell.dock-open').count())) {
      await page.click('.hdr .btn-ai');
      await page.waitForSelector('#shell.dock-open');
    }
    const before = await page.locator('.dock .msg.ai').count();
    await page.fill('#q', `「${u.title}」について教えて`);
    await page.keyboard.press('Enter');
    await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
    await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
    const a = await page.locator('.dock .msg.ai .bub').last().innerText();
    const head = `公募は${until}（あと${daysUntil(day, u.deadline)}日）です。`;
    check(
      where,
      'かんたん応答：公募の締切のあとに、手順の期限のこと（過ぎたら、依頼した人だけが申請できること）',
      a.includes(head + (passed ? `${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。` : `${nextText(next)}です。`)),
      a
    );
    await watchIt();
    // かんたん応答：ウォッチの案件の「その後どうなった？」と、ウォッチの一覧も、公募の締切のあとに同じ期限のこと
    if (!(await page.locator('#shell.dock-open').count())) {
      await page.click('.hdr .btn-ai');
      await page.waitForSelector('#shell.dock-open');
    }
    const askNow = async q => {
      const before = await page.locator('.dock .msg.ai').count();
      await page.fill('#q', q);
      await page.keyboard.press('Enter');
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
      await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
      return page.locator('.dock .msg.ai .bub').last().innerText();
    };
    const cutSentence = passed ? `${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。` : `${nextText(next)}です。`;
    const after = await askNow(`「${u.title}」は、その後どうなった？`);
    check(where, 'かんたん応答：ウォッチの案件の「その後どうなった？」も、公募の締切のあとに手順の期限のこと', after.includes(`「${u.title}」の公募は${until}（あと${daysUntil(day, u.deadline)}日）です。${cutSentence}`), after);
    const list = await askNow('いま何をウォッチしている？');
    const listRow = `${u.title}（公募中・${until}・${passed ? '依頼済みの人だけ' : nextText(next)}）`;
    check(where, `かんたん応答：ウォッチの一覧の行も「${listRow}」`, list.includes(listRow), list);
    await done();
  }
}

// 「AIに聞く」（かんたん応答）と「このサイトについて」も、ファイルの今を読んでから答える。
// 案件・まとめ・受付中の補助金を待っているあいだは「読み込んでいます」、読めなければ「読み込めませんでした」と、答えの下に、そのファイルだけを読み直すボタン。
// 0件・「動きはありません」・「まだウォッチしていません」・規則で作ったまとめ、とは言わない
async function late(R) {
  const { browser, data } = R;
  const lateMatter = lateMatterOf(data);
if (lateMatter) {
  const where = 'データが届かない';
  /** 質問して、答え（文とボタン）を返す。動きを減らす設定なので、文は一度に出る */
  const askChat = async (page, q) => {
    const before = await page.locator('.dock .msg.ai').count();
    await page.fill('#q', q);
    await page.keyboard.press('Enter');
    await page.waitForFunction(k => {
      const ms = document.querySelectorAll('.dock .msg.ai');
      const last = ms[ms.length - 1];
      return ms.length > k && !!last && !last.querySelector('.thinking') && !!last.querySelector('.bub');
    }, before, { timeout: 15000 });
    await page.waitForTimeout(200);
    const last = page.locator('.dock .msg.ai').last();
    return { text: await last.locator('.bub').innerText(), buttons: await last.locator('.act').allInnerTexts() };
  };
  const watchQ = 'いま何をウォッチしている？';
  const matterQ = `「${lateMatter.title}」は、その後どうなった？`;
  const briefQ = 'きょうの動きをまとめて教えて';
  for (const mode of ['waiting', 'failed']) {
      const { context, page, errors, land } = await openLate(R, mode, lateMatter);
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      // 読めないとき：3つのファイルがみな失敗してから聞く
      if (mode === 'failed') await page.waitForLoadState('networkidle');
    if (!(await page.locator('#shell.dock-open').count())) await page.click('.hdr .btn-ai');
    await page.waitForSelector('#shell.dock-open');
    const sum = await askChat(page, watchQ);
    check(
      where,
      `チャット「${watchQ}」：案件を0件と言わず、保存した題で並べ、「動きはありません」とは言わない（${mode}）`,
      sum.text.includes('いまウォッチしているのは、案件1件、') &&
        sum.text.includes(`・${lateMatter.title}（${mode === 'waiting' ? '中身を読み込んでいます…' : '中身を読み込めませんでした'}）`) &&
        !sum.text.includes('動きはありません') &&
        (mode === 'waiting' ? !sum.buttons.some(b => b.includes('もう一度読み込む')) : sum.buttons.includes('法案と予算の案件をもう一度読み込む')) &&
        !JARGON.test(sum.text),
      sum
    );
    const one = await askChat(page, matterQ);
    check(
      where,
      `チャット：ウォッチしている案件は、動き1件だけの代わりでは答えず、「まだウォッチしていません」とも言わない（${mode}）`,
      one.text.startsWith(`「${lateMatter.title}」の中身（法案と予算の案件）を${mode === 'waiting' ? '読み込んでいます…' : '読み込めませんでした'}`) && !one.text.includes('まだウォッチしていません') && !one.text.includes('段階です'),
      one
    );
    const brief = await askChat(page, briefQ);
    check(
      where,
      `チャット：まとめを聞かれたら、まとめのファイルが${mode === 'waiting' ? 'まだ届いていない' : '読めなかった'}と先に言う。まとめを使わない答え（集めた日より後の大きな動き）なら、言わない（${mode}）`,
      brief.text.includes('とくに大きなものは次の') && /^載せている情報は、|までの動きのうち/.test(brief.text)
        ? !/まだ読み込んでいる|読み込めませんでした/.test(brief.text) && /\n・/.test(brief.text)
        : brief.text.startsWith(mode === 'waiting' ? '新しい動きは、まだ読み込んでいるところです' : '新しい動きを読み込めませんでした') && (mode === 'waiting' || brief.buttons.includes('新しい動きをもう一度読み込む')),
      brief
    );
    const dl = await askChat(page, '締切が近いものは？');
    check(
      where,
      `チャット：受付中の補助金が${mode === 'waiting' ? 'まだ届いていない' : '読めなかった'}ときは、締切の近い補助金が無いとは言わない（${mode}）`,
      dl.text.includes(mode === 'waiting' ? '受付中の補助金（Jグランツ）は、まだ読み込んでいるところです。' : '受付中の補助金（Jグランツ）を読み込めませんでした。') && (mode === 'waiting' || dl.buttons.includes('受付中の補助金をもう一度読み込む')),
      dl
    );
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-chat-${mode}-1440-light.png`) });
      land();
      // 読めなかったときは、答えの下のボタンで、案件のファイルだけを読み直す
      if (mode === 'failed') await page.locator('.dock .act', { hasText: '法案と予算の案件をもう一度読み込む' }).first().click();
    await page.evaluate(() => (location.hash = '#watch'));
    await page.waitForSelector(`[id="wm-${lateMatter.id}"] ol.life`, { timeout: 10000 }).catch(() => undefined);
    const again = await askChat(page, watchQ);
    check(
      where,
      `チャット：${mode === 'waiting' ? '届いたら' : '答えの下の「もう一度読み込む」で読み直したら'}、ふだんどおり段階つきで答える`,
      again.text.includes(`・${lateMatter.title}（`) && !again.text.includes('読み込') && !again.buttons.some(b => b.includes('もう一度読み込む')),
      again
    );
    check(where, `コンソールにエラーがない（チャット・${mode}）`, errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 答えの下の「法案と予算の案件をもう一度読み込む」を押す：「AIに聞く」は閉じず（狭い画面でも）、
  // その答えの下に、読み直しの今を出す（読み込んでいます… → 読み込めました／読み込めませんでした）。読めたら、読み直しのボタンは消える。
  // 読み直しているあいだも、ボタンは同じ場所に置いたまま（押せないと伝えるだけ）。フォーカスは押したボタンに残り、また読めなければ、
  // そのまま押し直せる（広い画面ではキーボードで、狭い画面では押して確かめる）
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    for (const outcome of ['ok', 'again']) {
      const label = `${size.width}px・${outcome === 'ok' ? '読めた' : 'また読めない'}`;
      const context = await browser.newContext({ viewport: size, reducedMotion: 'reduce' });
      await context.addInitScript(w => {
        if (!sessionStorage.getItem('yk-seeded')) {
          localStorage.setItem('yukue.watch', w);
          sessionStorage.setItem('yk-seeded', '1');
        }
      }, lateWatch(lateMatter));
      let fail = true;
      let requests = 0;
      let gate = null;
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (url.includes('/data/matters.json')) {
          requests++;
          if (gate) await gate;
          if (fail) return route.fulfill({ status: 503, body: 'busy' });
        }
        return route.continue().catch(() => undefined);
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      await page.waitForFunction(() => /法案と予算の案件を読み込めませんでした/.test(document.getElementById('main').textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
      if (!(await page.locator('#q').isVisible().catch(() => false))) {
        await page.locator('.tabbar button:visible, .tabbar a:visible, .hdr .btn-ai:visible', { hasText: /AIに聞く/ }).first().click();
        await page.waitForSelector('#q', { state: 'visible' });
      }
      const first = await askChat(page, watchQ);
      const answer = page.locator('.dock .msg.ai').last();
      const button = answer.locator('.act', { hasText: '法案と予算の案件をもう一度読み込む' });
      check(where, `チャットの読み直し（${label}）：答えの下に「法案と予算の案件をもう一度読み込む」がある`, (await button.count()) === 1, first);
      // 読み直しの答えを止めておき、読んでいるあいだの答えの下を見る
      let release;
      gate = new Promise(r => (release = r));
      if (outcome === 'ok') fail = false;
      const n0 = requests;
      const keys = size.width >= 1000;
      /**
       * 読み直しのボタンを押す（広い画面ではキーボードで）。busy は、押せないと伝えているあいだに押すとき：
       * Playwright は、押せないと伝えている要素（aria-disabled）を、押せるようになるまで待つので、待たずに押す
       */
      const press = async (busy = false) => {
        if (!keys) return button.click(busy ? { force: true } : {});
        if (!(await button.evaluate(el => el === document.activeElement))) await button.focus();
        return page.keyboard.press('Enter');
      };
      /** フォーカスしている要素（ボタンならその文字） */
      const focused = () =>
        page.evaluate(() => {
          const a = document.activeElement;
          if (!a || a === document.body) return { tag: 'BODY', text: '', dock: false };
          return { tag: a.tagName, text: a.tagName === 'BUTTON' ? (a.textContent || '').trim() : '', dock: !!a.closest('.dock') };
        });
      const RETRY_LABEL = '法案と予算の案件をもう一度読み込む';
      await press();
      await page.waitForFunction(() => {
        const ms = document.querySelectorAll('.dock .msg.ai');
        const n = ms[ms.length - 1] && ms[ms.length - 1].querySelector('.ch-note[data-kind="file"]');
        return !!n && n.textContent === '法案と予算の案件を読み込んでいます…';
      }, null, { timeout: 5000 }).catch(() => undefined);
      const during = {
        note: await answer.locator('.ch-note[data-kind="file"]').innerText().catch(() => ''),
        buttons: await answer.locator('.act').allInnerTexts(),
        off: await button.getAttribute('aria-disabled').catch(() => null),
        open: await page.locator('#q').isVisible(),
        focus: await focused()
      };
      check(
        where,
        `チャットの読み直し（${label}）：押しても「AIに聞く」を閉じず、答えの下に「読み込んでいます…」。ボタンは同じ場所に置いたまま、押せないと伝え、フォーカスはそのボタンに残る`,
        during.open && during.note === '法案と予算の案件を読み込んでいます…' && during.buttons.join('|') === first.buttons.join('|') && during.off === 'true' && during.focus.text === RETRY_LABEL && during.focus.dock && requests === n0 + 1,
        { ...during, was: first.buttons, requests, n0 }
      );
      // 読み直しているあいだに、もう一度押しても、何も起きない（同じファイルを2回たのまない）
      await press(true);
      await page.waitForTimeout(150);
      check(where, `チャットの読み直し（${label}）：読み直しているあいだに押しても、もう一度はたのまない`, requests === n0 + 1 && (await page.locator('#q').isVisible()), { requests, n0 });
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-chat-retry-${size.width}-${outcome}-waiting.png`) });
      release();
      gate = null;
      const final = outcome === 'ok' ? '法案と予算の案件を読み込めました。もう一度聞いてください。' : '法案と予算の案件を読み込めませんでした。';
      await page.waitForFunction(t => {
        const ms = document.querySelectorAll('.dock .msg.ai');
        const n = ms[ms.length - 1] && ms[ms.length - 1].querySelector('.ch-note[data-kind="file"]');
        return !!n && n.textContent === t;
      }, final, { timeout: 8000 }).catch(() => undefined);
      const done = {
        note: await answer.locator('.ch-note[data-kind="file"]').innerText().catch(() => ''),
        buttons: await answer.locator('.act').allInnerTexts(),
        retries: await page.locator('.dock .act', { hasText: RETRY_LABEL }).count(),
        off: outcome === 'ok' ? null : await button.getAttribute('aria-disabled').catch(() => 'gone'),
        open: await page.locator('#q').isVisible(),
        focus: await focused()
      };
      check(
        where,
        `チャットの読み直し（${label}）：答えの下に「${final}」${outcome === 'ok' ? '、読み直しのボタンは消える（フォーカスは「AIに聞く」の中に残る）' : '、ボタンは同じ場所で、また押せる（フォーカスも、そのボタンのまま）'}（「AIに聞く」は開いたまま）`,
        done.open && done.focus.dock && done.note === final && (outcome === 'ok' ? done.retries === 0 : done.buttons.join('|') === first.buttons.join('|') && done.off === null && done.focus.text === RETRY_LABEL),
        { ...done, was: first.buttons }
      );
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-chat-retry-${size.width}-${outcome}-done.png`) });
      if (outcome === 'again') {
        // フォーカスを動かさずに、そのまま押し直せる。こんどは読める
        fail = false;
        await press();
        const ok = '法案と予算の案件を読み込めました。もう一度聞いてください。';
        await page.waitForFunction(t => {
          const ms = document.querySelectorAll('.dock .msg.ai');
          const n = ms[ms.length - 1] && ms[ms.length - 1].querySelector('.ch-note[data-kind="file"]');
          return !!n && n.textContent === t;
        }, ok, { timeout: 8000 }).catch(() => undefined);
        const third = {
          note: await answer.locator('.ch-note[data-kind="file"]').innerText().catch(() => ''),
          retries: await page.locator('.dock .act', { hasText: RETRY_LABEL }).count(),
          open: await page.locator('#q').isVisible(),
          focus: await focused()
        };
        check(
          where,
          `チャットの読み直し（${label}）：また読めなかったあと、そのまま押し直せば読み直し、読めたらボタンは消える`,
          third.open && third.focus.dock && third.note === ok && third.retries === 0 && requests === n0 + 2,
          { ...third, requests, n0 }
        );
      }
      if (outcome === 'ok') {
        const again = await askChat(page, watchQ);
        check(where, `チャットの読み直し（${label}）：もう一度聞けば、案件の中身で答える`, again.text.includes(`・${lateMatter.title}（`) && !again.text.includes('読み込') && !again.buttons.some(b => b.includes('もう一度読み込む')), again);
      }
      check(where, `コンソールにエラーがない（チャットの読み直し・${label}）`, errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }
} else skip('データが届かない', '「AIに聞く」と「このサイトについて」は、ファイルの今を読んでから答える', 'データに、手で書いた案件（m:）が無い');
}

/**
 * 「AIに聞く」の開き方：はじめは閉じている。横に並べて開く幅（1180px から）、右から重ねる幅、画面いっぱいの幅（719px まで）と、低い窓。
 * 開いたら入力欄へ、閉じたら開いたボタンへフォーカスを移す。Esc は、重ねて開いているときは閉じ、横に並べているときは、
 * フォーカスが中にあるときだけ閉じる（画面のほうで押した Esc では閉じない）。
 * 質問すると、その質問が会話の欄のいちばん上に来て、答えをはじめの文から読める。続けて、読む人が動かした所を動かさない
 */
async function panel(R) {
  const { browser, data } = R;
  const shape = page =>
    page.evaluate(() => {
      const dock = document.getElementById('dock');
      const d = dock.getBoundingClientRect();
      const main = document.getElementById('main').getBoundingClientRect();
      const hdr = document.querySelector('.hdr').getBoundingClientRect();
      const scrim = document.querySelector('.scrim');
      const at = document.activeElement;
      return {
        open: !!document.querySelector('#shell.dock-open') && d.width > 0,
        l: Math.round(d.left), r: Math.round(d.right), t: Math.round(d.top), b: Math.round(d.bottom), w: Math.round(d.width),
        mainR: Math.round(main.right), hdrB: Math.round(hdr.bottom), win: innerWidth, winH: innerHeight, over: document.documentElement.scrollWidth - innerWidth,
        role: dock.getAttribute('role'), modal: dock.getAttribute('aria-modal'),
        inert: ['.hdr', '#main', '.foot', '.tabbar'].map(s => document.querySelector(s).inert),
        lock: document.body.style.overflow, scrim: scrim.getClientRects().length > 0,
        at: at === document.body ? 'body' : at.id || at.className || at.tagName, inDock: dock.contains(at)
      };
    });
  for (const [width, height, kind] of [
    [1440, 900, 'side'],
    [STEP.dock, 800, 'side'],
    [under(STEP.dock), 800, 'over'],
    [STEP.sheet, 900, 'over'],
    [under(STEP.sheet), 900, 'full'],
    [390, 844, 'full'],
    [320, 640, 'full']
  ]) {
    for (const scheme of SCHEMES) {
      const where = `AIに聞くの開き方/${width}/${scheme}`;
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.goto(BASE + '#about');
      await page.waitForSelector('section.view[data-view="about"]');
      await fontsSettled(page);
      const button = page.locator(width < STEP.words ? '.tabbar button' : '.hdr .btn-ai');
      const settled = open => page.waitForSelector(open ? '#shell.dock-open' : '#shell:not(.dock-open)');
      const s0 = await shape(page);
      check(where, 'はじめは閉じている（本文は窓の幅いっぱい）', !s0.open && s0.mainR === s0.win && !s0.scrim && s0.inert.every(x => !x), s0);
      await button.click();
      await settled(true);
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'q', null, { timeout: 4000 }).catch(() => undefined);
      const s1 = await shape(page);
      check(where, '開くと、すぐ打てる（入力欄にフォーカス）。横にはみ出さない', s1.open && s1.at === 'q' && s1.over <= 0, s1);
      if (kind === 'side')
        check(where, '横に並べて開く：本文は左に残り、重ならず、触れる。窓の右はしに、上のメニューの下から窓の下まで', s1.r === s1.win && s1.l >= s1.mainR - 1 && s1.w >= 380 && s1.t === s1.hdrB && Math.abs(s1.b - s1.winH) <= 1 && s1.role === 'complementary' && s1.modal === null && s1.inert.every(x => !x) && s1.lock === '' && !s1.scrim, s1);
      else
        check(
          where,
          kind === 'over' ? '右から重ねて開く：対話の窓。うしろは触れず、動かず、幕がかかる' : '画面いっぱいに開く：対話の窓。うしろは触れず、動かない',
          s1.r === s1.win && s1.t === 0 && Math.abs(s1.b - s1.winH) <= 1 && (kind === 'over' ? s1.w <= 440 && s1.l > 0 && s1.scrim : s1.l === 0) && s1.role === 'dialog' && s1.modal === 'true' && s1.inert.every(x => x) && s1.lock === 'hidden',
          s1
        );
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `panel-${width}-${scheme}.png`) });
      // Esc：中で押せば閉じて、開いたボタンへもどる
      await page.keyboard.press('Escape');
      await settled(false);
      const s2 = await shape(page);
      const back = await button.evaluate(b => b === document.activeElement);
      check(where, '中で Esc を押すと閉じ、開いたボタンへフォーカスがもどる', !s2.open && back && s2.inert.every(x => !x) && s2.lock === '', s2);
      if (kind === 'side') {
        await button.click();
        await settled(true);
        await page.locator('#main a[href]:visible, #main button:visible').first().focus();
        await page.keyboard.press('Escape');
        await page.waitForTimeout(150);
        const s3 = await shape(page);
        check(where, '横に並べているあいだ、画面のほうで Esc を押しても閉じない（フォーカスもそのまま）', s3.open && !s3.inDock && s3.at !== 'body', s3);
        await button.click();
        await settled(false);
      }
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 窓の幅を変えて、横に並べる形と重ねる形を行き来しても、打っている所を落とさない。うしろの触れない印も残さない
  {
    const where = 'AIに聞くの開き方/幅を変える';
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    await page.goto(BASE + '#about');
    await page.waitForSelector('section.view[data-view="about"]');
    await page.click('.hdr .btn-ai');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'q');
    await page.keyboard.type('国の借金');
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.waitForFunction(() => document.getElementById('dock').getAttribute('role') === 'dialog');
    const narrow = await shape(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForFunction(() => document.getElementById('dock').getAttribute('role') === 'complementary');
    const wide = await shape(page);
    check(where, 'せまくして重ねる形になっても、入力欄にフォーカスが残り、うしろは触れない', narrow.at === 'q' && narrow.inert.every(x => x) && (await page.inputValue('#q')) === '国の借金', narrow);
    check(where, 'ひろげて横に並べる形にもどると、うしろにまた触れ、フォーカスは入力欄のまま', wide.at === 'q' && wide.inert.every(x => !x) && wide.lock === '', wide);
    await context.close();
  }

  // 答えの出し方：質問が会話の欄のいちばん上に来て、答えははじめの文から見える。低い窓でも、読む所が残る
  for (const [width, height, room] of [
    [1440, 900, 300],
    [1280, 620, 160],
    [390, 844, 260]
  ]) {
    const where = `AIに聞く：答えの出し方/${width}×${height}`;
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ja-JP', reducedMotion: 'reduce' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    await page.goto(BASE + '#about');
    await page.waitForSelector('section.view[data-view="about"]');
    await fontsSettled(page);
    await page.click(width < STEP.words ? '.tabbar button' : '.hdr .btn-ai');
    await page.waitForSelector('#shell.dock-open');
    const pane = () =>
      page.evaluate(() => {
        const m = document.querySelector('.dock .msgs');
        const box = m.getBoundingClientRect();
        const pad = parseFloat(getComputedStyle(m).paddingTop);
        const q = [...m.querySelectorAll('.msg.user')].pop();
        const a = [...m.querySelectorAll('.msg.ai')].pop();
        const g = document.createRange();
        const b = a.querySelector('.bub');
        g.selectNodeContents(b);
        const first = g.getClientRects()[0];
        return {
          h: Math.round(box.height), top: Math.round(m.scrollTop), max: Math.round(m.scrollHeight - m.clientHeight),
          q: q ? Math.round(q.getBoundingClientRect().top - box.top - pad) : null,
          first: { t: Math.round(first.top - box.top), b: Math.round(first.bottom - box.bottom) }
        };
      });
    const ask = async q => {
      const n = await page.locator('.dock .msg.ai').count();
      await page.fill('#q', q);
      await page.keyboard.press('Enter');
      await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && !!document.querySelector('.dock .msgs[aria-busy="false"]'), n, { timeout: 15000 });
      await page.waitForTimeout(150);
      return pane();
    };
    const one = await ask('このサイトで何ができる？');
    check(where, `会話の欄に、読む所が ${room}px 以上ある`, one.h >= room, one);
    const two = await ask('きょうの動きをまとめて教えて');
    // 質問がいちばん上（欄に収まる短い答えなら、いちばん下まで）。答えのはじめの行が、欄の中に見える
    check(where, '質問が欄のいちばん上に来て（収まれば、いちばん下まで）、答えのはじめの行が見える', (Math.abs(two.q) <= 24 || two.top >= two.max - 1) && two.first.t >= -1 && two.first.b <= 1, two);
    // 答えの中の一覧：続く「・」の行は、本物の一覧（読み上げで件数が分かる）。折れた行は印の右にそろい、行は「：」やとじるかっこで始まらない
    const form = await page.evaluate(() => {
      const bub = [...document.querySelectorAll('.dock .msg.ai .bub')].pop();
      const g = document.createRange();
      const [slip, head] = [[], []];
      let folded = 0;
      for (const l of bub.querySelectorAll('.bub-l')) {
        const chars = [];
        const walk = document.createTreeWalker(l, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          if (t.parentElement.closest('.bub-m')) continue;
          for (let i = 0; i < t.data.length; i++) {
            g.setStart(t, i);
            g.setEnd(t, i + 1);
            const r = g.getBoundingClientRect();
            if (r.width) chars.push({ c: t.data[i], r });
          }
        }
        const starts = chars.filter((x, i) => i && x.r.top > chars[i - 1].r.bottom - 3);
        for (const x of starts) if (/[：；、。）」』】・ー]/.test(x.c)) head.push(l.textContent.slice(0, 40));
        if (!l.closest('li')) continue;
        folded += starts.length;
        if (starts.some(x => Math.abs(x.r.left - chars[0].r.left) > 1)) slip.push(l.textContent.slice(0, 40));
      }
      return { lines: bub.textContent.split('\n').filter(x => /^・/.test(x)).length, items: bub.querySelectorAll('ul[role="list"] > li').length, folded, slip, head };
    });
    check(where, '答えの「・」の行は、どれも一覧の1件。折れた行は印の右にそろい、「：」などで始まらない', form.items === form.lines && !form.slip.length && !form.head.length, form);
    // 読み上げでは、どこからが自分の質問かを、ことばで言う（目では、右によせた色つきの箱で分かる）
    const heard = await page.locator('.dock .msg.user').evaluateAll(us => us.map(u => ({ all: u.textContent, q: u.querySelector('.bub').textContent, seen: [...u.querySelectorAll('.sr')].some(s => s.getBoundingClientRect().width > 1) })));
    check(where, '自分の質問の前に、読み上げだけの「あなたの質問：」がある', heard.length === 2 && heard.every(h => h.all === `あなたの質問：${h.q}` && !h.seen), heard);
    // 上へ戻して読んでいるあいだは、つぎの答えを待つまで動かさない
    if (two.max > 200) {
      await page.evaluate(() => (document.querySelector('.dock .msgs').scrollTop = 0));
      await page.waitForTimeout(200);
      check(where, '上へ戻して読んでいるあいだは、動かさない', (await pane()).top === 0, await pane());
    }
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `panel-answer-${width}x${height}.png`) });
    await context.close();
  }

  // 長い会話でも、うしろの画面は長くならない（目に見えない読み上げの字が、会話の欄の外へ出て、ページの終わりのあとに空きを作らない）
  {
    const { context, page, settled, answered, top } = await askPage(browser, { width: 1440, height: 900, hash: 'me' });
    await page.click(top);
    await settled(true);
    for (let i = 0; i < 5; i++) {
      const n = await page.locator('.dock .msg.ai').count();
      await page.fill('#q', '児童手当とは');
      await page.keyboard.press('Enter');
      await answered(n);
    }
    await page.evaluate(() => (location.hash = 'me'));
    await page.waitForSelector('section.view[data-view="me"]');
    const long = await page.evaluate(() => ({ talk: document.querySelector('.dock .msgs').scrollHeight, page: document.documentElement.scrollHeight, content: Math.ceil(document.body.getBoundingClientRect().height) }));
    check('AIに聞く：答えの出し方/1440×900', '長い会話でも、うしろの画面は、その中身の長さのまま', long.talk > long.content && long.page <= long.content + 1, long);
    await context.close();
  }

  // 電話の幅で、とても長い題の案件：画面の1行も、質問の例も2行まで（字は全部あって、読み上げでは全部読める。何を聞く例かは、いつも見える）。
  // はじめの1問のあとは、質問の例は答えの終わりに続き、答えに場所をゆずる
  const longest = (data.matters ? data.matters.items : []).reduce((a, m) => (a && a.title.length >= m.title.length ? a : m), null);
  if (!longest) skip('AIに聞く：電話の幅', '長い題の案件', '案件が、データに無い');
  for (const width of longest ? [390, 320] : []) {
    const at = `AIに聞く：電話の幅/${width}×844`;
    const watched = { matters: [{ id: longest.id, cur: longest.cur, title: longest.title }], conds: [], deadlines: [], follow: [], seen: new Date(R.NOW_MS).toISOString() };
    const { context, page, errors, settled, answered, top } = await askPage(browser, { width, height: 844, scale: 2, hash: `watch/${encodeURIComponent(longest.id)}`, saved: { 'yukue.watch': watched } });
    await page.click(top);
    await settled(true);
    const shape = () =>
      page.evaluate(() => {
        const dock = document.getElementById('dock');
        const lines = el => {
          const g = document.createRange();
          g.selectNodeContents(el);
          const tops = [];
          const cut = el.getBoundingClientRect();
          for (const r of [...g.getClientRects()].sort((a, b) => a.top - b.top)) if (r.width > 1 && r.height < 40 && r.top < cut.bottom - 4 && (!tops.length || r.top > tops[tops.length - 1] + 8)) tops.push(r.top);
          return tops.length;
        };
        const msgs = dock.querySelector('.msgs');
        const m = msgs.getBoundingClientRect();
        const box = dock.querySelector('.sugg');
        return {
          place: { lines: lines(dock.querySelector('.ctx-t') || dock.querySelector('.ctx')), words: dock.querySelector('.ctx').textContent }, room: Math.round(m.height), pinned: !!box && !msgs.contains(box), live: box ? box.getAttribute('aria-live') : null,
          list: [...dock.querySelectorAll('.sugg button')].map(b => {
            const r = b.getBoundingClientRect();
            const rest = (b.lastElementChild || b).getBoundingClientRect();
            return { q: b.textContent, lines: lines(b), h: Math.round(r.height), whole: rest.left >= r.left && rest.right <= r.right && rest.bottom <= r.bottom, seen: r.top >= m.top - 1 && r.bottom <= m.bottom + 1 && r.left >= 0 && r.right <= innerWidth };
          })
        };
      });
    const s0 = await shape();
    check(at, `${longest.title.length}字の題の案件を見ているとき、画面の1行は2行まで。題は、読み上げに全部ある`, s0.place.lines <= 2 && s0.place.words.includes(longest.title), s0.place);
    check(at, '質問の例は、どれも2行まで。何を聞くのかは見えていて、聞く文は全部ある', s0.list.length > 0 && s0.list.every(x => x.lines <= 2 && x.h <= 62 && x.whole) && s0.list[0].q.includes(longest.title), s0);
    const n = await page.locator('.dock .msg.ai').count();
    await page.locator('.dock .sugg button').first().click();
    await answered(n);
    check(at, '長い題の例を押すと、題の全部で聞く', (await page.locator('.dock .msg.user .bub').last().textContent()) === s0.list[0].q, s0.list[0].q);
    const s1 = await shape();
    check(at, 'はじめの1問のあとは、質問の例が、答えと欄のあいだに残らない。会話の欄が広くなる', !s1.pinned && s1.room > s0.room + 40 && s1.room >= 560, { before: s0.room, after: s1.room });
    await page.evaluate(() => {
      const m = document.querySelector('.dock .msgs');
      m.scrollTop = m.scrollHeight;
    });
    const s2 = await shape();
    check(at, '答えの終わりまで送ると、質問の例がある（2行まで、全部見える。答えの読み上げには混ぜない）', s2.list.length > 0 && s2.list.every(x => x.seen && x.lines <= 2 && x.whole) && s2.live === 'off', s2);
    const k = await page.locator('.dock .msg.ai').count();
    await page.locator('.dock .sugg button').last().click();
    await answered(k);
    check(at, '答えの終わりの例を押しても、聞ける', (await page.locator('.dock .msg.user .bub').last().textContent()) === s2.list[s2.list.length - 1].q, s2.list);
    check(at, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `panel-long-${width}.png`) });
    await context.close();
  }
}

/* ---------- 質問の例：どの画面の、どの例も、その画面の名前について、データどおりに答える ---------- */
async function examples(R) {
  const { browser, data, today, NOW_MS } = R;
  const where = 'AIに聞く：質問の例';
  console.log(`\n== ${where} ==`);
  const answer = answersOf(R);
  const F = factsOf(data.budget);
  const { isOverP } = progRules(today);
  const matters = data.matters ? data.matters.items : [];
  const human = m => (m.open || []).some(o => o.by !== 'ai');
  // 開く動き：まだ決まっていないこと（人が確かめた点）のある案件の動きがあれば、それ（例が「〜が決まったら教えて」になる）
  const pointed = matters.filter(human).find(m => (m.updateIds || []).some(id => R.visible.some(u => u.id === id)));
  const plainUp = R.visible.find(u => !matters.some(m => (m.updateIds || []).includes(u.id)));
  const upOf = m => m.updateIds.find(id => R.visible.some(u => u.id === id));
  const ready = data.programs.filter(p => p.apply);
  const open = ready.find(p => !isOverP(p) && p.apply.draft) || ready.find(p => !isOverP(p));
  const over = ready.find(isOverP);
  const biz = { 'yukue.profile': SAVED.biz };
  const person = { 'yukue.profile': SAVED.person };
  const matter = matters.find(m => m.top) || matters[0];
  const watched = matter && { 'yukue.watch': { matters: [{ id: matter.id, cur: matter.cur, title: matter.title }], conds: [], deadlines: [], follow: [], seen: new Date(NOW_MS).toISOString() } };
  const use = data.budget.use.find(u => u.drill && u.id !== 'debt');
  const mode = name => page => page.click(`.fd-modes button:has-text("${name}")`);
  const [project, payee] = [R.deepViews.find(d => d.view === 'project'), R.deepViews.find(d => d.view === 'payee')];
  /** 画面：名前・アドレス・保存しておくもの・開いてからすること・その画面が見せているもの（shared/asks.cjs の place）・例の数（無いはずなら 0） */
  const places = [
    { name: 'ホーム', hash: 'home' },
    { name: 'お金の流れ', hash: 'flow' },
    { name: `使いみち（${use.name}）`, hash: `flow/${use.id}`, says: use.name },
    { name: `内訳（${F.largest(use).name}）`, hash: `flow/${F.largest(use).id}`, says: use.name },
    { name: `財源（${data.budget.src[0].name}）`, hash: `flow/${data.budget.src[0].id}`, says: data.budget.src[0].name },
    { name: '政策の動き', hash: 'updates' },
    pointed && { name: '政策の動きの1件（決まっていないことがある案件）', hash: `updates/${encodeURIComponent(upOf(pointed))}`, matter: pointed, says: 'この件' },
    plainUp && { name: '政策の動きの1件（案件のない動き）', hash: `updates/${encodeURIComponent(plainUp.id)}` },
    { name: '制度をさがす', hash: 'find' },
    { name: '制度をさがす（設定あり）', hash: 'find', saved: biz, kind: 'biz' },
    { name: 'すべての制度（設定あり）', hash: 'find', saved: person, kind: 'person', prep: mode('すべての制度') },
    { name: '受付中の補助金', hash: 'find', prep: mode('受付中の補助金') },
    { name: 'ウォッチ', hash: 'watch' },
    watched && { name: 'ウォッチ（案件あり）', hash: 'watch', saved: watched },
    watched && { name: 'ウォッチの1件', hash: `watch/${encodeURIComponent(matter.id)}`, saved: watched },
    { name: '申請の準備', hash: 'apply' },
    open && { name: `申請の準備（${open.name}）`, hash: `apply/${encodeURIComponent(open.id)}`, program: open, says: open.name },
    over && { name: `申請の準備（受付が終わった ${over.name}）`, hash: `apply/${encodeURIComponent(over.id)}`, program: over, says: over.name },
    { name: 'マイページ', hash: 'me' },
    { name: 'マイページ（設定あり）', hash: 'me', saved: biz, kind: 'biz' },
    { name: '事業と支出先', hash: 'projects', none: true },
    project && { name: '1つの事業', hash: `project/${encodeURIComponent(project.id)}`, project: data.rs.projects.find(x => x.id === project.id), says: 'この事業' },
    payee && { name: '1つの支出先', hash: `payee/${encodeURIComponent(payee.id)}`, payee: data.payees.items.find(x => x.id === payee.id) },
    { name: 'さがす', hash: 'search', none: true },
    { name: 'さがす（ことばあり）', hash: `search/${encodeURIComponent('補助金')}`, none: true },
    { name: 'このサイトについて', hash: 'about', about: true },
    { name: 'AIとつなぐ', hash: 'connect' }
  ];
  for (const [i, p] of places.entries()) if (!p) skip(where, `画面 ${i + 1}`, 'その種類の項目が、データに無い');

  /** データのどこかにある、公式のページのリンク（答えの出典は、どれもこの中のもの） */
  const known = new Set(JSON.stringify([data.budget, data.updates, data.programs, data.matters, data.jgrants, data.briefing, data.rs && data.rs.source, data.rsFirst]).match(/https?:[^"\\\s]+/g));
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP', reducedMotion: 'reduce' });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  await page.goto(BASE + '#about');
  await page.waitForSelector('section.view[data-view="about"]');

  /** 画面を、保存しておくものだけがある形で、はじめから開く（「AIに聞く」は横に開いたまま） */
  const openPlace = async p => {
    await page.evaluate(
      ([saved, hash]) => {
        localStorage.clear();
        for (const [k, v] of Object.entries(saved)) localStorage.setItem(k, JSON.stringify(v));
        localStorage.setItem('yukue.dock', '1');
        location.hash = hash;
      },
      [p.saved || {}, p.hash]
    );
    await page.reload();
    await page.waitForSelector(`#shell.dock-open section.view[data-view="${p.hash.split('/')[0]}"]`);
    await page.waitForLoadState('networkidle');
    if (p.prep) await p.prep(page);
  };
  const offered = () => page.locator('.dock .sugg button').allInnerTexts();
  /** 開いている画面：アドレス・見出し・「無い」と言う文・制度の節の数の合計・ウォッチの1件目の数 */
  const shown = () =>
    page.evaluate(() => ({
      hash: location.hash,
      views: document.querySelectorAll('section.view').length,
      h1: [...document.querySelectorAll('#main h1')].filter(h => h.getClientRects().length).map(h => h.textContent.trim())[0] || '',
      lost: (document.querySelector('#main').innerText.match(/[^。\n]*(?:見つかりません|このサイトにありません|表示できません)[^。\n]*/) || [])[0] || ''
    }));
  /** 答えが終わるまで待ち、いちばん新しい答えを読む */
  const press = async q => {
    const n = await page.locator('.dock .msg.ai').count();
    await page.locator('.dock .sugg button').filter({ hasText: q }).first().click();
    await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && !!document.querySelector('.dock .msgs[aria-busy="false"]'), n, { timeout: 15000 });
    const more = page.locator('.dock .msg.ai').last().locator('.ch-more');
    if (await more.count()) await more.click();
    return page.evaluate(() => {
      const m = [...document.querySelectorAll('.dock .msg.ai')].pop();
      const t = el => (el ? el.textContent.trim() : '');
      return {
        asked: t([...document.querySelectorAll('.dock .msg.user .bub')].pop()),
        text: m.querySelector('.bub') ? m.querySelector('.bub').textContent : '',
        fig: [...m.querySelectorAll('.fig .hb')].map(h => t(h.querySelector('.hb-n')) + t(h.querySelector('.hb-v'))),
        acts: [...m.querySelectorAll('.act')].map(t),
        links: [...m.querySelectorAll('.ch-src a')].map(a => ({ name: t(a.querySelector('.ch-chip-n')), url: a.getAttribute('href') })),
        note: t(m.querySelector('.ch-note'))
      };
    });
  };

  for (const p of places.filter(Boolean)) {
    await openPlace(p);
    const list = await offered();
    if (p.none) {
      check(where, `${p.name}：この画面のデータからは答えないので、例を出さない（空の帯も残さない）`, list.length === 0 && (await page.locator('.dock .sugg').count()) === 0, list);
      continue;
    }
    check(where, `${p.name}：質問の例を出す${p.says ? '。1つめは、その画面のもの' : ''}`, list.length > 0 && (!p.says || list.slice(0, 2).some(q => q.includes(p.says))), list);
    for (const [i, q] of list.entries()) {
      // もとの画面へもどって、つぎの例を押す（前の例がウォッチに足したなどで例が変わっていれば、はじめから開き直す）
      if (i) {
        await page.evaluate(h => (location.hash = h), p.hash);
        await page.waitForSelector(`section.view[data-view="${p.hash.split('/')[0]}"]`);
        if (p.prep || !(await offered()).includes(q)) await openPlace(p);
      }
      const want = answer(q, p);
      const at = `${p.name}「${q.length > 34 ? q.slice(0, 34) + '…' : q}」`;
      if (!want) {
        check(where, `${at}：例の答えの決まりがある（scripts/checks/shared/asks.cjs）`, false, q);
        continue;
      }
      const got = await press(q);
      const now = await shown();
      const said = flat(got.text);
      const missing = want.has.filter(s => !said.includes(flat(s)));
      const more = want.more ? want.more(got.text) : '';
      check(where, `${at}：その名前と、データどおりの数で答える。「見つからない」と言わない`, got.asked === q && !missing.length && !more && !NOTHING.test(got.text) && !got.note, { missing, more, note: got.note, text: got.text.slice(0, 300) });
      if (want.fig) check(where, `${at}：図の行も、データの名前と金額（大きい順）`, JSON.stringify(got.fig.map(flat)) === JSON.stringify(want.fig.map(flat)), { got: got.fig, want: want.fig });
      // 開いた画面：言ったとおりのもの
      const to = want.to;
      const right = to === null ? /^#(?:watch|updates)\//.test(now.hash) : now.hash === to || (to === '#find' && now.hash === '#find');
      check(where, `${at}：答えたものの画面を開く`, right && now.views === 1 && !!now.h1 && !now.lost, { ...now, want: to });
      if (want.fit) {
        const counts = await sectionCounts(page);
        const said = ['now', 'cond', 'when', 'over'].filter(k => counts[k]).map(k => `${FIT[k]} ${counts[k]}件`).join('、');
        check(where, `${at}：答えの組ごとの数は、開いた一覧の見出しの数と同じ`, !!said && got.text.split('\n')[0].endsWith(`とくらべた結果は、${said}です。`), { counts, text: got.text.split('\n')[0] });
      }
      if (want.waits) {
        const n = Number((/いま(\d+)件/.exec(got.text) || [])[1] || 0);
        const row = await page.evaluate(() => document.querySelector('#v-watch').innerText.replace(/\s+/g, ''));
        check(where, `${at}：答えの数は、ウォッチの画面のその待ち受けの数と同じ`, !n || row.includes(`${n}件`), { n });
      }
      const odd = got.links.filter(l => !/^https:\/\//.test(l.url) || !known.has(l.url));
      const twice = got.links.filter((l, k) => got.links.findIndex(o => o.name === l.name) !== k);
      if (got.links.length) check(where, `${at}：出典は、どれもデータにある公式のページで、名前で見分けられる`, !odd.length && !twice.length, { odd, twice });
      // ボタン：ほかの画面から押しても、あるものを開く（画面を動かさなかった答え（want.stays）のほかは、1つめは、答えたときに開いた画面）
      for (const label of got.acts) {
        await page.evaluate(() => (location.hash = 'projects'));
        await page.waitForSelector('section.view[data-view="projects"]');
        await page.locator('.dock .msg.ai').last().locator('.act').filter({ hasText: label }).first().click();
        await page.waitForSelector('section.view:not([data-view="projects"])');
        // 事業と支出先の1件は、データを読んでから見出しが出る
        await page.waitForFunction(() => [...document.querySelectorAll('#main h1')].some(h => h.getClientRects().length && h.textContent.trim()), null, { timeout: 8000 }).catch(() => {});
        const b = await shown();
        check(where, `${at}：ボタン「${label}」は、あるものを開く`, b.views === 1 && !!b.h1 && !b.lost && (want.stays || got.acts.indexOf(label) > 0 || b.hash === now.hash), b);
      }
    }
  }
  check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
  await context.close();
}

/** 窓の大きさを変えて「AIに聞く」を見る確かめの、新しい文脈とページ。saved は、保存しておくもの */
async function askPage(browser, { width, height, scale = 1, saved = {}, hash }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    locale: 'ja-JP',
    reducedMotion: 'reduce',
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: Object.entries(saved).map(([name, v]) => ({ name, value: JSON.stringify(v) })) }] }
  });
  await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  await page.goto(BASE + '#' + hash);
  await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
  await page.waitForLoadState('networkidle');
  await fontsSettled(page);
  const settled = open => page.waitForSelector(open ? '#shell.dock-open' : '#shell:not(.dock-open)', { state: 'attached' });
  /** 答えが k 個より多くなり、答え終わるまで */
  const answered = k => page.waitForFunction(n => document.querySelectorAll('.dock .msg.ai').length > n && !!document.querySelector('.dock .msgs[aria-busy="false"]'), k, { timeout: 15000 });
  const top = width < STEP.words ? '.tabbar button' : '.hdr .btn-ai';
  /** その場で押す。page.click は、押す前に要素を見える所まで送り、上に残るメニューを押すときにもページを動かすので、読んでいる所を見る確かめでは使わない */
  const tap = async sel => {
    const b = await page.locator(sel).first().boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  };
  return { context, page, errors, settled, answered, top, tap };
}

/* ---------- 閉じたら、もとの所へ：どこから開いても、どう閉じても、フォーカスは開いた所にもどり、ページは動いていない ---------- */
async function inPlace(R) {
  const { browser, data } = R;
  const where = 'AIに聞く：もとの所へ';
  console.log(`\n== ${where} ==`);
  const use = data.budget.use.find(u => u.drill && u.id !== 'debt');
  /** 答えが画面を動かさない質問（さがしても何も無いことば） */
  const IDLE = 'ぬぬぬぬぬぬ';
  // 1280px は、となりに開くと、使いみちの図が細い画面の形に変わる幅（図は数こま遅れて描き直し、ページの高さがもう一度変わる）
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [1000, 800],
    [390, 844]
  ]) {
    const { context, page, errors, settled, answered, top, tap } = await askPage(browser, { width, height, hash: `flow/${use.id}` });
    const cover = width < STEP.dock;
    /** 読んでいる所：開くボタンの位置と、スクロールの位置 */
    const place = sel => page.evaluate(s => ({ y: Math.round(scrollY), at: Math.round(document.querySelector(s).getBoundingClientRect().top), on: document.activeElement === document.querySelector(s), hash: location.hash }), sel);
    const same = (a, b) => b.on && Math.abs(a.y - b.y) <= 1 && Math.abs(a.at - b.at) <= 1 && a.hash === b.hash;
    /** かぶさっているあいだ、うしろに触れないか：読み上げの木に、窓の外の押せるものが無い・どこを押しても窓か幕・Tab は中をめぐる */
    const outside = async () => {
      const cdp = await context.newCDPSession(page);
      const { nodes } = await cdp.send('Accessibility.getFullAXTree');
      const live = nodes.filter(n => !n.ignored && ['link', 'button', 'textbox', 'searchbox', 'checkbox', 'combobox'].includes(n.role && n.role.value) && n.backendDOMNodeId);
      const out = [];
      for (const n of live) {
        const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: n.backendDOMNodeId });
        const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function(){return !!(this.closest ? this : this.parentElement).closest("#dock")}', returnByValue: true });
        if (!result.value) out.push(n.name ? n.name.value : n.role.value);
      }
      await cdp.detach();
      const hits = await page.evaluate(() => {
        const bad = new Set();
        for (let x = 4; x < innerWidth; x += innerWidth / 9) for (let y = 4; y < innerHeight; y += innerHeight / 13) {
          const el = document.elementFromPoint(x, y);
          if (el && !el.closest('#dock, .scrim')) bad.add(el.className || el.tagName);
        }
        return [...bad];
      });
      const tabs = [];
      const n = await page.locator('#dock').evaluate(d => d.querySelectorAll('a[href],button,textarea,input').length);
      for (let i = 0; i < n + 2; i++) {
        await page.keyboard.press('Tab');
        if (!(await page.evaluate(() => !!document.activeElement.closest('#dock')))) tabs.push(await page.evaluate(() => document.activeElement.className || document.activeElement.tagName));
      }
      return { read: out.length, first: out.slice(0, 3), hits, tabs };
    };
    const closers = [
      ['閉じるボタン', () => tap('.dock .icon-btn')],
      ['Esc', () => page.locator('#q').focus().then(() => page.keyboard.press('Escape'))],
      ...(cover && width > 440 ? [['幕', () => page.mouse.click(20, height / 2)]] : [])
    ];

    // 上のメニュー（下のメニュー）から。少し読み進めた所で
    await page.mouse.wheel(0, 700);
    await page.waitForFunction(() => scrollY > 400);
    for (const [name, close] of closers) {
      const from = await place(top);
      await tap(top);
      await settled(true);
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'q');
      if (cover && name === 'Esc') {
        const o = await outside();
        check(where, `${width}px：かぶさっているあいだ、うしろの画面には、読み上げでも、ポインターでも、Tab でも届かない`, o.read === 0 && !o.hits.length && !o.tabs.length, o);
      }
      if (!cover && name === 'Esc') check(where, `${width}px：となりに開いているあいだ、本文もメニューも、そのまま使える`, (await page.locator('[inert]').count()) === 0 && (await page.locator('#main a[href]:visible').first().evaluate(a => (a.focus({ preventScroll: true }), document.activeElement === a))), undefined);
      await close();
      await settled(false);
      await rested(page);
      const to = await place(top);
      check(where, `${width}px：メニューの「AIに聞く」から開いて、${name}で閉じると、フォーカスはそのボタンへ。ページは動いていない`, from.y > 400 && same({ ...from, on: true }, to), { from, to });
    }

    // 画面の中の「AIに聞く」から（答えは、いま見ている項目のこと）
    const inside = '#v-flow .mn-acts button:has-text("AIに聞く")';
    await page.locator(inside).evaluate(b => b.setAttribute('data-ck', 'ask'));
    await page.locator(inside).evaluate(b => b.scrollIntoView({ block: 'center' }));
    for (const [name, close] of closers) {
      const n = await page.locator('.dock .msg.ai').count();
      const from = await place('[data-ck="ask"]');
      await page.locator(inside).focus();
      await page.keyboard.press('Enter');
      await settled(true);
      await answered(n);
      const said = await page.locator('.dock .msg.ai .bub').last().innerText();
      await rested(page);
      const open = await place('[data-ck="ask"]');
      if (!cover) check(where, `${width}px：画面の中の「AIに聞く」からとなりに開いても、押したボタンは、画面の同じ高さに残る`, Math.abs(open.at - from.at) <= 1, { from, open });
      await close();
      await settled(false);
      await rested(page);
      const to = await place('[data-ck="ask"]');
      check(where, `${width}px：画面の中の「AIに聞く」から開いて、${name}で閉じても、同じ`, said.includes(use.long || use.name) && same(from, to), { from, to, said: said.slice(0, 80) });
    }

    // ホームの欄から（答えが画面を動かさない質問）
    await page.evaluate(() => (location.hash = 'home'));
    await page.waitForSelector('#homeAsk');
    await page.waitForLoadState('networkidle');
    for (const [name, close] of closers) {
      const n = await page.locator('.dock .msg.ai').count();
      await page.locator('#homeAsk').click();
      const from = await place('#homeAsk');
      await page.keyboard.type(IDLE);
      await page.keyboard.press('Enter');
      await settled(true);
      await answered(n);
      await rested(page);
      await close();
      await settled(false);
      await rested(page);
      const to = await place('#homeAsk');
      check(where, `${width}px：ホームの欄から聞いて、${name}で閉じると、フォーカスはその欄へ。ページは動いていない`, same(from, to), { from, to });
    }

    // 答えが画面を動かしたあとの「戻る」：聞いた所へもどる。かぶさっていれば閉じて、もどった画面を見せる。質問と答えは残る
    {
      await page.evaluate(() => scrollTo(0, 300));
      await tap(top);
      await settled(true);
      // となりに開くと本文がせまくなり、読んでいた所が同じ高さに残るように、位置の数だけが変わる。開いたあとの位置とくらべる
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const from = await page.evaluate(() => ({ y: Math.round(scrollY), hash: location.hash }));
      const n = await page.locator('.dock .msg.ai').count();
      await page.locator('.dock .sugg button').filter({ hasText: '国の借金' }).click();
      await answered(n);
      const moved = await page.evaluate(() => location.hash);
      const still = await page.locator('#shell.dock-open').count();
      await page.goBack();
      await page.waitForSelector('section.view[data-view="home"]', { state: 'attached' });
      if (cover) await settled(false);
      const at = () => page.evaluate(() => ({ y: Math.round(scrollY), hash: location.hash, open: !!document.querySelector('#shell.dock-open'), focus: document.activeElement === document.body ? 'body' : document.activeElement.id || document.activeElement.className || document.activeElement.tagName }));
      await page.waitForFunction(y => Math.abs(scrollY - y) <= 1, from.y, { timeout: 5000 }).catch(() => undefined);
      const back = await at();
      check(
        where,
        `${width}px：答えが画面を動かしたあと、ブラウザーの「戻る」で、聞いた画面の聞いた所へ${cover ? '。かぶさっていた「AIに聞く」は閉じる' : '。「AIに聞く」は、となりに開いたまま'}`,
        still === 1 && moved === '#flow/debt' && back.hash === from.hash && Math.abs(back.y - from.y) <= 1 && back.open === !cover && back.focus !== 'body',
        { from, moved, still, back }
      );
      if (cover) {
        await tap(top);
        await settled(true);
      }
      check(where, `${width}px：「戻る」のあとも、質問と答えは残っている`, (await page.locator('.dock .msg.ai').count()) === n + 1, undefined);
    }
    check(where, `${width}px：コンソールにエラーや警告がない`, errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 答えの下のボタンで画面を開いたとき：かぶさっていた「AIに聞く」は閉じて、フォーカスは、開いた所へ（制度や待ち受けなら、その行。画面なら、見出し）。
  // 開いたボタンへもどるのは、Esc・「とじる」・幕で閉じたとき（上のとおり）。となりに並ぶ幅では、閉じないので、フォーカスは押したボタンのまま。
  // 答えが自分で画面を動かしたときは、どの幅でも、フォーカスは打った欄のまま（続けて聞ける）
  for (const [width, height] of [
    [390, 844],
    [1000, 800],
    [1440, 900]
  ]) {
    const { context, page, errors, settled, answered, top } = await askPage(browser, { width, height, hash: 'about' });
    const cover = width < STEP.dock;
    const inform = data.programs.find(p => p.id === 'jidou') || data.programs[0];
    // 申請の準備を見ているときに、ほかの制度の申請を聞く：同じ画面のまま、中身が替わる
    const next = data.programs.find(p => p.id === 'kunren');
    for (const [q, label, want] of [
      [`${inform.name}の条件は？`, 'この制度を開く', { hash: `#find/${inform.id}`, row: `prog-${inform.id}`, words: inform.name }],
      ['防衛費は？', '防衛', { hash: '#flow/defense', row: '', words: '防衛' }],
      ['研究の補助金が出たら教えて', '待ち受けを見る', { hash: '#watch', row: 'ws-', words: '研究の補助金' }],
      next && [`${next.name}の必要書類は？`, '申請の準備を開く', { from: `apply/${inform.id}`, hash: `#apply/${next.id}`, row: '', words: next.name, head: 'H2' }]
    ].filter(Boolean)) {
      if (want.from) {
        await page.evaluate(h => (location.hash = h), want.from);
        await page.waitForSelector('#ap-name');
      }
      if (!(await page.locator('#shell.dock-open').count())) await page.click(top);
      await settled(true);
      const n = await page.locator('.dock .msg.ai').count();
      await page.fill('#q', q);
      await page.keyboard.press('Enter');
      await answered(n);
      await page.waitForFunction(h => location.hash === h, want.hash, { timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(250);
      const typing = await page.evaluate(() => ({ hash: location.hash, focus: document.activeElement.id || document.activeElement.tagName, shown: [...document.querySelectorAll('.w-hi')].map(e => e.id) }));
      check(where, `${width}px：「${q}」の答えが画面を動かしても、フォーカスは打った欄のまま`, typing.hash === want.hash && typing.focus === 'q', typing);
      await page.locator('.dock .msg.ai').last().locator('.act', { hasText: label }).first().focus();
      await page.keyboard.press('Enter');
      if (cover) await settled(false);
      const at = () =>
        page.evaluate(() => {
          const a = document.activeElement;
          const r = a.getBoundingClientRect();
          const row = a.closest('[id^="prog-"], [id^="ws-"]');
          return { hash: location.hash, tag: a.tagName, row: row ? row.id : '', main: !!a.closest('#main'), dock: !!a.closest('.dock'), name: (a.getAttribute('aria-label') || a.textContent).trim().slice(0, 60), seen: r.bottom > 0 && r.top < innerHeight };
        });
      if (cover) await page.waitForFunction(() => !!document.activeElement.closest('#main h1, #ap-name, #main button, #main a, #main summary, #main .ws'), null, { timeout: 5000 }).catch(() => undefined);
      const a = await at();
      if (cover) {
        check(where, `${width}px：「${q}」の答えの「…${label}…」で開くと、フォーカスは、開いた${want.row ? '行' : 'ページの見出し'}へ`, a.hash === want.hash && a.main && a.seen && a.name.includes(want.words) && (want.row ? a.row.startsWith(want.row) : a.tag === (want.head || 'H1')), a);
        await page.keyboard.press('Tab');
        check(where, `${width}px：そこから Tab で、本文の先へ進む`, (await at()).main, await at());
      } else check(where, `${width}px：となりに並んでいるときは、「…${label}…」を押しても、フォーカスは「AIに聞く」の中のまま`, a.dock && a.hash === want.hash, a);
    }
    check(where, `${width}px（ボタンで開く）：コンソールにエラーや警告がない`, errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 窓の幅を変えて、となり⇔かぶせる を行き来しても、打ったことば・カーソル・読んでいた答えの所が、そのまま
  {
    const { context, page, settled, answered, top, tap } = await askPage(browser, { width: 1280, height: 800, hash: 'about' });
    await tap(top);
    await settled(true);
    for (const q of ['いちばん大きい支出は？', '税収はどこから来ている？', '国の借金の返済にいくら使っている？']) {
      const n = await page.locator('.dock .msg.ai').count();
      await page.fill('#q', q);
      await page.keyboard.press('Enter');
      await answered(n);
    }
    const TYPED = '防衛費は、去年とくらべて';
    await page.fill('#q', TYPED);
    await page.evaluate(() => {
      document.getElementById('q').setSelectionRange(3, 5);
      const m = document.querySelector('.dock .msgs');
      m.scrollTop = Math.round(m.scrollHeight * 0.35);
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    /** 欄のいちばん上に見えている答え（番号と、欄の上からの位置） */
    const state = () =>
      page.evaluate(() => {
        const m = document.querySelector('.dock .msgs');
        const t = document.getElementById('q');
        const b = m.getBoundingClientRect();
        const seen = [...m.querySelectorAll('.msg')].findIndex(x => x.getBoundingClientRect().bottom > b.top + 1);
        return { words: t.value, sel: [t.selectionStart, t.selectionEnd], focus: document.activeElement.id, seen, role: document.getElementById('dock').getAttribute('role'), end: m.scrollTop + m.clientHeight >= m.scrollHeight - 1 };
      });
    const s0 = await state();
    for (const [w, role] of [
      [under(STEP.dock), 'dialog'],
      [STEP.dock, 'complementary'],
      [under(STEP.sheet), 'dialog'],
      [1280, 'complementary']
    ]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.waitForFunction(r => document.getElementById('dock').getAttribute('role') === r, role);
      const s = await state();
      check(where, `窓の幅を ${w}px に変えても、打ったことば・カーソル・読んでいた答えが、そのまま`, s.words === TYPED && s.sel.join() === '3,5' && s.focus === 'q' && s.seen === s0.seen && !s.end && !s0.end, { s0, s });
    }
    await context.close();
  }
}

/* ---------- 小さい窓・電話のキーボードが出ているとき・200%に拡大したとき ---------- */
async function small(R) {
  const { browser } = R;
  const where = 'AIに聞く：小さい窓と拡大';
  console.log(`\n== ${where} ==`);
  for (const [name, width, height, scale] of [
    ['小さい電話', 320, 568, 2],
    ['電話でキーボードが出ている', 390, 430, 3],
    ['1440×900 の窓を200%に拡大', 720, 450, 2]
  ]) {
    const at = `${name}（${width}×${height}）`;
    const { context, page, errors, settled, answered, top } = await askPage(browser, { width, height, scale, hash: 'home', saved: { 'yukue.profile': SAVED.biz } });
    await page.click(top);
    await settled(true);
    /** 欄と送信が、窓の中にあって、いちばん上にあるか。部品どうしが重ならないか。字が切れていないか */
    const look = () =>
      page.evaluate(() => {
        const dock = document.getElementById('dock');
        const box = el => el.getBoundingClientRect();
        const inWin = el => {
          const r = box(el);
          const mid = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return r.width > 0 && r.top >= -0.5 && r.left >= -0.5 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5 && !!mid && (el === mid || el.contains(mid));
        };
        const parts = [...dock.children].filter(e => e.getClientRects().length && !e.classList.contains('sr'));
        const clash = parts.flatMap((a, i) => (i && box(a).top < box(parts[i - 1]).bottom - 0.5 ? [`${parts[i - 1].className}/${a.className}`] : []));
        // 字のある要素のうち、入れ物の横の端・自分の枠からはみ出して、切れているもの（横に流れる質問の例は、流せば読める）
        const cut = [];
        const walk = document.createTreeWalker(dock, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          const el = t.parentElement;
          if (!t.data.trim() || !el.getClientRects().length || el.closest('.sr, .sugg, textarea')) continue;
          const g = document.createRange();
          g.selectNodeContents(t);
          for (const r of g.getClientRects()) if (r.left < box(dock).left - 0.5 || r.right > box(dock).right + 0.5) cut.push(t.data.slice(0, 20));
          if (getComputedStyle(el).overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) cut.push(t.data.slice(0, 20));
        }
        const m = dock.querySelector('.msgs');
        const last = [...m.querySelectorAll('.msg.ai')].pop();
        return {
          field: inWin(document.getElementById('q')), send: inWin(dock.querySelector('.send')), close: inWin(dock.querySelector('.icon-btn')),
          clash, cut: [...new Set(cut)], room: Math.round(m.clientHeight), foot: Math.round(box(parts[parts.length - 1]).bottom), win: innerHeight,
          font: Math.min(...[...dock.querySelectorAll('p,span,button,a,textarea')].filter(e => e.getClientRects().length).map(e => parseFloat(getComputedStyle(e).fontSize))), last: Math.round(box(last).height),
          over: document.documentElement.scrollWidth - innerWidth
        };
      });
    const fine = s => s.field && s.send && s.close && !s.clash.length && !s.cut.length && s.over <= 0 && s.foot <= s.win + 0.5 && s.font >= 15;
    // 打つ前の欄の例（placeholder）も、1行に収まる（折れると、2行目が欄の下で切れる）
    const hint = await page.locator('#q').evaluate(t => {
      const c = document.createElement('canvas').getContext('2d');
      const css = getComputedStyle(t);
      c.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
      return { words: Math.ceil(c.measureText(t.placeholder).width), room: t.clientWidth };
    });
    check(where, `${at}：欄の中の例が、1行に収まる`, hint.words > 0 && hint.words <= hint.room, hint);
    const s0 = await look();
    check(where, `${at}：開くと、欄と「送信」が見えていて押せる。重ならず、字が切れない`, fine(s0), s0);
    for (const [q, what] of [
      ['税収はどこから来ている？', '図と出典のある答え'],
      ['私に合う制度は？', '長い答え']
    ]) {
      const n = await page.locator('.dock .msg.ai').count();
      await page.fill('#q', q);
      await page.click('.dock .send');
      await answered(n);
      const more = page.locator('.dock .msg.ai').last().locator('.ch-more');
      if (await more.count()) await more.click();
      const s = await look();
      check(where, `${at}：${what}のあとも、欄と「送信」が見えている。重ならず、字が切れない`, fine(s), s);
      // いちばん新しい答えは、上から下まで、送って読める（1行が、まるごと欄に入る）
      const read = await page.evaluate(() => {
        const m = document.querySelector('.dock .msgs');
        const last = [...m.querySelectorAll('.msg.ai')].pop();
        const b = m.getBoundingClientRect();
        const lost = [];
        const g = document.createRange();
        for (const el of last.querySelectorAll('.bub, .act, .fig-t, .hb, .ch-chip-n, .ch-by-l')) {
          g.selectNodeContents(el);
          for (const at of ['first', 'last']) {
            const rects = () => [...g.getClientRects()].filter(r => r.width > 1);
            const r0 = at === 'first' ? rects()[0] : rects().pop();
            m.scrollTop += r0.top - b.top - (m.clientHeight - r0.height) / 2;
            const r = at === 'first' ? rects()[0] : rects().pop();
            if (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5) lost.push(`${el.className}：${at}`);
          }
        }
        return { lost, room: m.clientHeight };
      });
      check(where, `${at}：${what}は、上から下まで送って読める（読む所は 80px 以上）`, !read.lost.length && read.room >= 80, read);
    }
    // 長く打っても、欄と送信が残る
    await page.fill('#q', '小さなパン屋を始めて2年になります。'.repeat(8));
    const s2 = await look();
    check(where, `${at}：長く打っても、欄と「送信」が見えている。重ならない`, fine(s2) && s2.room >= 48, s2);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `panel-small-${width}x${height}.png`) });
    check(where, `${at}：コンソールにエラーや警告がない`, errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

/* ---------- とても低い窓（400%に拡大・横にした電話）：窓ごと動き、聞いたら答えのはじめが見える ---------- */
async function low(R) {
  const { browser, data } = R;
  const where = 'AIに聞く：とても低い窓';
  console.log(`\n== ${where} ==`);
  const matters = data.matters ? data.matters.items : [];
  const longest = matters.reduce((a, m) => (a && a.title.length >= m.title.length ? a : m), null);
  for (const [name, width, height, scale] of [
    ['1280×1024 の窓を400%に拡大', 320, 256, 4],
    ['横にした小さい電話', 667, 375, 2],
    ['横にした電話', 844, 390, 3],
    ['1280×720 の窓を200%に拡大', 640, 360, 2],
    ['横に並べて開く、ひらたい窓', 1280, 400, 1]
  ]) {
    const at = `${name}（${width}×${height}）`;
    const { context, page, errors, settled, answered, top } = await askPage(browser, { width, height, scale, hash: 'home', saved: { 'yukue.profile': SAVED.biz } });
    await page.click(top);
    await settled(true);
    await page.waitForFunction(() => document.activeElement.id === 'q');
    /** 窓に見えているもの。答えは、はじめの2行の上の端と下の端（だれが答えたかの印は、その上） */
    const look = () =>
      page.evaluate(() => {
        const dock = document.getElementById('dock');
        const box = el => el.getBoundingClientRect();
        const seen = el => {
          const r = box(el);
          const mid = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return r.width > 0 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5 && !!mid && (el === mid || el.contains(mid));
        };
        const g = document.createRange();
        const walk = document.createTreeWalker([...dock.querySelectorAll('.msg.ai .bub')].pop(), NodeFilter.SHOW_TEXT);
        const [tops, ends] = [[], []];
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          g.selectNodeContents(t);
          for (const r of g.getClientRects()) {
            if (r.width < 2) continue;
            if (!tops.length || r.top > tops[tops.length - 1] + 8) tops.push(r.top), ends.push(r.bottom);
          }
        }
        const parts = [...dock.children].filter(e => e.getClientRects().length && !e.classList.contains('sr'));
        return {
          first: [Math.round(tops[0]), Math.round(ends[Math.min(1, ends.length - 1)])], from: Math.round(box(dock).top), win: innerHeight, scroll: Math.round(dock.scrollTop), end: Math.round(dock.scrollHeight - dock.clientHeight),
          field: seen(document.getElementById('q')), send: seen(dock.querySelector('.send')), close: seen(dock.querySelector('.icon-btn')), place: seen(dock.querySelector('.ctx')),
          // 中に、べつに縦に動く所を作らない（打つ欄は、長く打ったときだけ）
          inner: [...dock.querySelectorAll('*')].filter(e => e.id !== 'q' && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).map(e => e.className),
          clash: parts.flatMap((a, i) => (i && box(a).top < box(parts[i - 1]).bottom - 0.5 ? [`${parts[i - 1].className}/${a.className}`] : [])),
          side: Math.max(dock.scrollWidth - dock.clientWidth, document.documentElement.scrollWidth - innerWidth), focus: document.activeElement.id
        };
      });
    const s0 = await look();
    check(where, `${at}：開くと、欄と「送信」が見えていて、欄にフォーカスがある。重ならず、横にはみ出さない`, s0.field && s0.send && s0.focus === 'q' && !s0.clash.length && !s0.inner.length && s0.side <= 0, s0);
    await page.evaluate(() => (document.getElementById('dock').scrollTop = 0));
    const s1 = await look();
    check(where, `${at}：上へ送ると、題・「とじる」・いま見ている画面がある`, s1.close && s1.place, s1);
    for (const [q, what] of [
      ['防衛費は？', '短い質問'],
      ['私に合う制度は？', '長い答え'],
      longest && [`「${longest.title}」は、その後どうなった？`, `${longest.title.length}字の題を引いた質問`],
      ['仕事を辞めたら、もらえるお金は？', '画面を動かさない答え']
    ].filter(Boolean)) {
      const n = await page.locator('.dock .msg.ai').count();
      // うしろの画面を途中まで読んでいても、同じ（横に並べて開く列は、窓についてくる）
      await page.evaluate(() => scrollTo(0, 900));
      await page.fill('#q', q);
      await page.keyboard.press('Enter');
      await answered(n);
      await page.waitForTimeout(150);
      const s = await look();
      check(where, `${at}：${what}のあと、答えのはじめの2行が、窓の中に見える`, s.first[0] >= s.from && s.first[1] <= s.win, s);
      check(where, `${at}：${what}のあと、題も欄も、答えの上に残らない。重ならず、横にはみ出さない`, !s.close && !s.inner.length && !s.clash.length && s.side <= 0, s);
      // 終わりまで送ると、欄がある（つぎの質問は、そこから。答えのはじめへ、上へもどる）
      await page.evaluate(() => {
        const d = document.getElementById('dock');
        d.scrollTop = d.scrollHeight;
      });
      const e = await look();
      check(where, `${at}：${what}のあと、終わりまで送ると、欄と「送信」がある`, e.field && e.send, e);
    }
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `panel-low-${width}x${height}.png`) });
    check(where, `${at}：コンソールにエラーや警告がない`, errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 答えを読んでいる途中で電話を横にしても、読んでいた行が、窓のいちばん上のまま。縦にもどしても、もとの行
  const { context, page, settled, answered, top } = await askPage(browser, { width: 390, height: 844, scale: 2, hash: 'about', saved: { 'yukue.profile': SAVED.biz } });
  await page.click(top);
  await settled(true);
  for (const q of ['私に合う制度は？', 'きょうの動きをまとめて教えて']) {
    const n = await page.locator('.dock .msg.ai').count();
    await page.fill('#q', q);
    await page.keyboard.press('Enter');
    await answered(n);
  }
  /** 動く所のいちばん上に見えている行の番号 */
  const line = () =>
    page.evaluate(() => {
      const m = document.querySelector('.dock .msgs');
      const b = (getComputedStyle(m).overflowY === 'visible' ? m.parentElement : m).getBoundingClientRect();
      const all = [...m.querySelectorAll('.bub-l, .msg.user')];
      const i = all.findIndex(x => x.getBoundingClientRect().bottom > b.top + 2);
      return { i, of: all.length, words: all[i] ? all[i].textContent.slice(0, 20) : '' };
    });
  await page.evaluate(() => {
    const m = document.querySelector('.dock .msgs');
    const all = [...m.querySelectorAll('.bub-l')];
    m.scrollTop += all[Math.round(all.length * 0.6)].getBoundingClientRect().top - m.getBoundingClientRect().top;
  });
  await page.waitForTimeout(100);
  const l0 = await line();
  for (const [w, h, to] of [
    [844, 390, '横にする'],
    [390, 844, '縦にもどす']
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    const l = await line();
    check(where, `答えを読んでいる途中で電話を${to}：読んでいた行のまま`, l0.i > 3 && l.i === l0.i, { l0, l });
  }
  await context.close();
}

/* ---------- 打ったことばは、消えない：閉じて開いても、画面が変わっても、データがあとから届いても ---------- */
async function typed(R) {
  const { browser } = R;
  const where = 'AIに聞く：打ったことば';
  console.log(`\n== ${where} ==`);
  const WORDS = '来年の予算は、いつ決まりますか';
  for (const [width, height] of [
    [1440, 900],
    [390, 844]
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ja-JP', reducedMotion: 'reduce' });
    // 起動のあとに届くファイル（案件・補助金・まとめ・収集の記録）を、合図するまで止めておく
    let release;
    const held = new Promise(r => (release = r));
    const waiting = [];
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (/\/data\/(?:matters|briefing|programs\/jgrants|runs\/)/.test(url)) {
        waiting.push(url);
        await held;
      }
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    const top = width < STEP.words ? '.tabbar button' : '.hdr .btn-ai';
    const state = sel => page.evaluate(s => ({ v: document.querySelector(s).value, on: document.activeElement === document.querySelector(s), sel: document.querySelector(s).selectionStart }), sel);
    // ホームの欄と「AIに聞く」の欄に打つ → 止めておいたファイルが届く
    await page.locator('#homeAsk').click();
    await page.keyboard.type(WORDS);
    await page.click(top);
    await page.waitForSelector('#shell.dock-open');
    await page.waitForFunction(() => document.activeElement.id === 'q');
    await page.keyboard.type(WORDS);
    await page.evaluate(() => document.getElementById('q').setSelectionRange(4, 4));
    check(where, `${width}px（確かめの前提）：あとから届くファイルを、止めてある`, waiting.length >= 2, waiting);
    release();
    await page.waitForLoadState('networkidle');
    const late = await state('#q');
    check(where, `${width}px：打っているあいだにデータが届いても、ことばも、フォーカスも、カーソルも、そのまま`, late.v === WORDS && late.on && late.sel === 4, late);
    check(where, `${width}px：ホームの欄に打ったことばも、そのまま`, (await state('#homeAsk')).v === WORDS, await state('#homeAsk'));
    // 閉じて、開く
    await page.keyboard.press('Escape');
    await page.waitForSelector('#shell:not(.dock-open)');
    check(where, `${width}px：閉じても、ホームの欄のことばは、そのまま`, (await state('#homeAsk')).v === WORDS, undefined);
    await page.click(top);
    await page.waitForSelector('#shell.dock-open');
    check(where, `${width}px：閉じて、もう一度開いても、打ったことばがある`, (await page.inputValue('#q')) === WORDS, await page.inputValue('#q'));
    // ほかの画面へ行く（かぶさる幅では、閉じてから）
    if (width < STEP.dock) await page.click('.dock .icon-btn');
    for (const view of ['updates', 'about']) {
      await page.locator(`a[href="#${view}"]`).evaluateAll(as => as.find(a => a.getClientRects().length || true).click());
      await page.waitForSelector(`section.view[data-view="${view}"]`);
    }
    if (width < STEP.dock) await page.click(top);
    await page.waitForSelector('#shell.dock-open');
    check(where, `${width}px：画面が変わっても、打ったことばがある`, (await page.inputValue('#q')) === WORDS, await page.inputValue('#q'));
    // 質問の例を押しても、答えのあと、打ったことばは残る
    const n = await page.locator('.dock .msg.ai').count();
    await page.locator('.dock .sugg button').first().click();
    await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && !!document.querySelector('.dock .msgs[aria-busy="false"]'), n);
    check(where, `${width}px：質問の例を押して答えが出ても、打ったことばは残る`, (await page.inputValue('#q')) === WORDS, await page.inputValue('#q'));
    await context.close();
  }
}

module.exports = { walk, walkNames, made, calls, cutoffs, late, panel, examples, inPlace, small, low, typed };

/*
 * 部分「chat」：AIに聞く（サーバーの場所を入れずにビルドした画面の「かんたん応答」）。
 */
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { STEP, under } = require('../lib/steps.cjs');
const { BASE, SHOTS, SIZES, SCHEMES, JARGON, check, skip, daysUntil, fontsSettled } = require('../lib/kit.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { NOW_WORDS, openCalls } = require('./shared/calls.cjs');
const { cutoffCase, openCutoff } = require('./shared/cutoffs.cjs');
const { lateMatterOf, lateWatch, openLate } = require('./shared/late.cjs');
const { openMade } = require('./shared/made.cjs');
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
  // 「戻る」で、もとの画面（ホーム）へ。「進む」で、同じ使いみちのページへ
  await page.goBack();
  await page.waitForSelector('section.view[data-view="home"]', { state: 'attached' });
  check(where, 'チャット：「戻る」で、もとの画面へ', (await page.evaluate(() => location.hash)) === '#home', await page.evaluate(() => location.hash));
  await page.goForward();
  await page.waitForSelector('section.view[data-view="flow"]', { state: 'attached' });
  check(where, 'チャット：「進む」で、同じ使いみちのページへ', (await page.evaluate(() => location.hash)) === debtHash && (!debt || (await pageOf()).cur === debt.name), await page.evaluate(() => location.hash));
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
    const dated = lead.includes('集めた中で') ? !!bday && lead.includes(forms.dayText(bday, today)) : /1週間に発表された|最近の動き|いちばん新しいまとめ/.test(lead);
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

/** チャットでウォッチに足すとき、名前が似ているだけの案件を足さない（実データの題で。案件を1つウォッチしている所から聞く） */
async function walkNames(v) {
  const { where, data, isOverlay, go, count, openDock, closeDock, caseOf } = v;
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
    const dockMark = page.locator('.dock .ctx b a.up-ai');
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
      await go('updates/' + encodeURIComponent(id));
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
  const { u, runs } = cutoffCase(R);
  for (const run of runs.filter(x => x.size.width >= STEP.dock)) {
    const { day } = run;
    const { where, page, next, passed, md, dlOn, nextText, watchIt, done } = await openCutoff(R, run);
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
    const head = `公募は${dlOn(u.deadline, day)}まで（あと${daysUntil(day, u.deadline)}日）です。`;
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
    check(where, 'かんたん応答：ウォッチの案件の「その後どうなった？」も、公募の締切のあとに手順の期限のこと', after.includes(`「${u.title}」の公募は${dlOn(u.deadline, day)}まで（あと${daysUntil(day, u.deadline)}日）です。${cutSentence}`), after);
    const list = await askNow('いま何をウォッチしている？');
    const listRow = `${u.title}（公募中・${dlOn(u.deadline, day)}まで・${passed ? '依頼済みの人だけ' : nextText(next)}）`;
    check(where, `かんたん応答：ウォッチの一覧の行も「${listRow}」`, list.includes(listRow), list);
    await done();
  }
}

// 「AIに聞く」（かんたん応答）と「このサイトについて」も、ファイルの今を読んでから答える。
// 案件・まとめ・受付中の補助金を待っているあいだは「読み込んでいます」、読めなければ「読み込めませんでした」と、答えの下に、そのファイルだけを読み直すボタン。
// 0件・「変化はありません」・「まだウォッチしていません」・規則で作ったまとめ、とは言わない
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
      `チャット「${watchQ}」：案件を0件と言わず、保存した題で並べ、「変化はありません」とは言わない（${mode}）`,
      sum.text.includes('いまウォッチしているのは、案件1件、') &&
        sum.text.includes(`・${lateMatter.title}（${mode === 'waiting' ? '中身を読み込んでいます…' : '中身を読み込めませんでした'}）`) &&
        !sum.text.includes('変化はありません') &&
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
      `チャット：まとめを聞かれたら、まとめのファイルが${mode === 'waiting' ? 'まだ届いていない' : '読めなかった'}と先に言う（${mode}）`,
      brief.text.startsWith(mode === 'waiting' ? '動きのまとめは、まだ読み込んでいるところです' : '動きのまとめを読み込めませんでした') && (mode === 'waiting' || brief.buttons.includes('動きのまとめをもう一度読み込む')),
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
  const { browser } = R;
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
    [390, 844, 260],
    [844, 390, 80]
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
    check(where, '質問が欄のいちばん上に来て（収まれば、いちばん下まで）、答えのはじめの行が見える', (Math.abs(two.q) <= 24 || two.top >= two.max - 1) && two.first.t >= -1 && (two.first.b <= 1 || two.h < 120), two);
    // 上へ戻して読んでいるあいだは、つぎの答えを待つまで動かさない
    if (two.max > 200) {
      await page.evaluate(() => (document.querySelector('.dock .msgs').scrollTop = 0));
      await page.waitForTimeout(200);
      check(where, '上へ戻して読んでいるあいだは、動かさない', (await pane()).top === 0, await pane());
    }
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `panel-answer-${width}x${height}.png`) });
    await context.close();
  }
}

module.exports = { walk, walkNames, made, calls, cutoffs, late, panel };

/*
 * 部分「apply」：申請の準備。
 */
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { check, skip, progRules } = require('../lib/kit.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');
/** 申請の準備の4つの段階（対象の確認 → そろえるもの → 下書き → 提出）と、マイページに残る記録 */
async function walk(v) {
  const { where, data, today, go, noOverflow, text, count, shot, caseOf } = v;
  // 事業者の設定がある所から（「例でためす：創業2年の個人事業主」を押したあとと同じ）。すべての制度の一覧から始める
  let page = await v.open({ 'yukue.profile': SAVED.biz });
  v.onPage(p => (page = p));
  await go('find');
  await page.click('#v-find .seg button:has-text("すべての制度")');
  const { isOverP, isCutPastP } = progRules(today);
  // データの日に受付中で下書きのある制度が無ければ、作った制度で見る（すべての制度の一覧を開いた、作った場合の文脈で）
  const applyC = await caseOf(
    '申請の準備の4つの段階',
    data.programs.find(p => p.apply && p.apply.draft && !isOverP(p)),
    () => cases.openDraftProgram(data, today),
    `${today} に受付中で下書きのある制度が、データに無い`,
    '#find',
    () => page.click('#v-find .seg button:has-text("すべての制度")')
  );
  const target = applyC.item;
  if (target) {
    await page.locator(`[id="prog-${target.id}"] button:has-text("申請の準備をする")`).click();
    await page.waitForSelector('section.view[data-view="apply"]');
    const stepNow = () => page.locator('#v-apply .life [aria-current="step"]').innerText();
    const status = () => text('#v-apply .apply-card [role="status"]');
    check(where, '申請の準備：制度の名前', (await text('#v-apply .vt')) === target.name, undefined);
    check(where, '申請の準備：1 対象の確認', (await stepNow()) === '対象の確認' && (await text('#v-apply .apply-card h2')) === '対象になりそうか', await stepNow());
    check(where, '申請の準備：判定の段階と理由', (await count('#v-apply .apply-card .fd-lv')) === 1 && (await count('#v-apply .apply-card .fd-ticks li')) >= 1, undefined);
    // 対象外の見込みのときは、たしかめることを出さない（判定の結果に合わせる）
    const wantConfirm = (await count('#v-apply .apply-card .fd-lv.no')) ? 0 : new Set(target.confirm || []).size;
    check(where, '申請の準備：ご自身で確かめること', (await count('#v-apply .apply-card .fd-crit li')) === wantConfirm, await count('#v-apply .apply-card .fd-crit li'));
    if ((target.criteria || []).length) {
      const crit = page.locator('#v-apply .apply-card button:has-text("くわしい条件")');
      await crit.click();
      check(
        where,
        '申請の準備：公式ページに書かれている条件と、確かめた日',
        (await crit.getAttribute('aria-expanded')) === 'true' && (await count('#v-apply .apply-card .fd-pane ul li')) === target.criteria.length && (await count('#v-apply .apply-card .fd-pane .fd-checked')) === (target.checkedAt ? 1 : 0),
        await count('#v-apply .apply-card .fd-pane ul li')
      );
    } else skip(where, '申請の準備：公式ページに書かれている条件と、確かめた日', `制度（${target.id}）に、公式ページに書かれている条件が無い`);
    await noOverflow('apply（対象の確認）');
    await shot('apply-check');
    await page.click('#v-apply .apply-card button:has-text("次へ：そろえるもの")');
    check(where, '申請の準備：2 そろえるもの', (await stepNow()) === 'そろえるもの' && (await count('#v-apply .needs li')) === target.apply.needs.length, await stepNow());
    check(where, '段階を切り替えたら、いまの段階にフォーカスを移す', await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-current') === 'step'), undefined);
    const got0 = await text('#v-apply .fd-cnt .big-n');
    await page.locator('#v-apply .needs input').first().check();
    const got1 = await text('#v-apply .fd-cnt .big-n');
    check(where, 'そろえるもの：そろった数', got0.startsWith('0') && got1.startsWith('1') && got1.replace(/\s+/g, '').endsWith(`/${target.apply.needs.length}そろった`), { got0, got1 });
    await page.click('#v-apply .apply-card button:has-text("次へ：下書き")');
    check(where, '申請の準備：3 下書き', (await stepNow()) === '下書き' && (await text('#v-apply .apply-card h2')) === '下書きをつくる', await stepNow());
    check(where, '下書き：ご自身の申請の手助けで、提出はご本人だと書く', (await text('#v-apply .apply-card .fd-law')).includes('提出は、ご本人が行います') && (await page.locator('#v-apply .apply-card .fd-law a').getAttribute('href')) === '#about/about-apply', undefined);
    check(where, '下書き：AIに頼むボタンは、サーバーがあるときだけ（送るものも、そのときだけ書く）', (await count('#v-apply button:has-text("AIに下書きを頼む")')) === (await count('#v-apply .fd-send')), await count('#v-apply .fd-send'));
    await page.click('#v-apply .apply-card button:has-text("ひな形で下書きを作る")');
    check(where, '下書き：答えがないと作らない', (await status()) === '2つの質問に答えてから押してください。' && (await count('#v-apply textarea[id^="ad-"]')) === 0, await status());
    await page.fill('#aq1', '自家焙煎のコーヒー豆を、店頭とオンラインで販売しています。');
    await page.fill('#aq2', 'オンラインショップを作り直して、定期便を案内するチラシを配りたい。');
    await page.click('#v-apply .apply-card button:has-text("ひな形で下書きを作る")');
    const parts = target.apply.draft.parts;
    check(where, '下書き：項目ごとのひな形ができる', (await count('#v-apply textarea[id^="ad-"]')) === parts.length, await count('#v-apply textarea[id^="ad-"]'));
    const values = () => page.locator('#v-apply textarea[id^="ad-"]').evaluateAll(ts => ts.map(t => ({ id: t.id, v: t.value })));
    const holes = list => list.reduce((n, x) => n + (x.v.match(/【要記入：[^】\n]*】/g) || []).length, 0);
    const v0 = await values();
    check(where, '下書き：本人の答えと【要記入】が入る', v0.some(x => x.v.includes('自家焙煎のコーヒー豆')) && holes(v0) >= 1, v0[0] && v0[0].v.slice(0, 120));
    check(where, '下書き：できたことを伝える', (await status()).startsWith('ひな形で下書きを作りました。'), await status());
    check(
      where,
      '下書き：【要記入】に色をつけ、残りの数を出す',
      (await count('#v-apply .fd-hl-back mark')) === holes(v0) && (await text('#v-apply p.fd-fill')).replace(/\s+/g, '') === `書き足すところあと${holes(v0)}か所`,
      { marks: await count('#v-apply .fd-hl-back mark'), holes: holes(v0), line: await text('#v-apply p.fd-fill') }
    );
    check(where, '下書き：ボタンが「作り直す」に変わる', (await count('#v-apply button:has-text("ひな形で作り直す")')) === 1, undefined);
    // 書き足すと、残りの数が減る
    const one = v0.find(x => /【要記入：/.test(x.v));
    const filled = one.v.replace(/【要記入：[^】\n]*】/, '店頭とオンライン');
    await page.fill(`#${one.id}`, filled);
    check(where, '下書き：書き足すと、残りの数が減る', (await count('#v-apply .fd-hl-back mark')) === holes(v0) - 1, await count('#v-apply .fd-hl-back mark'));
    // 作り直すときは、もう一度押してもらう
    await page.click('#v-apply .apply-card button:has-text("ひな形で作り直す")');
    check(
      where,
      '下書き：作り直す前に、もう一度たしかめる（まだ置きかえない）',
      (await status()) === 'もう一度押すと、いまの下書きを置きかえます。' && (await page.locator(`#${one.id}`).inputValue()) === filled,
      await status()
    );
    await page.click('#v-apply .apply-card button:has-text("もう一度押すと置きかえます")');
    check(where, '下書き：もう一度押すと、ひな形にもどる', (await page.locator(`#${one.id}`).inputValue()) === one.v && (await count('#v-apply .fd-hl-back mark')) === holes(v0), undefined);
    await noOverflow('apply（下書き）');
    await shot('apply-draft');
    await page.click('#v-apply .apply-card button:has-text("次へ：提出")');
    check(where, '申請の準備：4 提出', (await stepNow()) === '提出' && (await text('#v-apply .apply-card h2')) === '提出する', await stepNow());
    check(where, '提出：書き足すところが残っていると伝える', (await text('#v-apply .apply-card .fd-why')).includes(`${holes(v0)}か所あります`) && (await count('#v-apply .apply-card button:has-text("下書きにもどる")')) === 1, await text('#v-apply .apply-card .fd-why'));
    // 窓口を開くボタンは、先に済ませる手順の期限を過ぎていれば、依頼した人のために出すが目立たせない（強さの印ではさがさない）
    const extLink = page.locator('#v-apply .apply-card a.btn[target="_blank"]');
    const href = await extLink.getAttribute('href');
    check(where, '提出：公式の窓口へのリンク', href === target.apply.url && href.startsWith('https://'), href);
    const extCls = (await extLink.getAttribute('class')) || '';
    check(where, `提出：窓口を開くボタンは、手順の期限を${isCutPastP(target) ? '過ぎたので目立たせない' : '過ぎていなければ目立たせる'}`, extCls.split(/\s+/).includes(isCutPastP(target) ? 'btn-ghost' : 'btn-solid'), extCls);
    await page.click('#v-apply .apply-card button:has-text("下書きをコピー")');
    await page.waitForTimeout(150);
    const copied = await text('#v-apply .apply-card button:has(svg use[href="#i-copy"]) span');
    check(where, '提出：下書きをコピー', copied === 'コピーしました' || copied === 'コピーできませんでした', copied);
    await page.locator('#adone').check();
    // 提出した日は、文と一覧の日の形（「12月17日（木）」。docs/dates.md）。画面の時計はデータの日
    const doneDay = forms.dayText(today, today);
    check(where, '提出：記録する（その日を、日付の決まりの形で）', (await text('#v-apply .sw small')) === `${doneDay}に提出ずみとして記録しました。`, await text('#v-apply .sw small'));
    const apps = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.apps')));
    check(where, '申請の記録はこのブラウザーに保存する（yukue.apps）', apps && apps[target.id] && apps[target.id].step === 3 && !!apps[target.id].done, apps && apps[target.id]);
    await noOverflow('apply（提出）');
    await shot('apply-submit');
    await page.click('#v-apply .apply-card button:has-text("戻る")');
    check(where, '申請の準備：戻る', (await stepNow()) === '下書き', await stepNow());
    await page.click('#v-apply .life button:has-text("提出")');
    check(where, '申請の準備：上の段階から直接うつれる', (await stepNow()) === '提出', await stepNow());
    await go('me');
    check(where, 'マイページに記録が残る（提出した日は、日付の決まりの形で）', (await text('#me-apps')).includes(`${doneDay}に提出ずみ`), await text('#me-apps'));
    // 読み込み直しても残る
    await page.reload();
    await page.waitForSelector('section.view[data-view="me"]');
    check(where, '読み込み直しても、設定と記録が残る', (await text('#me-apps')).includes(`${doneDay}に提出ずみ`) && (await count('#pf-staff')) === 1, undefined);
  }
  await applyC.done();
}

/** 知らない段階の名前（checks/shared/nothere.cjs）：ふだんの段階を出し、その上に1行 */
async function notHere(R) {
  for (const frame of FRAMES) {
    const { where, progReal, progC, arrive, fromHome, count, done } = await openNotHere(R, frame);
    await fromHome();
    // 申請の準備のある制度（データに無ければ、上で作って足した制度）
    const prog = progReal || progC.item;
    cases.ran(where, '申請の準備：知らない段階の名前', prog, '申請の準備ができる制度が、データに無い', progC && progC.from);
    const r = await arrive(`apply/${prog.id}/zzz`, 'apply');
    check(where, '申請の準備：知らない段階の名前は、ふだんの段階を出し、その上に1行', r.lines === 1 && r.line.startsWith('「zzz」という段階は、申請の準備にありません。') && (await count('#v-apply ol.life')) === 1, r);
    // 行き先のリンクは、画面が id を番地の形にしたもの（作った制度の id の「:」は %3A）。もどして比べる
    check(where, '申請の準備：行き先は「対象の確認」から始める。アドレスは書きかえない', r.ways.length === 1 && r.ways[0][1] === '「対象の確認」から始める' && decodeURIComponent(r.ways[0][0]).startsWith(`#apply/${prog.id}`) && r.hash === `#apply/${prog.id}/zzz`, r);
    const r2 = await arrive(`apply/${prog.id}/needs`, 'apply');
    check(where, '申請の準備：知っている段階には、1行を出さない', r2.lines === 0, r2);
    await done();
  }
}

module.exports = { walk, notHere };

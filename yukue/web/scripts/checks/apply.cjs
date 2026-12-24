/*
 * 部分「apply」：申請の準備。
 */
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { check, skip, progRules } = require('../lib/kit.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');
const { LV_WORD, openAllRows } = require('./shared/programs.cjs');
/** 申請の準備の4つの段階（対象を確かめる → 書類をそろえる → 下書きをつくる → 提出する）と、マイページに残る記録 */
async function walk(v) {
  const { where, data, today, go, noOverflow, text, count, shot, caseOf, hashNow } = v;
  // 事業者の設定がある所から（「例でためす：創業2年の個人事業主」を押したあとと同じ）。すべての制度の一覧から始める
  let page = await v.open({ 'yukue.profile': SAVED.biz });
  v.onPage(p => (page = p));
  const allPrograms = async () => {
    await page.click('#v-find .fd-modes button:has-text("すべての制度")');
    await openAllRows(page);
  };
  await go('find');
  await allPrograms();
  const { isOverP, isCutPastP } = progRules(today);
  // データの日に受付中で下書きのある制度が無ければ、作った制度で見る（すべての制度の一覧を開いた、作った場合の文脈で）
  const applyC = await caseOf(
    '申請の準備の4つの段階',
    data.programs.find(p => p.apply && p.apply.draft && !isOverP(p)),
    () => cases.openDraftProgram(data, today),
    `${today} に受付中で下書きのある制度が、データに無い`,
    '#find',
    allPrograms
  );
  const target = applyC.item;
  if (target) {
    const short = (target.short && target.short.name) || target.name;
    const rowBtn = page.locator(`[id="prog-${target.id}"] .k-act button[data-act]`);
    const rowWord = await rowBtn.textContent();
    check(where, '制度の行のボタン：まだ準備していない制度では「申請の準備をする」か「条件を確かめる」', /^(申請の準備をする|条件を確かめる)/.test(rowWord) && rowWord.endsWith(`：${short}`), rowWord);
    await rowBtn.click();
    await page.waitForSelector('section.view[data-view="apply"]');
    const stepNow = () => page.locator('#v-apply .k-steps [aria-current="step"]').evaluateAll(bs => bs.map(b => b.lastChild.textContent).join('／'));
    /** 段階の見出しを押す。フォーカスがその見出しにあり、見出しが上の帯のすぐ下に見え、アドレスにその段階が書かれるまで待つ */
    const press = async (n, key) => {
      await page.click(`#ap-${key}-b`);
      return page
        .waitForFunction(
          k => {
            const b = document.getElementById(`ap-${k}-b`);
            const r = b.getBoundingClientRect();
            return document.activeElement === b && b.getAttribute('aria-current') === 'step' && r.top >= document.querySelector('.hdr').getBoundingClientRect().bottom - 1 && r.bottom <= innerHeight && decodeURIComponent(location.hash).endsWith(`/${k}`);
          },
          key,
          { timeout: 5000 }
        )
        .then(() => true)
        .catch(() => false);
    };
    await page.waitForFunction(() => document.activeElement.id === 'ap-name', null, { timeout: 5000 }).catch(() => undefined);
    check(where, '申請の準備：画面の名前と、制度の名前（読みはじめは、制度の名前）', (await text('#v-apply h1')) === '申請の準備' && (await text('#ap-name')) === target.name && (await page.evaluate(() => document.activeElement.id)) === 'ap-name', await page.evaluate(() => document.activeElement.outerHTML.slice(0, 100)));
    const heads = await page.locator('#v-apply .k-steps > section h2').evaluateAll(hs => hs.map(h => h.textContent));
    check(where, '申請の準備：4つの段階が、はじめからみな1枚に並ぶ', JSON.stringify(heads) === JSON.stringify(['1対象を確かめる', '2書類をそろえる', '3下書きをつくる', '4提出する']) && (await stepNow()) === '対象を確かめる', heads);
    check(where, '制度の行の「申請の準備をする」を押すと、記録ができる（マイページの「準備している申請」に出る）', !!(await page.evaluate(id => (JSON.parse(localStorage.getItem('yukue.apps') || '{}') || {})[id], target.id)), undefined);
    // 1 対象を確かめる
    const why = page.locator('#ap-check .ap-why > button');
    const lv = await text('#ap-check .k-state');
    check(where, '申請の準備：判定の段階（ことば）と、理由', Object.values(LV_WORD).includes(lv) && (await why.getAttribute('aria-expanded')) === 'false', lv);
    // 自分で確かめること：この人に関係のある文だけ（ほかの立場の人に向けた文は、除く）
    const confirms = await page.locator('#ap-check .k-ck li b').allInnerTexts();
    const own = [...new Set(target.confirm || [])];
    check(where, '申請の準備：ご自身で確かめることが、印を付けられる形で並ぶ（データの文のまま）', confirms.length > 0 && confirms.every(c => own.includes(c)) && own.filter(c => !confirms.includes(c)).every(c => /NPO|団体|従業員|職員|商業|サービス業|卸売/.test(c)) && (await count('#ap-check .k-ck input[type="checkbox"]')) === confirms.length, { confirms, own });
    await why.click();
    check(where, '申請の準備：理由は、設定でくらべた条件を1つずつ、合うかどうかのことばといっしょに', (await count('#ap-check .ap-reasons li')) >= 1 && (await page.locator('#ap-check .ap-reasons li > b').allInnerTexts()).every(t => ['合う', '合わない', '設定がまだ', '設定では分からない', ...Object.values(LV_WORD)].includes(t)), await page.locator('#ap-check .ap-reasons li').allInnerTexts());
    if ((target.criteria || []).length)
      check(
        where,
        '申請の準備：公式ページに書かれている条件と、確かめた日',
        (await why.getAttribute('aria-expanded')) === 'true' && JSON.stringify(await page.locator('#ap-check .ap-list li').evaluateAll(ls => ls.map(l => l.textContent))) === JSON.stringify(target.criteria) && (await text('#ap-check .ap-why')).includes(target.checkedAt ? `公式ページで確かめた日：${forms.dayText(target.checkedAt, today)}` : ''),
        await count('#ap-check .ap-list li')
      );
    else skip(where, '申請の準備：公式ページに書かれている条件と、確かめた日', `制度（${target.id}）に、公式ページに書かれている条件が無い`);
    await noOverflow('apply（対象を確かめる）');
    await shot('apply-check');
    // 2 書類をそろえる
    check(where, '段階の見出しを押すと、その段階が見え、フォーカスと「いまの段階」もそこへ移る（書類をそろえる）', (await press(1, 'needs')) && (await stepNow()) === '書類をそろえる', await hashNow());
    const main = await page.locator('#ap-needs .k-ck:not(.ap-some) li').count();
    const some = await page.locator('#ap-needs .k-ck.ap-some li').count();
    const otherB = page.locator('#ap-needs .ap-b button[aria-expanded]');
    let other = 0;
    if (await otherB.count()) {
      const said = (await otherB.textContent()).match(/その(\d+)/);
      await otherB.click();
      other = (await page.locator('#ap-needs .k-ck.ap-some li').count()) - some;
      check(where, 'そろえるもの：設定の事業の形がちがうので出していない書類は、数を言い、押すと見られる', said && Number(said[1]) === other, { said: said && said[0], other });
      await otherB.click();
    }
    check(where, '申請の準備：2 書類をそろえる（要るもの・あてはまる人だけのもの・ほかの形の人のものを足すと、データの書類の数）', main + some + other === target.apply.needs.length && main > 0, { main, some, other, all: target.apply.needs.length });
    const TSU = n => (n < 10 ? `${n}つ` : `${n}個`);
    const counted = () => text('#ap-needs .k-cn');
    const got0 = await counted();
    await page.locator('#ap-needs .k-ck:not(.ap-some) label').first().click();
    const got1 = await counted();
    check(where, 'そろえるもの：そろった数', got0 === `${TSU(main)}あります` && got1 === (main > 1 ? `${TSU(main)}のうち1つ` : 'すみました') && (await page.locator('#ap-needs .k-cn').getAttribute('role')) === 'status', { got0, got1 });
    // 3 下書きをつくる
    const D = '#ap-draft';
    const status = () => text(`${D} .ap-msg[role="status"]`);
    check(where, '申請の準備：3 下書きをつくる', (await press(2, 'draft')) && (await stepNow()) === '下書きをつくる', await hashNow());
    check(where, '下書き：ご自身の申請の手助けで、提出はご本人だと書く', (await text(D)).includes('これは、ご自身の申請書を書くための手助けです。提出は、ご本人が行います。') && (await count(`${D} a[href="#about/about-apply"]`)) === 1, undefined);
    check(where, '下書き：AIに頼むボタンは、サーバーがあるときだけ（送るものも、そのときだけ書く）', (await count('#v-apply button:has-text("AIに下書きを頼む")')) === (await count('#v-apply .ap-send')), await count('#v-apply .ap-send'));
    await page.click('#ap-make');
    check(where, '下書き：答えがないと作らない', (await status()) === '2つの質問に答えてから押してください。' && (await count(`${D} textarea[id^="ad-"]`)) === 0, await status());
    await page.fill('#aq1', '自家焙煎のコーヒー豆を、店頭とオンラインで販売しています。');
    await page.fill('#aq2', 'オンラインショップを作り直して、定期便を案内するチラシを配りたい。');
    check(where, '下書き：作るボタンは「ひな形で下書きを作る」', (await text('#ap-make')) === 'ひな形で下書きを作る', await text('#ap-make'));
    await page.click('#ap-make');
    const parts = target.apply.draft.parts;
    check(where, '下書き：項目ごとのひな形ができる', (await count(`${D} textarea[id^="ad-"]`)) === parts.length, await count(`${D} textarea[id^="ad-"]`));
    const values = () => page.locator(`${D} textarea[id^="ad-"]`).evaluateAll(ts => ts.map(t => ({ id: t.id, v: t.value })));
    const holesIn = s => (s.match(/【要記入：[^】\n]*】/g) || []).length;
    const holes = list => list.reduce((n, x) => n + holesIn(x.v), 0);
    const marks = () => count(`${D} .ap-hl-b mark`);
    const each = () => page.locator(`${D} .ap-part > span`).allInnerTexts();
    const v0 = await values();
    check(where, '下書き：本人の答えと【要記入】が入る', v0.some(x => x.v.includes('自家焙煎のコーヒー豆')) && holes(v0) >= 1, v0[0] && v0[0].v.slice(0, 120));
    check(where, '下書き：できたことを伝える', (await status()).startsWith('ひな形で下書きを作りました。'), await status());
    check(
      where,
      '下書き：【要記入】に色をつけ、残りの数を出す（見出しの下の数と、欄ごとの数）',
      (await marks()) === holes(v0) && (await text(`${D} .k-cn`)).replace(/\s+/g, '') === `書き足すところあと${holes(v0)}か所` && JSON.stringify(await each()) === JSON.stringify(v0.map(x => (holesIn(x.v) ? `書き足すところ ${holesIn(x.v)}` : '書き足すところはありません'))),
      { marks: await marks(), holes: holes(v0), line: await text(`${D} .k-cn`), each: await each() }
    );
    check(where, '下書き：ボタンが「作り直す」に変わる', (await text('#ap-make')) === 'ひな形で作り直す', undefined);
    // 書き足すと、残りの数が減る
    const one = v0.find(x => /【要記入：/.test(x.v));
    const filled = one.v.replace(/【要記入：[^】\n]*】/, '店頭とオンライン');
    await page.fill(`#${one.id}`, filled);
    check(where, '下書き：書き足すと、残りの数が減る', (await marks()) === holes(v0) - 1, await marks());
    // 作り直すときは、もう一度押してもらう
    await page.click('#ap-make');
    check(
      where,
      '下書き：作り直す前に、もう一度たしかめる（まだ置きかえない）',
      (await status()) === 'もう一度押すと、いまの下書きを置きかえます。' && (await text('#ap-make')) === 'もう一度押すと置きかえます' && (await page.locator(`#${one.id}`).inputValue()) === filled,
      await status()
    );
    await page.click('#ap-make');
    check(where, '下書き：もう一度押すと、ひな形にもどる', (await page.locator(`#${one.id}`).inputValue()) === one.v && (await marks()) === holes(v0), undefined);
    await noOverflow('apply（下書き）');
    await shot('apply-draft');
    // 4 提出する
    const S = '#ap-submit';
    check(where, '申請の準備：4 提出する', (await press(3, 'submit')) && (await stepNow()) === '提出する', await hashNow());
    check(where, '提出：書き足すところが残っていると伝える', (await text(`${S} .ap-end`)).includes(`${holes(v0)}か所あります`) && (await count(`${S} button:has-text("下書きにもどる")`)) === 1, await text(`${S} .ap-end`));
    check(where, '提出：ゆくえは代わりに出さないと書く', (await text(S)).includes('ゆくえは、申請を代わりに出しません。') && (await text(S)).includes('提出は、ご本人が行います。'), undefined);
    // 窓口を開くボタンは、先に済ませる手順の期限を過ぎていれば、依頼した人のために出すが目立たせない（強さの印ではさがさない）
    const extLink = page.locator(`${S} a.btn[target="_blank"]`);
    const href = await extLink.getAttribute('href');
    check(where, '提出：公式の窓口へのリンク', href === target.apply.url && href.startsWith('https://'), href);
    const quiet = async () => ((await extLink.getAttribute('class')) || '').split(/\s+/).includes('btn-ghost');
    check(where, `提出：窓口を開くボタンは、手順の期限を${isCutPastP(target) ? '過ぎたので目立たせない' : '過ぎていなければ目立たせる'}`, (await quiet()) === isCutPastP(target), await extLink.getAttribute('class'));
    const copyB = page.locator(`${S} button:has-text("下書きをコピー")`);
    const copyEl = await copyB.elementHandle();
    await copyB.click();
    await page.waitForFunction(b => b.textContent !== '下書きをコピー', copyEl, { timeout: 3000 }).catch(() => undefined);
    const copied = await copyEl.textContent();
    const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    check(where, '提出：下書きをコピー（コピーしたものに、下書きの欄がみな入っている）', (copied === 'コピーしました' && v0.every(x => clip.includes(x.v))) || copied === 'コピーできませんでした', { copied, clip: clip.slice(0, 80) });
    await page.click('#ap-done-b');
    // 提出した日は、文と一覧の日の形（「12月17日（木）」。docs/dates.md）。画面の時計はデータの日
    const doneDay = forms.dayText(today, today);
    check(where, '提出：記録する（その日を、日付の決まりの形で。帯の答えも、同じ日）', (await text('#ap-done-t')) === `${doneDay}に提出ずみとして記録しました。` && (await text('#v-apply .k-band .k-ans')) === `${doneDay}に、提出しました。`, { line: await text('#ap-done-t'), band: await text('#v-apply .k-band .k-ans') });
    check(where, '提出：記録したあと、押したボタンが消えても、フォーカスは記録の1行へ', await page.evaluate(() => document.activeElement.id === 'ap-done-t'), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 100)));
    const saved = () => page.evaluate(id => (JSON.parse(localStorage.getItem('yukue.apps') || '{}') || {})[id], target.id);
    const rec = await saved();
    check(where, '申請の記録はこのブラウザーに保存する（yukue.apps）', rec && rec.step === 3 && !!rec.done, rec);
    // 提出した、の取り消し：段階の中のボタンでも、帯のボタンでも、元の記録（印・答え・下書き）はそのまま
    for (const [name, sel, back] of [['提出の段階のボタン', `${S} button:has-text("提出の記録を消す")`, 'ap-done-b'], ['帯のボタン', '#v-apply .k-band button:has-text("提出の記録を消す")', 'ap-name']]) {
      await page.click(sel);
      const undone = await saved();
      check(
        where,
        `提出の記録は、取り消せる（${name}）：提出の前にもどり、印と下書きは残り、フォーカスも失わない`,
        undone && !undone.done && JSON.stringify(undone.checks) === JSON.stringify(rec.checks) && JSON.stringify(undone.draft) === JSON.stringify(rec.draft) && (await count('#ap-done-b')) === 1 && !(await text('#v-apply .k-band .k-ans')).includes('提出しました') && (await page.evaluate(() => document.activeElement.id)) === back,
        { undone: undone && undone.done, focus: await page.evaluate(() => document.activeElement.id || document.activeElement.tagName) }
      );
      await page.click('#ap-done-b');
    }
    await noOverflow('apply（提出）');
    await shot('apply-submit');
    await page.click(`${S} button:has-text("提出の記録を消す")`);
    await page.click(`${S} button:has-text("下書きにもどる")`);
    await page.waitForFunction(() => document.activeElement.id === 'ap-draft-b', null, { timeout: 5000 }).catch(() => undefined);
    check(where, '提出：「下書きにもどる」で、下書きの段階へ（フォーカスも）', (await stepNow()) === '下書きをつくる' && (await page.evaluate(() => document.activeElement.id)) === 'ap-draft-b', await stepNow());
    // 「戻る」「進む」で、前の段階・次の段階へ
    await page.goBack();
    await page.waitForFunction(() => location.hash.endsWith('/submit'));
    check(where, '申請の準備：「戻る」で前の段階（提出する）、「進む」で下書きの段階', (await stepNow()) === '提出する' && (await page.goForward(), await page.waitForFunction(() => location.hash.endsWith('/draft')), await stepNow()) === '下書きをつくる', await stepNow());
    await press(3, 'submit');
    await page.click('#ap-done-b');
    await go('me');
    const row = `#me-done [data-app="${target.id}"]`;
    const inMe = async () => ({ row: await count(row), when: (await count(row)) ? await page.locator(`${row} .k-when`).textContent() : '', act: (await count(row)) ? await page.locator(`${row} .k-act`).textContent() : '', live: await count(`#me-apps [data-app="${target.id}"]`) });
    const kept = r => r.row === 1 && r.when === `提出ずみ${doneDay}` && r.act === `記録を見る：${short}` && r.live === 0;
    const me0 = await inMe();
    check(where, 'マイページに記録が残る（提出した日は、日付の決まりの形で。準備している申請には、もう無い）', kept(me0), me0);
    // 読み込み直しても残る
    await page.reload();
    await page.waitForSelector('section.view[data-view="me"]');
    const me1 = await inMe();
    check(where, '読み込み直しても、設定と記録が残る', kept(me1) && (await text('#me-form')).includes(SAVED.biz.pref) && (await text('#me-form')).includes('3人'), me1);
    await page.click(`${row} .k-act button`);
    await page.waitForSelector('#ap-name');
    check(where, 'マイページの「記録を見る」で、その制度の記録がひらく', (await text('#ap-name')) === target.name && (await text('#v-apply .k-band .k-ans')) === `${doneDay}に、提出しました。`, await text('#ap-name'));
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
    check(where, '申請の準備：知らない段階の名前は、ふだんの段階を出し、その上に1行', r.lines === 1 && r.line.startsWith('「zzz」という段階は、申請の準備にありません。') && (await count('#v-apply .k-steps > section')) >= 2, r);
    // 行き先のリンクは、画面が id を番地の形にしたもの（作った制度の id の「:」は %3A）。もどして比べる
    check(where, '申請の準備：行き先は「対象を確かめる」から始める。アドレスは書きかえない', r.ways.length === 1 && r.ways[0][1] === '「対象を確かめる」から始める' && decodeURIComponent(r.ways[0][0]).startsWith(`#apply/${prog.id}`) && r.hash === `#apply/${prog.id}/zzz`, r);
    const r2 = await arrive(`apply/${prog.id}/needs`, 'apply');
    check(where, '申請の準備：知っている段階には、1行を出さない', r2.lines === 0, r2);
    await done();
  }
}

module.exports = { walk, notHere };

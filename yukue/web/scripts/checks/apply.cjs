/*
 * 部分「apply」：申請の準備。
 */
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { check, skip, progRules } = require('../lib/kit.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');
const { LV_WORD, openAllRows, readRows } = require('./shared/programs.cjs');
const { focusIs, headCount, openSaved, people, sureYes, tsu } = require('./shared/records.cjs');
const { savedOf } = require('./shared/pages.cjs');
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
    check(where, '申請の準備：画面の名前と、制度の名前（読みはじめは、制度の名前）', (await text('#v-apply h1')) === '申請の準備' && (await text('#ap-name')) === target.name && (await focusIs(page, '#ap-name')), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 100)));
    const heads = await page.locator('#v-apply .k-steps > section h2').evaluateAll(hs => hs.map(h => h.textContent));
    check(where, '申請の準備：4つの段階が、はじめからみな1枚に並ぶ', JSON.stringify(heads) === JSON.stringify(['1対象を確かめる', '2書類をそろえる', '3下書きをつくる', '4提出する']) && (await stepNow()) === '対象を確かめる', heads);
    check(where, '制度の行の「申請の準備をする」を押すと、記録ができる（マイページの「準備している申請」に出る）。「条件を確かめる」では、まだできない', !!(await page.evaluate(id => (JSON.parse(localStorage.getItem('yukue.apps') || '{}') || {})[id], target.id)) === rowWord.startsWith('申請の準備をする'), rowWord);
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
    // 作り直すときは、確かめる
    await page.click('#ap-make');
    check(
      where,
      '下書き：作り直す前に、たしかめる（まだ置きかえない）',
      (await text(`${D} .k-sure .k-text`)) === 'いまの下書きを、ひな形に置きかえます。もとに戻せません。' && (await status()) === '' && (await focusIs(page, `${D} .k-sure button.btn-ghost`)) && (await page.locator(`#${one.id}`).inputValue()) === filled,
      await status()
    );
    await sureYes(page, D);
    check(where, '下書き：「置きかえる」を押すと、ひな形にもどり、フォーカスはもとのボタンへ', (await focusIs(page, '#ap-make')) && (await page.locator(`#${one.id}`).inputValue()) === one.v && (await marks()) === holes(v0), undefined);
    // どの欄を消しても、欄とフォーカスは残り、空の欄は、まだ書くところに数える
    for (const [i, x] of v0.entries()) {
      await page.fill(`#${x.id}`, '');
      const now = await each();
      check(where, `下書き：欄を消すと「まだ書いていません」。欄もフォーカスも残る（${i + 1}つ目）`, now.length === parts.length && now[i] === 'まだ書いていません' && (await focusIs(page, `#${x.id}`)), now);
    }
    check(where, '下書き：空の欄は、書き足すところに数える', (await text(`${D} .k-cn`)).replace(/\s+/g, '') === `書き足すところあと${parts.length}か所`, await text(`${D} .k-cn`));
    check(where, '下書き：空の下書きは、提出の段階の「下書きをコピー」に出さない', (await count('#ap-submit button:has-text("下書きをコピー")')) === 0, undefined);
    await page.click('#ap-make');
    check(where, '下書き：どの欄も空なら、確かめずに、ひな形で作る（消える文が無い）', JSON.stringify(await values()) === JSON.stringify(v0), await status());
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
    check(where, '提出：記録したあと、押したボタンが消えても、フォーカスは記録の1行へ', await focusIs(page, '#ap-done-t'), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 100)));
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
        undone && !undone.done && JSON.stringify(undone.checks) === JSON.stringify(rec.checks) && JSON.stringify(undone.draft) === JSON.stringify(rec.draft) && (await count('#ap-done-b')) === 1 && !(await text('#v-apply .k-band .k-ans')).includes('提出しました') && (await focusIs(page, `#${back}`)),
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

/**
 * 順に進める：帯のボタン「次の項目へ」は、まだ済んでいないはじめの項目へフォーカスを移す。印を付けるたびに、見出しの下の数が合う。
 * ぜんぶ済むと「提出へ進む」になり、提出する所へ移る。申請の準備のあるどの制度でも（下書きの段階のある制度は、下書きの欄まで）
 */
async function order(R) {
  const { data, today } = R;
  const { isOverP } = progRules(today);
  const where = '順に進める';
  console.log(`\n== ${where} ==`);
  const width = { person: 390, biz: 1440 };
  for (const [kind, w] of Object.entries(width)) {
    const { page, go, apps, focusOn, done } = await openSaved(R, where, { width: w, saved: { 'yukue.profile': SAVED[kind] } });
    const mine = data.programs.filter(p => p.apply && (kind === 'biz' ? p.aud.includes('biz') : !p.aud.includes('biz')));
    const next = page.locator('#v-apply .k-band .k-band-b .btn');
    for (const p of mine) {
      await go(`apply/${encodeURIComponent(p.id)}`);
      await page.waitForFunction(n => document.getElementById('ap-name').textContent === n, p.name);
      check(where, `${p.id}：アドレスで開いただけでは、記録を作らない`, !(await apps())[p.id], undefined);
      const steps = await page.locator('#v-apply .k-steps > section h2').evaluateAll(hs => hs.map(h => h.textContent));
      const want = ['対象を確かめる', p.apply.needs.length && '書類をそろえる', p.apply.draft && !isOverP(p) && '下書きをつくる', '提出する'].filter(Boolean).map((s, i) => `${i + 1}${s}`);
      check(where, `${p.id}：段階は、データにあるものだけが、番号の順に並ぶ`, JSON.stringify(steps) === JSON.stringify(want), steps);
      if (isOverP(p)) {
        check(where, `${p.id}：受付が終わった回では、進めるボタンの代わりに「次の回を待つ」。窓口のボタンも、提出の記録のボタンも出さない`, (await next.textContent()).startsWith('次の回を待つ') && (await page.locator('#ap-submit a.btn, #ap-done-b').count()) === 0 && (await page.locator('#v-apply .k-band .k-ans').innerText()) === 'この回の受付は、終わりました。', await next.textContent());
        check(where, `${p.id}：帯に1つだけのボタンなので、「次の回を待つ」も塗る（まだ待っていないとき）`, (await next.count()) === 1 && !(await next.getAttribute('class')).includes('btn-ghost'), await next.getAttribute('class'));
        continue;
      }
      const list = await page.locator('#ap-check .k-ck:not(.ap-some) input, #ap-needs .k-ck:not(.ap-some) input').evaluateAll(xs => xs.map(x => x.id));
      const nCheck = list.filter(id => id.startsWith('check-')).length;
      const bad = [];
      for (let i = 0; i < list.length; i++) {
        if ((await next.innerText()) !== '次の項目へ') bad.push(`${i}：${await next.innerText()}`);
        await next.click();
        if (!(await focusOn(`[id="${list[i]}"]`))) bad.push(`${i}：フォーカスが ${list[i]} でなく ${await page.evaluate(() => document.activeElement.id)}`);
        await page.keyboard.press('Space');
        await page.waitForFunction(id => document.getElementById(id).checked, list[i]);
        const at = i < nCheck ? '#ap-check' : '#ap-needs';
        const said = await page.locator(`${at} .k-cn`).innerText();
        const say = i < nCheck ? headCount(i + 1, nCheck) : headCount(i + 1 - nCheck, list.length - nCheck);
        if (said !== say) bad.push(`${i}：「${said}」≠「${say}」`);
      }
      check(where, `${p.id}：「次の項目へ」は、まだ済んでいないはじめの項目へ。印を付けるたびに、数が合う（${list.length}項目）`, bad.length === 0, bad.slice(0, 4));
      if (p.apply.draft) {
        await next.click();
        const q1 = await focusOn('#aq1');
        await page.fill('#aq1', '書いた答え');
        await next.click();
        const q2 = await focusOn('#aq2');
        await page.fill('#aq2', '書いた答え');
        await next.click();
        const make = await focusOn('#ap-make');
        await page.click('#ap-make');
        await next.click();
        check(where, `${p.id}：下書きでは、空いている答え → 作るボタン → 書き足すところの残る欄へ`, q1 && q2 && make && (await focusOn('textarea[id^="ad-"]')), { q1, q2, make });
        for (const id of await page.locator('textarea[id^="ad-"]').evaluateAll(ts => ts.map(t => t.id))) await page.fill(`#${id}`, '書き終えた文。');
      }
      const last = await next.innerText();
      await next.click();
      check(where, `${p.id}：ぜんぶ済むと「提出へ進む」になり、提出する所へフォーカスを移す`, last === '提出へ進む' && (await focusOn('#ap-end')) && (await page.locator('#ap-end a.btn[target="_blank"]').count()) === 1, last);
      // 印は、もう一度押すと外れ、数ももどる
      if (list.length > nCheck) {
        await page.locator(`[id="${list.at(-1)}"]`).focus();
        await page.keyboard.press('Space');
        const n = list.length - nCheck;
        check(where, `${p.id}：印を外すと、数と「次の項目へ」ももどる`, (await page.locator('#ap-needs .k-cn').innerText()) === headCount(n - 1, n) && (await next.innerText()) === '次の項目へ', await page.locator('#ap-needs .k-cn').innerText());
      }
    }
    await agree(R, { page, go, apps, kind, where: `${where}・数が合う/${kind}`, mine: mine.filter(p => !isOverP(p)) });
    await done();
  }
}

/** 進みぐあいが、どの画面でも同じ：申請の準備の見出しの下の数・マイページの行・準備する制度をえらぶ画面の行・制度をさがすのボタン */
async function agree(R, { page, go, apps, kind, where, mine }) {
  // 申請の準備で1つずつ印を付けて（いろいろな数になるように、制度ごとに外す数を変える）、その場の数を読む
  const want = {};
  for (const [k, p] of mine.entries()) {
    await go(`apply/${encodeURIComponent(p.id)}`);
    await page.waitForFunction(n => document.getElementById('ap-name').textContent === n, p.name);
    const boxes = page.locator('#ap-needs .k-ck:not(.ap-some) input');
    const at = (await boxes.count()) ? '#ap-needs' : '#ap-check';
    const all = page.locator(`${at} .k-ck:not(.ap-some) input`);
    const n = await all.count();
    for (let i = 0; i < n; i++) {
      if ((await all.nth(i).isChecked()) === i < k % (n + 1)) continue;
      await all.nth(i).focus();
      await page.keyboard.press('Space');
    }
    if (n) want[p.id] = { what: at === '#ap-needs' ? '書類' : '確かめること', done: k % (n + 1), all: n, said: await page.locator(`${at} .k-cn`).innerText() };
  }
  const bad = Object.entries(want).filter(([, w]) => w.said !== headCount(w.done, w.all));
  check(where, '申請の準備：見出しの下の数は、付けた印の数', Object.keys(want).length > 0 && bad.length === 0, bad);
  /** 行の進みぐあいの文：「書類は、4つのうち2つそろいました。」。どの幅でも、終わりまで書く */
  const textOf = w => (w.done && w.done < w.all ? `${w.what}は、${tsu(w.all)}のうち${tsu(w.done)}${w.what === '書類' ? 'そろいました。' : 'すみました。'}` : w.done ? `${w.what}は、${w.what === '書類' ? 'そろいました' : 'すみました'}。` : `${w.what}は、${tsu(w.all)}あります。`);
  // ぜんぶ済んだ行には、次にすることが続く
  const same = (t, w) => (w.done >= w.all ? t.startsWith(textOf(w)) : t === textOf(w));
  const rowsOf = sel => page.locator(sel).evaluateAll(ls => ls.map(li => ({ id: (li.querySelector('[data-act]') || {}).dataset?.act, text: (li.querySelector('.k-prog') || { innerText: '' }).innerText.replace(/\s+/g, ''), segs: li.querySelectorAll('.k-prog .k-seg > *').length, on: li.querySelectorAll('.k-prog .k-seg > .is-on, .k-prog .k-seg > .on').length })));
  const compare = (name, rows) => {
    const got = Object.fromEntries(rows.map(r => [r.id, r]));
    const off = Object.entries(want).filter(([id, w]) => !got[id] || !same(got[id].text, w));
    check(where, `${name}：どの申請も、申請の準備と同じ数を言う（${Object.keys(want).length}件）`, off.length === 0, off.slice(0, 3).map(([id, w]) => ({ id, want: textOf(w), got: got[id] })));
  };
  await go('me');
  compare('マイページの「準備している申請」', await rowsOf('#me-apps [data-app]'));
  const live = Object.values(await apps()).filter(a => !a.done).length;
  check(where, 'マイページ：帯の数・メニューの数・節の見出しの数・行の数が同じ', (await page.locator('#v-me .k-band .k-ans').innerText()) === `準備している申請は、${live}件。` && (await page.locator('#me-apps .k-cnt').innerText()) === `${live}件` && (await page.locator('#me-apps [data-app]').count()) === live && (await page.locator('#v-me .k-local button').first().textContent()).includes(String(live)), { live, band: await page.locator('#v-me .k-band .k-ans').innerText(), head: await page.locator('#me-apps .k-cnt').innerText() });
  // 帯のボタンは、いちばん上の行（締切のいちばん近い申請）を開く
  const top = await page.locator('#me-apps [data-app]').first().getAttribute('data-app');
  await page.click('#v-me .k-band .btn');
  await page.waitForSelector('#ap-name');
  check(where, 'マイページ：帯の「準備を続ける」は、いちばん上の申請を開く', (await page.evaluate(() => decodeURIComponent(location.hash))).startsWith(`#apply/${top}`), top);
  // 準備する制度をえらぶ画面（知らない制度のアドレス）にも、同じ数
  await go('apply/zz-no-such');
  await page.waitForSelector('#ap-mine');
  compare('準備する制度をえらぶ画面', await rowsOf('#ap-mine .k-row'));
  const head = { name: await page.locator('#ap-mine h2').innerText(), n: await page.locator('#ap-mine .k-cnt').innerText(), rows: await page.locator('#ap-mine .k-row').count() };
  check(where, '準備する制度をえらぶ画面：提出したものも入るので「申請の準備の記録」と呼び、数は行の数（「準備している申請」の数はマイページだけ）', head.name.startsWith('申請の準備の記録') && head.n === `${head.rows}件`, head);
  // 一覧の行から1つの制度の準備へ：別のページなので、いちばん上から始まり、フォーカスは制度の名前へ
  await page.evaluate(() => window.scrollTo(0, 400));
  const down = await page.evaluate(() => window.scrollY);
  await page.locator('#ap-mine .k-row button:has-text("準備を続ける")').first().click();
  await page.waitForSelector('#ap-name');
  check(where, '準備する制度をえらぶ画面：「準備を続ける」で、制度の準備のページの、いちばん上から始まる', await page.waitForFunction(() => window.scrollY === 0 && document.activeElement?.id === 'ap-name', null, { timeout: 3000 }).then(() => true).catch(() => false), { down, at: await page.evaluate(() => [window.scrollY, document.activeElement.outerHTML.slice(0, 100)]) });
  await go('find');
  await page.click('#v-find .fd-modes button:has-text("すべての制度")');
  await openAllRows(page);
  const acts = Object.fromEntries((await readRows(page)).map(r => [r.id, r.act]));
  check(where, '制度をさがす：印を付けた制度のボタンは「準備を続ける」', Object.keys(want).every(id => acts[id].startsWith('準備を続ける：')), Object.keys(want).map(id => acts[id]).filter(a => !a.startsWith('準備を続ける：')));
}

/**
 * 締切の日が過ぎてから、出していたことを記録する。準備の記録がある人だけができ、いつ出したかは分からないので、日を作らない。
 * 制度は、申請の準備のある実際の制度を写し、締切をきのうにして作る
 */
async function sent(R) {
  const { data, today } = R;
  const { item } = cases.applyProgram(data, today, { tag: 'sent' });
  item.deadline = cases.addDays(today, -1);
  const who = people(data, today);
  const NO_DAY = '日は記録していません';
  for (const [width, scheme] of [[1440, 'light'], [390, 'dark']]) {
    const where = `締切の日のあとの、提出の記録/${width}`;
    console.log(`\n== ${where} ==`);
    const { page, go, apps, focusOn, done } = await openSaved(R, where, { width, scheme, files: { 'programs/curated.json': [...data.programs, item] }, saved: { 'yukue.profile': SAVED.biz, 'yukue.apps': who.apps } });
    const text = async sel => ((await page.locator(sel).count()) ? (await page.locator(sel).first().textContent()).trim() : null);
    const open = async () => {
      await go(`apply/${encodeURIComponent(item.id)}/submit`);
      await page.waitForFunction(n => document.getElementById('ap-name')?.textContent === n, item.name);
    };
    await open();
    check(where, '準備の記録が無い人には、記録するボタンを出さない（受付が終わったことは言う）', (await page.locator('#ap-done-b').count()) === 0 && (await text('#v-apply .k-band .k-ans')) === 'この回の受付は、終わりました。', await text('#v-apply .k-band .k-ans'));
    await page.locator('#ap-check input[type="checkbox"], #ap-needs input[type="checkbox"]').first().focus();
    await page.keyboard.press('Space');
    check(where, '準備の記録があれば「提出していたら、記録する」', (await text('#ap-done-b')) === '提出していたら、記録する' && !!(await apps())[item.id], await text('#ap-done-b'));
    await page.click('#ap-done-b');
    check(where, '押すと、日を作らずに記録し、そのことを言う。フォーカスは、その文へ', (await focusOn('#ap-done-t')) && (await text('#ap-done-t')) === `提出ずみとして記録しました。${NO_DAY}。` && (await apps())[item.id].done === NO_DAY && (await text('#v-apply .k-band .k-ans')) === '提出しました。', { said: await text('#ap-done-t'), done: (await apps())[item.id].done });
    // 一覧では、日のあるもののあと。読み込み直しても同じ
    const rows = sel => page.locator(sel).evaluateAll(ls => ls.map(li => ({ id: li.querySelector('[data-act]').dataset.act, when: li.querySelector('.k-when').textContent })));
    const want = [...(who.sent ? [who.sent.id] : []), item.id];
    const ok = list => JSON.stringify(list.map(r => r.id)) === JSON.stringify(want) && list.at(-1).when === `提出ずみ${NO_DAY}` && list.slice(0, -1).every(r => /提出ずみ.*日（.）$/.test(r.when));
    await go('me');
    const mine = await rows('#me-done [data-app]');
    check(where, 'マイページの「提出した申請」：「提出ずみ」と「日は記録していません」。日のある申請のあとに並ぶ', ok(mine), mine);
    await page.reload({ waitUntil: 'networkidle' });
    check(where, '読み込み直しても、同じ', ok(await rows('#me-done [data-app]')), undefined);
    await go('apply/zz-no-such');
    const all = await rows('#ap-mine .k-row');
    check(where, '準備する制度をえらぶ画面：同じことばで、同じ順（提出したものは、終わり）', ok(all.slice(-want.length)), all);
    // 消すと、また記録できる
    await open();
    await page.click('#ap-submit button:has-text("提出の記録を消す")');
    check(where, '提出の記録を消すと、また「提出していたら、記録する」が出る', (await focusOn('#ap-done-b')) && (await apps())[item.id].done === '', await text('#ap-done-b'));
    await done();
  }
}

/** 準備の記録の一覧（#apply）：1件を開いて「戻る」と、また一覧（前に開いた1件を、一覧の代わりに出さない）。フォーカスは、開いた行に */
async function list(R) {
  const saved = savedOf(R);
  for (const [width, phone] of [[390, true], [1440, false]]) {
    const where = `準備の記録の一覧/${width}`;
    console.log(`\n== ${where} ==`);
    const { page, go, done } = await openSaved(R, where, { width, phone, saved });
    const rows = page.locator('#v-apply [data-act]:visible');
    await go('apply');
    await rows.first().waitFor();
    const n = await rows.count();
    const to = await rows.last().getAttribute('data-act');
    check(where, '制度を指していないアドレスでは、準備の記録の一覧', n >= 2 && (await page.locator('#ap-name').count()) === 0, { n, to });
    await rows.last().click();
    await page.waitForSelector('#ap-name');
    check(where, '行を押すと、その制度の準備', decodeURIComponent(await page.evaluate(() => location.hash)).startsWith(`#apply/${to}`), to);
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#apply');
    await rows.first().waitFor();
    await page.waitForFunction(id => document.activeElement?.getAttribute('data-act') === id, to, { timeout: 3000 }).catch(() => undefined);
    const back = { n: await rows.count(), name: await page.locator('#ap-name').count(), at: await page.evaluate(() => document.activeElement?.getAttribute('data-act') ?? document.activeElement?.tagName) };
    check(where, '「戻る」と、また一覧。フォーカスは、開いた行に', back.n === n && back.name === 0 && back.at === to, back);
    await done();
  }
}

module.exports = { walk, notHere, order, sent, list };

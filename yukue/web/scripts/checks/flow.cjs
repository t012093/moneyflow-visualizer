/*
 * 部分「flow」：お金の流れ（図・内訳・説明の欄・単位と表・アドレス）。
 */
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const { STEP } = require('../lib/steps.cjs');
const { BASE, SHOTS, SIZES, check, pickByTheme } = require('../lib/kit.cjs');
const { NOW_WORDS, openCalls } = require('./shared/calls.cjs');
const { cutoffCase, openCutoff } = require('./shared/cutoffs.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');
/** お金の流れ：全体の図 → 内訳 → 戻る・進む → 図の項目を押す → 強調 → 単位と表 → 項目を指すアドレス・知らない項目のアドレス */
async function walk(v) {
  const { where, data, today, isOverlay, go, noOverflow, text, count, hashNow, shot, closeDock } = v;
  const page = await v.open();
  await go('flow');
  const fyb = data.budget.fy;
  const sourceById = new Map((data.budget.sources || []).map(s => [s.id, s]));
  const pctText = v => ((v / fyb.total) * 100).toFixed(1) + '%';
  const choText = v => (v >= 1 ? (Math.round(v * 10) / 10).toFixed(1) + '兆円' : Math.round(v * 10000).toLocaleString('ja-JP') + '億円');
  /** 画面と同じ決まり：説明の見出し（名前に正式な名前を添える。名前に説明を足しただけの正式名は、それを見出しにする） */
  const titleOf = u => (u.long && u.long.startsWith(u.name + '（') ? u.long : u.long && u.long !== u.name ? `${u.name}（${u.long}）` : u.name);
  const rootNodes = data.budget.src.length + 1 + data.budget.use.length;
  check(where, '全体の図：項目の数', (await count('#v-flow svg.fl g.nd')) === rootNodes, await count('#v-flow svg.fl g.nd'));
  check(where, '全体の図：帯の数', (await count('#v-flow svg.fl path.rib')) === data.budget.src.length + data.budget.use.length, undefined);
  const fills = await page.evaluate(() =>
    [...document.querySelectorAll('#v-flow svg.fl path.rib')].map(p => getComputedStyle(p).fill).filter(f => !f || f === 'rgb(0, 0, 0)' || f === 'none')
  );
  check(where, '帯の色は CSS の変数から決まる（黒や無色にならない）', fills.length === 0, fills);
  const first = data.budget.use[0];
  check(where, '最初は、いちばん上の使いみちをえらんでいる', (await text('.sel-bar b')) === first.name, await text('.sel-bar b'));
  await page.waitForFunction(id => location.hash === '#flow/' + id, first.id);
  check(where, 'アドレス：#flow だけで来ても、えらんでいる項目がアドレスに付く', (await hashNow()) === `#flow/${first.id}`, await hashNow());
  check(where, 'えらんだ項目と帯の印', (await count('#v-flow g.nd.sel')) === 1 && (await count('#v-flow path.rib.sel')) === 1, undefined);
  const relTitles = (await page.locator('.detail .d-sub:has-text("関連する動き") ~ button .d-link-t').allInnerTexts()).map(t => t.trim());
  const relWant = pickByTheme(data.updates.items, first.theme, 2, today).map(u => u.title.trim());
  check(where, '関連する動き：直近14日で重要度の高い動きを出す', JSON.stringify(relTitles) === JSON.stringify(relWant), { relTitles, relWant });
  // 説明の欄の順：名前 → 金額 → 推移 → 説明 → 出典 → 関連する動き
  const panelOrder = await page.evaluate(() => {
    const d = document.querySelector('#v-flow .detail');
    const at = sel => {
      const el = d.querySelector(sel);
      return el ? [...d.querySelectorAll('*')].indexOf(el) : -1;
    };
    const rel = [...d.querySelectorAll('.d-sub')].find(e => e.textContent.startsWith('関連する動き'));
    return [at('.d-h1'), at('.fv-amt'), at('svg.trend'), at('.d-desc'), at('.fv-src'), rel ? [...d.querySelectorAll('*')].indexOf(rel) : -1];
  });
  check(where, '説明の欄の順（名前・金額・推移・説明・出典・関連する動き）', panelOrder.every(i => i >= 0) && panelOrder.every((v, i) => i === 0 || v > panelOrder[i - 1]), panelOrder);
  check(where, '分野の説明の見出しに、正式な名前を添える', (await text('.detail .d-h1')) === titleOf(first), await text('.detail .d-h1'));
  check(where, '金額を大きく、全体の割合と1人あたりを添える', (await text('.detail .fv-amt')).replace(/\s+/g, '') === choText(first.v) && (await text('.detail .fv-amt-sub')).includes(pctText(first.v)) && (await text('.detail .fv-amt-sub')).includes('1人あたり'), await text('.detail .fv-amt-sub'));
  const firstSrc = sourceById.get(first.src);
  const srcLink = page.locator('.detail .fv-src a').first();
  check(where, '出典：資料の名前のリンク（新しいタブ）と、資料の中の場所', !!firstSrc && (await srcLink.getAttribute('href')) === firstSrc.url && (await srcLink.getAttribute('target')) === '_blank' && (await srcLink.innerText()).includes(firstSrc.name.slice(0, 12)) && (await text('.detail .fv-where')).length > 4, firstSrc && firstSrc.id);
  check(where, '「サンプル」ということばを出さない', !/サンプル|sample/i.test(await page.locator('#v-flow').innerText()), undefined);
  check(where, '数字の扱いの説明はたたんである', (await count('#v-flow .flow-card details.fv-fold')) === 1 && (await count('#v-flow .flow-card details.fv-fold[open]')) === 0, undefined);

  // 内訳に進む（ボタン）。いちばん大きい内訳をえらび、アドレスはその内訳
  await page.click('.sel-bar .btn');
  await page.waitForSelector('.crumb button');
  const drill = first.drill.items;
  const largest = drill.reduce((a, b) => (b.v > a.v ? b : a));
  check(where, '内訳の図：2段だけ（分野と内訳）', (await count('#v-flow svg.fl g.nd')) === 1 + drill.length, await count('#v-flow svg.fl g.nd'));
  const colh = await page.locator('#v-flow svg.fl text.colh').evaluateAll(els => els.map(e => e.textContent));
  // 内訳の列の割合は、分野の中の割合（狭い画面では分野の短い名前）
  const colhWant = [first.name, first.short || first.name].map(n => `分野,内訳（${n}の中の割合）`);
  check(where, '内訳の図：列の見出しは「分野」と「内訳（分野の中の割合）」', colhWant.includes(colh.join()), colh);
  // 広い画面では分野の柱にもラベルがある（先頭）。狭い画面では分野の名前と金額は図の上の見出しにある
  const lns = await page.locator('#v-flow g.nd text.lab .ln').evaluateAll(els => els.map(e => e.textContent));
  const itemNames = lns.length === drill.length + 1 ? lns.slice(1) : lns;
  check(where, '内訳の図：内訳の名前を省かずに出す', itemNames.join('|') === drill.map(i => i.name).join('|'), itemNames);
  const shares = await page.locator('#v-flow g.nd text.lab .ls').evaluateAll(els => els.map(e => e.textContent));
  check(where, '内訳の図：内訳の金額の横に、分野の中の割合', shares.length === drill.length && shares.every(s => /^\d+\.\d%$/.test(s)), shares);
  check(where, '内訳の図：階層の表示', (await text('.crumb .cur')) === first.name, await text('.crumb .cur'));
  const scaleText = (await text('#v-flow .fv-scale')).replace(/\s+/g, ' ');
  check(where, '内訳の見出し：分野が全体の中でどれくらいか（金額と割合）', scaleText.includes(first.name) && scaleText.includes(choText(first.v)) && scaleText.includes(pctText(first.v)), scaleText);
  check(where, 'アドレス：内訳を開くと、いちばん大きい内訳', (await hashNow()) === `#flow/${largest.id}` && (await text('.sel-bar b')) === largest.name, await hashNow());
  const scroll = await page.evaluate(() => {
    const el = document.querySelector('#v-flow .flow-scroll');
    return { sw: el.scrollWidth, cw: el.clientWidth };
  });
  check(where, '内訳の図は、横スクロールなしで入る', scroll.sw <= scroll.cw + 1 && (await count('.crumb-hint')) === 0, scroll);
  await noOverflow('flow（内訳）');
  await shot('flowdrill');
  // 内訳の項目をえらぶ → 説明が変わる・アドレスが変わる・事業の一覧が出る
  const withCats = drill.find(i => i.cats && i.cats.length);
  await page.locator(`#v-flow g.nd[aria-label^="${withCats.name} "]`).click();
  check(where, '内訳の項目をえらぶと、説明が変わる', (await text('.detail .d-h1')).startsWith(withCats.name), await text('.detail .d-h1'));
  check(where, 'アドレス：えらんだ内訳', (await hashNow()) === `#flow/${withCats.id}`, await hashNow());
  await page.waitForSelector('.detail .pjc .pjc-head, .detail .pjc .pj-fail', { timeout: 20000 });
  // 主要経費の名前は、たたんだ説明（数え方のちがい）の中にある
  const pjcNote = await page.locator('.detail .pjc-note').first().evaluate(el => el.textContent);
  check(where, '主要経費のある内訳には、その区分の事業の一覧', (await count('.detail .pjc-list a.pjc-row')) >= 1 && pjcNote.includes(`「${withCats.cats[0]}」`), undefined);
  check(where, '内訳には推移の図を出さない', (await count('.detail svg.trend')) === 0, undefined);
  const itemSrc = sourceById.get(withCats.src);
  check(where, '内訳の出典：資料のリンク', !!itemSrc && (await page.locator('.detail .fv-src a').first().getAttribute('href')) === itemSrc.url, undefined);
  // ブラウザーの「戻る」：内訳を開く前（全体の図で分野をえらんだところ）に戻る
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('.crumb button'));
  check(where, '「戻る」で内訳から全体の図に戻る', (await hashNow()) === `#flow/${first.id}` && (await text('.sel-bar b')) === first.name, await hashNow());
  await page.goForward();
  await page.waitForSelector('.crumb button');
  check(where, '「進む」でまた内訳を開く（最後にえらんだ内訳）', (await text('.sel-bar b')) === withCats.name, await text('.sel-bar b'));
  // 全体に戻る
  await page.click('.crumb button');
  await page.waitForFunction(() => !document.querySelector('.crumb button'));
  check(where, '全体に戻る（開いていた分野をえらぶ）', (await text('.sel-bar b')) === first.name && (await hashNow()) === `#flow/${first.id}`, await text('.sel-bar b'));

  // 図の項目を2回押して内訳に進む（内訳のある2つめの使いみち）
  const second = data.budget.use.filter(u => u.drill && u.drill.items.length)[1];
  const node = page.locator(`#v-flow g.nd[aria-label^="${second.name} "]`);
  await node.click();
  check(where, '図の項目を押すとえらべる', (await text('.sel-bar b')) === second.name, await text('.sel-bar b'));
  check(where, 'アドレス：えらんだ項目', (await hashNow()) === `#flow/${second.id}`, await hashNow());
  check(where, '説明の見出し', (await text('.detail .d-h1')) === titleOf(second), await text('.detail .d-h1'));
  check(where, '推移の図', (await count('.detail svg.trend')) === (second.trend ? 1 : 0), undefined);
  await node.click();
  await page.waitForSelector('.crumb button');
  check(where, 'もう一度押すと内訳に進む', (await text('.crumb .cur')) === second.name, await text('.crumb .cur'));
  // 主要経費のない内訳（国債費）には、事業の一覧を出さない
  const noCats = second.drill.items.filter(i => !i.cats || !i.cats.length);
  for (const it of noCats.slice(0, 2)) {
    await page.locator(`#v-flow g.nd[aria-label^="${it.name} "]`).click();
    check(where, `主要経費のない内訳（${it.name}）には事業の一覧を出さない`, (await text('.detail .d-h1')).startsWith(it.name) && (await count('.detail .pjc, .detail .fv-pj')) === 0, undefined);
  }
  await page.click('.crumb button');
  await page.waitForFunction(() => !document.querySelector('.crumb button'));

  // 強調：ポインターとフォーカス
  await page.locator('#v-flow g.nd').first().hover();
  check(where, 'ポインターを合わせると強調する', (await count('#v-flow svg.fl.has-hi')) === 1 && (await count('#v-flow path.rib.hi')) === 1, undefined);
  check(where, '吹き出しを出す', await page.locator('.tip').isVisible(), undefined);
  await page.mouse.move(2, 2);
  check(where, 'ポインターを外すと戻る', (await count('#v-flow svg.fl.has-hi')) === 0 && !(await page.locator('.tip').isVisible()), undefined);
  await page.locator('#v-flow g.nd').nth(2).focus();
  check(where, 'フォーカスでも強調する', (await count('#v-flow svg.fl.has-hi')) === 1 && (await count('#v-flow g.nd.hi')) === 2, await count('#v-flow g.nd.hi'));
  await page.keyboard.press('Enter');
  check(where, 'Enter でえらべる', (await text('.sel-bar b')) === data.budget.src[2].name, await text('.sel-bar b'));
  check(where, 'アドレス：キーボードでえらんでも変わる', (await hashNow()) === `#flow/${data.budget.src[2].id}`, await hashNow());
  await page.evaluate(() => document.activeElement && document.activeElement.blur());

  // 単位と表
  const labelOf = () => page.locator('#v-flow g.nd text.lab .lv').first().innerHTML();
  const choLabel = await labelOf();
  await page.click('#v-flow .seg button:has-text("1人あたり")');
  const pcLabel = await labelOf();
  check(where, '単位：1人あたり', /^約[\d.,]+万円$/.test(pcLabel) || /^約[\d.,]+万$/.test(pcLabel), pcLabel);
  check(where, '単位の説明が図の下に出る', (await text('.flow-card .cap')).includes('1人あたり＝'), undefined);
  await noOverflow('flow（1人あたり）');
  await page.click('#v-flow .seg button:has-text("1万円のうち")');
  check(where, '単位：1万円のうち', /^[\d.,]+円$/.test(await labelOf()), await labelOf());
  await noOverflow('flow（1万円のうち）');
  await page.click('#v-flow .seg button:has-text("兆円")');
  check(where, '単位：兆円に戻る', (await labelOf()) === choLabel, await labelOf());
  await page.click('#v-flow .seg button:has-text("表")');
  check(where, '表：行の数（1項目1行と、まとまりの見出し）', (await count('#v-flow table.tbl tbody tr')) === rootNodes + 3, await count('#v-flow table.tbl tbody tr'));
  const fnHrefs = await page.locator('#v-flow table.tbl .fv-fn a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.getAttribute('target')]));
  const known = new Set([...sourceById.values()].map(s => s.url));
  check(where, '表：どの行にも出典の番号（新しいタブで資料を開く）', (await count('#v-flow table.tbl tbody tr:not(.grp)')) <= fnHrefs.length && fnHrefs.every(([h, t]) => known.has(h) && t === '_blank'), fnHrefs.slice(0, 3));
  await page.locator(`#v-flow table.tbl .fv-row:has-text("${second.name}")`).click();
  check(where, '表：行の名前を押すとえらべる（アドレスも）', (await text('.sel-bar b')) === second.name && (await hashNow()) === `#flow/${second.id}`, await hashNow());
  await noOverflow('flow（表）');
  await page.click('#v-flow .seg button:has-text("流れ")');
  check(where, '流れに戻る', (await count('#v-flow svg.fl')) === 1, undefined);

  // 項目を指すアドレスで来たとき：その内訳の図を開き、えらんだ項目が画面に見える
  const deep = data.budget.use.find(u => u.id === 'infra') || second;
  const deepItem = deep.drill.items[0];
  await page.evaluate(h => {
    location.hash = h;
  }, 'flow/' + deepItem.id);
  await page.waitForSelector('#v-flow .crumb button');
  await page.waitForTimeout(900);
  check(where, '直接のアドレス：その内訳の図で、その項目をえらぶ', (await text('.crumb .cur')) === deep.name && (await text('.sel-bar b')) === deepItem.name, await text('.sel-bar b'));
  const seen = await page.locator('#v-flow g.nd.sel').evaluate(el => {
    const b = el.getBoundingClientRect();
    return { top: b.top, bottom: b.bottom, h: innerHeight };
  });
  check(where, '直接のアドレス：えらんだ項目が画面の中に見える', seen.top >= 0 && seen.bottom <= seen.h, seen);
  // 読み込み直して、知らない項目のアドレスで開く
  await page.goto('about:blank');
  await page.goto(BASE + '#flow/zzz-unknown');
  await page.waitForSelector('#v-flow .nh-line');
  // 知らない項目のアドレスは、図の上に「図にありません」の1行。図は最初の分野を見せるが、アドレスは書きかえない（黙って別の項目にしない）
  check(
    where,
    '知らない項目のアドレス：図の上に1行、図は最初の分野、アドレスはそのまま',
    (await text('#v-flow .nh-line b')) === 'この項目は、お金の流れの図にありません。' && (await text('.sel-bar b')) === first.name && (await page.evaluate(() => location.hash)) === '#flow/zzz-unknown',
    await page.evaluate(() => location.hash)
  );
  // 図で別の項目をえらび直すと、アドレスはその項目になり、1行は消える
  const other = data.budget.use[1];
  await page.locator(`#v-flow g.nd[aria-label^="${other.name} "]`).click();
  await page.waitForFunction(id => location.hash === '#flow/' + id, other.id, { timeout: 5000 }).catch(() => undefined);
  check(where, '知らない項目のアドレス：図でえらび直すと、アドレスはその項目になり、1行は消える', (await page.evaluate(() => location.hash)) === '#flow/' + other.id && (await count('#v-flow .nh-line')) === 0, await page.evaluate(() => location.hash));
  if (isOverlay) await closeDock();
}

/** 公募・意見募集の、きょうの状態と、AIが書いた文の札（checks/shared/calls.cjs）：「関連する動き」 */
async function calls(R) {
  for (const size of SIZES) {
    const { where, page, go, dayAt, dl, AI_T, CLOSED_T, tour, done } = await openCalls(R, size);
    // お金の流れ：関連する動き（いちばん上の使いみちの分野。足した2件が、重要度の高い順に出る）
    // 段階の印は、政策の動き・ホームの行と同じ（状態の札と、締切の日付の1行）
    await go('flow');
    if (size.width < STEP.dock && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
    const rel = await page.locator('.detail .d-sub:has-text("関連する動き") ~ button.d-link').evaluateAll(bs =>
      bs.map(b => ({
        t: b.querySelector('.d-link-t').firstChild.textContent,
        ai: !!b.querySelector('.d-link-t .up-ai'),
        m: b.querySelector('.d-link-m').textContent,
        st: (b.querySelector('.d-link-m .sg .up-st, .d-link-m .sg .sg-w') || {}).textContent || ''
      }))
    );
    check(
      where,
      'お金の流れ：関連する動きにも、AIの札と、きょうの状態の札と日付（締切を過ぎたら「…は終了」と締め切られた日）',
      rel.length === 2 &&
        rel[0].t === AI_T && rel[0].ai && rel[0].st === '意見募集中' && rel[0].m.includes(`締切 ${dl(dayAt(3))}・あと3日`) &&
        rel[1].t === CLOSED_T && !rel[1].ai && rel[1].st === '公募は終了' && rel[1].m.includes(`${dl(dayAt(-3))}で締め切られました`) && !NOW_WORDS.test(rel[1].m),
      rel
    );
    await tour('flow', '.detail .d-sub:has-text("関連する動き") ~ button.d-link');
    await done();
  }
}

/** 公募の動きと、同じ公募の制度の、締切より前に済ませる手順の期限（checks/shared/cutoffs.cjs）：「関連する動き」の行 */
async function cutoffs(R) {
  const { u, use, runs } = cutoffCase(R);
  for (const run of runs) {
    const { day } = run;
    const { where, page, next, passed, nextText, wide, done } = await openCutoff(R, run);
    // お金の流れの関連する動き（実データの動きも作った動きも、分野に予算の使いみちがあるものをえらんでいる）
    check(where, 'お金の流れの関連する動き：動きの分野に、予算の使いみちがある', !!use, u.theme);
    if (use) {
      await page.evaluate(h => (window.location.hash = h), 'flow/' + encodeURIComponent(use.id));
      await page.waitForSelector('section.view[data-view="flow"]');
      await page.waitForSelector('.detail .d-sub:has-text("関連する動き") ~ button.d-link', { timeout: 8000 }).catch(() => undefined);
      // 日付・残りの日数・短いかっこ書き（.up-nw）は、行が折り返しても途中で折れない（1つの四角に収まる）
      const rel = await page.locator('.detail .d-sub:has-text("関連する動き") ~ button.d-link').evaluateAll(bs =>
        bs.map(b => {
          const nws = [...b.querySelectorAll('.d-link-m .up-nw')];
          return {
            t: b.querySelector('.d-link-t').firstChild.textContent,
            m: b.querySelector('.d-link-m').textContent,
            chips: [...b.querySelectorAll('.d-link-m .sg .up-st')].map(c => c.textContent),
            dates: nws.length,
            broken: nws.filter(s => s.getClientRects().length !== 1).map(s => s.textContent)
          };
        })
      );
      const row = rel.find(r => r.t === u.title);
      // 動きのカードと同じ印（「公募中」、期限を過ぎたら、となりに「依頼済みの人だけ」）と、締切の日付の1行（期限まえは、そのあとに手順の期限）
      const wantChips = passed ? ['公募中', '依頼済みの人だけ'] : ['公募中'];
      const want = `${forms.deadlineLabel(u.deadline, day)}${passed ? '' : ` ・ ${nextText(next)}`}`;
      check(
        where,
        `お金の流れ：関連する動きの行も、印「${wantChips.join('」「')}」と「${want}」`,
        !!row && JSON.stringify(row.chips) === JSON.stringify(wantChips) && row.m.includes(want),
        rel
      );
      check(where, 'お金の流れ：関連する動きの行の日付・残りの日数・短いかっこ書き（「12月15日（火）」「あと1日」「（あと1日）」）は、途中で折れない', !!row && row.dates >= (passed ? 1 : 2) && row.broken.length === 0, row);
      const w2 = await wide();
      check(where, 'お金の流れ：横にはみ出さない', w2.doc <= w2.win, w2);
    }
    await done();
  }
}

/** アドレスの項目が、図に無いとき（checks/shared/nothere.cjs）。これまでは、黙って #flow/social に書きかえていた */
async function notHere(R) {
  for (const [width, scheme] of FRAMES) {
    const { where, page, arrive, fromHome, count, once, sayOf, done } = await openNotHere(R, [width, scheme]);
    await fromHome();
    const title = 'この項目は、お金の流れの図にありません。';
    const r = await arrive('flow/zz-もう無い項目', 'flow');
    await page.waitForSelector('#v-flow svg.fl g.nd');
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    check(where, 'お金の流れ：図に無い項目を指すと、図の上に1行。図は出る', r.lines === 1 && r.line.startsWith(title) && (await count('#v-flow svg.fl g.nd')) > 5, r);
    check(where, 'お金の流れ：アドレスを書きかえない（黙って別の項目に変えない）', (await page.evaluate(() => decodeURIComponent(location.hash))) === '#flow/zz-もう無い項目', await page.evaluate(() => location.hash));
    check(where, 'お金の流れ：1回だけ読み上げる', once(r.said, sayOf(title, '下の図から、えらび直せます。')), r.said);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-flow-${width}-${scheme}.png`) });
    await done();
  }
}

module.exports = { walk, calls, cutoffs, notHere };

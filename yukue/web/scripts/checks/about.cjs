/*
 * 部分「about」：このサイトについて。
 */
const path = require('path');
const cases = require('../lib/cases.cjs');
const { STEP, widths } = require('../lib/steps.cjs');
const {
  BASE, SHOTS, VIEW_TITLES, SIZES, SCHEMES, JARGON, check, skip, daysUntil, jst, heldOf, groupAt, agoAt, fontsSettled
} = require('../lib/kit.cjs');
const { lateMatterOf, openNoGrants, openLate } = require('./shared/late.cjs');
const { openMade } = require('./shared/made.cjs');
const { REPLIES, openNoFile } = require('./shared/nofile.cjs');
/**
 * このサイトについて「情報源ごとの記録」の表を、描かれた行で測る（表が開いていること）。
 * stacked：札の形か。lines：「直近の確認」の欄で、件数の行（取得 …件 ・ 新着 …件）と「…に確認」の行が、それぞれ何行に描かれたかが
 * 1行でない行の名前。pieces：ことばのまとまり（日付・時刻・「に確認」・「取得 …件 ・」・「新着 …件」）の途中で折り返したもの。
 * past：字が、その欄（td）か行（tr）の外に 0.5px より多く出ている所。cols：表の形のときの、欄の幅
 */
const sourceTableLines = page =>
  page.evaluate(() => {
    const t = document.querySelector('#v-about .about-tbl table');
    const stacked = getComputedStyle(t.querySelector('thead')).position === 'absolute';
    const linesOf = el => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const tops = [];
      for (const q of r.getClientRects()) if (q.width > 0 && !tops.some(y => Math.abs(y - q.top) < 3)) tops.push(q.top);
      return tops.length;
    };
    const out = { stacked, rows: 0, countLines: 0, dateLines: 0, lines: [], pieces: [], past: [], cols: [] };
    for (const tr of t.querySelectorAll('tbody tr')) {
      out.rows++;
      const name = tr.querySelector('td').innerText.trim();
      const cell = tr.querySelector('td[data-label="直近の確認"]');
      const count = cell.querySelector('.about-nw:not(.about-sub)');
      const date = cell.querySelector('.about-sub');
      if (count) out.countLines++;
      if (date) out.dateLines++;
      const many = [count, date].filter(e => e && linesOf(e) > 1).map(e => e.textContent);
      if (many.length) out.lines.push(`${name}：${many.join(' ／ ')}`);
      for (const p of cell.querySelectorAll('.about-pc')) if (linesOf(p) > 1) out.pieces.push(`${name}：「${p.textContent}」`);
      const row = tr.getBoundingClientRect();
      for (const td of tr.querySelectorAll('td')) {
        const box = td.getBoundingClientRect();
        const walk = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          // 読み上げだけの文（.sr。リンクの「（新しいタブで開きます）」など）は画面に描かれないので、測らない
          if (n.parentElement.closest('.sr') || !n.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) {
            const over = Math.max(r.right - box.right, r.right - row.right, box.left - r.left, row.left - r.left);
            if (over > 0.5) out.past.push(`${name}：「${n.textContent.trim()}」が ${Math.round(over * 10) / 10}px`);
          }
        }
      }
    }
    if (!stacked) out.cols = [...t.querySelectorAll('thead th')].map(th => Math.round(th.getBoundingClientRect().width));
    return out;
  });


/** このサイトについて：節と、たたんだ文・情報源ごとの記録・数と日時（ホームと同じ文）・節へのリンク */
async function walk(v) {
  const { where, data, today, F, visible, noise, go, noOverflow, text, count, hashNow, caseOf } = v;
  let page = await v.open();
  v.onPage(p => (page = p));
  // ホームの「データの新しさ」（下で、同じ数と日時かをくらべる）
  await page.waitForFunction(() => !(document.querySelector('#v-home .home-fresh') || {}).textContent?.includes('読み込んでいます'), null, { timeout: 8000 }).catch(() => undefined);
  const fresh = (await text('#v-home .home-fresh')).replace(/\s+/g, ' ');
  await go('about');
  // 大きなデータの収集の記録は、あとから読む。読み終わるまで待つ
  await page.waitForFunction(() => !(document.querySelector('#v-about .about-figs') || {}).textContent?.includes('読み込んでいます'), null, { timeout: 8000 }).catch(() => undefined);
  const aboutText = await text('#v-about');
  check(where, 'このサイトについて：数字の出どころ', aboutText.includes('数字と情報の出どころ') && !aboutText.includes('サンプル'), undefined);
  check(where, 'このサイトについて：ファイルの名前・応答の番号・英語の略語を出さない', !JARGON.test(aboutText), (aboutText.match(new RegExp(JARGON.source, 'g')) || []).slice(0, 5));
  const secIds = await page.locator('#v-about section.about-sec').evaluateAll(ss => ss.map(s => s.id));
  check(where, 'このサイトについて：節と、節へのリンク', JSON.stringify(secIds) === JSON.stringify(['about-sources', 'about-credits', 'about-rules', 'about-limits', 'about-privacy', 'about-apply']) && JSON.stringify(await page.locator('#v-about .about-toc a').evaluateAll(as => as.map(a => a.getAttribute('href')))) === JSON.stringify(secIds.map(id => '#about/' + id)), secIds);
  // 長い文は一行の見出しの下にたたみ、1回押せば読める
  const folds = await page.locator('#v-about .about-fd').evaluateAll(ds => ds.map(d => ({ open: d.open, head: d.querySelector('summary').innerText.trim(), h: Math.round(d.querySelector('summary').getBoundingClientRect().height) })));
  check(where, 'このサイトについて：できないこと・プライバシー・申請のわけは、一行の見出しの下にたたむ', folds.length >= 10 && folds.every(f => !f.open && f.head.length > 0 && f.head.length <= 32), folds.filter(f => f.open || !f.head || f.head.length > 32));
  // 規則で作るもの、AIが作るもの：1つ1行で、だれが作るかの印（規則・AI・人）を付ける。「AIに聞く」は、いまの答え方の印
  {
    const rules = await page.locator('#about-rules .about-fd').evaluateAll(ds =>
      ds.map(d => {
        const s = d.querySelector('summary');
        const lh = parseFloat(getComputedStyle(s).lineHeight) || 20;
        const text = [...s.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
        return { head: text, marks: [...s.querySelectorAll('.about-mk')].map(m => m.textContent), lines: Math.round((s.getBoundingClientRect().height - parseFloat(getComputedStyle(s).paddingTop) - parseFloat(getComputedStyle(s).paddingBottom)) / lh) };
      })
    );
    const chatRow = rules.find(r => r.head === '「AIに聞く」の答え');
    check(where, 'このサイトについて：規則とAIは、1つ1行で、だれが作るかの印つき', rules.length >= 6 && rules.every(r => r.marks.length >= 1 && r.marks.every(m => ['規則', 'AI', '人'].includes(m)) && r.lines <= 1) && !!chatRow && JSON.stringify(chatRow.marks) === JSON.stringify(['規則']), rules);
    // 段階は、題か説明に段階を言うことばがあるときと、閣議で決めた案件にだけ付ける（collector/src/classify.ts）。分からないときに付けないことを、ここでも言う
    const stageFold = page.locator('#about-rules .about-fd', { has: page.locator('summary', { hasText: '種類・分野・段階・重要度' }) });
    await stageFold.locator('summary').click();
    const stageBody = (await stageFold.locator('.about-fd-b').innerText()).trim();
    check(where, 'このサイトについて：段階は、分からないときは付けないと書いている', stageBody.includes('分からないときは付けません'), stageBody);
    await stageFold.locator('summary').click();
  }
  const firstLimit = page.locator('#about-limits .about-fd').first();
  await firstLimit.locator('summary').click();
  check(where, 'このサイトについて：見出しを1回押すと、本文が出る', await firstLimit.locator('.about-fd-b').isVisible(), undefined);
  await firstLimit.locator('summary').click();
  const budgetFold = page.locator('#about-credits .credit-docs', { has: page.locator('summary', { hasText: '使った資料' }) });
  if (await budgetFold.count()) {
    await budgetFold.locator('summary').click();
    const bf = await budgetFold.innerText();
    const docLinks = await budgetFold.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'このサイトについて：予算の数字の注と、使った資料（人が読むページへ）', bf.includes(data.budget.fy.dataNote) && docLinks.length === (data.budget.sources || []).length && docLinks.every(h => h.startsWith('https://') && !/\.(rss|rdf|xml)$|\/api\//.test(h)) && !JARGON.test(bf), docLinks.filter(h => !h.startsWith('https://') || /\.(rss|rdf|xml)$|\/api\//.test(h)));
    await budgetFold.locator('summary').click();
  } else skip(where, 'このサイトについて：予算の数字の注と、使った資料', '「使った資料」の欄が無い');
  if (data.run && data.run.sources.length) {
    // 情報源ごとの記録は、たたんである。開いてから読む
    check(where, 'このサイトについて：情報源ごとの記録は、たたんでおく', (await page.locator('#v-about .about-fold table').isVisible()) === false, undefined);
    await page.click('#v-about .about-fold > summary');
    const dsSources = data.datasets ? data.datasets.sources : [];
    const rowTexts = (await page.locator('#v-about table.tbl tbody tr').allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
    check(where, 'このサイトについて：収集元の表（政策の動き・補助金と、事業・目録）', rowTexts.length === data.run.sources.length + dsSources.length, rowTexts.length);
    // 手で取り込むもの（refresh: manual）は、取れた・失敗の印の代わりに「手で更新」と最後に取り込んだ日（失敗に数えない）
    const all = [...data.run.sources, ...dsSources];
    const manual = all.filter(s => s.refresh === 'manual').length;
    const ng = all.filter(s => !s.ok && s.refresh !== 'manual').length;
    // 定例の発表しか届いていない情報源：取れていて、一覧の項目のうち、収集の記録の開始の日（日本時間）までの直近14日のものが
    // 1件以上あり、どれも定例の発表（収集のまとめの注意と同じ決まり）。「取得できた」とは書かず、まとめでも「どれも取れています」に数えない
    const routineIdsOf = (run, items) => {
      const runDay = jst(run.startedAt).ymd;
      const inWindow = {};
      for (const u of items) if (u.sourceId !== 'curated' && daysUntil(u.date, runDay) <= 13) (inWindow[u.sourceId] = inWindow[u.sourceId] || []).push(u);
      return run.sources.filter(s => s.ok && s.refresh !== 'manual' && s.routine !== true && (inWindow[s.id] || []).length > 0 && inWindow[s.id].every(u => u.noise)).map(s => s.id);
    };
    const routineIds = routineIdsOf(data.run, data.updates.items);
    const marks = { fail: await count('#v-about .st.fail'), open: await count('#v-about .st.open'), manual: await count('#v-about table .about-manual'), routine: await count('#v-about table .st.soon') };
    check(where, 'このサイトについて：失敗した収集元の印（手で取り込むものは「手で更新」、定例の発表しか届いていないものは「定例の発表だけ」）', marks.fail === ng && marks.open === all.length - ng - manual - routineIds.length && marks.manual === manual && marks.routine === routineIds.length, { marks, ng, manual, routineIds });
    // データに、そういう情報源が無ければ、作った情報源で見る（情報源ごとの記録を開いた、作った場合の文脈で）
    const routineC = await caseOf(
      'このサイトについて：定例の発表しか届いていない情報源の行',
      routineIds.length ? { id: routineIds.join('・') } : null,
      () => cases.routineSource(data, iso => jst(iso).ymd),
      'データに、直近14日の項目がどれも定例の発表の情報源が無い',
      '#about',
      async () => {
        await page.waitForFunction(() => !(document.querySelector('#v-about .about-figs') || {}).textContent?.includes('読み込んでいます'), null, { timeout: 8000 }).catch(() => undefined);
        await page.click('#v-about .about-fold > summary');
      }
    );
    {
      const run = routineC.files ? routineC.files['runs/latest.json'] : data.run;
      const ids = routineC.files ? routineIdsOf(run, routineC.files['updates/latest.json'].items) : routineIds;
      const texts = routineC.files ? (await page.locator('#v-about table.tbl tbody tr').allInnerTexts()).map(t => t.replace(/\s+/g, ' ')) : rowTexts;
      const rows = ids.map(id => texts[run.sources.findIndex(s => s.id === id)] || '');
      check(where, 'このサイトについて：定例の発表しか届いていない情報源の行は「定例の発表だけ」（「取得できた」と書かない）', rows.length > 0 && rows.every(r => r.includes('定例の発表だけ') && r.includes('直近14日の発表は、どれも会見・人事などの定例のものです') && !r.includes('取得できた')), rows);
    }
    await routineC.done();
    // 掲載中の数は、政策の動きの一覧・さがすと同じ数え方（定例の発表を除く）。定例の発表は「ほかに、定例の発表 N件」と分けて言う
    const listed = {};
    const routineOf = {};
    for (const u of data.updates.items) {
      if (u.noise) routineOf[u.sourceId] = (routineOf[u.sourceId] || 0) + 1;
      else listed[u.sourceId] = (listed[u.sourceId] || 0) + 1;
    }
    const wrong = [];
    [...data.run.sources, ...dsSources].forEach((src, i) => {
      const row = rowTexts[i] || '';
      const n = (i < data.run.sources.length ? listed[src.id] || 0 : src.fetched).toLocaleString('ja-JP');
      if (src.ok && !row.includes(` ${n}件`)) wrong.push(`${src.id}: 掲載中 ${n}件 がない → ${row}`);
      const r = i < data.run.sources.length ? routineOf[src.id] || 0 : 0;
      if (r ? !row.includes(`ほかに、定例の発表 ${r.toLocaleString('ja-JP')}件`) : row.includes('定例の発表')) wrong.push(`${src.id}: 定例の発表 ${r}件 → ${row}`);
      if (src.ok && src.unchanged && (!row.includes('変化なし') || row.includes('取得 0件'))) wrong.push(`${src.id}: 変化なし → ${row}`);
      if (src.ok && !src.unchanged && !row.includes(`取得 ${src.fetched.toLocaleString('ja-JP')}件 ・ 新着 ${src.added.toLocaleString('ja-JP')}件`)) wrong.push(`${src.id}: 件数 → ${row}`);
      // 確認の日時は、集めた日時と同じ形（日・曜日・時刻と古さ：docs/dates.md）
      if (src.checkedAt && !row.includes(`${agoAt(src.checkedAt, today)}に確認`)) wrong.push(`${src.id}: 確認の日時 → ${row}`);
    });
    check(where, 'このサイトについて：情報源ごとの掲載中の件数、変化なし、確認の日時', wrong.length === 0, wrong.slice(0, 4));
    // 表のリンクは、人が読むページ（配信のファイルや機械が読む窓口ではなく）
    const tblLinks = await page.locator('#v-about table a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'このサイトについて：情報源のリンクは、人が読むページへ', tblLinks.length > 0 && tblLinks.every(h => h.startsWith('https://') && !/\.(rss|rdf|xml)$|\/api\//.test(h)), tblLinks.filter(h => /\.(rss|rdf|xml)$|\/api\//.test(h)));
    // 掲載中の数は右にそろえる（表の形のとき）。「直近の確認」は、描かれた行で測る：表の形では、件数の行と「…に確認」の行がそれぞれ1行。
    // 札の形では、ことばのまとまり（日付・時刻・「に確認」・「取得 …件 ・」・「新着 …件」）の途中では折り返さない。どちらも、字は欄と行の中
    const tblShape = await page.evaluate(() => {
      const num = document.querySelector('#v-about .about-tbl tbody td.about-num');
      return num ? getComputedStyle(num).textAlign : null;
    });
    const tblLines = await sourceTableLines(page);
    check(where, `このサイトについて：表の${tblLines.stacked ? '行は札の形' : '数は右そろえ'}`, tblLines.stacked || tblShape === 'right', { stacked: tblLines.stacked, align: tblShape });
    if (tblLines.stacked) check(where, 'このサイトについて：札の「直近の確認」は、日付・時刻・件数のまとまりの途中で折り返さない', tblLines.dateLines > 0 && tblLines.pieces.length === 0, { dated: tblLines.dateLines, pieces: tblLines.pieces.slice(0, 4) });
    else check(where, 'このサイトについて：表の「直近の確認」は、件数の行も「…に確認」の行も1行', tblLines.dateLines > 0 && tblLines.lines.length === 0, { dated: tblLines.dateLines, lines: tblLines.lines.slice(0, 4), cols: tblLines.cols });
    check(where, 'このサイトについて：情報源ごとの記録の字は、欄と行の中に収まる', tblLines.past.length === 0, tblLines.past.slice(0, 4));
    const figs = (await text('#v-about .about-figs')).replace(/\s+/g, ' ');
    const ids = new Set([...data.run.sources, ...dsSources].map(s => s.id));
    const runLines = [['政策の動き・補助金', data.run], ['事業・データの目録', data.datasets]].filter(x => x[1]).map(([label, rec]) => {
      const bad = rec.sources.filter(s => !s.ok).length;
      return `${label} ${groupAt(rec.sources, today)} ・ ${rec.sources.length}の情報源${bad ? `（${bad}つは取れませんでした）` : ''}`;
    });
    check(where, 'このサイトについて：情報源の数と、直近の収集（記録ごと。ホームと同じ文）', figs.includes(`情報源 ${ids.size.toLocaleString('ja-JP')}`) && runLines.every(l => figs.includes(l)) && figs.includes(`取れなかった情報源 ${ng}件`), { figs, runLines });
    // まとめの一言：定例の発表しか届いていない情報源があれば、その数を言い、「どれも取れています」とは言わない
    const routineSay = `${routineIds.length}つは、定例の発表しか届いていません`;
    check(
      where,
      'このサイトについて：まとめの一言は、定例の発表しか届いていない情報源を「どれも取れています」に数えない',
      routineIds.length ? figs.includes(routineSay) && !figs.includes('どれも取れています') : !figs.includes('定例の発表しか届いていません'),
      { figs, routineIds }
    );
    check(where, 'このサイトについて：ホームの「データの新しさ」と同じ数と日時', runLines.every(l => fresh.includes(l)), { fresh, runLines });
    const updCard = (await page.locator('#v-about .src-card').first().innerText()).replace(/\s+/g, ' ');
    // 数は、政策の動きの一覧・さがすの「政策の動き N件」と同じ（定例の発表を除く）。定例の発表の数は、分けて言う
    check(
      where,
      'このサイトについて：掲載中の動きは、読み込んだ一覧から、一覧・さがすと同じ数え方で数え、定例の発表は分けて言う',
      updCard.replace(/ /g, '').includes(`${visible.length.toLocaleString('ja-JP')}件を掲載中`) &&
        (noise ? updCard.replace(/ /g, '').includes(`${noise.toLocaleString('ja-JP')}件の定例の発表（人事・入札・会見など）は、ふだんは出しません`) : !updCard.includes('定例の発表')) &&
        updCard.includes(`新しく加わった動き ${data.run.totals.added.toLocaleString('ja-JP')}件`),
      updCard
    );
    // 事業と支出先の札：数は収集の記録の held から。手で取り込むもの（refresh: manual）は、失敗と書かず、最後に取り込んだ日を出す
    const realRs = data.datasets && data.datasets.sources.find(x => x.id === 'rs');
    if (realRs) {
      await page.waitForFunction(() => !(document.querySelectorAll('#v-about .src-card')[2] || {}).textContent?.includes('読み込んでいます'), null, { timeout: 8000 }).catch(() => undefined);
      const rsCard = (await page.locator('#v-about .src-card').nth(2).innerText()).replace(/\s+/g, ' ');
      const held = heldOf(data.datasets);
      const wantN = held && held.projects != null ? `事業と支出先${held.projects.toLocaleString('ja-JP')}の事業${held.payees != null ? `${held.payees.toLocaleString('ja-JP')}の支出先（法人）` : ''}` : null;
      check(where, 'このサイトについて：事業と支出先の札の数は、収集の記録の取り込んだ数', !!wantN && rsCard.replace(/ /g, '').startsWith(wantN), { rsCard, wantN });
      if (realRs.refresh === 'manual')
        check(where, 'このサイトについて：手で取り込むものは「手で更新」と最後に取り込んだ日（失敗とは書かない）', rsCard.includes(`手で更新 ・ 最後に取り込んだのは ${agoAt(realRs.lastOk || realRs.checkedAt, today)}`) && !rsCard.includes('失敗') && (await page.locator('#v-about .src-card').nth(2).getAttribute('data-failing')) === null, rsCard);
    } else skip(where, 'このサイトについて：事業と支出先の札の数は、収集の記録の取り込んだ数', '収集の記録（datasets.json）に、事業と支出先（rs）が無い');
    await noOverflow('about（記録を開く）');
  } else {
    check(where, 'このサイトについて：収集の記録がないときの表示', aboutText.includes('収集の記録は、まだありません') || aboutText.includes('収集の記録を読み込めませんでした'), undefined);
  }
  // 出典と利用の条件（行政事業レビュー・目録は、データに書いてある source と同じ名前。URL は折り返さないリンク）
  // （出典の URL のリンクには、読み上げだけの「（新しいタブで開きます）」が入る。画面に出る文として比べるので、それは除く。
  //  innerText は、隠した一言（position:absolute）の前後に改行を入れるので、まわりの空白ごと除く）
  const aboutSeen = aboutText.replace(/\s*（新しいタブで開きます）\s*/g, '');
  for (const file of [data.rs]) {
    if (!file || !file.source) continue;
    check(where, `このサイトについて：出典（${file.source.name}）`, aboutSeen.includes(`出典：${file.source.name}（${file.source.url}）`) && aboutSeen.includes(file.source.license), undefined);
  }
  const creditUrls = await page.locator('#about-credits a.credit-url').evaluateAll(as => as.map(a => ({ href: a.getAttribute('href'), lines: a.getClientRects().length, ws: getComputedStyle(a).whiteSpace })));
  check(where, 'このサイトについて：出典の URL は、折り返さないリンク', creditUrls.length === 2 && creditUrls.every(c => c.href.startsWith('https://') && c.lines === 1 && c.ws === 'nowrap'), creditUrls);
  // 書体を配らないビルド（VITE_YUKUE_FONTS=none）は、書体の使う条件の代わりに、配っていないと書く（src/views/AboutView.tsx の FONTS_SERVED）
  if (F.served(BASE)) check(where, 'このサイトについて：書体の使う条件', aboutText.includes('SIL Open Font License 1.1') && aboutText.includes('IBM Plex Sans JP'), undefined);
  else check(where, 'このサイトについて：書体を配らないビルドでは、配っていないと書く（書体の使う条件は出さない）', aboutText.includes('書体のファイルは配っていません') && !aboutText.includes('SIL Open Font License'), undefined);
  check(where, 'このサイトについて：提出は本人が行う（ログインの約束はしない）', aboutText.includes('提出は本人が行う') && aboutText.includes('登録もログインもいりません') && !aboutText.includes('ログインすると'), undefined);
  const aboutLinks = await page.locator('#v-about a[target="_blank"]').evaluateAll(as => as.map(a => a.getAttribute('href')));
  check(where, 'このサイトについて：外へのリンクは https だけ、新しいタブで', aboutLinks.length > 5 && aboutLinks.every(h => h.startsWith('https://')), aboutLinks.filter(h => !h.startsWith('https://')));
  // 節へ直接来る（#about/about-apply）：その節の見出しへ動き、節にフォーカスを移し、たたんだ「わけ」を開く
  await go('flow');
  await page.evaluate(() => {
    window.location.hash = 'about/about-apply';
  });
  await page.waitForSelector('section.view[data-view="about"]');
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'about-apply', null, { timeout: 4000 }).catch(() => undefined);
  const settle = async () => {
    // なめらかに動くので、止まるまで待つ
    for (let last = -1, i = 0; i < 40; i++) {
      await page.waitForTimeout(150);
      const y = await page.evaluate(() => scrollY);
      if (y === last) break;
      last = y;
    }
  };
  const lawPlace = () =>
    page.evaluate(() => ({
      focus: document.activeElement.id,
      top: Math.round(document.getElementById('about-apply').getBoundingClientRect().top),
      hdr: Math.round(document.querySelector('.hdr').getBoundingClientRect().bottom),
      atEnd: Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1,
      win: innerHeight,
      open: [...document.querySelectorAll('#about-apply details[data-deep]')].map(d => d.open)
    }));
  await settle();
  const lawAt = await lawPlace();
  // 見出しが上のナビのすぐ下に来る（ページの終わりまで動いたときは、節が画面の中に見えていればよい）
  const placed = p => p.focus === 'about-apply' && p.top >= p.hdr - 2 && (p.top <= p.hdr + 30 || (p.atEnd && p.top < p.win / 2));
  check(where, '#about/about-apply：申請の節へ動き、フォーカスを移す', placed(lawAt), lawAt);
  check(where, '#about/about-apply：たたんだ「提出は本人が行う」のわけを開く', lawAt.open.length === 1 && lawAt.open[0] && (await page.locator('#about-apply .about-fd-b').innerText()).includes('行政書士法'), lawAt.open);
  check(where, '#about/about-apply：ページの題は「このサイトについて」', (await page.title()) === VIEW_TITLES.about, await page.title());
  // アドレスがもう指している節を、目次でもう一度押す：# は変わらないが、その節へ動いてフォーカスを移す
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.activeElement && document.activeElement.blur && document.activeElement.blur();
  });
  await page.click('#v-about .about-toc a[href="#about/about-apply"]');
  await settle();
  const again = await lawPlace();
  check(where, '目次で、いまの節をもう一度押しても、その節へ動く', (await hashNow()) === '#about/about-apply' && placed(again), again);
  await noOverflow('about');
}

/*
 * ---------- このサイトについて：情報源ごとの記録の「直近の確認」を、表の形と札の形のどの幅でも ----------
 * 表の形（760・1180・1440・1920）：どの行も、件数の行（取得 …件 ・ 新着 …件）と「…に確認」の行がそれぞれ1行で、字は欄の中（欄は行の幅を保つ）。
 * 札の形（320・390）：日付・時刻・「に確認」・「取得 …件 ・」・「新着 …件」の途中では折り返さず、どの字も札の外に出ない（0.5px まで）
 */
async function sources(R) {
  const { browser, data } = R;
  if (!(data.run && data.run.sources.length)) {
    skip('このサイトについて（情報源ごとの記録）', '情報源ごとの記録：「直近の確認」の行の形', 'データに、情報源ごとの記録が無い');
  } else {
    for (const width of widths(320, 390, STEP.phone, STEP.dock, 1440, 1920)) {
      for (const scheme of SCHEMES) {
        const where = `このサイトについて（情報源ごとの記録）/${width}/${scheme}`;
        console.log(`\n== ${where} ==`);
        const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, deviceScaleFactor: 1, locale: 'ja-JP' });
        await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        await page.goto(BASE + '#about/about-sources');
        await page.waitForSelector('#v-about .about-fold > summary');
        await fontsSettled(page);
        await page.click('#v-about .about-fold > summary');
        await page.waitForSelector('#v-about .about-tbl tbody tr');
        await fontsSettled(page);
        const m = await sourceTableLines(page);
        const shape = width < STEP.table ? '札' : '表';
        check(where, `情報源ごとの記録は${shape}の形`, m.stacked === width < STEP.table, m.stacked);
        if (m.stacked) {
          check(where, '札の「直近の確認」：日付・時刻・「に確認」・件数のまとまりの途中で折り返さない', m.rows > 0 && m.dateLines > 0 && m.pieces.length === 0, { rows: m.rows, dated: m.dateLines, pieces: m.pieces.slice(0, 4) });
        } else {
          check(where, '表の「直近の確認」：どの行も、件数の行と「…に確認」の行がそれぞれ1行', m.rows > 0 && m.dateLines > 0 && m.countLines > 0 && m.lines.length === 0, { rows: m.rows, dated: m.dateLines, counted: m.countLines, lines: m.lines.slice(0, 4), cols: m.cols });
        }
        check(where, '情報源ごとの記録：どの行の字も、欄と行の中に収まる', m.past.length === 0, m.past.slice(0, 4));
        const o = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
        check(where, '横にはみ出さない', o.doc <= o.win, o);
        if (SHOTS && [320, 390, 1440].includes(width)) await page.locator('#v-about .about-tbl').screenshot({ path: path.join(SHOTS, `about-sources-${width}-${scheme}.png`) });
        check(where, 'コンソールにエラーがない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  }
}

/** 作ったデータ（checks/shared/made.cjs）で：情報源の数と、情報源ごとの記録 */
async function made(R) {
  const { today } = R;
  for (const size of SIZES) {
    const { where, page, go, noOverflow, synRun, synDatasets, done } = await openMade(R, size);
    // このサイトについて（情報源ごとの記録は、たたんだ表を開いて読む）
    await go('about');
    await page.click('#v-about .about-fold > summary');
    const about = await page.locator('#v-about').innerText();
    const aboutRows = (await page.locator('#v-about table.tbl tbody tr').allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
    check(where, '収集元：行の数と、失敗の印', aboutRows.length === 6 && (await page.locator('#v-about .st.fail').count()) === 3, aboutRows.length);
    check(where, '収集元：続けて失敗した回数と、最後に取得できた日時（応答の番号や英語のエラーは出さない）', aboutRows[1].includes('失敗') && aboutRows[1].includes('3回つづけて失敗') && !aboutRows[1].includes('HTTP') && !aboutRows[1].includes('503') && !aboutRows[1].includes('eeee') && aboutRows[1].includes(`最後に取得できたのは ${agoAt('2026-12-30T00:00:00.000Z', today)}`), aboutRows[1].slice(0, 160));
    check(where, '収集元：1回だけの失敗には、回数を出さない', aboutRows[2].includes('失敗') && !aboutRows[2].includes('時間切れ') && !aboutRows[2].includes('つづけて') && !aboutRows[2].includes('最後に取得'), aboutRows[2]);
    check(where, '収集元：変わっていないときは「変化なし」', aboutRows[3].includes('変化なし') && !aboutRows[3].includes('取得 0件') && aboutRows[3].includes(`${agoAt('2026-12-25T03:00:00.000Z', today)}に確認`), aboutRows[3]);
    check(where, '収集元：取り方の呼び名は、ふつうのことば', about.includes('新着の配信') && about.includes('ページの巡回') && about.includes('データの窓口') && aboutRows[5].includes('ファイルの取り込み') && !JARGON.test(about), (about.match(new RegExp(JARGON.source, 'g')) || []).slice(0, 5));
    check(where, '収集元：件数は桁区切り', aboutRows[0].includes('取得 1,234件 ・ 新着 5件') && aboutRows[0].includes(`${agoAt('2026-12-31T15:29:00.000Z', today)}に確認`), aboutRows[0]);
    // 掲載中は、一覧・さがすと同じく定例の発表を除いた数（読めた8件のうち、人事異動の1件を除いた7件）。定例の発表は分けて言う
    check(
      where,
      '収集元：掲載中の件数は、読み込んだ動きから、一覧と同じ数え方で数える（定例の発表は分けて言う）',
      aboutRows[0].includes(' 7件 ') && aboutRows[0].includes('ほかに、定例の発表 1件') && aboutRows[1].includes(' 0件 ') && !aboutRows[1].includes('定例の発表') && aboutRows[4].includes('ほかに、受付中の補助金 4件'),
      [aboutRows[0], aboutRows[4]]
    );
    check(where, '収集元：事業と目録の記録も同じ表に（失敗したときは件数を出さない）', aboutRows[5].includes('事業のファイル') && aboutRows[5].includes('2回つづけて失敗') && !aboutRows[5].includes('HTTP') && aboutRows[5].includes(`最後に取得できたのは ${agoAt('2026-12-01T00:00:00.000Z', today)}`) && aboutRows[5].includes('―'), aboutRows[5]);
    const figs = (await page.locator('#v-about .about-figs').innerText()).replace(/\s+/g, ' ');
    check(
      where,
      '収集元：まとめの数（情報源の数と取り方、取れなかった数、記録ごとの直近の収集は日本時間）',
      figs.includes('情報源 6 新着の配信 2・データの窓口 1・ページの巡回 2・ファイルの取り込み 1') &&
        figs.includes('取れなかった情報源 3件') &&
        figs.includes(`政策の動き・補助金 ${groupAt(synRun.sources, today)} ・ 5の情報源（2つは取れませんでした）`) &&
        figs.includes(`事業・データの目録 ${groupAt(synDatasets.sources, today)} ・ 1の情報源（1つは取れませんでした）`) &&
        !figs.includes('1,244'),
      figs
    );
    const srcCards = (await page.locator('#v-about .src-card').allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
    check(
      where,
      '収集元：政策の動きの札（掲載中は読み込んだ一覧から。定例の発表は分けて言う）',
      srcCards[0].replace(/ /g, '').includes('7件を掲載中') && srcCards[0].replace(/ /g, '').includes('1件の定例の発表（人事・入札・会見など）は、ふだんは出しません') && srcCards[0].includes('新しく加わった動き 5件'),
      srcCards[0]
    );
    {
      // 直近の収集が失敗しても、いま載せている事業の数は出す（収集の記録の held から。数MBの事業のファイルは読まない）
      await page.waitForFunction(() => /\d/.test((document.querySelectorAll('#v-about .src-card')[2] || {}).querySelector?.('.src-n')?.textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
      const rsCard = (await page.locator('#v-about .src-card').nth(2).innerText()).replace(/\s+/g, ' ');
      check(where, '収集元：事業の収集が失敗しても、載せている事業と支出先の数（held）は出し、失敗と書く', rsCard.replace(/ /g, '').startsWith('事業と支出先1,234の事業5,678の支出先（法人）') && rsCard.includes('直近の収集は失敗') && rsCard.includes('前に取り込んだものを載せています') && (await page.locator('#v-about .src-card').nth(2).getAttribute('data-failing')) === 'true', rsCard);
      // 表の行の「掲載中」も、札と同じ数（held）。失敗した回でも「―」にしない
      const rsRow = await page.locator('#v-about table tbody tr', { hasText: '事業のファイル' }).first().evaluate(tr => (tr.querySelector('.about-num')?.textContent || '').trim());
      check(where, '収集元：表の事業の行の「掲載中」は、札と同じ数（held。直近の収集が失敗していても）', rsRow === '1,234件', rsRow);
    }
    const srcLinks = await page.locator('#v-about table a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, '収集元：https のページだけリンクにする（配信のファイルは、そのサイトのトップへ。Jグランツは人が見るページへ）', JSON.stringify(srcLinks) === JSON.stringify(['https://example.go.jp/', 'https://www.jgrants-portal.go.jp/', 'https://rssystem.go.jp/download-csv']), srcLinks);
    const synLines = await sourceTableLines(page);
    check(where, '収集元：長い理由や大きな数でも、字は欄と行の中に収まる', synLines.past.length === 0, synLines.past.slice(0, 4));
    check(where, `収集元：大きな数でも、${synLines.stacked ? '札の「直近の確認」は、まとまりの途中で折り返さない' : '表の「直近の確認」は、件数の行も「…に確認」の行も1行'}`, synLines.stacked ? synLines.pieces.length === 0 : synLines.lines.length === 0, synLines.stacked ? synLines.pieces.slice(0, 4) : synLines.lines.slice(0, 4));
    await noOverflow('about（長い理由）');
    await done();
  }
}

/** 案件のファイルが無いとき・こわれているとき・中身が0件のとき（checks/shared/nofile.cjs）：読めなかったデータの知らせ */
async function noFile(R) {
  for (const reply of REPLIES) {
    const { where, empty, page, done } = await openNoFile(R, reply);
    if (!empty) {
      // 「このサイトについて」でも、ふつうの名前で伝え、そのファイルだけを読み直せる（ページを開き直して、読めない状態から見る。
      // アドレスの # のあとだけを変える goto は、同じページのままなので、いったん空のページへ）
      await page.goto('about:blank');
      await page.goto(BASE + '#about');
    } else
      await page.evaluate(() => {
        window.location.hash = 'about';
      });
    await page.waitForSelector('section.view[data-view="about"]');
    if (!empty) await page.waitForSelector('#v-about .about-miss');
    const about = await page.locator('#v-about').innerText();
    if (!empty)
      check(where, '読めないときは（ファイルが無いときも）「このサイトについて」で、ふつうの名前で伝え、そのファイルだけを読み直せる', about.includes('読み込めなかったデータ：ウォッチの案件（読み込めませんでした）') && !about.includes('matters.json') && !about.includes('まだありません') && (await page.locator('#v-about .about-miss button:has-text("もう一度読み込む")').count()) === 1 && (await page.locator('#v-about .about-miss button:has-text("ページを読み込み直す")').count()) === 0, about.slice(0, 400));
    else check(where, '中身が0件のときは、知らせずに動きから組み立てる', !about.includes('法案と予算の案件（') && !about.includes('matters.json'), undefined);
    await done();
  }
}

/** 受付中の補助金（Jグランツ）のファイルが読めないとき：読めなかったデータの知らせと、その札 */
async function failed(R) {
  const where = '読み込みの失敗';
  console.log(`\n== ${where}（受付中の補助金のファイルが無い） ==`);
  const { context, page } = await openNoGrants(R, 'about');
  const missText = await page.locator('#v-about').innerText();
  check(where, '読めなかったデータを「このサイトについて」に、ふつうの名前で出す（無いファイルも「読み込めませんでした」とし、読み直せる）', missText.includes('読み込めなかったデータ：受付中の補助金（読み込めませんでした）') && !missText.includes('jgrants.json') && !missText.includes('まだありません') && (await page.locator('#v-about .about-miss button').count()) === 1, missText.slice(0, 400));
  const jgCard = (await page.locator('#v-about .src-card').nth(1).innerText()).replace(/\s+/g, ' ');
  check(where, '受付中の補助金の札：数の代わりに、読み込めなかったと書く（0 とも「—」とも書かない）', jgCard.includes('読み込めませんでした') && !jgCard.includes('まだ集めていません') && !/—|\b0件/.test(jgCard), jgCard);
  await context.close();
}

/** まとめのファイルが、おくれて届く・読めないとき（checks/shared/late.cjs）：「このサイトについて」も、ファイルの今を読んでから答える */
async function late(R) {
  const { data } = R;
  const lateMatter = lateMatterOf(data);
  const where = 'データが届かない';
  /** 「このサイトについて」の「動きのまとめ」の行：印と、たたんだ本文 */
  const briefRow = page =>
    page.evaluate(() => {
      const d = [...document.querySelectorAll('#about-rules .about-fd')].find(x => [...x.querySelector('summary').childNodes].some(n => n.nodeType === 3 && n.textContent.trim() === '動きのまとめ'));
      return d ? { marks: [...d.querySelectorAll('.about-mk')].map(m => m.textContent), body: d.querySelector('.about-fd-b').textContent, state: (d.querySelector('.file-note') || {}).dataset?.state ?? null } : null;
    });
  for (const mode of ['waiting', 'failed']) {
    const { context, page, errors } = await openLate(R, mode, lateMatter);
    await page.goto(BASE + '#about/about-rules');
    await page.waitForSelector('section.view[data-view="about"]');
    if (mode === 'failed') await page.waitForSelector('#about-rules .file-note[data-state="failed"]', { timeout: 8000 }).catch(() => undefined);
    const row = await briefRow(page);
    check(
      where,
      `このサイトについて：まとめのファイルが${mode === 'waiting' ? '届くまで' : '読めなければ'}、「動きのまとめ」に作り方の印を付けず、${mode === 'waiting' ? '読み込んでいます' : '読めなかったと書いて読み直せる'}`,
      !!row && row.marks.length === 0 && row.state === mode && (mode === 'waiting' ? row.body.includes('動きのまとめを読み込んでいます…') : row.body.includes('動きのまとめを読み込めませんでした。') && row.body.includes('もう一度読み込む')) && !row.body.includes('規則で選んでいます'),
      row
    );
    check(where, `コンソールにエラーがない（このサイトについて・${mode}）`, errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

module.exports = { walk, sources, made, noFile, failed, late };

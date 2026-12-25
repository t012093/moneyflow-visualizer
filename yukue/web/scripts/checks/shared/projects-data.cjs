/**
 * 事業と支出先・1つの事業・1つの支出先が、データのとおりか（scripts/browser-check-projects.cjs が使う）。
 *   counts    数は、「もっと見る」で届く行の数。並びも、合計も、線の長さも（府省・主要経費・ことば・並べ方の組み合わせごと）
 *   ranks     府省ごと・主要経費ごとの合計と線の長さ（くわしい一覧の事業を足したもの）
 *   sheets    1つの事業：大きな数、支払ったお金、年度ごとの予算、文章（こまった形のシートも：支出先なし・金額なし・とても長い名前…）
 *   noSheet   公式のシートの行き先が無い事業（いまのデータには無いので、返事を作って見る）
 *   sums      1つの支出先：合計と件数、二重に数えることの断り、事業ごとの金額
 *   comeBack  一覧 → 1件 →「戻る」：さがしたことば・えらんだ条件・並べ方・見ていた所・フォーカスが残る
 *   trouble   ファイルが遅い・無い・こわれているとき：分かることばと、もう一度ためすボタン
 * くらべる数は、どれも、データのファイルからここで計算する（画面の計算は使わない）
 */

/** 文節の切れ目の印（目に見えない字）と空白を抜いた文 */
const tight = s => String(s).replace(/[\s\u200b]+/g, '');
const sumOf = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const byIdOf = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** 会計年度の名前（どの事業も令和にかかる前からあるので、平成も） */
const fy = y => (y >= 2019 ? `令和${y === 2019 ? '元' : y - 2018}年度` : `平成${y === 1989 ? '元' : y - 1988}年度`);

module.exports = ctx => {
  const { BASE, check, getJson, newPage, fontsSettled, tidy, fold, terms, num, fmtRate, yenText, paramsArg } = ctx;
  const minus = v => (v < 0 ? '−' + yenText(-v) : yenText(v));
  const money = v => (v == null ? '—' : minus(v));

  /** 1つのページで、アドレスだけを替えていく（読んだデータを使い回す） */
  const goTo = (page, hash) => page.evaluate(h => (location.hash = h), hash);

  let allDetails = null;
  /** くわしい中身のファイルを全部（事業のID → 中身） */
  async function details() {
    if (allDetails) return allDetails;
    const { index } = ctx.data();
    const n = Math.ceil(index.projects.length / index.shardSize);
    const files = await Promise.all(Array.from({ length: n }, (_, i) => getJson(`rs/detail/${String(i).padStart(3, '0')}.json`)));
    allDetails = new Map(files.flatMap(f => f.items).map(p => [p.id, p]));
    return allDetails;
  }

  /* ---------- 数と、届く行 ---------- */

  const change = p => (p.q == null ? null : p.q - p.b);
  const rateGroup = r => (r == null ? 2 : r > 100 ? 1 : 0);
  const ORDER = {
    budget: (a, b) => b.b - a.b || byIdOf(a, b),
    rate: (a, b) => rateGroup(a.r) - rateGroup(b.r) || (rateGroup(a.r) === 0 ? a.r - b.r : 0) || b.b - a.b || byIdOf(a, b),
    request: (a, b) => (change(a) == null) - (change(b) == null) || (change(b) ?? 0) - (change(a) ?? 0) || byIdOf(a, b)
  };
  const find = o => {
    const { rows } = ctx.data();
    const ts = terms(o.q || '');
    return rows.filter(r => (!o.m || r.p.m === o.m) && (!o.c || r.p.c === o.c) && (ts.every(t => r.folded.includes(t)) || r.p.id === o.q)).map(r => r.p);
  };

  /** 「もっと見る」を、無くなるまで押す。出てきた行の行き先を、出た順に（上から外した行も数える） */
  const pressAll = page =>
    page.evaluate(async () => {
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const seen = new Set();
      const take = () => document.querySelectorAll('#pjList .pj-list > li a.pj-row').forEach(a => seen.add(a.getAttribute('href')));
      take();
      let presses = 0;
      for (;;) {
        const b = document.querySelector('#pjList .feed-more:not(#pjEarlier) .btn');
        if (!b) return { hrefs: [...seen], presses, label: document.querySelector('#pjList .feed-more:not(#pjEarlier) .cap')?.textContent ?? '' };
        const before = document.querySelector('#pjList .pj-list > li:last-child a.pj-row').getAttribute('href');
        b.click();
        presses++;
        for (let i = 0; document.querySelector('#pjList .pj-list > li:last-child a.pj-row').getAttribute('href') === before; i++) {
          if (i > 300) return { hrefs: [...seen], presses, label: '押しても、行がふえない' };
          await frame();
        }
        take();
      }
    });

  /** 一覧の行の線：行き先と、線の枠の幅、それぞれの区切りの幅（px） */
  const lines = (page, sel) =>
    page.locator(sel).evaluateAll(lis =>
      lis.map(li => {
        const bar = li.querySelector('.pj-bar');
        return {
          to: li.querySelector('a')?.getAttribute('href') ?? '',
          yen: (li.querySelector('.k-amt')?.textContent ?? '').replace(/[\s\u200b]+/g, ''),
          row: li.getBoundingClientRect().width,
          box: bar ? bar.getBoundingClientRect().width : 0,
          parts: bar ? [...bar.children].map(i => i.getBoundingClientRect().width) : []
        };
      })
    );
  /** 線の長さが、金額 ÷ いちばん大きい金額 のとおりか（1px まで）。金額は区切りごとに（0 の区切りは描かない） */
  const badLines = (got, want, max) =>
    got
      .map((g, i) => {
        const parts = want[i].filter(v => v > 0).map(v => (v / max) * g.box);
        const ok = g.parts.length === parts.length && (!parts.length || Math.abs(g.box - g.row) <= 1) && parts.every((w, k) => Math.abs(g.parts[k] - w) <= 1);
        return ok ? null : { to: g.to, box: g.box, got: g.parts, want: parts };
      })
      .filter(Boolean);

  async function counts() {
    const { index, lite, ministryRank, corps } = ctx.data();
    const { context, page, errors } = await newPage({ width: 1440, height: 900 }, 'light');
    const byCount = [...index.categories].sort((a, b) => b.projects - a.projects);
    const big = ministryRank[0];
    const mid = ministryRank[Math.floor(ministryRank.length / 2)];
    // その府省の事業がいちばん多い主要経費（府省と主要経費の両方をえらんで、何件か残る組み合わせ）
    const catIn = m => byCount.map(c => ({ c: c.name, n: find({ m, c: c.name }).length })).sort((a, b) => b.n - a.n)[0].c;
    const lone = byCount.find(c => find({ m: mid.id, c: c.name }).length === 0);
    const combos = [
      {},
      { m: big.id },
      { m: mid.id, sort: 'request' },
      { c: byCount[1].name },
      { c: byCount[2].name, sort: 'rate' },
      { m: big.id, c: catIn(big.id) },
      { m: mid.id, c: catIn(mid.id), sort: 'rate' },
      { q: '子育て' },
      { q: '研修', sort: 'rate' },
      { q: '支援', m: big.id, sort: 'request' },
      { q: '介護 支援' },
      { q: 'ﾃﾞｼﾞﾀﾙ', sort: 'request' },
      { q: '事業', m: big.id, c: catIn(big.id), sort: 'rate' },
      { q: lite[0].id },
      // 府省と主要経費の名前でも（名前にそのことばが無い事業も）。IDの一部では当たらない
      { q: tidy(index.ministries.find(m => m.id === mid.id).name) },
      { q: byCount[2].name, m: big.id },
      { q: '3 介護' },
      { q: 'この名前の事業は無い' },
      ...(lone ? [{ m: mid.id, c: lone.name }] : [])
    ];
    await page.goto(BASE + '#projects');
    await page.waitForSelector('#pjList .pj-list > li');
    await fontsSettled(page);
    for (const o of combos) {
      const want = find(o).sort(ORDER[o.sort || 'budget']);
      const name = [o.q && `「${o.q}」`, o.m && index.ministries.find(m => m.id === o.m).name, o.c, { rate: '執行率の順', request: '要求の順' }[o.sort]].filter(Boolean).join('・') || '条件なし';
      const where = `件数 ${name}`;
      const arg = paramsArg(o);
      await goTo(page, 'projects' + (arg ? '/' + arg : ''));
      // 一覧が、この条件のものになるまで待つ（数と1件目がそろう。ちがうままなら、下の確かめで失敗に数える）
      await page
        .waitForFunction(
          ([n, first]) => {
            const got = document.querySelector('#pjList .k-cnt .n')?.textContent ?? '';
            return got === n && (document.querySelector('#pjList .pj-list a.pj-row')?.getAttribute('href') ?? '') === first;
          },
          [want.length ? num(want.length) : '', want.length ? '#project/' + want[0].id : ''],
          { timeout: 10000 }
        )
        .catch(() => undefined);
      const said = await page.locator('#pjList .k-cnt .n').allInnerTexts();
      const sum = (await page.locator('#pjList .pj-sum').allInnerTexts()).map(tight);
      if (!want.length) {
        check(where, '1件も無い条件：数も一覧も出さず、無いことと、条件を外すボタンを出す', said.length === 0 && sum.length === 0 && (await page.locator('#pjList .pj-list').count()) === 0 && (await page.locator('#pjList .nr').count()) === 1 && (await page.locator('#pjList .nr button').count()) >= 1, { said, sum });
        continue;
      }
      const g = sumOf(want, p => p.g);
      const s = sumOf(want, p => p.b - p.g);
      const wantSum = g + s > 0 ? [tight(`${fy(index.sheetYear)}の当初予算は、計 ${yenText(g + s)}${g > 0 && s > 0 ? `（一般会計 ${yenText(g)}・特別会計 ${yenText(s)}）` : ''}。`)] : [];
      check(where, '当初予算の合計は、あてはまる事業を足したもの', JSON.stringify(sum) === JSON.stringify(wantSum), { sum, wantSum });
      const shown = want.slice(0, 60);
      const seen = await lines(page, '#pjList .pj-list > li');
      const wrong = seen.filter((g, i) => g.yen !== (shown[i].b > 0 ? yenText(shown[i].b) : '当初予算なし'));
      check(where, '行の金額は、その事業のシートの年度の当初予算', seen.length === shown.length && wrong.length === 0, wrong.slice(0, 3));
      if (o.sort !== 'rate') {
        const bad = badLines(seen, shown.map(p => [p.g, p.b - p.g]), Math.max(...want.map(p => p.b)));
        check(where, '行の下の線の長さは、その行の予算 ÷ いちばん大きい予算（1px まで）', bad.length === 0, bad.slice(0, 3));
      }
      const got = await pressAll(page);
      const hrefs = want.map(p => '#project/' + p.id);
      const at = got.hrefs.findIndex((h, i) => h !== hrefs[i]);
      check(where, '見出しの数は、「もっと見る」で届く行の数。行は、データのとおりの順', said.join() === num(want.length) && got.hrefs.length === want.length && at < 0, { said, reached: got.hrefs.length, want: want.length, firstWrong: at, label: got.label });
    }

    // 支出先（法人）：法人名と法人番号（13桁の全部。区切ってもよい）でさがす。全部の法人（2万件ほど）は、押す回数が多すぎるので、さがした分で
    const cid = corps[0].id;
    const corpTerms = ['大学', '三菱', `${cid.slice(0, 4)}-${cid.slice(4)}`];
    for (const q of [...corpTerms, 'この名前の法人は無い', cid.slice(0, 5)]) {
      const want = corps.filter(c => c.id === q.replace(/-/g, '') || fold(tidy(c.n)).includes(fold(q)));
      const where = `件数 支出先「${q}」`;
      await goTo(page, 'projects/' + paramsArg({ tab: 'payees', q }));
      await page
        .waitForFunction(
          ([n, first]) => (document.querySelector('#pjList .k-cnt .n')?.textContent ?? '') === n && (document.querySelector('#pjList .pj-list a.pj-row')?.getAttribute('href') ?? '') === first,
          [want.length ? num(want.length) : '', want.length ? '#payee/' + want[0].id : ''],
          { timeout: 20000 }
        )
        .catch(() => undefined);
      const said = await page.locator('#pjList .k-cnt .n').allInnerTexts();
      if (!want.length) {
        check(where, '1つも無いことば：数も一覧も出さず、無いことと、ことばを消すボタンを出す', said.length === 0 && (await page.locator('#pjList .pj-list').count()) === 0 && (await page.locator('#pjList .nr button').count()) >= 1, said);
        const note = tight((await page.locator('#pjList .nr-note').allInnerTexts()).join());
        check(where, '法人番号の途中までの数字なら、13けたすべてが要ることを言う', note.includes('13けたすべて') === /^\d+$/.test(q), note);
        continue;
      }
      const seen = await lines(page, '#pjList .pj-list > li');
      const wrong = seen.filter((g, i) => g.yen !== (want[i].a > 0 ? yenText(want[i].a) : '金額の記載なし'));
      check(where, '行の金額は、その法人の記載された支出額の合計', wrong.length === 0, wrong.slice(0, 3));
      const bad = badLines(seen, want.slice(0, 60).map(c => [c.a]), Math.max(...want.map(c => c.a)));
      check(where, '行の下の線の長さは、その法人の合計 ÷ いちばん大きい合計（1px まで）', bad.length === 0, bad.slice(0, 3));
      const got = await pressAll(page);
      const at = got.hrefs.findIndex((h, i) => h !== '#payee/' + want[i]?.id);
      check(where, '見出しの数は、「もっと見る」で届く法人の数。並びは、合計の大きい順', said.join() === num(want.length) && got.hrefs.length === want.length && at < 0, { said, reached: got.hrefs.length, want: want.length, firstWrong: at });
    }
    check('件数', 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  /** 府省ごと・主要経費ごと：すべて開いた一覧を、事業を1件ずつ足したものとくらべる */
  async function ranks() {
    const { index, lite } = ctx.data();
    for (const width of [1440, 390]) {
      const { context, page, errors } = await newPage({ width, height: 900 }, 'light');
      await page.goto(BASE + '#projects');
      await page.waitForSelector('#pjRankC > li');
      await fontsSettled(page);
      const group = key => {
        const map = new Map();
        for (const p of lite) {
          const x = map.get(p[key]) ?? { n: 0, g: 0, s: 0 };
          map.set(p[key], { n: x.n + 1, g: x.g + p.g, s: x.s + (p.b - p.g) });
        }
        return map;
      };
      const byM = group('m');
      const byC = group('c');
      const mins = index.ministries.map(m => ({ id: m.id, name: m.name, ...(byM.get(m.id) ?? { n: 0, g: 0, s: 0 }) }));
      // 主要経費は、一般会計の予算を分けた区分なので、特別会計は入れない
      const cats = index.categories.map(c => ({ name: c.name, ...(byC.get(c.name) ?? { n: 0, g: 0 }), s: 0 }));
      const max = Math.max(...mins.map(x => x.g + x.s), ...cats.map(x => x.g));
      for (const [id, title, want] of [
        ['pjRankM', '府省ごと', mins],
        ['pjRankC', '主要経費ごと', cats]
      ]) {
        const where = `${title}（幅${width}）`;
        const all = page.locator(`#${id}S .pj-all`);
        if (await all.count()) await all.click();
        await page.waitForFunction(([i, n]) => document.querySelectorAll(`#${i} > li`).length === n, [id, want.length], { timeout: 5000 }).catch(() => undefined);
        const got = await page.locator(`#${id} > li`).evaluateAll(lis => lis.map(li => ({ name: li.querySelector('.pj-rank-n').textContent, n: li.querySelector('.k-sub').textContent, v: li.querySelector('.pj-rank-v').textContent })));
        const order = [...want].sort((a, b) => b.g + b.s - (a.g + a.s) || (id === 'pjRankM' ? byIdOf(a, b) : b.n - a.n));
        const bad = order.map((w, i) => ({ got: got[i], want: { name: w.name, n: `${num(w.n)}事業`, v: yenText(w.g + w.s) } })).filter(x => !x.got || tight(x.got.name) !== tight(x.want.name) || tight(x.got.n) !== tight(x.want.n) || tight(x.got.v) !== tight(x.want.v));
        check(where, '名前・事業の数・予算の合計は、事業を1件ずつ足したもの。大きい順に、どれも抜けずに', got.length === want.length && bad.length === 0, bad.slice(0, 3));
        const off = badLines(await lines(page, `#${id} > li`), order.map(w => [w.g, w.s]), max);
        check(where, '線の長さは、合計 ÷ 2つの順位でいちばん大きい合計（1px まで）', off.length === 0, off.slice(0, 3));
      }
      check(`順位（幅${width}）`, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- 1つの事業 ---------- */

  /** 年度ごとの行（[年度, 当初, 補正, 繰越し, 予備費など, 使えたお金, 使ったお金, 執行率, 翌年度の要求]）を、画面に出る数に */
  const yearsOf = p =>
    [...p.years]
      .sort((a, b) => a[0] - b[0])
      .map(([year, initial, extra, carried, reserve, avail, spent, rate, request]) => {
        const all = initial + extra + carried + reserve;
        // 使えたお金が0なのに使ったお金がある年度は、使えたお金を「—」にする
        const available = avail === 0 && spent > 0 ? null : (avail ?? (all > 0 ? all : null));
        return { year, initial, extra, carried, reserve, available, spent, request, rate: rate ?? (available > 0 && spent != null ? Math.round((spent / available) * 1000) / 10 : null) };
      });
  const doubt = r => r.rate != null && r.rate > 100;

  /** 帯に出る数（名前・金額・添えることばの始まり） */
  function figuresOf(p, lite, sheetYear) {
    const ys = yearsOf(p);
    const now = ys.find(r => r.year === sheetYear);
    const last = [...ys].reverse().find(r => r.spent != null);
    const out = [];
    if (now && now.initial > 0) {
      const g = lite.b === now.initial ? lite.g : null;
      const notes = g == null ? [] : g > 0 && g < lite.b ? [`一般会計 ${yenText(g)}`, `特別会計 ${yenText(lite.b - g)}`] : g === 0 ? [`特別会計${p.accounts.some(a => a !== '一般会計') ? `（${p.accounts.filter(a => a !== '一般会計').join('・')}）` : ''}だけでまかなう`] : [];
      out.push([`${fy(sheetYear)}の当初予算`, yenText(now.initial), notes.join('')]);
    } else if (now && now.available > 0) out.push([`${fy(sheetYear)}に使えるお金（補正・繰越しなど）`, yenText(now.available), '当初予算はありません']);
    if (last) out.push([`${fy(last.year)}に使ったお金`, yenText(last.spent), doubt(last) ? 'シートの数字が合いません' : last.rate != null ? `使えたお金の${fmtRate(last.rate)}（執行率）` : '執行率の記載なし']);
    if (now && now.request != null) out.push([`${fy(sheetYear + 1)}の要求`, yenText(now.request), null]);
    return out.map(f => f.map(x => (x == null ? null : tight(x))));
  }

  /** 支出先を、府省から直接とその先に分けて、法人（無ければ名前）ごとにまとめる */
  function groupsOf(p) {
    const map = new Map();
    for (const x of p.payees) {
      const key = `${x.direct ? 'd' : 'f'}:${x.corp ?? tidy(x.name)}`;
      const g = map.get(key) ?? { direct: x.direct, name: tidy(x.name), amount: 0, rows: 0, others: [] };
      g.amount += x.amount;
      g.rows++;
      if (fold(x.name).replace(/ /g, '') !== fold(g.name).replace(/ /g, '')) g.others.push(tidy(x.name));
      map.set(key, g);
    }
    const order = (a, b) => b.amount - a.amount || (a.name < b.name ? -1 : 1);
    const all = [...map.values()];
    return [...all.filter(g => g.direct).sort(order), ...all.filter(g => !g.direct).sort(order)];
  }

  /** データの中から、形のちがう事業を1つずつ（無い形は、確かめの中で失敗に数える） */
  async function kindsOfSheet() {
    const { index } = ctx.data();
    const all = await details();
    const y0 = index.sheetYear;
    const lite = new Map(index.projects.map(p => [p.id, p]));
    const list = [...all.values()].filter(p => lite.has(p.id));
    const paid = p => p.payees.some(x => x.amount > 0);
    const bare = p => figuresOf(p, lite.get(p.id), y0).length === 0;
    const spentIn = p => yearsOf(p).some(r => r.spent != null);
    const longest = (xs, f) => xs.reduce((a, b) => (f(b) > f(a) ? b : a), xs[0]);
    const find = f => list.find(f);
    return {
      'ふつうの事業': find(p => figuresOf(p, lite.get(p.id), y0).length === 3 && p.payees.length > 5 && p.payees.some(x => !x.direct)),
      '一般会計と特別会計の両方': find(p => { const l = lite.get(p.id); return l.g > 0 && l.g < l.b; }),
      '特別会計だけ': find(p => { const l = lite.get(p.id); return l.b > 0 && l.g === 0 && spentIn(p); }),
      '当初予算が0で、補正などがある': find(p => { const r = yearsOf(p).find(x => x.year === y0); return r && !(r.initial > 0) && r.available > 0; }),
      '終わった年度に、使ったお金の記載が無い': find(p => spentIn(p) && yearsOf(p).some(r => r.year < y0 && r.available > 0 && r.spent == null)),
      '前からの事業で、使ったお金の記載が1つも無い': find(p => !spentIn(p) && p.start != null && p.start < y0 && yearsOf(p).some(r => r.available > 0)),
      'シートの年度からの事業': find(p => !spentIn(p) && p.start === y0 && yearsOf(p).some(r => r.available > 0)),
      'シートの年度の数も使ったお金も無いが、支出先の金額はある': find(p => bare(p) && paid(p)),
      'シートの年度の数も使ったお金も無いが、前の年度の金額はある': find(p => bare(p) && !paid(p) && yearsOf(p).some(r => r.available > 0 || r.request > 0)),
      '金額が1つも無い': find(p => bare(p) && !paid(p) && !yearsOf(p).some(r => r.available > 0 || r.request > 0)),
      '年度の行が1つも無い': find(p => p.years.length === 0),
      '支出先が1つも無い': find(p => p.payees.length === 0 && spentIn(p)),
      '支出先は、その先（再委託など）だけ': find(p => p.payees.length > 0 && p.payees.every(x => !x.direct)),
      '支出先は、名前だけ': find(p => p.payees.length > 0 && !paid(p)),
      '同じ支出先への記載が、いくつもある': find(p => groupsOf(p).length < p.payees.length),
      '同じ法人番号に、別の名前がいくつもある（1つの府省の局など）': find(p => groupsOf(p).some(g => new Set(g.others).size > 5)),
      '同じ法人番号に、別の名前の記載がある': all.get('018657') ?? find(p => groupsOf(p).some(g => g.others.length)),
      'シートに「その他」とまとめて書かれた支出先がある': find(p => p.payees.some(x => x.name === 'その他' && x.direct) && spentIn(p)),
      '使えたお金が0なのに、使ったお金がある年度がある': find(p => p.years.some(y => y[5] === 0 && y[6] > 0)),
      'マイナスの補正予算がある': find(p => p.years.some(y => y[2] < 0)),
      'いちばん長い名前': longest(list, p => tidy(p.name).length),
      '支出先の名前がいちばん長い': longest(list, p => Math.max(0, ...p.payees.map(x => tidy(x.name).length))),
      '目的の文がいちばん長い': longest(list, p => (p.purpose || '').length)
    };
  }

  /** 画面から、1つの事業の中身を読む */
  const readSheet = page =>
    page.evaluate(() => {
      const t = el => (el ? el.textContent.replace(/[\s\u200b]+/g, '') : null);
      const w = el => el.getBoundingClientRect().width;
      const v = document.querySelector('#v-project');
      const main = v.innerText;
      return {
        title: v.querySelector('.pj-title').textContent,
        meta: [...v.querySelectorAll('.pj-meta > li')].map(t),
        figs: [...v.querySelectorAll('.pj-keys .pj-figs > div')].map(d => [t(d.querySelector('dt')), t(d.querySelector('.pj-yen')), t(d.querySelector('.pj-fig-s')) ?? '']),
        none: t(v.querySelector('.pj-none')),
        flow: [...v.querySelectorAll('.pj-fb')].map(f => ({ name: t(f.querySelector('.pj-fb-l b')), yen: t(f.querySelector('.pj-fb-v')), w: w(f.querySelector('.pj-fb-s')), box: w(f) })),
        flowText: t(v.querySelector('#pjFlow .k-text')),
        payN: t(v.querySelector('#pjPay .k-cnt .n')),
        payText: t(v.querySelector('#pjPay .k-text')),
        payNote: t(v.querySelector('#pjPay .k-side > .k-note')) || '',
        payLists: [...v.querySelectorAll('#pjPay .pj-pl-n')].map(t),
        payees: [...v.querySelectorAll('#pjPay .pj-pg')].map(li => ({
          name: [...li.querySelector('h4').childNodes].filter(n => !(n.nodeType === 1 && n.classList.contains('pj-no'))).map(n => n.textContent).join('').trim(),
          yen: t(li.querySelector('.k-amt .pj-yen')),
          none: t(li.querySelector('.k-amt.is-none')),
          sub: t(li.querySelector('.k-sub')) ?? '',
          others: [...li.querySelectorAll('.pj-ct-o')].map(t),
          share: t(li.querySelector('.pj-share')),
          box: li.querySelector('.pj-bar') ? w(li.querySelector('.pj-bar')) : null,
          bar: li.querySelector('.pj-bar i') ? w(li.querySelector('.pj-bar i')) : null
        })),
        years: [...v.querySelectorAll('.pj-yr')].map(y => {
          const [a, s] = [...y.querySelectorAll('.pj-yr-t')];
          const cells = [...y.querySelector('.pj-yr-b').children];
          return { year: t(y.querySelector('.pj-yr-l')), avail: t(cells[2]), spent: t(cells[5]), box: w(a), wa: w(a.firstElementChild), ws: w(s.firstElementChild) };
        }),
        yearsSaid: v.querySelector('.pj-years')?.getAttribute('aria-label') ?? '',
        table: [...v.querySelectorAll('.pj-tbl tbody tr')].map(tr => [...tr.children].map(c => t(c.querySelector('small') ? c.firstChild : c))),
        texts: [...v.querySelectorAll('.pj-clamp-w')].map(c => [t(c.querySelector('h3')), c.querySelector('.pj-text').textContent]),
        tags: [...v.querySelectorAll('.pj-tags > div')].map(d => t(d)),
        heads: [...v.querySelectorAll('h1, h2')].map(t),
        yet: (main.match(/まだなし|まだ使った/g) || []).length,
        odd: (main.match(/undefined|NaN|null|\[object|Infinity/g) || []).join(),
        empty: [...v.querySelectorAll('a, button, h2, h3, h4, dd, td')].filter(e => e.getClientRects().length && !e.textContent.trim()).map(e => e.outerHTML.slice(0, 80)),
        over: document.documentElement.scrollWidth - innerWidth
      };
    });

  /** 行の名前とちがう名前の記載があるときのことば（2つ以上なら、いくつの名前か） */
  const mixedSay = g => {
    const n = new Set(g.others.map(x => fold(x).replace(/ /g, ''))).size;
    return n ? `ほかの${n > 1 ? `${n}${n < 10 ? 'つ' : '個'}の` : ''}名前の記載を含む` : '';
  };

  /** 1つの事業の画面が、そのシートのとおりか */
  function compareSheet(where, p, got) {
    const { index } = ctx.data();
    const y0 = index.sheetYear;
    const lite = index.projects.find(x => x.id === p.id);
    const ys = yearsOf(p);
    const figs = figuresOf(p, lite, y0);
    check(where, '名前と、局と、予算事業ID', got.title === tidy(p.name) && got.meta.some(m => m.includes(p.id)) && (!p.bureau || got.meta.includes(tight(p.bureau))), { title: got.title, meta: got.meta });
    check(where, '帯の数は、シートのとおり（シートの年度の予算・使ったお金・次の年度の要求）', got.figs.length === figs.length && figs.every((f, i) => f[0] === got.figs[i][0] && f[1] === got.figs[i][1] && (f[2] == null || f[2] === got.figs[i][2])), { got: got.figs, want: figs });
    const paid = p.payees.some(x => x.amount > 0);
    const elsewhere = paid || ys.some(r => r.available > 0 || r.spent > 0 || r.request > 0);
    check(where, '帯に数が無いときだけ、無いことを言う（ほかの金額があるシートでは「金額の記載がない」とは言わない）', figs.length ? got.none === null : got.none === (elsewhere ? `このシートには、${fy(y0)}の予算と、使ったお金の記載がありません。` : 'このシートには、金額の記載がありません。'), { none: got.none, elsewhere });

    // お金のゆくえ：使ったお金のある、いちばん新しい年度
    const last = [...ys].reverse().find(r => r.spent != null);
    const groups = groupsOf(p);
    const listed = sumOf(groups.filter(g => g.direct), g => g.amount);
    if (last) {
      const avail = last.available > 0 ? last.available : null;
      const split = last.year === y0 - 1 && !doubt(last) && listed > 0 && last.spent > 0 && listed <= last.spent * 1.01;
      // 一覧に載っていない分（使ったお金の1%をこえるとき）までで1本
      const third = split ? (last.spent - listed > last.spent * 0.01 ? last.spent : listed) : 0;
      const scale = Math.max(avail ?? 0, last.spent, third);
      const want = [...(avail ? [['使えたお金', avail, avail]] : []), ['使ったお金', last.spent, Math.max(last.spent, avail ?? 0)], ...(split ? [['支出先', listed, third]] : [])];
      check(where, 'お金のゆくえ：使えたお金・使ったお金・支出先の金額', JSON.stringify(got.flow.map(f => [f.name, f.yen])) === JSON.stringify(want.map(([n, v]) => [n, yenText(v)])), { got: got.flow, want });
      check(where, 'お金のゆくえ：線の長さは、同じ目盛りで金額のとおり（1px まで）', got.flow.length === want.length && got.flow.every((f, i) => Math.abs(f.w - (scale > 0 ? (want[i][2] / scale) * f.box : 0)) <= 1), { got: got.flow, want, scale });
    } else {
      const fresh = p.start != null && p.start >= y0 && !ys.some(r => r.year < y0 && r.available > 0);
      check(where, 'お金のゆくえ：使ったお金の記載が無いことを言う（「まだ」と言うのは、シートの年度からの事業だけ）', got.flow.length === 0 && !!got.flowText && got.flowText.includes('使ったお金（執行額）の記録がありません。') && got.flowText.includes('まだ') === fresh, { text: got.flowText, start: p.start });
    }

    // 支出先
    check(where, '支出先の数は、並ぶ行の数（無ければ、数を出さずに、記載が無いことを言う）', p.payees.length ? got.payN === num(groups.length) && got.payLists.join() === [groups.filter(g => g.direct), groups.filter(g => !g.direct)].filter(l => l.length).map(l => `${num(l.length)}件`).join() : got.payN === null && got.payText === 'このシートには、支出先の記載がありません。', { n: got.payN, lists: got.payLists, text: got.payText, want: groups.length });
    if (p.payees.length) check(where, 'シートの記載の数が、行の数とちがうときだけ、1行にまとめていると言う', groups.length < p.payees.length ? got.payNote.includes(`シートの${num(p.payees.length)}件の記載を、支出先ごとに1行にまとめています。`) : !got.payNote.includes('まとめています'), { note: got.payNote, rows: groups.length, entries: p.payees.length });
    const names = JSON.stringify(got.payees.map(x => tight(x.name))) === JSON.stringify(groups.map(g => tight(g.name === 'その他' ? 'その他（シートに、この名前でまとめて書かれた分）' : g.name)));
    check(
      where,
      '行の名前とちがう名前の記載は、行でそう言い、契約の中身に、シートの名前を出す',
      groups.every((g, i) => got.payees[i] && (got.payees[i].sub.match(/ほかの(?:\d+[つ個]の)?名前の記載を含む/)?.[0] ?? '') === mixedSay(g) && JSON.stringify([...got.payees[i].others].sort()) === JSON.stringify(g.others.map(n => tight('シートの名前：' + n)).sort())),
      { want: groups.filter(g => g.others.length), got: got.payees.map(x => [x.sub, x.others]).slice(0, 6) }
    );
    check(where, '支出先の並びと、支払われた金額（同じ支出先への契約は足す。金額が無ければ「0円」とは言わない）', names && groups.every((g, i) => (g.amount > 0 ? got.payees[i].yen === yenText(g.amount) : got.payees[i].yen === null) && (g.amount > 0 || !paid || got.payees[i].none === '金額の記載なし')), { got: got.payees.map(x => [x.name, x.yen, x.none]).slice(0, 4), want: groups.slice(0, 4) });
    const pr = ys.find(r => r.year === y0 - 1);
    const spent = pr && pr.spent != null && !doubt(pr) ? pr.spent : null;
    const top = Math.max(0, ...p.payees.map(x => x.amount));
    const max = Math.max(spent ?? 0, top);
    const offBars = got.payees.filter((x, i) => groups[i] && groups[i].amount > 0 && !(Math.abs(x.bar - Math.min(1, groups[i].amount / max) * x.box) <= 1));
    check(where, '支出先の下の線の長さは、金額 ÷ 使ったお金（記載が無い・合わないときは、いちばん大きい支払い）（1px まで）', offBars.length === 0, { max, bad: offBars.slice(0, 3) });
    const base = spent > 0 && listed <= spent * 1.01 ? Math.max(spent, listed) : null;
    const offShare = got.payees.filter((x, i) => {
      const g = groups[i];
      if (!g) return true;
      const has = base != null && g.amount > 0 && g.amount <= spent * 1.01;
      const pct = has ? (g.amount / base) * 100 : 0;
      return (x.share ?? '') !== (has ? (pct < 0.05 ? '0.1%未満' : fmtRate(pct)) : '');
    });
    check(where, '支出先の割合は、使ったお金に対するもの（くらべられないときは出さない）', offShare.length === 0, { base, bad: offShare.slice(0, 3) });

    // 年度ごとの予算
    const live = ys.filter(r => r.available > 0 || r.spent != null);
    const cap = Math.max(0, ...live.map(r => Math.max(r.available ?? 0, doubt(r) ? 0 : (r.spent ?? 0)))) || Math.max(0, ...live.map(r => r.spent ?? 0));
    const px = (v, box) => (v > 0 && cap > 0 ? Math.max(1, Math.min(1, v / cap) * box) : 0);
    const word = r => (r.year >= y0 ? 'まだなし' : '記録なし');
    check(where, '年度ごとの、使えたお金と使ったお金（書かれていない年度は、終わっていれば「記録なし」、シートの年度なら「まだなし」）', JSON.stringify(got.years.map(y => [y.year, y.avail, y.spent])) === JSON.stringify(live.map(r => [fy(r.year), money(r.available), r.spent != null ? yenText(r.spent) : word(r)])), got.years);
    check(where, '年度ごとの線の長さは、同じ目盛りで金額のとおり（1px まで）', got.years.every((y, i) => live[i] && Math.abs(y.wa - px(live[i].available, y.box)) <= 1 && Math.abs(y.ws - px(live[i].spent, y.box)) <= 1), { cap, got: got.years });
    check(where, '年度ごとの内訳の表は、シートの行のとおり', !live.length ? got.table.length === 0 : JSON.stringify(got.table) === JSON.stringify(ys.map(r => [fy(r.year), money(r.available), money(r.spent), doubt(r) ? '合わない' : r.rate != null ? fmtRate(r.rate) : '—', money(r.initial), money(r.extra), money(r.carried), money(r.reserve), money(r.request)])), got.table.slice(-2));
    const mayYet = live.some(r => r.year >= y0 && r.spent == null) || (!last && p.start >= y0);
    check(where, '「まだ」と言うのは、まだのときだけ（読み上げの文も）', mayYet || (got.yet === 0 && !got.yearsSaid.includes('まだ')), { yet: got.yet, said: got.yearsSaid });

    // 文章と区分
    const want = [['目的', p.purpose], ['概要', p.overview]].filter(([, x]) => x).map(([k, x]) => [k, x.trim()]);
    check(where, '目的と概要は、シートの文のまま', JSON.stringify(got.texts) === JSON.stringify(want), got.texts.map(([k, x]) => [k, x.length]));
    check(where, '主要経費・事業区分・進め方は、シートのとおり', [p.cats.join(''), p.kind, p.methods.join('・')].filter(Boolean).every(x => got.tags.some(g => g.includes(tight(x)))), got.tags);
    check(where, '画面の形がくずれない（見出し・空の所・機械のことば・横のはみ出し）', got.odd === '' && got.empty.length === 0 && got.over <= 0 && ['お金のゆくえ', '支出先', 'もとの資料と検索'].every(h => got.heads.includes(h)) && got.heads.includes('予算と執行の推移') === live.length > 0, { odd: got.odd, empty: got.empty.slice(0, 3), over: got.over, heads: got.heads });
  }

  /** 1つの事業を開き、内訳の表と、あいた所をそろえてから読む */
  async function openSheet(page, p) {
    await goTo(page, 'project/' + p.id);
    await page.waitForFunction(([id, name]) => location.hash === '#project/' + id && document.querySelector('#v-project .pj-title')?.textContent === name && document.querySelector('#v-project .pj-meta')?.textContent.includes(id), [p.id, tidy(p.name)]);
    const fold = page.locator('#v-project .pj-tbl .k-fold-t[aria-expanded="false"]');
    if (await fold.count()) await fold.click();
    // ほかの名前の記載がある行は、契約の中身を開いてから読む（閉じているあいだは、中身を文書に置かない）
    for (const b of await page.locator('#pjPay .pj-pg', { has: page.locator('.k-sub', { hasText: '名前の記載を含む' }) }).locator('button[aria-expanded="false"]').all().then(l => l.reverse())) await b.click();
    await fontsSettled(page);
    return readSheet(page);
  }

  async function sheets() {
    const kinds = await kindsOfSheet();
    for (const width of [1440, 390]) {
      const { context, page, errors } = await newPage({ width, height: 900 }, 'light');
      await page.goto(BASE + '#projects');
      await page.waitForSelector('#pjList .pj-list > li');
      for (const [kind, p] of Object.entries(kinds)) {
        const where = `${kind}${p ? ` ${p.id}` : ''}（幅${width}）`;
        if (!p) {
          check(where, 'この形の事業がデータにある', false);
          continue;
        }
        compareSheet(where, p, await openSheet(page, p));
      }
      check(`1つの事業（幅${width}）`, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /** 公式のシートの行き先が無い事業と、名前のほかに何も書かれていない事業。いまのデータには1件も無いので、返事を作って見る */
  async function noSheet() {
    const all = await details();
    const { index } = ctx.data();
    const list = [...all.values()];
    check('シートの無い事業', 'いまのデータでは、どの事業にも公式のシートの行き先がある', list.every(p => /^https:\/\//.test(p.sheet ?? '')), list.filter(p => !p.sheet).length);
    // シートへ案内する所がぜんぶ出る事業：合わない年度があり、一覧の外にも支出先がある
    const base = list.find(p => p.payeeCount > p.payees.length && yearsOf(p).some(r => r.year === index.sheetYear - 1 && doubt(r)));
    if (!base) return check('シートの無い事業', '合わない年度があって、一覧の外にも支出先がある事業がデータにある', false);
    const only = { ...base, sheet: null, url: null, bureau: '', cats: [], kind: '', start: null, end: null, methods: [], accounts: [], purpose: '', overview: '', years: [], payees: [], payeeCount: 0 };
    for (const [name, made] of [
      ['行き先が空', { ...base, sheet: null }],
      ['行き先が https ではない', { ...base, sheet: 'javascript:alert(1)' }],
      ['名前のほかに、何も書かれていない', only]
    ]) {
      const where = `シートの無い事業（${name}）`;
      const { context, page, errors } = await newPage({ width: 390, height: 900 }, 'light');
      await context.route('**/data/rs/detail/*.json', async route => {
        const res = await route.fetch();
        const file = await res.json();
        file.items = file.items.map(p => (p.id === base.id ? made : p));
        await route.fulfill({ response: res, json: file });
      });
      await page.goto(BASE + '#project/' + base.id);
      await page.waitForSelector('#v-project .pj-title');
      compareSheet(where, made, await openSheet(page, made));
      const left = await page.locator('#v-project a').evaluateAll(as => as.filter(a => /公式の(レビュー)?シート/.test(a.textContent) || !a.getAttribute('href') || /^javascript:/i.test(a.getAttribute('href'))).map(a => a.outerHTML.slice(0, 100)));
      check(where, '「公式のシート」へのボタンやリンクは、どこにも出さない', left.length === 0, left);
      check(where, 'この事業名でさがす道は残る', (await page.locator('#v-project a[href^="#search/"]').count()) === 2);
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
    return undefined;
  }

  /* ---------- 1つの支出先 ---------- */

  async function sums() {
    const all = await details();
    const { index, corps } = ctx.data();
    const y0 = index.sheetYear;
    const rowsIn = (id, c) => (all.get(id)?.payees ?? []).filter(x => x.corp === c.id);
    const picks = {
      'いちばん大きい': corps[0],
      '記載が1件だけ': corps.find(c => c.k === 1 && c.a > 0),
      '合計が0円': corps.find(c => c.a === 0),
      '6つ以上の事業': corps.find(c => c.k > 5 && c.p.length === 5),
      '同じ事業に2つの段階で': corps.find(c => c.p.some(id => rowsIn(id, c).some(x => x.direct) && rowsIn(id, c).some(x => !x.direct))),
      '上位の支出先に入っていない事業がある': corps.find(c => c.a > 0 && c.p.some(id => all.has(id) && !rowsIn(id, c).length)),
      'いちばん長い名前': corps.reduce((a, b) => (tidy(b.n).length > tidy(a.n).length ? b : a)),
      'シートの名前がちがう': corps.find(c => c.id === '9000020072044') ?? corps.find(c => c.p.some(id => rowsIn(id, c).some(x => fold(x.name) !== fold(c.n)))),
      '一覧のまん中': corps[Math.floor(corps.length / 2)],
      '一覧のいちばん下': corps[corps.length - 1]
    };
    for (const width of [1440, 390]) {
      const { context, page, errors } = await newPage({ width, height: 900 }, 'light');
      await page.goto(BASE + '#projects/tab=payees');
      await page.waitForSelector('#pjList .pj-list > li');
      for (const [kind, c] of Object.entries(picks)) {
        const where = `支出先：${kind}${c ? ` ${c.id}` : ''}（幅${width}）`;
        if (!c) {
          check(where, 'この形の支出先がデータにある', false);
          continue;
        }
        await goTo(page, 'payee/' + c.id);
        await page.waitForFunction(([id, name]) => document.querySelector('#v-payee .pj-corpno')?.textContent === id && document.querySelector('#v-payee .pj-title')?.textContent === name, [c.id, tidy(c.n)]);
        await fontsSettled(page);
        const got = await page.evaluate(() => {
          const t = el => (el ? el.textContent.replace(/[\s\u200b]+/g, '') : null);
          const v = document.querySelector('#v-payee');
          const keys = v.querySelector('.pj-keys');
          const said = keys.querySelector('.k-sup p');
          const sum = keys.querySelector('.is-main dd').getBoundingClientRect();
          const box = said?.getBoundingClientRect();
          return {
            figs: [...keys.querySelectorAll('.pj-figs > div')].map(d => [t(d.querySelector('dt')), t(d.querySelector('dd'))]),
            said: t(said),
            gap: box ? Math.round(box.top - sum.bottom) : null,
            seen: !!said && said.getClientRects().length > 0 && getComputedStyle(said).visibility === 'visible',
            fold: !!said?.closest('[hidden], details:not([open])'),
            rows: [...v.querySelectorAll('.pj-pp')].map(li => ({
              to: li.querySelector('a.pj-pp-n')?.getAttribute('href') ?? '',
              yen: t(li.querySelector('.k-amt .pj-yen')),
              none: t(li.querySelector('.k-amt.is-none')),
              text: t(li),
              box: li.querySelector('.pj-bar')?.getBoundingClientRect().width ?? 0,
              bar: li.querySelector('.pj-bar i')?.getBoundingClientRect().width ?? 0
            })),
            note: t(v.querySelector('#pyProj .k-side > .k-note')),
            odd: (v.innerText.match(/undefined|NaN|null|\[object|Infinity/g) || []).join(),
            over: document.documentElement.scrollWidth - innerWidth
          };
        });
        const known = c.p.filter(id => all.has(id));
        // 支出先の年度の執行の記録が無いのに金額のある事業があるときは、合計に年度を付けない
        const loose = known.some(id => all.get(id).payees.some(x => x.amount > 0) && !yearsOf(all.get(id)).some(r => r.year === y0 - 1 && r.spent != null));
        const label = '記載された支出額の合計' + (c.a > 0 && !loose ? `（${fy(y0 - 1)}）` : '');
        check(where, '合計と、シートに載った回数は、データのとおり', JSON.stringify(got.figs) === JSON.stringify([[label, c.a > 0 ? yenText(c.a) : '金額の記載なし'], ['シートに載った回数', `${num(c.k)}回`]]), { got: got.figs, want: [c.a, c.k] });
        check(where, '同じお金を二重に数えていることがある、という断りが、合計のすぐ下に、たたまずに出ている', !!got.said && got.said.includes('同じお金') && got.said.includes('二重') && got.seen && !got.fold && got.gap >= 0 && got.gap < 200, { said: got.said, gap: got.gap });
        const items = c.p.map(id => ({ id, rows: rowsIn(id, c) })).map(x => ({ ...x, amount: x.rows.length ? sumOf(x.rows, r => r.amount) : null }));
        const want = [...items.filter(x => x.amount != null).sort((a, b) => b.amount - a.amount || byIdOf(a, b)), ...items.filter(x => x.amount == null)];
        check(where, '事業ごとの金額は、その事業のシートに書かれたこの支出先の分。大きい順に', JSON.stringify(got.rows.map(r => [r.to, r.yen])) === JSON.stringify(want.map(x => ['#project/' + x.id, x.amount > 0 ? yenText(x.amount) : null])), { got: got.rows, want: want.map(x => [x.id, x.amount]) });
        // 法人の名前とちがう名前で書かれた記載は、そのシートの名前を行に出す。名前が6つ以上なら、金額の大きい5つと、残りの数
        const plain = n => fold(n).replace(/ /g, '');
        const sheetNamesIn = rows => {
          const by = new Map();
          for (const r of rows) {
            const g = by.get(plain(r.name)) ?? { name: tight(tidy(r.name)), amount: 0 };
            g.amount += r.amount;
            by.set(plain(r.name), g);
          }
          return [...by.values()].sort((a, b) => b.amount - a.amount);
        };
        const named = (text, names) =>
          text.includes('シートの名前：') &&
          names.filter(n => n.amount > (names[5]?.amount ?? -1)).every(n => text.includes(n.name)) &&
          text.includes('、ほか') === names.length > 5 &&
          (names.length <= 5 || text.includes(`、ほか${names.length - 5 < 10 ? `${names.length - 5}つ` : `${names.length - 5}個`}`));
        check(
          where,
          'シートの名前が法人の名前とちがうときだけ、シートの名前を行に出す',
          want.every((x, i) => (x.rows.some(r => plain(r.name) !== plain(c.n)) ? named(got.rows[i].text, sheetNamesIn(x.rows)) : !got.rows[i].text.includes('シートの名前：'))),
          got.rows.map(r => r.text)
        );
        const max = Math.max(0, ...want.map(x => x.amount ?? 0));
        const off = got.rows.filter((r, i) => want[i] && Math.abs(r.bar - (want[i].amount > 0 ? Math.max(1, (want[i].amount / max) * r.box) : 0)) > 1);
        check(where, '事業の下の線の長さは、金額 ÷ いちばん大きい支払い（1px まで）', off.length === 0, { max, off });
        const shown = sumOf(want, x => Math.max(1, x.rows.length));
        const rest = await page.locator('#v-payee .pj-more-note').count();
        // 数え方：9つまでは「つ」、10からは「個」（src/lib/format.ts の pieces）
        const things = want.length < 10 ? `${want.length}つ` : `${want.length}個`;
        const head = !want.length ? '' : c.a > 0 ? (want.length === 1 ? '1つの事業から支払いを受けています。' : `支出額の大きい順に${things}${c.k > shown ? 'まで' : ''}です。`) : `${things}・金額の記載なし`;
        check(where, 'ここに出しきれない記載があるときだけ、そのことと、のこりのさがし方を言う（見出しの横に、何の順か・いくつか）', rest === (c.k > shown ? 1 : 0) && (got.note ?? '').startsWith(head), { k: c.k, shown, rest, note: got.note, head });
        check(where, '画面の形がくずれない（機械のことば・横のはみ出し）', got.odd === '' && got.over <= 0, { odd: got.odd, over: got.over });
      }
      check(`1つの支出先（幅${width}）`, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- 一覧 → 1件 → 戻る ---------- */

  async function comeBack() {
    const { ministryRank } = ctx.data();
    const m = ministryRank[0].id;
    const cases = [
      { tab: '事業', q: '支援', m, chip: '増えた順', sort: 'request', view: '#v-project' },
      { tab: '支出先', q: '大学', view: '#v-payee' }
    ];
    for (const width of [1440, 390])
      for (const o of cases) {
        const where = `戻る：${o.tab}（幅${width}）`;
        const { context, page, errors } = await newPage({ width, height: 800 }, 'light');
        await page.goto(BASE + '#projects' + (o.tab === '支出先' ? '/tab=payees' : ''));
        await page.waitForSelector('#pjList .pj-list > li');
        // 人がするように、打って、えらんで、並べ方を押す
        await page.locator('#pjQ').fill(o.q);
        await page.waitForFunction(q => decodeURIComponent(location.hash).includes('q=' + q), o.q);
        if (o.m) await page.locator('.pj-sels select').first().selectOption(o.m);
        if (o.chip) await page.locator('.pj-sort .seg button', { hasText: o.chip }).click();
        const arg = paramsArg({ q: o.q, m: o.m, tab: o.tab === '支出先' ? 'payees' : '', sort: o.sort });
        const total = o.tab === '事業' ? find({ q: o.q, m: o.m }).length : null;
        const state = () =>
          page.evaluate(() => ({
            hash: decodeURIComponent(location.hash),
            q: document.getElementById('pjQ')?.value,
            picks: [...document.querySelectorAll('.pj-sels select')].map(s => s.value),
            sort: document.querySelector('.pj-sort .seg button[aria-pressed="true"]')?.textContent ?? '',
            n: document.querySelector('#pjList .k-cnt .n')?.textContent ?? '',
            rows: document.querySelectorAll('#pjList .pj-list > li').length
          }));
        await page.waitForFunction(q => { const h = new URLSearchParams(location.hash.split('/').slice(1).join('/')); const w = new URLSearchParams(q); return [...w].every(([k, v]) => h.get(k) === v); }, arg);
        if (total != null) await page.waitForFunction(n => document.querySelector('#pjList .k-cnt .n')?.textContent === n, num(total));
        // 支出先は、件数を別に数えていないので、出ている行がどれも、さがしたことばのものになるまで（しぼる前の一覧の行をえらばない）
        else await page.waitForFunction(q => [...document.querySelectorAll('#pjList a.pj-row')].every(a => a.textContent.includes(q)), o.q);
        const rowsNow = () => page.locator('#pjList .pj-list > li').count();
        const before0 = await rowsNow();
        await page.locator('#pjList .feed-more:not(#pjEarlier) .btn').click();
        await page.waitForFunction(n => document.querySelectorAll('#pjList .pj-list > li').length > n, before0);
        await fontsSettled(page);
        const row = page.locator('#pjList .pj-list > li a.pj-row').nth(before0 + 7);
        await row.evaluate(a => a.scrollIntoView({ block: 'center', behavior: 'instant' }));
        const href = await row.getAttribute('href');
        const top = () => page.evaluate(h => Math.round(document.querySelector(`#pjList a.pj-row[href="${h}"]`)?.getBoundingClientRect().top ?? -1), href);
        const was = { ...(await state()), top: await top() };
        await row.focus();
        await page.keyboard.press('Enter');
        await page.waitForSelector(`${o.view} .pj-title`);
        await page.goBack();
        await page.waitForSelector('#pjList .pj-list > li');
        await page
          .waitForFunction(([h, y]) => { const a = document.querySelector(`#pjList a.pj-row[href="${h}"]`); return !!a && document.activeElement === a && Math.abs(a.getBoundingClientRect().top - y) <= 24; }, [href, was.top], { timeout: 10000 })
          .catch(() => undefined);
        const now = { ...(await state()), top: await top() };
        const { top: y0, ...cond0 } = was;
        const { top: y1, ...cond1 } = now;
        check(where, '1件を開いて「戻る」：さがしたことば・えらんだ条件・並べ方・件数・出していた行が、そのまま', JSON.stringify(cond0) === JSON.stringify(cond1) && cond1.q === o.q, { was: cond0, now: cond1 });
        check(where, '1件を開いて「戻る」：開いた行が、画面の同じ高さにある', y1 > 0 && Math.abs(y0 - y1) <= 24, { was: y0, now: y1 });
        check(where, '1件を開いて「戻る」：フォーカスは、開いた行', (await page.evaluate(() => document.activeElement?.getAttribute('href') ?? '')) === href, await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
        check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
  }

  /* ---------- ファイルが遅い・無い・こわれている ---------- */

  async function trouble() {
    const { index, lite, corps } = ctx.data();
    const id = lite[0].id;
    const shard = String(Math.floor(index.projects.findIndex(p => p.id === id) / index.shardSize)).padStart(3, '0');
    const corp = corps[0];
    const cases = [
      { name: '事業の一覧', hash: 'projects', file: 'index.json', view: '#v-projects', what: '事業のデータ', ready: '#pjList .pj-list > li' },
      { name: '支出先の一覧', hash: 'projects/tab=payees', file: 'payees.json', view: '#v-projects', what: '支出先のデータ', ready: '#pjList .pj-list > li' },
      { name: '1つの事業（一覧のファイル）', hash: 'project/' + id, file: 'index.json', view: '#v-project', what: '事業のデータ', ready: '#v-project .pj-title' },
      { name: '1つの事業（くわしい中身）', hash: 'project/' + id, file: `detail/${shard}.json`, view: '#v-project', what: '事業のデータ', ready: '#v-project .pj-title' },
      { name: '1つの支出先（支出先のファイル）', hash: 'payee/' + corp.id, file: 'payees.json', view: '#v-payee', what: '支出先のデータ', ready: '#v-payee .pj-title' },
      { name: '1つの支出先（事業のくわしい中身）', hash: 'payee/' + corp.id, file: 'detail/*.json', view: '#v-payee', what: '支出先のデータ', ready: '#v-payee .pj-title' }
    ];
    const html = '<!doctype html><title>404</title><h1>Not Found</h1>';
    const kinds = {
      '無い（404）': r => r.fulfill({ status: 404, contentType: 'text/html', body: html }),
      'こわれている（途中で切れた）': r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[{"id":"000001","na' }),
      'ちがうページが返る': r => r.fulfill({ status: 200, contentType: 'text/html', body: html }),
      '中身の形がちがう': r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"hello":[]}' })
    };
    for (const c of cases) {
      const pattern = `**/data/rs/${c.file}`;
      const { context, page, errors } = await newPage({ width: 390, height: 844 }, 'light');
      const whole = async () => tight(await page.locator(c.view).innerText());
      // 遅い：返事を止めておく
      const held = [];
      let release = false;
      await context.route(pattern, r => (release ? r.continue() : void held.push(r)));
      await page.goto(BASE + '#' + c.hash);
      const wait = page.locator(`${c.view} [role="status"]:visible`, { hasText: '読み込んでいます' });
      const waits = await wait.first().waitFor({ timeout: 10000 }).then(() => true, () => false);
      const late = await whole();
      const shape = await page.evaluate(v => ({ over: document.documentElement.scrollWidth - innerWidth, h1: [...document.querySelectorAll(`${v} h1`)].length }), c.view);
      check(`${c.name}が遅い`, '何を読み込んでいるかを、ことばで言う（失敗とも、0件とも言わない）', waits && late.includes(tight(`${c.what}を読み込んでいます`)) && !/読み込めませんでした|ありません|見つかりません|0件|0円/.test(late), late.slice(0, 200));
      check(`${c.name}が遅い`, '画面の形がくずれない', shape.over <= 0, shape);
      release = true;
      for (const r of held.splice(0)) await r.continue();
      check(`${c.name}が遅い`, '届いたら、中身が出る', await page.waitForSelector(c.ready, { timeout: 15000 }).then(() => true, () => false));
      await context.unrouteAll();

      for (const [kind, answer] of Object.entries(kinds)) {
        const where = `${c.name}が${kind}`;
        await context.route(pattern, answer);
        // 覚えているデータを捨てて、開きなおす
        await page.goto('about:blank');
        await page.goto(BASE + '#' + c.hash);
        const box = page.locator(`${c.view} .pj-fail:not([data-lf="line"])`);
        const shown = await box.waitFor({ timeout: 15000 }).then(() => true, () => false);
        const text = shown ? await box.innerText() : await page.locator(c.view).innerText();
        check(where, '読み込めなかったことを、分かることばで言う（機械のことばや番号は出さない）', shown && tight(text).includes(`${c.what}を読み込めませんでした`) && !/404|JSON|json|undefined|null|Error|エラー|サーバー|HTTP|形式/.test(text), text);
        const again = box.locator('button', { hasText: 'もう一度' });
        const n = shown ? await again.count() : 0;
        check(where, '「もう一度」のボタンが1つある', n === 1, text);
        const odd = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        check(where, '帯は残り、横にはみ出さない', (await page.locator(`${c.view} .k-band`).count()) === 1 && odd <= 0, odd);
        await context.unrouteAll();
        if (n === 1) {
          await again.click();
          check(where, 'ボタンを押すと、読みなおして中身が出る', await page.waitForSelector(c.ready, { timeout: 15000 }).then(() => true, () => false));
        }
      }
      check(c.name, '画面のエラーがない（止めた返事のほかに）', errors.filter(e => !/Failed to load resource/.test(e)).length === 0, errors.filter(e => !/Failed to load resource/.test(e)).slice(0, 5));
      await context.close();
    }
  }

  return { counts, ranks, sheets, noSheet, sums, comeBack, trouble };
};

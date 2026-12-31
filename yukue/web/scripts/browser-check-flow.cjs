/**
 * 「お金の流れ」（#flow）の形を、ビルドしたものを実際のブラウザーで確かめる（Playwright）。
 * 数字と文が予算のファイルのとおりか・どの項目のアドレスも開くか・線の数・関連する動き・AIに聞くは、scripts/checks/flow.cjs
 * （npm run browser-check の部分「flow」）が見る。ここは、どの幅でも読めて押せるか、待つあいだ・読めないときの形を見る。
 *
 * 使い方（scripts/browser-check.cjs と同じ）：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/browser-check-flow.cjs
 * Playwright はこのパッケージの依存には入れていない（NODE_PATH で、別に入れた node_modules を指す）。
 * 環境変数： YUKUE_URL（既定 http://127.0.0.1:4173/）、YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）、
 *            YUKUE_LABELS（確かめの1件ずつを書き出すファイル。無ければ書かない）
 *
 * 見るところ：いちばん狭い幅から 1440px まで、形の変わるところの両側（scripts/lib/steps.cjs）で、ライトとダーク：
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める）。ページが横にはみ出さず、文字が本文の外に出ない・枠の中で切れない・
 *     ほかの文字と重ならない（図の数字どうしも）
 *   ・全体・使いみち・内訳・財源のページ。390px と 1440px では、どの使いみちも、そのいちばん大きい内訳と終わりの小さい内訳も、どの財源も。
 *     どのページも、着いたときに、名前と大きな金額が最初の画面に見える。名前は、いまいる場所の行のすぐ下（同じ名前だけの行を、あいだに作らない）
 *   ・どのリンクとボタンも、真ん中を押すとそれに当たる（図の線や、となりの項目の押すところがかぶらない）
 *   ・表：1行に1項目、どの行にも出典の番号と、大きさの線。狭い幅では1行を名前と数字の組にして（横スクロールなし）、数字のそばに
 *     見出しのことば（「前年度から」。当初予算どうしでくらべていることは、表の上の文）が見える。見出しのある幅では、見出しが途中で折れない
 *   ・財源の出典：その数字が載っている資料だけ（税目ごとの数字は、総額だけの「概算」には無い）
 *   ・年ごとの図：となりの年の数字と重ならない。数字の大きさは、本文より小さくない。出典の行と、たたんだ表がつづく
 *   ・内訳の図：長い名前も、図の中に入って読める（320〜430px）
 *   ・押すところ：指で押す画面では、図の使いみち・内訳の名前・いまいる場所・金額の見かた・たたんだ説明・表の行・事業の行などが
 *     44px 以上（文の中のリンクは除く。表の出典の番号は幅24px・高さ44px 以上）
 *   ・予算のいまの段階の線の日付（「2025.12.26」「〜2026.04」：docs/dates.md の短い形）は、320〜1440px のどの幅でも1行で、
 *     となりの日付と重ならず、画面の横にはみ出さない。のこりの文と出典はたたんであり、キーボードで開ける
 *   ・最初の画面：図そのものが入り、出どころの金額と、真ん中の合計が読める。図より上に長い文を置かない
 *   ・どの内訳も同じ主要経費の使いみち（防衛）：内訳のページから「防衛の事業を見る」で、使いみちのページの一覧の見出しへ。「戻る」で内訳へ
 *   ・事業の一覧：数と一覧が先、断り書きは1文、説明はたたむ、最後に出典
 *   ・関連する動きの行の段階の印：政策の動きの行と同じ印とことば（審議が止まった法案の動きは、止まったことを記録した出来事の文「衆議院で否決」）
 * そのほか：事業のデータが無いとき・読み込めないとき（もう一度読み込む）、動きを減らす設定（「防衛の事業を見る」でもすぐに動く。
 *          ここだけは書体を届かせずに測る）。
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。代わりの書体（書体のスタイルシートを空で答える）でも、
 * 320px と 1440px で、はみ出しをもう一度見回す。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const faces = require('./lib/faces.cjs');
const { BASE, SHOTS, SCHEMES, STOPPED, check, skip, inPart, tally, failures, skipped, useFaces, getJson, stopOf, plainWord, todayJst, upAt } = require('./lib/kit.cjs');
const cases = require('./lib/cases.cjs');
const { COL, MORE_WIDTHS, PHONES, STEP, widths } = require('./lib/steps.cjs');
const { factsOf, strip } = require('./checks/shared/flow.cjs');

const WIDTHS = widths(...MORE_WIDTHS, 390, 1440);
/** すべての使いみちと財源を開いて確かめる幅（ほかの幅は、全体・使いみち・内訳・財源を1つずつ） */
const FULL = [390, 1440];
const heightOf = width => (width < STEP.words ? 844 : 900);
const report = [];

/** 新しい文脈とページ。failing(url) が真のものの読み込みの失敗は、わざとなので数えない */
async function newPage(browser, opts, routeFn, failing = () => false) {
  const context = await browser.newContext({ deviceScaleFactor: 1, locale: 'ja-JP', ...opts });
  const blocked = new Set();
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) {
      blocked.add(url);
      return route.abort();
    }
    return routeFn ? routeFn(route, url) : route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    const url = m.location().url || '';
    if (m.type() === 'error' && (blocked.has(url) || failing(url + m.text()))) return;
    errors.push(`${m.type()}: ${m.text()} ${url}`);
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  return { context, page, errors };
}

/** そのアドレスの、その名前（name）のページになるまで待つ。事業の一覧のあるページでは、一覧（か、読めなかった1行）が出るまで */
async function there(page, hash, name) {
  await page.waitForFunction(
    ([hash, name]) => decodeURIComponent(location.hash) === hash && (document.querySelector('#v-flow h1')?.textContent ?? '').replace(/[\s\u200b]+/g, '').startsWith(name) && !document.querySelector('#v-flow .cats-loading'),
    ['#' + hash, strip(name)],
    { timeout: 20000 }
  );
}
/** 読み込み直して、そのアドレスで開く（ハッシュだけが変わる移動では、読み込み直さないため） */
async function arrive(page, hash, name) {
  await page.goto('about:blank');
  await page.goto(BASE + '#' + hash);
  await there(page, hash, name);
}
/** 開いたまま、ほかの項目へ（アドレスだけを変える） */
async function move(page, hash, name) {
  await page.evaluate(h => (location.hash = h), hash);
  await there(page, hash, name);
}

/**
 * 形の問題：ページの横幅。文字（見えているもの。1文字ずつではなく、行ごとの四角）が、本文の外に出る・枠の中で切れる・ほかの文字と重なる。
 * 図の線や、列の左の外から入る線は、わざと本文の外まで描くので、文字だけを見る
 */
const layoutProblems = page =>
  page.evaluate(() => {
    const out = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth) out.push(`page ${doc.scrollWidth}/${innerWidth}`);
    const main = document.querySelector('#main').getBoundingClientRect();
    const lines = [];
    const walker = document.createTreeWalker(document.querySelector('#v-flow'), NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      // 読み上げだけのもの（.sr と、狭い表の見出しの行。せまい幅で見せない、いまの項目の名前と「国民」「予算」）は見ない
      if (!n.textContent.trim() || el.closest('.sr, thead') || getComputedStyle(el).clipPath === 'inset(50%)' || !el.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const px = parseFloat(getComputedStyle(el).fontSize);
      for (const r of range.getClientRects()) {
        if (r.width < 1) continue;
        // 行の高さの分ではなく、字のある所（字の大きさの7割）で見る
        const mid = (r.top + r.bottom) / 2;
        lines.push({ el, t: n.textContent.trim().slice(0, 14), l: r.left, r: r.right, top: mid - px * 0.35, bottom: mid + px * 0.35 });
        // 2行までの名前の、見せていない3行目など（縦に切ってあるところ）は見ない
        const cut = el.closest('.cats-n');
        if (cut && mid > cut.getBoundingClientRect().bottom) {
          lines.pop();
          continue;
        }
        if (r.right > main.right + 1 || r.left < main.left - 1) out.push(`外 「${n.textContent.trim().slice(0, 16)}」 ${Math.round(r.left)}-${Math.round(r.right)}`);
        for (let p = el; p && p.id !== 'main'; p = p.parentElement) {
          if (getComputedStyle(p).overflowX === 'visible') continue;
          const b = p.getBoundingClientRect();
          if (r.right > b.right + 1 || r.left < b.left - 1) out.push(`切れる 「${n.textContent.trim().slice(0, 16)}」 ${p.className}`);
        }
      }
      if (out.length > 8) return out.slice(0, 6);
    }
    lines.sort((a, b) => a.top - b.top);
    for (let i = 0; i < lines.length; i++) {
      const a = lines[i];
      for (let j = i + 1; j < lines.length && lines[j].top < a.bottom - 1; j++) {
        const b = lines[j];
        if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.bottom, b.bottom) - b.top > 1) out.push(`重なる 「${a.t}」と「${b.t}」`);
      }
    }
    return out.slice(0, 6);
  });

/**
 * 押すところ：お金の流れのどのリンクとボタンも、真ん中（折り返したリンクは、はじめの行の真ん中）を押すと、それに当たる。
 * 押せる範囲は、当たるところを上下左右へたどってはかる（見た目より広げた ::after も数える。それぞれ 40px まで）。
 * 返すのは、当たらないものと、指の大きさ（高さ44px、幅44px。表の出典の番号は幅24px）に足りないもの。文の中のリンクの大きさは見ない
 */
const pressProblems = page =>
  page.evaluate(() => {
    const miss = [];
    const small = [];
    let n = 0;
    const y0 = scrollY;
    for (const el of document.querySelectorAll('#v-flow :is(a[href], button)')) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      n++;
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const r = [...el.getClientRects()].find(q => q.width > 1);
      if (!r) continue;
      const mine = (x, y) => {
        const e = x < 0 || y < 0 || x >= innerWidth || y >= innerHeight ? null : document.elementFromPoint(x, y);
        return !!e && e.closest('a[href], button') === el;
      };
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const name = el.textContent.replace(/\s+/g, '').slice(0, 18) || el.className;
      if (!mine(cx, cy)) {
        miss.push(name);
        continue;
      }
      // 文の中のリンク：同じ段落に、リンクのほかの文字がある
      const p = el.closest('p, li, .mn-note, td, small');
      const around = p ? p.textContent.replace(/\s+/g, '').length - [...p.querySelectorAll('a, button')].reduce((s, a) => s + a.textContent.replace(/\s+/g, '').length, 0) : 0;
      if (el.matches('p a, .mn-note a, .mn-srcs a') && around > 0) continue;
      const run = (dx, dy) => {
        let k = 0;
        while (k < 40 && mine(cx + dx * (k + 1), cy + dy * (k + 1))) k++;
        return k;
      };
      const h = run(0, -1) + run(0, 1) + 1;
      const w = Math.max(r.width, run(-1, 0) + run(1, 0) + 1);
      if (h < 43.5 || w < (el.closest('.mn-refs') ? 23.5 : 43.5)) small.push(`${name} ${Math.round(w)}×${h}`);
    }
    scrollTo(0, y0);
    return { n, miss, small };
  });

/** 見えている帯（上のメニューの下から、下のメニューの上まで）と、要素の上端と下端 */
const seenBand = (page, ...sels) =>
  page.evaluate(sels => {
    const box = s => {
      const el = document.querySelector(s);
      const r = el && el.getBoundingClientRect();
      return r && r.height ? { top: Math.round(r.top), bottom: Math.round(r.bottom) } : null;
    };
    const top = box('.hdr')?.bottom ?? 0;
    const bottom = box('.tabbar')?.top ?? innerHeight;
    return { top, bottom, els: sels.map(box) };
  }, sels);
const inBand = b => b.els.every(e => !!e && e.top >= b.top - 1 && e.bottom <= b.bottom + 1);

/** なめらかに動くのが止まるまで待つ（スクロールの位置が、続けて12コマ変わらない） */
const settle = page =>
  page.evaluate(
    () =>
      new Promise(done => {
        let y = -1;
        let same = 0;
        let frames = 0;
        const look = () => {
          same = scrollY === y ? same + 1 : 0;
          y = scrollY;
          if (same >= 12 || ++frames > 600) return done(y);
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      })
  );
const focusedId = page => page.evaluate(() => document.activeElement?.id || document.activeElement?.textContent.trim().slice(0, 30) || '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** 表の形：列からはみ出した金額、2行になった増減（狭い幅）、終わりの見出し（人口の資料の番号つき）の右はしと、字の下の端の、ほかの見出しとの差 */
const tableShapes = () => {
  const inkOf = el => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect();
  };
  const t = document.querySelector('#v-flow .mn-tbl');
  const out = [...t.querySelectorAll('tbody td.mn-v')].filter(td => inkOf(td).right > td.getBoundingClientRect().right + 1).map(td => td.textContent);
  const tall = [...t.querySelectorAll('tbody td.mn-dc')].filter(td => td.getBoundingClientRect().height > 40).length;
  const ths = [...t.querySelectorAll('thead th')];
  const last = ths[ths.length - 1];
  const textBottom = th => {
    const w = document.createTreeWalker(th, NodeFilter.SHOW_TEXT);
    const r = document.createRange();
    r.selectNodeContents(w.nextNode());
    return r.getBoundingClientRect();
  };
  const link = last.querySelector('a');
  // 見出しが2行になる幅（番号だけが次の行）では、高さはくらべない
  const one = link && Math.abs(inkOf(link).top - textBottom(last).top) < 12;
  return {
    display: getComputedStyle(t.querySelector('tbody tr:not(.mn-grp)')).display,
    out,
    tall,
    headRight: Math.round((link ? inkOf(link).right : inkOf(last).right) - last.getBoundingClientRect().right),
    headLow: one ? Math.round(Math.abs(textBottom(last).bottom - Math.max(...ths.slice(1, 3).map(th => textBottom(th).bottom)))) : 0
  };
};
/** 金額の見かたの切りかえが、何行に並んでいるか */
const unitRows = page => page.evaluate(() => new Set([...document.querySelectorAll('#v-flow .mn-units button')].map(b => Math.round(b.getBoundingClientRect().top))).size);
/** 金額の見かたの切りかえの、見えている字と、その字そのままの名前で見つかるボタンの数 */
const unitNames = async page => {
  const seen = await page.evaluate(() =>
    [...document.querySelectorAll('#v-flow .mn-units button')].map(b => [...b.childNodes].filter(n => n.nodeType === 3 || n.getBoundingClientRect().width > 1).map(n => n.textContent).join(''))
  );
  const found = await Promise.all(seen.map(name => page.locator('#v-flow .mn-units').getByRole('button', { name, exact: true }).count()));
  return { seen, found };
};
/** いまいる場所の行の下から、名前までのあき。いまの項目の名前と波が見えているか、その名前だけが次の行に落ちていないか */
const headGap = page =>
  page.evaluate(() => {
    const nav = document.querySelector('#v-flow .mn-crumbs');
    const now = nav.querySelector('[aria-current="page"]');
    const wave = now.previousElementSibling;
    const midOf = e => (e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 2;
    return {
      gap: Math.round(document.querySelector('#v-flow h1').getBoundingClientRect().top - nav.getBoundingClientRect().bottom),
      crumb: now.textContent,
      shown: now.getBoundingClientRect().width > 2,
      wave: wave.getBoundingClientRect().width > 0,
      alone: Math.abs(midOf(now) - midOf([...nav.querySelectorAll('a')].pop())) > 14
    };
  });

async function run() {
  const budget = await getJson('budget/fy2026.json');
  const F = factsOf(budget);
  const { fy } = budget;
  const { sourceById, partsOf, catsOf, sameCats, largest } = F;
  const WHOLE = ['flow', 'お金の流れ'];
  const at = x => [`flow/${x.id}`, x.name];
  const smallest = u => partsOf(u)[partsOf(u).length - 1];

  const browser = await chromium.launch();
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）
  const F2 = await faces.prepare(browser, { bases: [BASE], check, skip });
  useFaces(F2.settle);

  for (const scheme of SCHEMES) {
    for (const width of WIDTHS) {
      const where = `${width}/${scheme}`;
      console.log(`== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width, height: heightOf(width) }, colorScheme: scheme });
      const shot = async name => {
        if (!SHOTS || !FULL.includes(width)) return;
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `flow-${width}-${scheme}-${name}.png`), fullPage: true });
      };
      const fits = async (w, what) => {
        const p = await layoutProblems(page);
        check(w, `文字がはみ出さず、切れず、重ならない：${what}`, p.length === 0, p);
      };
      const presses = async (w, what) => {
        const p = await pressProblems(page);
        check(w, `どのリンクとボタンも、真ん中を押すとそれに当たる：${what}`, p.n > 0 && p.miss.length === 0, p.miss);
      };

      /* どの項目のページも、見出しの名前（折れないまとまりのいちばん長いもの）が、スマホの画面の中におさまる */
      if (width <= 430 && scheme === SCHEMES[0]) {
        const over = [];
        for (const w of width === WIDTHS[0] ? [width, 360, 430] : [width]) {
          await page.setViewportSize({ width: w, height: heightOf(w) });
          for (const { x } of F.items) {
            await arrive(page, ...at(x));
            const right = await page.evaluate(() => {
              const r = document.createRange();
              r.selectNodeContents(document.querySelector('#v-flow .mn-head h1'));
              return Math.max(...[...r.getClientRects()].map(b => b.right)) - innerWidth;
            });
            if (right > -4) over.push({ w, id: x.id, right });
          }
        }
        await page.setViewportSize({ width, height: heightOf(width) });
        check(where, `どの項目のページ（${F.items.length}）でも、名前がスマホの画面の幅におさまる`, F.items.length > 0 && over.length === 0, over);
      }

      /* 全体 */
      await arrive(page, ...WHOLE);
      await fits(where, '国の予算の全体');
      await presses(where, '国の予算の全体');
      await shot('whole');
      const look = await page.evaluate(() => {
        const t = document.querySelector('#v-flow .mn-tbl');
        const tr = t.querySelector('tbody tr:not(.mn-grp)');
        const box = t.parentElement;
        const lines = el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set([...range.getClientRects()].filter(r => r.width > 1).map(r => Math.round(r.top / 8))).size;
        };
        return {
          col: document.querySelector('#main').getBoundingClientRect().width,
          display: getComputedStyle(tr).display,
          over: t.scrollWidth - box.clientWidth,
          heads: [...t.querySelectorAll('thead th')].map(th => [th.textContent.replace(/\s+/g, ''), lines(th)]),
          labels: [...t.querySelectorAll('tbody td[data-l]')].map(td => [td.dataset.l, getComputedStyle(td, '::before').content.replace(/^"|"$/g, '')]),
          bars: [...t.querySelectorAll('tbody tr:not(.mn-grp):not(.is-sum) .mn-bar')].filter(b => b.getBoundingClientRect().height > 0).length,
          pop: [...t.querySelectorAll('thead a')].map(a => a.getAttribute('href'))
        };
      });
      const wide = look.col >= COL.rows;
      check(where, `表：${wide ? '表の行で組む' : '1行を、名前と数字の組にする'}。横スクロールなし`, look.display === (wide ? 'table-row' : 'flex') && look.over <= 1, look);
      if (wide) check(where, '表：列の見出しは、途中で折れずに2行まで。前年度からの増減の列がある', look.heads.every(([, n]) => n <= 2) && look.heads.some(([t]) => t === '前年度から'), look.heads);
      else check(where, '表：組んだ数字のそばに、見出しのことばが見える（くらべる相手は「前年度から」。当初予算どうしなのは、表の上の文）', look.labels.length > 0 && look.labels.every(([l, seen]) => l === seen) && look.labels.some(([l]) => l === '前年度から'), look.labels.slice(0, 4));
      check(where, '表：どの行にも、大きさの線', look.bars === budget.src.length + budget.use.length, look.bars);
      check(where, '表：1人あたりの列に、人口の資料のリンク', look.pop.includes(sourceById.get('stat-pop').url), look.pop);
      check(where, '表：増減は当初予算どうしでくらべていることを、表のそばに書く', strip(await page.locator('#fl-table .mn-note').innerText()).includes('当初予算どうし'));

      const shapes = await page.evaluate(tableShapes);
      check(where, '表：金額は列の中に収まり、右はしがそろう。前年度からの増減は、狭い幅では1行（率だけが次の行に落ちない）', shapes.out.length === 0 && (wide || shapes.tall === 0), shapes);
      check(where, '表：番号の付いた見出し（1人あたり）も、ほかの見出しと同じ高さで、列の右はしにそろう', !wide || (Math.abs(shapes.headRight) <= 1 && shapes.headLow <= 1), shapes);
      if (width >= STEP.words) check(where, '金額の見かたの3つは、1行に並ぶ', (await unitRows(page)) === 1, await unitRows(page));
      const units = await unitNames(page);
      check(where, '金額の見かたの3つの、読み上げの名前は、見えている字のとおり（声で操作する人は、見えている字で呼ぶ）', units.found.join() === '1,1,1', units);

      /* 項目のページ：FULL の幅では全部、ほかの幅では1つずつ */
      const full = FULL.includes(width);
      const uses = full ? budget.use : [budget.use[0]];
      const pages = [
        ...uses.flatMap(u => [u, ...(partsOf(u).length ? [largest(u), smallest(u)] : [])]),
        ...(full ? budget.src : [budget.src.find(s => s.trend) || budget.src[0]])
      ];
      for (const x of new Set(pages)) {
        const w2 = `${where} ${x.id}`;
        await move(page, ...at(x));
        const first = await seenBand(page, '#v-flow h1', '#v-flow .mn-big');
        check(w2, '着いたとき、名前と大きな金額が最初の画面に見える', inBand(first), first);
        // 名前は、いまいる場所のすぐ下（右の説明の長さで、下へ動かない）
        const head = await headGap(page);
        check(w2, '名前は、いまいる場所の行のすぐ下から（60px まで）', head.gap >= 0 && head.gap <= 60, head);
        check(w2, 'いまいる項目の名前だけの行を、見出しのすぐ上に作らない（狭い幅では見せず、読み上げには残す）', head.crumb.endsWith(x.name) && (head.shown ? width >= 600 && head.wave && !head.alone : width < 1024 && !head.wave), head);
        if (width >= STEP.words) check(w2, '金額の見かたの3つは、1行に並ぶ', (await unitRows(page)) === 1, await unitRows(page));
        if (partsOf(x).length) {
          const part = await page.evaluate(tableShapes);
          check(w2, '内訳の表：金額は列の中に収まる。番号の付いた見出しもそろう', part.out.length === 0 && (part.display !== 'table-row' || (Math.abs(part.headRight) <= 1 && part.headLow <= 1)), part);
        }
        // たたんだ所を全部開いて（年度ごとの金額・資料の中の場所・数え方のちがい）、はみ出さない
        await fits(w2, x.name);
        const folds = page.locator('#v-flow .k-fold-t[aria-expanded="false"]');
        const closed = await folds.count();
        for (let i = closed; i > 0; i--) await folds.first().click();
        check(w2, 'たたんだ説明は、押すと開く', (await folds.count()) === 0 && (await page.locator('#v-flow .k-fold-t[aria-expanded="true"]').count()) === closed, closed);
        await fits(w2, `${x.name}（たたんだ所を開いて）`);
        await presses(w2, x.name);
        if (budget.src.includes(x)) {
          // 財源の出典：その数字が載っている資料だけ（税目ごとの数字は、総額だけの「概算」の1ページ目には無い）
          const hrefs = await page.locator('#fl-origin a.srcl').evaluateAll(as => as.map(a => a.getAttribute('href')));
          const gaisan = sourceById.get('mof-gaisan').url;
          if (x.tax) check(w2, '税の出典：税目ごとの数字が載っている資料だけ', hrefs.length >= 2 && !hrefs.includes(gaisan) && hrefs.includes(sourceById.get('mof-point').url), hrefs);
          if (x.id === 'bond') check(w2, '国債の出典：概算の資料', hrefs.includes(gaisan), hrefs);
        }
        if (partsOf(x).length) {
          // 1人あたりの金額に使った人口の資料（総務省統計局）へのリンク
          check(w2, '出典：1人あたりに使った人口の資料', (await page.locator(`#fl-table .mn-notes a[href="${sourceById.get('stat-pop').url}"]`).count()) === 1);
        }
        if (x.trend) {
          const y = await page.evaluate(() => {
            const nums = [...document.querySelectorAll('#fl-years :is(.fl-yv,.fl-yo).n')];
            const art = document.querySelector('#fl-years .fl-years');
            const cite = document.querySelector('#fl-years .mn-cite');
            const fold = document.querySelector('#fl-years .k-fold-t');
            const after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
            return { px: Math.min(...nums.map(e => parseFloat(getComputedStyle(e).fontSize))), order: after(art, cite) && after(cite, fold), links: cite.querySelectorAll('a[href^="https://"]').length, cols: [...document.querySelectorAll('#fl-years .fl-years ol > li')].map(li => ({ name: li.querySelector('.fl-yn')?.textContent ?? null, n: !!li.querySelector('.fl-yv.n') })) };
          });
          const seen = y.cols.flatMap((c, i) => (c.n ? [i] : []));
          check(w2, '年ごとの図：数字は 14px 以上。書いてあるはじめの数字と、おわりの数字に、その年度の名前がある（数字の無い年に、名前だけを書かない）', y.px >= 14 && y.cols.every((c, i) => c.name === null || (c.n && c.name === F.fyShort(i))) && y.cols[seen[0]].name !== null && y.cols[y.cols.length - 1].name !== null, y);
          check(w2, '年ごとの図：図のあとに、出典の行と、たたんだ表', y.order && y.links > 0, y);
        }
        const list = `#fl-pj-${x.id}`;
        if (await page.locator(list).count()) {
          // 事業の一覧の並び：事業の数と一覧が先。断り書きは1文、くわしい説明はたたむ。最後に出典（行政事業レビュー見える化サイトと、加工したこと）
          const pj = await page.evaluate(sel => {
            const p = document.querySelector(`${sel} .cats`);
            const order = ['.cats-head', '.cats-list', '.cats-line', '.cats-fold', '.cats-links'].map(s => p.querySelector(s));
            const credit = p.querySelector('.cats-foot').lastElementChild;
            return {
              order: order.every(Boolean) && order.every((e, i) => !i || !!(order[i - 1].compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)),
              line: (p.querySelector('.cats-line')?.textContent.match(/。/g) || []).length,
              credit: credit.textContent.replace(/\s+/g, ''),
              href: credit.querySelector('a')?.getAttribute('href') ?? ''
            };
          }, list);
          check(w2, '事業の一覧：数と一覧が先、断り書きは1文、説明はたたみ、最後に出典', pj.order && pj.line === 1 && /^https:\/\//.test(pj.href) && pj.credit.startsWith('出典') && pj.credit.includes('加工'), pj);
        }
        if (x === budget.use[0]) await shot('use');
        if (x === largest(budget.use[0])) await shot('part');
      }
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 予算のいまの段階の線の日付（データの短い形「2025.12.26」「〜2026.04」：docs/dates.md）：どの幅でも1行のまま（「〜」のあとでも折れない）、
  // となりの日付と重ならず（同じ高さなら、あいだに2px以上）、画面の横にはみ出さない
  for (const width of widths(...PHONES, 430, 1440)) {
    const where = `予算のいまの日付/${width}`;
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: heightOf(width) }, colorScheme: 'light' });
    await arrive(page, ...WHOLE);
    const got = await page.evaluate(() => {
      const ts = [...document.querySelectorAll('#fl-now ol.mn-life .tk-d')];
      const rs = ts.map(t => {
        const range = document.createRange();
        range.selectNodeContents(t);
        const tops = [];
        let left = Infinity;
        let right = -Infinity;
        for (const q of range.getClientRects()) {
          if (!q.width) continue;
          if (!tops.some(y => Math.abs(y - q.top) < 3)) tops.push(q.top);
          left = Math.min(left, q.left);
          right = Math.max(right, q.right);
        }
        const r = t.getBoundingClientRect();
        return { text: t.textContent, lines: tops.length, left, right, top: r.top, bottom: r.bottom };
      });
      const hits = [];
      for (let i = 0; i < rs.length; i++) {
        for (let j = i + 1; j < rs.length; j++) {
          const a = rs[i];
          const b = rs[j];
          if (!a.text || !b.text || a.bottom <= b.top || b.bottom <= a.top) continue;
          const gap = Math.max(b.left - a.right, a.left - b.right);
          if (gap < 2) hits.push(`${a.text}｜${b.text}（あいだ ${Math.round(gap)}px）`);
        }
      }
      return { texts: rs.map(r => r.text), wrapped: rs.filter(r => r.lines > 1).map(r => r.text), outside: rs.filter(r => r.left < 0 || r.right > innerWidth).map(r => r.text), hits };
    });
    const want = budget.life.map(s => s.d);
    check(where, '段階の線の日付は、データのとおり', same(got.texts, want), { got: got.texts, want });
    check(where, '段階の線の日付は、どれも1行（途中で折れない）', got.texts.length > 0 && got.wrapped.length === 0, got.wrapped);
    check(where, '段階の線の日付は、となりの日付と重ならない', got.hits.length === 0, got.hits);
    check(where, '段階の線の日付は、画面の横にはみ出さない', got.outside.length === 0, got.outside);
    check(where, 'コンソールにエラーが無い', errors.length === 0, errors.slice(0, 3));
    await context.close();
  }

  // 指で押す画面（電話と、横に広いタブレット）：どの使いみちでも、内訳の名前などの押すところは 44px 以上。となりの項目に当たらない。
  // 内訳の名前は省かずに（長い名前は折り返して）、図の中に入る
  for (const [width, touch] of [[320, true], [340, false], [360, false], [390, true], [430, false], [820, true], [STEP.dock, true]]) {
    const where = `押すところ/${width}${touch ? '/指' : ''}`;
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: heightOf(width) }, colorScheme: 'light', ...(touch ? { hasTouch: true, isMobile: true } : {}) });
    await arrive(page, ...WHOLE);
    const pages = [WHOLE, ...budget.use.map(at), at(partsOf(budget.use[0])[0]), at(budget.src[0])];
    for (const [hash, name] of pages) {
      await move(page, hash, name);
      const w2 = `${where} ${hash.split('/')[1] || '全体'}`;
      const p = await pressProblems(page);
      check(w2, 'どのリンクとボタンも、真ん中を押すとそれに当たる', p.n > 0 && p.miss.length === 0, p.miss);
      // 狭い画面（1024px まで）と、指で押す画面では、どこでも
      if (width < STEP.tall || touch) check(w2, '押すところは 44px 以上（表の出典の番号は、幅24px・高さ44px 以上。文の中のリンクは除く）', p.small.length === 0, p.small);
      const l = await layoutProblems(page);
      check(w2, '文字がはみ出さず、切れず、重ならない', l.length === 0, l);
    }
    if (touch) {
      // たたんだ所を開いたあとの、中のリンクも
      const u = budget.use.find(g => !sameCats(g) && partsOf(g).some(i => catsOf(i).length));
      await move(page, ...at(partsOf(u).find(i => catsOf(i).length)));
      const folds = page.locator('#v-flow .k-fold-t[aria-expanded="false"]');
      for (let i = await folds.count(); i > 0; i--) await folds.first().click();
      const p = await pressProblems(page);
      check(where, 'たたんだ所を開いても、押すところは 44px 以上で、真ん中がそれに当たる', p.miss.length === 0 && p.small.length === 0, p);
    }
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 最初の画面（390×844 と 360×740、1440×900。ライトとダーク）：図そのものが入り、出どころの名前と金額と、真ん中の合計が読める。
  // 図より上の地の文（30字以上か「。」のあるかたまり。ボタン・リンク・見出しは数えない）は100字未満。
  // 予算のいまは、段階の線と1文。のこりの文と出典のリンクは「続きと出典」のボタン（aria-expanded）でたたみ、開けば全部ある
  {
    const lifeLinks = (fy.lifeSrc || []).map(id => sourceById.get(id)).filter(Boolean);
    const lifeSentences = (fy.lifeNote.match(/[^。]+。?/g) || []).map(s => s.trim()).filter(Boolean);
    for (const [width, height] of [[390, 844], [360, 740], [1440, 900]]) {
      for (const scheme of SCHEMES) {
        const where = `最初の画面/${width}x${height}/${scheme}`;
        const { context, page, errors } = await newPage(browser, { viewport: { width, height }, colorScheme: scheme });
        await arrive(page, ...WHOLE);
        const m = await page.evaluate(() => {
          const tab = document.querySelector('.tabbar')?.getBoundingClientRect();
          const bottom = tab && tab.height ? tab.top : innerHeight;
          const art = document.querySelector('#v-flow .fl-river svg').getBoundingClientRect();
          const low = sel => Math.max(...[...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect().bottom));
          let prose = 0;
          const bits = [];
          for (const b of document.querySelectorAll('#main :is(p, li, dd)')) {
            const r = b.getBoundingClientRect();
            const t = b.textContent.replace(/\s+/g, '');
            if (!r.height || r.bottom > art.top + 1 || b.closest('.sr') || !(t.length >= 30 || /。/.test(t))) continue;
            prose += t.length;
            bits.push(t.slice(0, 20));
          }
          return { bottom, art: { top: art.top, bottom: art.bottom }, src: low('#v-flow .fl-src-n'), srcs: [...document.querySelectorAll('#v-flow .fl-src-n')].filter(e => e.getClientRects().length).length, total: low('#v-flow .fl-total'), prose, bits };
        });
        report.push(`${where}：図の上端 ${Math.round(m.art.top)}px（見える下端 ${Math.round(m.bottom)}px）、図より上の地の文 ${m.prose} 字`);
        check(where, '図の上端が最初の画面に入る', m.art.top < m.bottom, m);
        check(where, 'どの出どころの金額も、真ん中の合計も、最初の画面で読める', m.srcs === budget.src.length && m.src <= m.bottom && m.total <= m.bottom, m);
        check(where, '図より上の地の文は100字未満', m.prose < 100, m);
        // 予算のいま：段階の線、1文、「続きと出典」のボタン（はじめは閉じている）
        const life = await page.evaluate(() => {
          const w = document.querySelector('#fl-now');
          const b = w.querySelector('.k-fold-t');
          const flat = s => (s ?? '').replace(/\s+/g, '');
          return { steps: w.querySelectorAll('ol.mn-life li').length, now: w.querySelector('li[aria-current="step"] .tk-l')?.textContent ?? '', expanded: b?.getAttribute('aria-expanded') ?? null, label: flat(b?.textContent), lead: flat(w.querySelector('.mn-note')?.textContent), links: [...w.querySelectorAll('a')].filter(a => a.checkVisibility()).length };
        });
        check(where, '予算のいま：段階の線（いまの段階に印）', life.steps === budget.life.length && life.now === (budget.life.find(s => s.s === 'now') || {}).k, life);
        check(where, '予算のいま：見せる文は1文', life.lead === strip(lifeSentences[0]), life);
        check(where, '予算のいま：のこりと出典は「続きと出典」のボタンでたたんである', life.expanded === 'false' && life.links === 0 && life.label === (lifeSentences.length > 1 ? '続きと出典' : '出典'), life);
        if (width === 390) {
          // キーボードで開く：フォーカスはボタンのまま、文と出典のリンクが全部ある。もう一度で閉じる
          const btn = page.locator('#fl-now .k-fold-t');
          await btn.focus();
          await page.keyboard.press('Enter');
          await page.waitForSelector('#fl-now .k-fold-t[aria-expanded="true"]');
          const open = await page.evaluate(() => ({
            focus: document.activeElement === document.querySelector('#fl-now .k-fold-t'),
            text: document.querySelector('#fl-now').innerText.replace(/\s+/g, ''),
            hrefs: [...document.querySelectorAll('#fl-now a[href]')].filter(a => a.checkVisibility()).map(a => [a.getAttribute('href'), a.getAttribute('target')])
          }));
          check(where, '予算のいま：キーボードで開ける（フォーカスはボタンのまま）', open.focus, open);
          check(where, '予算のいま：開くと、どの文もある', lifeSentences.every(s => open.text.includes(strip(s))), { lifeSentences, text: open.text });
          check(where, '予算のいま：開くと、出典のリンクが全部ある（新しいタブ）', lifeLinks.length > 0 && same(open.hrefs, lifeLinks.map(s => [s.url, '_blank'])), open.hrefs);
          const p = await layoutProblems(page);
          check(where, '文字がはみ出さず、切れず、重ならない：予算のいまを開いたとき', p.length === 0, p);
          await page.keyboard.press('Enter');
          await page.waitForSelector('#fl-now .k-fold-t[aria-expanded="false"]');
          check(where, '予算のいま：もう一度押すと閉じる', (await page.locator('#fl-now a:visible').count()) === 0);
        }
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS, `flow-first-${width}-${scheme}.png`) });
        }
        check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  }

  // どの内訳も同じ主要経費の使いみち（防衛）：内訳のページの「防衛の事業を見る」で、使いみちのページの一覧の見出しが見え、フォーカスがそこへ移る。
  // 「戻る」で、内訳のページの、押したボタンにもどる。その使いみちが無い予算では、作った場合（いちばん大きい使いみちの内訳を同じ主要経費に）で
  const shared = budget.use.find(sameCats);
  const madeUse = shared ? null : budget.use.find(u => partsOf(u).length > 1);
  const madeCat = madeUse && partsOf(budget.use.find(u => partsOf(u).some(i => catsOf(i).length))).find(i => catsOf(i).length).cats[0];
  const sharedBudget = madeUse ? { ...budget, use: budget.use.map(u => (u === madeUse ? { ...u, drill: { ...u.drill, items: partsOf(u).map(i => ({ ...i, cats: [madeCat] })) } } : u)) } : budget;
  const withShared = (route, url) => (madeUse && url.endsWith('/data/budget/fy2026.json') ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sharedBudget) }) : route.continue());
  const grp = shared || madeUse;
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    for (const scheme of SCHEMES) {
      const where = `事業の一覧へ/${width}/${scheme}`;
      const { context, page, errors } = await newPage(browser, { viewport: { width, height }, colorScheme: scheme }, withShared);
      const part = partsOf(grp)[1];
      await arrive(page, ...at(part));
      const btn = page.locator('#fl-pj button');
      const label = strip(await btn.innerText());
      check(where, `内訳のページ：一覧の代わりに「${grp.name}の事業を見る」`, label === `${strip(grp.name)}の事業を見る` && (await page.locator('#v-flow .cats').count()) === 0, label);
      await btn.click();
      await there(page, ...at(grp));
      const headId = `fl-pj-${grp.id}-h`;
      await page.waitForFunction(id => document.activeElement?.id === id, headId, { timeout: 5000 }).catch(() => undefined);
      await settle(page);
      check(where, '「事業を見る」：フォーカスは一覧の見出し', (await focusedId(page)) === headId, await focusedId(page));
      const seen = await seenBand(page, `[id="${headId}"]`);
      check(where, '「事業を見る」：一覧の見出しが見える', inBand(seen), seen);
      check(where, '「事業を見る」：事業の一覧がある', (await page.locator(`#fl-pj-${grp.id} .cats-list li`).count()) > 0);
      await page.goBack();
      await there(page, ...at(part));
      await page.waitForFunction(() => document.activeElement?.matches('#fl-pj button'), null, { timeout: 5000 }).catch(() => undefined);
      const back = await seenBand(page, '#fl-pj button');
      check(where, '「戻る」で内訳のページの、押したボタンにもどる', (await page.evaluate(() => !!document.activeElement?.matches('#fl-pj button'))) && inBand(back), { focus: await focusedId(page), back });
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 事業のデータが無いとき・読み込めないとき（一覧の所で、どの画面とも同じ1行で小さく知らせる。もう一度読み込める）
  {
    const item = budget.use.flatMap(u => (sameCats(u) ? [] : partsOf(u))).find(i => catsOf(i).length);
    for (const scheme of SCHEMES) {
      const where = `事業のデータ/${scheme}`;
      const isRs = url => /data\/rs\/index\.json/.test(url);
      let mode = 'absent';
      // hold：返事を止めておく（「もう一度読み込む」のあいだの様子を、時間に頼らずに見る）。release で流す
      const held = [];
      let onHeld = null;
      const { context, page, errors } = await newPage(
        browser,
        { viewport: { width: 390, height: 844 }, colorScheme: scheme },
        (route, url) => {
          if (isRs(url) && mode === 'absent') return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
          if (isRs(url) && mode === 'fail') return route.abort();
          if (isRs(url) && mode === 'hold') {
            held.push(route);
            if (onHeld) onHeld();
            return undefined;
          }
          return route.continue();
        },
        isRs
      );
      await arrive(page, ...at(item));
      // ファイルが無い（404）ときも、見に来た人には「読み込めませんでした」の1行と「もう一度読み込む」（運営の言い方「まだ取り込まれていません」は出さない）
      const box = `#fl-pj-${item.id} .cats`;
      const line = `${box} [data-lf="line"]`;
      await page.waitForSelector(`${line} button`);
      const noFile = strip(await page.locator(line).innerText());
      check(where, 'ファイルが無いときも、読み込めなかったと1行で小さく知らせ、読み直せる', noFile.includes('事業の一覧を読み込めませんでした。') && !noFile.includes('まだ取り込まれていません') && (await page.locator(`${line}[role="status"] button`).innerText()) === 'もう一度読み込む', noFile);
      check(where, '事業のデータが無いときも、ほかの所（図・出典・ほかの使いみち）は、いつもどおり', (await page.locator('#v-flow .fl-branch').count()) > 0 && (await page.locator('#fl-origin a').count()) > 0 && (await page.locator('#fl-others li a').count()) === budget.use.length);
      mode = 'fail';
      await arrive(page, ...at(item));
      await page.waitForSelector(`${line} button`);
      check(where, '読み込めないときは「もう一度読み込む」', (await page.locator(`${line} button`).innerText()) === 'もう一度読み込む');
      // キーボードで押す（フォーカスして Enter）：返事を待つあいだは、同じ1行のまま「読み込んでいます」で、フォーカスは行に残る。
      // 届いたら、フォーカスは入った中身の最初（事業の数の所）へ。押してから出るまで、本文の外（body）へは一度も落とさない（描き終わりごとに見る）
      mode = 'hold';
      const arrived = new Promise(r => (onHeld = r));
      // 見張りは、ボタンにフォーカスしてから始める（それまでフォーカスは body にある）
      await page.locator(`${line} button`).focus();
      await page.evaluate(() => {
        window.__atBody = 0;
        window.__bodyWatch = true;
        const look = () => {
          if (!window.__bodyWatch) return;
          if (document.activeElement === document.body || !document.activeElement) window.__atBody++;
          requestAnimationFrame(look);
        };
        look();
      });
      await page.keyboard.press('Enter');
      await arrived;
      // 読み込み中の形に入れかえると行が消えるので、待つのは長くて5秒（ここで決めるのは、下の確かめ）
      await page.waitForFunction(sel => document.querySelector(sel)?.getAttribute('aria-busy') === 'true', line, { timeout: 5000 }).catch(() => undefined);
      const during = await page.evaluate(sel => { const b = document.querySelector(sel); return { onLine: !!b && document.activeElement === b, text: b ? b.textContent.trim() : '' }; }, line);
      check(where, '読み直しているあいだは、同じ1行のまま「読み込んでいます」で、フォーカスは行に残る', during.onLine && during.text === '事業の一覧を読み込んでいます…', during);
      mode = 'ok';
      for (const r of held.splice(0)) await r.continue();
      await page.waitForSelector(`${box} a.cats-row`);
      check(where, 'もう一度読み込むと、事業の一覧が出る', (await page.locator(`${box} a.cats-row`).count()) >= 1);
      await page.waitForFunction(sel => document.querySelector(sel)?.contains(document.activeElement), box, { timeout: 5000 }).catch(() => undefined);
      const after = await page.evaluate(() => {
        window.__bodyWatch = false;
        const a = document.activeElement;
        return { cls: a ? String(a.className) : null, text: a ? a.textContent.trim().slice(0, 40) : '', atBody: window.__atBody };
      });
      check(where, '届いたら、フォーカスは入った中身の最初（事業の数の所）へ。本文の外へは一度も落とさない', /^cats-(left|head|none)/.test(after.cls) && after.atBody === 0, after);
      const p = await layoutProblems(page);
      check(where, '文字がはみ出さず、切れず、重ならない', p.length === 0, p);
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 読み込んでいるあいだの形：事業の一覧の場所をとっておき、届いても、下の見出し（関連する動きなど）が動かない
  for (const width of FULL) {
    const where = `事業のデータを待つあいだ/${width}`;
    const item = budget.use.flatMap(u => (sameCats(u) ? [] : partsOf(u))).find(i => catsOf(i).length === 1);
    let release = null;
    const gate = new Promise(r => (release = r));
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: heightOf(width) }, colorScheme: 'light' }, async (route, url) => {
      if (/data\/rs\/index\.json/.test(url)) await gate;
      return route.continue();
    });
    await page.goto(`${BASE}#flow/${item.id}`);
    await page.waitForSelector('#v-flow .cats-loading[role="status"]');
    const wait = await page.evaluate(() => ({ name: document.querySelector('.cats-loading').getAttribute('aria-label'), h: document.querySelector('.cats-loading').getBoundingClientRect().height }));
    check(where, '読み込んでいることを、読み上げる名前で言う', /読み込んでいます/.test(wait.name || ''), wait);
    release();
    await page.waitForSelector('#v-flow .cats-list a.cats-row');
    const got = await page.evaluate(() => document.querySelector('#v-flow .cats').getBoundingClientRect().height);
    // 行の高さは決まっている（狭い幅で、2行の名前と2行の説明が重なった行だけ、16px 高くなる。5行で 80px まで）
    check(where, '届いた一覧の高さは、待っているあいだの形とほとんど同じ（下が大きく動かない）', Math.abs(got - wait.h) <= 80, { 待つあいだ: wait.h, 届いたあと: got });
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 動きを減らす設定：「防衛の事業を見る」のあと、一覧の見出しまで一度に動く（なめらかに動かさない）。
  // ここでは、書体を届かせない（書体の CSS を空で返す。画面は代わりの書体のまま）。書体は、データの読み込みが落ち着いてから
  // 0.5 秒あとに読み始める（src/main.tsx、src/data/load.ts の QUIET_MS）ので、動いているあいだと重なることがある。
  // 書体が届く途中は、画面の外の文の高さが一瞬変わり、ブラウザーがそのぶんページの位置（scrollY）を合わせる
  // （見出しは画面の同じところに見えたまま）。その一瞬を、なめらかな動きと取り違えないため
  {
    const where = '動きを減らす';
    let fontCss = 0;
    const noFonts = (route, url) => {
      if (!/\/assets\/fonts-[^/]*\.css(?:[?#]|$)/.test(url)) return withShared(route, url);
      fontCss++;
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    };
    // 書体は、この確かめが自分で止める（noFonts）。共通の準備（scripts/lib/faces.cjs）は、ここでは何もしない
    const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', faces: 'first-visit' }, noFonts);
    // 画面に描かれたページの位置を、1コマごとに覚える（そのコマを描いたあとに読むので、描く前に通るだけの位置は入らない）。
    // 一度に動けば、描かれる位置は「押す前」「次のページのいちばん上」「動いたあと」だけ。なめらかに動けば、あいだの位置が何コマも描かれる
    await context.addInitScript(() => {
      window.__painted = [];
      const tick = () => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => {
          if (window.__painted.length < 4000) window.__painted.push(Math.round(scrollY));
          requestAnimationFrame(tick);
        };
        ch.port2.postMessage(0);
      };
      requestAnimationFrame(tick);
    });
    /** 覚えた位置を取り出して、空にする（続けて同じ位置は、1つにまとめる） */
    const painted = async () => {
      const ys = await page.evaluate(() => window.__painted.splice(0));
      return ys.filter((y, i) => i === 0 || y !== ys[i - 1]);
    };
    const part = partsOf(grp)[1];
    // 事業のファイルを先に読んでおく（届いたときに一覧の高さが変わって、位置を合わせる動きが混ざらないように）
    await arrive(page, ...at(grp));
    await move(page, ...at(part));
    const btn = page.locator('#fl-pj button');
    await btn.scrollIntoViewIfNeeded();
    await settle(page);
    const y0 = await page.evaluate(() => Math.round(scrollY));
    await painted();
    await btn.click();
    await there(page, ...at(grp));
    await page.waitForFunction(id => document.activeElement?.id === id, `fl-pj-${grp.id}-h`, { timeout: 5000 }).catch(() => undefined);
    const y1 = Math.round(await settle(page));
    const seen = await painted();
    const head = await seenBand(page, `[id="fl-pj-${grp.id}-h"]`);
    check(where, '「事業を見る」のあと、一覧の見出しまで動いている', y1 > 0 && inBand(head), { y0, y1, head });
    check(where, 'なめらかに動かさない（描かれた位置は、押す前と、ページのいちばん上と、見出しのところだけ）', seen.length > 0 && seen.every(y => [y0, 0, y1].some(k => Math.abs(k - y) <= 1)), { y0, y1, painted: seen.slice(0, 12) });
    // 書体を届かせていないこと（書体の CSS の名前が変わって、上の決まりが当たらなくなったら、ここで分かる）。
    // 書体の CSS を取りに来る（空で返す）か、書体が入るまで待ってから見る。書体を配らないビルドでは、どちらも起きないまま時間が来る
    const facesNow = () => page.evaluate(() => document.fonts.size);
    for (let i = 0; i < 40 && fontCss === 0 && (await facesNow()) === 0; i++) await page.waitForTimeout(100);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const now = await facesNow();
    check(where, 'この確かめのあいだ、書体は届いていない（代わりの書体のまま）', now === 0, { now, fontCss });
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 関連する動きの行の段階の印：政策の動きの行と同じ印とことば（lib/updates.ts の updateStage。動きが属する案件を渡す）。
  // 審議が止まった法案（否決・審議未了・本院議了・参議院議了・議決不要など：docs/derive.md）の動きを、この確かめの中だけ、ある使いみちの分野の、きょうの日付・重要度100の動きにして、
  // 関連する動きに出す。行のことば（.sg-w）は、政策の動きの行のことばと同じで、止まったことを記録した出来事の文（「衆議院で否決」。国会だけのことばは、ふだんのことばで）。
  // 見る法案は、決まった番号ではなく、そのときのデータから選ぶ（止まった印 stop のあるものを先に）
  {
    const collected = await getJson('updates/latest.json');
    const matters = await getJson('matters.json').catch(() => null);
    const items = matters ? matters.items : [];
    /** その動きの一覧で見る、止まった法案と、その動き */
    const pick = latest => {
      const upOf = id => latest.items.find(x => x.id === id && !x.noise && x.stage && x.stage.steps && x.stage.steps.length);
      const candidates = items.filter(x => /^gian:/.test(x.id) && stopOf(x) && stopOf(x).idx != null && upOf(x.id));
      const m = candidates.find(x => (x.stop || '').trim()) || candidates[0];
      return m && { latest, m, u: upOf(m.id) };
    };
    // 人が中身を書いた法案は、集めた動きが一覧に無い。止まった法案がどれもそうなら、集めたままの動きを一覧にもどした形で見る（cases.cjs の collectedBills）
    const asIs = pick(collected);
    const backC = asIs ? null : cases.collectedBills({ updates: collected, matters });
    if (backC) console.log(`関連する動きの段階の印：集めたままの法案の動きを、一覧にもどして見る（${backC.from}）`);
    const { latest, m, u } = asIs || (backC && pick(backC.updates)) || {};
    const use = budget.use.find(x => x.theme);
    if (!m || !use) skip('関連する動きの段階の印', '関連する動きの行の、審議が止まった法案のことば', !m ? '実データ（matters.json）に、動きのある、審議が止まった法案が無い' : '予算のデータに、分野の付いた使いみちが無い');
    else {
      const s = stopOf(m);
      const e = s.idx != null ? m.events[s.idx] : null;
      const i = Math.min(u.stage.steps.length - 1, Math.max(0, Math.round(u.stage.index)));
      // 止まったことを記録した出来事が、動きのいまの段階と同じ名前の段階にあれば、ことばはその出来事の文
      const wantWord = e && STOPPED.test(u.stage.label || '') && m.steps[e.at] === u.stage.steps[i] ? plainWord(e.text) : null;
      const day = todayJst();
      for (const [width, scheme] of [[390, 'light'], [1440, 'dark']]) {
        const where = `関連する動きの段階の印/${width}/${scheme}`;
        console.log(`== ${where} ==`);
        const { context, page, errors } = await newPage(browser, { viewport: { width, height: heightOf(width) }, colorScheme: scheme }, async (route, url) => {
          if (!url.endsWith('/data/updates/latest.json')) return route.continue();
          return route.fulfill({ json: { ...latest, items: latest.items.map(x => (x.id === m.id ? { ...x, theme: use.theme, date: day, importance: 100 } : x)) } });
        });
        await arrive(page, ...at(use));
        const readMark = li => {
          const flat = t => (t ?? '').replace(/[\s\u200b]+/g, '');
          return { word: flat(li?.querySelector('.sg .sg-w')?.textContent), dots: li ? li.querySelectorAll('.sg .sg-d i').length : 0 };
        };
        const row = await page.locator(`#fl-links .is-moves li:has(a[href="#updates/${encodeURIComponent(m.id)}"])`).first().evaluate(readMark).catch(() => null);
        const p = await layoutProblems(page);
        check(where, '文字がはみ出さず、切れず、重ならない：関連する動きの行の段階の印', p.length === 0, p);
        // 同じ動きの、動きの一覧の行の印
        await page.goto(BASE + '#' + upAt(m.id));
        await page.waitForSelector(`[id="up-${m.id}"] .sg`, { timeout: 15000 }).catch(() => undefined);
        const up = await page.locator(`[id="up-${m.id}"]`).evaluate(readMark).catch(() => ({ word: '', dots: 0 }));
        check(
          where,
          `関連する動きの行（${m.id}）の段階のことばと点は、動きの一覧の行と同じ（審議が止まった法案は「${wantWord || '止まったことを記録した出来事'}」）`,
          !!row && !!up.word && row.word === up.word && row.dots === u.stage.steps.length && (!wantWord || row.word === strip(wantWord)),
          { row, up, wantWord }
        );
        check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  }

  // 代わりの書体：書体のスタイルシートを空で答え（書体は1つも届かない）、320px と 1440px で、はみ出しの見回りをもう一度。
  // 書体が届く前の画面と、書体を読めない人の画面も、はみ出さない
  for (const width of [320, 1440]) {
    const where = `代わりの書体/${width}`;
    console.log(`== ${where} ==`);
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: heightOf(width) }, colorScheme: 'light', faces: 'fallback' });
    await arrive(page, ...WHOLE);
    for (const [hash, name] of [WHOLE, ...budget.use.flatMap(u => [at(u), ...(partsOf(u).length ? [at(largest(u))] : [])]), ...budget.src.map(at)]) {
      await move(page, hash, name);
      const p = await layoutProblems(page);
      check(`${where} ${hash.split('/')[1] || '全体'}`, '文字がはみ出さず、切れず、重ならない', p.length === 0, p);
    }
    await F2.fallbackProof(page, where);
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  await browser.close();
  F2.report();
  console.log('\n' + report.join('\n'));
  if (skipped.length) console.log(`見なかった確かめ：\n${skipped.join('\n')}`);
  console.log(`\n${tally.checks} checks, ${failures.length} failures`);
  if (failures.length) {
    console.log(failures.join('\n'));
    process.exit(1);
  }
}

inPart('flow', run).catch(e => {
  console.error(e);
  process.exit(1);
});

/**
 * 日付の書き方の見回り（決まりは yukue/docs/dates.md。画面では src/lib/dates.ts）。ビルドしたものを実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方（scripts/browser-check.cjs と同じ）：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/browser-check-dates.cjs
 * Playwright はこのパッケージの依存には入れていない（NODE_PATH で、別に入れた node_modules を指す）。
 * 環境変数： YUKUE_URL（既定 http://127.0.0.1:4173/）、YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）、
 *   YUKUE_LABELS（確かめの1件ずつを書き出すファイル。scripts/lib/kit.cjs）
 *
 * 時計は、データを集めた日時（scripts/lib/pin.cjs）に止めて始める。画面は checks/shared/pages.cjs の一覧のすべて
 * （使っている人の設定と記録を置いた形と、はじめての人の形）と、政策の動きの1件・使いみちの中の項目・さがすの入口。見るところ：
 *   ・画面の文字（見えない読み上げの文字と、読み上げの名前・title も）に、2けたの年（「25.08」「25.12.26」「27年」）や、
 *     決まりの外の形（かっこの無い曜日「12.14 月」・斜線「12/14」・ISO「2026-12-14」・「土曜」）が無い
 *   ・曜日の無い日（「12月5日」「2026年12月5日」）は、その画面が読んだデータの文（人が書いた文・集めた題と説明）にそのままあるものだけ
 *     （画面が組み立てた日付は、どれも曜日つき。「政策の動き」の3つの所だけは、書き方がちがう：変わる日の列は、いつも年から。
 *     開いた行の段階の線は、曜日なし。前といまの中身は、人が書いた値。形は changeDateProblems で見る）
 *   ・日付の言うことが、画面の日とデータに合っている：曜日が正しい。年は、画面の日と同じ年なら書かず、ちがえば書く。
 *     「あと8日」「きょう」「（3日前）」は、となりの日付までの日数と同じ。ホームの補助金の図の札だけは、左の札が言った年をくり返さない（dropProblems）
 *   ・ここまでを、時計を3日・15日（年が変わる）・40日進めた画面でも。外国の時刻の端末（ロサンゼルス）では、日本の端末と、どの字も同じ
 *   ・お金の流れの段階の線は、決まりの短い形（「2025.08」「2025.12.26」「〜2026.04」「2027年」）か、ことば。
 *     10年の推移の軸は元号の年度（「平成29年度」「令和8年度」）で、見出しの年度と同じ書き方
 *   ・さがすの入口の事業の数の行と、事業と支出先の画面が、同じシートの年度（「令和8年度（2026年度）」）
 *   ・AIに聞くの、締切の答えにも、決まりの外の形が無い
 *   ・時計を3日・15日・40日進めたホームで、最初の画面（スクロールしない高さ。下のメニューに隠れる所は除く）に、集めた日時とその古さ（「3日前」）が出る
 *     （年が変われば、集めた日は年から書く）
 *   ・時計を8日・60日進めたとき（集めるしくみが止まったとき。src/lib/stale.ts）：制度をさがす・ウォッチ・マイページ・申請の準備・政策の動き・
 *     動きの一覧・さがすの帯と、ホームの受付中の補助金と、ページの終わりに、いつまでの情報かが、切れずに出る。広い窓では、はじめに押すものが
 *     最初の画面に残る。集めた日には出ない。「政策の動き」の帯は、法律と法案の記録がいつまでのものか（記録が新しいあいだは、言わない）
 *   ・予算の年度が終わった次の日の、お金の流れの段階の線：執行は済み、いまの段階は無く、年度が終わった日を言う
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const faces = require('./lib/faces.cjs');
const forms = require('./date-forms.cjs');
const { BASE, SHOTS, check, skip, tally, failures, useFaces, fontsSettled, staleAt, staleLineOf } = require('./lib/kit.cjs');
const { pinOf } = require('./lib/pin.cjs');
const { COL, STEP } = require('./lib/steps.cjs');
const { pagesOf, openAs, toPage, openFolds, openDock, arrived } = require('./checks/shared/pages.cjs');

const WIDTHS = [390, 1440];
const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

async function getJson(file) {
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

const jstDay = ms => new Date(ms + 9 * HOUR_MS).toISOString().slice(0, 10);

/** JSON の中の文字をすべて（データの文の集まり。画面の文字がデータの文そのものかを見るため） */
function stringsOf(x, out) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const v of x) stringsOf(v, out);
  else if (x && typeof x === 'object') for (const v of Object.values(x)) stringsOf(v, out);
  return out;
}

/** 時計を at に合わせた窓を開く R（置いてある設定と記録は、データの日のまま：その日に使った人が、あとで開いた形）。options は、窓の大きさや時刻の地域 */
const clockedAt = (R, at) => ({ ...R, browser: { newContext: async o => {
  const context = await R.browser.newContext(o);
  await context.clock.install({ time: at });
  return context;
} } });

/** who の人の窓を開く。corpus には、ページが読んだデータ（data/ の JSON）の文がたまる */
async function visit(R, who, at, options, route) {
  const v = await openAs(clockedAt(R, at), who, { colorScheme: 'light', ...options }, route);
  const corpus = [];
  v.context.on('response', async res => {
    const url = res.url();
    if (!url.startsWith(BASE + 'data/') || !/\.json(?:$|\?)/.test(url) || !res.ok()) return;
    try {
      stringsOf(await res.json(), corpus);
    } catch {
      /* 読めない中身は、画面のほうが「読み込めない」と出す */
    }
  });
  return { ...v, corpus };
}

/**
 * 「政策の動き」のふだんのページの、日付の書き方がちがう3つの所（docs/dates.md の表）：変わる日の列（大きな行と、たたんだ中の短い行。いつも年から。年から始まる
 * ものだけ）、開いた行の段階の線（曜日なし）、前といまの中身（人が書いた値：「2027年3月31日」→「2032年3月31日」。短い行では、文にして「2027年3月31日から、
 * 2032年3月31日に」）。まとまりの文字からは除き、形は changeDateProblems で見る
 */
const START_COL = '#v-updates .chg-rows:not(.is-call):not(.is-days) .chg-day, #v-updates .chg-lr .chg-day';
const START_DAY = '^\\d{4}年\\d{1,2}月\\d{1,2}日（';
const TRACK = '#v-updates .chg-track li';
// 「おもな発表」の短い行の下の字（「2026年11月13日（金）・経済産業省」）は、画面が組み立てた日付なので、ほかの文と同じ決まりで見る
const FACE = '#v-updates .chg-ft, #v-updates :is(#chg-done, #chg-gov, #chg-yet) .chg-lr .chg-w';

/**
 * 画面の文字：本文と「AIに聞く」の欄の文字（見えない読み上げの文字も）と、読み上げの名前・title・alt・placeholder。
 * 文字の節ごとに返す（画面が組み立てた日付は、ふつう、ひとつの節）
 */
const textsOf = page =>
  page.evaluate(({ START_COL, START_DAY, OWN }) => {
    /** 日付の書き方がちがう所の中か */
    const own = el => {
      const start = el.closest(START_COL);
      return !!el.closest(OWN) || (!!start && new RegExp(START_DAY).test(start.textContent.replace(/[\s\u200b]+/g, '')));
    };
    /** el の文字。日付の書き方がちがう所の中の字は除く */
    const words = el => {
      if (!el.querySelector(`${START_COL}, ${OWN}`)) return el.textContent || '';
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let t = '';
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!own(n.parentElement)) t += n.textContent;
      return t;
    };
    const out = [];
    const BLOCK = 'p, li, h1, h2, h3, h4, dt, dd, td, th, summary, figcaption, small, time, button, a, span.chip, .chip, .eyebrow, [role="note"]';
    const roots = [document.querySelector('#main'), document.querySelector('.dock'), document.querySelector('.hdr')].filter(Boolean);
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest('script, style, template, code, pre, textarea, .f2-drop')) continue;
        const t = n.textContent.replace(/\s+/g, ' ').trim();
        if (t) out.push({ t, kind: 'text', inBlock: !!el.closest(BLOCK), live: !!el.closest('[aria-live]'), el: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') });
      }
      for (const el of root.querySelectorAll('[aria-label], [title], [alt], [placeholder], [aria-description]')) {
        for (const a of ['aria-label', 'title', 'alt', 'placeholder', 'aria-description']) {
          const v = el.getAttribute(a);
          if (v && v.trim()) out.push({ t: v.replace(/\s+/g, ' ').trim(), kind: a, el: el.tagName.toLowerCase() });
        }
      }
      // ブロックの文字（いくつもの節に分かれた日付も、まとめて見る：「12.14」と「 月」が別の節のとき）
      for (const el of root.querySelectorAll(BLOCK)) {
        if (el.closest('.f2-drop') || own(el)) continue; // 図の札は dropProblems で、変わる日の列と段階の線などは changeDateProblems で見る
        const t = words(el).replace(/\s+/g, ' ').trim();
        if (t && t.length <= 20000) out.push({ t, kind: 'block', el: el.tagName.toLowerCase() });
      }
    }
    return out;
  }, { START_COL, START_DAY, OWN: `${TRACK}, ${FACE}` });

/**
 * 「政策の動き」のふだんのページの、変わる日の列（いつも年から。曜日と「あとN日」は、その日と合う）、開いた行の段階の線
 * （曜日を付けない。きょうと同じ年なら、年も書かない）、前といまの中身（データの値のまま）の、合わないもの。n は、見た日付の数
 */
async function changeDateProblems(page, day, corpusText) {
  const read = sel => page.locator(sel).evaluateAll(els => els.map(e => e.textContent.replace(/[\s\u200b]+/g, '')));
  const bad = [];
  let n = 0;
  for (const t of await read(START_COL)) {
    const m = /^(\d{4})年(\d{1,2})月(\d{1,2})日（(.)）/.exec(t);
    if (!m) continue; // 日の無いもの（「2027年度」「始まる日は未定」）と、いつまでの記録か（ふつうの書き方：truths で見る）
    n++;
    const ymd = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    if (forms.dowOf(ymd) !== m[4]) bad.push(`変わる日の列の曜日：「${t}」`);
    const left = /(日は、)?あと(\d+)日/.exec(t);
    if (left && !left[1] && Number(left[2]) !== forms.daysBetween(day, ymd)) bad.push(`変わる日の列の「あとN日」：「${t}」（画面の日 ${day}）`);
  }
  for (const t of await read(TRACK)) {
    for (const m of t.matchAll(/(?:(\d{4})年)?\d{1,2}月\d{1,2}日(（.）)?/g)) {
      n++;
      if (m[1] === day.slice(0, 4) || m[2]) bad.push(`段階の線の日付：「${m[0]}」 in ${t}`);
    }
  }
  for (const t of await read(FACE)) {
    for (const [whole] of t.matchAll(/(?:\d{4}年)?\d{1,2}月\d{1,2}日(?:（.）)?/g)) {
      n++;
      if (!corpusText.includes(whole)) bad.push(`前といまの中身の日付が、データに無い：「${whole}」 in ${t}`);
    }
  }
  return { n, bad };
}

// 見つけた形と、その前か後ろの字（同じ節の中の8字まで。4字はいる）が、データの文にそのままあれば、データの文（人が書いた・集めた）。
// データの文の名前のあとに画面が言葉を足すこと（「…（2026年11月20日公表）（新しいタブで開きます）」）があるので、前と後ろを別に見る
// 空白（画面の行の区切り・データの全角の空白）は、くらべる前に取る
const tight = s => s.replace(/[\s\u200b]/g, '');
const fromData = (corpusText, t, i, len) => {
  // まとまりの文字では、となりの項目の名前がすぐ前に付くことがあるので、8字から4字まで短くしながら見る
  for (let k = 8; k >= 4; k--) {
    if (i >= k && corpusText.includes(t.slice(i - k, i + len))) return true;
    if (t.length >= i + len + k && corpusText.includes(t.slice(i, i + len + k))) return true;
  }
  return false;
};

/**
 * ホームの補助金の図の、見えている札の日付（data-day がその日）：短い形（いつも年つき）か、長い形。長い形の年を書かなくてよいのは、
 * 画面の日と同じ年か、左の札がその年を言っているときだけ（図の上の月の目盛りと同じ）
 */
async function dropProblems(page, day) {
  const drops = await page.locator('.f2-drop').evaluateAll(ps => ps.filter(p => p.getClientRects().length).map(p => ({ end: p.dataset.day, says: [...p.querySelectorAll('b')].filter(b => b.getClientRects().length).map(b => b.textContent.trim()) })));
  return drops.flatMap(({ end, says }, i) => {
    const said = i > 0 && drops[i - 1].end.slice(0, 4) === end.slice(0, 4);
    const ok = [forms.dayCompact(end, day), said ? forms.dayText(end, end) : forms.dayText(end, day)];
    return says.length === 1 && ok.includes(says[0]) ? [] : [`図の札（${end}）：「${says.join('」「')}」`];
  });
}

/** 決まりの外の形と、データの文に無い曜日の無い日 */
function ruleProblems(texts, corpusText) {
  const bad = new Set();
  // ひとつの節の中の文字（ブロックの文字で見つけた形が、ひとつの節の中にもあれば、そこで見た）
  const nodeTexts = texts.filter(x => x.kind !== 'block').map(x => x.t);
  const inOneNode = s => nodeTexts.some(t => t.includes(s));
  for (const { t, kind, el, inBlock } of texts) {
    for (const r of forms.RULE_BREAKS) {
      const g = new RegExp(r.re.source, r.re.flags.includes('g') ? r.re.flags : r.re.flags + 'g');
      for (const m of t.matchAll(g)) {
        // ブロックの文字は、節をまたいだ形だけを見る（ひとつの節の中の形は、節のほうで見た）
        if (kind === 'block' && inOneNode(m[0])) continue;
        if (fromData(corpusText, tight(t), tight(t.slice(0, m.index)).length, tight(m[0]).length)) continue;
        bad.add(`${r.name}：「${m[0]}」 in ${kind} ${el}：${t.slice(0, 120)}`);
      }
    }
    // 文は、ことばの切れ目ごとに別の節に分かれているので、日付は、まとまり（段落・行・リンク）の文字で見る
    if (inBlock) continue;
    const whole = tight(t);
    for (const m of whole.matchAll(forms.BARE_DAY)) {
      if (fromData(corpusText, whole, m.index, m[0].length)) continue;
      // 同じ名前の案が2つあるときに、名前に添える日（「（10月20日に出た案）」）。かっこの中なので、曜日を付けない
      if (/（$/.test(whole.slice(0, m.index)) && whole.startsWith('に出た案）', m.index + m[0].length)) continue;
      bad.add(`曜日の無い日：「${m[0]}」 in ${kind} ${el}：${whole.slice(Math.max(0, m.index - 30), m.index + 60)}`);
    }
  }
  return [...bad];
}

const DAY = '(?:(\\d{4})年)?(\\d{1,2})月(\\d{1,2})日（([日月火水木金土])）';
/**
 * 日付の言うことが、画面の日 day と合っているか：曜日・年の書き方・「あとN日」「きょう」「あした」「N日前」。
 * どの節やまとまりの文字でも、日付と、そのすぐ前かうしろの日数を読む（あいだの空白は、画面の見た目だけのもの）。返すのは { n 見た日付の数, bad }
 */
function truths(texts, corpusText, day) {
  const bad = new Set();
  let n = 0;
  const ymdOf = (y, m, d) => `${y || day.slice(0, 4)}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  for (const x of texts) {
    if (x.inBlock) continue; // まとまりの文字で見る
    const t = tight(x.t);
    const at = `in ${x.kind} ${x.el}：${t.slice(0, 80)}`;
    for (const m of t.matchAll(new RegExp(DAY, 'g'))) {
      if (fromData(corpusText, t, m.index, m[0].length) || /\d$/.test(t.slice(0, m.index))) continue;
      n++;
      const ymd = ymdOf(m[1], m[2], m[3]);
      if (forms.dowOf(ymd) !== m[4]) bad.add(`「${m[0]}」は、${ymd.slice(0, 4)}年なら（${forms.dowOf(ymd)}） ${at}`);
      if (m[1] === day.slice(0, 4)) bad.add(`「${m[0]}」は、画面の日と同じ年なので、年を書かない ${at}`);
    }
    // 日数のことばと、そのとなりの日付。うしろに日付（行の左の締切）、前に日付（「締切 …・あとN日」「…7:05（3日前）」）
    const pairs = [
      ...[...t.matchAll(new RegExp(`(あと(\\d+)日|きょう|あした)${DAY}`, 'g'))].map(m => ({ all: m[0], n: m[2] ? Number(m[2]) : m[1] === 'きょう' ? 0 : 1, ymd: ymdOf(m[3], m[4], m[5]) })),
      ...[...t.matchAll(new RegExp(`締切${DAY}(?:\\d{1,2}時|\\d{1,2}:\\d{2})?(?:まで)?・(あと(\\d+)日|きょうまで)`, 'g'))].map(m => ({ all: m[0], n: m[6] ? Number(m[6]) : 0, ymd: ymdOf(m[1], m[2], m[3]) })),
      ...[...t.matchAll(new RegExp(`${DAY}(?:\\d{1,2}:\\d{2})?（(きょう|きのう|(\\d+)日前)）`, 'g'))].map(m => ({ all: m[0], n: m[6] ? -Number(m[6]) : m[5] === 'きょう' ? 0 : -1, ymd: ymdOf(m[1], m[2], m[3]) }))
    ];
    for (const p of pairs) if (forms.daysBetween(day, p.ymd) !== p.n) bad.add(`「${p.all}」は、画面の日 ${day} から ${forms.daysBetween(day, p.ymd)}日 ${at}`);
  }
  return { n, bad: [...bad] };
}

/** 一覧のほかに見る画面：政策の動きの1件（重要度の高いもの・締切のあるもの）、使いみちの中の項目、さがすの入口 */
function morePages({ data, today }) {
  const top = [...data.updates.items].filter(u => !u.noise).sort((a, b) => (b.importance || 0) - (a.importance || 0))[0];
  const due = data.updates.items.find(u => u.deadline && u.deadline >= today && !u.noise);
  const drill = data.budget.use.find(u => u.drill && u.drill.items && u.drill.items.length);
  return [
    ...(top ? [{ name: '政策の動きの1件', hash: 'updates/' + top.id, view: 'updates' }] : []),
    ...(due ? [{ name: '政策の動きの1件（締切あり）', hash: 'updates/' + due.id, view: 'updates' }] : []),
    ...(drill ? [{ name: '使いみちの中の項目', hash: 'flow/' + drill.drill.items[0].id, view: 'flow', ready: '#v-flow .fl-trunk' }] : []),
    { name: 'さがすの入口', hash: 'search', view: 'search' }
  ].map(p => ({ who: 'used', ...p }));
}

/** すべての画面を、時計 at・窓 options でまわって、見回る。画面の名前 → 文字 を返す */
async function walk(R, where, at, options) {
  const day = jstDay(at);
  const seen = new Map();
  let dates = 0;
  for (const who of ['used', 'new']) {
    const { context, page, errors, corpus } = await visit(R, who, at, options);
    for (const p of [...pagesOf(R), ...morePages(R)].filter(x => x.who === who)) {
      await toPage(page, p);
      await arrived(page);
      await openFolds(page);
      // たたんだ説明は、どれも開いて見る（見えないままの文字も、読み上げでは読まれる）
      await page.evaluate(() => document.querySelectorAll('#main details:not([open])').forEach(d => d.setAttribute('open', '')));
      const texts = await textsOf(page);
      const corpusText = tight(corpus.join('|'));
      const problems = ruleProblems(texts, corpusText);
      check(`${where} ${p.name}`, '日付：2けたの年や、決まりの外の形が無い（曜日の無い日は、データの文にあるものだけ）', problems.length === 0, problems.slice(0, 8));
      const told = truths(texts, corpusText, day);
      told.bad.push(...(await dropProblems(page, day)));
      const changes = await changeDateProblems(page, day, corpusText);
      told.n += changes.n;
      told.bad.push(...changes.bad);
      if (p.name === '政策の動き') check(`${where} ${p.name}`, '日付：変わる日の列と、開いた行の段階の線の日付を、読んで見ている', changes.n > 8, changes);
      dates += told.n;
      check(`${where} ${p.name}`, '日付：曜日と年の書き方が正しく、「あとN日」「きょう」「N日前」は、となりの日付と合う', told.bad.length === 0, told.bad.slice(0, 6));
      // 「お知らせ」の欄（aria-live）は、読み込みの途中で言ったことが残るので、端末どうしではくらべない
      seen.set(p.name, texts.filter(x => x.kind !== 'block' && !x.live).map(x => x.t));
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `dates-${where.replace(/[^\w+]+/g, '_')}-${p.name}.png`) });
      }
    }
    check(`${where}${who === 'new' ? '（はじめて）' : ''}`, 'ページとコンソールのエラーが無い', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
  check(where, '日付を、ほんとうに読んで見ている', dates > 100, { dates });
  return seen;
}

/** お金の流れの段階の線と推移の軸、シートの年度、AIに聞くの締切の答え */
async function places(R, width, at) {
  const { data } = R;
  const where = `${width}`;
  const { context, page, corpus } = await visit(R, 'new', at, { viewport: { width, height: width <= 600 ? 844 : 900 } });
  await toPage(page, { hash: 'flow', view: 'flow', ready: '#v-flow .fl-river' });
  const life = await page.$$eval('#v-flow ol.life li', lis => lis.map(li => li.textContent.replace(/\s+/g, ' ').trim()));
  const lifeDates = data.budget.life.map(s => s.d);
  check(where, 'お金の流れの段階の線：データの日付（決まりの短い形かことば）のとおり', life.length === lifeDates.length && lifeDates.every((d, i) => life[i].includes(d)), { life, lifeDates });
  check(where, 'お金の流れの段階の線：短い形は4けたの年（「2025.08」「〜2026.04」「2027年」）', lifeDates.every(d => /^〜?\d{4}\.\d{2}(?:\.\d{2})?$|^\d{4}年$|^[^\d]+$/.test(d)), lifeDates);
  // 軸の名前：広い窓はどの年も。せまい窓は、見えているはじめの数字の年と、いちばん新しい年（components/flow/Years.tsx）
  const axis = await page.$$eval('#v-flow .fl-years li', lis => lis.map(li => ({ name: ((li.querySelector('.fl-yn') || {}).textContent || '').replace(/\s+/g, ''), figure: !li.querySelector('.fl-yv').matches('.sr') })));
  const years = (data.budget.fy.years || []).slice(-axis.length).map(forms.fyLabel);
  const first = axis.findIndex(a => a.figure);
  const named = width >= STEP.tall ? years : years.map((y, i) => (i === first || i === years.length - 1 ? y : ''));
  check(where, '10年の推移の軸：元号の年度（見出しの年度と同じ書き方）で、名前は、そばの数字の年', years.length > 1 && first >= 0 && JSON.stringify(axis.map(a => a.name)) === JSON.stringify(named), { axis: axis.map(a => a.name), named });
  // さがすの入口は、事業の一覧を読んだあとにシートの年度を言う。事業でさがしてから、同じページのまま入口へもどる
  if (data.rs && data.rs.sheetYear) {
    const sheet = `${forms.fyFull(data.rs.sheetYear)}のシート`;
    await toPage(page, { hash: 'search/q=' + encodeURIComponent('事業'), view: 'search', ready: '#v-search .sx-row' });
    await toPage(page, { hash: 'search', view: 'search' });
    await page.waitForFunction(() => /のシート/.test((document.querySelector('#v-search') || {}).innerText || ''), null, { timeout: 30000 }).catch(() => undefined);
    const s1 = (await page.locator('#v-search').innerText()).replace(/\s+/g, '');
    await toPage(page, { hash: 'projects', view: 'projects', ready: '#v-projects .pj-list > li' });
    const s2 = (await page.locator('#v-projects').innerText()).replace(/\s+/g, '');
    check(where, `シートの年度：さがすの入口と事業と支出先の画面が、同じ「${sheet}」`, s1.includes(sheet) && s2.includes(sheet), { search: s1.includes(sheet), projects: s2.includes(sheet) });
  }
  // AIに聞く（かんたん応答）：締切の答え
  await toPage(page, { hash: 'home', view: 'home' });
  await openDock(page);
  const before = await page.locator('.dock .msg').count();
  await page.fill('#q', '締切が近い制度は？');
  await page.keyboard.press('Enter');
  await page.waitForFunction(n => document.querySelectorAll('.dock .msg').length > n + 1, before, { timeout: 60000 });
  // 答えの文は少しずつ出るので、出し終わるまで待つ（途中の「12月17日」は、曜日がまだ出ていないだけ）
  await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 60000 });
  await fontsSettled(page);
  const texts = await textsOf(page);
  const corpusText = tight(corpus.join('|'));
  const problems = [...ruleProblems(texts, corpusText), ...truths(texts, corpusText, jstDay(at)).bad];
  check(`${where} AIに聞く`, '日付：かんたん応答の答えにも、決まりの外の形が無い', problems.length === 0, problems.slice(0, 12));
  await context.close();
}

const STALE_BANDS = ['制度をさがす', 'すべての制度', '受付中の補助金', 'ウォッチ', 'マイページ', '申請の準備', '政策の動き', '動きの一覧', 'さがす（結果）', '制度をさがす（はじめて）', 'ウォッチ（はじめて）', 'マイページ（はじめて）'];

/** 画面の文 sel（はじめのもの）の中で、ことば word が1行にあるか。途中で折れていれば false、文に無ければ null（空白は、どちらも数えない） */
const oneLine = (page, sel, word) =>
  page.evaluate(
    ({ sel, word }) => {
      const el = [...document.querySelectorAll(sel)].find(e => e.getClientRects().length && e.textContent.replace(/[\s\u200b]+/g, '').includes(word));
      if (!el) return null;
      const chars = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) for (let k = 0; k < n.data.length; k++) if (!/[\s\u200b]/.test(n.data[k])) chars.push([n, k]);
      const from = chars.map(([n, k]) => n.data[k]).join('').indexOf(word);
      const mids = chars.slice(from, from + word.length).map(([n, k]) => {
        const g = document.createRange();
        g.setStart(n, k);
        g.setEnd(n, k + 1);
        const b = g.getBoundingClientRect();
        return (b.top + b.bottom) / 2;
      });
      return Math.max(...mids) - Math.min(...mids) < 8;
    },
    { sel, word }
  );
/** 日付の、年のうしろ（細い列では、年のあとでだけ折れてよい） */
const pastYear = day => day.replace(/^\d{4}年/, '');

/**
 * 集めた日から days 日あとに、いつまでの情報かを言う所（days が 0 なら、どこにも出ない）。
 * 集めた日（0）は、どのファイルも、いま集めたものとして答える（データの動きの一覧は、もう古いことがある：人が法律と法案だけを書き足した日）。
 * 「政策の動き」の帯は、法律と法案の記録が古いときだけ言う（意見の募集とそのほかの発表の古さは、その節の説明で言う：部分 changes）
 */
async function stale(R, width, pin, days) {
  const fresh = !days && new Date(pin - 60 * 1000).toISOString();
  const files = fresh ? Object.fromEntries([['updates/latest.json', R.data.updates], ['programs/jgrants.json', R.data.jgrants], ['matters.json', R.data.matters]].filter(([, x]) => x).map(([f, x]) => [f, { ...x, generatedAt: fresh }])) : {};
  const data = fresh ? { ...R.data, updates: files['updates/latest.json'], jgrants: files['programs/jgrants.json'], matters: files['matters.json'] } : R.data;
  const serve = async r => {
    const f = Object.keys(files).find(x => r.request().url().split('?')[0] === `${BASE}data/${x}`);
    if (f) await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(files[f]) });
    return !!f;
  };
  const at = pin + days * DAY_MS;
  const day = jstDay(at);
  const where = `${width} 集めてから${days}日`;
  const height = width <= 600 ? 844 : 900;
  const got = data.updates.generatedAt;
  const grants = `${forms.dayText(forms.jstOf((data.jgrants || data.updates).generatedAt).ymd, day)}までに集めた分です。そのあとに始まった補助金は、入っていません。`;
  /** sel の要素：見える文字、切れているか、最初の画面に入るか */
  const read = (page, sel) =>
    page.evaluate(
      ({ sel, height }) => {
        const main = document.querySelector('#main');
        const first = [...main.querySelectorAll('button, input, select, a.btn')].find(e => e.getClientRects().length && !e.closest('.sr'));
        return {
          lines: [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(e => {
            const box = e.getBoundingClientRect();
            const inside = [e, ...e.querySelectorAll('*')].every(x => x.scrollWidth <= x.clientWidth + 1 || getComputedStyle(x).display === 'inline');
            return { t: e.innerText.replace(/[\s\u200b]+/g, ''), whole: inside && box.left >= 0 && box.right <= innerWidth + 0.5 };
          }),
          over: document.documentElement.scrollWidth - innerWidth,
          button: first ? { t: (first.innerText || first.getAttribute('placeholder') || '').slice(0, 40), bottom: Math.round(first.getBoundingClientRect().bottom), ok: first.getBoundingClientRect().bottom <= height } : null
        };
      },
      { sel, height }
    );
  for (const who of ['used', 'new']) {
    const { context, page } = await visit(R, who, at, { viewport: { width, height } }, serve);
    for (const p of pagesOf(R).filter(x => x.who === who && STALE_BANDS.includes(x.name))) {
      await toPage(page, p);
      const s = await read(page, '#main .k-stale');
      const line = staleLineOf(data, day, width < COL.rows, p.name);
      const until = forms.dayText(forms.jstOf(p.name === '政策の動き' && data.matters ? data.matters.generatedAt : got).ymd, day);
      if (!days || (p.name === '政策の動き' && !staleAt(data.matters.generatedAt, day))) check(`${where} ${p.name}`, days ? '古い情報：法律と法案の記録が新しいあいだは、帯では言わない' : '古い情報：集めた日には、何も言わない', s.lines.length === 0, s.lines);
      else {
        check(`${where} ${p.name}`, '古い情報：いつまでの情報かを、帯で1回だけ言い、どこも切れない', s.lines.length === 1 && s.lines[0].t === line && s.lines[0].whole && s.over <= 0, { got: s, want: line });
        check(`${where} ${p.name}`, '古い情報：日付は、曜日の前で折れない', (await oneLine(page, '#main .k-stale', pastYear(until))) === true, until);
        if (width >= STEP.dock) check(`${where} ${p.name}`, '古い情報：はじめに押すものは、最初の画面に残る', !!s.button && s.button.ok, s.button);
      }
    }
    if (who === 'new') {
      await toPage(page, { hash: 'home', view: 'home' });
      const s = await read(page, '#main .hm-old');
      const programs = (await page.locator('#main .hm-prg .hm-p').first().textContent()).replace(/[\s\u200b]+/g, '');
      const checked = /\d{1,2}月\d{1,2}日（.）/.exec(programs);
      if (checked) check(`${where} ホーム`, '日付：制度を確かめた日は、曜日の前で折れない', (await oneLine(page, '#main .hm-prg .hm-p', checked[0])) === true, programs);
      if (data.jgrants) check(`${where} ホーム`, days ? '古い情報：受付中の補助金の数のそばに、いつまでに集めた分か' : '古い情報：集めた日には、何も言わない', days ? s.lines.length === 1 && s.lines[0].t === grants && s.lines[0].whole && s.over <= 0 : s.lines.length === 0, { got: s, want: grants });
      // ホームとお金の流れの終わりには、情報源の波がある。集めた日時の1行は、ほかの画面の終わり
      await toPage(page, { hash: 'about', view: 'about' });
      const foot = await read(page, '.foot-p .sn');
      const want = `動きと補助金は、${days ? forms.collectedText(got, day) : `${forms.dayText(forms.jstOf(got).ymd, day)}${forms.jstOf(got).time}`}に集めたものです。`;
      check(where, 'ページの終わり：集めた日時（古ければ、何日前かも）が、切れずに出る', foot.lines.some(l => l.t === want && l.whole), { got: foot.lines, want });
      const matter = data.matters.items.find(m => m.origin === 'bill' && m.steps?.length > 1 && m.events?.some(e => /^\d{4}-\d{2}-\d{2}$/.test(e.date)));
      if (matter) {
        const last = matter.events.filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e.date)).at(-1).date;
        await toPage(page, { hash: `watch/${encodeURIComponent(matter.id)}`, view: 'watch', ready: '#v-watch .w-ev' });
        check(`${where} ウォッチの案件`, '日付：これまでの経過の日は、曜日の前で折れない', (await oneLine(page, '#v-watch .w-ev time', pastYear(forms.dayText(last, day)))) === true, last);
        const { lines } = await read(page, '#v-watch .life-asof');
        const seen = staleAt(data.matters.generatedAt, day);
        check(`${where} ウォッチの案件`, seen ? '古い情報：開いた案件の段階のそばで、いつまでの記録かを1回だけ言う' : '古い情報：記録が新しいあいだは、何も言わない', seen ? lines.length === 1 && lines[0].t === `${seen.day}までの記録です。` && lines[0].whole : lines.length === 0, lines);
      }
    }
    await context.close();
  }
}

/** 予算の年度が終わった次の日の、段階の線（src/lib/money/life.ts） */
async function yearEnd(R, width) {
  const { life, fy } = R.data.budget;
  const year = Number(fy.west.slice(0, 4)) + 1;
  const where = `${width} 年度が終わった次の日`;
  if (!life.some(s => s.k === '執行' && s.s === 'now')) return skip(where, '段階の線', 'データの、いまの段階が執行でない');
  const { context, page } = await visit(R, 'new', Date.parse(`${year}-04-01T09:00:00+09:00`), { viewport: { width, height: width <= 600 ? 844 : 900 } });
  await toPage(page, { hash: 'flow', view: 'flow', ready: '#v-flow .fl-river' });
  const got = await page.locator('#v-flow').evaluate(v => ({
    run: [...v.querySelectorAll('ol.life li')].filter(li => li.textContent.includes('執行')).map(li => li.textContent.replace(/\s+/g, '')),
    now: v.querySelectorAll('ol.life li[aria-current]').length,
    said: v.textContent.replace(/[\s\u200b]+/g, '')
  }));
  const said = `${fy.label}は、3月31日（${forms.dowOf(`${year}-03-31`)}）に終わりました。`;
  check(where, 'お金の流れの段階の線：執行は済み（〜年.03）で、「いまここ」は無く、年度が終わったことを言う', got.run.length === 1 && got.run[0].includes(`〜${year}.03`) && got.now === 0 && !got.said.includes('いまここ') && got.said.includes(said), { run: got.run, now: got.now, want: said });
  const ended = /3月31日（.）/.exec(said)[0];
  check(where, 'お金の流れの段階の線：年度が終わった日は、途中で折れない', (await oneLine(page, '#v-flow .mn-note', ended)) === true, ended);
  return context.close();
}

async function run() {
  const t0 = Date.now();
  const data = {
    updates: await getJson('updates/latest.json'),
    matters: await getJson('matters.json'),
    programs: await getJson('programs/curated.json'),
    jgrants: await getJson('programs/jgrants.json').catch(() => null),
    briefing: await getJson('briefing.json').catch(() => null),
    run: await getJson('runs/latest.json').catch(() => null),
    datasets: await getJson('runs/datasets.json').catch(() => null),
    budget: await getJson('budget/fy2026.json'),
    rs: await getJson('rs/index.json').catch(() => null),
    payees: await getJson('rs/payees.json').catch(() => null)
  };
  if (!Array.isArray(data.programs)) data.programs = data.programs.items || [];
  const pin = pinOf(data);
  const today = jstDay(pin);
  console.log(`時計：${new Date(pin).toISOString()}（日本時間の ${today}）`);

  const browser = await chromium.launch();
  const F = await faces.prepare(browser, { bases: [BASE], check, skip });
  useFaces(F.settle);
  const deepViews = [
    ...(data.rs && data.rs.projects.length ? [{ view: 'project', id: data.rs.projects[0].id, kind: '事業' }] : []),
    ...(data.payees && data.payees.items.length ? [{ view: 'payee', id: data.payees.items[0].id, kind: '支出先' }] : [])
  ];
  const R = { browser, F, data, today, NOW_MS: pin, deepViews };

  // どの画面も：集めた日（電話と広い窓）、3日・15日（年が変わる）・40日あと、外国の時刻の端末。2つずつ並べて開く
  const at390 = { viewport: { width: 390, height: 844 }, hasTouch: true };
  const at1440 = { viewport: { width: 1440, height: 900 } };
  const seen = new Map();
  const walks = [
    ['390', pin, at390],
    ['1440', pin, at1440],
    ['390 +3日', pin + 3 * DAY_MS, at390],
    ['1440 +15日', pin + 15 * DAY_MS, at1440],
    ['390 +40日', pin + 40 * DAY_MS, at390],
    ['1440 ロサンゼルス', pin, { ...at1440, timezoneId: 'America/Los_Angeles' }]
  ];
  await Promise.all([0, 1].map(async () => {
    while (walks.length) {
      const [where, at, options] = walks.shift();
      console.log(`== ${where} ==`);
      seen.set(where, await walk(R, where, at, options));
    }
  }));
  for (const [name, here] of seen.get('1440')) {
    const there = seen.get('1440 ロサンゼルス').get(name) || [];
    const differ = here.map((t, i) => [t, there[i]]).filter(([a, b]) => a !== b);
    check(`1440 ロサンゼルス ${name}`, '日付：外国の時刻の端末でも、日本の端末と、どの字も同じ', here.length === there.length && differ.length === 0, { n: [here.length, there.length], differ: differ.slice(0, 3) });
  }
  for (const width of WIDTHS) await places(R, width, pin);

  // 集めるしくみが止まって8日・60日。集めた日には、どこも言わない
  for (const width of WIDTHS) {
    for (const days of [0, 8, 60]) await stale(R, width, pin, days);
    await yearEnd(R, width);
  }

  // 時計を3日・15日・40日進めたホーム：最初の画面に、集めた日時の古さ
  const at = data.updates.generatedAt;
  for (const days of [3, 15, 40]) {
    for (const width of WIDTHS) {
      const later = pin + days * DAY_MS;
      const day = jstDay(later);
      const want = forms.collectedText(at, day);
      const where = `${width} +${days}日`;
      const { context, page } = await visit(R, 'new', later, { viewport: { width, height: width <= 600 ? 844 : 900 } });
      await toPage(page, { hash: 'home', view: 'home' });
      // 集めた日時の文を丸ごと持つ、いちばん内側の要素（日付が折らない囲みに分かれていても1つ）。その四角が、まるごと最初の画面の中にあること。
      // 画面の下に固定した帯（狭い幅の下のタブ）に隠れる所は、最初の画面に入れない
      const seenTop = await page.evaluate(want => {
        let vh = innerHeight;
        for (const e of document.querySelectorAll('body *')) {
          const pos = getComputedStyle(e).position;
          if (pos !== 'fixed' && pos !== 'sticky') continue;
          const r = e.getBoundingClientRect();
          if (r.height && r.bottom >= innerHeight - 1 && r.top > innerHeight / 2) vh = Math.min(vh, r.top);
        }
        const w = want.replace(/\s+/g, '');
        const has = [...document.querySelectorAll('#main *')].filter(e => !e.closest('.sr') && e.textContent.replace(/\s+/g, '').includes(w));
        const hit = [];
        for (const e of has.filter(e => !has.some(o => o !== e && e.contains(o)))) {
          const r = e.getBoundingClientRect();
          if (r.height && r.top >= 0 && r.bottom <= vh) hit.push(`${e.textContent.replace(/\s+/g, '').slice(0, 80)}（上から${Math.round(r.top)}px）`);
        }
        return hit;
      }, want);
      const age = days === 1 ? 'きのう' : `${forms.daysBetween(forms.jstOf(at).ymd, day)}日前`;
      check(where, `ホームの最初の画面に、集めた日時と古さ（「${want}」）`, seenTop.length > 0 && want.includes(age), { want, seenTop: seenTop.slice(0, 3) });
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `dates-age-${days}d-${width}.png`), fullPage: false });
      }
      await context.close();
    }
  }

  F.report();
  await browser.close();
  console.log(`\n${tally.checks} checks, ${failures.length} failures（${((Date.now() - t0) / 1000).toFixed(1)}秒）`);
  if (failures.length) {
    console.log('\n失敗：');
    for (const f of failures) console.log('  ' + f);
    process.exit(1);
  }
}

run().catch(e => {
  console.error(e);
  process.exit(1);
});

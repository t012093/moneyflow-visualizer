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
 *     （画面が組み立てた日付は、どれも曜日つき）
 *   ・日付の言うことが、画面の日とデータに合っている：曜日が正しい。年は、画面の日と同じ年なら書かず、ちがえば書く。
 *     「あと8日」「きょう」「（3日前）」は、となりの日付までの日数と同じ
 *   ・ここまでを、時計を3日・15日（年が変わる）・40日進めた画面でも。外国の時刻の端末（ロサンゼルス）では、日本の端末と、どの字も同じ
 *   ・お金の流れの段階の線は、決まりの短い形（「2025.08」「2025.12.26」「〜2026.04」「2027年」）か、ことば。
 *     10年の推移の軸は元号の年度（「平成29年度」「令和8年度」）で、見出しの年度と同じ書き方
 *   ・さがすの入口の事業の数の行と、事業と支出先の画面が、同じシートの年度（「令和8年度（2026年度）」）
 *   ・AIに聞くの、締切の答えにも、決まりの外の形が無い
 *   ・締切の書き方は、どの画面でも同じ（幅 320・390・1440px）：Jグランツの補助金の締切と上限額は、制度をさがすの行と、さがすの行で同じ文字。
 *     きょうから10年より先の仮の締切は、行のいちばん左が「締切の定めなし」と「Jグランツの記載は2124年3月31日（金）」、文の中（ウォッチの待ち受けに
 *     合ったもの）では「締切 定めなし（…）」で、あと何日かを数えず、残りの日数の線も、締切のウォッチのボタンも置かない。前にウォッチに置いたものも
 *     同じで、ホームの「ウォッチ中の締切」には数えない。上限額は、記録の額どおり（切り上げない：「上限279.8万円」）
 *   ・日付（「12月17日（木）4:30」）と古さ（「（きょう）」）は、途中で折れない（折れてよいのは「2027年」のあとだけ）
 *   ・時計を3日・15日・40日進めたホームで、最初の画面（スクロールしない高さ。下のメニューに隠れる所は除く）に、集めた日時とその古さ（「3日前」）が出る
 *     （年が変われば、集めた日は年から書く。幅 320・390・1440px と、たけの短いスマホ 375×667）
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const faces = require('./lib/faces.cjs');
const forms = require('./date-forms.cjs');
const { BASE, SHOTS, check, skip, tally, failures, useFaces, fontsSettled } = require('./lib/kit.cjs');
const { pinOf } = require('./lib/pin.cjs');
const { STEP } = require('./lib/steps.cjs');
const { pagesOf, openAs, toPage, openFolds, openDock, arrived } = require('./checks/shared/pages.cjs');

const WIDTHS = [390, 1440];
/** 締切の書き方と日付の折れ目を見る幅（いちばん狭いスマホの320pxも） */
const NARROW = [320, 390, 1440];
/** データの古さが最初の画面にあるかを見る大きさ（狭いスマホと、たけの短いスマホも） */
const FIRST = [[320, 844], [375, 667], [390, 844], [1440, 900]];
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
async function visit(R, who, at, options) {
  const v = await openAs(clockedAt(R, at), who, { colorScheme: 'light', ...options });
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
 * 画面の文字：本文と「AIに聞く」の欄の文字（見えない読み上げの文字も）と、読み上げの名前・title・alt・placeholder。
 * 文字の節ごとに返す（画面が組み立てた日付は、ふつう、ひとつの節）
 */
const textsOf = page =>
  page.evaluate(() => {
    const out = [];
    const BLOCK = 'p, li, h1, h2, h3, h4, dt, dd, td, th, summary, figcaption, small, time, button, a, span.chip, .chip, .eyebrow, [role="note"]';
    const roots = [document.querySelector('#main'), document.querySelector('.dock'), document.querySelector('.hdr')].filter(Boolean);
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest('script, style, template, code, pre, textarea')) continue;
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
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && t.length <= 20000) out.push({ t, kind: 'block', el: el.tagName.toLowerCase() });
      }
    }
    return out;
  });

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
      ...[...t.matchAll(new RegExp(`締切${DAY}(?:\\d{1,2}時(?:\\d{1,2}分)?|正午|\\d{1,2}:\\d{2})?(?:まで)?・(あと(\\d+)日|きょうまで)`, 'g'))].map(m => ({ all: m[0], n: m[6] ? Number(m[6]) : 0, ymd: ymdOf(m[1], m[2], m[3]) })),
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
  await fontsSettled(page);
  const texts = await textsOf(page);
  const corpusText = tight(corpus.join('|'));
  const problems = [...ruleProblems(texts, corpusText), ...truths(texts, corpusText, jstDay(at)).bad];
  check(`${where} AIに聞く`, '日付：かんたん応答の答えにも、決まりの外の形が無い', problems.length === 0, problems.slice(0, 12));
  await context.close();
}

/**
 * 日付の途中の折れ目：選んだ要素の文字の中の、日付と時刻（「12月17日（木）4:30」）と古さ（「（きょう）」「（3日前）」）が、2行に分かれていないか
 * （その文字の四角が、上下に重ならないもの）。年のあとの折れ目（「2027年／3月19日（金）」）は、行の左の列の決まり（Kit.tsx の DayInColumn）なので、よい
 */
const splitDates = (page, selector) =>
  page.evaluate(selector => {
    const UNITS = /\d{1,2}月\d{1,2}日（[日月火水木金土]）(?:\d{1,2}:\d{2})?|（(?:きょう|きのう|\d+日前)）/g;
    const out = [];
    for (const el of document.querySelectorAll(selector)) {
      if (!el.getClientRects().length) continue;
      const nodes = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let text = '';
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.parentElement.closest('.sr')) continue;
        nodes.push({ n, from: text.length });
        text += n.textContent;
      }
      const at = i => {
        let k = nodes.length - 1;
        while (k > 0 && nodes[k].from > i) k--;
        return { node: nodes[k].n, offset: i - nodes[k].from };
      };
      for (const m of text.matchAll(UNITS)) {
        const [a, b] = [at(m.index), at(m.index + m[0].length - 1)];
        const r = document.createRange();
        r.setStart(a.node, a.offset);
        r.setEnd(b.node, b.offset + 1);
        // 同じ行か：上下の重なりが、低いほうの字の半分より大きい（大きな数字と小さな字が、1つの日付に並ぶ所がある）
        const lines = [];
        for (const x of [...r.getClientRects()].filter(x => x.width > 0.5 && x.height > 0.5)) {
          if (!lines.some(l => Math.min(l.bottom, x.bottom) - Math.max(l.top, x.top) > Math.min(l.height, x.height) / 2)) lines.push(x);
        }
        if (lines.length > 1) out.push(`${m[0]}（${el.className || el.tagName}：${text.replace(/\s+/g, ' ').trim().slice(0, 80)}）`);
      }
    }
    return out;
  }, selector);

/** 「上限22億1,284.9万円」「上限 44万3,200円」「9,800円」を、円の数に読みもどす（読めなければ null）。上限額が記録の額どおりかを見る */
const yenOf = text => {
  const m = /上限\s*(?:([\d,]+)億)?(?:([\d,.]+)万)?([\d,]+)?円/.exec(String(text || ''));
  const n = x => Number(String(x || '0').replace(/,/g, ''));
  return m ? Math.round(n(m[1]) * 1e8 + n(m[2]) * 1e4 + n(m[3])) : null;
};

/** 締切の書き方：Jグランツの補助金（近い締切・遠い仮の締切・万円ちょうどでない上限額）を、制度をさがす・さがす・ウォッチ・ホームで */
async function dues(R, width, at) {
  const { data, today } = R;
  const where = `${width} 締切の書き方`;
  console.log(`== ${where} ==`);
  const calls = ((data.jgrants && data.jgrants.items) || []).filter(g => !g.procedure && g.end && g.end >= today && !(g.start && g.start > today));
  const far = g => forms.farDeadline(g.end, today);
  const near = calls.find(g => !far(g));
  const odd = calls.find(g => g.maxAmount >= 1e6 && g.maxAmount % 10000 !== 0 && !far(g) && g !== near);
  // 遠い仮の締切が実データに無い日は、近い補助金を写して、締切を100年先にしたものを、Jグランツのファイルに足す
  const farReal = calls.filter(far);
  const built = farReal.length || !near ? null : { ...near, id: 'syn-far', title: `${near.title}（締切の遠い例）`, end: `${Number(today.slice(0, 4)) + 100}-03-31`, maxAmount: 2798000 };
  const farOnes = built ? [built] : farReal;
  if (built) console.log('  作った場合  遠い仮の締切（実データに、10年より先の締切の、受付中の補助金が無い。syn-far）');
  if (!near) return skip(where, 'Jグランツの補助金の締切の書き方', '受付中の補助金が無い');
  const watched = [near, ...farOnes];
  const seed = { matters: [], conds: [{ id: 'c1', q: '補助金', kind: [], words: [farOnes[0].title.slice(0, 8)], aud: [], theme: [], area: [] }], deadlines: watched.map(g => ({ key: `jg:${g.id}`, title: g.title, date: g.end })), follow: [], seen: new Date(at - 7 * DAY_MS).toISOString() };
  const { context, page, errors } = await visit(R, 'new', at, {
    viewport: { width, height: width <= 600 ? 844 : 900 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'yukue.watch', value: JSON.stringify(seed) }] }] }
  });
  if (built)
    await context.route('**/data/programs/jgrants.json', async route => {
      const res = await route.fetch();
      const j = await res.json();
      return route.fulfill({ response: res, json: { ...j, items: [...j.items, built] } });
    });
  /** 行 1つの：いちばん左の字（読み上げだけの字は除く）、線、金額、締切のウォッチのボタン */
  const rowOf = sel =>
    page.locator(sel).first().evaluate(li => {
      const seen = el => {
        if (!el) return '';
        const c = el.cloneNode(true);
        for (const x of c.querySelectorAll('.sr')) x.remove();
        return c.textContent.replace(/[\s\u200b]+/g, '');
      };
      return { when: seen(li.querySelector('.k-when')), line: !!li.querySelector(':scope > .k-line'), amt: seen(li.querySelector('.k-amt')), watch: !!li.querySelector('.k-act button[aria-pressed]') };
    });
  const farWhen = g => `締切の定めなしJグランツの記載は${forms.dayText(g.end, today)}`;
  const farText = g => `締切 定めなし（Jグランツの記載は${forms.dayText(g.end, today)}）`;
  const probed = [near, ...(odd ? [odd] : []), ...farOnes];
  for (const g of probed) {
    await toPage(page, { hash: `find/${encodeURIComponent(g.id)}`, view: 'find', ready: `[id="jg-${g.id}"]` });
    const list = await rowOf(`[id="jg-${g.id}"]`);
    if (far(g)) check(where, `制度をさがすの行（${g.id}、${g.end}）：10年より先の仮の締切は「締切の定めなし」と、Jグランツの記載の日付。あと何日かを数えず、線も、締切のウォッチも無い`, list.when === farWhen(g) && !list.line && !list.watch, { list, want: farWhen(g) });
    else check(where, `制度をさがすの行（${g.id}）：締切の日付と、締切のウォッチ`, list.when.includes(forms.dayText(g.end, today)) && !list.when.includes('定めなし') && list.watch, list);
    check(where, `制度をさがすの行（${g.id}）：上限額は、記録の額どおり（切り上げない）`, yenOf(list.amt) === (g.maxAmount > 0 ? g.maxAmount : null), { amt: list.amt, maxAmount: g.maxAmount });
    await toPage(page, { hash: `search/q=${encodeURIComponent(g.title.slice(0, 40))}`, view: 'search', ready: '#v-search .sx-row' });
    const sel = `#v-search li.sx-row:has(a[href="#find/${encodeURIComponent(g.id)}"])`;
    // 題の書き出しが同じ補助金がいくつもあるときは、残りの行も開く
    for (let i = 0; i < 10 && !(await page.locator(sel).count()); i++) {
      const more = page.locator('#v-search button', { hasText: /(?:ほかの|つぎの)\d+件/ }).first();
      if (!(await more.count())) break;
      await more.click();
      await arrived(page);
    }
    const hit = (await page.locator(sel).count()) ? await rowOf(sel) : null;
    check(where, `さがすの行（${g.id}）：締切と上限額は、制度をさがすの行と同じ文字`, !!hit && hit.when === list.when && hit.amt === list.amt && hit.line === list.line, { hit, list });
    const split = await splitDates(page, `${sel} .k-when`);
    check(where, `さがすの行（${g.id}）：日付が途中で折れない`, split.length === 0, split);
  }
  await toPage(page, { hash: 'find', view: 'find', mode: '受付中の補助金' });
  const listSplit = await splitDates(page, '#v-find .fd-jg .k-when, #v-find .fd-jg .k-sub, #v-find p');
  check(where, '制度をさがす：受付中の補助金の、行の日付と集めた日時が、途中で折れない', listSplit.length === 0, listSplit.slice(0, 4));
  await toPage(page, { hash: 'find', view: 'find', mode: 'すべての制度' });
  await openFolds(page);
  await fontsSettled(page);
  const progRows = await page.locator('#v-find .fd-row .k-when').count();
  const progSplit = await splitDates(page, '#v-find .fd-row .k-when, #v-find .fd-row .fd-cut, #v-find .fd-row .fd-cutpast');
  check(where, `制度をさがす：制度の行の締切と、手順の期限の日付が、途中で折れない（${progRows}行）`, progRows > 0 && progSplit.length === 0, progSplit.slice(0, 4));

  // ウォッチ：前に置いた遠い仮の締切（いまは新しく置けないが、この端末に残っていることがある）と、待ち受けに合ったもの
  await toPage(page, { hash: 'watch', view: 'watch', ready: `[id="wd-jg:${near.id}"]` });
  for (const g of farOnes) {
    const row = await rowOf(`[id="wd-jg:${g.id}"]`);
    check(where, `ウォッチの締切（${g.id}、${g.end}）：前に置いた遠い仮の締切も「締切の定めなし」。あと何日かも、線も出さない`, row.when === farWhen(g) && !row.line, { row, want: farWhen(g) });
  }
  for (const b of await page.locator('#v-watch #w-stand button[aria-expanded="false"]').all()) await b.click();
  await fontsSettled(page);
  const farTitle = new Map(farOnes.map(g => [g.title.replace(/\s+/g, ''), g]));
  const hits = await page.locator('#v-watch .w-hit').evaluateAll(ls =>
    ls.map(li => {
      const name = li.querySelector('h4 button').cloneNode(true);
      for (const x of name.querySelectorAll('.sr, .up-ai')) x.remove();
      return { title: name.textContent.replace(/[\s\u200b]+/g, ''), due: [...li.querySelectorAll('.w-facts > span')].map(s => s.textContent.trim()).filter(t => t.startsWith('締切')), watch: !!li.querySelector('button[aria-pressed]') };
    })
  );
  const farHits = hits.filter(h => farTitle.has(h.title));
  check(where, `ウォッチの待ち受けに合ったもの：遠い仮の締切は「締切 定めなし（…）」で、締切のウォッチを置かない（${farHits.length}件）`, farHits.length > 0 && farHits.every(h => h.due.join() === farText(farTitle.get(h.title)) && !h.watch), { farHits, hits: hits.length });
  const dueForm = /^締切 (?:\d{4}年)?\d{1,2}月\d{1,2}日（[日月火水木金土]）・(?:あと\d+日|きょうまで)$/;
  check(where, 'ウォッチの待ち受けに合ったもの：ほかの締切は「締切 12月21日（月）・あと4日」の形（1件に1つまで）', hits.every(h => h.due.length <= 1 && (farTitle.has(h.title) || !h.due.length || dueForm.test(h.due[0]))), hits.filter(h => h.due.length > 1 || (h.due[0] && !dueForm.test(h.due[0]) && !farTitle.has(h.title))).slice(0, 4));
  const watchSplit = await splitDates(page, '#v-watch .k-when, #v-watch .w-facts');
  check(where, 'ウォッチ：締切と待ち受けの行の日付が、途中で折れない', watchSplit.length === 0, watchSplit.slice(0, 4));

  // ホームとマイページ：遠い仮の締切は、「ウォッチ中の締切」の数に入れず、日付も出さない
  await toPage(page, { hash: 'home', view: 'home' });
  const pond = (await page.locator('#v-home .hm-pond').innerText()).replace(/\s+/g, '');
  check(where, 'ホームの「ウォッチ中の締切」：遠い仮の締切は数えない（近いものだけ）', pond.includes('ウォッチ中の締切は1件。') && pond.includes(`ほか${farOnes.length}件も、ウォッチで見る`) && farOnes.every(g => !pond.includes(g.end.slice(0, 4))), pond.slice(0, 200));
  const homeSplit = await splitDates(page, '#v-home .hm-got, #v-home .home-fresh li, #v-home .hm-pond li, #v-home .f2-turn time, #v-home .hm-hd-p');
  check(where, 'ホーム：集めた日時・出どころ・行の日付が、途中で折れない', homeSplit.length === 0, homeSplit.slice(0, 4));
  await toPage(page, { hash: 'me', view: 'me' });
  const me = (await page.locator('#v-me').innerText()).replace(/\s+/g, '');
  check(where, 'マイページ：遠い仮の締切を、いちばん近い締切と言わず、数えない', farOnes.every(g => !me.includes(g.end.slice(0, 4))) && !/ウォッチ中の締切は、?[2-9]件/.test(me), me.slice(0, 200));

  // このサイトについて：情報源の表と直近の収集の日時（たたんだ説明も開く）
  await toPage(page, { hash: 'about', view: 'about' });
  await openFolds(page);
  await page.evaluate(() => document.querySelectorAll('#main details:not([open])').forEach(d => d.setAttribute('open', '')));
  await fontsSettled(page);
  const aboutSplit = await splitDates(page, '#v-about dd, #v-about li, #v-about td, #v-about p');
  check(where, 'このサイトについて：集めた日時が、途中で折れない', aboutSplit.length === 0, aboutSplit.slice(0, 6));
  check(where, 'ページとコンソールのエラーが無い', errors.length === 0, errors.slice(0, 5));
  await context.close();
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
    budget: await getJson('budget/current.json'),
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
  for (const width of NARROW) await dues(R, width, pin);

  // 時計を3日・15日・40日進めたホーム：最初の画面に、集めた日時の古さ
  const at = data.updates.generatedAt;
  for (const days of [3, 15, 40]) {
    for (const [width, height] of FIRST) {
      const later = pin + days * DAY_MS;
      const day = jstDay(later);
      const want = forms.collectedText(at, day);
      const where = `${width}×${height} +${days}日`;
      const { context, page } = await visit(R, 'new', later, { viewport: { width, height } });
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
        await page.screenshot({ path: path.join(SHOTS, `dates-age-${days}d-${width}x${height}.png`), fullPage: false });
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

/**
 * 「さがす」（#search）を、ビルドしたものを実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方（scripts/browser-check.cjs と同じ）：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/browser-check-search.cjs
 * Playwright はこのパッケージの依存には入れていない（NODE_PATH で、別に入れた node_modules を指す）。
 * 環境変数： YUKUE_URL（既定 http://127.0.0.1:4173/）、YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）、
 *           YUKUE_URL_BARE（data/rs と data/catalog を消したビルドを出しているサーバー。例：dist を写して2つを消し、
 *           npx vite preview --outDir <写し> --port 4174 で出す。無ければ、その2つが無い置き場所を、通信を差しかえてまねる）
 * 書体はサイトが自分で出している（外の書体のサービスは使わない）ので、外へのリクエストはすべて止めたままで、本物の書体で見られる。
 *
 * 見るところ：1440px と 390px、ライトとダークで、
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める）。ページが横にはみ出さず、要素が本文の外にはみ出さない
 *   ・何も打っていないとき：箱にフォーカス、7種類の件数（大きなデータの件数は読み込めたところで出る）、ことばの例、どの種類にも出典
 *   ・いくつもの種類に当たることば：打っている間もフォーカスが箱のまま、少したつとアドレスが変わる
 *     （最初の画面から打ちはじめたときだけ、最初の画面を残して履歴を1つ積む。Enter のあと「戻る」で最初の画面へ）、
 *     まとまり・件数・当たった所の印、件数の合計が合う、読み上げの文、金額の棒は出ている行の中でそろう、出典の行
 *   ・種類で絞る（アドレスに入り、戻るで戻る）、もっと見る、事業の結果を開いて戻ると同じ結果、読み込み直しても同じ
 *   ・「もっと見る」を押すと、フォーカスは足した行の最初（見える所。指やマウスで押したときは読んでいる所を動かさない。
 *     押してボタンが消えるときも）、次の Tab は足した行の続き、足した件数を1回だけ読み上げる（見えない「お知らせ」の欄 #ykSay）。
 *     広げた行数は、ほかの一覧と同じ決まり：ことばを打ちかえて打ち戻すと（アドレスが変わる前でも、あとでも）最初の5件から、
 *     読み込み直しても古い行数を読まない。広げて1件を開いて「戻る」と、広げた行数のまま同じ行が上に・フォーカスは開いた行
 *     （読み込み直しても同じ。390px ライト・1440px ダーク）。結果のお金の流れの行をキーボードの Enter で開くと、画面が図まで
 *     動かすので、フォーカスは見えている所（図の枠）で、次の Tab でページが動かない
 *   ・区切りのことばから打ちかえると、戻るで前のことばに戻れる
 *   ・法人番号（全角・区切りつき）で支出先、見つからないことば（2語なら1語ずつの案内）
 *   ・府省の名前（国土交通省）：事業が支出先より先。当初予算の無い事業は「0円」ではなく「当初予算なし」
 *   ・予算の項目の金額は、お金の流れと同じ文字（公表の金額 exact.oku を億円に四捨五入、1兆円からは兆円の小数1桁）。
 *     「雇用」の雇用・労災は 456億円（0.01兆円に丸めた値からの 500億円ではない）。1440px・ライトでは、56項目すべてを1つずつ確かめる
 *   ・当たったのが定例の発表だけのことば：「見つからない」と言わず、「定例の発表も出す」を押せる
 *   ・追える案件の結果を開くと、その案件（またはその案件のいちばん新しい動き）が開いた画面に行く
 *   ・ことばが空で絞り込みだけのアドレスは、何も付かない形に直る
 *   ・キーボード：箱から Tab で絞り込みへ、フォーカスの枠が見える。390px では、フォーカスした所が下のタブの帯に隠れない
 *   ・390px：注意書きの開閉・一覧へのリンクは、指で押せる高さ（44px）
 *   ・小さい文字の色の差（4.5:1 以上。何も打っていないとき・結果・見つからないとき）
 *   ・styles.css のクラスに重ねた、この画面の指定が効いている（箱の「さがす」ボタン、行の状態の札、「もう一度読み込む」）
 * そのほか：事業・支出先・国のデータが無いとき・読み込めないとき（どちらも「読み込めませんでした」：1つのまとまりにまとめる）
 *          （もう一度読み込む。読めたら、フォーカスはその種類の見出しへ）、何万字のことば（アドレスで来ても、貼っても、
 *          はじめの500文字でさがし、そう言う。見出しと読み上げは、はじめの40文字と「…」、ことばを減らす札は16文字と「…」
 *          だけを引く）、ほかの幅（320・600・760・919・920・1180px）でのはみ出し
 *          （320px・390px は、読み込めなかったとき・ファイルが無いときの最初の画面も。「もう一度読み込む」は折り返して、
 *          44px の高さで、文字がボタンの内側の余白に食いこまない）、動きを減らす設定。
 *          公募の動きの行：同じ公募の制度に締切より前の手順の期限があれば、時計を期限の前の日と次の日にして、
 *          状態の札「公募中」と「締切 …・あと…日」に続けて、期限までは「…まで（あと…日）」、過ぎたら札「依頼済みの人だけ」
 *          （制度の行と同じことば）。
 *          政策の動きの行の段階：段階の無い制度の発表は発表元だけ（段階の印も無い）、閣議で決めた制度の案件は段階の印のことばが
 *          データの段階の呼び名（決める前の段階は言わない）、
 *          閣議で配っただけの資料は発表元だけ（定例の発表も出す、で見る）。
 *          法案の2つの行（政策の動きの行と追える案件の行。320px・1440px、ライト・ダーク）：止まった法案は、どちらの行の点も同じ止まった形、
 *          成立の日が記録に無い法案は、どちらの行の日付も「最後の記録」の日で、段階の印に「日付は未記録」。成立の日のある法案は、
 *          どちらの行も成立の日（成立のあとに閣議で公布を決めた法律でも、閣議の日ではない）。
 *          同じ件の2つの知らせ（別の情報源が出した同じ件の動き。320px・1440px、ライト・ダーク）：締切を記録しているのが片方だけでも、
 *          2つの行は同じ状態の札と同じ締切の1行。
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。代わりの書体（書体のスタイルシートを空で答える）でも、
 * 320px と 1440px で、はみ出しをもう一度見回す。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const faces = require('./lib/faces.cjs');
const cases = require('./lib/cases.cjs');
// 日付と年度の書き方の決まり（docs/dates.md）を、画面の関数とは別に書いたもの
const forms = require('./date-forms.cjs');

const BASE = process.env.YUKUE_URL || 'http://127.0.0.1:4173/';
const SHOTS = process.env.YUKUE_SHOTS || '';
const BARE = process.env.YUKUE_URL_BARE || '';
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 }
];
const MORE_WIDTHS = [320, 600, 760, 919, 920, 1180];
const SCHEMES = ['light', 'dark'];
/** いくつもの種類に当たることば（下で、実際のデータで当たる種類の数を確かめる） */
const WORD = '医療';
const NOTHING = 'あいうえおかきくけこ';
const CORP = '7010005013337';
const CORP_TYPED = '７０１０－００５０－１３３３７';
const MINISTRY = '国土交通省';
/** 当たるのが定例の発表だけかもしれないことば（データで確かめて、そうなっているものを使う） */
const NOISE_CANDIDATES = ['大臣記者会見', '答弁書', '表敬', '採用情報'];

const failures = [];
let checks = 0;
function check(where, label, ok, detail) {
  checks++;
  if (!ok) {
    failures.push(`[${where}] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
    console.log(`  NG  ${label}`, detail !== undefined ? detail : '');
  }
}
/** データが足りずに見られない確かめ（失敗には数えないが、最後にまとめて言う） */
const skipped = [];
function skip(where, label, why) {
  skipped.push(`[${where}] ${label}（${why}）`);
  console.log(`  見ない  ${label}（${why}）`);
}

async function getJson(file) {
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

/** 画面と同じそろえ方（全角・半角、大文字・小文字、カタカナ・ひらがな） */
const fold = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));

/** 本文の中のものが、本文の外（左右）にはみ出していないか。はみ出したものを最大5つ返す */
const outside = page =>
  page.evaluate(() => {
    const main = document.querySelector('#main');
    const box = main.getBoundingClientRect();
    const out = [];
    for (const el of document.querySelectorAll('#v-search *')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right > box.right + 1 || r.left < box.left - 1) out.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.left)}-${Math.round(r.right)} / ${Math.round(box.left)}-${Math.round(box.right)}`);
      if (out.length >= 5) break;
    }
    return out;
  });

async function newPage(browser, opts, routeFn, base = BASE) {
  const context = await browser.newContext({ deviceScaleFactor: 1, locale: 'ja-JP', ...opts });
  const blocked = new Set();
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(base)) {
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
    if (m.type() === 'error' && blocked.has(url)) return;
    errors.push(`${m.type()}: ${m.text()} ${url}`);
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  return { context, page, errors };
}

/**
 * 小さい文字（18.66px 未満、太字なら 14px 未満）で、背景との色の差が 4.5:1 に足りないもの（最大6つ）。
 * 背景は、透明でない祖先までさかのぼって重ねる
 */
const lowContrast = page =>
  page.evaluate(() => {
    const parse = c => {
      const m = (c.match(/[\d.]+/g) || []).map(Number);
      return [m[0] || 0, m[1] || 0, m[2] || 0, m.length > 3 ? m[3] : 1];
    };
    const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
    const bgOf = el => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 1) break;
      }
      let bg = layers.length && layers[layers.length - 1][3] >= 1 ? layers.pop().slice(0, 3) : [255, 255, 255];
      while (layers.length) bg = over(layers.pop(), bg);
      return bg;
    };
    const lum = rgb => {
      const f = v => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
    };
    const bad = [];
    for (const el of document.querySelectorAll('#v-search *')) {
      if (el.closest('.sr') || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize);
      if (size >= 18.66 || (size >= 14 && parseInt(cs.fontWeight, 10) >= 700)) continue;
      const bg = bgOf(el);
      const fg = over(parse(cs.color), bg);
      const a = lum(fg);
      const b = lum(bg);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio >= 4.5) continue;
      bad.push(`${el.tagName.toLowerCase()}.${el.className} ${size}px ${ratio.toFixed(2)} 「${el.textContent.trim().slice(0, 12)}」`);
    }
    return [...new Set(bad)].slice(0, 6);
  });

/** 「もう一度読み込む」の見え方：効いている高さ・折り返し、文字がボタンの内側の余白に食いこまないか */
const retryLook = page =>
  page.$$eval('#v-search .sx-retry', bs =>
    bs.map(b => {
      const s = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(b);
      const t = range.getBoundingClientRect();
      return {
        t: b.textContent.trim(),
        minH: s.minHeight,
        ws: s.whiteSpace,
        h: Math.round(r.height),
        inside: t.left >= r.left + parseFloat(s.paddingLeft) - 1 && t.right <= r.right - parseFloat(s.paddingRight) + 1 && b.scrollWidth <= b.clientWidth
      };
    })
  );

/** 大きなデータ（事業・支出先・国のデータ）を読み終わるまで待つ（何も打っていない画面でも、結果の画面でも） */
/**
 * 見えない「お知らせ」の欄（#ykSay。画面が変わったとき・「もっと見る」のあとに、読み上げソフトが読む文）に書かれた文を、ここから数える。
 * 欄は画面の外枠にあり、同じ文書のあいだは残るので、見張りは文書ごとに1つ
 */
function spyOn(page) {
  return page.evaluate(() => {
    window.__said = [];
    const el = document.getElementById('ykSay');
    if (!el || el.__spied) return;
    el.__spied = true;
    new MutationObserver(() => window.__said.push(el.textContent.trim())).observe(el, { childList: true, characterData: true, subtree: true });
  });
}
const saidOn = page => page.evaluate(() => (window.__said || []).filter(Boolean));
/** 「もっと見る」のあと：フォーカスが、見出し id のまとまりの from 番目の行（足した行の最初）にあるか、見える所（上の帯・下のタブの帯の間）か、スクロール位置 */
const addedFocus = (page, id, from) =>
  page.evaluate(
    ([id, from]) => {
      const a = document.activeElement;
      const rows = [...document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`)];
      const at = rows.findIndex(li => li.contains(a));
      const r = a && a.getBoundingClientRect();
      const top = document.querySelector('.hdr').getBoundingClientRect().bottom;
      const bar = document.querySelector('.tabbar');
      const bottom = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().top : innerHeight;
      return { first: at === from, at, inView: !!r && r.top >= top - 1 && r.bottom <= bottom + 1, y: Math.round(scrollY), tag: a && a.tagName };
    },
    [id, from]
  );

/**
 * さがす気になったところ（箱に打った）で大きなデータを読みはじめるので、ことばを打って、結果が出たら消す。
 * 最初の画面に、大きなデータの読み込みの結果（読み込めなかった）が出る
 */
async function typeAndClear(page) {
  await page.fill('#sxQ', WORD);
  await page.waitForSelector('#v-search .sx-chips');
  await page.fill('#sxQ', '');
  await page.waitForSelector('#v-search .sx-land');
}

const waitLoaded = page =>
  page.waitForFunction(() => !document.querySelector('#v-search .sx-chip.is-loading, #v-search .sx-kn-loading, #v-search .sx-wait.is-loading'), null, { timeout: 15000 });

async function run() {
  const updates = await getJson('updates/latest.json');
  // データの日（日本時間）。データの日に無い種類の項目を作るときの日付の基にする（cases.cjs）
  const dataDay = new Date(Date.parse(updates.generatedAt) + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const matters = await getJson('matters.json');
  const payees = await getJson('rs/payees.json');
  const index = await getJson('rs/index.json');
  const catalog = await getJson('catalog/datasets.json');
  const budget = await getJson('budget/current.json');
  const corp = payees.items.find(c => c.id === CORP);
  // 予算の項目（財源・使いみち・内訳）と、画面に出るはずの金額の文字（公表の金額を億円に四捨五入。1兆円からは兆円の小数1桁。お金の流れと同じ）
  const budgetItems = [...budget.src, ...budget.use, ...budget.use.flatMap(u => (u.drill ? u.drill.items : []))];
  const officialText = node => {
    const r = Math.round(node.exact.oku);
    return r >= 1e4 ? (Math.round(r / 1000) / 10).toFixed(1) + '兆円' : r.toLocaleString('ja-JP') + '億円';
  };
  /** 予算の項目だけに絞った結果で、その項目の行（#flow/<ID>）の金額の文字。行が無ければ null */
  const budgetRowAmount = async (page, item) => {
    const href = '#flow/' + encodeURIComponent(item.id);
    await page.evaluate(h => (location.hash = h), 'search/q=' + encodeURIComponent(item.name) + '&k=budget');
    const row = page.locator(`#v-search .sx-g:has(#sx-g-budget) a.sx-row[href="${href}"]`).first();
    await row.waitFor({ timeout: 5000 }).catch(() => {});
    if (!(await row.count())) return null;
    return row.locator('.sx-yen').evaluate(el => el.textContent.replace(/\s+/g, ''));
  };
  // 実際のデータで、WORD がいくつの種類に当たるか（題・名前だけの、ゆるい見積もり）
  const w = fold(WORD);
  const roughKinds = [
    updates.items.some(u => !u.noise && fold(u.title).includes(w)),
    index.projects.some(p => fold(p.n).includes(w)),
    payees.items.some(c => fold(c.n).includes(w)),
    catalog.items.some(d => fold(d.t).includes(w))
  ].filter(Boolean).length;
  console.log(`data: updates ${updates.items.length}, projects ${index.projects.length}, payees ${payees.items.length}, datasets ${catalog.items.length}; 「${WORD}」は少なくとも ${roughKinds} 種類に当たる`);

  // 当たるのが定例の発表だけのことば（題・府省・説明のどこにも、定例でない動きに当たらないもの。ほかの種類はページで確かめる）
  const noiseHay = u => fold([u.title, u.originalTitle, u.ministry, u.summary, u.amount].join(' '));
  const noiseWord = NOISE_CANDIDATES.find(w => {
    const f = fold(w);
    return updates.items.some(u => u.noise && noiseHay(u).includes(f)) && !updates.items.some(u => !u.noise && noiseHay(u).includes(f));
  });
  // データに無ければ、ふだん外す発表でない、いちばん新しい実際の動きを写して、ふだん外す印を付け、題を「確かめ用：」と、定例でない動きに
  // 当たらないことば（NOISE_CANDIDATES のうち、はじめのもの）にした動きを作る（cases.cjs の noiseUpdate）。その確かめだけを、作った動きを足した
  // 動きのファイルで答える文脈で見る
  const noiseFree = NOISE_CANDIDATES.find(w => !updates.items.some(u => !u.noise && noiseHay(u).includes(fold(w))));
  const noiseBuilt = cases.real(noiseWord) || !noiseFree ? null : cases.noiseUpdate({ updates }, noiseFree);
  const noiseC = noiseBuilt && { ...noiseBuilt, word: noiseFree };
  // ウォッチの候補に出ない案件（行き先が、その案件のいちばん新しい動きになるもの）
  const upIds = new Set(updates.items.map(u => u.id));
  const matterPick = matters.items.find(m => !m.top && m.updateIds.some(id => upIds.has(id)) && m.title.length <= 30);
  console.log(`定例の発表だけのことば：${noiseWord || '（なし）'}、開いてみる案件：${matterPick ? matterPick.title : '（なし）'}`);

  const browser = await chromium.launch();
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）
  const F = await faces.prepare(browser, { bases: [BASE, BARE], check });
  const summary = [];
  const metrics = [];

  for (const size of SIZES) {
    for (const scheme of SCHEMES) {
      const where = `${size.name}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: scheme });
      const shot = async name => {
        if (!SHOTS) return;
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `${name}-${size.name}-${scheme}.png`), fullPage: true });
      };
      const noOverflow = async label => {
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
        check(where, `横にはみ出さない：${label}`, m.doc <= m.win && m.body <= m.win, m);
        const out = await outside(page);
        check(where, `本文の外にはみ出す要素がない：${label}`, out.length === 0, out);
      };
      const hash = () => page.evaluate(() => location.hash);
      const histLen = () => page.evaluate(() => history.length);
      const inputValue = () => page.inputValue('#sxQ');
      const focusedId = () => page.evaluate(() => document.activeElement && document.activeElement.id);
      const groups = () => page.$$eval('#v-search .sx-g:not(.sx-wait) .sx-gh', els => els.map(e => e.textContent.trim()));

      /* ---------- 何も打っていないとき ---------- */
      // 大きなデータ（事業の一覧・支出先・国のデータの目録）を読んだ回数。開いただけ（ことばの無い #search）では読まず、
      // ことばを打ったら、どれも1回だけ読む
      const bigReads = { 'rs/index.json': 0, 'rs/payees.json': 0, 'catalog/datasets.json': 0 };
      page.on('request', r => {
        const m = /\/data\/(rs\/index\.json|rs\/payees\.json|catalog\/datasets\.json)$/.exec(new URL(r.url()).pathname);
        if (m) bigReads[m[1]]++;
      });
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      await page.evaluate(() => (location.hash = 'search'));
      await page.waitForSelector('#v-search');
      check(where, '何も打っていなければ、箱にフォーカスがある', (await focusedId()) === 'sxQ', await focusedId());
      await waitLoaded(page);
      const tiles = await page.$$eval('#v-search .sx-tile', els => els.map(e => ({ t: e.querySelector('.sx-kt').textContent, n: (e.querySelector('b.sx-kn') || { textContent: '' }).textContent })));
      check(where, '7種類のタイル', tiles.length === 7, tiles.length);
      check(where, 'どの種類にも件数がある（大きなデータも読み込めたら出る）', tiles.every(t => /^[\d,]+件$/.test(t.n)), tiles);
      const nOf = name => Number((tiles.find(t => t.t.includes(name)) || { n: '' }).n.replace(/[^\d]/g, ''));
      check(where, '事業の件数が、データと同じ', nOf('事業') === index.projects.filter(p => p.id && p.n).length, nOf('事業'));
      check(where, '支出先の件数が、データと同じ', nOf('支出先') === payees.items.length, nOf('支出先'));
      check(where, '国のデータの件数が、データと同じ', nOf('国のデータ') === catalog.items.length, nOf('国のデータ'));
      check(where, '政策の動きの件数は、定例の発表を除いた数', nOf('政策の動き') === updates.items.filter(u => !u.noise).length, nOf('政策の動き'));
      const examples = await page.$$eval('#v-search .sx-ex a.chip', els => els.map(e => ({ t: e.textContent, h: e.getAttribute('href') })));
      check(where, 'ことばの例が3つ以上、どれも #search/ことば', examples.length >= 3 && examples.every(e => e.h === '#search/' + encodeURIComponent(e.t)), examples);
      check(where, '出典のリンク（新しいタブ）', (await page.locator('#v-search .sx-srcs a.srcl[target="_blank"]').count()) >= 2, undefined);
      // 見出しの名前は題だけ（「いまの件数」は見出しの横に小さく。読み上げの見出しの一覧に、補いの一言を入れない）
      {
        const what = page.locator('#v-search').getByRole('heading', { level: 2, name: /ここでまとめてさがせるもの/ });
        const m = /^- heading "(.*)" \[level=2\]/.exec((await what.count()) === 1 ? await what.ariaSnapshot() : '');
        const name = m ? m[1] : '';
        const inner = await page.locator('#v-search #sx-what small, #v-search #sx-what .pj-sh-n').count();
        const note = await page.locator('#v-search .pj-sh:has(> #sx-what) > .pj-sh-n').allInnerTexts();
        check(where, '最初の画面の見出しの名前は題だけ（「いまの件数」は見出しの横に）', name === 'ここでまとめてさがせるもの' && inner === 0 && JSON.stringify(note) === JSON.stringify(['いまの件数']), { name, inner, note });
      }
      check(where, '開いただけ（ことばの無い #search）では、大きなデータを読まない（件数は収集の記録から）', Object.values(bigReads).every(n => n === 0), bigReads);
      await noOverflow('何も打っていないとき');
      const goH = await page.$eval('#v-search .sx-go', b => getComputedStyle(b).minHeight);
      check(where, '箱の「さがす」ボタンは、箱と同じ 40px（.btn の 36px に負けない）', goH === '40px', goH);
      const lc0 = await lowContrast(page);
      check(where, '小さい文字の色の差が 4.5:1 以上：何も打っていないとき', lc0.length === 0, lc0);
      await shot('search-empty');

      /* ---------- 打つ ---------- */
      const before = await histLen();
      await page.locator('#sxQ').pressSequentially(WORD, { delay: 60 });
      check(where, '打った直後もフォーカスは箱のまま', (await focusedId()) === 'sxQ', await focusedId());
      await page.waitForFunction(w => location.hash === '#search/' + encodeURIComponent(w), WORD, { timeout: 3000 }).catch(() => {});
      check(where, '少したつと、アドレスがことばになる', (await hash()) === '#search/' + encodeURIComponent(WORD), await hash());
      check(where, 'アドレスを書きかえても、フォーカスは箱のまま', (await focusedId()) === 'sxQ', await focusedId());
      check(where, '最初の画面から打ちはじめると、最初の画面を残して履歴を1つだけ積む', (await histLen()) === before + 1, { before, after: await histLen() });
      // Enter で送っても、同じことばなら履歴は積まない。「戻る」で最初の画面に戻り、「進む」でまたことばに
      await page.locator('#sxQ').press('Enter');
      check(where, '同じことばを送っても、履歴は積まない', (await histLen()) === before + 1, { before, after: await histLen() });
      await page.goBack();
      await page.waitForFunction(() => location.hash === '#search');
      await page.waitForSelector('#v-search .sx-land');
      check(where, '送ったあと「戻る」で、最初の画面（箱は空）', (await inputValue()) === '' && (await page.locator('#v-search .sx-kinds').count()) === 1, await inputValue());
      await page.goForward();
      await page.waitForFunction(w => location.hash === '#search/' + encodeURIComponent(w), WORD);
      await page.waitForFunction(w => document.querySelector('#sxQ').value === w, WORD);
      await page.waitForSelector('#v-search .sx-g');
      await waitLoaded(page);
      const g1 = await groups();
      check(where, `「${WORD}」：いくつもの種類のまとまりが出る`, g1.length >= Math.max(3, roughKinds), g1);
      check(where, 'ことばを打ったら、大きなデータをどれも1回だけ読む（戻る・進むでも読み直さない）', Object.values(bigReads).every(n => n === 1), bigReads);
      const marks = await page.locator('#v-search .sx-t mark').count();
      check(where, '当たった所に印（mark）', marks > 0, marks);
      const markText = await page.locator('#v-search .sx-t mark').first().innerText();
      check(where, '印は、さがしたことば', fold(markText) === fold(WORD), markText);
      const chipCounts = await page.$$eval('#v-search .sx-chip', els => els.map(e => Number((e.querySelector('.sx-cn') || { textContent: '' }).textContent.replace(/[^\d]/g, ''))));
      const sumKinds = chipCounts.slice(1).reduce((a, b) => a + b, 0);
      check(where, '「すべて」の件数は、種類ごとの件数の合計', chipCounts[0] === sumKinds && sumKinds > 0, chipCounts);
      const groupCounts = await page.$$eval('#v-search .sx-g:not(.sx-wait)', els => els.map(e => Number(e.querySelector('.w-cnt').textContent.replace(/[^\d]/g, ''))));
      check(where, 'まとまりの件数は、0より多い', groupCounts.every(n => n > 0), groupCounts);
      const rowsFirst = await page.$$eval('#v-search .sx-g:not(.sx-wait) .sx-rows', els => els.map(e => e.children.length));
      check(where, 'まとまりの行は、はじめ5件まで', rowsFirst.every(n => n >= 1 && n <= 5), rowsFirst);
      await page.waitForTimeout(1100);
      const said = await page.locator('#v-search [role="status"]').textContent();
      check(where, '打ち終わると、件数を読み上げる', said.startsWith(`${WORD}：`) && said.includes('件見つかりました'), said);
      const zeroChip = await page.locator('#v-search .sx-chip.is-zero').count();
      check(where, '0件の種類も、丸いボタンには出る（薄く）', chipCounts.slice(1).filter(n => n === 0).length === zeroChip, { zeroChip, chipCounts });
      // 金額の行には棒、日付の行には日付
      check(where, '事業・支出先の行に、金額と棒', (await page.locator('#sx-g-projects ~ .sx-rows .sx-yen, #v-search .sx-g:has(#sx-g-projects) .sx-yen').count()) > 0 && (await page.locator('#v-search .sx-g:has(#sx-g-payees) .sx-bar i').count()) > 0, undefined);
      check(where, '国のデータは、新しいタブで公式のページを開く', (await page.locator('#v-search .sx-g:has(#sx-g-datasets) a.sx-row[target="_blank"][rel="noopener"][href^="https://data.e-gov.go.jp/data/dataset/"]').count()) > 0, undefined);
      check(where, '棒は読み上げない', (await page.locator('#v-search .sx-bar:not([aria-hidden="true"])').count()) === 0, undefined);
      // 棒は、出ている行の中のいちばん大きい金額にそろう（どの金額のまとまりにも、いっぱいの棒が1本ある）
      const barMax = await page.$$eval('#v-search .sx-g:not(.sx-wait)', els =>
        els.map(g => [...g.querySelectorAll('.sx-bar i')].map(i => parseFloat(i.style.width))).filter(ws => ws.length).map(ws => Math.max(...ws))
      );
      check(where, '金額の棒は、出ている行の中でそろう', barMax.length >= 2 && barMax.every(x => x === 100), barMax);
      // 出典：予算の項目・政策の動き・制度と補助金・事業・支出先・国のデータの、どのまとまりにも公式のページへのリンク
      const srcMissing = await page.$$eval('#v-search .sx-g:not(.sx-wait)', els =>
        els.filter(g => g.querySelector('.sx-rows')).filter(g => !g.querySelector('.sx-gn a.srcl[target="_blank"]')).map(g => g.querySelector('.sx-gh').textContent)
      );
      check(where, '結果のどのまとまりにも、出典のリンク（新しいタブ）', srcMissing.length === 0, srcMissing);
      await noOverflow(`「${WORD}」の結果`);
      const lc1 = await lowContrast(page);
      check(where, `小さい文字の色の差が 4.5:1 以上：「${WORD}」の結果`, lc1.length === 0, lc1);
      // 行の状態の札（受付中など）は、この画面の小さい形（.st の 11.5px に負けない）
      const stSizes = await page.$$eval('#v-search .sx-st', els => [...new Set(els.map(e => getComputedStyle(e).fontSize + ' ' + getComputedStyle(e).paddingLeft))]);
      check(where, '行の状態の札は 11px・左右 8px', stSizes.length > 0 && stSizes.every(x => x === '11px 8px'), stSizes);
      await shot('search-multi');

      // 390px：はじめの1画面に入る文の量と、ページの長さ（報告用）
      if (size.width < 500 && scheme === 'light') {
        await page.evaluate(() => window.scrollTo(0, 0));
        const m = await page.evaluate(() => {
          const vh = window.innerHeight;
          const inView = el => {
            const r = el.getBoundingClientRect();
            return r.bottom > 0 && r.top < vh && r.width > 0;
          };
          const textOf = sel => [...document.querySelectorAll(sel)].filter(inView).map(e => e.innerText.replace(/\s+/g, '')).join('');
          const all = [...document.querySelectorAll('#main *')].filter(e => e.children.length === 0 && inView(e) && !e.closest('.sr')).map(e => e.textContent.replace(/\s+/g, '')).join('');
          // 文（説明の文章）：注意書き、見出しの上の一行、抜き出し、まとまりの下のひとこと
          const running = textOf('#v-search .eyebrow, #v-search .sx-x, #v-search .sx-cav summary, #v-search .cap, #v-search .sx-note, #v-search .sx-none');
          return { all: all.length, running: running.length, height: document.documentElement.scrollHeight, vh };
        });
        metrics.push({ where, ...m, viewports: +(m.height / m.vh).toFixed(1) });
      }

      /* ---------- もっと見る ---------- */
      const firstGroup = page.locator('#v-search .sx-g:has(.sx-more)').first();
      const moreId = await firstGroup.locator('.sx-gh').getAttribute('id');
      const before5 = await firstGroup.locator('.sx-rows > li').count();
      const total = Number((await firstGroup.locator('.w-cnt').innerText()).replace(/[^\d]/g, ''));
      await firstGroup.locator('.sx-more').scrollIntoViewIfNeeded();
      await spyOn(page);
      const yPress = await page.evaluate(() => Math.round(scrollY));
      await firstGroup.locator('.sx-more').click();
      const g = page.locator(`#v-search .sx-g:has(#${moreId})`);
      await page.waitForFunction(id => document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length > 5, moreId);
      const after = await g.locator('.sx-rows > li').count();
      check(where, '「もっと見る」で、その場で30件ふえる', after === Math.min(total, before5 + 30), { before5, after, total });
      // 指やマウスで押したとき：読んでいる所は動かさず、フォーカスは足した行の最初（見える所）。足した件数を1回だけ読み上げる
      await page.waitForFunction(([id, n]) => { const li = document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`)[n]; return !!li && li.contains(document.activeElement); }, [moreId, before5], { timeout: 5000 }).catch(() => undefined);
      const atPress = await addedFocus(page, moreId, before5);
      check(where, '指やマウスで「もっと見る」：読んでいる所は動かず、フォーカスは足した行の最初（見える所）', atPress.first && atPress.inView && Math.abs(atPress.y - yPress) <= 2, { ...atPress, yPress });
      await page.waitForFunction(() => (window.__said || []).filter(Boolean).length > 0, null, { timeout: 5000 }).catch(() => undefined);
      check(where, '「もっと見る」：足した件数を1回だけ読み上げる', JSON.stringify(await saidOn(page)) === JSON.stringify([`${(after - before5).toLocaleString('ja-JP')}件を追加しました`]), await saidOn(page));

      /* ---------- 種類で絞る ---------- */
      const hBefore = await histLen();
      await page.click('#v-search .sx-chip:has-text("事業")');
      await page.waitForFunction(() => location.hash.includes('k=projects'));
      check(where, '絞り込みはアドレスに入り、履歴を1つ積む', (await histLen()) === hBefore + 1, { hBefore, after: await histLen() });
      check(where, '絞り込むと、その種類のまとまりだけ', (await groups()).length === 1 && (await groups())[0].startsWith('事業'), await groups());
      const projTotal = Number((await page.locator('#v-search .sx-g .w-cnt').innerText()).replace(/[^\d]/g, ''));
      check(where, '1つの種類だけなら、はじめ30件', (await page.locator('#v-search .sx-rows > li').count()) === Math.min(30, projTotal), undefined);
      check(where, '押した丸いボタンは押された状態', (await page.locator('#v-search .sx-chip[aria-pressed="true"]').innerText()).includes('事業'), undefined);
      check(where, '事業の一覧へのリンク（同じことば）', (await page.locator('#v-search a.sx-list').getAttribute('href')) === '#projects/q=' + encodeURIComponent(WORD), await page.locator('#v-search a.sx-list').getAttribute('href'));
      await noOverflow('1つの種類');
      await shot('search-filtered');

      // 読み込み直しても、ことばと絞り込みはそのまま
      await page.reload();
      await page.waitForSelector('#v-search');
      await waitLoaded(page);
      check(where, '読み込み直しても、ことばはそのまま', (await inputValue()) === WORD, await inputValue());
      check(where, '読み込み直しても、絞り込みはそのまま', (await page.locator('#v-search .sx-chip[aria-pressed="true"]').innerText()).includes('事業'), undefined);

      // 事業の結果を開いて、戻る
      const firstRow = page.locator('#v-search .sx-rows a.sx-row').first();
      const rowHref = await firstRow.getAttribute('href');
      await firstRow.click();
      await page.waitForFunction(h => location.hash === h, rowHref);
      check(where, '事業の結果は #project/<6桁>', /^#project\/\d{6}$/.test(rowHref), rowHref);
      await page.goBack();
      await page.waitForSelector('#v-search');
      await waitLoaded(page);
      check(where, '戻ると、同じことば', (await inputValue()) === WORD, await inputValue());
      check(where, '戻ると、同じ絞り込みと同じ結果', (await groups()).length === 1 && (await page.locator('#v-search .sx-rows a.sx-row').first().getAttribute('href')) === rowHref, undefined);
      // 絞り込みを、戻るで外す
      await page.goBack();
      await page.waitForFunction(w => location.hash === '#search/' + encodeURIComponent(w), WORD);
      await waitLoaded(page);
      check(where, '戻るで、絞り込みの前（すべての種類）に戻る', (await groups()).length >= 3, await groups());

      /* ---------- 区切りのことばから打ちかえる ---------- */
      // いまの履歴は、戻ってきたことば（区切り）。打ちかえると、前のことばを残して1つ積む
      // （history.length は「進む」の分も数えるので、ここでは戻った先で確かめる）
      await page.fill('#sxQ', '防衛');
      await page.waitForFunction(() => location.hash === '#search/' + encodeURIComponent('防衛'));
      await page.locator('#sxQ').press('Enter');
      // 送ったあとに打ち足すと、送ったことばを残して1つ積む。その先の打ち足しは書きかえ
      await page.locator('#sxQ').pressSequentially(' 装備', { delay: 40 });
      await page.waitForFunction(() => location.hash === '#search/' + encodeURIComponent('防衛 装備'));
      const h3 = await histLen();
      await page.locator('#sxQ').pressSequentially('品', { delay: 40 });
      await page.waitForFunction(() => location.hash === '#search/' + encodeURIComponent('防衛 装備品'));
      check(where, '送っていないことばの打ち足しは、履歴を積まない', (await histLen()) === h3, { h3, after: await histLen() });
      await page.goBack();
      await page.waitForFunction(() => location.hash === '#search/' + encodeURIComponent('防衛'));
      check(where, '戻ると、送ったことば', (await inputValue()) === '防衛', await inputValue());
      await page.goBack();
      await page.waitForFunction(w => location.hash === '#search/' + encodeURIComponent(w), WORD);
      await page.waitForFunction(w => document.querySelector('#sxQ').value === w, WORD);
      check(where, '戻ると、前のことばと結果', (await inputValue()) === WORD, await inputValue());

      /* ---------- 法人番号 ---------- */
      await page.fill('#sxQ', CORP_TYPED);
      await page.waitForFunction(() => document.querySelector('#v-search .sx-g .sx-gh'));
      await waitLoaded(page);
      if (corp) {
        const top = await page.locator('#v-search .sx-g').first().innerText();
        check(where, '法人番号（全角・区切りつき）で、その支出先がいちばん上', top.startsWith('支出先') && top.includes(corp.n), top.slice(0, 80));
        check(where, '支出先の行き先は #payee/<法人番号>', (await page.locator('#v-search .sx-g').first().locator('a.sx-row').first().getAttribute('href')) === `#payee/${CORP}`, undefined);
      } else skip(where, '法人番号（全角・区切りつき）で、その支出先がいちばん上', `支出先のデータに、法人番号 ${CORP} の支出先が無い`);

      /* ---------- 見つからないとき ---------- */
      await page.fill('#sxQ', NOTHING);
      await page.waitForSelector('#v-search .sx-nohit');
      await waitLoaded(page);
      const nh = await page.locator('#v-search .sx-nohit').innerText();
      check(where, '見つからないと伝え、さがしたものを言う', nh.includes('見つかりませんでした') && nh.includes('7種類'), nh.slice(0, 120));
      check(where, '0件の丸いボタンは、すべて薄い', (await page.locator('#v-search .sx-chip.is-zero').count()) === 7, undefined);
      await noOverflow('見つからないとき');
      const lc2 = await lowContrast(page);
      check(where, '小さい文字の色の差が 4.5:1 以上：見つからないとき', lc2.length === 0, lc2);
      await shot('search-nothing');
      await page.fill('#sxQ', `${WORD} ${NOTHING}`);
      await page.waitForSelector('#v-search .sx-nohit .chips a.chip');
      const fewer = await page.$$eval('#v-search .sx-nohit .chips a.chip', els => els.map(e => e.textContent));
      check(where, '2語なら、1語ずつでためすリンク', fewer.join('|') === `${WORD}|${NOTHING}`, fewer);

      /* ---------- 府省の名前・当初予算の無い事業 ---------- */
      await page.fill('#sxQ', MINISTRY);
      await page.waitForFunction(() => document.querySelector('#v-search .sx-g .sx-gh'));
      await waitLoaded(page);
      const mOrder = await page.$$eval('#v-search .sx-g:not(.sx-wait) .sx-gh', els => els.map(e => e.id));
      check(where, `「${MINISTRY}」：事業のまとまりが、名前の同じ支出先より先`, mOrder.indexOf('sx-g-projects') >= 0 && (mOrder.indexOf('sx-g-payees') < 0 || mOrder.indexOf('sx-g-projects') < mOrder.indexOf('sx-g-payees')), mOrder);
      const mCtx = await page.$$eval('#v-search .sx-g:has(#sx-g-projects) .sx-c', els => els.map(e => e.textContent));
      check(where, `「${MINISTRY}」：事業はその府省のもの`, mCtx.length > 0 && mCtx.every(t => t.startsWith(MINISTRY)), mCtx);
      const zero = index.projects.find(p => p.id && p.n && p.b <= 0);
      if (zero) {
        await page.fill('#sxQ', zero.id);
        await page.waitForSelector('#v-search .sx-g:has(#sx-g-projects) a.sx-row');
        const zr = await page.locator('#v-search .sx-g:has(#sx-g-projects) a.sx-row').first().innerText();
        check(where, '当初予算の無い事業は「0円」ではなく「当初予算なし」、棒も出さない', zr.includes('当初予算なし') && !/(^|\D)0円/.test(zr) && (await page.locator('#v-search .sx-g:has(#sx-g-projects) .sx-bar').count()) === 0, zr);
        if (size.width > 500 && scheme === 'light') await shot('search-zero');
      } else skip(where, '当初予算の無い事業は「0円」ではなく「当初予算なし」', '事業のデータに、当初予算の無い事業が無い');

      /* ---------- 予算の項目の金額（お金の流れと同じ文字） ---------- */
      const koyo = budgetItems.find(i => i.id === 's-work');
      if (koyo && koyo.exact) {
        const got = await budgetRowAmount(page, koyo);
        check(where, `予算の項目の金額は公表の金額（${koyo.name}：${officialText(koyo)}）`, got === officialText(koyo), { got, want: officialText(koyo) });
        await noOverflow('予算の項目だけ');
        if (size.width > 500 && scheme === 'light') await shot('search-budget');
      } else check(where, 'データに、雇用・労災（s-work）と公表の金額がある', false);
      if (size.width > 500 && scheme === 'light') {
        // 56項目すべて：その項目の名前でさがし、行の金額の文字が公表の金額と同じ
        const bad = [];
        for (const it of budgetItems) {
          const got = it.exact ? await budgetRowAmount(page, it) : null;
          if (!it.exact || got !== officialText(it)) bad.push({ id: it.id, name: it.name, got, want: it.exact ? officialText(it) : '（公表の金額なし）' });
        }
        check(where, `予算の項目（${budgetItems.length}項目）の金額が、すべて公表の金額と同じ`, budgetItems.length >= 50 && bad.length === 0, bad.slice(0, 8));
      }
      // 絞り込み（予算の項目だけ）を外して、最初の画面に戻す（このあとの確かめは、すべての種類で見る）
      await page.evaluate(() => (location.hash = 'search'));
      await page.waitForSelector('#v-search .sx-land');

      /* ---------- 当たったのが定例の発表だけ ---------- */
      // データに無ければ、作った動き（noiseC）を足した動きのファイルで答える、この大きさ・色の新しい文脈で、同じ確かめをする
      // （その文脈のコンソールのエラー・警告も、この文脈のものとして数える）
      const noiseCheck = async (pg, word) => {
        await pg.fill('#sxQ', word);
        await pg.waitForSelector('#v-search #sx-g-updates');
        await waitLoaded(pg);
        check(where, `「${word}」（定例の発表だけ）：「見つかりませんでした」とは言わない`, (await pg.locator('#v-search .sx-nohit').count()) === 0, undefined);
        const note = await pg.locator('#v-search .sx-g:has(#sx-g-updates) .sx-note').innerText();
        check(where, '定例の発表の件数と、「定例の発表も出す」', note.includes('定例の発表') && note.includes('定例の発表も出す'), note);
        await pg.waitForTimeout(1100);
        const said2 = await pg.locator('#v-search [role="status"]').textContent();
        check(where, '読み上げも、定例の発表の件数を言う', said2.includes('定例の発表') && !said2.includes('見つかりませんでした'), said2);
        if (pg === page) await shot('search-noise');
        await pg.click('#v-search .sx-note button');
        await pg.waitForSelector('#v-search .sx-g:has(#sx-g-updates) .sx-rows a.sx-row');
        const h = await pg.evaluate(() => location.hash);
        check(where, '「定例の発表も出す」で、その発表が出る（アドレスにも入る）', h.includes('n=1'), h);
      };
      if (cases.real(noiseWord)) {
        cases.ran(where, '定例の発表だけに当たることば', { id: noiseWord });
        await noiseCheck(page, noiseWord);
      } else if (noiseC) {
        cases.ran(where, '定例の発表だけに当たることば', noiseC.item, `データに、定例の発表にだけ当たることば（${NOISE_CANDIDATES.join('・')}）が無い`, noiseC.from);
        const c = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: scheme }, cases.serve(BASE, noiseC.files));
        await c.page.goto(BASE + '#home');
        await c.page.waitForSelector('section.view[data-view="home"]');
        await c.page.evaluate(() => (location.hash = 'search'));
        await c.page.waitForSelector('#v-search .sx-land');
        await waitLoaded(c.page);
        await noiseCheck(c.page, noiseC.word);
        errors.push(...c.errors);
        await c.context.close();
      } else check(where, '定例の発表だけに当たることば（作った場合）：データから、作るもとの動きと、定例でない動きに当たらないことばが見つかる', false, undefined);

      /* ---------- 追える案件の結果を開く ---------- */
      if (matterPick) {
        await page.goto(BASE + '#search/' + encodeURIComponent(matterPick.title));
        await page.waitForSelector('#v-search .sx-g:has(#sx-g-matters) a.sx-row');
        // どの案件も、ウォッチの画面で開く（ウォッチ中なら wm-<ID>、まだなら wa-<ID> のカード）。同じ名前の案件が2つあっても、IDで行き先が決まる
        const mh = '#watch/' + encodeURIComponent(matterPick.id);
        const hrefs = await page.locator('#v-search .sx-g:has(#sx-g-matters) a.sx-row').evaluateAll(els => els.map(e => e.getAttribute('href')));
        check(where, `追える案件の結果は、どれもウォッチの画面のその案件へ行く（${matterPick.title}）`, hrefs.includes(mh) && hrefs.every(h => /^#watch\/./.test(h || '')), hrefs.slice(0, 5));
        const row = page.locator(`#v-search .sx-g:has(#sx-g-matters) a.sx-row[href="${mh}"]`).first();
        await row.click();
        await page.waitForFunction(h => location.hash === h, mh);
        const mid = matterPick.id;
        const cardOf = id => document.getElementById('wa-' + id) || document.getElementById('wm-' + id);
        await page.waitForFunction(cardOf, mid, { timeout: 5000 }).catch(() => {});
        const seen = await page.evaluate(
          ([id, title]) => {
            const el = document.getElementById('wa-' + id) || document.getElementById('wm-' + id);
            return !!el && (el.textContent || '').includes(title);
          },
          [mid, matterPick.title]
        );
        check(where, `追える案件の結果（${matterPick.title}）を開くと、その案件のカードが見える`, seen, mh);
        await page.goBack();
        await page.waitForSelector('#v-search');
      } else skip(where, '追える案件の結果は、どれもウォッチの画面のその案件へ行く', 'データに、ウォッチの候補に出ない、題の短い案件が無い');

      /* ---------- ことばが空で、絞り込みだけのアドレス ---------- */
      await page.goto(BASE + '#search/q=&k=projects');
      await page.waitForSelector('#v-search .sx-land');
      await page.waitForFunction(() => location.hash === '#search').catch(() => {});
      check(where, 'ことばが空なら、絞り込みはアドレスから外れる（最初の画面）', (await hash()) === '#search', await hash());

      /* ---------- キーボード ---------- */
      await page.fill('#sxQ', WORD);
      await page.waitForSelector('#v-search .sx-chip');
      await page.focus('#sxQ');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      const kb = await page.evaluate(() => {
        const el = document.activeElement;
        const s = getComputedStyle(el);
        return { cls: el.className, outline: s.outlineStyle, width: s.outlineWidth, pressed: el.getAttribute('aria-pressed') };
      });
      check(where, '箱から Tab で、絞り込みの丸いボタンへ。フォーカスの枠が見える', kb.cls.includes('sx-chip') && kb.outline !== 'none' && kb.width !== '0px' && kb.pressed !== null, kb);

      if (size.width < 500) {
        // Tab で下へ進んでも、フォーカスした所が下のタブの帯（固定）に隠れない
        await page.waitForSelector('#v-search .sx-g .sx-gn');
        const hiddenUnder = [];
        for (let i = 0; i < 45; i++) {
          await page.keyboard.press('Tab');
          const r = await page.evaluate(() => {
            const el = document.activeElement;
            if (!el || !el.closest('#v-search')) return null;
            const bar = document.querySelector('.tabbar');
            const top = bar ? bar.getBoundingClientRect().top : window.innerHeight;
            const b = el.getBoundingClientRect();
            return { t: (el.textContent || '').trim().slice(0, 20), bottom: Math.round(b.bottom), top };
          });
          if (r && r.bottom > r.top) hiddenUnder.push(r);
        }
        check(where, 'Tab で進んでも、フォーカスした所が下のタブの帯に隠れない', hiddenUnder.length === 0, hiddenUnder.slice(0, 3));
        // 指で押すもの：注意書きの開閉、一覧へのリンク
        const small = await page.$$eval('#v-search .sx-cav summary, #v-search a.sx-list, #v-search .sx-note .qbtn', els =>
          els.map(e => ({ t: e.textContent.trim().slice(0, 12), h: Math.round(e.getBoundingClientRect().height) })).filter(x => x.h < 44)
        );
        check(where, '注意書きの開閉・一覧へのリンクは、指で押せる高さ（44px 以上）', small.length === 0, small);
      }

      summary.push({ where, errors: errors.length });
      check(where, 'コンソールにエラー・警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- 「もっと見る」：キーボード、ボタンが消えるとき、どの一覧とも同じ決まり（条件が変わったら最初から・「戻る」では広げたまま） ---------- */
  for (const [size, scheme] of [
    [SIZES[1], 'light'],
    [SIZES[0], 'dark']
  ]) {
    const where = `もっと見る/${size.name}/${scheme}`;
    console.log(`\n== ${where} ==`);
    const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: scheme });
    const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const rowsIn = id => page.evaluate(id => document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length, id);
    // 新しい履歴の項目で開く。いまと同じアドレスを開き直すと、ブラウザーは hashchange の無い項目を積むので、いちどホームを通る
    const open = async h => {
      if ((await page.evaluate(() => location.hash)) === h) {
        await page.goto(BASE + '#home');
        await page.waitForSelector('section.view[data-view="home"]');
      }
      await page.goto(BASE + h);
      await page.waitForSelector('#v-search .sx-g .sx-gh');
      await waitLoaded(page);
      if (size.width < 1180 && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
    };
    // 上の帯のすぐ下に見えている行（の行き先）と、そのずれ（px）。行でなければ要素の名前と文のはじめ。
    // 待つ条件の中からも呼ぶので、文書ごとに window に置く（このサイトは文字列を実行しない：CSP の script-src 'self'）
    await context.addInitScript(`window.__topSig = () => {
      const band = document.querySelector('.hdr').getBoundingClientRect().bottom;
      const main = document.getElementById('main');
      const box = main.getBoundingClientRect();
      for (let dy = 2; dy < 240; dy += 6) {
        const el = document.elementFromPoint(box.left + box.width / 2, band + dy);
        if (!el || !main.contains(el)) continue;
        const row = el.closest('.sx-rows > li');
        const it = row || el.closest('li, p, h1, h2, h3, button, a, section') || el;
        const a = row && row.querySelector('a.sx-row');
        return { name: a ? a.getAttribute('href') : it.tagName + ':' + (it.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 24), off: Math.round(it.getBoundingClientRect().top - band) };
      }
      return null;
    };`);
    const TOP = '__topSig()';

    // 1. キーボードで押す：フォーカスは足した行の最初（見える所）、次の Tab は足した行の続き、読み上げは1回
    await open('#search/' + encodeURIComponent(WORD));
    const grp = page.locator('#v-search .sx-g:has(.sx-more)').first();
    const id1 = await grp.locator('.sx-gh').getAttribute('id');
    const n1 = await rowsIn(id1);
    await grp.locator('.sx-more').focus();
    await spyOn(page);
    await page.keyboard.press('Enter');
    await page.waitForFunction(([id, n]) => document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length > n, [id1, n1]);
    const added1 = (await rowsIn(id1)) - n1;
    await page.waitForFunction(([id, n]) => { const li = document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`)[n]; return !!li && li.contains(document.activeElement); }, [id1, n1], { timeout: 5000 }).catch(() => undefined);
    const k1 = await addedFocus(page, id1, n1);
    check(where, 'キーボードで「もっと見る」：フォーカスは足した行の最初（見える所）', k1.first && k1.inView, k1);
    await page.waitForFunction(() => (window.__said || []).filter(Boolean).length > 0, null, { timeout: 5000 }).catch(() => undefined);
    check(where, 'キーボードで「もっと見る」：足した件数を1回だけ読み上げる', JSON.stringify(await saidOn(page)) === JSON.stringify([`${added1.toLocaleString('ja-JP')}件を追加しました`]), await saidOn(page));
    await page.keyboard.press('Tab');
    const k1t = await addedFocus(page, id1, n1);
    check(where, 'その次の Tab は、足した行の続き', k1t.at > n1, k1t);

    // 2. 押すとボタンが消えるとき（残りが30件以下）：フォーカスは足した行の最初（ページの最初に戻らない）
    let small = null;
    for (const w of [WORD, '防災', '子育て', '学校', '観光', '港湾', '統計', '農業']) {
      await open('#search/' + encodeURIComponent(w));
      small = await page.evaluate(() => {
        for (const sec of document.querySelectorAll('#v-search .sx-g')) {
          const b = sec.querySelector('.sx-more');
          const n = Number((sec.querySelector('.w-cnt') || { textContent: '' }).textContent.replace(/[^\d]/g, ''));
          if (b && n > 5 && n <= 35) return { id: sec.querySelector('.sx-gh').id, total: n };
        }
        return null;
      });
      if (small) break;
    }
    small = cases.real(small);
    // ためしたことばに無ければ、「確かめ用：」で始まる動きを10件作り（cases.cjs の manyUpdates）、この文脈の動きのファイルに足して、「確かめ用」でさがす
    let many = null;
    if (!small) {
      many = cases.manyUpdates({ updates }, 10);
      await context.route('**/data/updates/latest.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(many.files['updates/latest.json']) }));
      // 動きのファイルは、文書を読み込むときに読む（アドレスの # だけを変えても読み直さない）。文書を読み込み直して、足した動きを読ませる
      await page.goto('about:blank');
      await page.goto(BASE + '#home');
      await open('#search/' + encodeURIComponent('確かめ用'));
      small = await page.evaluate(() => {
        for (const sec of document.querySelectorAll('#v-search .sx-g')) {
          const b = sec.querySelector('.sx-more');
          const n = Number((sec.querySelector('.w-cnt') || { textContent: '' }).textContent.replace(/[^\d]/g, ''));
          if (b && n > 5 && n <= 35) return { id: sec.querySelector('.sx-gh').id, total: n };
        }
        return null;
      });
    }
    cases.ran(where, 'ボタンが消える「もっと見る」', many ? many.item : { id: small ? small.id : '-' }, '残りが30件以下のまとまりが、ためしたことばに無い', many && many.from);
    check(where, '残りが30件以下のまとまりがある（無ければ作る）', !!small, small);
    if (small) {
      const sec = page.locator(`#v-search .sx-g:has(#${small.id})`);
      await sec.locator('.sx-more').focus();
      await spyOn(page);
      await page.keyboard.press('Enter');
      await page.waitForFunction(([id, n]) => document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length === n, [small.id, small.total]);
      await page.waitForFunction(id => { const li = document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`)[5]; return !!li && li.contains(document.activeElement); }, small.id, { timeout: 5000 }).catch(() => undefined);
      const k2 = await addedFocus(page, small.id, 5);
      check(where, '押してボタンが消えても、フォーカスは足した行の最初（見える所）', k2.first && k2.inView && (await sec.locator('.sx-more').count()) === 0, { ...k2, small });
      await page.waitForFunction(() => (window.__said || []).filter(Boolean).length > 0, null, { timeout: 5000 }).catch(() => undefined);
      check(where, 'ボタンが消えるときも、足した件数を1回だけ読み上げる', JSON.stringify(await saidOn(page)) === JSON.stringify([`${(small.total - 5).toLocaleString('ja-JP')}件を追加しました`]), await saidOn(page));
    }

    // 3. 広げてから、ことばを打ちかえてすぐ打ち戻す（アドレスが変わる前でも、あとでも）：どちらも最初の行数から（前に広げた行数を使わない）
    await open('#search/' + encodeURIComponent(WORD));
    const id3 = await page.locator('#v-search .sx-g:has(.sx-more) .sx-gh').first().getAttribute('id');
    await page.locator(`#v-search .sx-g:has(#${id3}) .sx-more`).click();
    await page.waitForFunction(id => document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length > 5, id3);
    await page.locator('#sxQ').focus();
    await page.keyboard.press('End');
    await page.keyboard.type('学校');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(w => document.getElementById('sxQ').value === w, WORD);
    await page.waitForFunction(id => document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length === 5, id3, { timeout: 5000 }).catch(() => undefined);
    check(where, '広げたあと、打ちかえてすぐ打ち戻す：最初の5件から', (await rowsIn(id3)) === 5, await rowsIn(id3));
    await page.keyboard.type('学校');
    await page.waitForFunction(() => decodeURIComponent(location.hash).includes('学校'));
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(w => location.hash === '#search/' + encodeURIComponent(w), WORD);
    await page.waitForFunction(id => !!document.getElementById(id), id3);
    await frame();
    check(where, 'アドレスが変わってから打ち戻す：最初の5件から', (await rowsIn(id3)) === 5, await rowsIn(id3));
    // 読み込み直しても5件（履歴の項目に、古い行数が残っていない）
    await page.reload();
    await page.waitForSelector('#v-search .sx-g .sx-gh');
    await waitLoaded(page);
    check(where, '打ち戻したあと読み込み直す：5件のまま（古い行数を読まない）', (await rowsIn(id3)) === 5, await rowsIn(id3));

    // 4. 事業のまとまりを広げて下へ読み、1件を開いて「戻る」：広げた行数、同じ行が上に、フォーカスは開いた行。読み込み直しても同じ
    await open('#search/' + encodeURIComponent(WORD));
    const id4 = 'sx-g-projects';
    await page.locator(`#v-search .sx-g:has(#${id4}) .sx-more`).click();
    await page.waitForFunction(id => document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length > 5, id4);
    const wide = await rowsIn(id4);
    const row4 = page.locator(`#v-search .sx-g:has(#${id4}) .sx-rows > li`).nth(Math.min(wide - 1, 20));
    await row4.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 120));
    await frame();
    const left4 = { rows: wide, top: await page.evaluate(TOP) };
    const link4 = page.locator(`#v-search .sx-g:has(#${id4}) .sx-rows > li`).nth(Math.min(wide - 1, 22)).locator('a.sx-row');
    const href4 = await link4.getAttribute('href');
    {
      await link4.click();
      await page.waitForFunction(h => location.hash === h, href4);
      await page.goBack();
      await page.waitForSelector('#v-search .sx-g .sx-gh');
      const same = async () => {
        await page
          .waitForFunction(
            ([id, w]) => {
              if (document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length !== w.rows) return false;
              const t = window.__topSig();
              return !!t && !!w.top && t.name === w.top.name && Math.abs(t.off - w.top.off) <= 24;
            },
            [id4, left4],
            { timeout: 20000 }
          )
          .catch(() => undefined);
        return { rows: await rowsIn(id4), top: await page.evaluate(TOP) };
      };
      const back4 = await same();
      check(where, '広げて1件を開き「戻る」：広げた行数のまま、同じ行が上に', back4.rows === left4.rows && !!back4.top && !!left4.top && back4.top.name === left4.top.name && Math.abs(back4.top.off - left4.top.off) <= 24, { left4, back4 });
      await page.waitForFunction(h => !!document.activeElement && document.activeElement.getAttribute('href') === h, href4, { timeout: 10000 }).catch(() => undefined);
      check(where, '「戻る」で来たら、フォーカスは開いた行', (await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('href'))) === href4, await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)));
      await page.reload();
      await page.waitForSelector('#v-search .sx-g .sx-gh');
      const reload4 = await same();
      check(where, '読み込み直す：広げた行数のまま、同じ行が上に', reload4.rows === left4.rows && !!reload4.top && reload4.top.name === left4.top.name && Math.abs(reload4.top.off - left4.top.off) <= 24, { left4, reload4 });
    }

    // 4b. 最初の画面からことばを打って広げ、「戻る」（最初の画面）→「進む」：広げた行数のまま。読み込み直しても同じ。
    //     さがす画面のままアドレスだけが行き来する。前に自分が書いたアドレスへ「進む」で戻っても、履歴の項目の行数を読む（最初の行数で上書きしない）
    {
      const typedHash = '#search/' + encodeURIComponent(WORD);
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      await page.goto(BASE + '#search');
      await page.waitForSelector('#sxQ');
      await page.locator('#sxQ').fill(WORD);
      await page.waitForFunction(h => location.hash === h, typedHash);
      await page.waitForSelector(`#v-search .sx-g:has(#${id4}) .sx-more`);
      await page.locator(`#v-search .sx-g:has(#${id4}) .sx-more`).click();
      await page.waitForFunction(id => document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length > 5, id4);
      const wide5 = await rowsIn(id4);
      await frame();
      await page.goBack();
      await page.waitForFunction(() => location.hash === '#search' && document.getElementById('sxQ').value === '');
      await frame();
      await page.goForward();
      await page.waitForFunction(h => location.hash === h, typedHash);
      const sameRows = () => page.waitForFunction(([id, n]) => document.querySelectorAll(`#v-search .sx-g:has(#${id}) .sx-rows > li`).length === n, [id4, wide5], { timeout: 10000 }).catch(() => undefined);
      await sameRows();
      check(where, '広げてから、さがす画面のまま「戻る」→「進む」：広げた行数のまま', (await rowsIn(id4)) === wide5, { wide: wide5, now: await rowsIn(id4) });
      await page.reload();
      await page.waitForSelector('#v-search .sx-g .sx-gh');
      await waitLoaded(page);
      await sameRows();
      check(where, '「進む」のあと読み込み直す：広げた行数のまま（履歴の項目の行数を消していない）', (await rowsIn(id4)) === wide5, { wide: wide5, now: await rowsIn(id4) });
    }

    // 5. 結果のお金の流れの行（#flow/<項目>）を、キーボードの Enter で開く：画面が図まで動かすので、フォーカスは見えている所（図の枠）。
    //    見出しに置くと、次の Tab でページがいちばん上へ戻ってしまう
    {
      // ページが止まるまで（なめらかに動かしている途中なら、着くまで）待つ：続けて8コマ、位置が変わらない
      const still = () => page.evaluate(() => new Promise(r => { let last = scrollY; let n = 0; const t = () => { if (scrollY === last) { if (++n >= 8) return r(); } else { n = 0; last = scrollY; } requestAnimationFrame(t); }; requestAnimationFrame(t); }));
      const focusBox = () =>
        page.evaluate(() => {
          const a = document.activeElement;
          const r = a.getBoundingClientRect();
          const band = document.querySelector('.hdr').getBoundingClientRect().bottom;
          const tab = document.querySelector('.tabbar');
          const bottom = tab && tab.getBoundingClientRect().height ? tab.getBoundingClientRect().top : innerHeight;
          return { el: `${a.tagName}.${String(a.className).slice(0, 30)}`, top: Math.round(r.top), band: Math.round(band), bottom: Math.round(bottom), y: Math.round(scrollY), inView: r.top >= band - 1 && r.top < bottom };
        });
      await open('#search/' + encodeURIComponent(WORD));
      const flowRow = page.locator('#v-search a.sx-row[href^="#flow/"]').first();
      const flowHref = await flowRow.getAttribute('href');
      await flowRow.focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(h => location.hash === h, flowHref);
      await page.waitForFunction(() => { const a = document.activeElement; return !!a && !!a.closest('#v-flow'); }, null, { timeout: 10000 }).catch(() => undefined);
      await still();
      const f1 = await focusBox();
      check(where, `結果のお金の流れの行（${flowHref}）を Enter で開く：フォーカスは見えている所（上の帯の下）`, f1.inView && f1.el !== 'BODY.', f1);
      await page.keyboard.press('Tab');
      await still();
      const f2 = await focusBox();
      check(where, 'その次の Tab で、ページが動かない（いちばん上へ戻らない）', Math.abs(f2.y - f1.y) <= 4 && f2.inView, { f1, f2 });
    }

    check(where, 'コンソールにエラー・警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  /* ---------- ほかの幅 ---------- */
  {
    console.log('\n== ほかの幅 ==');
    for (const scheme of SCHEMES) {
      const { context, page, errors } = await newPage(browser, { viewport: { width: 320, height: 800 }, colorScheme: scheme });
      for (const width of MORE_WIDTHS) {
        const where = `${width}/${scheme}`;
        await page.setViewportSize({ width, height: 800 });
        for (const [label, h] of [
          ['何も打っていないとき', '#search'],
          [`「${WORD}」`, '#search/' + encodeURIComponent(WORD)],
          ['1つの種類', '#search/q=' + encodeURIComponent(WORD) + '&k=datasets'],
          ['見つからないとき', '#search/' + encodeURIComponent(NOTHING)]
        ]) {
          await page.goto(BASE + h);
          await page.waitForSelector('#v-search');
          await waitLoaded(page);
          const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
          check(where, `横にはみ出さない：${label}`, m.doc <= m.win, m);
          const out = await outside(page);
          check(where, `本文の外にはみ出す要素がない：${label}`, out.length === 0, out);
        }
      }
      check(`ほかの幅/${scheme}`, 'コンソールにエラー・警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- 代わりの書体：書体のスタイルシートを空で答え（書体は1つも届かない）、320px と 1440px で、はみ出しの見回りをもう一度 ---------- */
  for (const width of [320, 1440]) {
    const where = `代わりの書体/${width}`;
    console.log(`\n== ${where} ==`);
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: 800 }, faces: 'fallback' });
    for (const [label, h] of [
      ['何も打っていないとき', '#search'],
      [`「${WORD}」`, '#search/' + encodeURIComponent(WORD)],
      ['1つの種類', '#search/q=' + encodeURIComponent(WORD) + '&k=datasets'],
      ['見つからないとき', '#search/' + encodeURIComponent(NOTHING)]
    ]) {
      await page.goto(BASE + h);
      await page.waitForSelector('#v-search');
      await waitLoaded(page);
      const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
      check(where, `横にはみ出さない：${label}`, m.doc <= m.win, m);
      const out = await outside(page);
      check(where, `本文の外にはみ出す要素がない：${label}`, out.length === 0, out);
    }
    await F.fallbackProof(page, where);
    check(where, 'コンソールにエラー・警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  /* ---------- 大きなデータが無いとき・読み込めないとき ---------- */
  for (const scheme of SCHEMES) {
    const where = `データが無い/${scheme}`;
    console.log(`\n== ${where} ==`);
    // YUKUE_URL_BARE があれば、2つのフォルダーを消した本物のビルドで見る。
    // 無ければ、事業・支出先は 404、国のデータは「ファイルの代わりにサイトの最初のページ（HTML）」が返る置き場所のふりをする
    const fake = (route, url) => {
      if (url.includes('/data/rs/')) return route.fulfill({ status: 404, body: '' });
      if (url.includes('/data/catalog/')) return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>x</title>' });
      return route.continue();
    };
    const base = BARE || BASE;
    if (BARE) console.log(`  （${BARE} の、data/rs と data/catalog の無いビルドで見る）`);
    const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, colorScheme: scheme }, BARE ? null : fake, base);
    await page.goto(base + '#search');
    await page.waitForSelector('#v-search');
    // 大きなデータは、さがす気になったとき（箱に打った）に読みはじめる。打って消すと、最初の画面に、読めなかったわけが出る
    await typeAndClear(page);
    await waitLoaded(page);
    // 置かれていないファイル（404・ページが返ってきた）も、見に来た人には「読み込めませんでした」と、読み直すボタン（運営の言い方「まだ集めていません」は出さない）
    const absent = await page.$$eval('#v-search .sx-tile.is-failed', els => els.map(e => e.innerText));
    check(where, '打って消した最初の画面：3種類は「読み込めませんでした」', absent.length === 3 && absent.every(t => t.includes('読み込めませんでした')), absent);
    check(where, 'ほかの4種類の件数は出る', (await page.locator('#v-search .sx-tile b.sx-kn').count()) === 4, undefined);
    check(where, '読めなかった3種類に、「もう一度読み込む」を1つずつ出す', (await page.locator('#v-search .sx-tile .sx-retry:has-text("もう一度読み込む")').count()) === 3, undefined);
    check(where, '「まだ集めていません」とは言わない', !(await page.locator('#v-search').innerText()).includes('まだ集めていません') && (await page.locator('#v-search .is-absent').count()) === 0, undefined);
    await page.fill('#sxQ', WORD);
    await page.waitForSelector('#v-search .sx-g');
    const waits = await page.$$eval('#v-search .sx-wait', els => els.map(e => e.innerText));
    check(where, '結果：読めなかった3種類は、1つのまとまりで「読み込めませんでした」と1回だけ言う', waits.length === 1 && ['事業', '支出先', '国のデータ・資料'].every(k => waits[0].includes(k)) && waits[0].split('これらのデータを読み込めませんでした').length === 2, waits);
    check(where, '結果：ほかの種類は出る', (await page.locator('#v-search .sx-g:not(.sx-wait)').count()) >= 2, undefined);
    const chips = await page.$$eval('#v-search .sx-chip .sx-cn-wait .sr', els => els.map(e => e.textContent));
    check(where, '丸いボタンも、読み込めなかったと伝える', chips.length === 3 && chips.every(t => t === '読み込めませんでした'), chips);
    await page.fill('#sxQ', NOTHING);
    await page.waitForSelector('#v-search .sx-nohit');
    const nh = await page.locator('#v-search .sx-nohit').innerText();
    check(where, '見つからないとき：さがせなかった種類を言う', nh.includes('さがせなかった種類') && nh.includes('事業') && nh.includes('4種類'), nh);
    check(where, '見つからないとき：さがせなかった種類ごとに「もう一度読み込む」を出す', (await page.locator('#v-search .sx-nohit button:has-text("もう一度読み込む")').count()) === 3, undefined);
    await noOverflowSimple(page, where, check);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `search-absent-390-${scheme}.png`), fullPage: true });
    const real = errors.filter(e => !/status of 404/.test(e));
    check(where, 'コンソールに、404 のほかのエラーがない', real.length === 0, real.slice(0, 5));
    await context.close();
  }

  {
    const where = '読み込めない→もう一度';
    console.log(`\n== ${where} ==`);
    let fail = true;
    const { context, page, errors } = await newPage(browser, { viewport: { width: 1440, height: 900 } }, (route, url) => {
      if (fail && url.includes('/data/rs/payees.json')) return route.fulfill({ status: 503, body: 'busy' });
      return route.continue();
    });
    await page.goto(BASE + '#search/' + encodeURIComponent(WORD));
    await page.waitForSelector('#v-search .sx-wait.is-failed');
    const txt = await page.locator('#v-search .sx-wait.is-failed').innerText();
    check(where, '支出先は「読み込めませんでした」と、もう一度読み込むボタン', txt.includes('支出先') && txt.includes('読み込めませんでした') && (await page.locator('#v-search .sx-wait.is-failed button').count()) === 1, txt);
    check(where, 'ほかの種類は出る', (await page.locator('#v-search .sx-g:not(.sx-wait)').count()) >= 3, undefined);
    const look1440 = await retryLook(page);
    check(where, '広い画面の「もう一度読み込む」も、折り返せる指定が効いている（.btn の nowrap に負けない）', look1440.length === 1 && look1440.every(b => b.ws === 'normal' && b.minH === '36px' && b.inside), look1440);
    fail = false;
    await page.focus('#v-search .sx-wait.is-failed button');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#v-search .sx-g:has(#sx-g-payees):not(.sx-wait)');
    check(where, '「もう一度読み込む」で、支出先が出る', (await page.locator('#v-search .sx-g:has(#sx-g-payees) .sx-rows > li').count()) > 0, undefined);
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'sx-g-payees', null, { timeout: 3000 }).catch(() => {});
    check(where, '読み込めたら、フォーカスは支出先の見出しへ（押したボタンが消えても、フォーカスを失わない）', (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'sx-g-payees', await page.evaluate(() => document.activeElement && document.activeElement.id));
    const real = errors.filter(e => !/status of 503/.test(e));
    check(where, 'コンソールに、503 のほかのエラーがない', real.length === 0, real.slice(0, 5));
    await context.close();
  }

  /* ---------- 大きなデータは、さがす気になってから読む：例を押したら、もう一度押さなくても結果が出る。待つのが長いと、そう言う ---------- */
  {
    const where = 'さがす気になってから読む';
    console.log(`\n== ${where} ==`);
    const BIG = /\/data\/(rs\/index\.json|rs\/payees\.json|catalog\/datasets\.json)$/;
    // 事業の一覧だけ、こちらが離すまで返さない（遅い回線のふり）。ほかの2つは、ふつうに返す
    let release;
    const gate = new Promise(r => (release = r));
    let hold = false;
    const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } }, async (route, url) => {
      if (hold && url.endsWith('/data/rs/index.json')) await gate;
      return route.continue();
    });
    const reads = {};
    page.on('request', r => {
      const m = BIG.exec(new URL(r.url()).pathname);
      if (m) reads[m[1]] = (reads[m[1]] || 0) + 1;
    });
    try {
      await page.goto(BASE + '#search');
      await page.waitForSelector('#v-search .sx-ex a.chip');
      await waitLoaded(page);
      // 箱にフォーカスがある（開くと置く）だけでは読まない
      check(where, '箱にフォーカスがあるだけでは、大きなデータを読まない', (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'sxQ' && Object.keys(reads).length === 0, reads);
      const ex = page.locator('#v-search .sx-ex a.chip').first();
      const word = (await ex.innerText()).trim();
      hold = true;
      await ex.click();
      await page.waitForFunction(w => location.hash === '#search/' + encodeURIComponent(w), word);
      await page.waitForSelector('#v-search .sx-wait.is-loading');
      const waitText = await page.locator('#v-search .sx-wait.is-loading').innerText();
      check(where, '例を押すと読みはじめ、待っているあいだは「読み込み中」のまとまり', waitText.includes('事業') && waitText.includes('読み込み中です'), waitText);
      // 待つのが長くなると、止まったのではなく大きいデータを待っていると言う（LongWaitNote。出るまで待つ）
      const note = await page.waitForSelector('#v-search .sx-wait.is-loading .wait-note', { timeout: 15000 }).then(h => h.innerText()).catch(() => '');
      check(where, '待つのが長くなると、大きいデータを待っていると1行で言う', note.startsWith('まだ読み込んでいます。') && note.includes('事業') && !note.includes('追える案件'), note);
      release();
      // もう一度押さなくても、届いたところで結果が出る
      await waitLoaded(page);
      const after = await page.$$eval('#v-search .sx-chip', els => els.map(e => e.textContent.trim()));
      check(where, '届いたら、もう一度押さなくても、事業の件数まで出る', (await page.locator('#v-search .sx-wait').count()) === 0 && after.some(t => t.startsWith('事業') && /\d/.test(t)), after);
      check(where, '大きなデータは、どれも1回だけ読む', ['rs/index.json', 'rs/payees.json', 'catalog/datasets.json'].every(k => reads[k] === 1), reads);
      check(where, 'コンソールにエラーがない', errors.length === 0, errors.slice(0, 5));
    } finally {
      release();
      await context.close();
    }
  }

  /* ---------- 320px・390px：読み込めなかったとき（503・置かれていない 404）の最初の画面 ---------- */
  for (const width of [320, 390]) {
    for (const scheme of SCHEMES) {
      for (const mode of ['failed', 'absent']) {
        const where = `${width}/${mode}/${scheme}`;
        const route = (r, url) => {
          if (url.includes('/data/rs/') || url.includes('/data/catalog/')) return mode === 'failed' ? r.fulfill({ status: 503, body: 'busy' }) : r.fulfill({ status: 404, body: '' });
          return r.continue();
        };
        const { context, page, errors } = await newPage(browser, { viewport: { width, height: 800 }, colorScheme: scheme }, route);
        await page.goto(BASE + '#search');
        await page.waitForSelector('#v-search .sx-tile');
        await typeAndClear(page);
        await page.waitForSelector('#v-search .sx-tile.is-failed');
        await waitLoaded(page);
        await page.evaluate(() => document.fonts.ready);
        check(where, '最初の画面：3種類が「読み込めませんでした」（置かれていないファイルも同じ）', (await page.locator('#v-search .sx-tile.is-failed').count()) === 3, undefined);
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
        check(where, '横にはみ出さない', m.doc <= m.win, m);
        check(where, '本文の外にはみ出す要素がない', (await outside(page)).length === 0, await outside(page));
        const inTile = await page.$$eval('#v-search .sx-tile', tiles =>
          tiles.flatMap(t => {
            const b = t.getBoundingClientRect();
            return [...t.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > b.right + 1).map(e => `${e.className} ${Math.round(e.getBoundingClientRect().right)} > ${Math.round(b.right)}`);
          })
        );
        check(where, 'タイルの中身が、タイルの外にはみ出さない', inTile.length === 0, inTile.slice(0, 3));
        {
          // 狭い画面の「もう一度読み込む」：44px の高さ、折り返す、文字がボタンの内側の余白に食いこまない
          const look = await retryLook(page);
          check(where, '「もう一度読み込む」は 44px・折り返す・文字が内側に収まる', look.length === 3 && look.every(b => b.minH === '44px' && b.h >= 44 && b.ws === 'normal' && b.inside), look);
        }
        if (SHOTS && scheme === 'light') await page.screenshot({ path: path.join(SHOTS, `search-landing-${mode}-${width}-${scheme}.png`), fullPage: true });
        const real = errors.filter(e => !/status of (404|503)/.test(e));
        check(where, 'コンソールに、404・503 のほかのエラーがない', real.length === 0, real.slice(0, 5));
        await context.close();
      }
    }
  }

  /* ---------- 起動のあとに届くファイル（追える案件・受付中の補助金）：届くまで・読めなかったときに、0件とも「見つからない」とも言わない ---------- */
  {
    const LATE = /\/data\/(matters\.json|programs\/jgrants\.json)$/;
    /** 大きなデータ（事業・支出先・国のデータ）だけを読み終わるまで待つ（追える案件は、わざと待たせている） */
    const bigLoaded = page => page.waitForFunction(() => ['projects', 'payees', 'datasets'].every(k => { const t = document.getElementById('sx-t-' + k); return !t || !t.classList.contains('is-loading'); }), null, { timeout: 15000 }).catch(() => {});
    /** 読み上げの文（そのことばについての文になるまで待つ） */
    const said = (page, q) => page.waitForFunction(w => { const t = (document.querySelector('#v-search p.sr[role="status"]') || {}).textContent || ''; return t.startsWith(w + '：') && t; }, q, { timeout: 5000 }).then(h => h.jsonValue()).catch(() => '');
    const chip = (page, name) => page.locator('#v-search .sx-chip', { hasText: name }).first();

    for (const mode of ['waiting', 'failed']) {
      const where = `届くまで・読めない（${mode === 'waiting' ? '届くまで' : '読めない'}）`;
      console.log(`\n== ${where} ==`);
      let release;
      const gate = new Promise(r => (release = r));
      let fail = mode === 'failed';
      // 待っているあいだは、画面が書体を読まない（データが落ち着くのを待つ）ので、初めて開いた人と同じく書体を空で答える。読めないときは、そのあと書体が入る
      const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, faces: mode === 'waiting' ? 'fallback' : 'site' }, async (route, url) => {
        if (!LATE.test(url)) return route.continue();
        if (mode === 'waiting') {
          await gate;
          return route.continue();
        }
        return fail ? route.fulfill({ status: 503, body: 'busy' }) : route.continue();
      });
      try {
        await page.goto(BASE + '#search');
        await page.waitForSelector('#v-search .sx-tile');
        if (mode === 'failed') await page.waitForSelector('#sx-t-matters.is-failed');
        await bigLoaded(page);
        // 最初の画面：追える案件は「読み込み中…」「読み込めませんでした」。制度・補助金は件数を「—」にし、受付中の補助金を 0件と言わない
        const mt = await page.locator('#sx-t-matters').innerText();
        check(where, `最初の画面：追える案件は「${mode === 'waiting' ? '読み込み中…' : '読み込めませんでした'}」（0件と言わない）`, mt.includes(mode === 'waiting' ? '読み込み中' : '読み込めませんでした') && !/\b0\s*件/.test(mt), mt);
        const pt = await page.locator('#sx-t-programs').innerText();
        check(where, '最初の画面：制度・補助金は、人が確かめた制度の件数と、受付中の補助金の状態を言う（「受付中の補助金 0件」と言わない）', pt.includes(mode === 'waiting' ? '受付中の補助金（読み込んでいます…）' : '受付中の補助金（読み込めませんでした）') && !pt.includes('受付中の補助金 0件') && /人が確かめた制度 \d+件/.test(pt), pt);
        const retries = await page.locator('#v-search .sx-tile .sx-retry').count();
        check(where, mode === 'waiting' ? '待っているあいだは、読み直すボタンを出さない' : '読めなかった2つのタイルに「もう一度読み込む」', retries === (mode === 'waiting' ? 0 : 2), retries);
        if (mode === 'failed') check(where, '「もう一度読み込む」のあるタイルは、リンクにしない（ボタンをリンクの中に置かない）', (await page.locator('#v-search a.sx-tile .sx-retry').count()) === 0, undefined);

        // ふつうなら追える案件にも当たることば
        await page.fill('#sxQ', WORD);
        await page.waitForSelector('#v-search .sx-g');
        const mc = await chip(page, '追える案件').innerText();
        check(where, '結果：追える案件の丸いボタンは 0 ではなく、読み込み中・読み込めなかったと伝える', !/\d/.test(mc) && (await chip(page, '追える案件').locator('.sr').innerText()) === (mode === 'waiting' ? '読み込み中…' : '読み込めませんでした'), mc);
        const pc = await chip(page, '制度・補助金').innerText();
        const psr = await chip(page, '制度・補助金').locator('.sr').innerText().catch(() => '');
        check(where, '結果：制度・補助金の丸いボタンは「+」を付け、受付中の補助金のことを読み上げで言う', pc.includes('+') && psr.includes('受付中の補助金'), { pc, psr });
        check(where, '結果：「すべて」の件数にも「+」', (await chip(page, 'すべて').innerText()).includes('+'), await chip(page, 'すべて').innerText());
        const wait = await page.locator(`#v-search .sx-wait.is-${mode === 'waiting' ? 'loading' : 'failed'}`).innerText().catch(() => '');
        check(where, '結果：追える案件は、読めていない種類のまとまりに入る', wait.includes('追える案件'), wait);
        const pg = await page.locator('#v-search .sx-g:has(#sx-g-programs)').innerText().catch(() => '');
        check(where, '結果：制度・補助金のまとまりに、受付中の補助金の1行', pg.includes(mode === 'waiting' ? '受付中の補助金を読み込んでいます…' : '受付中の補助金を読み込めませんでした。'), pg.slice(0, 200));
        // まとまりの見出しの数も、丸いボタンと同じく「+」を付け、受付中の補助金のことを読み上げで言う（「0件」と言い切らない）
        const ph = await page.locator('#sx-g-programs .w-cnt').innerText().catch(() => '');
        const phSr = await page.locator('#sx-g-programs .w-cnt .sr').innerText().catch(() => '');
        check(where, '結果：制度・補助金の見出しの数にも「+」（受付中の補助金のことは読み上げで言う）', /^\d[\d,]*\+/.test(ph) && phSr.includes('受付中の補助金'), { ph, phSr });
        const s1 = await said(page, WORD);
        check(where, '読み上げ：追える案件と受付中の補助金の状態を言う', s1.endsWith(mode === 'waiting' ? '追える案件、受付中の補助金は読み込み中です。' : '追える案件、受付中の補助金は読み込めませんでした。'), s1);

        // 追える案件だけに絞る
        await chip(page, '追える案件').click();
        await page.waitForFunction(() => /k=matters/.test(location.hash));
        const fm = await page.locator('#v-search .sx-res').innerText();
        check(where, '追える案件に絞っても「見つかりませんでした」とは言わない', !fm.includes('見つかりませんでした') && fm.includes(mode === 'waiting' ? '読み込み中' : '読み込めませんでした'), fm.slice(0, 200));
        await page.waitForTimeout(1000);
        const s2 = await page.locator('#v-search p.sr[role="status"]').innerText();
        check(where, '読み上げ（絞り込み）：追える案件の状態だけを言う', s2 === `${WORD}：追える案件は${mode === 'waiting' ? '読み込み中です。' : '読み込めませんでした。'}`, s2);
        await chip(page, 'すべて').click();

        // どこにも当たらないことば
        await page.fill('#sxQ', NOTHING);
        await page.waitForSelector('#v-search .sx-nohit');
        const nh = await page.locator('#v-search .sx-nohit').innerText();
        check(where, '見つからないとき：見出しは言い切らない', nh.includes(mode === 'waiting' ? 'いまのところ見つかっていません' : '読み込めた種類には見つかりませんでした') && !nh.includes('に当たるものは、見つかりませんでした'), nh.slice(0, 120));
        check(where, '見つからないとき：追える案件と受付中の補助金を、さがせなかった・読み込み中として言う', nh.includes('追える案件') && nh.includes('受付中の補助金') && nh.includes('人が確かめた制度だけ'), nh);
        if (mode === 'failed') check(where, '見つからないとき：その2つに「もう一度読み込む」', (await page.locator('#v-search .sx-nohit button', { hasText: 'もう一度読み込む' }).count()) === 2, undefined);
        const s3 = await said(page, NOTHING);
        check(where, '読み上げ（見つからないとき）：言い切らない', s3.includes(mode === 'waiting' ? 'いまのところ見つかっていません' : '読み込めた種類には見つかりませんでした') && !s3.includes(`${NOTHING}：見つかりませんでした`), s3);
        await noOverflowSimple(page, where, check);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `search-late-${mode}-nohit-390.png`), fullPage: true });

        // 届く・読み直す：追える案件のまとまりが出て、制度・補助金の「+」が消える（追える案件に当たることばで見る）
        const mword = matterPick ? matterPick.title : WORD;
        await page.fill('#sxQ', mword);
        await page.waitForSelector('#v-search .sx-g');
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `search-late-${mode}-390.png`), fullPage: true });
        if (mode === 'waiting') release();
        else {
          fail = false;
          await page.locator('#v-search .sx-wait.is-failed button', { hasText: 'もう一度読み込む' }).click();
          await page.locator('#v-search .sx-g:has(#sx-g-programs) .file-note button', { hasText: 'もう一度読み込む' }).click();
        }
        const came = await page.waitForSelector('#v-search .sx-g:has(#sx-g-matters):not(.sx-wait) a.sx-row', { timeout: 15000 }).then(() => true).catch(() => false);
        check(where, mode === 'waiting' ? '届いたら、追える案件の結果が出る' : '「もう一度読み込む」で、追える案件の結果が出る', came, undefined);
        const plain = await page.waitForFunction(() => !document.querySelector('#v-search .sx-chip.is-part-loading, #v-search .sx-chip.is-part-failed, #v-search .file-note'), null, { timeout: 15000 }).then(() => true).catch(() => false);
        check(where, '受付中の補助金が入ると、制度・補助金の「+」と1行が消える', plain, await chip(page, '制度・補助金').innerText());
        check(where, '打った文字はそのまま', (await page.inputValue('#sxQ')) === mword, await page.inputValue('#sxQ'));
        const real = errors.filter(e => !/status of 503/.test(e));
        check(where, 'コンソールに、503 のほかのエラーがない', real.length === 0, real.slice(0, 5));
        if (mode === 'waiting') await F.fallbackProof(page, where);
      } finally {
        release();
        await context.close();
      }
    }
  }

  /* ---------- 何万字のことば：はじめの500文字でさがし、そう言う。アドレスで来ても、すぐに開き、打ちかえられる ---------- */
  {
    const CLIP = 500;
    // 見出しと読み上げに引くのは、はじめの40文字と「…」（lib/search/engine.ts の QUOTE_MAX・quoteText）
    const QUOTE = 40;
    const quote = (t, n = QUOTE) => { const c = [...t.trim()]; return c.length <= n ? c.join('') : c.slice(0, n).join('').trim() + '…'; };
    // 「ことばを減らす」の札は折り返さないので、はじめの16文字と「…」（views/SearchView.tsx の WORD_CHIP_MAX）
    const CHIP = 16;
    const clip = t => [...t.trim()].slice(0, CLIP).join('').trim();
    const NOTE = `ことばが長すぎるため、はじめの${CLIP}文字でさがしました。`;
    // 読み上げは、打ち終わって少し待ってから書く（views/SearchView.tsx の SAY_DELAY）。遅い機械では、読み込み中に書いた文（「…は読み込み中です」）が
    // 読み込んだあとも少し残るので、読み込み中と言わなくなった文を待つ
    const status = page => page.waitForFunction(n => { const t = (document.querySelector('#v-search p.sr[role="status"]') || {}).textContent || ''; return t.includes(n) && !t.includes('読み込み中') && t; }, NOTE, { timeout: 5000 }).then(h => h.jsonValue()).catch(() => '');
    for (const scheme of SCHEMES) {
      const where = `長すぎることば/${scheme}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width: 320, height: 800 }, colorScheme: scheme });
      // 10万字のことばのアドレス（手を加えると画面が固まるリンクになっていたもの）
      const huge = 'あ'.repeat(100000);
      await page.goto(BASE + '#search/' + encodeURIComponent(huge));
      await page.waitForSelector('#v-search #sx-clip');
      await waitLoaded(page);
      check(where, 'アドレスで来た10万字のことば：結果の上に「はじめの500文字でさがしました」', (await page.locator('#v-search #sx-clip').innerText()).trim() === NOTE, await page.locator('#v-search #sx-clip').innerText());
      const head = await page.locator('#v-search #sx-nh').innerText().catch(() => '');
      check(where, '見つからないときの見出しは、はじめの40文字と「…」だけを引く（さがした500文字の全部は箱にだけ）', head === `「${'あ'.repeat(QUOTE)}…」に当たるものは、見つかりませんでした`, head);
      const said = await status(page);
      check(where, '読み上げの文も、はじめの40文字と「…」だけを引き、切ったことを言う', said === `${'あ'.repeat(QUOTE)}…：見つかりませんでした。${NOTE}`, said);
      check(where, '箱には、来たことばがそのまま入っている（何を切ったかが見える）', (await page.inputValue('#sxQ')).length === huge.length, (await page.inputValue('#sxQ')).length);
      const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
      check(where, '320px：横にはみ出さない', m.doc <= m.win, m);
      check(where, '320px：本文の外にはみ出す要素がない', (await outside(page)).length === 0, await outside(page));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `search-clip-320-${scheme}.png`) });
      // 打ちかえれば、ふつうにさがせる（固まっていない）。切ったという1行は消える
      await page.fill('#sxQ', WORD);
      await page.waitForSelector('#v-search .sx-g .sx-rows > li');
      check(where, '打ちかえると、ふつうの結果になり、切ったという1行は消える', (await page.locator('#v-search #sx-clip').count()) === 0, undefined);
      // 貼りつけた長いことば：同じ言葉を並べただけなら、切っても同じ結果。切ったことは言う
      await page.fill('#sxQ', (WORD + ' ').repeat(20000));
      await page.waitForSelector('#v-search #sx-clip');
      const rows = await page.locator('#v-search .sx-g .sx-rows > li').count();
      check(where, '貼りつけた長いことば（「医療 」を2万回）：「医療」の結果と、切ったという1行', rows > 0 && (await page.locator('#v-search #sx-clip').innerText()).trim() === NOTE, rows);
      // 種類で絞って、その種類には無いとき：その1行も、はじめの40文字と「…」だけを引く
      const zeroChips = await page.locator('#v-search .sx-chip.is-zero').count();
      let none = '';
      if (zeroChips) {
        await page.locator('#v-search .sx-chip.is-zero').first().click();
        none = await page.locator('#v-search .sx-none').first().innerText({ timeout: 5000 }).catch(() => '');
      }
      check(where, '絞った種類に無いときの1行も、はじめの40文字と「…」だけを引く', zeroChips > 0 && none.startsWith(`「${quote(clip((WORD + ' ').repeat(20000)))}」は、`) && [...none].length < QUOTE + 40, { zeroChips, none });
      // 絞り込みを外す（絞っている間は、見つからないときのまとめを出さない）
      if (zeroChips) await page.locator('#v-search .sx-chips .sx-chip').first().click();
      await page.waitForFunction(() => !/&k=/.test(location.hash));
      // ことばを減らす札：見せるのは、はじめの16文字と「…」。押すと、そのことばの全部でさがす
      const two = 'あ'.repeat(300) + ' ' + 'い'.repeat(300);
      await page.fill('#sxQ', two);
      await page.waitForSelector('#v-search #sx-nh');
      const chips = await page.locator('#v-search .sx-next .chips a.chip').evaluateAll(as => as.map(a => ({ label: a.textContent, href: decodeURIComponent(a.getAttribute('href')) })));
      const words = clip(two).split(' ');
      check(where, 'ことばを減らす札は、はじめの16文字と「…」。行き先は、そのことばの全部', chips.length === 2 && chips.every((c, i) => c.label === quote(words[i], CHIP) && c.href.endsWith(words[i])), chips.map(c => ({ label: c.label.length, href: c.href.length })));
      const m2 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
      check(where, '320px：長いことばの札があっても、横にはみ出さない', m2.doc <= m2.win, m2);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `search-clip-words-320-${scheme}.png`) });
      check(where, 'コンソールにエラー・警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  {
    const where = '動きを減らす';
    console.log(`\n== ${where} ==`);
    let release;
    const gate = new Promise(r => (release = r));
    const { context, page } = await newPage(browser, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }, async (route, url) => {
      if (url.includes('/data/catalog/')) await gate;
      return route.continue();
    });
    await page.goto(BASE + '#search/' + encodeURIComponent(WORD));
    await page.waitForSelector('#v-search .sx-chip.is-loading');
    const anim = await page.evaluate(() => getComputedStyle(document.querySelector('#v-search .sx-chip.is-loading .sx-cn-wait')).animationName);
    check(where, '読み込み中の印は、動きを減らす設定では動かない', anim === 'none', anim);
    release();
    await waitLoaded(page);
    await context.close();
  }

  /*
   * ---------- 公募の動きの行：同じ公募の制度の、締切より前に済ませる手順の期限（時計を、期限の前の日と次の日に） ----------
   * 同じ公募の人が確かめた制度（lib/callProgram.ts：同じJグランツの補助金のページか、同じ公式・申請のページで、しかも同じ回。
   * 制度の締切が動きの締切と同じ日）に手順の期限があれば、
   * 動きの行は、状態の札「公募中」と締切の日付の1行（「締切 12月15日（火）・あと11日」。lib/updates.ts の callDetail）のあとに、
   * 期限までは「…の発行依頼は…まで（あと…日）」、過ぎたら札の横に「依頼済みの人だけ」の札（components/UpdateBits.tsx の CallChip）。
   * 制度の行も、同じ日に同じことば（制度をさがすと同じ）。期限の前の日は、いちばん狭い幅（320px）でも見る：行の日付・残りの日数・
   * 短いかっこ書き（.up-nw）は、行が折り返しても途中で折れない（1つの四角に収まる）
   */
  {
    const where0 = '公募の動きの行と、制度の手順の期限';
    const programs = await getJson('programs/curated.json');
    const CALL_STEP = { 公募中: 'call', 公募: 'call', 意見募集: 'comment' };
    const callKindOf = u => (u.stage ? CALL_STEP[u.stage.steps[u.stage.index]] || CALL_STEP[u.stage.label] || null : null);
    const jgIdOf = url => (/\/subsidy\/([A-Za-z0-9]+)/.exec(url || '') || [])[1] || null;
    const progOfCall = u => {
      if (callKindOf(u) !== 'call') return null;
      const urls = new Set(u.links.map(l => l.url));
      const ids = new Set(u.links.map(l => jgIdOf(l.url)).filter(Boolean));
      // 同じ回（lib/updates.ts の sameRound：制度の締切が、動きの締切と同じ日）
      return programs.find(p => !!u.deadline && p.deadline === u.deadline && ([p.link, ...(p.sources || [])].some(l => l && ids.has(jgIdOf(l.url))) || (p.link && urls.has(p.link.url)) || (p.apply && urls.has(p.apply.url)))) || null;
    };
    const firstCut = (u, p) => [...(p.cutoffs || [])].sort((a, b) => (a.date < b.date ? -1 : 1)).find(c => c.date < p.deadline && c.date < u.deadline) || null;
    let pick = cases.real(updates.items
      .filter(u => !u.noise && u.deadline)
      .map(u => ({ u, p: progOfCall(u) }))
      .find(({ u, p }) => p && p.status !== 'closed' && p.deadline && firstCut(u, p)));
    // データに無ければ、公募中の実際の動きと手順の期限のある実際の制度を写して作り（cases.cjs の callWithCutoff）、その文脈で見る
    const callC = pick ? null : cases.callWithCutoff({ updates, programs }, dataDay);
    if (callC) pick = { u: callC.item, p: callC.program };
    cases.ran(where0, '公募の動きの行で、手順の期限の前とあと', pick ? pick.u : null, '同じ公募の制度に手順の期限がある、公募中の動きが、データに無い', callC && callC.from);
    check(where0, '同じ公募の制度に手順の期限がある、公募中の動きがある（無ければ作る）', !!pick, dataDay);
    if (pick) {
      const { u, p } = pick;
      const cut0 = firstCut(u, p);
      const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
      const daysUntil = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
      // 文の中の日付は、その回の時計の日から書く（docs/dates.md：同じ年なら「12月31日（木）」、ちがう年なら年から）
      let clockDay = dataDay;
      const md = ymd => forms.dayText(ymd, clockDay);
      const nextText = c => (c.left === 0 ? `${c.what}は、きょう${md(c.date)}まで` : `${c.what}は${md(c.date)}まで（あと${c.left}日）`);
      console.log(`\n${where0}：${u.id}（${u.title}）と ${p.id}、期限 ${cut0.date}（${cut0.what}）`);
      const before = addDays(cut0.date, -1);
      const runs = [
        ...[before, addDays(cut0.date, 1)].flatMap(day => SIZES.map(size => ({ day, size, scheme: size === SIZES[0] ? 'light' : 'dark' }))),
        // 期限の前の日は、行がいちばん長い（「…の発行依頼は12月4日（金）まで（あと1日）」）。いちばん狭い幅でも見る
        { day: before, size: { name: '320', width: 320, height: 800 }, scheme: 'light' }
      ];
      for (const { day, size, scheme } of runs) {
        const where = `${where0} ${day}/${size.name}/${scheme}`;
        console.log(`\n== ${where} ==`);
        clockDay = day;
        const cuts = [...p.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1));
        const nx = cuts.find(c => c.date >= day);
        const next = nx ? { ...nx, left: daysUntil(day, nx.date) } : null;
        const passed = cuts.filter(c => c.date < day).pop() || null;
        const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: scheme }, callC ? cases.serve(BASE, callC.files) : undefined);
        await page.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
        // 制度の名前が動きの題に入っていれば、その名前でさがす（動きの行と制度の行の両方に当たる）
        const both = u.title.includes(p.name);
        await page.goto(BASE + '#search/' + encodeURIComponent(both ? p.name : u.title));
        // 制度の行（受付中の補助金を読み終わってから並ぶ）と動きの行がそろうまで待つ
        await page.waitForSelector(`#v-search a.sx-row[href="#updates/${encodeURIComponent(u.id)}"]`, { timeout: 15000 }).catch(() => {});
        if (both) await page.waitForSelector(`#v-search a.sx-row[href="#find/${encodeURIComponent(p.id)}"]`, { timeout: 15000 }).catch(() => {});
        const rowOf = href =>
          page.evaluate(h => {
            const a = document.querySelector(`#v-search a.sx-row[href="${h}"]`);
            // 行の文の、折らないことば（components/UpdateBits.tsx の KeepDates）と、そのうち2つ以上の四角に割れたもの
            const nws = a ? [...a.querySelectorAll('.sx-c .up-nw')] : [];
            // 状態の札（段階の印 .sg の中の .up-st。公募中・依頼済みの人だけ）
            const chips = a ? [...a.querySelectorAll('.sx-c .sg .up-st')].map(x => x.textContent.trim()) : [];
            return a ? { c: (a.querySelector('.sx-c') || {}).textContent || '', chips, all: a.textContent, nw: nws.map(x => x.textContent), broken: nws.filter(x => x.getClientRects().length !== 1).map(x => x.textContent) } : null;
          }, href);
        const up = await rowOf(`#updates/${encodeURIComponent(u.id)}`);
        // 「公募中（…まで）」の言い方はしない。札のあとの読み上げの一言（「（4段階のうち2段階め）」）は、その言い方ではない
        const dl = forms.deadlineLabel(u.deadline, day);
        const want = passed ? dl : `${dl} ・ ${nextText(next)}`;
        const chips = passed ? ['公募中', '依頼済みの人だけ'] : ['公募中'];
        check(where, `さがす：公募の動きの行は、状態の札「${chips.join('」「')}」と「${want}」（「公募中（…まで）」の言い方はしない）`, !!up && up.chips.join('|') === chips.join('|') && up.c.includes(want) && !/公募中（[^）]*まで）/.test(up.c) && (passed || !up.c.includes('依頼済みの人だけ')), up);
        // 期限まえは「12月15日（火）」「あと11日」「12月4日（金）」「（あと1日）」、過ぎたあとは「12月15日（火）」「あと11日」
        check(where, 'さがす：公募の動きの行の日付・残りの日数・短いかっこ書きは、途中で折れない（「12月 / 4日」「（あと / 1日）」と分けない）', !!up && up.nw.length >= (passed ? 2 : 4) && up.broken.length === 0, up && { nw: up.nw, broken: up.broken });
        const prLabel = passed ? 'さがす：同じ公募の制度の行も「依頼済みの人だけ」（同じ日に同じことば）' : 'さがす：同じ公募の制度の行も、同じ期限まで（「依頼済みの人だけ」とは言わない）';
        // 制度の名前が動きの題に入っていなければ、同じ日の時計のまま、制度の名前でさがし直して制度の行を見る
        if (!both) {
          await page.goto(BASE + '#search/' + encodeURIComponent(p.name));
          await page.waitForSelector(`#v-search a.sx-row[href="#find/${encodeURIComponent(p.id)}"]`, { timeout: 15000 }).catch(() => {});
        }
        const pr = await rowOf(`#find/${encodeURIComponent(p.id)}`);
        check(where, prLabel, !!pr && (passed ? pr.all.includes('依頼済みの人だけ') : pr.all.includes(nextText(next)) && !pr.all.includes('依頼済みの人だけ')), pr);
        await noOverflowSimple(page, where, check);
        check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  }

  /*
   * ---------- 政策の動きの行の段階：データに段階があるときだけ、その呼び名 ----------
   * 段階は、このサイトが「いまこの段階です」と言うこと。収集の規則は、題か説明に段階を言うことばがあるときと、閣議で決めた案件にだけ
   * 段階を付ける（collector/src/classify.ts。前は、分からない制度の発表にも「検討」を付けていた）。
   * 段階の無い制度の発表の行の説明は、発表元だけ（段階の印も、「・」も段階の名前も付けない）。閣議で決めた・了解した制度の案件
   * （説明が「…の閣議で決定されました。」「…の閣議で了解されました。」）の行は、段階の印（components/UpdateBits.tsx の StageMark：
   * ことばの札 .sg-w と段階の位置の点 .sg-d）のことばが、データの段階の呼び名で、決める前の段階（検討・意見募集）は言わない。説明は発表元だけ
   */
  {
    const where0 = '政策の動きの行の段階';
    const bareReal = updates.items.find(u => !u.noise && u.type === 'system' && !u.stage && u.ministry);
    const decidedReal = updates.items.find(u => !u.noise && u.sourceId === 'kakugi' && u.type === 'system' && /^\d+月\d+日の閣議で(決定|了解)されました。/.test(u.summary) && !/^(検討|意見募集)/.test(u.stage ? u.stage.label : ''));
    const early = updates.items.filter(u => !u.noise && u.sourceId === 'kakugi' && u.type === 'system' && /^\d+月\d+日の閣議で(決定|了解)されました。/.test(u.summary) && /^(検討|意見募集)/.test(u.stage ? u.stage.label : ''));
    check(where0, '閣議で決めた制度の案件に、決める前の段階（検討・意見募集）を付けていない（データ）', early.length === 0, early.map(u => `${u.id} ${u.stage.label}`));
    // 閣議で配っただけの資料（説明が「…の閣議で、資料として配布されました。」）は、決めたことではないので段階を言わない。定型の扱いなので「定例の発表も出す」（n=1）で見る
    const handedReal = updates.items.find(u => u.sourceId === 'kakugi' && /^\d+月\d+日の閣議で、資料として配布されました。/.test(u.summary) && u.ministry);
    // データに無い種類は、実際の動きを写して作り（cases.cjs の bareSystem・decidedKakugi・cabinetHandout）、作ったものを足した動きのファイルで答える文脈で見る
    const made = [];
    let upd = updates;
    const build = (real, fn) => {
      if (cases.real(real)) return real;
      const b = fn({ updates: upd });
      upd = b.files['updates/latest.json'];
      made.push(b);
      return b.item;
    };
    const bare = build(bareReal, d => cases.bareSystem(d));
    const decided = build(decidedReal, d => cases.decidedKakugi(d));
    const handed = build(handedReal, d => cases.cabinetHandout(d, dataDay));
    const fromOf = item => (made.find(b => b.item === item) || {}).from;
    cases.ran(where0, 'さがす：段階の無い制度の発表の行', bare, 'データに、段階の無い制度の発表（ふだん外す発表を除く）が無い', fromOf(bare));
    cases.ran(where0, 'さがす：閣議で決めた制度の案件の行', decided, 'データに、閣議で決めた・了解した制度の案件（ふだん外す発表を除く）が無い', fromOf(decided));
    cases.ran(where0, 'さがす：閣議で配った資料の行', handed, 'データに、閣議で配った資料が無い（定型の扱いで、7日で一覧から外れる）', fromOf(handed));
    for (const size of SIZES) {
      const where = `${where0}/${size.name}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height } }, made.length ? cases.serve(BASE, { 'updates/latest.json': upd }) : undefined);
      const contextOf = async (u, routine = false) => {
        await page.goto(BASE + '#search/' + (routine ? new URLSearchParams({ q: u.title, n: '1' }).toString() : encodeURIComponent(u.title)));
        const sel = `#v-search a.sx-row[href="#updates/${encodeURIComponent(u.id)}"]`;
        await page.waitForSelector(sel, { timeout: 15000 }).catch(() => {});
        return page.evaluate(s => {
          const a = document.querySelector(s);
          // 種類の札（.sx-b）、段階の印（.sg のことばの札と点の数）、そのあとの説明（発表元）を分けて読む
          const part = q => ((a.querySelector(q) || {}).textContent || '').trim();
          return a ? { b: part('.sx-c > .sx-b'), sg: a.querySelectorAll('.sx-c .sg').length, w: part('.sx-c .sg .sg-w'), dots: a.querySelectorAll('.sx-c .sg .sg-d i').length, c: part('.sx-c > span:not(.sx-b):not(.sx-st):not(.sg)'), all: a.textContent } : null;
        }, sel);
      };
      if (bare) {
        const row = await contextOf(bare);
        check(where, `さがす：段階の無い制度の発表の行は、発表元だけ（段階の印も無い。${bare.id}）`, !!row && row.b === '制度' && row.sg === 0 && row.c === bare.ministry.trim() && !row.all.includes('段階'), row);
      }
      if (decided) {
        const row = await contextOf(decided);
        // 属する案件がその段階にまだ着いていなければ「…に向けて進行中」（lib/updates.ts の updateStage）。どちらでも、決める前の段階は言わない
        const lbl = decided.stage ? decided.stage.label : '';
        check(where, `さがす：閣議で決めた制度の案件の行は、段階の印のことばがデータの段階の呼び名で、点は段階の数（${decided.id}：${lbl || 'なし'}）`, !!row && !!decided.stage && row.b === '制度' && row.sg === 1 && (row.w === lbl || row.w === `${lbl}に向けて進行中`) && row.dots === decided.stage.steps.length && row.c === decided.ministry.trim(), row);
      }
      if (handed) {
        const row = await contextOf(handed, true);
        check(where, `さがす：閣議で配った資料の行は、発表元だけ（段階の印も無い。${handed.id}）`, !!row && !handed.stage && row.sg === 0 && row.c === handed.ministry.trim() && !/段階|決定/.test(row.all), row);
      }
      await noOverflowSimple(page, where, check);
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /*
   * ---------- 法案の2つの行（政策の動きの行と追える案件の行）：止まった法案の点と、成立の日が記録に無い法案の日付 ----------
   * 法案の題でさがすと、同じ法案の政策の動きの行（#updates/<id>）と追える案件の行（#watch/<id>）が並ぶ。2つの行の段階の印は同じ形
   * （lib/updates.ts の updateStage・matterStage。lib/search/corpora.ts）。320px・1440px、ライト・ダーク。法案は、その日の実データから選ぶ
   * （どれも、同じ id の動きが一覧にある国会の議案）：
   *   ・審議が止まった法案（止まったことを記録した出来事のある法案。撤回・廃案を除き、止まった印 stop のあるものを先に。scripts/browser-check.cjs の
   *     recordedStops と同じ決まり）：2つの行の点が同じ並びで、止まった段階より先の点は .stp（前の点とつなぐ線が無く、輪は着いていない点と同じ、ふつうの輪）
   *   ・いまの段階の日付が記録に無い法案（記録に出来事があるのに、いまの段階に進んだことの記録が無い。閣議で公布を決めたことだけでは、成立した日ではない。
   *     進めている段階も無い）：2つの行の日付は
   *     「最後の記録」といちばん新しい出来事の日で、段階の印に「日付は未記録」（行の日付を、その段階の日と読ませない）
   *   ・成立させた議決の日のある、成立した法案（いまの段階「成立」に出来事のあるもの。成立のあとに閣議で公布を決めた法律を先に）：
   *     日付は呼び名の無い出来事の日（動きの行は動きの日付、案件の行は段階に進んだことの記録のうち、いちばん新しい出来事の日。
   *     閣議で公布を決めた日は、印の「成立」の横に置かない：lib/search/corpora.ts の matterDate）で、2つの行は同じ日。「日付は未記録」も無い
   */
  {
    const where0 = 'さがすの法案の2つの行';
    const STOPPED = /撤回|未了|否決|廃案|本院議了|参議院議了|議決不要/;
    /** docs/derive.md の決まりで、止まった法案なら { label, idx：止まったことを記録した出来事の番号 }（scripts/browser-check.cjs の stopOf と同じ） */
    const stopOf = m => {
      const byNewest = m.events.map((e, idx) => ({ e, idx })).sort((a, b) => (a.e.date < b.e.date ? 1 : a.e.date > b.e.date ? -1 : b.idx - a.idx));
      const label = (m.stop || '').trim();
      if (label) {
        const hit = byNewest.find(({ e }) => STOPPED.test(e.text || ''));
        return { label, idx: hit ? hit.idx : null };
      }
      const top = byNewest[0];
      const hit = top ? STOPPED.exec(top.e.text || '') : null;
      return hit ? { label: hit[0], idx: top.idx } : null;
    };
    const upById = new Map(updates.items.map(u => [u.id, u]));
    const bills = matters.items.filter(m => /^gian:/.test(m.id) && Array.isArray(m.steps) && m.steps.length && Array.isArray(m.events) && upById.has(m.id) && upById.get(m.id).stage);
    const recordedStops = bills.filter(m => {
      const st = stopOf(m);
      return st && st.idx != null && !/撤回|廃案/.test(st.label);
    });
    const stopped = recordedStops.find(m => (m.stop || '').trim()) || recordedStops[0];
    // 止まっておらず、いまの段階より先に出来事の無い（進めている段階の無い）法案
    const standing = m => !stopOf(m) && !m.events.some(e => Number.isInteger(e.at) && e.at > m.cur && e.at < m.steps.length);
    // いまの段階に進んだことの記録：閣議で公布を決めたこと（収集システムが成立の段階に置く）は、成立した日の記録ではない（lib/updates.ts の marksStep）
    const marksStep = e => e.text !== '閣議で公布を決定';
    const undated = bills.find(m => standing(m) && m.events.length > 0 && !m.events.some(e => e.at === m.cur && marksStep(e)));
    const enacted = m => standing(m) && m.steps[m.cur] === '成立' && m.events.some(e => e.at === m.cur && marksStep(e));
    // 閣議で公布を決めた日（成立の段階に置く。成立した日ではない）
    const cabinetOf = m => m.events.filter(e => !marksStep(e)).map(e => e.date);
    const dated = bills.find(m => enacted(m) && cabinetOf(m).length > 0) || bills.find(enacted);
    const lastOf = m => m.events.reduce((top, e) => (e.date > top ? e.date : top), '');
    /** 段階に進んだことの記録のうち、いちばん新しい出来事の日（lib/updates.ts の lastMarked） */
    const lastMarkedOf = m => m.events.filter(marksStep).reduce((top, e) => (e.date > top ? e.date : top), '');
    if (!stopped) skip(where0, '止まった法案の2つの行の点', '実データ（matters.json）に、止まったことを記録した国会の議案で、同じ id の動きが一覧にあるものが無い');
    if (!undated) skip(where0, '成立の日が記録に無い法案の2つの行の日付', '実データに、いまの段階に出来事の無い国会の議案（記録に出来事のあるもの）が無い');
    if (!dated) skip(where0, '成立させた議決の日のある法案の2つの行の日付', '実データに、いまの段階「成立」に出来事のある国会の議案が無い');
    console.log(`\n${where0}：止まった法案 ${stopped ? stopped.id : 'なし'}、成立の日が記録に無い法案 ${undated ? undated.id : 'なし'}、成立の日のある法案 ${dated ? dated.id : 'なし'}`);
    for (const [width, scheme] of [
      [320, 'light'],
      [320, 'dark'],
      [1440, 'light'],
      [1440, 'dark']
    ]) {
      const where = `${where0}/${width}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width, height: 900 }, colorScheme: scheme });
      /** 法案の題でさがした結果の、動きの行と案件の行（点の形・日付の呼び名と日・段階の印に添えたことば）。行が無ければ null */
      const rowsOf = async m => {
        const hrefs = [`#updates/${encodeURIComponent(m.id)}`, `#watch/${encodeURIComponent(m.id)}`];
        await page.goto(BASE + '#search/' + encodeURIComponent(m.title));
        for (const h of hrefs) await page.waitForSelector(`#v-search a.sx-row[href="${h}"]`, { timeout: 15000 }).catch(() => {});
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS, `search-bill-${m.id.replace(/[^\w-]/g, '_')}-${width}-${scheme}.png`) });
        }
        return page.evaluate(
          hs =>
            hs.map(h => {
              const a = document.querySelector(`#v-search a.sx-row[href="${h}"]`);
              if (!a) return null;
              /** 点の形：輪の形・太さ・色と、中の色 */
              const ringOf = el => {
                const cs = getComputedStyle(el);
                return [cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor, cs.backgroundColor].join(' ');
              };
              /** class を外したときの点の形（着いていない段階の、ふつうの輪） */
              const plainOf = el => {
                const was = el.className;
                el.className = '';
                const ring = ringOf(el);
                el.className = was;
                return ring;
              };
              const t = a.querySelector('.sx-date');
              return {
                dots: [...a.querySelectorAll('.sx-c .sg .sg-d i')].map(i => ({ cls: i.className, line: getComputedStyle(i, '::before').display, ring: ringOf(i), plain: plainOf(i) })),
                label: t ? ((t.querySelector('small') || {}).textContent || '') : null,
                date: t ? t.getAttribute('datetime') : null,
                note: (a.querySelector('.sx-c .sg .sg-u') || {}).textContent || ''
              };
            }),
          hrefs
        );
      };
      if (stopped) {
        const [up, row] = await rowsOf(stopped);
        const at = Math.min(stopped.steps.length - 1, Math.max(0, stopped.cur));
        const later = row ? row.dots.slice(at + 1) : [];
        check(
          where,
          `止まった法案の追える案件の行（#watch/${stopped.id}）：止まった段階（${stopped.steps[at]}）の点がいまの点で、その先の点（${stopped.steps.slice(at + 1).join('・') || 'なし'}）は止まった形（.stp：前の点とつなぐ線が無く、輪は着いていない点と同じ）`,
          !!row && row.dots.length === stopped.steps.length && row.dots[at].cls === 'cur' && later.every(d => d.cls === 'stp' && d.line === 'none' && d.ring === d.plain),
          row && row.dots
        );
        check(
          where,
          `止まった法案の2つの行（#updates/${stopped.id} と #watch/${stopped.id}）：点の並びと形が同じ（政策の動きの行と追える案件の行で、同じ止まった形）`,
          !!up && !!row && JSON.stringify(up.dots) === JSON.stringify(row.dots),
          { up: up && up.dots.map(d => `${d.cls}:${d.line}`), row: row && row.dots.map(d => `${d.cls}:${d.line}`) }
        );
      }
      if (undated) {
        const last = lastOf(undated);
        const rows = await rowsOf(undated);
        ['政策の動きの行', '追える案件の行'].forEach((name, i) => {
          const r = rows[i];
          check(
            where,
            `成立の日が記録に無い法案の${name}（${undated.id}。いまの段階「${undated.steps[undated.cur]}」）：日付は「最後の記録 ${last}」で、段階の印に「日付は未記録」`,
            !!r && r.label === '最後の記録' && r.date === last && r.note === '日付は未記録',
            r && { label: r.label, date: r.date, note: r.note }
          );
        });
      }
      if (dated) {
        const [up, row] = await rowsOf(dated);
        const item = upById.get(dated.id);
        const day = lastMarkedOf(dated);
        const cabinet = cabinetOf(dated);
        check(
          where,
          `成立させた議決の日のある法案の2つの行（${dated.id}）：日付は呼び名の無い出来事の日（動き ${item.date}・案件 ${day}）で、「日付は未記録」は無い`,
          !!up && !!row && up.label === '' && row.label === '' && up.date === item.date && row.date === day && up.note === '' && row.note === '',
          { up: up && { label: up.label, date: up.date, note: up.note }, row: row && { label: row.label, date: row.date, note: row.note } }
        );
        if (cabinet.length)
          check(
            where,
            `成立のあとに閣議で公布を決めた法律の2つの行（${dated.id}。閣議 ${cabinet.join('・')}）：どちらも成立の日 ${day} で同じ日。案件の行の「成立」の横に、閣議の日を置かない`,
            !!up && !!row && up.date === row.date && row.date === day && !cabinet.includes(row.date),
            { up: up && up.date, row: row && row.date }
          );
      }
      await noOverflowSimple(page, where, check);
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /*
   * ---------- 同じ件の2つの知らせ（別の情報源が出した同じ件の動き）：政策の動きの行の状態と締切 ----------
   * 収集システムは、同じ件を知らせる2つの動き（e-Gov の意見募集と府省の報道資料、Jグランツの公募と府省のページ）に、たがいの一次情報のリンクを、
   * 名前の終わりの印「（同じ件の知らせ）」を付けて加える（collector/src/store.ts の linkTwins）。締切を記録しているのが片方だけでも、
   * 2つの行は、政策の動きのカードと同じく、同じ状態の札と同じ締切の1行（lib/updates.ts の twinSeen）。320px・1440px、ライト・ダーク。時計はデータの日。
   * 組は、その日の実データから選ぶ（受付の段階で、片方だけが締切を記録しているもの）。無ければ、締切のある実際の動きを写して、
   * 締切の無い片方と組にした2つの動きを作り（syn:）、その2つを足した動きのファイルで答える文脈で見る
   */
  {
    const where0 = 'さがすの同じ件の2つの知らせ';
    const TWIN_MARK = '（同じ件の知らせ）';
    const CALL = new Set(['公募中', '公募', '意見募集']);
    const callStep = u => !!u.stage && CALL.has(u.stage.steps[u.stage.index]);
    const firstUrl = new Map();
    for (const u of updates.items) if (u.links && u.links[0] && !firstUrl.has(u.links[0].url)) firstUrl.set(u.links[0].url, u);
    /** 印のリンクの行き先が、一覧のほかの動きの最初のリンクなら、その動き（lib/updates.ts の twinOf と同じ読み方） */
    const twinOfItem = u => {
      for (const l of u.links || []) {
        if (!l.name.endsWith(TWIN_MARK)) continue;
        const t = firstUrl.get(l.url);
        if (t && t.id !== u.id) return t;
      }
      return null;
    };
    const realPair = cases.real(
      updates.items
        .filter(u => !u.noise && callStep(u) && !u.deadline)
        .map(u => [u, twinOfItem(u)])
        .find(([u, t]) => t && !t.noise && callStep(t) && t.deadline && t.stage.steps[t.stage.index] === u.stage.steps[u.stage.index]) || null
    );
    let pair = realPair;
    let files;
    if (!pair) {
      // 締切のある、受付の段階の実際の動きを写して、締切のある片方（e-Gov などの記録）と、締切の無い片方（府省のページ）を作る
      const src = updates.items.find(u => !u.noise && callStep(u) && u.deadline && u.links.some(l => l.url.startsWith('https://')));
      const mk = (tag, url, other) => {
        const item = JSON.parse(JSON.stringify(src));
        Object.assign(item, { id: `${cases.SYN}twin-${tag}:${src.id}`, title: cases.MARK + src.title, links: [{ name: tag === 'a' ? '公表の一覧' : '府省のページ', url }, { name: (tag === 'a' ? '府省のページ' : '公表の一覧') + TWIN_MARK, url: other }] });
        return item;
      };
      // 2つの最初のリンクは、もとの動きの一次情報のページに、別々の印（#…）を付けたもの（もとの動きとも、たがいとも別の行き先として引ける）
      const page0 = src.links.find(l => l.url.startsWith('https://')).url.replace(/#.*$/, '');
      const A = `${page0}#syn-twin-a`;
      const B = `${page0}#syn-twin-b`;
      const a = mk('a', A, B);
      const b = mk('b', B, A);
      delete b.deadline;
      pair = [b, a];
      files = { 'updates/latest.json': { ...updates, items: [...updates.items, a, b] } };
      cases.ran(where0, '同じ件の2つの知らせの行', b, 'データに、受付の段階で片方だけが締切を記録している、同じ件の2つの知らせが無い', src.id);
    } else cases.ran(where0, '同じ件の2つの知らせの行', pair[0]);
    const [bare, rec] = pair;
    console.log(`\n${where0}：締切の無い知らせ ${bare.id}、締切を記録している知らせ ${rec.id}（締切 ${rec.deadline}）`);
    for (const [width, scheme] of [
      [320, 'light'],
      [320, 'dark'],
      [1440, 'light'],
      [1440, 'dark']
    ]) {
      const where = `${where0}/${width}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage(browser, { viewport: { width, height: 900 }, colorScheme: scheme }, files ? cases.serve(BASE, files) : undefined);
      await page.clock.setFixedTime(new Date(`${dataDay}T03:00:00Z`));
      /** 動きの題でさがした結果の、その動きの行：状態の札・段階のことば・発表元のあとの1行（締切の日付）。無ければ null */
      const rowOf = async u => {
        const href = `#updates/${encodeURIComponent(u.id)}`;
        await page.goto(BASE + '#search/' + encodeURIComponent(u.title));
        await page.waitForSelector(`#v-search a.sx-row[href="${href}"]`, { timeout: 15000 }).catch(() => {});
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS, `search-twin-${u.id.replace(/[^\w-]/g, '_')}-${width}-${scheme}.png`) });
        }
        return page.evaluate(
          ([h, ministry]) => {
            const a = document.querySelector(`#v-search a.sx-row[href="${h}"]`);
            if (!a) return null;
            const chip = a.querySelector('.sx-c .sg .up-st');
            const word = a.querySelector('.sx-c .sg .sg-w');
            const line = ((a.querySelector('.sx-c > span:last-child') || {}).textContent || '').replace(/\s+/g, ' ').trim();
            return { chip: chip ? chip.textContent : null, word: word ? word.textContent : null, tail: line.startsWith(ministry) ? line.slice(ministry.length) : line };
          },
          [href, u.ministry || '']
        );
      };
      const b = await rowOf(bare);
      const r = await rowOf(rec);
      check(
        where,
        `締切を記録していない知らせの行（${bare.id}）に、同じ件の知らせ（${rec.id}）と同じ状態の札と、同じ締切の1行`,
        !!b && !!r && !!r.chip && b.chip === r.chip && /締切|締め切られました/.test(r.tail) && b.tail === r.tail,
        { bare: b, rec: r }
      );
      await noOverflowSimple(page, where, check);
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  await browser.close();
  F.report();
  cases.report();

  console.log('\n---- まとめ ----');
  for (const s of summary) console.log(`${s.where}: コンソールのエラー・警告 ${s.errors} 件`);
  for (const m of metrics) console.log(`${m.where}：「${WORD}」の結果、はじめの1画面の文字 ${m.all}字（うち説明の文 ${m.running}字）、ページの長さ ${m.height}px = 画面 ${m.viewports} 枚分`);
  if (skipped.length) {
    console.log(`\n！！ データが足りずに見られなかった確かめ ${skipped.length} 件（失敗には数えない）：`);
    for (const s of skipped) console.log('  - ' + s);
  }
  console.log(`確認 ${checks} 件、うち失敗 ${failures.length} 件${skipped.length ? `、見られなかった確かめ ${skipped.length} 件` : ''}`);
  if (failures.length) {
    for (const f of failures) console.log('  - ' + f);
    process.exitCode = 1;
  }
}

async function noOverflowSimple(page, where, chk) {
  const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
  chk(where, '横にはみ出さない', m.doc <= m.win, m);
}

run().catch(e => {
  console.error(e);
  process.exit(1);
});

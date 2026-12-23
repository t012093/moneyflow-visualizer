/**
 * 「お金の流れ」（#flow）を、ビルドしたものを実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方（scripts/browser-check.cjs と同じ）：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/browser-check-flow.cjs
 * Playwright はこのパッケージの依存には入れていない（NODE_PATH で、別に入れた node_modules を指す）。
 * 環境変数： YUKUE_URL（既定 http://127.0.0.1:4173/）、YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）
 *
 * 見るところ：幅 320・390・600・760・919・920・1180・1440px、ライトとダークで、
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める）。ページが横にはみ出さず、要素が本文の外にはみ出さない。
 *     図の文字が図の外に切れず、1行の文字（金額など）が枠の中で切れない
 *   ・全体の図（#flow）：財源・一般会計・分野の3列。アドレスはえらんでいる分野
 *   ・内訳のある分野は、どれも #flow/内訳 のアドレスで直接開ける：2段（分野と内訳）、内訳の名前を省かない、
 *     えらんだ内訳が画面に入る、アドレスがそのまま、説明の見出しと出典のリンク
 *   ・事業の一覧：主要経費のある内訳には出す。どの内訳も同じ主要経費の分野（防衛）は、分野の説明に1回だけ出し、
 *     内訳からは分野へ案内する。主要経費の無いもの（国債費・地方交付税など）には何も出さない
 *   ・表：1行に1項目、どの行にも出典のリンクと大きさの横棒。表の枠が狭いときは、1行を名前と数字の2段にする（横スクロールなし）。
 *   ・前年度の当初予算からの増減：説明の欄と表の列に、データの正確な金額（exact）の差だけを出す（推移の丸めた数からは出さない）。
 *     符号と矢印の向きで増減が分かり（色にたよらない）、比べる相手（前年度の当初予算）の名前を出す。出典に前年度との比較の場所。
 *     表の見出しの2行目（「（当初予算どうし）」）は、どの分野の内訳の表でも1行（760・1024・1440px ほか）。見出しを隠す狭い枠では、
 *     行のラベルが「前年度の当初予算から」
 *   ・押すところ：図のどの柱とラベルを押しても、その項目に当たる。内訳のラベルは自分の柱の真横（電話の幅 320〜430px、指で押す画面も）。
 *     電話の幅では、どの分野の内訳の図も横にスクロールせず、内訳の名前が省かれずに図の中に入る（長い名前は2行に折り返す）。
 *     指で押す画面では、内訳の押すところ・階層・たたんだ説明・表の行などが44px以上
 *   ・事業の一覧：数と一覧が先、断り書きは1行、説明はたたむ、最後に出典。財源の出典はその数字が載っている資料だけ。推移の図は縦軸0から
 *   ・図の入れかえ：「内訳を見る」・分野の柱・「分野の事業を見る」のあと、図の上端とえらんだ項目（または一覧の見出し）が見え、
 *     フォーカスがそこへ移る。「戻る」でひとつ前の図に戻る。下のほうの小さい内訳に直接来ても、えらんだ柱が見える
 *   ・金額：図のラベル・説明の欄の大きな金額・表の金額の列が、公表の正確な金額（exact.oku）を億円に四捨五入したもの（1兆円からは兆円の小数1桁）。
 *     0.01兆円に丸めた v からは出さない（雇用・労災は 500億円 ではなく 456億円）
 *   ・「サンプル」ということばを出さない
 *   ・予算のいまの段階の線の日付（「2025.12.26」「〜2026.04」：docs/dates.md の短い形）は、320〜1440px のどの幅でも1行で、
 *     となりの日付と重ならず、画面の横にはみ出さない
 *   ・関連する動きの行の段階の印：政策の動きの行と同じ印とことば（審議が止まった法案の動きは、止まったことを記録した出来事の文「衆議院で否決」）
 * そのほか：事業のデータが無いとき・読み込めないとき（もう一度読み込む）、動きを減らす設定（直接のアドレスや「内訳を見る」でもすぐに動く。
 *          ここだけは書体を届かせずに測る）、
 *          390px での最初の画面の文字数と、ページの高さ（画面いくつ分か）を表に出す。
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。代わりの書体（書体のスタイルシートを空で答える）でも、
 * 320px と 1440px で、はみ出しをもう一度見回す。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const faces = require('./lib/faces.cjs');
// 日付と年度の書き方の決まり（docs/dates.md）を、画面の関数とは別に書いたもの
const forms = require('./date-forms.cjs');

const BASE = process.env.YUKUE_URL || 'http://127.0.0.1:4173/';
const SHOTS = process.env.YUKUE_SHOTS || '';
const WIDTHS = [320, 390, 600, 760, 919, 920, 1180, 1440];
/** すべての分野を直接のアドレスで開いて確かめる幅（ほかの幅は、全体・内訳ひとつ・表で、はみ出しだけを見る） */
const FULL = [390, 1440];
const SCHEMES = ['light', 'dark'];

const failures = [];
const report = [];
let checks = 0;
function check(where, label, ok, detail) {
  checks++;
  if (!ok) {
    failures.push(`[${where}] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
    console.log(`  NG  ${label}`, detail !== undefined ? detail : '');
  }
}

async function getJson(file) {
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

async function newPage(browser, opts, routeFn) {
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
    if (m.type() === 'error' && blocked.has(url)) return;
    // 事業のデータを、わざと読めなくしたとき（下の「そのほか」）の失敗は数えない
    if (m.type() === 'error' && /data\/rs\/index\.json/.test(url + m.text())) return;
    errors.push(`${m.type()}: ${m.text()} ${url}`);
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  return { context, page, errors };
}

/** 読み込み直して、そのアドレスで開く（ハッシュだけが変わる移動では、読み込み直さないため） */
async function arrive(page, hash) {
  await page.goto('about:blank');
  await page.goto(BASE + '#' + hash);
  await page.waitForSelector('#v-flow svg.fl g.nd');
  await page.waitForTimeout(250);
}

/** はみ出し：ページの横幅、本文の外、図の文字が図の外、1行の文字が枠の中で切れる */
const layoutProblems = page =>
  page.evaluate(() => {
    const out = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth) out.push(`page ${doc.scrollWidth}/${innerWidth}`);
    const main = document.querySelector('#main').getBoundingClientRect();
    const scrollers = [...document.querySelectorAll('#v-flow .flow-scroll')];
    const inScroller = el => scrollers.some(s => s.contains(el) && s.scrollWidth > s.clientWidth + 1);
    // 読み上げだけのもの（1px の枠に入れて見えなくしたもの。狭い表の見出しの行も）は見ない
    const hidden = el => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const r = e.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) return true;
      }
      return false;
    };
    for (const el of document.querySelectorAll('#v-flow *')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || inScroller(el) || hidden(el)) continue;
      if (r.right > main.right + 1 || r.left < main.left - 1) out.push(`outside ${el.tagName.toLowerCase()}.${el.getAttribute('class') || ''} ${Math.round(r.left)}-${Math.round(r.right)}`);
      if (out.length > 5) return out;
    }
    for (const svg of document.querySelectorAll('#v-flow svg.fl')) {
      const b = svg.getBoundingClientRect();
      for (const t of svg.querySelectorAll('text')) {
        const r = t.getBoundingClientRect();
        if (!r.width) continue;
        if (r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) out.push(`svg text 「${t.textContent.slice(0, 16)}」 ${Math.round(r.left)}-${Math.round(r.right)} / ${Math.round(b.left)}-${Math.round(b.right)}`);
      }
    }
    // 折り返さない文字（金額・割合・ボタン）が、自分の枠の中で切れていない
    for (const el of document.querySelectorAll('#v-flow *')) {
      const cs = getComputedStyle(el);
      if (cs.whiteSpace !== 'nowrap' || !el.textContent.trim() || el.closest('svg') || inScroller(el) || hidden(el)) continue;
      if (cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.push(`clipped ${el.tagName.toLowerCase()}.${el.getAttribute('class') || ''} 「${el.textContent.trim().slice(0, 16)}」`);
      const p = el.parentElement.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.width && p.width && (r.right > p.right + 1 || r.left < p.left - 1) && getComputedStyle(el.parentElement).overflowX !== 'visible') out.push(`cut ${el.tagName.toLowerCase()}.${el.getAttribute('class') || ''} 「${el.textContent.trim().slice(0, 16)}」`);
      if (out.length > 5) break;
    }
    return out.slice(0, 6);
  });

/**
 * 押すところ：図のどの柱（上端・真ん中・下端）を押しても、ラベルの真ん中を押しても、その項目に当たる（となりの項目の押すところが
 * かぶらない）。内訳の図では、内訳のラベルが自分の柱の真横にある（ラベルの縦の真ん中が柱の中。細い柱なら柱の真ん中から ±8px）。
 * 返すのは、ずれた項目と、内訳（分野の柱のほか）の押すところのいちばん低い高さ
 */
const targetProblems = page =>
  page.evaluate(() => {
    const out = [];
    const gs = [...document.querySelectorAll('#v-flow svg.fl g.nd')];
    const isRoot = !document.querySelector('#v-flow .crumb button');
    const nameOf = el => {
      const g = el && el.closest('g.nd');
      return g ? g.getAttribute('aria-label').split(' ')[0] : 'none';
    };
    let minHit = Infinity;
    for (const g of gs) {
      const name = nameOf(g);
      const bar = g.querySelector('rect.bar');
      bar.scrollIntoView({ block: 'center' });
      const r = bar.getBoundingClientRect();
      for (const y of [r.top + 0.6, r.top + r.height / 2, r.bottom - 0.6]) {
        const hit = nameOf(document.elementFromPoint(r.left + r.width / 2, y));
        if (hit !== name) out.push(`柱 ${name} → ${hit}`);
      }
      const lab = g.querySelector('text.lab');
      if (lab) {
        const lr = lab.getBoundingClientRect();
        const hit = nameOf(document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2));
        if (hit !== name) out.push(`ラベル ${name} → ${hit}`);
        if (!isRoot && g !== gs[0]) {
          const c = lr.top + lr.height / 2;
          const mid = r.top + r.height / 2;
          if (c < Math.min(r.top, mid - 8) || c > Math.max(r.bottom, mid + 8)) out.push(`ラベルが柱の横にない ${name} ${Math.round(c)} / ${Math.round(r.top)}-${Math.round(r.bottom)}`);
          if (lr.left < r.right - 1 || lr.left - r.right > 20) out.push(`ラベルが柱から離れる ${name} ${Math.round(lr.left - r.right)}px`);
        }
      }
      if (!isRoot && g !== gs[0]) minHit = Math.min(minHit, g.querySelector('rect.hit').getBoundingClientRect().height);
    }
    window.scrollTo(0, 0);
    return { out: out.slice(0, 6), minHit: Math.round(minHit * 10) / 10 };
  });

/**
 * 指で押す範囲の高さ（レビューの見方と同じ）：項目（g.nd）のまとまりの真ん中から上と下へ 1px ずつ、elementFromPoint がその項目に
 * 当たるところをたどる（上下それぞれ 40px まで）。真ん中がほかの項目におおわれていれば 0
 */
const nodeHits = page =>
  page.evaluate(() => {
    const out = [];
    for (const g of document.querySelectorAll('#v-flow svg.fl g.nd')) {
      g.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = g.getBoundingClientRect();
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      const mine = (x, y) => {
        const e = x < 0 || y < 0 || x >= innerWidth || y >= innerHeight ? null : document.elementFromPoint(x, y);
        return !!e && e.closest('g.nd') === g;
      };
      let u = 0;
      let d = 0;
      if (mine(cx, cy)) {
        while (u < 40 && mine(cx, cy - u - 1)) u++;
        while (d < 40 && mine(cx, cy + d + 1)) d++;
      }
      out.push({ label: g.getAttribute('aria-label'), h: mine(cx, cy) ? u + d + 1 : 0 });
    }
    window.scrollTo(0, 0);
    return out;
  });

/**
 * 全体の図の項目の、押せる範囲（rect.hit）と、描いたもの（柱と、ラベルの字の箱）の上端と下端（図の座標）。列（柱の x）ごとに、上から
 */
const nodeFrames = page =>
  page.evaluate(() => {
    const cols = new Map();
    for (const g of document.querySelectorAll('#v-flow svg.fl g.nd')) {
      const hit = g.querySelector('rect.hit');
      const bar = g.querySelector('rect.bar');
      const lab = g.querySelector('text.lab');
      const at = (e, k) => Number(e.getAttribute(k));
      let top = at(bar, 'y');
      let bottom = top + at(bar, 'height');
      if (lab) {
        const b = lab.getBBox();
        top = Math.min(top, b.y);
        bottom = Math.max(bottom, b.y + b.height);
      }
      const x = bar.getAttribute('x');
      if (!cols.has(x)) cols.set(x, []);
      cols.get(x).push({ name: (g.getAttribute('aria-label') || '').split(' ')[0], hit: [at(hit, 'y'), at(hit, 'y') + at(hit, 'height')], drawn: [top, bottom] });
    }
    return [...cols.values()].map(c => c.sort((a, b) => a.hit[0] - b.hit[0]));
  });

/** えらんだあとの画面：アドレス、全体の図か、えらんだ項目の名前（図の下）と説明の見出し */
const pickedState = page =>
  page.evaluate(() => ({
    hash: location.hash,
    whole: !document.querySelector('#v-flow .crumb button'),
    sel: document.querySelector('#v-flow .sel-bar b')?.textContent ?? '',
    head: document.querySelector('#v-flow .detail .d-h1')?.textContent ?? ''
  }));

/** 見えている帯（上のナビの下から、下のタブの上まで） */
const viewBand = page =>
  page.evaluate(() => {
    const top = document.querySelector('.hdr')?.getBoundingClientRect().bottom ?? 0;
    const tab = document.querySelector('.tabbar');
    const bottom = tab && getComputedStyle(tab).display !== 'none' ? tab.getBoundingClientRect().top : innerHeight;
    return { top: Math.round(top), bottom: Math.round(bottom) };
  });

/** 要素の上端と下端（画面の上からの px） */
const bandOf = (page, sel) =>
  page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
  }, sel);

/** なめらかに動くのが止まるまで待つ */
async function settle(page) {
  let y = -1;
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(100);
    const now = await page.evaluate(() => scrollY);
    if (now === y) return;
    y = now;
  }
}

/** フォーカスのある要素（クラス名つき） */
const focused = page =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el ? `${el.tagName.toLowerCase()}.${el.getAttribute('class') || ''}` : 'none';
  });

/** 説明の欄に出ている事業の一覧の形：pjc（一覧）／ to-group（分野へ案内）／ none */
const projectsShown = page =>
  page.evaluate(() => {
    const d = document.querySelector('#v-flow .detail');
    if (d.querySelector('.pjc')) return 'pjc';
    if (d.querySelector('.fv-pj .btn')) return 'to-group';
    return d.querySelector('.fv-pj') ? 'other' : 'none';
  });

async function run() {
  const budget = await getJson('budget/current.json');
  const fy = budget.fy;
  const sourceById = new Map(budget.sources.map(s => [s.id, s]));
  const groups = budget.use.filter(u => u.drill && u.drill.items.length);
  const sameCats = u => {
    const items = u.drill ? u.drill.items : [];
    const keys = items.map(i => (i.cats || []).join('|'));
    return items.length > 0 && keys[0] !== '' && keys.every(k => k === keys[0]);
  };
  const largest = u => u.drill.items.reduce((a, b) => (b.v > a.v ? b : a));
  /** 金額の、画面に出るはずの書き方：公表の正確な金額（億円）を億円に四捨五入。1兆円からは兆円の小数1桁 */
  const official = node => {
    const r = Math.round(node.exact.oku);
    return r >= 1e4 ? (Math.round(r / 1000) / 10).toFixed(1) + '兆円' : r.toLocaleString('ja-JP') + '億円';
  };
  /** 図の柱の順ごとの、ラベルの金額（「兆」は「兆円」にそろえる。ラベルの無い柱は空） */
  const labelAmounts = page =>
    page.locator('#v-flow svg.fl g.nd').evaluateAll(gs => gs.map(g => (g.querySelector('text.lab .lv')?.textContent ?? '').replace(/兆$/, '兆円')));
  const bigAmount = page => page.locator('#v-flow .detail .fv-amt').first().evaluate(el => el.textContent.replace(/\s+/g, ''));
  // 前年度の当初予算からの増減の、画面に出るはずの書き方（データの exact から。千円の整数で引き、億円に四捨五入）
  const changeWant = node => {
    const e = node.exact;
    if (!e) return null;
    const sen = Math.round(e.oku * 1e5) - Math.round(e.okuPrev * 1e5);
    if (sen === 0) return '増減なし';
    const sign = sen > 0 ? '+' : '−';
    const oku = Math.round(Math.abs(sen) / 1e5);
    const cho = Math.floor(oku / 10000);
    const rest = oku % 10000;
    const amount = !oku ? '1億円未満' : cho ? `${cho.toLocaleString('ja-JP')}兆${rest ? rest.toLocaleString('ja-JP') + '億' : ''}円` : `${rest.toLocaleString('ja-JP')}億円`;
    const r = (Math.abs(sen) / Math.round(e.okuPrev * 1e5)) * 100;
    return `${sign}${amount}（${r < 0.05 ? '0.1%未満' : sign + r.toFixed(1) + '%'}）`;
  };
  /** 説明の欄の増減の行：比べる相手の名前・矢印・符号つきの金額と率。出典に前年度との比較の場所 */
  const changeShown = page =>
    page.evaluate(() => {
      const p = document.querySelector('#v-flow .detail .fv-chg');
      if (!p) return null;
      const v = p.querySelector('.fv-chg-v');
      const vis = [...v.childNodes].filter(n => !(n.nodeType === 1 && n.classList.contains('sr'))).map(n => n.textContent).join('');
      return {
        base: p.querySelector('.fv-chg-l')?.textContent ?? '',
        text: vis,
        arrow: !!v.querySelector('svg'),
        down: v.classList.contains('fv-down'),
        sr: v.querySelector('.sr')?.textContent ?? '',
        where: [...document.querySelectorAll('#v-flow .detail .fv-where')].some(w => w.textContent.startsWith('前年度との比較：'))
      };
    });
  const changeOk = (got, want) =>
    !!got && got.base === '前年度の当初予算から' && got.text === want && got.arrow && got.down === want.startsWith('−') && got.sr === (want.startsWith('−') ? '減' : '増') && got.where;
  const rootNodes = budget.src.length + 1 + budget.use.length;
  /**
   * 表の増減の列の、比べる相手の書き方。表の行のときは、見出しの小さい2行目（「（当初予算どうし）」など）がことばの途中で
   * 折り返さず1行。見出しを隠す狭い枠（2段の行）では、どの行のラベルも「前年度の当初予算から」（説明の欄と同じことば）
   */
  const checkChangeLabels = async (page, where, what, display) => {
    const got = await page.evaluate(() => {
      const subs = [...document.querySelectorAll('#v-flow .fv-tbl thead .fv-th-s')].map(s => {
        const r = document.createRange();
        r.selectNodeContents(s);
        return { t: s.textContent, lines: new Set([...r.getClientRects()].map(x => Math.round(x.top))).size };
      });
      const labels = [...document.querySelectorAll('#v-flow .fv-tbl td.fv-dc')].map(td => getComputedStyle(td, '::before').content);
      return { subs, labels };
    });
    if (display === 'table-row') check(where, `${what}：見出しの2行目（比べる相手）は1行`, got.subs.length > 0 && got.subs.every(x => x.lines === 1), got.subs);
    else check(where, `${what}：狭い枠の行のラベルに、比べる相手（前年度の当初予算から）`, got.labels.length > 0 && got.labels.every(l => l === '"前年度の当初予算から"'), [...new Set(got.labels)]);
  };
  const browser = await chromium.launch();
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）
  const F = await faces.prepare(browser, { bases: [BASE], check });

  for (const scheme of SCHEMES) {
    for (const width of WIDTHS) {
      const where = `${width}/${scheme}`;
      console.log(`== ${where} ==`);
      const height = width <= 600 ? 844 : 900;
      const { context, page, errors } = await newPage(browser, { viewport: { width, height }, colorScheme: scheme });
      const shot = async name => {
        if (!SHOTS || ![390, 1440].includes(width)) return;
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `flow-${width}-${scheme}-${name}.png`), fullPage: true });
      };

      // 全体の図
      await arrive(page, 'flow');
      await page.waitForFunction(id => location.hash === '#flow/' + id, budget.use[0].id);
      check(where, '全体の図：財源・一般会計・分野', (await page.locator('#v-flow svg.fl g.nd').count()) === rootNodes);
      check(where, '「サンプル」ということばを出さない', !/サンプル|sample/i.test(await page.locator('#v-flow').innerText()));
      check(where, 'はみ出さない：全体の図', (await layoutProblems(page)).length === 0, await layoutProblems(page));
      check(where, '図の名前は短く（読み上げ）', (await page.locator('#v-flow .flow-card').getAttribute('aria-label')) === `${fy.label}一般会計の財源と使いみちの図`, await page.locator('#v-flow .flow-card').getAttribute('aria-label'));
      check(where, '全体の図：えらんでいる項目を伝える（aria-pressed）', (await page.locator('#v-flow svg.fl g.nd[aria-pressed="true"]').count()) === 1 && (await page.locator('#v-flow svg.fl g.nd:not([aria-pressed])').count()) === 0);
      {
        const tp = await targetProblems(page);
        check(where, '押すところ：全体の図のどの柱とラベルも、その項目に当たる', tp.out.length === 0, tp.out);
      }
      if (width === 390) {
        // 最初の画面に見える、地の文の文字数と、ページの高さ（画面いくつ分か）
        const m = await page.evaluate(() => {
          window.scrollTo(0, 0);
          const vh = innerHeight;
          let chars = 0;
          const walker = document.createTreeWalker(document.querySelector('#main'), NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const el = n.parentElement;
            if (!el || el.closest('svg, button, .seg, nav, .sr, [aria-hidden="true"], summary')) continue;
            const t = n.textContent.replace(/\s+/g, '');
            if (!t) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            const r = range.getBoundingClientRect();
            if (r.height && r.top < vh && r.bottom > 0 && getComputedStyle(el).visibility !== 'hidden') chars += t.length;
          }
          return { chars, pages: document.documentElement.scrollHeight / vh };
        });
        report.push(`${where} 全体の図：最初の画面の地の文 ${m.chars} 文字、ページの高さ 画面 ${m.pages.toFixed(1)} 個分`);
      }
      await shot('whole');

      // 内訳：すべての分野（広い幅と電話の幅）か、いちばん上の分野（ほかの幅）
      for (const u of FULL.includes(width) ? groups : groups.slice(0, 1)) {
        const it = largest(u);
        await arrive(page, 'flow/' + it.id);
        const w2 = `${where} ${u.id}`;
        check(w2, '直接のアドレス：内訳の図（分野と内訳の2段）', (await page.locator('#v-flow svg.fl g.nd').count()) === 1 + u.drill.items.length);
        check(w2, '直接のアドレス：階層に分野の名前', (await page.locator('#v-flow .crumb .cur').innerText()).trim() === u.name);
        check(w2, '直接のアドレス：アドレスはそのまま', (await page.evaluate(() => location.hash)) === '#flow/' + it.id, await page.evaluate(() => location.hash));
        check(w2, '直接のアドレス：説明はその内訳', (await page.locator('#v-flow .detail .d-h1').innerText()).startsWith(it.name));
        const names = await page.locator('#v-flow g.nd text.lab .ln').evaluateAll(els => els.map(e => e.textContent));
        const itemNames = names.length === u.drill.items.length + 1 ? names.slice(1) : names;
        check(w2, '内訳の名前を省かない', itemNames.join('|') === u.drill.items.map(i => i.name).join('|'), itemNames);
        // えらんだ内訳が画面に入っている（電話の幅では、図は見出しの下にある）
        const seen = await page.evaluate(() => {
          const g = document.querySelector('#v-flow g.nd.sel');
          if (!g) return null;
          const r = g.getBoundingClientRect();
          const top = document.querySelector('.hdr')?.getBoundingClientRect().bottom ?? 0;
          return { top: Math.round(r.top), bottom: Math.round(r.bottom), from: Math.round(top), to: innerHeight };
        });
        check(w2, '直接のアドレス：えらんだ内訳が画面に入る', !!seen && seen.top >= seen.from - 2 && seen.top < seen.to, seen);
        // 下のタブにも隠れず、下に切れない
        const band = await viewBand(page);
        check(w2, '直接のアドレス：えらんだ内訳が下に切れない', !!seen && seen.bottom <= band.bottom + 1, { seen, band });
        check(w2, '図の名前は短く（読み上げ）', (await page.locator('#v-flow .flow-card').getAttribute('aria-label')) === `${u.name}の内訳の図`, await page.locator('#v-flow .flow-card').getAttribute('aria-label'));
        // 内訳の柱は「えらんでいるか」を伝える。分野の柱は、押すと全体の図に戻ることを伝える（えらぶボタンではない）
        const pressed = await page.locator('#v-flow svg.fl g.nd').evaluateAll(gs => gs.map(g => [g.getAttribute('aria-pressed'), g.classList.contains('sel'), g.getAttribute('aria-label')]));
        check(w2, '内訳の柱：えらんでいるもの（aria-pressed）', pressed.slice(1).every(([p, s]) => p === String(s)) && pressed.slice(1).filter(([p]) => p === 'true').length === 1, pressed.map(x => x[0]));
        check(w2, '分野の柱：押すと全体の図に戻ると伝える', pressed[0][0] === null && pressed[0][2].includes('全体の図に戻ります'), pressed[0]);
        {
          const got = await changeShown(page);
          check(w2, '前年度の当初予算からの増減：正確な金額の差、矢印と符号、比べる相手、出典の場所', changeOk(got, changeWant(it)), { got, want: changeWant(it) });
        }
        {
          // 金額：図のラベルと説明の欄の大きな金額は、公表の金額を億円に四捨五入したもの
          const shown = await labelAmounts(page);
          const want = [u, ...u.drill.items].map(official);
          const off = shown.map((t, i) => [t, want[i]]).filter(([t, w]) => t && t !== w);
          check(w2, '金額：図のラベルは公表の金額（億円に四捨五入）', shown.length === want.length && shown.some(Boolean) && off.length === 0, { off, shown });
          const big = await bigAmount(page);
          check(w2, '金額：説明の欄の大きな金額は公表の金額', big === official(it), { big, want: official(it) });
        }
        const src = sourceById.get(it.src);
        check(w2, '説明の出典：資料のリンクと場所', !!src && (await page.locator('#v-flow .detail .fv-src a').first().getAttribute('href')) === src.url && (await page.locator('#v-flow .detail .fv-where').count()) >= 1);
        const wantPj = it.cats && it.cats.length ? (sameCats(u) ? 'to-group' : 'pjc') : 'none';
        check(w2, `事業の一覧（${wantPj}）`, (await projectsShown(page)) === wantPj, await projectsShown(page));
        check(w2, 'はみ出さない：内訳', (await layoutProblems(page)).length === 0, await layoutProblems(page));
        if (u === groups[0]) await shot('breakdown');
        if (wantPj === 'pjc' && FULL.includes(width) && SHOTS && u.id === 'social') {
          await page.waitForSelector('#v-flow .detail .pjc-list, #v-flow .detail .pj-fail');
          await page.locator('#v-flow .detail').screenshot({ path: path.join(SHOTS, `flow-${width}-${scheme}-panel.png`) });
        }
        // 事業の一覧の並び：事業の数と一覧が先。断り書きは1行、くわしい説明はたたむ。最後に出典（行政事業レビュー見える化サイトと、加工したこと）
        if (wantPj === 'pjc') {
          await page.waitForSelector('#v-flow .detail .pjc-list, #v-flow .detail .pj-fail');
          const pj = await page.evaluate(() => {
            const p = document.querySelector('#v-flow .detail .pjc');
            const kids = [...p.children].map(c => c.className.split(' ')[0]);
            const line = p.querySelector('.pjc-line');
            const credit = p.querySelector('.pj-credit');
            return {
              kids,
              lineH: line ? Math.round(line.getBoundingClientRect().height) : 0,
              lh: line ? parseFloat(getComputedStyle(line).lineHeight) : 0,
              fold: !!p.querySelector('details.pjc-fold:not([open]) .pjc-note'),
              credit: credit ? credit.textContent : '',
              href: credit && credit.querySelector('a') ? credit.querySelector('a').getAttribute('href') : ''
            };
          });
          check(
            w2,
            '事業の一覧：数と一覧が先、断り書きは1行、説明はたたむ、最後に出典',
            pj.kids[0] === 'pjc-head' &&
              pj.kids.indexOf('pjc-list') > 0 &&
              pj.kids.indexOf('pjc-list') < pj.kids.indexOf('pjc-line') &&
              pj.lineH <= pj.lh * 1.5 &&
              pj.fold &&
              pj.kids[pj.kids.length - 1] === 'src' &&
              /^https:\/\//.test(pj.href) &&
              pj.credit.includes('加工'),
            pj
          );
        }
        // 押すところ（柱とラベル）。電話の幅は、下の「電話の幅の押すところ」でも、ほかの幅と指で押す画面を見る
        const tp = await targetProblems(page);
        check(w2, '押すところ：どの柱とラベルもその項目に当たり、ラベルは自分の柱の横', tp.out.length === 0, tp.out);
      }

      // 分野の説明：どの内訳も同じ主要経費の分野だけに、事業の一覧を1回。ほかの分野（内訳のない分野も）には出さない
      for (const u of FULL.includes(width) ? budget.use : []) {
        await arrive(page, 'flow/' + u.id);
        const want = sameCats(u) ? 'pjc' : 'none';
        check(`${where} ${u.id}`, `分野の説明の事業の一覧（${want}）`, (await projectsShown(page)) === want, await projectsShown(page));
        check(`${where} ${u.id}`, '直接のアドレス：全体の図でその分野', (await page.locator('#v-flow .detail .d-h1').innerText()).startsWith(u.name) && (await page.locator('#v-flow .crumb button').count()) === 0);
        // 推移の図は縦軸を0から（面で塗るので、0から始めないと伸びが大きく見える）
        if (u.trend) check(`${where} ${u.id}`, '推移の図：縦軸は0から', ((await page.locator('#v-flow .detail svg.trend').getAttribute('aria-label')) || '').includes('縦軸は0から'));
        {
          const got = await changeShown(page);
          check(`${where} ${u.id}`, '分野：前年度の当初予算からの増減（正確な金額の差）', changeOk(got, changeWant(u)), { got, want: changeWant(u) });
        }
        // 1人あたりの金額に使った人口の資料（総務省統計局）へのリンク
        const pop = sourceById.get('stat-pop');
        check(`${where} ${u.id}`, '出典：1人あたりに使った人口の資料', !!pop && (await page.locator(`#v-flow .detail .fv-src a[href="${pop.url}"]`).count()) === 1);
      }
      // 財源の説明の出典：その数字が載っている資料だけ（税目ごとの数字は、総額だけの「概算」の1ページ目には無い）
      for (const s of FULL.includes(width) ? budget.src : []) {
        await arrive(page, 'flow/' + s.id);
        const hrefs = await page.locator('#v-flow .detail .fv-src a').evaluateAll(as => as.map(a => a.getAttribute('href')));
        const gaisan = sourceById.get('mof-gaisan').url;
        const isTax = !['bond', 'otherrev'].includes(s.id);
        if (isTax) check(`${where} ${s.id}`, '税の出典：税目ごとの数字が載っている資料だけ', hrefs.length >= 2 && !hrefs.includes(gaisan) && hrefs.includes(sourceById.get('mof-point').url), hrefs);
        if (s.id === 'bond') check(`${where} ${s.id}`, '国債の出典：概算の資料', hrefs.includes(gaisan), hrefs);
        {
          const got = await changeShown(page);
          check(`${where} ${s.id}`, '財源：前年度の当初予算からの増減（正確な金額の差）', changeOk(got, changeWant(s)), { got, want: changeWant(s) });
        }
      }

      // 表：全体と内訳。どの行にも出典のリンク。狭い枠では2段の行（横スクロールなし）
      await arrive(page, 'flow/' + budget.use[0].id);
      await page.click('#v-flow .seg button:has-text("表")');
      await page.waitForSelector('#v-flow .fv-tbl');
      const rows = await page.locator('#v-flow .fv-tbl tbody tr:not(.grp)').count();
      check(where, '表：全体の項目が1行ずつ', rows === rootNodes, rows);
      const fn = await page.locator('#v-flow .fv-tbl tbody tr:not(.grp)').evaluateAll(trs => trs.map(tr => [...tr.querySelectorAll('.fv-fn a')].map(a => a.getAttribute('href'))));
      check(where, '表：どの行にも出典のリンク', fn.every(h => h.length > 0 && h.every(x => /^https:\/\//.test(x))), fn.filter(h => !h.length).length);
      const look = await page.evaluate(() => {
        const box = document.querySelector('#v-flow .fv-tbl-box');
        const tr = document.querySelector('#v-flow .fv-tbl tbody tr:not(.grp)');
        return { box: box.clientWidth, sw: box.scrollWidth, display: getComputedStyle(tr).display };
      });
      check(where, '表：枠が狭いときは2段の行、広いときは表の行', look.box < 580 ? look.display === 'flex' : look.display === 'table-row', look);
      check(where, '表：横スクロールなし', look.sw <= look.box + 1, look);
      // どの行にも大きさの横棒（表の行のとき見せる）。前年度からの増減の列（正確な金額の差）。1人あたりの列に人口の資料
      const tbars = await page.locator('#v-flow .fv-tbl tbody tr:not(.grp) .fv-tbar').count();
      check(where, '表：どの行にも大きさの横棒', tbars === rows, tbars);
      if (look.display === 'table-row') check(where, '表：横棒が見える（表の行のとき）', await page.locator('#v-flow .fv-tbl tbody tr:not(.grp) .fv-tbar').first().isVisible());
      {
        const head = await page.locator('#v-flow .fv-tbl thead').innerText();
        check(where, '表：前年度からの列の見出しに、比べる相手（当初予算どうし）', head.includes('前年度から') && head.includes('当初予算どうし'), head);
        await checkChangeLabels(page, where, '表', look.display);
        const cells = await page.locator('#v-flow .fv-tbl tbody tr:not(.grp) td.fv-dc .fv-chg-v').evaluateAll(vs =>
          vs.map(v => [...v.childNodes].filter(n => !(n.nodeType === 1 && n.classList.contains('sr'))).map(n => n.textContent).join(''))
        );
        const want = [...budget.src.map(changeWant), changeWant(fy), ...budget.use.map(changeWant)];
        check(where, '表：どの行の増減も、正確な金額の差', cells.join('|') === want.join('|'), { cells, want });
        const amounts = await page.locator('#v-flow .fv-tbl tbody tr:not(.grp) td.fv-v').allInnerTexts();
        const wantAmounts = [...budget.src, fy, ...budget.use].map(official);
        check(where, '表：金額の列は公表の金額（億円に四捨五入）', amounts.join('|') === wantAmounts.join('|'), { amounts, wantAmounts });
      }
      check(where, '表：1人あたりの列に、人口の資料のリンク', (await page.locator(`#v-flow .fv-tbl thead a[href="${sourceById.get('stat-pop').url}"]`).count()) === 1);
      check(where, 'はみ出さない：表', (await layoutProblems(page)).length === 0, await layoutProblems(page));
      await shot('table');
      await page.click('#v-flow .sel-bar .btn');
      await page.waitForSelector('#v-flow .crumb button');
      const drillRows = await page.locator('#v-flow .fv-tbl tbody tr:not(.grp)').count();
      check(where, '表：内訳を開いても表のまま（分野と、内訳が1行ずつ）', drillRows === 1 + budget.use[0].drill.items.length, drillRows);
      {
        const cells = await page.locator('#v-flow .fv-tbl tbody tr:not(.grp) td.fv-dc .fv-chg-v').evaluateAll(vs =>
          vs.map(v => [...v.childNodes].filter(n => !(n.nodeType === 1 && n.classList.contains('sr'))).map(n => n.textContent).join(''))
        );
        const want = [budget.use[0], ...budget.use[0].drill.items].map(changeWant);
        check(where, '内訳の表：どの行の増減も、正確な金額の差', cells.join('|') === want.join('|'), { cells, want });
        const amounts = await page.locator('#v-flow .fv-tbl tbody tr:not(.grp) td.fv-v').allInnerTexts();
        const wantAmounts = [budget.use[0], ...budget.use[0].drill.items].map(official);
        check(where, '内訳の表：金額の列は公表の金額', amounts.join('|') === wantAmounts.join('|'), { amounts, wantAmounts });
        await checkChangeLabels(page, where, '内訳の表', look.display);
      }
      check(where, 'はみ出さない：内訳の表', (await layoutProblems(page)).length === 0, await layoutProblems(page));
      await page.click('#v-flow .seg button:has-text("流れ")');

      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 予算のいまの段階の線の日付（データの短い形「2025.12.26」「〜2026.04」：docs/dates.md）：どの幅でも1行のまま（「〜」のあとでも折れない）、
  // となりの日付と重ならず（同じ高さなら、あいだに2px以上）、画面の横にはみ出さない
  for (const width of [320, 360, 390, 430, 1440]) {
    const where = `予算のいまの日付/${width}`;
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: width <= 600 ? 844 : 900 }, colorScheme: 'light' });
    await arrive(page, 'flow');
    const got = await page.evaluate(() => {
      const ts = [...document.querySelectorAll('#v-flow .fv-life ol.life time')];
      const rs = ts.map(t => {
        const range = document.createRange();
        range.selectNodeContents(t);
        const tops = [];
        for (const q of range.getClientRects()) if (q.width > 0 && !tops.some(y => Math.abs(y - q.top) < 3)) tops.push(q.top);
        const r = t.getBoundingClientRect();
        return { text: t.textContent, lines: tops.length, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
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
    check(where, '段階の線の日付は、データのとおり', JSON.stringify(got.texts) === JSON.stringify(want), { got: got.texts, want });
    check(where, '段階の線の日付は、どれも1行（途中で折れない）', got.texts.length > 0 && got.wrapped.length === 0, got.wrapped);
    check(where, '段階の線の日付は、となりの日付と重ならない', got.hits.length === 0, got.hits);
    check(where, '段階の線の日付は、画面の横にはみ出さない', got.outside.length === 0, got.outside);
    check(where, 'コンソールにエラーが無い', errors.length === 0, errors.slice(0, 3));
    await context.close();
  }

  // 電話の幅の押すところ：すべての分野の内訳で、どの柱とラベルもその項目に当たり、ラベルは自分の柱の横。
  // 押すところの高さは、マウスで22px以上、指で押す画面（pointer: coarse）で44px以上
  for (const [touch, widths] of [
    [false, [320, 340, 360, 390, 430]],
    [true, [320, 390]]
  ]) {
    for (const width of widths) {
      const where = `電話の幅の押すところ/${width}${touch ? '/指' : ''}`;
      const opts = { viewport: { width, height: 844 }, colorScheme: 'light', ...(touch ? { hasTouch: true, isMobile: true } : {}) };
      const { context, page, errors } = await newPage(browser, opts);
      for (const u of groups) {
        await arrive(page, 'flow/' + largest(u).id);
        const tp = await targetProblems(page);
        check(`${where} ${u.id}`, 'どの柱とラベルもその項目に当たり、ラベルは自分の柱の横', tp.out.length === 0, tp.out);
        check(`${where} ${u.id}`, `押すところの高さ ${touch ? 44 : 22}px 以上`, tp.minHit >= (touch ? 44 : 22) - 0.5, tp.minHit);
        check(`${where} ${u.id}`, 'はみ出さない', (await layoutProblems(page)).length === 0, await layoutProblems(page));
        // 図は横にスクロールしない。内訳の名前は省かず（長い名前は2行に折り返して）、ラベルは図の中に入る
        const fit = await page.evaluate(() => {
          const sc = document.querySelector('#v-flow .flow-scroll');
          const svg = document.querySelector('#v-flow svg.fl').getBoundingClientRect();
          const box = sc.getBoundingClientRect();
          const out = [...document.querySelectorAll('#v-flow svg.fl text.lab')]
            .filter(t => {
              const r = t.getBoundingClientRect();
              return r.right > Math.min(svg.right, box.right) + 1 || r.left < Math.max(svg.left, box.left) - 1;
            })
            .map(t => t.textContent);
          return { sw: sc.scrollWidth, cw: sc.clientWidth, out, names: [...document.querySelectorAll('#v-flow svg.fl g.nd text.lab .ln')].map(e => e.textContent) };
        });
        const items = fit.names.length === u.drill.items.length + 1 ? fit.names.slice(1) : fit.names;
        check(`${where} ${u.id}`, '図は横にスクロールせず、ラベルが図の中に入る', fit.sw <= fit.cw + 1 && fit.out.length === 0, { sw: fit.sw, cw: fit.cw, out: fit.out });
        check(`${where} ${u.id}`, '内訳の名前を省かない', items.join('|') === u.drill.items.map(i => i.name).join('|'), items);
      }
      if (touch && width === 390) {
        // 指で押すところは44px以上：階層の「全体」、図の下の「数字について」、事業の一覧のたたんだ説明とリンク、表の行の名前、表の出典の番号
        const u = groups.find(g => !sameCats(g) && g.drill.items.some(i => i.cats && i.cats.length));
        const it = u.drill.items.find(i => i.cats && i.cats.length);
        const size = sel =>
          page.evaluate(s => {
            const el = document.querySelector(s);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { w: Math.round(r.width), h: Math.round(r.height) };
          }, sel);
        await arrive(page, 'flow/' + u.id);
        for (const sel of ['#v-flow .sel-bar .btn', '#v-flow .legend button.lg']) {
          const s = await size(sel);
          check(where, `指で押すところ 44px 以上：${sel}`, !!s && s.h >= 44 && s.w >= 44, s);
        }
        await arrive(page, 'flow/' + it.id);
        await page.waitForSelector('#v-flow .detail .pjc-list');
        for (const sel of ['#v-flow .crumb button', '#v-flow .flow-card details.fv-fold summary', '#v-flow .detail .pjc-fold summary', '#v-flow .detail .pjc-links li']) {
          const s = await size(sel);
          check(where, `指で押すところ 44px 以上：${sel}`, !!s && s.h >= 44 && s.w >= 44, s);
        }
        await page.click('#v-flow .seg button:has-text("表")');
        await page.waitForSelector('#v-flow .fv-tbl');
        const row = await size('#v-flow .fv-tbl .fv-row');
        check(where, '指で押すところ 44px 以上：表の行の名前', !!row && row.h >= 44, row);
        // 出典の番号は小さいので、まわり10pxも押せる（上に8pxずれて押しても、そのリンクに当たる）
        const fnHit = await page.evaluate(() => {
          const a = document.querySelector('#v-flow .fv-tbl tbody .fv-fn a');
          a.scrollIntoView({ block: 'center' });
          const r = a.getBoundingClientRect();
          const at = (x, y) => document.elementFromPoint(x, y)?.closest('a') === a;
          return { w: Math.round(r.width), up: at(r.left + r.width / 2, r.top - 8), down: at(r.left + r.width / 2, r.bottom + 8), left: at(r.left - 8, r.top + r.height / 2) };
        });
        check(where, '指で押すところ：表の出典の番号のまわりも押せる', fnHit.up && fnHit.down && fnHit.left, fnHit);
        await page.click('#v-flow .seg button:has-text("流れ")');
      }
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 全体の図の小さい項目（指で押す画面、320px と 390px）：図の柱の押せる範囲を elementFromPoint ではかる（となりの項目と重ならない
  // いちばん大きい範囲。44px に足りない項目がある）。小さい項目（押せる範囲が 44px に足りないか、描いたもの（柱とラベル）が 44px より
  // 低いもの。すきまをもらって 44px になった項目も、描いたものは小さい）は、どれも、図の見出しの「表」から1回で開ける表の行（44px以上）
  // からもえらべ、えらぶと柱を押したときとまったく同じになる（1回目はえらぶ、2回目は内訳のある分野なら内訳を開く）。
  // 分野は、図の下の色のボタンからも同じ
  {
    const rootItems = [...budget.src.map(s => ({ id: s.id, name: s.name, kind: 'src' })), { id: 'pool', name: '一般会計', kind: 'pool' }, ...budget.use.map(u => ({ id: u.id, name: u.name, kind: 'use', drill: !!(u.drill && u.drill.items.length), u }))];
    const itemOfLabel = label => rootItems.find(x => label.startsWith(x.name + ' '));
    // 1回目と2回目に押したあとのアドレス（データから）。はじめは、いちばん上の分野がえらばれている
    const firstHash = it => '#flow/' + encodeURIComponent(it.id);
    const secondHash = it => (it.drill ? '#flow/' + encodeURIComponent(largest(it.u).id) : firstHash(it));
    const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const width of [320, 390]) {
      const where = `全体の図の小さい項目/${width}/指`;
      const { context, page, errors } = await newPage(browser, { viewport: { width, height: 844 }, colorScheme: 'light', hasTouch: true, isMobile: true });
      await arrive(page, 'flow');
      const hits = await nodeHits(page);
      report.push(`${where}：押せる範囲の高さ ${hits.map(x => `${x.label.split(' ')[0]} ${x.h}px`).join('、')}`);
      check(where, '押せる範囲：どの項目も、柱のまとまりの真ん中を押すとその項目に当たる', hits.length === rootNodes && hits.every(x => x.h > 0), hits.filter(x => !x.h));
      const short = hits.filter(x => x.h < 44).map(x => itemOfLabel(x.label));
      check(where, '44px に足りない項目は、データの項目', short.length > 0 && short.every(Boolean), hits.filter(x => x.h < 44).map(x => x.label));
      const frames = await nodeFrames(page);
      const drawnSmall = new Set(frames.flat().filter(f => f.drawn[1] - f.drawn[0] < 44).map(f => f.name));
      const small = hits.filter(x => x.h < 44 || drawnSmall.has(x.label.split(' ')[0])).map(x => itemOfLabel(x.label));
      report.push(`${where}：表と色のボタンからも確かめる小さい項目 ${small.map(x => (x ? x.name : '?')).join('、')}`);
      // 44px に足りない項目と、すきまの向こうの 44px より大きいとなりが接するところは、となりの描いたもの（柱とラベル）のすぐそば
      // （となりは、44px を割らないぶんだけ、すきまをゆずる：lib/flowLayout.ts の hitRangesOf。真ん中で分けると、となりの側に
      // すきまの半分（5px ほど）が残る。わくはラベルの行の高さで決まり、字の箱より少し大きいので、2px までは見のがす）
      const pairs = [];
      const spare = [];
      for (const col of frames) {
        for (let j = 0; j + 1 < col.length; j++) {
          const [a, b] = [col[j], col[j + 1]];
          if (Math.abs(a.hit[1] - b.hit[0]) > 0.2 || a.drawn[1] >= b.drawn[0]) continue;
          const [ha, hb, cut] = [a.hit[1] - a.hit[0], b.hit[1] - b.hit[0], a.hit[1]];
          const left = ha < 43.9 && hb > 44.1 ? b.drawn[0] - cut : hb < 43.9 && ha > 44.1 ? cut - a.drawn[1] : null;
          if (left == null) continue;
          pairs.push(`${a.name}／${b.name}`);
          if (left > 2) spare.push(`${a.name} ${ha.toFixed(1)}px／${b.name} ${hb.toFixed(1)}px：となりの側に ${left.toFixed(1)}px 残る`);
        }
      }
      report.push(`${where}：44px に足りない項目と 44px より大きいとなりの組 ${pairs.join('、') || 'なし'}`);
      check(where, '44px に足りない項目は、となりが 44px を割らないぶん、すきまを多くもらう', spare.length === 0, spare);
      /** 押して、そのあとのアドレスになるまで待ち、画面を読む（2回目に押しても変わらない項目は、そのまま読む） */
      const pressTwice = async (locate, it) => {
        await locate().click();
        await page.waitForFunction(h => location.hash === h, firstHash(it), { timeout: 5000 }).catch(() => {});
        const one = await pickedState(page);
        await locate().click();
        await page.waitForFunction(h => location.hash === h, secondHash(it), { timeout: 5000 }).catch(() => {});
        if (it.drill) await page.waitForSelector('#v-flow .crumb button', { timeout: 5000 }).catch(() => {});
        const two = await pickedState(page);
        return [one, two];
      };
      for (const it of small.filter(Boolean)) {
        const w2 = `${where} ${it.id}`;
        // 図の柱を押す
        await arrive(page, 'flow');
        const byNode = await pressTwice(() => page.locator(`#v-flow svg.fl g.nd[aria-label^="${it.name} "]`), it);
        check(w2, '図の柱：1回目はえらぶ', byNode[0].hash === firstHash(it) && byNode[0].whole && byNode[0].sel === it.name, byNode[0]);
        check(w2, `図の柱：2回目は${it.drill ? '内訳を開く' : 'そのまま'}`, byNode[1].hash === secondHash(it) && byNode[1].whole === !it.drill, byNode[1]);
        // 表から：図の見出しの「表」（図の枠の中）を1回押し、行の名前を押す
        await arrive(page, 'flow');
        const inCard = page.locator('#v-flow .flow-card .fv-cardh .seg button:has-text("表")');
        check(w2, '表は、図の枠の見出しから1回で開ける', (await inCard.count()) === 1);
        await ((await inCard.count()) ? inCard : page.locator('#v-flow .seg button:has-text("表")')).click();
        await page.waitForSelector('#v-flow .fv-tbl');
        const row = () => page.locator('#v-flow .fv-tbl .fv-row').filter({ hasText: new RegExp(`^${rx(it.name)}(（.*）)?$`) });
        const rowBox = await row().boundingBox();
        check(w2, '表の行：その項目の行があり、44px 以上', (await row().count()) === 1 && !!rowBox && rowBox.height >= 44, rowBox);
        const byRow = await pressTwice(row, it);
        check(w2, '表の行を押すと、図の柱を押したときと同じ（1回目・2回目）', JSON.stringify(byRow) === JSON.stringify(byNode), { byRow, byNode });
        // 分野は、図の下の色のボタンからも
        if (it.kind === 'use') {
          await arrive(page, 'flow');
          const lg = () => page.locator('#v-flow .legend button.lg').filter({ hasText: new RegExp(`^${rx(it.name)}$`) });
          const lgBox = await lg().boundingBox();
          check(w2, '色のボタン：その分野のボタンがあり、44px 以上', (await lg().count()) === 1 && !!lgBox && lgBox.height >= 44, lgBox);
          const byLegend = await pressTwice(lg, it);
          check(w2, '色のボタンを押すと、図の柱を押したときと同じ（1回目・2回目）', JSON.stringify(byLegend) === JSON.stringify(byNode), { byLegend, byNode });
        }
      }
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // スマホの最初の画面（390×844 と 360×740、ライトとダーク）：図そのものが最初の画面に入り、はじめの行（左右の列のいちばん上の項目の
  // ラベル）が読める。図より上の地の文（レビューの数え方：30字以上か「。」のあるかたまり。ボタン・リンク・見出しは数えない）は100字未満。
  // 予算のいまは、段階の線と1文。のこりの文と出典のリンクは「続きと出典」のボタン（aria-expanded）でたたみ、開けば全部ある。
  // 1440px でも、図の上端とはじめの行が最初の画面に入る（前のビルドの px とは比べない：ヘッダーや文字の大きさが少し変わっても、
  // 読む人に見えるかどうかは変わらないので）
  {
    const lifeLinks = (fy.lifeSrc || []).map(id => sourceById.get(id)).filter(Boolean);
    const lifeSentences = (fy.lifeNote.match(/[^。]+。?/g) || []).map(s => s.trim()).filter(Boolean);
    for (const [width, height] of [
      [390, 844],
      [360, 740],
      [1440, 900]
    ]) {
      for (const scheme of SCHEMES) {
        const where = `最初の画面/${width}x${height}/${scheme}`;
        const { context, page, errors } = await newPage(browser, { viewport: { width, height }, colorScheme: scheme });
        await arrive(page, 'flow');
        await page.waitForFunction(id => location.hash === '#flow/' + id, budget.use[0].id);
        const m = await page.evaluate(() => {
          window.scrollTo(0, 0);
          const tab = document.querySelector('.tabbar');
          const bottom = tab && getComputedStyle(tab).display !== 'none' ? tab.getBoundingClientRect().top : innerHeight;
          const card = document.querySelector('#v-flow .flow-card').getBoundingClientRect();
          const svg = document.querySelector('#v-flow svg.fl').getBoundingClientRect();
          // 左右の列のいちばん上の項目のラベル
          const labs = [...document.querySelectorAll('#v-flow svg.fl g.nd text.lab')].map(t => ({ t, r: t.getBoundingClientRect() }));
          const minX = Math.min(...labs.map(x => x.r.left));
          const maxX = Math.max(...labs.map(x => x.r.right));
          const topOf = side => labs.filter(x => (side === 'L' ? x.r.left < minX + 40 : x.r.right > maxX - 40)).sort((a, b) => a.r.top - b.r.top)[0];
          const firstRow = ['L', 'R'].map(topOf).filter(Boolean).map(x => ({ text: x.t.textContent, bottom: Math.round(x.r.bottom) }));
          // 図より上の地の文（レビューの数え方）
          const walker = document.createTreeWalker(document.querySelector('#main'), NodeFilter.SHOW_TEXT);
          const seen = new Map();
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const t = n.textContent.replace(/\s+/g, '');
            const el = n.parentElement;
            if (!t || !el) continue;
            const cs = getComputedStyle(el);
            if (cs.visibility === 'hidden' || cs.display === 'none' || el.closest('.sr,[hidden],[aria-hidden="true"]')) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            const rects = [...range.getClientRects()].filter(q => q.width > 0 && q.height > 0);
            const above = rects.filter(q => q.bottom <= card.top + 1 && q.bottom > 0).length;
            if (!above) continue;
            let b = el;
            while (b && getComputedStyle(b).display.startsWith('inline')) b = b.parentElement;
            seen.set(b, (seen.get(b) || 0) + Math.round((t.length * above) / rects.length));
          }
          let prose = 0;
          const bits = [];
          for (const [b, chars] of seen) {
            const full = b.textContent.replace(/\s+/g, '');
            const interactive = b.closest('a,button,summary,label,select,option') || b.matches('h1,h2,h3,h4');
            if (!interactive && (full.length >= 30 || /。/.test(full))) {
              prose += chars;
              bits.push(full.slice(0, 20) + `(${chars})`);
            }
          }
          return { bottom: Math.round(bottom), cardTop: Math.round(card.top), svgTop: Math.round(svg.top), firstRow, prose, bits };
        });
        report.push(`${where}：図の枠の上端 ${m.cardTop}px（見える下端 ${m.bottom}px）、図より上の地の文 ${m.prose} 字（${m.bits.join(' ')}）`);
        check(where, '図の上端が最初の画面に入る', m.cardTop < m.bottom && m.svgTop < m.bottom, m);
        check(where, '図のはじめの行（左右の列のいちばん上の項目）が読める', m.firstRow.length === 2 && m.firstRow.every(x => x.bottom <= m.bottom), m.firstRow);
        if (width < 600) check(where, '図より上の地の文は100字未満', m.prose < 100, m);
        // 予算のいま：段階の線、1文、「続きと出典」のボタン（はじめは閉じている）
        const life = await page.evaluate(() => {
          const w = document.querySelector('#v-flow .fv-life');
          const b = w && w.querySelector('button.fv-life-more');
          const body = b && document.getElementById(b.getAttribute('aria-controls'));
          return {
            steps: w ? w.querySelectorAll('ol.life li').length : 0,
            now: w ? (w.querySelector('ol.life li[aria-current="step"]')?.textContent ?? '') : '',
            expanded: b ? b.getAttribute('aria-expanded') : null,
            label: b ? b.textContent.trim() : '',
            hidden: body ? body.hidden && body.getBoundingClientRect().height === 0 : null,
            lead: w ? (w.querySelector('.fv-life-lead')?.textContent ?? '') : ''
          };
        });
        check(where, '予算のいま：段階の線（いまの段階に印）', life.steps === budget.life.length && life.now.startsWith((budget.life.find(s => s.s === 'now') || {}).k || '?'), life);
        check(where, '予算のいま：見せる文は1文', life.lead === lifeSentences[0], life);
        check(where, '予算のいま：のこりと出典は「続きと出典」のボタンでたたんである', life.expanded === 'false' && life.hidden === true && life.label === (lifeSentences.length > 1 ? '続きと出典' : '出典'), life);
        if (width === 390 && life.expanded === null) check(where, '予算のいま：キーボードで開ける（フォーカスはボタンのまま）', false, 'ボタンがない');
        else if (width === 390) {
          // キーボードで開く：フォーカスはボタンのまま、文と出典のリンクが全部ある。もう一度で閉じる
          const btn = page.locator('#v-flow .fv-life button.fv-life-more');
          await btn.focus();
          await page.keyboard.press('Enter');
          await page.waitForFunction(() => document.querySelector('#v-flow .fv-life button.fv-life-more').getAttribute('aria-expanded') === 'true');
          const open = await page.evaluate(() => {
            const b = document.querySelector('#v-flow .fv-life button.fv-life-more');
            const body = document.getElementById(b.getAttribute('aria-controls'));
            return {
              focus: document.activeElement === b,
              visible: !body.hidden && body.getBoundingClientRect().height > 0,
              text: document.querySelector('#v-flow .fv-life').textContent.replace(/\s+/g, ''),
              hrefs: [...body.querySelectorAll('a[href]')].map(a => [a.getAttribute('href'), a.getAttribute('target')])
            };
          });
          check(where, '予算のいま：キーボードで開ける（フォーカスはボタンのまま）', open.focus && open.visible, open);
          check(where, '予算のいま：開くと、どの文もある', lifeSentences.every(s => open.text.includes(s.replace(/\s+/g, ''))), { lifeSentences, text: open.text });
          check(where, '予算のいま：開くと、出典のリンクが全部ある（新しいタブ）', lifeLinks.length > 0 && JSON.stringify(open.hrefs) === JSON.stringify(lifeLinks.map(s => [s.url, '_blank'])), open.hrefs);
          check(where, 'はみ出さない：予算のいまを開いたとき', (await layoutProblems(page)).length === 0, await layoutProblems(page));
          await page.keyboard.press('Enter');
          await page.waitForFunction(() => document.querySelector('#v-flow .fv-life button.fv-life-more').getAttribute('aria-expanded') === 'false');
          check(where, '予算のいま：もう一度押すと閉じる', await page.evaluate(() => document.getElementById(document.querySelector('#v-flow .fv-life button.fv-life-more').getAttribute('aria-controls')).hidden));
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

  // 10年の推移：すべての年度の金額は、図の下にたたんだ表（はじめは閉じている）でも読める。表の数字は、データの推移と、
  // ポインターを合わせたときの数字と同じ。図の名前（読み上げ）は、表があることを言う。表のあとに、図と同じ出典の行
  {
    const withTrend = [...budget.use.filter(u => u.trend), ...budget.src.filter(s => s.trend), { id: 'pool', name: '一般会計', trend: fy.trend }];
    const n1 = v => (Math.round(v * 10) / 10).toFixed(1);
    for (const width of FULL) {
      const where = `推移の表/${width}`;
      const { context, page, errors } = await newPage(browser, { viewport: { width, height: 900 }, colorScheme: 'light' });
      for (const it of withTrend) {
        const w2 = `${where} ${it.id}`;
        await arrive(page, 'flow/' + it.id);
        await page.waitForSelector('#v-flow .detail svg.trend');
        const before = await page.evaluate(() => {
          const d = document.querySelector('#v-flow .detail details.trend-fold');
          const svg = document.querySelector('#v-flow .detail svg.trend');
          const src = d && d.nextElementSibling;
          return {
            open: d ? d.open : null,
            // 閉じた details の中は描かれない（中身の大きさは残ることがあるので、見えるかどうかで見る）
            shown: d ? d.querySelector('table').checkVisibility() : null,
            label: svg.getAttribute('aria-label'),
            order: !!d && svg.nextElementSibling === d && !!src && src.matches('p.src') && src.querySelectorAll('a[href^="https://"]').length > 0
          };
        });
        check(w2, '推移の表：はじめは閉じている', before.open === false && before.shown === false, before);
        check(w2, '推移の図の名前：表があることを言う', /下の表/.test(before.label || ''), before.label);
        check(w2, '推移の表：図と表のあとに、同じ出典の行', before.order, before);
        if (before.open === null) {
          check(w2, '推移の表：開くと見える', false, 'たたんだ表がない');
          continue;
        }
        await page.locator('#v-flow .detail details.trend-fold summary').click();
        check(w2, '推移の表：開くと見える', await page.locator('#v-flow .detail details.trend-fold table').evaluate(t => t.checkVisibility()));
        const rows = await page.locator('#v-flow .detail details.trend-fold tbody tr').evaluateAll(trs => trs.map(tr => [tr.querySelector('th').textContent, tr.querySelector('td').textContent]));
        // 年度は、元号と西暦を並べた形（「令和8年度（2026年度）」：docs/dates.md）
        const want = it.trend.map((v, i) => [forms.fyFull(fy.years[i]), `${n1(v)}兆円`]);
        check(w2, `推移の表：${it.trend.length}年度ぶんの年度と金額が、データと同じ`, rows.length === it.trend.length && JSON.stringify(rows) === JSON.stringify(want), { rows, want });
        // ポインターを合わせたときの数字（1440px。年度ごとに図のその位置へ）と、表が同じ
        if (width === 1440 && it === withTrend[0]) {
          const box = await page.locator('#v-flow .detail svg.trend').boundingBox();
          const tips = [];
          for (let i = 0; i < it.trend.length; i++) {
            await page.mouse.move(box.x + 5 + ((box.width - 10) * i) / (it.trend.length - 1), box.y + box.height / 2);
            tips.push(await page.evaluate(() => [...document.querySelector('.tip').children].map(c => c.textContent)));
          }
          await page.mouse.move(0, 0);
          check(w2, '推移の表：ポインターの数字と同じ', JSON.stringify(tips) === JSON.stringify(rows.map(([y, v]) => [v, `${y}（当初予算）`])), { tips, rows });
        }
        check(w2, 'はみ出さない：推移の表を開いたとき', (await layoutProblems(page)).length === 0, await layoutProblems(page));
      }
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 推移の図の文字：図が広がっても大きくならない。どの幅（320・390・800・1440px）でも、軸と値のラベルは図のすぐ上のラベル
  // （「当初予算 ・ 縦軸は0から」）と、最後の値はこの欄の見出し（「10年の推移」）と同じ大きさで、説明の欄の大きな金額より大きくない。
  // 描かれた文字の高さも、390・800・1440px で同じ
  {
    const heights = {};
    for (const width of [320, 390, 800, 1440]) {
      const where = `推移の図の文字/${width}`;
      const { context, page, errors } = await newPage(browser, { viewport: { width, height: 900 }, colorScheme: 'light' });
      await arrive(page, 'flow/' + budget.use[0].id);
      await page.waitForSelector('#v-flow .detail svg.trend');
      const m = await page.evaluate(() => {
        const svg = document.querySelector('#v-flow .detail svg.trend');
        const k = svg.getScreenCTM().a;
        const px = el => parseFloat(getComputedStyle(el).fontSize);
        const sub = document.querySelector('#v-flow .detail svg.trend').previousElementSibling;
        return {
          k: Math.round(k * 1000) / 1000,
          texts: [...svg.querySelectorAll('text')].map(t => ({ t: t.textContent, end: t.classList.contains('tv'), px: Math.round(px(t) * k * 100) / 100, h: Math.round(t.getBoundingClientRect().height * 10) / 10 })),
          label: px(sub.querySelector('small')),
          head: px(sub),
          key: px(document.querySelector('#v-flow .detail .fv-amt b'))
        };
      });
      const off = m.texts.filter(t => Math.abs(t.px - (t.end ? m.head : m.label)) > 0.25);
      check(where, '軸と値のラベルは図の上のラベルと、最後の値は欄の見出しと同じ大きさ', m.texts.length >= 4 && off.length === 0, { off, label: m.label, head: m.head, k: m.k });
      check(where, '最後の値は、大きな金額より大きくない', m.texts.filter(t => t.end).every(t => t.px <= m.key), m);
      heights[width] = m.texts.map(t => t.h);
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
    const same = (a, b) => !!a && !!b && a.length === b.length && a.every((h, i) => Math.abs(h - b[i]) <= 0.5);
    check('推移の図の文字', '描かれた文字の高さは、390・800・1440px で同じ', same(heights[390], heights[800]) && same(heights[390], heights[1440]), heights);
  }

  // どの分野の内訳の表も、760・1024・1440px で、増減の列の見出しの2行目（当初予算どうし）がことばの途中で折り返さない
  for (const width of [760, 1024, 1440]) {
    const where = `内訳の表の見出し/${width}`;
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: 900 }, colorScheme: 'light' });
    for (const u of groups) {
      await arrive(page, 'flow/' + largest(u).id);
      await page.click('#v-flow .seg button:has-text("表")');
      await page.waitForSelector('#v-flow .fv-tbl');
      const display = await page.evaluate(() => getComputedStyle(document.querySelector('#v-flow .fv-tbl tbody tr:not(.grp)')).display);
      check(`${where} ${u.id}`, '表の行で組む', display === 'table-row', display);
      await checkChangeLabels(page, `${where} ${u.id}`, '内訳の表', display);
      check(`${where} ${u.id}`, 'はみ出さない', (await layoutProblems(page)).length === 0, await layoutProblems(page));
    }
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 下のほうの小さい内訳に直接来たとき（パソコンの幅でも電話の幅でも）：えらんだ柱が、上のナビにも下にも切れずに見える
  for (const [width, height] of [
    [1440, 900],
    [390, 844]
  ]) {
    const where = `小さい内訳に直接/${width}`;
    const { context, page, errors } = await newPage(browser, { viewport: { width, height }, colorScheme: 'light' });
    for (const u of groups) {
      const it = u.drill.items[u.drill.items.length - 1];
      await arrive(page, 'flow/' + it.id);
      await settle(page);
      const sel = await bandOf(page, '#v-flow g.nd.sel rect.bar');
      const band = await viewBand(page);
      check(`${where} ${it.id}`, 'えらんだ柱が見える', !!sel && sel.top >= band.top - 1 && sel.bottom <= band.bottom + 1, { sel, band });
    }
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 内訳を開く・全体に戻る・分野の事業を見る：図の上端（階層と分野の大きさ）とえらんだ項目を見せ、フォーカスを図（事業を見るときは一覧の見出し）に移す。
  // 「戻る」で、ひとつ前の図に戻る。分野の柱で全体に戻ったアドレス（#flow/分野）は、開き直しても全体の図
  {
    const grp = groups.find(sameCats) || groups[0];
    const [a, b] = [largest(grp), grp.drill.items.find(i => i !== largest(grp))];
    for (const [width, height] of [
      [390, 844],
      [1440, 900]
    ]) {
      for (const scheme of SCHEMES) {
        const where = `図の入れかえ/${width}/${scheme}`;
        const { context, page, errors } = await newPage(browser, { viewport: { width, height }, colorScheme: scheme });
        const hash = () => page.evaluate(() => location.hash);
        const selName = () => page.locator('#v-flow .sel-bar b').innerText();
        const isWhole = async () => (await page.locator('#v-flow .crumb button').count()) === 0;
        /** 図の上端（階層）とえらんだ柱が、見えている帯に入っているか */
        const figureSeen = async () => {
          const band = await viewBand(page);
          const crumb = await bandOf(page, '#v-flow .flow-card .crumb');
          const sel = await bandOf(page, '#v-flow g.nd.sel rect.bar');
          return { ok: !!crumb && !!sel && crumb.top >= band.top - 1 && crumb.top < band.bottom && sel.top >= band.top - 1 && sel.bottom <= band.bottom + 1, crumb, sel, band };
        };

        // 全体の図 → 「内訳を見る」（えらんだ分野の下のボタン）
        await arrive(page, 'flow/' + grp.id);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.click('#v-flow .sel-bar .btn');
        await page.waitForSelector('#v-flow .crumb button');
        await settle(page);
        let seen = await figureSeen();
        check(where, '「内訳を見る」：階層・分野の大きさ・えらんだ内訳が見える', seen.ok, seen);
        check(where, '「内訳を見る」：分野の大きさの見出しが見える', !!(await bandOf(page, '#v-flow .fv-scale')) && (await bandOf(page, '#v-flow .fv-scale')).top >= seen.band.top - 1);
        check(where, '「内訳を見る」：フォーカスは図に', (await focused(page)).startsWith('figure.') && (await focused(page)).includes('flow-card'), await focused(page));
        check(where, '「内訳を見る」：アドレスはいちばん大きい内訳', (await hash()) === '#flow/' + a.id, await hash());

        // 内訳の中でえらび直す（アドレスを書きかえるだけ）→ 分野の柱を押すと、全体の図でその分野（履歴を積む）
        await page.locator(`#v-flow g.nd[aria-label^="${b.name} "]`).click();
        check(where, '内訳をえらび直す：アドレス', (await hash()) === '#flow/' + b.id, await hash());
        await page.locator('#v-flow svg.fl g.nd').first().click();
        await page.waitForFunction(() => !document.querySelector('#v-flow .crumb button'));
        await settle(page);
        check(where, '分野の柱：全体の図でその分野をえらぶ', (await hash()) === '#flow/' + grp.id && (await selName()) === grp.name, await hash());
        seen = await figureSeen();
        check(where, '分野の柱：全体の図とえらんだ分野が見え、フォーカスは図に', seen.ok && (await focused(page)).includes('flow-card'), { seen, f: await focused(page) });
        // 「戻る」：内訳の図（最後にえらんだ内訳）→ もう一度「戻る」：全体の図
        await page.goBack();
        await page.waitForSelector('#v-flow .crumb button');
        check(where, '「戻る」1回で内訳の図（最後にえらんだ内訳）', (await hash()) === '#flow/' + b.id && (await selName()) === b.name, await hash());
        await page.goBack();
        await page.waitForFunction(() => !document.querySelector('#v-flow .crumb button'));
        check(where, '「戻る」2回で全体の図', (await hash()) === '#flow/' + grp.id && (await isWhole()), await hash());
        // 分野のアドレスを開き直しても、全体の図
        await arrive(page, 'flow/' + grp.id);
        check(where, '分野のアドレスを開き直すと全体の図', (await isWhole()) && (await selName()) === grp.name);

        // 内訳の説明の「全体の図で、分野の事業を見る」→ 全体の図で分野をえらび、事業の一覧を見せて、その見出しにフォーカス
        if (sameCats(grp)) {
          await arrive(page, 'flow/' + b.id);
          await page.locator('#v-flow .detail .fv-pj .btn').click();
          await page.waitForFunction(() => !document.querySelector('#v-flow .crumb button'));
          await settle(page);
          check(where, '「分野の事業を見る」：全体の図でその分野', (await hash()) === '#flow/' + grp.id && (await selName()) === grp.name, await hash());
          check(where, '「分野の事業を見る」：フォーカスは事業の一覧の見出し', (await focused(page)).includes('fv-pj-h'), await focused(page));
          const head = await bandOf(page, '#v-flow .detail .fv-pj-h');
          const band = await viewBand(page);
          check(where, '「分野の事業を見る」：一覧の見出しが見える', !!head && head.top >= band.top - 1 && head.bottom <= band.bottom, { head, band });
          check(where, '「分野の事業を見る」：事業の一覧', (await page.locator('#v-flow .detail .pjc').count()) === 1);
          await page.goBack();
          await page.waitForSelector('#v-flow .crumb button');
          check(where, '「分野の事業を見る」のあと「戻る」で内訳に', (await hash()) === '#flow/' + b.id, await hash());
        }

        // 説明の欄の「内訳を見る」（電話の幅では図の下にある）
        await arrive(page, 'flow/' + grp.id);
        await page.locator('#v-flow .detail .d-act .btn-solid').scrollIntoViewIfNeeded();
        await page.locator('#v-flow .detail .d-act .btn-solid').click();
        await page.waitForSelector('#v-flow .crumb button');
        await settle(page);
        seen = await figureSeen();
        check(where, '説明の欄の「内訳を見る」：図の上端とえらんだ内訳が見え、フォーカスは図に', seen.ok && (await focused(page)).includes('flow-card'), { seen, f: await focused(page) });
        check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  }

  // 事業のデータが無いとき・読み込めないとき（説明の欄の中で、どの画面とも同じ1行で小さく知らせる。もう一度読み込める）
  {
    const item = groups.flatMap(u => (sameCats(u) ? [] : u.drill.items)).find(i => i.cats && i.cats.length);
    for (const scheme of SCHEMES) {
      const where = `事業のデータ/${scheme}`;
      let mode = 'absent';
      // hold：返事を止めておく（「もう一度読み込む」のあいだの様子を、時間に頼らずに見る）。release で流す
      const held = [];
      let onHeld = null;
      const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, colorScheme: scheme }, (route, url) => {
        if (/data\/rs\/index\.json/.test(url) && mode === 'absent') return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
        if (/data\/rs\/index\.json/.test(url) && mode === 'fail') return route.abort();
        if (/data\/rs\/index\.json/.test(url) && mode === 'hold') {
          held.push(route);
          if (onHeld) onHeld();
          return undefined;
        }
        return route.continue();
      });
      await arrive(page, 'flow/' + item.id);
      // ファイルが無い（404）ときも、見に来た人には「読み込めませんでした」の1行と「もう一度読み込む」（運営の言い方「まだ取り込まれていません」は出さない）
      const line = '#v-flow .detail .pj-fail[data-lf="line"]';
      await page.waitForSelector(line);
      const noFile = await page.locator(line).innerText();
      check(where, 'ファイルが無いときも、読み込めなかったと1行で小さく知らせ、読み直せる', noFile.includes('この区分の事業を読み込めませんでした。') && !noFile.includes('まだ取り込まれていません') && (await page.locator(`${line}[role="status"] button.lnk`).innerText()) === 'もう一度読み込む', noFile);
      mode = 'fail';
      await arrive(page, 'flow/' + item.id);
      await page.waitForSelector(`${line} button`);
      check(where, '読み込めないときは「もう一度読み込む」', (await page.locator(`${line} button`).innerText()) === 'もう一度読み込む');
      // キーボードで押す（フォーカスして Enter）：返事を待つあいだは、同じ1行のまま「読み込んでいます」で、フォーカスは行に残る。
      // 届いたら、フォーカスは入った中身の最初（事業の数の行）へ。押してから出るまで、本文の外（body）へは一度も落とさない（描き終わりごとに見る）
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
      // 古い作り（読み込み中の形に入れかえる）では行が消えるので、待つのは長くて5秒（ここで決めるのは、下の確かめ）
      await page.waitForFunction(sel => { const b = document.querySelector(sel); return !!b && b.getAttribute('aria-busy') === 'true'; }, line, { timeout: 5000 }).catch(() => undefined);
      const during = await page.evaluate(sel => { const b = document.querySelector(sel); return { onLine: !!b && document.activeElement === b, text: b ? b.textContent.trim() : '' }; }, line);
      check(where, '読み直しているあいだは、同じ1行のまま「読み込んでいます」で、フォーカスは行に残る', during.onLine && during.text === 'この区分の事業を読み込んでいます…', during);
      mode = 'ok';
      for (const r of held.splice(0)) await r.continue();
      await page.waitForSelector('#v-flow .detail a.pjc-row');
      check(where, 'もう一度読み込むと、事業の一覧が出る', (await page.locator('#v-flow .detail a.pjc-row').count()) >= 1);
      const after = await page.evaluate(() => {
        window.__bodyWatch = false;
        const a = document.activeElement;
        return { cls: a ? String(a.className) : null, text: a ? a.textContent.trim().slice(0, 40) : '', atBody: window.__atBody };
      });
      check(where, '届いたら、フォーカスは入った中身の最初（事業の数の行）へ。本文の外へは一度も落とさない', /^pjc-(head|none)$/.test(after.cls) && after.atBody === 0, after);
      check(where, 'はみ出さない', (await layoutProblems(page)).length === 0, await layoutProblems(page));
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 動きを減らす設定：直接のアドレスで来たとき、図まで一度に動く（なめらかに動かさない）。
  // ここでは、書体を届かせない（書体の CSS を空で返す。画面は代わりの書体のまま）。書体は、データの読み込みが落ち着いてから
  // 0.5 秒あとに読み始める（src/main.tsx、src/data/load.ts の QUIET_MS）ので、下の2回目の測り（動いてから 0.55 秒あと）と重なる。
  // 書体が届く途中は、図より上（画面の外）の文の高さが一瞬変わり、ブラウザーがそのぶんページの位置（scrollY）を合わせる
  // （図は画面の同じところに見えたまま）。その一瞬を、なめらかな動きと取り違えないため
  {
    const where = '動きを減らす';
    let fontCss = 0;
    const noFonts = (route, url) => {
      if (!/\/assets\/fonts-[^/]*\.css(?:[?#]|$)/.test(url)) return route.continue();
      fontCss++;
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    };
    // 書体は、この確かめが自分で止める（noFonts）。共通の準備（scripts/lib/faces.cjs）は、ここでは何もしない
    const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', faces: 'first-visit' }, noFonts);
    // 画面に描かれたページの位置を、1コマごとに覚える（そのコマを描いたあとに読むので、描く前に通るだけの位置は入らない）。
    // 一度に動けば、描かれる位置は「動く前」と「動いたあと」の2つだけ。なめらかに動けば、あいだの位置が何コマも描かれる。
    // 少しあとの2回の測り（y1 と y2）だけでは、短い距離をなめらかに動いたとき（0.15 秒より前に止まる）を見のがす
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
    const it = largest(groups[groups.length - 1]);
    await page.goto('about:blank');
    await page.goto(BASE + '#flow/' + it.id);
    await page.waitForSelector('#v-flow g.nd.sel');
    await page.waitForTimeout(150);
    const y1 = await page.evaluate(() => scrollY);
    await page.waitForTimeout(400);
    const y2 = await page.evaluate(() => scrollY);
    const seen1 = await painted();
    check(where, '図まで動いている', y1 > 0, y1);
    check(
      where,
      'なめらかに動かさない（すぐに止まっている。描かれた位置は、いちばん上と、図のところだけ）',
      y1 === y2 && seen1.length === 2 && seen1[0] === 0 && seen1[1] === Math.round(y2),
      { y1, y2, painted: seen1.slice(0, 12) }
    );
    // 説明の欄の「内訳を見る」のあとも、図の上端まで一度に動く
    await page.goto('about:blank');
    await page.goto(BASE + '#flow/' + groups[0].id);
    await page.waitForSelector('#v-flow .detail .d-act .btn-solid');
    await page.waitForTimeout(200);
    await page.locator('#v-flow .detail .d-act .btn-solid').scrollIntoViewIfNeeded();
    const y0 = await page.evaluate(() => scrollY);
    await painted();
    await page.locator('#v-flow .detail .d-act .btn-solid').click();
    await page.waitForSelector('#v-flow .crumb button');
    await page.waitForTimeout(150);
    const y3 = await page.evaluate(() => scrollY);
    await page.waitForTimeout(400);
    const y4 = await page.evaluate(() => scrollY);
    const seen2 = await painted();
    const crumb = await bandOf(page, '#v-flow .flow-card .crumb');
    const band = await viewBand(page);
    // 押したあとに描かれた位置は、押す前の位置と、図の上端に合わせた位置だけ（あいだの位置は描かれない）
    const atOnce = seen2.length > 0 && seen2.every(y => y === Math.round(y0) || y === Math.round(y4));
    check(
      where,
      '「内訳を見る」のあと、図の上端まで一度に動く',
      y3 !== y0 && y3 === y4 && atOnce && !!crumb && crumb.top >= band.top - 1 && crumb.top < band.bottom,
      { y0, y3, y4, painted: seen2.slice(0, 12), crumb, band }
    );
    // 書体を届かせていないこと（書体の CSS の名前が変わって、上の決まりが当たらなくなったら、ここで分かる）。
    // 書体の CSS を取りに来る（空で返す）か、書体が入るまで待ってから見る。書体を配らないビルドでは、どちらも起きないまま時間が来る
    const facesNow = () => page.evaluate(() => document.fonts.size);
    for (let i = 0; i < 40 && fontCss === 0 && (await facesNow()) === 0; i++) await page.waitForTimeout(100);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const faces = await facesNow();
    check(where, 'この確かめのあいだ、書体は届いていない（代わりの書体のまま）', faces === 0, { faces, fontCss });
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  // 関連する動きの行の段階の印：政策の動きの行と同じ印とことば（lib/updates.ts の updateStage。動きが属する案件を渡す）。
  // 審議が止まった法案（否決・審議未了・本院議了・参議院議了・議決不要など：docs/derive.md）の動きを、この確かめの中だけ、ある使いみちの分野の、きょうの日付・重要度100の動きにして、
  // 関連する動きに出す。行のことば（.sg-w）は、政策の動きの行のことばと同じで、止まったことを記録した出来事の文（「衆議院で否決」）。
  // 見る法案は、決まった番号ではなく、そのときのデータから選ぶ（止まった印 stop のあるものを先に）
  {
    const STOPPED = /撤回|未了|否決|廃案|本院議了|参議院議了|議決不要/;
    const latest = await getJson('updates/latest.json');
    const matters = await getJson('matters.json').catch(() => null);
    /** 審議が止まった案件の、状態のことばと、止まったことを記録した出来事の番号（止まった印 stop があればそれ。無ければ、いちばん新しい出来事の文の中のことば） */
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
    const upOf = id => latest.items.find(x => x.id === id && !x.noise && x.stage && x.stage.steps && x.stage.steps.length);
    const items = matters ? matters.items : [];
    const candidates = items.filter(x => /^gian:/.test(x.id) && stopOf(x) && stopOf(x).idx != null && upOf(x.id));
    const m = candidates.find(x => (x.stop || '').trim()) || candidates[0];
    const use = budget.use.find(x => x.theme);
    if (!m || !use) {
      const why = !m ? '実データ（matters.json）に、動きのある、審議が止まった法案が無い' : '予算のデータに、分野の付いた使いみちが無い';
      console.log(`  見ない  関連する動きの行の、審議が止まった法案のことば（${why}）`);
      report.push(`見なかった確かめ：関連する動きの行の、審議が止まった法案のことば（${why}）`);
    } else {
      const u = upOf(m.id);
      const s = stopOf(m);
      const e = s.idx != null ? m.events[s.idx] : null;
      const at = Math.min(u.stage.steps.length - 1, Math.max(0, Math.round(u.stage.index)));
      // 止まったことを記録した出来事が、動きのいまの段階と同じ名前の段階にあれば、ことばはその出来事の文
      const wantWord = e && STOPPED.test(u.stage.label || '') && m.steps[e.at] === u.stage.steps[at] ? e.text : null;
      const day = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
      for (const [width, scheme] of [
        [390, 'light'],
        [1440, 'dark']
      ]) {
        const where = `関連する動きの段階の印/${width}/${scheme}`;
        console.log(`== ${where} ==`);
        const { context, page, errors } = await newPage(browser, { viewport: { width, height: width <= 600 ? 844 : 900 }, colorScheme: scheme }, async (route, url) => {
          if (!url.endsWith('/data/updates/latest.json')) return route.continue();
          const res = await route.fetch();
          const j = await res.json();
          j.items = j.items.map(x => (x.id === m.id ? { ...x, theme: use.theme, date: day, importance: 100 } : x));
          return route.fulfill({ response: res, json: j });
        });
        await arrive(page, 'flow/' + use.id);
        await page.waitForSelector('#v-flow .detail .d-sub:has-text("関連する動き") ~ button.d-link', { timeout: 15000 }).catch(() => undefined);
        const rows = await page.locator('#v-flow .detail .d-sub:has-text("関連する動き") ~ button.d-link').evaluateAll(bs =>
          bs.map(b => ({
            t: b.querySelector('.d-link-t').firstChild.textContent,
            word: (b.querySelector('.d-link-m .sg .sg-w') || {}).textContent || '',
            dots: b.querySelectorAll('.d-link-m .sg .sg-d i').length,
            m: b.querySelector('.d-link-m').textContent
          }))
        );
        const row = rows.find(r => r.t === u.title);
        check(where, 'はみ出さない：関連する動きの行の段階の印', (await layoutProblems(page)).length === 0, await layoutProblems(page));
        // 同じ動きの、政策の動きの行の印
        await page.goto(BASE + '#updates/' + encodeURIComponent(m.id));
        await page.waitForSelector(`[id="up-${m.id}"] .up-stage .sg`, { timeout: 15000 }).catch(() => undefined);
        const upWord = (await page.locator(`[id="up-${m.id}"] .up-stage .sg .sg-w`).allTextContents())[0] || '';
        check(
          where,
          `関連する動きの行（${m.id}）の段階のことばと点は、政策の動きの行と同じ（審議が止まった法案は「${wantWord || '止まったことを記録した出来事'}」）`,
          !!row && !!upWord && row.word === upWord && row.dots === u.stage.steps.length && (!wantWord || row.word === wantWord),
          { row, rows: rows.map(r => r.t), upWord, wantWord }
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
    const { context, page, errors } = await newPage(browser, { viewport: { width, height: width <= 600 ? 844 : 900 }, colorScheme: 'light', faces: 'fallback' });
    await arrive(page, 'flow');
    check(where, 'はみ出さない：全体の図', (await layoutProblems(page)).length === 0, await layoutProblems(page));
    for (const u of groups) {
      await arrive(page, 'flow/' + largest(u).id);
      check(`${where} ${u.id}`, 'はみ出さない：内訳', (await layoutProblems(page)).length === 0, await layoutProblems(page));
    }
    await page.click('#v-flow .seg button:has-text("表")');
    await page.waitForSelector('#v-flow .fv-tbl');
    check(where, 'はみ出さない：内訳の表', (await layoutProblems(page)).length === 0, await layoutProblems(page));
    await F.fallbackProof(page, where);
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  await browser.close();
  F.report();
  console.log('\n' + report.join('\n'));
  console.log(`\n${checks} checks, ${failures.length} failures`);
  if (failures.length) {
    console.log(failures.join('\n'));
    process.exit(1);
  }
}

run().catch(e => {
  console.error(e);
  process.exit(1);
});

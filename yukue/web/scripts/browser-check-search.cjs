/**
 * 「さがす」（#search）を、ビルドしたものを実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方（scripts/browser-check.cjs と同じ）：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/browser-check-search.cjs
 * Playwright はこのパッケージの依存には入れていない（NODE_PATH で、別に入れた node_modules を指す）。
 * 環境変数： YUKUE_URL（既定 http://127.0.0.1:4173/）、YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）、
 *           YUKUE_URL_BARE（data/rs と data/catalog を消したビルドを出しているサーバー。例：dist を写して2つを消し、
 *           npx vite preview --outDir <写し> --port 4174 で出す。無ければ、その2つが無い置き場所を、通信を差しかえてまねる）、
 *           YUKUE_SEARCH_ONLY（確かめるところ。コンマで区切る：main・more・words・widths・fail・late・long・rows。無ければ全部）、
 *           YUKUE_LABELS（確かめの1件ずつを書き出すファイル。scripts/lib/kit.cjs）
 * 画面の時計は、データのいちばん新しい日時に合わせる（scripts/lib/pin.cjs）
 * 書体はサイトが自分で出している（外の書体のサービスは使わない）ので、外へのリクエストはすべて止めたままで、本物の書体で見られる。
 *
 * 見るところ：1440px と 390px、ライトとダークで、
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める）。ページが横にはみ出さず、要素が本文の外にはみ出さない
 *   ・何も打っていないとき：欄にフォーカス、7種類の件数の一覧（大きなデータの件数は読み込めたところで出る）、ことばの例、どの種類にも出典
 *   ・いくつもの種類に当たることば：打っている間もフォーカスが箱のまま、少したつとアドレスが変わる
 *     （最初の画面から打ちはじめたときだけ、最初の画面を残して履歴を1つ積む。Enter のあと「戻る」で最初の画面へ）、
 *     まとまり・件数・当たった所の印、件数の合計が合う、読み上げの文、金額の棒は出ている行の中でそろう、出典の行
 *   ・帯の答えの数は、種類の数の合計で、種類の数は、その節の件数。0件の種類も、決まった順に並べる。えらんだ種類は、電話の幅でも見えている
 *   ・いろいろなことば（words。10をこえる数のことばで。2つ・3つのことば、全角と半角、ひらがな、終わりの長音、番号、記号、見つからないもの）：
 *     帯の数＝種類の数の合計＝最後まで広げた行の数。印は、打ったことばに当たる所の全部で、それだけ。どの行にも、打ったことばの全部が見えている。
 *     データの題にことばの全部がある1件は、1つも落ちない。アドレスに残り、読み込み直しても同じ。見つからないときは、つぎにできること
 *   ・種類で絞る（アドレスに入り、戻るで戻る）、もっと見る、事業の結果を開いて戻ると同じ結果、読み込み直しても同じ
 *   ・「もっと見る」を押すと、フォーカスは足した行の最初（見える所。指やマウスで押したときは読んでいる所を動かさない。
 *     押してボタンが消えるときも）、次の Tab は足した行の続き、足した件数を1回だけ読み上げる（見えない「お知らせ」の欄 #ykSay）。
 *     広げた行数は、ほかの一覧と同じ決まり：ことばを打ちかえて打ち戻すと（アドレスが変わる前でも、あとでも）最初の5件から、
 *     読み込み直しても古い行数を読まない。広げて1件を開いて「戻る」と、広げた行数のまま同じ行が上に・フォーカスは開いた行
 *     （読み込み直しても同じ。390px ライト・1440px ダーク）。結果のお金の流れの行をキーボードの Enter で開くと、画面が図まで
 *     動かすので、フォーカスは見えている所（図の枠）で、次の Tab でページが動かない
 *   ・区切りのことばから打ちかえると、戻るで前のことばに戻れる
 *   ・法人番号（全角・区切りつき）で支出先、見つからないことば（1つ減らすと見つかることばの案内、市の名前があれば、市区町村の制度のこと）、
 *     短いカタカナのことば（「レジ」）は、そのことばだけのものが先で、長いことばの一部に当たったものはそう言う
 *   ・府省の名前（国土交通省）：事業が支出先より先。当初予算の無い事業は「0円」ではなく「当初予算なし」
 *   ・予算の項目の金額は、お金の流れと同じ文字（公表の金額 exact.oku を億円に四捨五入、1兆円からは兆円の小数1桁）。
 *     「雇用」の雇用・労災は 456億円（0.01兆円に丸めた値からの 500億円ではない）。1440px・ライトでは、56項目すべてを1つずつ確かめる
 *   ・当たったのが定例の発表だけのことば：「見つからない」と言わず、「定例の発表も出す」を押せる
 *   ・法案と予算の案件の結果を開くと、その案件（またはその案件のいちばん新しい動き）が開いた画面に行く
 *   ・ことばが空で絞り込みだけのアドレスは、何も付かない形に直る
 *   ・キーボード：箱から Tab で絞り込みへ、フォーカスの枠が見える。390px では、フォーカスした所が下のタブの帯に隠れない
 *   ・390px：注意書きの開閉・一覧へのリンクは、指で押せる高さ（44px）
 *   ・小さい文字の色の差（4.5:1 以上。何も打っていないとき・結果・見つからないとき）
 *   ・字の大きさと太さ（状態のことばは太く16px から）、欄と「さがす」のボタンの高さ、押せる範囲（44px から）、「もう一度読み込む」
 * そのほか：事業・支出先・国のデータが無いとき・読み込めないとき（どちらも「読み込めませんでした」：1つのまとまりにまとめる）
 *          （もう一度読み込む。読めたら、フォーカスはその種類の見出しへ）、何万字のことば（アドレスで来ても、貼っても、
 *          はじめの500文字でさがし、そう言う。見出し・読み上げ・ことばを減らす札は、はじめの40文字と「…」
 *          だけを引く）、ほかの幅（いちばん狭い幅と、形の変わるところ：scripts/lib/steps.cjs の MORE_WIDTHS）でのはみ出し
 *          （320px・390px は、読み込めなかったとき・ファイルが無いときの最初の画面も。「もう一度読み込む」は折り返して、
 *          44px の高さで、文字がボタンの内側の余白に食いこまない）、動きを減らす設定。
 *          公募の動きの行：同じ公募の制度に締切より前の手順の期限があれば、時計を期限の前の日と次の日にして、
 *          状態のことば「公募中」と、行の左の「あと…日」・締切の日に続けて、期限までは「…まで（あと…日）」、過ぎたら「依頼済みの人だけ」
 *          （制度の行と同じことば）。
 *          政策の動きの行の段階：段階の無い制度の発表は発表元だけ（段階の印も無い）、閣議で決めた制度の案件は段階の印のことばが
 *          データの段階の呼び名（決める前の段階は言わない）、
 *          閣議で配っただけの資料は発表元だけ（定例の発表も出す、で見る）。
 *          法案の2つの行（政策の動きの行と法案と予算の案件の行。320px・1440px、ライト・ダーク）：止まった法案は、どちらの行の点も同じ止まった形、
 *          成立の日が記録に無い法案は、どちらの行の日付も「最後の記録」の日で、段階の印に「日付は未記録」。成立の日のある法案は、
 *          どちらの行も成立の日（成立のあとに閣議で公布を決めた法律でも、閣議の日ではない）。
 *          同じ件の2つの知らせ（別の情報源が出した同じ件の動き。320px・1440px、ライト・ダーク）：締切を記録しているのが片方だけでも、
 *          2つの行は同じ状態のことばと同じ締切。
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。代わりの書体（書体のスタイルシートを空で答える）でも、
 * 320px と 1440px で、はみ出しをもう一度見回す。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const faces = require('./lib/faces.cjs');
const cases = require('./lib/cases.cjs');
const { BASE, SHOTS, SIZES, SCHEMES, check, skip, inPart, tally, failures, skipped, useFaces, getJson, stopOf } = require('./lib/kit.cjs');
const { pinFrom } = require('./lib/pin.cjs');
const { COL, MORE_WIDTHS, STEP, widths } = require('./lib/steps.cjs');
// 日付と年度の書き方の決まり（docs/dates.md）を、画面の関数とは別に書いたもの
const forms = require('./date-forms.cjs');

const BARE = process.env.YUKUE_URL_BARE || '';
/** 確かめるところ（YUKUE_SEARCH_ONLY。無ければ全部） */
const ONLY = (process.env.YUKUE_SEARCH_ONLY || '').split(',').filter(Boolean);
const BLOCKS = ['main', 'more', 'words', 'widths', 'fail', 'late', 'long', 'rows'];
const want = name => !ONLY.length || ONLY.includes(name);
// 知らない名前では、何も確かめずに「失敗0件」にしない
if (ONLY.some(n => !BLOCKS.includes(n))) {
  console.error(`YUKUE_SEARCH_ONLY に、知らない名前があります：${ONLY.filter(n => !BLOCKS.includes(n)).join('、')}（書ける名前：${BLOCKS.join('、')}）`);
  process.exit(1);
}
/** 形の変わるところの両側と、いちばん狭い幅・広い幅 */
const WIDTHS = widths(...MORE_WIDTHS);
/** いくつもの種類に当たることば（下で、実際のデータで当たる種類の数を確かめる） */
const WORD = '医療';
const NOTHING = 'あいうえおかきくけこ';
// 3つがそろうものは無く、1つ減らすと見つかることば（市の名前を含む）
const TOWN = '横浜市 子ども 手当';
const CORP = '7010005013337';
const CORP_TYPED = '７０１０－００５０－１３３３７';
const MINISTRY = '国土交通省';
/** 当たるのが定例の発表だけかもしれないことば（データで確かめて、そうなっているものを使う） */
const NOISE_CANDIDATES = ['大臣記者会見', '答弁書', '表敬', '採用情報'];
/** どの種類を並べるか（lib/search/types.ts の SEARCH_KINDS と KIND_NAMES） */
const KINDS = [
  ['updates', '政策の動き'],
  ['matters', '法案と予算の案件'],
  ['programs', '制度・補助金'],
  ['budget', '予算の項目'],
  ['projects', '事業'],
  ['payees', '支出先'],
  ['datasets', '国のデータの目録']
];
/** 画面の時計の「いま」（集めたデータの、いちばん新しい日時の1分あと。run で決める） */
let NOW = null;

const numOf = t => Number(String(t).replace(/[^\d]/g, ''));
const yen = n => n.toLocaleString('ja-JP');

/** 画面と同じそろえ方（全角・半角、大文字・小文字、カタカナ・ひらがな） */
const fold = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
/** 画面が同じことばとみなす書き方（「子ども」は「子供」「こども」でも。yukue/shared/spellings.ts とは別に書いたもの） */
const KIDS = ['子ども', 'こども', '子供'];
const formsOf = t => (KIDS.some(k => t.includes(k)) ? KIDS.map(k => t.replace(/子ども|こども|子供/g, k)) : [t]);
/** そろえた文の中で、ことばが書いてある所。3文字までの英字のことば（「DX」「5G」）は、ほかの英字（数字のとなりは数字）が続かない所だけ。終わりの s と、「DXSaaS」の SaaS は、あってもよい */
const placesOf = (text, t) => {
  if (/^(?=.*[a-z])[a-z0-9]{1,3}$/.test(t)) return [...text.matchAll(new RegExp(`(?<!${/^[a-z]/.test(t) ? '[a-z]' : '[0-9]'})${t}${/[a-z]$/.test(t) ? '(?=(?:s|saas)?(?![a-z]))' : '(?![0-9])'}`, 'g'))].map(m => m.index);
  const out = [];
  for (let i = text.indexOf(t); i >= 0; i = text.indexOf(t, i + 1)) out.push(i);
  return out;
};

/** 本文の中のものが、本文の外（左右）にはみ出していないか。はみ出したものを最大5つ返す */
const outside = page =>
  page.evaluate(() => {
    const main = document.querySelector('#main');
    const box = main.getBoundingClientRect();
    const out = [];
    for (const el of document.querySelectorAll('#v-search *')) {
      const r = el.getBoundingClientRect();
      // 種類の切りかえは、電話の幅では横に流れる1列（その中の、いま見えていない種類は、外にあってよい。列そのものは見る）
      if (!r.width || !r.height || (el.closest('.sx-kinds .k-local') && !el.matches('.k-local') && getComputedStyle(el.closest('.k-local')).overflowX !== 'visible')) continue;
      if (r.right > box.right + 1 || r.left < box.left - 1) out.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.left)}-${Math.round(r.right)} / ${Math.round(box.left)}-${Math.round(box.right)}`);
      if (out.length >= 5) break;
    }
    return out;
  });

async function newPage(browser, opts, routeFn, base = BASE) {
  const context = await browser.newContext({ deviceScaleFactor: 1, locale: 'ja-JP', ...opts });
  if (NOW != null) await context.clock.install({ time: NOW });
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
      // 読み上げだけの文（.sr：何を読み直すか）は、画面に描かれないので測らない
      const texts = [...b.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim());
      const rects = texts.flatMap(n => { const range = document.createRange(); range.selectNodeContents(n); return [...range.getClientRects()]; });
      return {
        t: b.textContent.trim(),
        ws: s.whiteSpace,
        h: Math.round(r.height),
        inside: rects.length > 0 && rects.every(t => t.left >= r.left + parseFloat(s.paddingLeft) - 1 && t.right <= r.right - parseFloat(s.paddingRight) + 1)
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
  await page.waitForSelector('#v-search .sx-kinds');
  await page.fill('#sxQ', '');
  await page.waitForSelector('#sx-land');
}

/** 欄の字は先に変わり、結果はそのあとに来る。帯（長いことばは、支える文）が q を引くまで待つ（前のことばの結果や件数を読まない） */
const answered = (page, q) =>
  page.waitForFunction(w => (document.querySelector('#v-search .k-band')?.textContent ?? '').replace(/\s+/g, ' ').includes(`「${w}`), [...q.replace(/\s+/g, ' ').trim()].slice(0, 20).join(''));
const waitLoaded = page =>
  page.waitForFunction(() => !document.querySelector('#v-search .sx-list>.is-loading, #v-search .sx-wait.is-loading') && ![...document.querySelectorAll('#v-search .sx-kinds .n')].some(n => n.textContent.startsWith('…')), null, { timeout: 20000 });

/** 押したものが消えたあとの、フォーカスのある所：出た結果の、最初の見出しか */
const atHead = page =>
  page.evaluate(() => {
    const at = document.activeElement;
    const head = document.querySelector('#v-search .k-sec h2');
    return { ok: !!head && at === head && scrollY === 0, at: at ? `${at.tagName} ${at.textContent.slice(0, 20)}` : '', head: head ? head.textContent.slice(0, 20) : '', y: scrollY };
  });

/** 帯の種類の切りかえ：id・名前・数の字（読み上げのことば sr を除く）・押された状態か */
const kindsOf = page =>
  page.$$eval('#v-search .sx-kinds button', bs =>
    bs.map(b => {
      const n = b.querySelector('.n');
      const sr = n.querySelector('.sr');
      return { id: b.id.replace('sx-k-', ''), name: b.textContent.slice(0, b.textContent.length - n.textContent.length), n: n.textContent.slice(0, n.textContent.length - (sr ? sr.textContent.length : 0)), sr: sr ? sr.textContent : '', on: b.getAttribute('aria-pressed') === 'true' };
    })
  );
/** 帯の答えの1文と、その中の大きな数、支える文 */
const bandOf = page =>
  page.$eval('#v-search .k-band', b => ({
    ans: b.querySelector('.k-ans').textContent,
    n: (b.querySelector('.k-ans .n') || { textContent: '' }).textContent,
    sup: [...b.querySelectorAll('p.k-sup')].map(p => p.textContent)
  }));

/**
 * 行の左に出す「いつまで」（lib/due.ts の dueView と同じ決まりを、別に書いたもの）：きょう・あした・あとN日（99日まで）・それより先は日付そのもの。
 * 下に日付（時刻 time が分かれば、それも）と「まで」
 */
function dueText(deadline, day, time = '') {
  const n = Math.round((Date.parse(deadline + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / 86400000);
  const date = forms.dayText(deadline, day) + time;
  if (n > 99) return `${date}まで`;
  return `${n === 0 ? 'きょう' : n === 1 ? 'あした' : `あと${n}日`}${date}まで`;
}
/** 行 1つの中身：左（いつまで・段階）、題、題の下、日付や「あとN日」のうち、途中で折れたもの。行が無ければ null */
const rowParts = (page, href) =>
  page.evaluate(h => {
    const a = document.querySelector(`#v-search .sx-row a.k-go[href="${h}"]`);
    if (!a) return null;
    const li = a.closest('li');
    const flat = t => t.replace(/\s+/g, ' ').trim();
    const of = q => flat((li.querySelector(q) || {}).textContent || '');
    // 日付（「12月15日（火）」）・「あと11日」・「（あと1日）」が、2行に割れていないか。文は、いくつもの文字の入れ物に分かれている
    const broken = [];
    let dates = 0;
    for (const box of li.querySelectorAll('.k-days, .k-date, .sx-c > *')) {
      const nodes = [];
      const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      let all = '';
      while (w.nextNode()) if (!w.currentNode.parentElement.closest('.sr')) { nodes.push([w.currentNode, all.length]); all += w.currentNode.data; }
      const at = i => { const k = nodes.findLast(([, from]) => from <= i); return [k[0], i - k[1]]; };
      for (const m of all.matchAll(/\d+月\d+日(（.）)?|（?あと\d[\d,]*日）?/g)) {
        const r = document.createRange();
        const [n0, o0] = at(m.index);
        const [n1, o1] = at(m.index + m[0].length - 1);
        r.setStart(n0, o0);
        r.setEnd(n1, o1 + 1);
        dates++;
        // 大きな数字と小さな字が並ぶ「あと11日」は、四角の上がそろわない。となりの四角と縦に重ならないものがあれば、行が割れている
        const rs = [...r.getClientRects()].filter(q => q.width > 0).sort((x, y) => x.top - y.top);
        if (rs.some((q, i) => i > 0 && q.top >= rs[i - 1].bottom - 2)) broken.push(m[0]);
      }
    }
    const sub = [...li.querySelectorAll('.sx-c > *')].map(e => flat(e.textContent));
    return {
      due: flat(of('.sx-when > .k-days') + of('.sx-when > .k-days ~ .k-date')),
      chips: [...li.querySelectorAll('.sx-when .sg .up-st')].map(x => x.textContent.trim()),
      word: of('.sx-when .sg .sg-w'),
      stages: li.querySelectorAll('.sx-when .sg').length,
      dots: li.querySelectorAll('.sx-when .sg .sg-d i').length,
      sub,
      c: of('.sx-c'),
      all: flat(li.textContent),
      dates,
      broken
    };
  }, href);

async function run() {
  const updates = await getJson('updates/latest.json');
  // どの文脈の時計も、集めたデータのいちばん新しい日時から進める（lib/pin.cjs）。締切が先にあることを前提にする確かめが、確かめた日で結果を変えないように
  NOW = await pinFrom(getJson);
  if (NOW != null) console.log(`画面の時計は、データの日時に合わせます：${new Date(NOW).toISOString()}`);
  // データの日（日本時間）。データの日に無い種類の項目を作るときの日付の基にする（cases.cjs）
  const dataDay = new Date(Date.parse(updates.generatedAt) + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const matters = await getJson('matters.json');
  const payees = await getJson('rs/payees.json');
  const index = await getJson('rs/index.json');
  const catalog = await getJson('catalog/datasets.json');
  const budget = await getJson('budget/fy2026.json');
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
    const row = page.locator(`#v-search .sx-g:has(#sx-g-budget) a.k-go[href="${href}"]`).first();
    await row.waitFor({ timeout: 5000 }).catch(() => {});
    if (!(await row.count())) return null;
    return row.locator('xpath=ancestor::li[1]').locator('.k-amt').evaluate(el => el.textContent.replace(/\s+/g, ''));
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
  // 人が書いた動きは、変わること（changes）の名前・ほかの呼び方・説明でも見つかる
  const inChanges = u => (u.changes || []).map(c => JSON.stringify(c)).join(' ');
  const noiseHay = u => fold([u.title, u.originalTitle, u.ministry, u.summary, u.amount, inChanges(u)].join(' '));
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
  const F = await faces.prepare(browser, { bases: [BASE, BARE], check, skip });
  useFaces(F.settle);
  const summary = [];
  const metrics = [];

  for (const size of want('main') ? SIZES : []) {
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
      const atNow = () => atHead(page);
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
      const tiles = await page.$$eval('#v-search .sx-list > li', els => els.map(e => ({ t: e.querySelector('h3').textContent, n: (e.querySelector('.sx-n .k-days') || { textContent: '' }).textContent })));
      check(where, '7種類の行（決まった順に）', JSON.stringify(tiles.map(t => t.t)) === JSON.stringify(KINDS.map(k => k[1])), tiles);
      check(where, 'どの種類にも件数がある（大きなデータも読み込めたら出る）', tiles.every(t => /^[\d,]+件$/.test(t.n)), tiles);
      const nOf = name => numOf((tiles.find(t => t.t === name) || { n: '' }).n);
      const land = await bandOf(page);
      check(where, '帯の答え：さがせる種類の数は、下の行の数', numOf(land.n) === tiles.length && land.ans.startsWith('国の情報を'), land);
      check(where, '事業の件数が、データと同じ', nOf('事業') === index.projects.filter(p => p.id && p.n).length, nOf('事業'));
      check(where, '支出先の件数が、データと同じ', nOf('支出先') === payees.items.length, nOf('支出先'));
      check(where, '国のデータの件数が、データと同じ', nOf('国のデータの目録') === catalog.items.length, nOf('国のデータの目録'));
      check(where, '政策の動きの件数は、定例の発表を除いた数', nOf('政策の動き') === updates.items.filter(u => !u.noise).length, nOf('政策の動き'));
      const examples = await page.$$eval('#v-search .sx-ex a.lnk', els => els.map(e => ({ t: e.textContent, h: e.getAttribute('href') })));
      check(where, 'ことばの例が3つ以上、どれも #search/ことば', examples.length >= 3 && examples.every(e => e.h === '#search/' + encodeURIComponent(e.t)), examples);
      check(where, '出典のリンク（新しいタブ）', (await page.locator('#v-search .sx-srcs a.srcl[target="_blank"]').count()) >= 2, undefined);
      // 見出しの名前は題だけ（「いまの件数」は見出しの下の1行。読み上げの見出しの一覧に、補いの一言を入れない）
      {
        const what = page.locator('#v-search').getByRole('heading', { level: 2, name: /ここでまとめてさがせるもの/ });
        const m = /^- heading "(.*)" \[level=2\]/.exec((await what.count()) === 1 ? await what.ariaSnapshot() : '');
        const name = m ? m[1] : '';
        const inner = await page.locator('#v-search #sx-what small, #v-search #sx-what .k-note').count();
        const note = await page.locator('#sx-land .k-side > .k-note').allInnerTexts();
        check(where, '最初の画面の見出しの名前は題だけ（「いまの件数」は見出しの下に）', name === 'ここでまとめてさがせるもの' && inner === 0 && JSON.stringify(note) === JSON.stringify(['いまの件数']), { name, inner, note });
      }
      check(where, '開いただけ（ことばの無い #search）では、大きなデータを読まない（件数は収集の記録から）', Object.values(bigReads).every(n => n === 0), bigReads);
      await noOverflow('何も打っていないとき');
      const askBox = await page.evaluate(() => [...document.querySelectorAll('#v-search .k-ask .inp, #v-search .k-ask .btn')].map(e => e.getBoundingClientRect()).map(r => ({ top: Math.round(r.top), h: Math.round(r.height) })));
      check(where, '欄の「さがす」ボタンは、欄と同じ高さで、並んでいる（44px 以上）', askBox.length === 2 && askBox[0].h === askBox[1].h && askBox[0].top === askBox[1].top && askBox[0].h >= 44, askBox);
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
      await page.waitForSelector('#sx-land');
      check(where, '送ったあと「戻る」で、最初の画面（箱は空）', (await inputValue()) === '' && (await page.locator('#v-search .sx-list > li').count()) === 7 && (await page.locator('#v-search .sx-kinds').count()) === 0, await inputValue());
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
      const kinds1 = await kindsOf(page);
      check(where, '種類の切りかえ：すべてと7種類が、決まった順に並ぶ（0件の種類も、件数つきで）', JSON.stringify(kinds1.map(k => k.name)) === JSON.stringify(['すべて', ...KINDS.map(k => k[1])]) && kinds1.every(k => /^[\d,]+$/.test(k.n) && k.sr === '件') && kinds1[0].on && kinds1.slice(1).every(k => !k.on), kinds1);
      const sumKinds = kinds1.slice(1).reduce((a, k) => a + numOf(k.n), 0);
      check(where, '「すべて」の件数は、種類ごとの件数の合計', numOf(kinds1[0].n) === sumKinds && sumKinds > 0, kinds1.map(k => k.n));
      const band1 = await bandOf(page);
      check(where, '帯の答え：「ことば」に合うものは、何件か（種類ごとの件数の合計と同じ）', band1.ans === `「${WORD}」に合うものは、${yen(sumKinds)}件。`, band1);
      const secs1 = await page.$$eval('#v-search .sx-g', els => els.map(e => ({ id: e.id.replace('sx-s-', ''), n: (e.querySelector('.k-cnt') || { textContent: '' }).textContent })));
      check(where, 'まとまりの件数は、帯の種類の件数と同じ。0件の種類は、まとまりにしない', secs1.length > 0 && kinds1.slice(1).every(k => { const g = secs1.find(x => x.id === k.id); return numOf(k.n) ? !!g && g.n === `${k.n}件` : !g; }), { secs1, kinds: kinds1.map(k => `${k.id} ${k.n}`) });
      const rowsFirst = await page.$$eval('#v-search .sx-g:not(.sx-wait) .sx-rows', els => els.map(e => e.children.length));
      check(where, 'まとまりの行は、はじめ5件まで', rowsFirst.every(n => n >= 1 && n <= 5), rowsFirst);
      await page.waitForTimeout(1100);
      const said = await page.locator('#v-search [role="status"]').textContent();
      check(where, '打ち終わると、件数を読み上げる', said.startsWith(`${WORD}：`) && said.includes('件見つかりました'), said);
      // 金額の行には、金額と、額の長さの線（行の下の線 .k-line。長さは行の --l）
      const lined = await page.$$eval('#v-search .sx-g:is(#sx-s-projects, #sx-s-payees, #sx-s-budget)', els =>
        els.map(g => ({ id: g.id, rows: [...g.querySelectorAll('.sx-rows > li')].map(li => ({ amt: (li.querySelector('.k-amt') || { textContent: '' }).textContent, line: li.querySelector('.k-line') ? parseFloat(li.style.getPropertyValue('--l')) : null })) }))
      );
      check(where, '事業・支出先の行に、金額と、額の長さの線', ['sx-s-projects', 'sx-s-payees'].every(id => lined.some(g => g.id === id && g.rows.some(r => /円$/.test(r.amt) && r.line > 0))) && lined.every(g => g.rows.every(r => (r.line === null) === !/円$/.test(r.amt))), lined);
      // 円の金額は、広い幅では右はしがそろう（けたをくらべられるように。「事業と支出先」の行と同じ）
      const ends = await page.$$eval('#v-search .sx-g:is(#sx-s-projects, #sx-s-payees)', els => els.map(g => [...new Set([...g.querySelectorAll('.sx-yen')].map(e => Math.round(e.getBoundingClientRect().right)))]));
      check(where, '事業・支出先の行の金額は、右はしがそろう', ends.length === 2 && ends.every(xs => size.width < 720 || xs.length === 1), ends);
      check(where, '国のデータは、新しいタブで公式のページを開く', (await page.locator('#v-search .sx-g:has(#sx-g-datasets) .sx-row a.k-go[target="_blank"][rel="noopener"][href^="https://data.e-gov.go.jp/data/dataset/"]').count()) > 0, undefined);
      check(where, '線は読み上げない', (await page.locator('#v-search .k-line:not([aria-hidden="true"])').count()) === 0, undefined);
      // 線は、出ている行の中のいちばん大きい金額にそろう（どの金額のまとまりにも、いっぱいの線が1本ある）
      const lineMax = lined.map(g => Math.max(...g.rows.map(r => r.line || 0)));
      check(where, '金額の線は、出ている行の中でそろう', lineMax.length >= 2 && lineMax.every(x => x === 100), lineMax);
      // 出典：予算の項目・政策の動き・制度と補助金・事業・支出先・国のデータの、どのまとまりにも公式のページへのリンク
      const srcMissing = await page.$$eval('#v-search .sx-g:not(.sx-wait)', els =>
        els.filter(g => g.querySelector('.sx-rows')).filter(g => !g.querySelector('.sx-gn a.srcl[target="_blank"][href^="https://"]')).map(g => g.querySelector('.sx-gh').textContent)
      );
      check(where, '結果のどのまとまりにも、出典のリンク（新しいタブ）', srcMissing.length === 0, srcMissing);
      await noOverflow(`「${WORD}」の結果`);
      const lc1 = await lowContrast(page);
      check(where, `小さい文字の色の差が 4.5:1 以上：「${WORD}」の結果`, lc1.length === 0, lc1);
      // 制度と補助金の受付の状態（受付中など）は、太い字のことば（色の札にしない）。左の大きな数の横で、読める大きさ
      const stLook = await page.$$eval('#v-search .sx-g:has(#sx-g-programs) .sx-rows > li', els => els.map(li => { const b = li.querySelector('.sx-c > b'); const w = li.querySelector('.sx-when .is-word'); const e = b || w; const cs = e && getComputedStyle(e); return { t: e && e.textContent, px: cs && parseFloat(cs.fontSize), w: cs && cs.fontWeight, bg: cs && cs.backgroundColor }; }));
      if (stLook.length) check(where, '制度と補助金の行：受付の状態を、太い字のことばで言う（16px 以上、色の地を敷かない）', stLook.every(x => !!x.t && x.px >= 16 && x.w === '700' && x.bg === 'rgba(0, 0, 0, 0)'), stLook);
      else skip(where, '制度と補助金の行：受付の状態を、太い字のことばで言う', `「${WORD}」に当たる制度と補助金が、データに無い`);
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
          const running = textOf('#v-search .k-sup, #v-search .sx-x, #v-search .k-fold summary, #v-search .k-note, #v-search .sx-note, #v-search .sx-none');
          return { all: all.length, running: running.length, height: document.documentElement.scrollHeight, vh };
        });
        metrics.push({ where, ...m, viewports: +(m.height / m.vh).toFixed(1) });
      }

      /* ---------- もっと見る ---------- */
      const firstGroup = page.locator('#v-search .sx-g:has(.sx-more)').first();
      const moreId = await firstGroup.locator('.sx-gh').getAttribute('id');
      const before5 = await firstGroup.locator('.sx-rows > li').count();
      const total = numOf(await firstGroup.locator('.k-cnt').innerText());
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
      await page.click('#sx-k-projects');
      await page.waitForFunction(() => location.hash.includes('k=projects'));
      check(where, '絞り込みはアドレスに入り、履歴を1つ積む', (await histLen()) === hBefore + 1, { hBefore, after: await histLen() });
      check(where, '絞り込むと、その種類のまとまりだけ', (await groups()).length === 1 && (await groups())[0].startsWith('事業'), await groups());
      const projTotal = numOf(await page.locator('#v-search .sx-g .k-cnt').innerText());
      check(where, '1つの種類だけなら、はじめ30件', (await page.locator('#v-search .sx-rows > li').count()) === Math.min(30, projTotal), undefined);
      const kinds2 = await kindsOf(page);
      check(where, '押した種類だけが押された状態で、ほかの種類の件数は、そのまま見える', kinds2.filter(k => k.on).map(k => k.id).join() === 'projects' && JSON.stringify(kinds2.map(k => [k.id, k.n])) === JSON.stringify(kinds1.map(k => [k.id, k.n])), kinds2);
      const band2 = await bandOf(page);
      check(where, '帯の答えも、その種類の件数になる', band2.ans === `「${WORD}」に合う事業は、${kinds1.find(k => k.id === 'projects').n}件。` && numOf(band2.n) === projTotal, band2);
      check(where, '事業の一覧へのリンク（同じことば）', (await page.locator('#v-search a.sx-same').getAttribute('href')) === '#projects/q=' + encodeURIComponent(WORD), await page.locator('#v-search a.sx-same').getAttribute('href'));
      // 電話の幅では、種類の列は横に流れる。えらんだ種類は、いつも見えている所に来る
      const inSight = await page.$eval('#v-search .sx-kinds [aria-pressed="true"]', b => { const r = b.getBoundingClientRect(); const c = b.closest('.k-local').getBoundingClientRect(); return r.left >= Math.max(0, c.left) - 1 && r.right <= Math.min(innerWidth, c.right) + 1; });
      check(where, 'えらんだ種類は、横に流れる列の中でも見えている', inSight, undefined);
      await noOverflow('1つの種類');
      await shot('search-filtered');

      // 読み込み直しても、ことばと絞り込みはそのまま
      await page.reload();
      await page.waitForSelector('#v-search');
      await waitLoaded(page);
      check(where, '読み込み直しても、ことばはそのまま', (await inputValue()) === WORD, await inputValue());
      check(where, '読み込み直しても、絞り込みはそのまま', (await kindsOf(page)).filter(k => k.on).map(k => k.id).join() === 'projects', undefined);

      // 事業の結果を開いて、戻る
      const firstRow = page.locator('#v-search .sx-rows a.k-go').first();
      const rowHref = await firstRow.getAttribute('href');
      await firstRow.click();
      await page.waitForFunction(h => location.hash === h, rowHref);
      check(where, '事業の結果は #project/<6桁>', /^#project\/\d{6}$/.test(rowHref), rowHref);
      await page.goBack();
      await page.waitForSelector('#v-search');
      await waitLoaded(page);
      check(where, '戻ると、同じことば', (await inputValue()) === WORD, await inputValue());
      check(where, '戻ると、同じ絞り込みと同じ結果', (await groups()).length === 1 && (await page.locator('#v-search .sx-rows a.k-go').first().getAttribute('href')) === rowHref, undefined);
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
      await answered(page, CORP_TYPED);
      await page.waitForFunction(() => document.querySelector('#v-search .sx-g .sx-gh'));
      await waitLoaded(page);
      if (corp) {
        const top = await page.locator('#v-search .sx-g').first().innerText();
        check(where, '法人番号（全角・区切りつき）で、その支出先がいちばん上', top.startsWith('支出先') && top.replace(/\s/g, '').includes(corp.n.replace(/\s/g, '')), top.slice(0, 80));
        check(where, '支出先の行き先は #payee/<法人番号>', (await page.locator('#v-search .sx-g').first().locator('a.k-go').first().getAttribute('href')) === `#payee/${CORP}`, undefined);
      } else skip(where, '法人番号（全角・区切りつき）で、その支出先がいちばん上', `支出先のデータに、法人番号 ${CORP} の支出先が無い`);

      /* ---------- 見つからないとき ---------- */
      await page.fill('#sxQ', NOTHING);
      await page.waitForSelector('#v-search .sx-nohit');
      await waitLoaded(page);
      const nh = await page.locator('#v-search .sx-nohit').innerText();
      const band0 = await bandOf(page);
      check(where, '見つからないと伝え、さがしたものを言う（0 を大きな数にしない）', band0.ans === `「${NOTHING}」に合うものは、ありませんでした。` && band0.n === '' && nh.includes('7種類') && KINDS.every(k => nh.replace(/\s/g, '').includes(k[1])), { band0, nh });
      check(where, '0件の種類も、どれも 0 と出す', (await kindsOf(page)).length === 8 && (await kindsOf(page)).every(k => k.n === '0'), await kindsOf(page));
      await noOverflow('見つからないとき');
      const lc2 = await lowContrast(page);
      check(where, '小さい文字の色の差が 4.5:1 以上：見つからないとき', lc2.length === 0, lc2);
      await shot('search-nothing');
      await page.fill('#sxQ', `${WORD} ${NOTHING}`);
      await page.waitForSelector('#v-search .sx-nohit .chips a.chip');
      const fewerOf = () => page.$$eval('#v-search .sx-nohit .chips a.chip', els => els.map(e => ({ text: e.childNodes[0].textContent, n: Number((e.querySelector('small') || { textContent: '' }).textContent.replace(/[^\d]/g, '')) })));
      const fewer = await fewerOf();
      check(where, '2語なら、残りの1語でさがすリンク。見つからないことばは出さない', fewer.map(f => f.text).join('|') === WORD && fewer[0].n > 0, fewer);
      // 3語：1つ減らした残りのことばで、見つかるものだけ。押すと、そのことばの結果で、件数は札のとおり
      await page.fill('#sxQ', TOWN);
      await page.waitForFunction(t => document.querySelector('#v-search .sx-nohit') && [...document.querySelectorAll('#v-search .sx-nohit .chips a.chip')].every(a => a.childNodes[0].textContent !== t), WORD);
      const three = await fewerOf();
      const drops = TOWN.split(' ').map((_, i, w) => w.filter((_, k) => k !== i).join(' '));
      const help = await page.locator('#v-search .sx-nohit').innerText();
      check(where, `「${TOWN}」：ことばを1つ減らすと見つかるものだけを、減らした残りのことばの名前で`, help.includes('ことばを1つ減らす') && three.length > 0 && three.every(f => drops.includes(f.text) && f.n > 0), three);
      check(where, `「${TOWN}」：市区町村の制度は、Jグランツの補助金のほかは載せていないと言う`, help.replace(/\s/g, '').includes('市区町村の制度は、Jグランツに出ている補助金のほかは、載せていません。お住まいの市区町村のページで確かめてください。'), help);
      await shot('search-fewer');
      await page.locator('#v-search .sx-nohit .chips a.chip').first().click();
      await page.waitForSelector('#v-search .sx-g');
      const went = { q: await page.inputValue('#sxQ'), n: Number(String((await kindsOf(page))[0].n).replace(/,/g, '')) };
      check(where, '札を押すと、残りのことばで開き、「すべて」の件数は札のとおり', went.q === three[0].text && went.n === three[0].n, { went, three });
      check(where, '札は消えるので、フォーカスは、出た結果の最初の見出しへ（ページは上から）', (await atNow()).ok, await atNow());
      // 短いカタカナのことば：長いことばの一部に当たっただけのものは、あとに。そう言う1文（ひらがなで書いてあるものもあれば「カタカナの…」「ほとんどは」）。
      // どのことばに1文が出るかは、データの日でちがう
      const tills = [];
      for (const w of ['レジ', 'カメラ', 'ドア', 'ネジ']) {
        await page.fill('#sxQ', w);
        await answered(page, w);
        await waitLoaded(page);
        tills.push({ w, ...(await page.evaluate(() => ({ say: (document.querySelector('#v-search .sx-short')?.textContent ?? '').replace(/[\s\u200b]/g, ''), first: document.querySelector('#v-search .sx-g .sx-rows > li')?.textContent ?? '', wide: document.documentElement.scrollWidth > innerWidth }))) });
      }
      const LONGER = '(?:「[ァ-ヶー]+」)*(?:など、)?長いことばの一部(?:に入っているもの)?です。$';
      const saidWell = ({ w, say, first }) =>
        new RegExp(`^「${w}」だけのことば(?:があるのは[\\d,]+件で、先に並べています。ほかは|は、見つかりませんでした。下は)、${LONGER}`).test(say) ||
        new RegExp(`^カタカナの「${w}」だけのことば(?:があるのは[\\d,]+件で、先に並べています。ほかの|は、見つかりませんでした。)ほとんどは、${LONGER}`).test(say)
          ? !say.includes('先に並べて') || new RegExp(`(?<![ァ-ヶー])${w}(?![ァ-ヶ])`).test(first)
          : false;
      const spoken = tills.filter(t => t.say);
      check(where, '短いカタカナのことば（「レジ」）：「クレジット」のような長いことばの一部に当たっただけなら、そう言う。「先に並べています」と言えば、いちばん上の行に、そのことばがある', spoken.length > 0 && spoken.every(saidWell) && tills.every(t => t.first && !t.wide), tills);

      /* ---------- 府省の名前・当初予算の無い事業 ---------- */
      await page.fill('#sxQ', MINISTRY);
      await answered(page, MINISTRY);
      await page.waitForFunction(() => document.querySelector('#v-search .sx-g .sx-gh'));
      await waitLoaded(page);
      const mOrder = await page.$$eval('#v-search .sx-g:not(.sx-wait) .sx-gh', els => els.map(e => e.id));
      check(where, `「${MINISTRY}」：事業のまとまりが、名前の同じ支出先より先`, mOrder.indexOf('sx-g-projects') >= 0 && (mOrder.indexOf('sx-g-payees') < 0 || mOrder.indexOf('sx-g-projects') < mOrder.indexOf('sx-g-payees')), mOrder);
      const mCtx = await page.$$eval('#v-search .sx-g:has(#sx-g-projects) .sx-c', els => els.map(e => e.textContent));
      check(where, `「${MINISTRY}」：事業はその府省のもの`, mCtx.length > 0 && mCtx.every(t => t.startsWith(MINISTRY)), mCtx);
      const zero = index.projects.find(p => p.id && p.n && p.b <= 0);
      if (zero) {
        await page.fill('#sxQ', zero.id);
        await answered(page, zero.id);
        await page.waitForSelector('#v-search .sx-g:has(#sx-g-projects) .sx-row a.k-go');
        const zr = await page.locator('#v-search .sx-g:has(#sx-g-projects) .sx-row').first().innerText();
        check(where, '当初予算の無い事業は「0円」ではなく「当初予算なし」、線も出さない', zr.includes('当初予算なし') && !/(^|\D)0円/.test(zr) && (await page.locator('#v-search .sx-g:has(#sx-g-projects) .k-line').count()) === 0, zr);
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
      await page.waitForSelector('#sx-land');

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
        await pg.waitForSelector('#v-search .sx-g:has(#sx-g-updates) .sx-rows a.k-go');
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
        await c.page.waitForSelector('#sx-land');
        await waitLoaded(c.page);
        await noiseCheck(c.page, noiseC.word);
        errors.push(...c.errors);
        await c.context.close();
      } else check(where, '定例の発表だけに当たることば（作った場合）：データから、作るもとの動きと、定例でない動きに当たらないことばが見つかる', false, undefined);

      /* ---------- 法案と予算の案件の結果を開く ---------- */
      if (matterPick) {
        await page.goto(BASE + '#search/' + encodeURIComponent(matterPick.title));
        await page.waitForSelector('#v-search .sx-g:has(#sx-g-matters) .sx-row a.k-go');
        // どの案件も、ウォッチの画面で開く（ウォッチ中なら wm-<ID>、まだなら wa-<ID> のカード）。同じ名前の案件が2つあっても、IDで行き先が決まる
        const mh = '#watch/' + encodeURIComponent(matterPick.id);
        const hrefs = await page.locator('#v-search .sx-g:has(#sx-g-matters) .sx-row a.k-go').evaluateAll(els => els.map(e => e.getAttribute('href')));
        check(where, `法案と予算の案件の結果は、どれもウォッチの画面のその案件へ行く（${matterPick.title}）`, hrefs.includes(mh) && hrefs.every(h => /^#watch\/./.test(h || '')), hrefs.slice(0, 5));
        const row = page.locator(`#v-search .sx-g:has(#sx-g-matters) a.k-go[href="${mh}"]`).first();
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
        check(where, `法案と予算の案件の結果（${matterPick.title}）を開くと、その案件の行が見える`, seen, mh);
        await page.goBack();
        await page.waitForSelector('#v-search');
      } else skip(where, '法案と予算の案件の結果は、どれもウォッチの画面のその案件へ行く', 'データに、ウォッチの候補に出ない、題の短い案件が無い');

      /* ---------- ことばが空で、絞り込みだけのアドレス ---------- */
      await page.goto(BASE + '#search/q=&k=projects');
      await page.waitForSelector('#sx-land');
      await page.waitForFunction(() => location.hash === '#search').catch(() => {});
      check(where, 'ことばが空なら、絞り込みはアドレスから外れる（最初の画面）', (await hash()) === '#search', await hash());

      /* ---------- キーボード ---------- */
      await page.fill('#sxQ', WORD);
      await page.waitForSelector('#v-search .sx-kinds button');
      await page.focus('#sxQ');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      const kb = await page.evaluate(() => {
        const el = document.activeElement;
        const s = getComputedStyle(el);
        return { id: el.id, outline: s.outlineStyle, width: s.outlineWidth, pressed: el.getAttribute('aria-pressed') };
      });
      check(where, '欄から Tab 2回で、種類の最初（すべて）へ。フォーカスの枠が見える', kb.id === 'sx-k-all' && kb.outline !== 'none' && kb.width !== '0px' && kb.pressed !== null, kb);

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
        // 指で押すもの：注意書きの開閉、一覧へのリンク、種類、定例の発表の切りかえ、出典。押せる高さは、広げた分（::after）も入れて、当たる所で測る
        const small = await page.$$eval('#v-search .sx-g :is(.k-fold summary, a.sx-same, .sx-note .lnk, .sx-more, .srcs a), #v-search .k-band :is(button, input)', els =>
          els
            .filter(e => e.checkVisibility())
            .map(e => {
              e.scrollIntoView({ block: 'center', inline: 'center' });
              const r = e.getBoundingClientRect();
              const x = Math.min(innerWidth - 2, Math.max(1, r.left + Math.min(r.width / 2, 20)));
              const mid = r.top + r.height / 2;
              const hit = y => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t)); };
              let a = 0;
              let b = 0;
              while (a < 40 && hit(mid - a - 1)) a++;
              while (b < 40 && hit(mid + b + 1)) b++;
              return { t: e.textContent.trim().slice(0, 12) || e.id, h: a + b + 1 };
            })
            .filter(x => x.h < 44)
        );
        check(where, '注意書きの開閉・一覧へのリンク・種類・出典は、指で押せる高さ（44px 以上）', small.length === 0, small);
      }

      summary.push({ where, errors: errors.length });
      check(where, 'コンソールにエラー・警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- 「もっと見る」：キーボード、ボタンが消えるとき、どの一覧とも同じ決まり（条件が変わったら最初から・「戻る」では広げたまま） ---------- */
  for (const [size, scheme] of want('more')
    ? [
        [SIZES[1], 'light'],
        [SIZES[0], 'dark']
      ]
    : []) {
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
      if (size.width < STEP.dock && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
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
        const a = row && row.querySelector('a.k-go');
        return { name: a ? a.getAttribute('href') : it.tagName + ':' + (it.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 24), off: Math.round(it.getBoundingClientRect().top - band) };
      }
      return null;
    };`);
    const TOP = '__topSig()';

    // 1. キーボードで押す：フォーカスは足した行の最初（見える所）、次の Tab は足した行の続き、読み上げは1回
    await open('#search/' + encodeURIComponent(WORD));
    // 足す行が2つ以上ある組で（足した行が1つだけなら、その次の Tab は一覧の外へ出る）
    const id1 = await page.evaluate(() => {
      const more = b => Number((/あと([\d,]+)件/.exec(b.textContent) || [0, '0'])[1].replace(/,/g, ''));
      return [...document.querySelectorAll('#v-search .sx-g .sx-more')].find(b => more(b) > 1).closest('.sx-g').querySelector('.sx-gh').id;
    });
    const grp = page.locator(`#v-search .sx-g:has(#${id1})`);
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
          const n = Number((sec.querySelector('.k-cnt') || { textContent: '' }).textContent.replace(/[^\d]/g, ''));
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
          const n = Number((sec.querySelector('.k-cnt') || { textContent: '' }).textContent.replace(/[^\d]/g, ''));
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
    const link4 = page.locator(`#v-search .sx-g:has(#${id4}) .sx-rows > li`).nth(Math.min(wide - 1, 22)).locator('a.k-go');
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
      const flowRow = page.locator('#v-search a.k-go[href^="#flow/"]').first();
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

  /*
   * ---------- いろいろなことば：帯の数・種類の数・さわれる行の数、印、アドレス ----------
   * 帯の数は、種類の数の合計で、行を全部広げたときの数。種類の数は、その種類だけにしたときの節の数と、広げた行の数。
   * 印（mark）は、打ったことば（ほかの書き方も。formsOf）に当たる所の全部で、それだけ（下の expectedMarks：画面の関数とは別に書いたもの）。
   * どの行にも、打ったことばの全部が見えている（題に無ければ、題の下に、当たった所の前後が出る）。
   * データの題に打ったことばの全部がある1件は、1つも落ちない
   */
  if (want('words')) {
    const orgs = new Map(catalog.orgs.map(o => [o.id, o.name]));
    const ministries = new Map(index.ministries.map(m => [m.id, m.name]));
    /** そろえたことばの、もとの文の中の場所（[始まり, 終わり) の並び。となり合うもの・重なるものはつなぐ） */
    const expectedMarks = (text, terms) => {
      const units = text.match(/[\s\S][\u3099\u309a\uff9e\uff9f]?/gu) || [];
      let folded = '';
      const from = [];
      let at = 0;
      for (const u of units) {
        const f = fold(u);
        for (let i = 0; i < f.length; i++) from.push([at, at + u.length]);
        folded += f;
        at += u.length;
      }
      const spans = [];
      for (const t of terms) for (const i of placesOf(folded, t)) spans.push([from[i][0], from[i + t.length - 1][1]]);
      spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const out = [];
      for (const [a, b] of spans) {
        const last = out[out.length - 1];
        if (last && a <= last[1]) last[1] = Math.max(last[1], b);
        else out.push([a, b]);
      }
      return out.map(([a, b]) => text.slice(a, b));
    };
    /** いま出ている行：行き先・題・題の印・抜き出しの印・見えている文 */
    const readRows = page =>
      page.$$eval('#v-search .sx-rows > li', ls =>
        ls.map(li => {
          // 続いている印は、1つの印として読む（文節の切れ目で分けて描くことがある）
          const marked = el => {
            if (!el) return null;
            const out = [];
            let open = false;
            const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            while (w.nextNode()) {
              const hit = !!w.currentNode.parentElement.closest('mark');
              if (hit && open) out[out.length - 1] += w.currentNode.data;
              else if (hit) out.push(w.currentNode.data);
              open = hit;
            }
            return { t: el.textContent, m: out };
          };
          const all = li.cloneNode(true);
          for (const e of all.querySelectorAll('.sr')) e.remove();
          return { href: li.querySelector('a.k-go').getAttribute('href'), title: marked(li.querySelector('.sx-t')), ex: marked(li.querySelector('.sx-x')), all: all.textContent };
        })
      );
    /** 1つの種類を、最後まで広げる */
    const openAll = async (page, id) => {
      const rows = () => page.locator(`#sx-s-${id} .sx-rows > li`).count();
      for (;;) {
        const more = page.locator(`#sx-s-${id} .sx-more`);
        if (!(await more.count())) return rows();
        const n = await rows();
        const rest = numOf(await more.locator('.sx-rest').innerText());
        await more.click();
        await page.waitForFunction(([i, k]) => document.querySelectorAll(`#sx-s-${i} .sx-rows > li`).length > k, [id, n]);
        const now = await rows();
        if (now - n !== Math.min(30, rest)) return `「あと${rest}件」を押したら ${now - n}件`;
      }
    };
    /** データのほうで、題にことばの全部がある1件の行き先（種類ごと。受付の終わる補助金のある「制度・補助金」は、まとめた行があるので見ない） */
    const inData = terms => {
      const has = t => terms.every(x => formsOf(x).some(f => placesOf(fold(t), f).length));
      return {
        updates: updates.items.filter(u => !u.noise && has(u.title)).map(u => `#updates/${encodeURIComponent(u.id)}`),
        matters: matters.items.filter(m => has(m.title)).map(m => `#watch/${encodeURIComponent(m.id)}`),
        budget: budgetItems.filter(b => has(b.name)).map(b => `#flow/${encodeURIComponent(b.id)}`),
        projects: index.projects.filter(p => p.id && p.n && has([p.n, ministries.get(p.m) || '', p.c].join('\n'))).map(p => `#project/${p.id}`),
        payees: payees.items.filter(c => has(c.n)).map(c => `#payee/${c.id}`),
        datasets: catalog.items.filter(d => has([d.t, orgs.get(d.o) || '', ...d.f].join('\n'))).map(d => `https://data.e-gov.go.jp/data/dataset/${encodeURIComponent(d.id)}`)
      };
    };
    /** 府省の名前と分類にも当たる種類は、件数までデータと同じ（題のほかの欄も、上で見ている） */
    const EXACT = ['budget', 'projects', 'payees', 'datasets'];
    const someProject = index.projects.find(p => p.id && p.n);
    const WORDS = [
      { q: WORD },
      { q: '子ども　教育', note: '2つのことば（全角の空白）' },
      { q: '年金 介護 医療', note: '3つのことば' },
      { q: 'ＤＸ', note: '全角', same: 'dx' },
      { q: 'デジタル', note: 'カタカナ' },
      { q: 'ﾃﾞｼﾞﾀﾙ', note: '半角のカタカナ', same: 'デジタル' },
      { q: 'でじたる', note: 'ひらがな', same: 'デジタル' },
      { q: 'コンピューター', note: '終わりの長音', same: 'コンピュータ' },
      { q: '補助金', note: '多くの動きに当たる' },
      { q: '（株）', note: 'かっこ' },
      { q: '2026', note: '数字' },
      { q: someProject.id, note: '予算事業ID', code: `#project/${someProject.id}` },
      ...(corp ? [{ q: CORP_TYPED, note: '法人番号', code: `#payee/${CORP}` }] : []),
      { q: matterPick ? matterPick.title : '税制', note: '長い題' },
      { q: 'A/B&C=50%+#?', note: '記号', none: true },
      { q: NOTHING, note: '見つからない', none: true }
    ];
    let hundreds = 0;
    let nothing = 0;
    for (const [size, scheme, list] of [
      [SIZES[0], 'light', WORDS],
      [SIZES[1], 'dark', WORDS.filter(w => ['子ども　教育', 'ﾃﾞｼﾞﾀﾙ', 'A/B&C=50%+#?', NOTHING].includes(w.q))]
    ]) {
      const { context, page, errors } = await newPage(browser, { viewport: { width: size.width, height: size.height }, colorScheme: scheme });
      await page.goto(BASE + '#search');
      await page.waitForSelector('#sx-land');
      /** 打って送り、結果がそろうまで待つ */
      const ask = async q => {
        // えらんだ種類は、ことばを打ちかえてもそのまま。ここでは、いつも「すべて」から始める
        if (await page.locator('#sx-k-all[aria-pressed="false"]').count()) {
          await page.click('#sx-k-all');
          await page.waitForFunction(() => document.getElementById('sx-k-all').getAttribute('aria-pressed') === 'true' && !/[/&]k=/.test(location.hash));
        }
        await page.fill('#sxQ', q);
        await page.press('#sxQ', 'Enter');
        await page.waitForFunction(w => document.querySelector('#v-search .sx-kinds') && decodeURIComponent(location.hash).length > 8 && document.getElementById('sxQ').value === w, q);
        await answered(page, q);
        await waitLoaded(page);
      };
      const countsNow = async () => (await kindsOf(page)).map(k => `${k.id}:${k.n}`).join(' ');
      for (const w of list) {
        const where = `いろいろなことば/${size.name}/${scheme}「${[...w.q].slice(0, 16).join('')}」`;
        console.log(`\n== ${where} ${w.note || ''} ==`);
        await ask(w.q);
        const kinds = await kindsOf(page);
        const band = await bandOf(page);
        const all = numOf(kinds[0].n);
        const sum = kinds.slice(1).reduce((a, k) => a + numOf(k.n), 0);
        // 打ったままの空白（全角）は、アドレスでは1つの半角の空白になる
        const tidy = w.q.replace(/\s+/g, ' ').trim();
        const bandN = band.n ? numOf(band.n) : 0;
        check(where, '帯の数は、種類の数の合計（0件のときは、数を出さずに「ありませんでした」）', bandN === sum && all === sum && (sum > 0 || band.ans.includes('ありませんでした')) && (sum === 0 || band.ans.endsWith('件。')), { band, kinds: kinds.map(k => k.n) });
        const quoted = [...tidy].length <= 12 ? [tidy, w.q].some(t => band.ans.startsWith(`「${t}」に合うものは、`)) : band.sup.some(t => t === `「${[...tidy].length > 40 ? [...tidy].slice(0, 40).join('').trim() + '…' : tidy}」でさがしました。`);
        check(where, '帯は、打ったことばをそのまま引く（長いことばは、下の行に）', quoted, band);
        if (sum >= 100) hundreds++;
        // アドレス：打ったことばが入り、その場で読み込み直しても、同じことば・同じ件数
        const hash = await page.evaluate(() => location.hash);
        check(where, '打ったことばは、アドレスに残る', hash === '#search/' + encodeURIComponent(tidy).replace(/[!'()*]/g, c => c) || decodeURIComponent(hash.slice('#search/'.length)) === tidy, hash);
        const seen = await countsNow();
        await page.reload();
        await page.waitForSelector('#v-search .sx-kinds');
        await waitLoaded(page);
        check(where, '読み込み直しても、同じことばと同じ件数', (await page.inputValue('#sxQ')) === tidy && (await countsNow()) === seen, { now: await countsNow(), seen, input: await page.inputValue('#sxQ') });
        if (w.same) {
          await ask(w.same);
          check(where, `「${w.same}」と打っても、同じ件数（全角と半角・カタカナとひらがなを区別しない）`, (await countsNow()) === seen, { now: await countsNow(), seen });
          await ask(w.q);
        }
        if (sum === 0) {
          nothing++;
          check(where, '見つからないとき：つぎにできること（書き方・さがしたもの・ことばを消す）を出す', w.none === true && (await page.locator('#v-search .sx-nohit').count()) === 1 && (await page.locator('#v-search .sx-rows').count()) === 0, seen);
          // 種類をえらんでいても、どの種類にも無いなら、同じように次の手を出し、ほかの種類にも無いと言う
          await page.click('#sx-k-payees');
          await page.waitForFunction(() => /[/&]k=payees/.test(location.hash));
          const nowhere = await bandOf(page);
          check(where, 'どの種類にも無いことばで種類をえらんでも、次の手を出し、ほかの種類にも無いと言う', nowhere.ans.endsWith('合う支出先は、ありませんでした。') && nowhere.sup.includes('ほかの種類にも、ありませんでした。') && (await page.locator('#v-search .sx-nohit').count()) === 1, nowhere);
          await page.locator('#v-search .sx-nohit .k-acts button', { hasText: 'ことばを消す' }).click();
          await page.waitForSelector('#sx-land');
          check(where, '「ことばを消す」：欄が空になり、すぐ打てる（フォーカスは欄）', (await page.inputValue('#sxQ')) === '' && (await page.evaluate(() => document.activeElement.id)) === 'sxQ' && (await page.evaluate(() => location.hash)) === '#search', undefined);
          continue;
        }
        check(where, '見つかるはずのことばで、見つかる', !w.none, seen);
        // 種類ごとに：その種類だけになり、件数・節の件数・広げた行の数が同じ。ほかの種類の件数は、そのまま見える
        const terms = w.code ? [] : [...new Set(fold(tidy).split(' ').filter(Boolean).map(t => (/[ぁ-ゖ]ー+$/.test(t) && t.replace(/ー+$/, '').replace(/[ぁぃぅぇぉゃゅょゎ]/g, '').length >= 3 ? t.replace(/ー+$/, '') : t)))];
        const typed = w.code ? [] : fold(tidy).split(' ').filter(Boolean);
        const data = inData(terms);
        let reached = 0;
        const bad = { kind: [], rows: [], mark: [], ex: [], why: [], lost: [], twice: [] };
        for (const k of kinds.slice(1)) {
          await page.click(`#sx-k-${k.id}`);
          await page.waitForFunction(id => document.querySelector(`#sx-k-${id}`).getAttribute('aria-pressed') === 'true' && new URLSearchParams(location.hash.slice('#search/'.length)).get('k') === id, k.id);
          const secs = await page.$$eval('#v-search .k-sec', els => els.map(e => ({ id: e.id, n: (e.querySelector('.k-cnt') || { textContent: '' }).textContent })));
          const b = await bandOf(page);
          const n = numOf(k.n);
          const name = KINDS.find(x => x[0] === k.id)[1];
          const say = n ? b.ans.endsWith(`合う${name}は、${k.n}件。`) : b.ans.endsWith(`合う${name}は、ありませんでした。`) && b.sup.includes(`ほかの種類には、${yen(sum)}件あります。`) && b.n === '';
          const alone = secs.length === 1 && secs[0].id === `sx-s-${k.id}` && secs[0].n === (n ? `${k.n}件` : '');
          if (!say || !alone || (await countsNow()) !== seen) bad.kind.push({ k: k.id, b, secs, counts: await countsNow() });
          if (!n) {
            // 0件の種類からは、すべての種類へ戻れる（件数つき）
            const back = page.locator('#v-search .sx-g .k-acts button', { hasText: 'すべての種類で見る' });
            if ((await back.count()) !== 1 || numOf(await back.innerText()) !== sum) bad.kind.push({ k: k.id, back: await back.allInnerTexts() });
            continue;
          }
          const got = await openAll(page, k.id);
          if (got !== n) bad.rows.push({ k: k.id, n, got });
          reached += Number(got) || 0;
          const rows = await readRows(page);
          if (new Set(rows.map(r => r.href)).size !== rows.length) bad.twice.push(k.id);
          for (const r of rows) {
            const wantM = expectedMarks(r.title.t, [...typed, ...terms].flatMap(formsOf));
            if (JSON.stringify(wantM) !== JSON.stringify(r.title.m)) bad.mark.push({ k: k.id, t: r.title.t.slice(0, 60), got: r.title.m, want: wantM });
            if (r.ex && !r.ex.m.length) bad.ex.push({ k: k.id, ex: r.ex.t });
            const missing = terms.filter(t => !formsOf(t).some(f => placesOf(fold(r.all), f).length));
            if (missing.length) bad.why.push({ k: k.id, t: r.title.t.slice(0, 40), missing });
          }
          if (w.code) {
            if (rows[0].href !== w.code) bad.lost.push({ k: k.id, first: rows[0].href });
          } else if (data[k.id]) {
            const have = new Set(rows.map(r => r.href));
            const lost = data[k.id].filter(h => !have.has(h));
            if (lost.length || (EXACT.includes(k.id) && k.id !== 'budget' && data[k.id].length !== rows.length)) bad.lost.push({ k: k.id, lost: lost.slice(0, 3), data: data[k.id].length, rows: rows.length });
          }
        }
        check(where, '種類を1つえらぶと、その種類だけになり、帯の答えと節の件数がその数になる。ほかの種類の件数は、そのまま見え、0件の種類では「ほかの種類には、N件」と言う', bad.kind.length === 0, bad.kind.slice(0, 3));
        check(where, '件数は、最後まで広げた行の数と同じ（帯の数は、さわれる行の数）', bad.rows.length === 0 && reached === bandN && bad.twice.length === 0, { ...bad, reached, bandN, mark: undefined, why: undefined });
        check(where, '印は、打ったことばに当たる所の全部で、それだけ（題）', bad.mark.length === 0, { n: bad.mark.length, some: bad.mark.slice(0, 4) });
        check(where, '題の下に抜き出した文には、当たった所の印がある', bad.ex.length === 0, bad.ex.slice(0, 4));
        check(where, 'どの行にも、打ったことばの全部が見えている（題か、題の下に、当たった所）', bad.why.length === 0, { n: bad.why.length, some: bad.why.slice(0, 6) });
        check(where, w.code ? '番号でさがすと、その1件が出る' : 'データの題に、打ったことばの全部がある1件が、1つも落ちない（事業・支出先・国のデータは、件数もデータと同じ）', bad.lost.length === 0, bad.lost);
      }
      check(`いろいろなことば/${size.name}/${scheme}`, 'コンソールにエラー・警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
    check('いろいろなことば', '12より多いことばで見た。100件をこえるものと、見つからないものを、どちらも含む', WORDS.length >= 12 && hundreds >= 1 && nothing >= 1, { words: WORDS.length, hundreds, nothing });
  }

  /* ---------- ほかの幅 ---------- */
  if (want('widths')) {
    console.log('\n== ほかの幅 ==');
    for (const scheme of SCHEMES) {
      const { context, page, errors } = await newPage(browser, { viewport: { width: 320, height: 800 }, colorScheme: scheme });
      for (const width of WIDTHS) {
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
  for (const width of want('widths') ? [320, 1440] : []) {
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
  for (const scheme of want('fail') ? SCHEMES : []) {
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
    const absent = await page.$$eval('#v-search .sx-list > li.is-failed', els => els.map(e => e.innerText));
    check(where, '打って消した最初の画面：3種類は「読み込めませんでした」', absent.length === 3 && absent.every(t => t.includes('読み込めませんでした')), absent);
    check(where, 'ほかの4種類の件数は出る', (await page.$$eval('#v-search .sx-list > li:not(.is-failed) .sx-n .k-days', els => els.map(e => e.textContent))).filter(t => /^[\d,]+件$/.test(t)).length === 4, undefined);
    check(where, '読めなかった3種類に、「もう一度読み込む」を1つずつ出す', (await page.locator('#v-search .sx-list > li.is-failed .sx-retry:has-text("もう一度読み込む")').count()) === 3, undefined);
    check(where, '「まだ集めていません」とは言わない', !(await page.locator('#v-search').innerText()).includes('まだ集めていません') && (await page.locator('#v-search .is-absent').count()) === 0, undefined);
    await page.fill('#sxQ', WORD);
    await page.waitForSelector('#v-search .sx-g');
    const waits = await page.$$eval('#v-search .sx-wait', els => els.map(e => e.innerText));
    check(where, '結果：読めなかった3種類は、1つのまとまりで「読み込めませんでした」と1回だけ言う', waits.length === 1 && ['事業', '支出先', '国のデータの目録'].every(k => waits[0].includes(k)) && waits[0].split('これらのデータを読み込めませんでした').length === 2, waits);
    check(where, '結果：ほかの種類は出る', (await page.locator('#v-search .sx-g:not(.sx-wait)').count()) >= 2, undefined);
    const ks = await kindsOf(page);
    check(where, '帯の種類も、読み込めなかったと伝える（数の代わりに「—」）。「すべて」には「+」', ks.filter(k => k.n === '—' && k.sr === '読み込めませんでした').map(k => k.id).join() === 'projects,payees,datasets' && ks[0].n.endsWith('+'), ks);
    const absBand = await bandOf(page);
    check(where, '帯の答え：読み込めた種類の件数だと言い、何が読めなかったかを言う', absBand.ans.includes('読み込めた種類に') && numOf(absBand.n) === numOf(ks[0].n) && absBand.sup.join('').includes('事業、支出先、国のデータの目録は、読み込めませんでした。'), absBand);
    await page.fill('#sxQ', NOTHING);
    await page.waitForSelector('#v-search .sx-nohit');
    const nh = await page.locator('#v-search .sx-nohit').innerText();
    check(where, '見つからないとき：さがせなかった種類を言う', nh.includes('さがせなかった種類') && nh.includes('事業') && nh.includes('4種類') && (await bandOf(page)).ans.includes('読み込めた種類には、ありませんでした'), nh);
    check(where, '見つからないとき：さがせなかった種類ごとに「もう一度読み込む」を出す', (await page.locator('#v-search .sx-nohit button:has-text("もう一度読み込む")').count()) === 3, undefined);
    await noOverflowSimple(page, where, check);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `search-absent-390-${scheme}.png`), fullPage: true });
    const real = errors.filter(e => !/status of 404/.test(e));
    check(where, 'コンソールに、404 のほかのエラーがない', real.length === 0, real.slice(0, 5));
    await context.close();
  }

  if (want('fail')) {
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
    check(where, '広い画面の「もう一度読み込む」も、折り返せて、文字が内側に収まる', look1440.length === 1 && look1440.every(b => b.ws === 'normal' && b.h >= 40 && b.inside), look1440);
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
  if (want('late')) {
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
      await page.waitForSelector('#v-search .sx-ex a.lnk');
      await waitLoaded(page);
      // 箱にフォーカスがある（開くと置く）だけでは読まない
      check(where, '箱にフォーカスがあるだけでは、大きなデータを読まない', (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'sxQ' && Object.keys(reads).length === 0, reads);
      const ex = page.locator('#v-search .sx-ex a.lnk').first();
      const word = (await ex.innerText()).trim();
      hold = true;
      await ex.click();
      await page.waitForFunction(w => location.hash === '#search/' + encodeURIComponent(w), word);
      await page.waitForSelector('#v-search .sx-wait.is-loading');
      const waitText = await page.locator('#v-search .sx-wait.is-loading').innerText();
      check(where, '例を押すと読みはじめ、待っているあいだは「読み込み中」のまとまり', waitText.includes('事業') && waitText.includes('読み込み中です'), waitText);
      // 待つのが長くなると、止まったのではなく大きいデータを待っていると言う（LongWaitNote。出るまで待つ）
      const note = await page.waitForSelector('#v-search .sx-wait.is-loading .wait-note', { timeout: 15000 }).then(h => h.innerText()).catch(() => '');
      check(where, '待つのが長くなると、大きいデータを待っていると1行で言う', note.startsWith('まだ読み込んでいます。') && note.includes('事業') && !note.includes('法案と予算の案件'), note);
      release();
      // もう一度押さなくても、届いたところで結果が出る
      await waitLoaded(page);
      const after = await kindsOf(page);
      check(where, '押した例は消えるので、フォーカスは、出た結果の最初の見出しへ', (await atHead(page)).ok, await atHead(page));
      check(where, '届いたら、もう一度押さなくても、事業の件数まで出る', (await page.locator('#v-search .sx-wait').count()) === 0 && /\d/.test(after.find(k => k.id === 'projects').n), after);
      check(where, '大きなデータは、どれも1回だけ読む', ['rs/index.json', 'rs/payees.json', 'catalog/datasets.json'].every(k => reads[k] === 1), reads);
      check(where, 'コンソールにエラーがない', errors.length === 0, errors.slice(0, 5));
    } finally {
      release();
      await context.close();
    }
  }

  /* ---------- 320px・390px：読み込めなかったとき（503・置かれていない 404）の最初の画面 ---------- */
  for (const width of want('fail') ? [320, 390] : []) {
    for (const scheme of SCHEMES) {
      for (const mode of ['failed', 'absent']) {
        const where = `${width}/${mode}/${scheme}`;
        const route = (r, url) => {
          if (url.includes('/data/rs/') || url.includes('/data/catalog/')) return mode === 'failed' ? r.fulfill({ status: 503, body: 'busy' }) : r.fulfill({ status: 404, body: '' });
          return r.continue();
        };
        const { context, page, errors } = await newPage(browser, { viewport: { width, height: 800 }, colorScheme: scheme }, route);
        await page.goto(BASE + '#search');
        await page.waitForSelector('#v-search .sx-list > li');
        await typeAndClear(page);
        await page.waitForSelector('#v-search .sx-list > li.is-failed');
        await waitLoaded(page);
        await page.evaluate(() => document.fonts.ready);
        check(where, '最初の画面：3種類が「読み込めませんでした」（置かれていないファイルも同じ）', (await page.locator('#v-search .sx-list > li.is-failed').count()) === 3, undefined);
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
        check(where, '横にはみ出さない', m.doc <= m.win, m);
        check(where, '本文の外にはみ出す要素がない', (await outside(page)).length === 0, await outside(page));
        const inTile = await page.$$eval('#v-search .sx-list > li', tiles =>
          tiles.flatMap(t => {
            const b = t.getBoundingClientRect();
            return [...t.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > b.right + 1).map(e => `${e.className} ${Math.round(e.getBoundingClientRect().right)} > ${Math.round(b.right)}`);
          })
        );
        check(where, '行の中身が、行の外にはみ出さない', inTile.length === 0, inTile.slice(0, 3));
        {
          // 狭い画面の「もう一度読み込む」：44px の高さ、折り返す、文字がボタンの内側の余白に食いこまない
          const look = await retryLook(page);
          check(where, '「もう一度読み込む」は 44px・折り返す・文字が内側に収まる', look.length === 3 && look.every(b => b.h >= 44 && b.ws === 'normal' && b.inside), look);
        }
        if (SHOTS && scheme === 'light') await page.screenshot({ path: path.join(SHOTS, `search-landing-${mode}-${width}-${scheme}.png`), fullPage: true });
        const real = errors.filter(e => !/status of (404|503)/.test(e));
        check(where, 'コンソールに、404・503 のほかのエラーがない', real.length === 0, real.slice(0, 5));
        await context.close();
      }
    }
  }

  /* ---------- 起動のあとに届くファイル（法案と予算の案件・受付中の補助金）：届くまで・読めなかったときに、0件とも「見つからない」とも言わない ---------- */
  if (want('late')) {
    const LATE = /\/data\/(matters\.json|programs\/jgrants\.json)$/;
    /** 大きなデータ（事業・支出先・国のデータ）だけを読み終わるまで待つ（法案と予算の案件は、わざと待たせている） */
    const bigLoaded = page => page.waitForFunction(() => ['projects', 'payees', 'datasets'].every(k => { const t = document.getElementById('sx-t-' + k); return !t || !t.classList.contains('is-loading'); }), null, { timeout: 15000 }).catch(() => {});
    /** 打ったことばの結果に、大きなデータの件数が入るまで待つ（大きなデータは、打ってから読みはじめる。待たないと、帯は、それも「読み込み中」と言う） */
    const bigFound = page => page.waitForFunction(() => ['projects', 'payees', 'datasets'].every(k => { const n = document.querySelector('#sx-k-' + k + ' .n'); return !n || !n.textContent.startsWith('…'); }), null, { timeout: 20000 }).catch(() => {});
    /** 読み上げの文（そのことばについての文になるまで待つ） */
    const said = (page, q) => page.waitForFunction(w => { const t = (document.querySelector('#v-search p.sr[role="status"]') || {}).textContent || ''; return t.startsWith(w + '：') && t; }, q, { timeout: 5000 }).then(h => h.jsonValue()).catch(() => '');
    const kindOf = async (page, id) => (await kindsOf(page)).find(k => k.id === id) || { n: '', sr: '' };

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
        await page.waitForSelector('#v-search .sx-list > li');
        if (mode === 'failed') await page.waitForSelector('#sx-t-matters.is-failed');
        await bigLoaded(page);
        // 最初の画面：法案と予算の案件は「読み込み中…」「読み込めませんでした」。制度・補助金は件数を「—」にし、受付中の補助金を 0件と言わない
        const mt = await page.locator('#sx-t-matters').innerText();
        check(where, `最初の画面：法案と予算の案件は「${mode === 'waiting' ? '読み込み中…' : '読み込めませんでした'}」（0件と言わない）`, mt.includes(mode === 'waiting' ? '読み込み中' : '読み込めませんでした') && !/\b0\s*件/.test(mt), mt);
        const pt = await page.locator('#sx-t-programs').innerText();
        check(where, '最初の画面：制度・補助金は、人が確かめた制度の件数と、受付中の補助金の状態を言う（「受付中の補助金 0件」と言わない）', pt.includes(mode === 'waiting' ? '受付中の補助金（読み込んでいます…）' : '受付中の補助金（読み込めませんでした）') && !pt.includes('受付中の補助金 0件') && /人が確かめた制度 \d+件/.test(pt), pt);
        const retries = await page.locator('#v-search .sx-list .sx-retry').count();
        check(where, mode === 'waiting' ? '待っているあいだは、読み直すボタンを出さない' : '読めなかった2つの行に「もう一度読み込む」', retries === (mode === 'waiting' ? 0 : 2), retries);
        if (mode === 'failed') check(where, '「もう一度読み込む」のある行は、リンクにしない（ボタンをリンクに重ねない）', (await page.locator('#v-search .sx-list > li:has(.sx-retry) a, #v-search .sx-list > li.is-go .sx-retry').count()) === 0, undefined);

        // ふつうなら法案と予算の案件にも当たることば
        await page.fill('#sxQ', WORD);
        await page.waitForSelector('#v-search .sx-g');
        await bigFound(page);
        const mc = await kindOf(page, 'matters');
        check(where, '結果：法案と予算の案件の件数は 0 ではなく、読み込み中・読み込めなかったと伝える', mc.n === (mode === 'waiting' ? '…' : '—') && mc.sr === (mode === 'waiting' ? '読み込み中…' : '読み込めませんでした'), mc);
        const pc = await kindOf(page, 'programs');
        check(where, '結果：制度・補助金の件数は「+」を付け、受付中の補助金のことを読み上げで言う', /^[\d,]+\+$/.test(pc.n) && pc.sr.includes('受付中の補助金'), pc);
        const ac = await kindOf(page, 'all');
        check(where, '結果：「すべて」の件数にも「+」', /^[\d,]+\+$/.test(ac.n), ac);
        const lateBand = await bandOf(page);
        check(where, `結果：帯の答えも、${mode === 'waiting' ? '「いまのところ」の件数' : '読み込めた種類の件数'}だと言い、何がまだかを言う`, lateBand.ans.includes(mode === 'waiting' ? 'いまのところ' : '読み込めた種類に') && numOf(lateBand.n) === numOf(ac.n) && lateBand.sup.join('').includes('法案と予算の案件、受付中の補助金は、読み込'), lateBand);
        const wait = await page.locator(`#v-search .sx-wait.is-${mode === 'waiting' ? 'loading' : 'failed'}`).innerText().catch(() => '');
        check(where, '結果：法案と予算の案件は、読めていない種類のまとまりに入る', wait.includes('法案と予算の案件'), wait);
        const pg = await page.locator('#v-search .sx-g:has(#sx-g-programs)').innerText().catch(() => '');
        check(where, '結果：制度・補助金のまとまりに、受付中の補助金の1行', pg.includes(mode === 'waiting' ? '受付中の補助金を読み込んでいます…' : '受付中の補助金を読み込めませんでした。'), pg.slice(0, 200));
        // まとまりの見出しの数も、帯の件数と同じく「+」を付ける（「0件」と言い切らない。わけは、すぐ下の1行が言う）
        const ph = await page.locator('#sx-s-programs .k-side').innerText().catch(() => '');
        check(where, '結果：制度・補助金の見出しの数にも「+」、そのすぐ下に受付中の補助金の1行', ph.replace(/\s/g, '').includes(`${pc.n}件`) && ph.includes('受付中の補助金を読み込'), ph);
        const s1 = await said(page, WORD);
        check(where, '読み上げ：法案と予算の案件と受付中の補助金の状態を言う', s1.endsWith(mode === 'waiting' ? '法案と予算の案件、受付中の補助金は読み込み中です。' : '法案と予算の案件、受付中の補助金は読み込めませんでした。'), s1);

        // 法案と予算の案件だけに絞る
        await page.click('#sx-k-matters');
        await page.waitForFunction(() => /k=matters/.test(location.hash));
        const fm = (await page.locator('#v-search .k-ans').innerText()) + (await page.locator('#v-search .k-sec').allInnerTexts()).join('\n');
        check(where, '法案と予算の案件に絞っても「見つかりませんでした」とは言わない', !fm.includes('見つかりませんでした') && fm.includes(mode === 'waiting' ? '読み込み中' : '読み込めませんでした'), fm.slice(0, 200));
        await page.waitForTimeout(1000);
        const s2 = await page.locator('#v-search p.sr[role="status"]').innerText();
        check(where, '読み上げ（絞り込み）：法案と予算の案件の状態だけを言う', s2 === `${WORD}：法案と予算の案件は${mode === 'waiting' ? '読み込み中です。' : '読み込めませんでした。'}`, s2);
        await page.click('#sx-k-all');

        // どこにも当たらないことば
        await page.fill('#sxQ', NOTHING);
        await page.waitForSelector('#v-search .sx-nohit');
        const nh = await page.locator('#v-search .sx-nohit').innerText();
        const nb = await bandOf(page);
        check(where, '見つからないとき：答えは言い切らない', nb.n === '' && nb.ans === (mode === 'waiting' ? `「${NOTHING}」に合うものは、いまのところ見つかっていません。` : `「${NOTHING}」に合うものは、読み込めた種類には、ありませんでした。`), nb);
        check(where, '見つからないとき：法案と予算の案件と受付中の補助金を、さがせなかった・読み込み中として言う', nh.includes('法案と予算の案件') && nh.includes('受付中の補助金') && nh.includes('人が確かめた制度だけ'), nh);
        if (mode === 'failed') check(where, '見つからないとき：その2つに「もう一度読み込む」', (await page.locator('#v-search .sx-nohit button', { hasText: 'もう一度読み込む' }).count()) === 2, undefined);
        const s3 = await said(page, NOTHING);
        check(where, '読み上げ（見つからないとき）：言い切らない', s3.includes(mode === 'waiting' ? 'いまのところ見つかっていません' : '読み込めた種類には見つかりませんでした') && !s3.includes(`${NOTHING}：見つかりませんでした`), s3);
        await noOverflowSimple(page, where, check);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `search-late-${mode}-nohit-390.png`), fullPage: true });

        // 届く・読み直す：法案と予算の案件のまとまりが出て、制度・補助金の「+」が消える（法案と予算の案件に当たることばで見る）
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
        const came = await page.waitForSelector('#v-search .sx-g:has(#sx-g-matters):not(.sx-wait) .sx-row a.k-go', { timeout: 15000 }).then(() => true).catch(() => false);
        check(where, mode === 'waiting' ? '届いたら、法案と予算の案件の結果が出る' : '「もう一度読み込む」で、法案と予算の案件の結果が出る', came, undefined);
        const plain = await page.waitForFunction(() => !document.querySelector('#v-search .file-note') && !/[+…—]/.test((document.querySelector('#v-search .sx-kinds') || { textContent: '+' }).textContent), null, { timeout: 15000 }).then(() => true).catch(() => false);
        check(where, '受付中の補助金が入ると、制度・補助金の「+」と1行が消える', plain, await kindsOf(page));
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
  if (want('long')) {
    const CLIP = 500;
    // 見出しと読み上げに引くのは、はじめの40文字と「…」（lib/search/engine.ts の QUOTE_MAX・quoteText）
    const QUOTE = 40;
    const quote = (t, n = QUOTE) => { const c = [...t.trim()]; return c.length <= n ? c.join('') : c.slice(0, n).join('').trim() + '…'; };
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
      const longBand = await bandOf(page);
      check(where, '見つからないときの答えは、長いことばを引かず、下の行に、はじめの40文字と「…」だけを引く（さがした500文字の全部は欄にだけ）', longBand.ans === '合うものは、ありませんでした。' && longBand.sup.includes(`「${'あ'.repeat(QUOTE)}…」でさがしました。`), longBand);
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
      // 種類で絞って、その種類には無いとき：その1行も、はじめの40文字と「…」だけを引く。
      // 当たる種類も、当たらない種類もあることばで見る（「医療」がどの種類にも当たる日は、ほかのことばで）
      let half = null;
      for (const word of [WORD, '年金', '学校', '漁業', '消防', '鉄道', '灯台']) {
        await page.fill('#sxQ', word);
        await page.waitForFunction(w => document.querySelector('#v-search .k-band').textContent.includes(`「${w}」`), word);
        const kinds = await kindsOf(page);
        const zero = kinds.find(k => k.n === '0');
        if (zero && kinds.some(k => k.id !== 'all' && k.n !== '0')) half = { word, zero };
        if (half) break;
      }
      if (!half) skip(where, '絞った種類に無いとき', 'いまのデータに、当たる種類と当たらない種類のあることばが見つからない');
      else {
        const pasted = (half.word + ' ').repeat(20000);
        await page.fill('#sxQ', pasted);
        await page.waitForSelector('#v-search #sx-clip');
        await page.click(`#sx-k-${half.zero.id}`);
        await page.waitForSelector('#v-search .sx-none');
        const none = await bandOf(page);
        check(where, `絞った種類に無いときも（「${half.word} 」を2万回、${half.zero.name}）、答えにはことばを引かず、下の行に、はじめの40文字と「…」だけを引く`, none.ans === `合う${half.zero.name}は、ありませんでした。` && none.sup.includes(`「${quote(clip(pasted))}」でさがしました。`), { half, none });
        // 絞り込みを外す（絞っている間は、見つからないときのまとめを出さない）
        await page.click('#sx-k-all');
        await page.waitForFunction(() => !/&k=/.test(location.hash));
      }
      // ことばを1つ減らす札：見つからないことばでは出さない。長いことば（データにある長い題）が残るときは、見せるのは、はじめの40文字と「…」。
      // 押すと、そのことばの全部でさがす
      await page.fill('#sxQ', 'あ'.repeat(300) + ' ' + 'い'.repeat(300));
      await page.waitForSelector('#v-search #sx-nh');
      check(where, '減らしても見つからないことばでは、札を出さない', (await page.locator('#v-search .sx-nohit .chips a.chip').count()) === 0, undefined);
      const title = updates.items.map(u => u.title).filter(t => t && !/\s/.test(t) && [...t].length > QUOTE).sort((x, y) => y.length - x.length)[0];
      if (!title) skip(where, '長いことばの札', 'いまのデータに、空白の無い長い題がありません');
      else {
        await page.fill('#sxQ', `${title} ${'い'.repeat(100)}`);
        await page.waitForSelector('#v-search .sx-nohit .chips a.chip');
        const chips = await page.locator('#v-search .sx-nohit .chips a.chip').evaluateAll(as => as.map(a => ({ label: a.childNodes[0].textContent, href: decodeURIComponent(a.getAttribute('href')) })));
        check(where, 'ことばを1つ減らす札は、はじめの40文字と「…」。行き先は、そのことばの全部', chips.length === 1 && chips[0].label === quote(title) && chips[0].href.endsWith(title), chips);
      }
      const m2 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
      check(where, '320px：長いことばの札があっても、横にはみ出さない', m2.doc <= m2.win, m2);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `search-clip-words-320-${scheme}.png`) });
      check(where, 'コンソールにエラー・警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  if (want('late')) {
    const where = '動きを減らす';
    console.log(`\n== ${where} ==`);
    let release;
    const gate = new Promise(r => (release = r));
    const { context, page } = await newPage(browser, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }, async (route, url) => {
      if (url.includes('/data/catalog/')) await gate;
      return route.continue();
    });
    await page.goto(BASE + '#search/' + encodeURIComponent(WORD));
    await page.waitForSelector('#v-search .sx-wait.is-loading');
    const anim = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest('#v-search')).map(a => a.effect.target.className));
    check(where, '読み込み中も、動きを減らす設定では何も動かない', anim.length === 0 && (await kindsOf(page)).find(k => k.id === 'datasets').n === '…', anim);
    release();
    await waitLoaded(page);
    await context.close();
  }

  /*
   * ---------- 公募の動きの行：同じ公募の制度の、締切より前に済ませる手順の期限（時計を、期限の前の日と次の日に） ----------
   * 同じ公募の人が確かめた制度（lib/callProgram.ts：同じJグランツの補助金のページか、同じ公式・申請のページで、しかも同じ回。
   * 制度の締切が動きの締切と同じ日）に手順の期限があれば、
   * 動きの行は、状態の札「公募中」と締切の日付の1行（左に「あと11日」と「12月15日（火）まで」。lib/due.ts の dueView）を出し、題の下に、
   * 期限までは「…の発行依頼は…まで（あと…日）」、過ぎたら札の横に「依頼済みの人だけ」の札（components/UpdateBits.tsx の CallChip）。
   * 制度の行も、同じ日に同じことば（制度をさがすと同じ）。期限の前の日は、いちばん狭い幅（320px）でも見る：行の日付・残りの日数・
   * 短いかっこ書き（.up-nw）は、行が折り返しても途中で折れない（1つの四角に収まる）
   */
  if (want('rows')) {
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
        await page.waitForSelector(`#v-search a.k-go[href="#updates/${encodeURIComponent(u.id)}"]`, { timeout: 15000 }).catch(() => {});
        if (both) await page.waitForSelector(`#v-search a.k-go[href="#find/${encodeURIComponent(p.id)}"]`, { timeout: 15000 }).catch(() => {});
        const up = await rowParts(page, `#updates/${encodeURIComponent(u.id)}`);
        // 「公募中（…まで）」の言い方はしない。札のあとの読み上げの一言（「（4段階のうち2段階め）」）は、その言い方ではない
        const due = dueText(u.deadline, day, forms.timeOf(p.statusText));
        const want = passed ? '' : nextText(next);
        const chips = passed ? ['公募中', '依頼済みの人だけ'] : ['公募中'];
        check(where, `さがす：公募の動きの行は、左に「${due}」と状態のことば「${chips.join('」「')}」${want ? `、題の下に「${want}」` : ''}（「公募中（…まで）」の言い方はしない）`, !!up && up.due === due && up.chips.join('|') === chips.join('|') && up.c.includes(want) && !/公募中（[^）]*まで）/.test(up.all) && (passed || !up.all.includes('依頼済みの人だけ')), up);
        // 期限まえは「あと11日」「12月15日（火）」「12月4日（金）」「（あと1日）」と発表の日、過ぎたあとは「あと11日」「12月15日（火）」と発表の日
        check(where, 'さがす：公募の動きの行の日付・残りの日数は、途中で折れない（「12月 / 4日」「（あと / 1日）」と分けない）', !!up && up.dates >= (passed ? 3 : 5) && up.broken.length === 0, up && { dates: up.dates, broken: up.broken });
        const prLabel = passed ? 'さがす：同じ公募の制度の行も「依頼済みの人だけ」（同じ日に同じことば）' : 'さがす：同じ公募の制度の行も、同じ期限まで（「依頼済みの人だけ」とは言わない）';
        // 制度の名前が動きの題に入っていなければ、同じ日の時計のまま、制度の名前でさがし直して制度の行を見る
        if (!both) {
          await page.goto(BASE + '#search/' + encodeURIComponent(p.name));
          await page.waitForSelector(`#v-search a.k-go[href="#find/${encodeURIComponent(p.id)}"]`, { timeout: 15000 }).catch(() => {});
        }
        const pr = await rowParts(page, `#find/${encodeURIComponent(p.id)}`);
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
  if (want('rows')) {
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
        const href = `#updates/${encodeURIComponent(u.id)}`;
        await page.waitForSelector(`#v-search a.k-go[href="${href}"]`, { timeout: 15000 }).catch(() => {});
        return rowParts(page, href);
      };
      if (bare) {
        const row = await contextOf(bare);
        check(where, `さがす：段階の無い制度の発表の行は、発表元だけ（段階の印も無い。${bare.id}）`, !!row && row.stages === 0 && JSON.stringify(row.sub) === JSON.stringify(['制度', bare.ministry.trim()]) && !row.all.includes('段階'), row);
      }
      if (decided) {
        const row = await contextOf(decided);
        // 属する案件がその段階にまだ着いていなければ「…に向けて進行中」（lib/updates.ts の updateStage）。どちらでも、決める前の段階は言わない
        const lbl = decided.stage ? decided.stage.label : '';
        check(where, `さがす：閣議で決めた制度の案件の行は、段階の印のことばがデータの段階の呼び名で、点は段階の数（${decided.id}：${lbl || 'なし'}）`, !!row && !!decided.stage && row.stages === 1 && (row.word === lbl || row.word === `${lbl}に向けて進行中`) && row.dots === decided.stage.steps.length && JSON.stringify(row.sub) === JSON.stringify(['制度', decided.ministry.trim()]), row);
      }
      if (handed) {
        const row = await contextOf(handed, true);
        check(where, `さがす：閣議で配った資料の行は、発表元だけ（段階の印も無い。${handed.id}）`, !!row && !handed.stage && row.stages === 0 && row.sub.length === 2 && row.sub[1] === handed.ministry.trim() && !/段階|決定/.test(row.all), row);
      }
      await noOverflowSimple(page, where, check);
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /*
   * ---------- 法案の2つの行（政策の動きの行と法案と予算の案件の行）：止まった法案の点と、成立の日が記録に無い法案の日付 ----------
   * 法案の題でさがすと、同じ法案の政策の動きの行（#updates/<id>）と法案と予算の案件の行（#watch/<id>）が並ぶ。2つの行の段階の印は同じ形
   * （lib/updates.ts の updateStage・matterStage。lib/search/corpora.ts）。320px・1440px、ライト・ダーク。法案は、その日の実データから選ぶ
   * （どれも、同じ id の動きが一覧にある国会の議案）：
   *   ・審議が止まった法案（止まったことを記録した出来事のある法案。撤回・廃案を除き、止まった印 stop のあるものを先に。
   *     scripts/checks/shared/stages.cjs の recordedStops と同じ決まり）：2つの行の点が同じ並びで、止まった段階より先の点は .stp（前の点とつなぐ線が無く、輪は着いていない点よりうすい）
   *   ・いまの段階の日付が記録に無い法案（記録に出来事があるのに、いまの段階に進んだことの記録が無い。閣議で公布を決めたことだけでは、成立した日ではない。
   *     進めている段階も無い）：2つの行の日付は
   *     「最後の記録」といちばん新しい出来事の日で、段階の印に「日付は未記録」（行の日付を、その段階の日と読ませない）。
   *     実データに無ければ、作って見る（cases.cjs の undatedLaw）
   *   ・成立させた議決の日のある、成立した法案（いまの段階「成立」に出来事のあるもの。成立のあとに閣議で公布を決めた法律を先に）：
   *     日付は呼び名の無い出来事の日（動きの行は動きの日付、案件の行は段階に進んだことの記録のうち、いちばん新しい出来事の日。
   *     閣議で公布を決めた日は、印の「成立」の横に置かない：lib/search/corpora.ts の matterDate）で、2つの行は同じ日。「日付は未記録」も無い
   */
  if (want('rows')) {
    const where0 = 'さがすの法案の2つの行';
    // 止まっておらず、いまの段階より先に出来事の無い（進めている段階の無い）法案
    const standing = m => !stopOf(m) && !m.events.some(e => Number.isInteger(e.at) && e.at > m.cur && e.at < m.steps.length);
    // いまの段階に進んだことの記録：閣議で公布を決めたこと（収集システムが成立の段階に置く）は、成立した日の記録ではない（lib/updates.ts の marksStep）
    const marksStep = e => e.text !== '閣議で公布を決定';
    const enacted = m => standing(m) && m.steps[m.cur] === '成立' && m.events.some(e => e.at === m.cur && marksStep(e));
    // 閣議で公布を決めた日（成立の段階に置く。成立した日ではない）
    const cabinetOf = m => m.events.filter(e => !marksStep(e)).map(e => e.date);
    /** その動きの一覧（同じ id の動きのある法案）から選ぶ、3つの法案 */
    const pick = us => {
      const upById = new Map(us.items.map(u => [u.id, u]));
      const bills = matters.items.filter(m => /^gian:/.test(m.id) && Array.isArray(m.steps) && m.steps.length && Array.isArray(m.events) && upById.has(m.id) && upById.get(m.id).stage);
      const recordedStops = bills.filter(m => {
        const st = stopOf(m);
        return st && st.idx != null && !/撤回|廃案/.test(st.label);
      });
      return {
        upById,
        stopped: recordedStops.find(m => (m.stop || '').trim()) || recordedStops[0],
        undated: bills.find(m => standing(m) && m.events.length > 0 && !m.events.some(e => e.at === m.cur && marksStep(e))),
        dated: bills.find(m => enacted(m) && cabinetOf(m).length > 0) || bills.find(enacted)
      };
    };
    // 人が中身を書いた法案は、集めた動きが一覧に無い。それで見られない法案があれば、集めたままの動きを一覧にもどした形で見る（cases.cjs の collectedBills）
    const asIs = pick(updates);
    const backC = cases.real(asIs.stopped && asIs.undated && asIs.dated ? asIs : null) ? null : cases.collectedBills({ updates, matters });
    if (backC) console.log(`\n${where0}：集めたままの法案の動きを、一覧にもどして見る（${backC.from}）`);
    const { upById, stopped, dated, ...found } = backC ? pick(backC.updates) : asIs;
    // いまの段階の日付が記録に無い法案が無ければ、成立の日のある法律を写して作る（cases.cjs の undatedLaw）
    const bare = found.undated ? null : cases.undatedLaw({ updates: backC ? backC.updates : updates, matters });
    const undated = found.undated || (bare && bare.item);
    if (undated) cases.ran(where0, 'いまの段階の日付が記録に無い法案', undated, '記録に出来事があるのに、いまの段階に進んだ日の無い法案が無い', bare && bare.from);
    const files = { ...(backC && backC.files), ...(bare && bare.files) };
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
      const { context, page, errors } = await newPage(browser, { viewport: { width, height: 900 }, colorScheme: scheme }, backC || bare ? cases.serve(BASE, files) : undefined);
      /** 法案の題でさがした結果の、動きの行と案件の行（点の形・日付の呼び名と日・段階の印に添えたことば）。行が無ければ null */
      const rowsOf = async m => {
        const hrefs = [`#updates/${encodeURIComponent(m.id)}`, `#watch/${encodeURIComponent(m.id)}`];
        await page.goto(BASE + '#search/' + encodeURIComponent(m.title));
        for (const h of hrefs) await page.waitForSelector(`#v-search a.k-go[href="${h}"]`, { timeout: 15000 }).catch(() => {});
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS, `search-bill-${m.id.replace(/[^\w-]/g, '_')}-${width}-${scheme}.png`) });
        }
        return page.evaluate(
          hs =>
            hs.map(h => {
              const k = document.querySelector(`#v-search a.k-go[href="${h}"]`);
              if (!k) return null;
              const a = k.closest('li');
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
              const t = a.querySelector('.sx-when .sx-date time');
              return {
                dots: [...a.querySelectorAll('.sx-when .sg .sg-d i')].map(i => ({ cls: i.className, line: getComputedStyle(i, '::before').display, ring: ringOf(i), plain: plainOf(i) })),
                label: t ? ((t.parentElement.querySelector(':scope > span') || {}).textContent || '') : null,
                date: t ? t.getAttribute('datetime') : null,
                note: (a.querySelector('.sx-when .sg .sg-u') || {}).textContent || ''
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
          `止まった法案の法案と予算の案件の行（#watch/${stopped.id}）：止まった段階（${stopped.steps[at]}）の点がいまの点で、その先の点（${stopped.steps.slice(at + 1).join('・') || 'なし'}）は止まった形（.stp：前の点とつなぐ線が無く、輪は着いていない点よりうすい）`,
          !!row && row.dots.length === stopped.steps.length && row.dots[at].cls === 'cur' && later.every(d => d.cls === 'stp' && d.line === 'none' && d.ring !== d.plain),
          row && row.dots
        );
        check(
          where,
          `止まった法案の2つの行（#updates/${stopped.id} と #watch/${stopped.id}）：点の並びと形が同じ（政策の動きの行と法案と予算の案件の行で、同じ止まった形）`,
          !!up && !!row && JSON.stringify(up.dots) === JSON.stringify(row.dots),
          { up: up && up.dots.map(d => `${d.cls}:${d.line}`), row: row && row.dots.map(d => `${d.cls}:${d.line}`) }
        );
      }
      if (undated) {
        const last = lastOf(undated);
        const rows = await rowsOf(undated);
        ['政策の動きの行', '法案と予算の案件の行'].forEach((name, i) => {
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
   * 2つの行は、政策の動きの行と同じく、同じ状態の札と同じ締切の1行（lib/updates.ts の twinSeen）。320px・1440px、ライト・ダーク。時計はデータの日。
   * 組は、その日の実データから選ぶ（受付の段階で、片方だけが締切を記録しているもの）。無ければ、締切のある実際の動きを写して、
   * 締切の無い片方と組にした2つの動きを作り（syn:）、その2つを足した動きのファイルで答える文脈で見る
   */
  if (want('rows')) {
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
      /** 動きの題でさがした結果の、その動きの行（左の「いつまで」と状態のことば）。無ければ null */
      const rowOf = async u => {
        const href = `#updates/${encodeURIComponent(u.id)}`;
        await page.goto(BASE + '#search/' + encodeURIComponent(u.title));
        await page.waitForSelector(`#v-search a.k-go[href="${href}"]`, { timeout: 15000 }).catch(() => {});
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS, `search-twin-${u.id.replace(/[^\w-]/g, '_')}-${width}-${scheme}.png`) });
        }
        return rowParts(page, href);
      };
      const b = await rowOf(bare);
      const r = await rowOf(rec);
      check(
        where,
        `締切を記録していない知らせの行（${bare.id}）に、同じ件の知らせ（${rec.id}）と同じ状態のことばと、同じ「いつまで」`,
        !!b && !!r && r.chips.length > 0 && b.chips.join() === r.chips.join() && r.due === dueText(rec.deadline, dataDay) && b.due === r.due,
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
    for (const x of skipped) console.log('  - ' + x);
  }
  if (ONLY.length) console.log(`確かめたところ：${ONLY.join('、')}（YUKUE_SEARCH_ONLY）`);
  console.log(`確認 ${tally.checks} 件、うち失敗 ${failures.length} 件${skipped.length ? `、見られなかった確かめ ${skipped.length} 件` : ''}`);
  if (failures.length) {
    for (const f of failures) console.log('  - ' + f);
    process.exitCode = 1;
  }
}

async function noOverflowSimple(page, where, chk) {
  const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
  chk(where, '横にはみ出さない', m.doc <= m.win, m);
}

inPart('search', run).catch(e => {
  console.error(e);
  process.exit(1);
});

/**
 * 「事業と支出先」（#projects）・1つの事業（#project/…）・1つの支出先（#payee/…）と、
 * お金の流れに置く部品「この区分の事業」（components/ProjectsOfCats.tsx）を、実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方（Playwright の用意は scripts/browser-check.cjs と同じ）：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/browser-check-projects.cjs
 * 環境変数：
 *   YUKUE_URL         ビルドしたものの場所（既定 http://127.0.0.1:4173/）
 *   YUKUE_DEV_URL     開発サーバー（npx vite --port … ）の場所。あれば、部品だけを出すページ（scripts/projects-cats.html）と、
 *                     開発サーバー（StrictMode）の最初の画面（フォーカスも読み上げも動かさない・読み込み直すと位置が戻る）も確かめる
 *   YUKUE_ABSENT_URL  data/rs を除いたビルドの場所。あれば、それで「ファイルが無いときも、読み込めなかったと伝える」を確かめる。
 *                     無ければ、data/rs へのリクエストに、置き場所がファイルの代わりに返す最初のページ（HTML）を返して確かめる
 *   YUKUE_SHOTS       スクリーンショットの保存先（無ければ撮らない）
 *   YUKUE_ONLY        確かめる部分の名前（「,」で並べる。下の PARTS。例 sheets,counts）。無ければ全部
 *   YUKUE_LABELS      確かめの名前と結果を書き出すファイル（scripts/lib/kit.cjs）
 *
 * データのファイルとくらべる確かめ（数・合計・線の長さ・こまった形のシート・こわれたファイル）は、scripts/checks/shared/projects-data.cjs にまとめてある。
 *
 * 見るところ：1440px と 390px、ライトとダークで、
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める）、ページが横にはみ出さない
 *   ・条件が無いときの全体の姿（帯の事業の数、一般会計と特別会計の合計、府省ごと・主要経費ごとの順位、「すべて見る」）
 *   ・ことばを打つと、一覧とアドレスが変わる（フォーカスもスクロール位置も失わない。履歴は積まない）
 *   ・全体の姿の府省の横棒から条件をえらぶ（履歴を積む。「戻る」で戻れる）
 *   ・一覧から事業を開く → いちばん大きい支出先を開く → 2回戻ると、一覧の同じ位置に戻る。画面が変わるたびに、画面の名前を1回だけ
 *     読み上げ（見えない「お知らせ」の欄 #ykSay）、フォーカスは新しい画面の見出し（h1）、「戻る」で来た一覧では開いた行
 *   ・一覧の深いところから事業を開き、パンくずで一覧へ行くと、上（全体の姿）から見せる（位置を使うのは「戻る」のときだけ）
 *   ・読み込み中も、さがす欄は先に出ていて打てる（府省・区分の選択は読み込めてから）
 *   ・3つの並べ方、「もっと見る」、支出先のタブ（名前と法人番号）、事業の中の「続きを読む」・契約の中身・表
 *   ・「もっと見る」を何度押しても、一覧に置く行は240件まで（上から外し、件数の行は「◯〜◯件目」。いちばん下まで押しても同じ）。
 *     押す前にいちばん下にあった行は同じ高さに残り、フォーカスは足した行の最初（見える所。指やマウスで押したときは読んでいる所を
 *     動かさない）、次の Tab は足した行の続き、足した件数を1回だけ読み上げる。「前の60件を見る」
 *     「1件目から見る」、深いところから開いて「戻る」と同じ範囲・同じ位置。押す前と後で、続けて置いている行の横棒の長さは同じ
 *     （目盛りは置いている範囲ではなく、並べた全部から）。支出先のタブ、予算の順・要求の順も同じ
 *   ・一覧の行の下の線（320・390・1440px、ライトとダーク）：どの並べ方でも、はじめの画面の線が、どれも最小の幅（1px）ということはない。
 *     執行率の順は、予算の横棒ではなく執行率の横棒（0〜100%の決まった目盛りで端まで。使わなかったお金はしま。100%超は合わない印のしまだけ）と、
 *     その見方を一覧の見出しの横（電話では上）に。額の順（予算・要求・支出先）は額の横棒のまま
 *   ・支出先の合計が執行額を超える事業（割合を出さない）、少し（1%以内）超える事業（割合を足しても100%以下）、特別会計だけの事業、
 *     執行の記録がない事業（「まだ」と言うのは、シートの年度からの事業だけ）、支出先の金額がどれも0の事業（年度も0円も出さない）、区分が2つ以上の事業、とても長い名前（3行でたたむ）
 *   ・支出先の画面の事業は、出している金額の大きい順。それぞれに公式のシートへのリンク
 *   ・金額が0の記載は、支出先の画面でも事業の画面と同じく「金額の記載なし」（0円・横棒を出さない）。合計が0の法人は合計に年度を付けず、
 *     支出先がどれも0の事業で「上位10件に入っていない」と言わない。執行額の記録がない年度の事業に記載のある法人も、合計に年度を付けない
 *   ・電話の幅（390px）で、押すところ（文の中のリンクを除く）は高さ44px以上
 *   ・見つからない事業・支出先、データが無いとき、読み込みに失敗したとき（もう一度読み込む）
 *   ・キーボードで届く、フォーカスの枠が見える。開いたページの最初の Tab は「本文へ」（フォーカスしたときだけ見える。
 *     押すと、アドレスも履歴もそのままで画面の見出しへ）
 *   ・履歴の項目ごとの範囲と位置（390px ライト・1440px ダーク）：深い一覧からナビで離れて「戻る」、1件を開いて「戻る」のあと
 *     さらに深くしてから離れて「戻る」（古い範囲を読まない）、読み込み直す、一覧の中の「戻る」「進む」（府省の横棒・支出先のタブ）、
 *     長い1件の画面で読み込み直す。どれも、件数の行（範囲）と、上の帯のすぐ下に見えている行がそろう。
 *     書体が届く前に戻す読み込み直し（初めて開いたときのまま）でも、同じ行が上に来て、書体が届いたあともそのまま。
 *     位置は履歴の項目にだけ書く（sessionStorage には何も書かない。「すべて消す」のあとも、読み込み直したあとも、何も残らない）。
 *     sessionStorage が使えない環境でも、読み込み直すと範囲と位置がそろう
 *   ・本文のリンクから、お金の流れの1項目へ（キーボードの Enter）：画面が図まで動かすので、フォーカスは見えている所。次の Tab でページが動かない
 *   ・政策の動きの「もっと見る」も同じ決まり：フォーカスは足した最初の1件（見える所）、次の Tab はその先、足した件数を1回だけ読み上げる。
 *     指やマウスで押したときは、スクロールを動かさない
 *   ・さがす欄で日本語を変換しているあいだは、絞り込まず、アドレスも読み上げも変えない。決めたら1回で絞り込み、
 *     打ち終えて落ち着いたら件数を1回だけ読み上げる（CDP の Input.imeSetComposition・insertText で変換をまねる）
 *   ・ほかの幅（320・600・760・919・920・1180px）でも、はみ出さない
 *   ・部品「この区分の事業」：実際の内訳の主要経費で、幅 320・768・1440px の枠に入る。予算（一般会計と特別会計）の大きい順で、
 *     特別会計から払う事業に印。予算の資料とのくらべ（ほぼ同じ／合わない）を1文で。くわしい説明と特別会計から払う事業の数は
 *     「数え方のちがい」にたたむ。最後に出典。読み込み中の形は、届いたあとと同じ高さ（色の凡例の行と、事業の行の高さ）で、届いても下が動かない
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs。部品だけのページにも、YUKUE_URL のビルドの書体を入れる）。
 * 代わりの書体（書体のスタイルシートを空で答える）でも、320px と 1440px で、はみ出しをもう一度見回す。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const faces = require('./lib/faces.cjs');
const { BASE, SHOTS, SIZES, SCHEMES, LIVE, check, inPart, tally, failures, skipped, spyLive, liveLog, useFaces, fontsSettled, getJson } = require('./lib/kit.cjs');
const { STEP, MORE_WIDTHS } = require('./lib/steps.cjs');
const { fyLabel } = require('./date-forms.cjs');
const { wipeAll } = require('./checks/shared/records.cjs');

const DEV = process.env.YUKUE_DEV_URL || '';
const ABSENT = process.env.YUKUE_ABSENT_URL || '';

/* ---------- 画面と同じ決まり（src/lib/text.ts・projects.ts・project.ts） ---------- */
const toHira = s => s.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
const fold = s => toHira(s.normalize('NFKC').toLowerCase()).replace(/\s+/g, ' ').trim();
const tidy = s => s.replace(/[\s　]+/g, ' ').trim();
const terms = q => [...new Set(fold(q).split(' ').filter(Boolean))];
const num = n => n.toLocaleString('ja-JP');
const fmtRate = p => p.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
/** 金額の書き方（lib/yen.ts の fmtYen と同じ決まりを、こちらで別に書いたもの）：1兆円から兆（10兆円まで小数2桁、から1桁）、1億円から億（100億円まで小数1桁）、1万円から万 */
const yenText = yen => {
  const at = (v, digits) => (Math.round(v * 10 ** digits) / 10 ** digits).toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (Math.round(yen / 1e8) >= 1e4) return `${at(yen / 1e12, yen >= 9.995e12 ? 1 : 2)}兆円`;
  if (Math.round(yen / 1e4) >= 1e4) return `${at(yen / 1e8, yen >= 99.95e8 ? 0 : 1)}億円`;
  return yen >= 9999.5 ? `${at(yen / 1e4, 0)}万円` : `${at(yen, 0)}円`;
};
/** 予算の公表の金額（億円）を、画面の決まりで書いたもの（億円に四捨五入。1兆円からは兆円の小数1桁） */
const official = oku => {
  const r = Math.round(oku);
  return r >= 1e4 ? (Math.round(r / 1000) / 10).toFixed(1) + '兆円' : r.toLocaleString('ja-JP') + '億円';
};
/** 2つの色（rgb(…)）の明るさの比（WCAG） */
const contrast = (a, b) => {
  const lum = c => {
    const [r, g, b] = (c.match(/[\d.]+/g) || []).slice(0, 3).map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
};
const paramsArg = o => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) u.set(k, v);
  return u.toString();
};
/**
 * 予算と執行の推移の目盛り（lib/project.ts の yearBars と同じ）：使えたお金と、合う年度の使ったお金の最大。
 * 合わない年度（執行率100%超）の使ったお金がそれをこえるときだけ、右はしで止める（capped）
 */
const yearScale = p => {
  const rows = p.years.map(y => {
    const sum = y[1] + y[2] + y[3] + y[4];
    const available = y[5] ?? (sum > 0 ? sum : null);
    const rate = y[7] ?? (available != null && available > 0 && y[6] != null ? Math.round((y[6] / available) * 1000) / 10 : null);
    return { available, spent: y[6], doubt: rate != null && rate > 100 };
  });
  const live = rows.filter(r => (r.available ?? 0) > 0 || r.spent != null);
  const top = sure => Math.max(0, ...live.map(r => Math.max(r.available ?? 0, sure && r.doubt ? 0 : (r.spent ?? 0))));
  const max = top(true) || top(false);
  const doubtSpent = Math.max(0, ...live.filter(r => r.doubt).map(r => r.spent ?? 0));
  return { doubt: live.some(r => r.doubt), capped: live.some(r => r.spent != null && max > 0 && r.spent > max), low: doubtSpent < max * 0.98 };
};
const latestSpent = p => {
  const ys = [...p.years].sort((a, b) => a[0] - b[0]);
  for (let i = ys.length - 1; i >= 0; i--) if (ys[i][6] != null) return ys[i];
  return null;
};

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
/** 文節の切れ目の印（目に見えない字）と空白を抜いた文 */
const tight = s => s.replace(/[\s\u200b]+/g, '');
const saidOn = page => page.evaluate(() => (window.__said || []).filter(Boolean));

/**
 * 1つのファイル（pattern）への返事を、こわす（fail）・止めておく（hold）・そのまま通す（pass）。whenHeld は、止めた返事が来るまで待ち、
 * release は、止めた返事を流して、それからは通す（「もう一度読み込む」のあいだの様子を、時間に頼らずに見る）
 */
async function gateFile(context, pattern) {
  const g = { mode: 'fail', held: [], waiters: [] };
  await context.route(pattern, route => {
    if (g.mode === 'fail') return route.abort();
    if (g.mode === 'pass') return route.continue();
    g.held.push(route);
    for (const f of g.waiters.splice(0)) f();
    return undefined;
  });
  g.whenHeld = () => (g.held.length ? Promise.resolve() : new Promise(r => g.waiters.push(r)));
  g.release = async () => {
    g.mode = 'pass';
    for (const r of g.held.splice(0)) await r.continue();
  };
  return g;
}

/**
 * 読めなかった箱（box）の「もう一度読み込む」を、キーボードで押す（フォーカスして Enter）。返事を止めておくあいだの様子（during）と、
 * 返事を流して中身（ready）が出たあとのフォーカス（after）を返す。押してから出るまで、描き終わりごとにフォーカスを見て、
 * 本文の外（body）にあった回数（atBody）を数える
 */
async function retryByKey(page, g, box, ready) {
  g.mode = 'hold';
  // 見張りは、ボタンにフォーカスしてから始める（開いたばかりの画面では、それまでフォーカスは body にある）
  await page.locator(`${box} button:has-text("もう一度読み込む")`).focus();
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
  await g.whenHeld();
  // 古い作り（読み込み中の形に入れかえる）では箱が消えるので、待つのは長くて5秒（ここで決めるのは、下の確かめ）
  await page.waitForFunction(sel => { const b = document.querySelector(sel); return !!b && b.getAttribute('aria-busy') === 'true'; }, box, { timeout: 5000 }).catch(() => undefined);
  const seen = await page.evaluate(() => { const c = document.querySelector('.pj-ctrl'); return c ? Math.round(c.getBoundingClientRect().bottom) : null; });
  const during = await page.evaluate(sel => {
    const b = document.querySelector(sel);
    return { onBox: !!b && document.activeElement === b, text: b ? b.textContent.trim() : '' };
  }, box);
  await g.release();
  await page.waitForSelector(ready);
  const after = await page.evaluate(() => {
    window.__bodyWatch = false;
    const a = document.activeElement;
    return { tag: a ? a.tagName : null, text: a ? a.textContent.trim().slice(0, 40) : '', atBody: window.__atBody };
  });
  return { during, after, seen };
}

/**
 * 見出し（h2。level で h3 も）の名前が題だけか。読み上げソフトに渡る名前（中のことばのボタンとのあいだに入る空白は除いて比べる）が names のどれかに、
 * ちょうど一致する見出しが1つずつあり、root の中のどの見出しにも、補いの一言（small）や「すべて見る」を入れていない（補いの一言は、見出しの横に置く）
 */
async function titleOnly(page, root, names, level = 2) {
  const inner = await page.locator(`${root} h${level} :is(small, .sec-more)`).count();
  const heads = page.locator(root).getByRole('heading', { level });
  const all = [];
  for (let i = 0; i < (await heads.count()); i++) {
    const m = new RegExp(`^- heading "(.*)" \\[level=${level}\\]`).exec(await heads.nth(i).ariaSnapshot());
    all.push(m ? m[1] : '');
  }
  const bare = all.map(s => s.replace(/\s+/g, ''));
  const found = {};
  for (const name of names) found[name] = bare.filter(s => s === name).length;
  return { ok: inner === 0 && names.every(n => found[n] === 1), inner, found, all };
}

/**
 * 新しいタブで開くリンクが、そのことを読み上げの名前で伝えているか。root の中の見えている target="_blank" のリンクと、
 * 名前（aria-label か中の文。読み上げソフトに渡る名前）に「新しいタブで開きます」を含むリンクの数を比べる
 */
async function newTabSaid(page, root) {
  const all = page.locator(`${root} a[target="_blank"]:visible`);
  const n = await all.count();
  const said = await page.locator(root).getByRole('link', { name: /（新しいタブで開きます）/ }).count();
  const names = await all.evaluateAll(as => as.map(a => a.getAttribute('aria-label') || a.textContent.trim()));
  return { n, said, names };
}

/**
 * 確かめに使う、実際のデータの中の事業：支出先が執行額を超える／少し（1%以内）超える・特別会計だけ・執行の記録がない・
 * 支出先の金額がどれも0・支出先の年度の執行額が無いのに金額のある支出先がある・区分が2つ以上・とても長い名前・
 * シートの数字が合わない（支出先の年度の執行率が100%を超える。006511 があればそれ）・合わない年度があるが推移の目盛りの中に収まる
 */
async function pickProjects(index) {
  const out = { exceed: null, band: null, specialOnly: null, noExec: null, namesOnly: null, noExecPaid: null, multiCat: null, longName: null, unreconciled: null, doubtShown: null, ends: null, goesOn: null, cutOff: null };
  const py = index.sheetYear - 1;
  const shards = Math.ceil(index.projects.length / index.shardSize);
  for (let n = 0; n < shards && Object.values(out).some(v => !v); n++) {
    const file = await getJson(`rs/detail/${String(n).padStart(3, '0')}.json`);
    for (const p of file.items) {
      const lite = index.projects.find(x => x.id === p.id);
      const l = latestSpent(p);
      const direct = p.payees.filter(x => x.direct).reduce((s, x) => s + x.amount, 0);
      const pyRow = p.years.find(y => y[0] === py);
      // 執行率が100%を超える年度は、支出先とくらべずに「合わない」と出すので、超える・少し超えるの例には使わない
      const over = l && l[7] != null && l[7] > 100;
      if (!out.exceed && l && l[0] === py && l[6] > 0 && !over && direct > l[6] * 1.01) out.exceed = p;
      if (!out.band && l && l[0] === py && l[6] > 0 && !over && direct > l[6] && direct <= l[6] * 1.01 && p.payees.filter(x => x.direct).length >= 2) out.band = p;
      if (l && l[0] === py && over && p.payees.some(x => x.direct && x.amount > 0) && (!out.unreconciled || p.id === '006511')) out.unreconciled = p;
      if (!out.specialOnly && lite && lite.g === 0 && lite.b > 0 && p.accounts.length === 1 && p.accounts[0] !== '一般会計') out.specialOnly = p;
      if (!out.noExec && !l && p.years.length) out.noExec = p;
      if (!out.namesOnly && p.payees.length && p.payees.every(x => x.amount === 0)) out.namesOnly = p;
      if (!out.noExecPaid && p.payees.some(x => x.amount > 0) && (!pyRow || pyRow[6] == null)) out.noExecPaid = p;
      // 支出先が、府省から直接の相手だけで終わる・その先の相手もいる・シートの記載が多く、データに全部は無い事業
      const only = p.payees.length > 0 && p.payees.every(x => x.direct);
      if (!out.ends && only && p.payeeCount === p.payees.length) out.ends = p;
      if (!out.goesOn && p.payees.some(x => !x.direct) && p.payeeCount === p.payees.length) out.goesOn = p;
      if (!out.cutOff && only && p.payeeCount > p.payees.length) out.cutOff = p;
      if (!out.multiCat && p.cats.length > 1) out.multiCat = p;
      if (!out.longName && tidy(p.name).length > 150) out.longName = p;
      // 合わない年度があるが、その使ったお金が目盛りの中に収まる（止めずに実際の高さで描く）事業
      if (!out.doubtShown) {
        const ys = yearScale(p);
        if (ys.doubt && !ys.capped && ys.low) out.doubtShown = p;
      }
    }
  }
  return out;
}

/**
 * 確かめに使う、実際のデータの中の支出先（金額が0の記載。事業の画面と同じく「0円」と出さない）：
 *   zeroRow    合計はあるが、ある事業での記載が0の法人（その事業のほかの支出先には金額がある。020937 の太陽石油のような形）
 *   zeroTotal  記載の合計が0の法人。できれば、支出先がどれも0の事業で、このデータに載る支出先に入っていない法人（022103 のような形）
 *   noExecCorp 合計はあるが、支出先の年度の執行額の記録がない事業に記載のある法人（合計に年度を付けない）
 */
async function pickPayees(index, payees) {
  const py = index.sheetYear - 1;
  const shards = Math.ceil(index.projects.length / index.shardSize);
  const byId = new Map();
  for (let n = 0; n < shards; n++) for (const p of (await getJson(`rs/detail/${String(n).padStart(3, '0')}.json`)).items) byId.set(p.id, p);
  const kind = p => {
    if (!p.payees.some(x => x.amount > 0)) return 'names-only';
    const r = p.years.find(y => y[0] === py);
    return r && r[6] != null ? 'year' : 'no-exec';
  };
  const out = { zeroRow: null, zeroTotal: null, zeroTotalAny: null, noExecCorp: null };
  const corps = [...payees.items].sort((a, b) => b.a - a.a || (a.id < b.id ? -1 : 1));
  // 合計に年度を付けるか（画面の payeeTotalYear と同じ決まり）
  const yearOf = c => c.a > 0 && !c.p.some(id => byId.has(id) && kind(byId.get(id)) === 'no-exec');
  // 画面に出る事業が持つ記載の数（上位10件の外で行の読めない事業も1件と数える）。法人の記載の数がこれより多いときだけ「全部で…件」と書く
  const coveredOf = c => [...new Set(c.p)].reduce((s, id) => s + Math.max(1, byId.has(id) ? byId.get(id).payees.filter(x => x.corp === c.id).length : 0), 0);
  for (const c of corps) {
    for (const id of new Set(c.p)) {
      const p = byId.get(id);
      if (!p) continue;
      const rows = p.payees.filter(x => x.corp === c.id);
      if (!out.zeroRow && c.a > 0 && rows.length && rows.every(r => r.amount === 0) && p.payees.some(x => x.amount > 0)) out.zeroRow = { corp: c, project: p, year: yearOf(c) };
      if (!out.zeroTotal && c.a === 0 && !rows.length && kind(p) === 'names-only') out.zeroTotal = { corp: c, project: p, year: false };
      if (!out.noExecCorp && c.a > 0 && kind(p) === 'no-exec') out.noExecCorp = { corp: c, project: p, year: false };
    }
    if (!out.zeroTotalAny && c.a === 0) out.zeroTotalAny = { corp: c, project: byId.get(c.p[0]) || null, year: false };
  }
  if (!out.zeroTotal) out.zeroTotal = out.zeroTotalAny;
  delete out.zeroTotalAny;
  for (const x of Object.values(out)) if (x) x.covered = coveredOf(x.corp);
  return out;
}

/**
 * 指で押す高さが 44px に足りないもの。箱の高さではなく、縦に続けて押せる高さ（::after で広げた所も、行全体を押せる名前も入る）で測る。
 * 文の中のリンク（出典の1行・このデータについての箇条書き）は除く
 */
const lowTargets = page =>
  page.evaluate(() => {
    const low = [];
    const y0 = scrollY;
    for (const el of document.querySelectorAll('section.pj :is(a, button, summary, select, input)')) {
      if (!el.getClientRects().length || el.closest('.sr, [hidden], .pj-credit, .pj-about li') || el.disabled) continue;
      if (el.getBoundingClientRect().height >= 43.5) continue;
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getClientRects()[0];
      const x = r.left + Math.min(r.width / 2, 40);
      const y = r.top + r.height / 2;
      const hit = d => el.contains(document.elementFromPoint(x, y + d));
      let h = 0;
      if (hit(0)) for (const dir of [-1, 1]) for (let d = dir; Math.abs(d) <= 44 && hit(d); d += dir) h++;
      if (h < 43) low.push({ tag: el.tagName, cls: el.className, h, box: Math.round(r.height), text: (el.textContent || '').trim().slice(0, 16) });
    }
    scrollTo({ top: y0, behavior: 'instant' });
    return low;
  });

/** 題の行の数（shown は、たたんだまま見えている行）と、「名前をすべて見る」のボタン。cut は、3行でたたんで、見えない字があるか */
const titleState = (page, sel) =>
  page.evaluate(sel => {
    const h = document.querySelector(`${sel} .pj-title`);
    const lh = parseFloat(getComputedStyle(h).lineHeight);
    const b = document.querySelector(`${sel} .pj-title-more`);
    return { lines: Math.round(h.scrollHeight / lh), shown: Math.round(h.clientHeight / lh), cut: h.scrollHeight - h.clientHeight > lh / 2, btn: !!b, label: b ? b.textContent : null, text: h.textContent };
  }, sel);
/** たたんだ名前は3行まで。ボタンは、名前が切れているとき（4行以上のとき）だけ */
const moreOnlyWhenCut = t => t.shown <= 3 && t.btn === t.cut && t.cut === t.lines > 3 && (!t.btn || t.label === '名前をすべて見る');

/** ページが止まるまで待つ（続けて8コマ、位置も長さも変わらない）。決まった時間は待たない */
const still = page =>
  page.evaluate(
    () =>
      new Promise(r => {
        let last = '';
        let n = 0;
        const step = () => {
          const now = `${scrollY} ${document.documentElement.scrollHeight}`;
          n = now === last ? n + 1 : 0;
          last = now;
          if (n >= 8) r();
          else requestAnimationFrame(step);
        };
        step();
      })
  );
/** いま見えている文。無ければ空（あるものとして innerText を呼ぶと、無い画面では、時間切れになるまで待ってしまう） */
const textNow = async loc => (await loc.allInnerTexts())[0] ?? '';
/** 一覧の見出しの数が n になるまで待つ（ならなければ、そのあとの確かめで失敗に数える） */
const listed = (page, n) =>
  page.waitForFunction(t => (document.querySelector('#pjList .k-cnt .n')?.textContent ?? '') === t, n ? num(n) : '', { timeout: 10000 }).catch(() => undefined);

/* ---------- どの部分でも使うもの（run のはじめに1回だけ入れる） ---------- */
let browser, F, index, payees, budget, picks, payPicks, lite, rows, ministryRank, corps;
/** 最初の画面の文の量と、ページの長さ（報告用） */
const report = [];

/** 新しい文脈とページ。外へのリクエストは止め、コンソールのエラーと警告を errors に控える */
async function newPage(size, scheme, base = BASE, state) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, deviceScaleFactor: 1, locale: 'ja-JP', faces: state });
  await context.route('**/*', route => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    const url = m.location().url || '';
    if (url && !url.startsWith(base)) return; // 止めた外へのリクエスト（書体など）
    errors.push(`${m.type()}: ${m.text()} ${url}`);
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  return { context, page, errors };
}

/**
 * 1つの大きさと色で見る人：ページと、よく使う道具。done() は、コンソールの確かめをして、文脈を閉じる。
 * where は、確かめの場所の名前（「1440/light」）
 */
async function visit(size, scheme) {
  const where = `${size.name}/${scheme}`;
  const { context, page, errors } = await newPage(size, scheme);
  const shot = async name => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${size.name}-${scheme}.png`), fullPage: true });
  };
  const go = async hash => {
    await page.evaluate(h => {
      window.location.hash = h;
    }, hash);
  };
  const hash = () => page.evaluate(() => decodeURIComponent(location.hash));
  const noOverflow = async label => {
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
    check(where, `横にはみ出さない：${label}`, m.doc <= m.win && m.body <= m.win, m);
  };
  const sumCount = async () => Number((await page.locator('#pjList .k-cnt .n').first().innerText()).replace(/,/g, ''));
  const closeDock = async () => {
    if (size.width < STEP.dock && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
  };
  // 見えない「お知らせ」の欄（#ykSay）に書かれた文を、ここから数える（画面が変わったときの読み上げは1回だけ）
  const spySay = () => spyOn(page);
  const said = () => saidOn(page);

  const measure = async label => {
    const m = await page.evaluate(() => {
      const main = document.querySelector('main');
      const top = document.querySelector('.hdr').getBoundingClientRect().bottom;
      const tab = document.querySelector('.tabbar');
      const bottom = tab && getComputedStyle(tab).display !== 'none' ? tab.getBoundingClientRect().top : innerHeight;
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      let all = 0;
      let prose = 0;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n.textContent.replace(/\s+/g, '');
        if (!t) continue;
        const el = n.parentElement;
        if (!el || el.closest('.sr,[hidden],option,script,style')) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        const b = r.getBoundingClientRect();
        if (b.height === 0 || b.bottom <= top || b.top >= bottom) continue;
        all += t.length;
        // 文：句点を含むか、15文字以上の文字列
        if (/。/.test(t) || t.length >= 15) prose += t.length;
      }
      return { all, prose, viewports: Math.round((document.documentElement.scrollHeight / innerHeight) * 10) / 10 };
    });
    report.push(`${where} ${label}: first viewport text ${m.all} chars (sentences ${m.prose}), page ${m.viewports} viewports`);
  };
  const done = async () => {
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { where, size, scheme, context, page, errors, shot, go, hash, noOverflow, sumCount, closeDock, spySay, said, measure, done };
}

/** 全体の姿：事業の数、府省ごと・主要経費ごとの順位、出典 */
async function overview(v) {
  const { where, page, shot, noOverflow, closeDock, measure, done } = v;
  /* ---------- 全体の姿 ---------- */
  await page.goto(BASE + '#projects');
  await page.waitForSelector('#v-projects .pj-over .pj-figs');
  await closeDock();
  await page.waitForFunction(() => !document.querySelector('#v-projects .k-ans .pj-hold'));
  const flat = async loc => (await loc.innerText()).replace(/[\s\u200b]+/g, '');
  const top = await flat(page.locator('#v-projects .k-ans'));
  check(where, '帯の1文：載せている国の事業の数', top === `載せている国の事業は、${num(index.totals.projects)}件。` && index.totals.projects === lite.length, top);
  const figs = await flat(page.locator('#v-projects .pj-over .pj-figs'));
  const parts = await page.locator('#v-projects .pj-over .pj-figs > div').evaluateAll(ds => ds.map(d => [...d.children].map(c => c.textContent.trim())));
  check(where, '府省ごとの見出しの横：一般会計と特別会計の合計（データのとおり）', JSON.stringify(parts) === JSON.stringify([['一般会計', yenText(index.totals.general)], ['特別会計', yenText(index.totals.special)]]), { figs, parts });
  check(where, '府省ごとの順位：はじめは8つ', (await page.locator('#pjRankM > li').count()) === Math.min(8, index.ministries.length));
  check(where, '主要経費ごとの順位：はじめは8つ', (await page.locator('#pjRankC > li').count()) === Math.min(8, index.categories.length));
  const ovHeads = await titleOnly(page, '#v-projects', ['府省ごと', '主要経費ごと', 'すべての事業']);
  check(where, '事業と支出先：見出しの名前は題だけ（補いの一言は見出しの横に）', ovHeads.ok && (await page.locator('#v-projects .pj-rank .k-side > .k-note').count()) === 2, ovHeads);
  // 公式のことば「主要経費」：順位の見出しと、えらぶ欄の名前で、押すと短い説明。欄の説明は読み上げでも
  const descOf = loc => loc.evaluate(el => (document.getElementById(el.getAttribute('aria-describedby') || '') || {}).textContent || '');
  const rankTerm = page.locator('#pjRankCH .pj-term');
  const catSel = page.locator('.pj-sels select').nth(1);
  const labelsShown = await page.locator('.pj-sels .pj-f-l').first().evaluate(e => e.getBoundingClientRect().width > 2);
  const selTermShown = await page.locator('.pj-sels .pj-term').isVisible();
  const catTerm = {
    rank: (await rankTerm.count()) === 1 ? [await rankTerm.innerText(), await descOf(rankTerm)] : null,
    sel: [await page.getByRole('combobox', { name: '主要経費', exact: true }).count(), await descOf(catSel)],
    labelsShown,
    selTermShown,
    // 見出しの「主要経費」と「ごと」のあいだ（1つのことばとして続けて読めるように、すきまを空けない）
    gap: await page.locator('#pjRankCH').evaluate(h => {
      const b = h.querySelector('.pj-term');
      // 「ごと」の字（ことばのボタンのあとの、説明を入れた見えない要素のさらにあと）
      const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.textContent.trim() === 'ごと' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
      const r = document.createRange();
      r.selectNodeContents(w.nextNode());
      return Math.round(r.getBoundingClientRect().left - b.getBoundingClientRect().right);
    })
  };
  check(
    where,
    '主要経費：順位の見出し（「主要経費ごと」と続けて）と、えらぶ欄の名前で、押すと短い説明（欄の名前を見せない幅では、押すことばも出さない）',
    !!catTerm.rank && catTerm.rank[0] === '主要経費' && catTerm.rank[1].includes('主要経費別分類') && catTerm.sel[0] === 1 && catTerm.sel[1].includes('主要経費別分類') && selTermShown === labelsShown && Math.abs(catTerm.gap) <= 1,
    catTerm
  );
  const firstRank = await page.locator('#pjRankM .pj-rank-n').first().innerText();
  check(where, '府省の順位は当初予算の大きい順', firstRank.startsWith(tidy(ministryRank[0].name)), firstRank);
  const allBtn = page.locator('.pj-rank:has(#pjRankM) .pj-all');
  await allBtn.click();
  check(where, '「すべて見る」で全部', (await page.locator('#pjRankM > li').count()) === index.ministries.length && (await allBtn.getAttribute('aria-expanded')) === 'true');
  await allBtn.click();
  check(where, 'とじると8つ', (await page.locator('#pjRankM > li').count()) === 8 && (await allBtn.getAttribute('aria-expanded')) === 'false');
  check(where, '一覧は60件', (await page.locator('.pj-list > li').count()) === Math.min(60, lite.length));
  check(where, '「このデータについて」はたたんである', (await page.locator('details.pj-about').getAttribute('open')) === null);
  // 見えている文で比べる（読み上げだけの「新しいタブで開きます」は、出典のリンクの中にあることを別に確かめる）
  const credit = await page.locator('#v-projects .pj-credit').evaluate(el => {
    const c = el.cloneNode(true);
    c.querySelectorAll('.sr').forEach(s => s.remove());
    return c.textContent;
  });
  check(where, '出典の1行', credit.includes(`出典：${index.source.name}（${index.source.url}）`) && credit.includes('加工'), credit);
  const creditTab = await page.locator('#v-projects .pj-credit a[target="_blank"]').evaluateAll(as => as.map(a => a.querySelector('.sr') ? a.querySelector('.sr').textContent : ''));
  check(where, '出典の1行：リンクは新しいタブで開くと伝える', creditTab.length === 1 && creditTab[0] === '（新しいタブで開きます）', creditTab);
  await noOverflow('#projects');
  await shot('projects');
  check(where, '数字の近くに出典（新しいタブ）', (await page.locator('.k-band .k-sup:not(.pj-ver) a.srcl[target="_blank"]').count()) === 1 && (await page.locator('.pj-ver a[target="_blank"]').count()) === 1);
  // シートの年度と版：あいだは、同じ行なら1字ほどあく（くっついて「シート11月27日」と読めない）
  const verGap = await page.locator('.pj-ver .pj-ver-s').evaluate(e => {
    const r = document.createRange();
    r.setStartAfter(e);
    r.setEndAfter(e.parentElement.lastChild);
    const next = [...r.getClientRects()].find(q => q.width > 1);
    r.setStart(e.parentElement, 0);
    r.setEndBefore(e);
    const prev = [...r.getClientRects()].filter(q => q.width > 1).pop();
    return Math.abs(next.top - prev.top) > 12 ? null : Math.round(next.left - prev.right);
  });
  check(where, 'シートの年度と版のあいだは、1字ほどあく（次の行に折れたときは見ない）', verGap === null || (verGap >= 10 && verGap <= 24), verGap);
  // 並べて見る2つの順位は、同じ目盛り：1円あたりの長さがそろう
  const scale = await page.evaluate(() =>
    ['#pjRankM', '#pjRankC'].map(id => {
      const row = document.querySelector(`${id} .k-row`);
      const w = [...row.querySelectorAll('.pj-bar i')].reduce((s, i) => s + i.getBoundingClientRect().width, 0);
      return { w, text: row.querySelector('.pj-rank-v').textContent };
    })
  );
  const perYen = scale.map(x => x.w / (parseFloat(x.text.replace(/,/g, '')) * (x.text.includes('兆') ? 1e12 : 1e8)));
  check(where, '府省ごと・主要経費ごとの横棒は、同じ目盛り', Math.abs(perYen[0] - perYen[1]) / perYen[0] < 0.05, scale);
  await page.evaluate(() => window.scrollTo(0, 0));
  await measure('#projects');
  await done();
}

/** ことばを打つ */
async function typing(v) {
  const { where, size, page, noOverflow, sumCount, closeDock, done } = v;
  await page.goto(BASE + '#projects');
  await page.waitForSelector('#v-projects .pj-over .pj-figs');
  await closeDock();
  /* ---------- ことばを打つ ---------- */
  const input = page.locator('#pjQ');
  // 書体が打っているあいだに届くと、上の行の高さが変わってスクロール位置が数px動く。打つ前に書体がそろうのを待つ
  await fontsSettled(page);
  const fieldTop = () => input.evaluate(e => Math.round(e.getBoundingClientRect().top + scrollY));
  const field0 = await fieldTop();
  await page.evaluate(() => window.scrollTo(0, 120));
  await input.focus();
  const before = await page.evaluate(() => ({ len: history.length, y: scrollY }));
  await page.keyboard.type('保育', { delay: 40 });
  await page.waitForFunction(() => /q=/.test(location.hash));
  await listed(page, rows.filter(r => terms('保育').every(t => r.folded.includes(t))).length);
  await still(page);
  const after = await page.evaluate(() => ({ len: history.length, y: scrollY, focus: document.activeElement && document.activeElement.id, hash: location.hash }));
  check(where, '打っても入力欄のフォーカスはそのまま', after.focus === 'pjQ', after);
  check(where, '打つとアドレスが変わる', after.hash === '#projects/' + paramsArg({ q: '保育' }), after.hash);
  check(where, '打っても履歴は積まない', after.len === before.len, { before, after });
  check(where, '打ってもスクロール位置はそのまま', Math.abs(after.y - before.y) <= 2, { before, after });
  const want = rows.filter(r => terms('保育').every(t => r.folded.includes(t))).length;
  check(where, 'ことばに合う事業の数', (await sumCount()) === want, { shown: await sumCount(), want });
  const names = await page.locator('.pj-list .pj-row-n').allInnerTexts();
  // 帯の答えは、条件に合う数。打っても、欄は上下に動かない（0件でも）
  const answer = async () => (await page.locator('#v-projects .k-ans').innerText()).replace(/[\s\u200b]+/g, '');
  check(where, '帯の1文：条件があるときは、条件に合う数（一覧の見出しの数と同じ）', (await answer()) === `条件に合う事業は、${num(want)}件。`, await answer());
  check(where, '打っても、ことばの欄は上下に動かない', Math.abs((await fieldTop()) - field0) <= 3 || size.width < 360, { field0, now: await fieldTop() });
  check(where, '並んだ事業は、どれもことばを含む', names.length > 0 && names.every(n => n.includes('保育')), names.slice(0, 3));
  check(where, '当たった部分に印', (await page.locator('.pj-list mark.pj-hit').count()) > 0);
  check(where, '全体の姿は、条件があると出さない', (await page.locator('.pj-over').count()) === 0);
  await page.keyboard.press('End');
  for (let i = 0; i < 2; i++) await page.keyboard.press('Backspace');
  await page.waitForFunction(() => location.hash === '#projects');
  await page.waitForFunction(() => (document.querySelector('#v-projects .k-ans')?.textContent ?? '').startsWith('載せている'), null, { timeout: 10000 }).catch(() => undefined);
  check(where, 'ことばを消すと、帯の1文は、載せている数にもどる', (await answer()) === `載せている国の事業は、${num(index.totals.projects)}件。`, await answer());
  check(where, 'ことばを消すと、全体の姿にもどる', (await page.locator('.pj-over').count()) === 1);
  check(where, '消しても入力欄のフォーカスはそのまま', (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'pjQ');
  await noOverflow('#projects（ことば）');
  await done();
}

/** 府省をえらぶ・事業と支出先を開く・戻る */
async function travel(v) {
  const { where, page, go, sumCount, closeDock, spySay, said, done } = v;
  const m0 = ministryRank[0];
  await page.goto(BASE + '#projects');
  await page.waitForSelector('#v-projects .pj-over .pj-figs');
  await closeDock();
  await fontsSettled(page);

  /* ---------- 全体の姿から府省をえらぶ ---------- */
  await page.evaluate(() => window.scrollTo(0, 0));
  const lenBefore = await page.evaluate(() => history.length);
  await page.locator('#pjRankM .pj-rank-row').first().click();
  await page.waitForFunction(id => location.hash === '#projects/m=' + id, m0.id);
  await page.waitForFunction(() => document.getElementById('pjListH')?.textContent === 'あてはまる事業');
  check(where, '府省をえらぶと履歴を積む', (await page.evaluate(() => history.length)) === lenBefore + 1);
  check(where, 'えらんだ府省の事業の数', (await sumCount()) === lite.filter(p => p.m === m0.id).length, await sumCount());
  check(where, 'えらんだ府省の札', (await page.locator('.pj-conds .chip').first().innerText()).includes(tidy(m0.name)));
  check(where, 'えらんだあと、結果の見出しにフォーカス', await page.evaluate(() => !!document.activeElement && document.activeElement.matches('#pjListH')));
  check(where, '府省の選択欄もそろう', (await page.locator('.pj-sels select').first().inputValue()) === m0.id);
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash === '#projects');
  await page.waitForSelector('.pj-over');
  check(where, '「戻る」で全体の姿にもどる', (await page.locator('.pj-over').count()) === 1);
  await page.evaluate(() => history.forward());
  await page.waitForFunction(id => location.hash === '#projects/m=' + id, m0.id);
  await page.waitForSelector('.pj-list > li');

  /* ---------- 一覧から事業を開き、いちばん大きい支出先を開き、戻る ---------- */
  const listHash = await page.evaluate(() => location.hash);
  const target = page.locator('.pj-list > li').nth(29).locator('a.pj-row');
  await target.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -80));
  const yBefore = await page.evaluate(() => Math.round(scrollY));
  const href = await target.getAttribute('href');
  await spySay();
  await target.click();
  await page.waitForSelector('#v-project .pj-title');
  check(where, '事業を開く', (await page.evaluate(() => location.hash)) === href, href);
  // 画面が変わったら：フォーカスは新しい画面の見出し（h1。スクロールは動かさない）、画面の名前を1回だけ読み上げる、次の Tab は本文の中
  await page.waitForFunction(() => !!document.activeElement && document.activeElement.matches('#v-project h1'), null, { timeout: 10000 }).catch(() => undefined);
  check(where, '事業を開くと、フォーカスはその画面の見出し（h1）', await page.evaluate(() => !!document.activeElement && document.activeElement.matches('#v-project h1')), await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)));
  check(where, '事業を開くと、画面の名前を1回だけ読み上げる', JSON.stringify(await said()) === JSON.stringify(['事業']), await said());
  const pid = href.replace('#project/', '');
  const pLite = lite.find(p => p.id === pid);
  check(where, '事業の名前', (await page.locator('#v-project .pj-title').innerText()) === tidy(pLite.n));
  check(where, '開いた事業は上から見せる', (await page.evaluate(() => scrollY)) === 0);
  await page.keyboard.press('Tab');
  const nextTab = await page.evaluate(() => ({ inMain: !!document.activeElement && !!document.activeElement.closest('#main'), tag: document.activeElement && document.activeElement.tagName }));
  check(where, '見出しの次の Tab は、本文の中（上の帯へ戻らない）', nextTab.inMain && nextTab.tag !== 'H1', nextTab);
  check(where, 'パンくずに府省', (await page.locator('.pj-crumb a').last().getAttribute('href')) === '#projects/' + paramsArg({ m: pLite.m }));
  check(where, '大きく出す数字', (await page.locator('.pj-keys .pj-figs > div').count()) >= 1);
  const firstPayee = page.locator('#v-project .pj-pg-a').first();
  if (await firstPayee.count()) {
    const payName = await firstPayee.innerText();
    const payHref = await firstPayee.getAttribute('href');
    await firstPayee.click();
    await page.waitForSelector('#v-payee .pj-title');
    check(where, '支出先を開く', (await page.evaluate(() => location.hash)) === payHref, payHref);
    check(where, '支出先の名前', (await page.locator('#v-payee .pj-title').innerText()) === payName, payName);
    check(where, '法人番号', (await page.locator('.pj-corpno').innerText()) === payHref.replace('#payee/', ''));
    const back = await page.locator('#v-payee .pj-pp-n').allInnerTexts();
    check(where, '支出先の画面に、開いてきた事業が出る', back.includes(tidy(pLite.n)) || back.length >= 5, back.slice(0, 5));
    await page.evaluate(() => history.back());
    await page.waitForSelector('#v-project .pj-title');
  } else check(where, '開いた事業に、法人番号のある支出先がある', false, pid);
  await spySay();
  await page.evaluate(() => history.back());
  await page.waitForFunction(h => location.hash === h, listHash);
  await page.waitForSelector('.pj-list > li');
  await still(page);
  const yAfter = await page.evaluate(() => Math.round(scrollY));
  check(where, '一覧に戻ると、開く前の位置', Math.abs(yAfter - yBefore) <= 40, { yBefore, yAfter });
  // 「戻る」で一覧に来たら、フォーカスは開いた事業の行（スクロールは動かさない）。画面の名前を1回だけ読み上げる
  await page.waitForFunction(h => !!document.activeElement && document.activeElement.getAttribute('href') === h, href, { timeout: 10000 }).catch(() => undefined);
  check(where, '「戻る」で一覧に来ると、フォーカスは開いた事業の行', (await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('href'))) === href, { want: href, got: await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)) });
  check(where, '「戻る」で一覧に来ると、画面の名前を1回だけ読み上げる', JSON.stringify(await said()) === JSON.stringify(['事業と支出先']), await said());
  const visible = await page.evaluate(h => {
    const a = document.querySelector(`a.pj-row[href="${h}"]`);
    const b = a && a.getBoundingClientRect();
    return !!b && b.top >= 0 && b.bottom <= innerHeight;
  }, href);
  check(where, '開いた事業の行が見えている', visible);

  // リンク（パンくず）で一覧に来たときは、覚えた位置を使わず、上から見せる
  await go('projects');
  await page.waitForSelector('.pj-over');
  const deep = page.locator('.pj-list > li').nth(40).locator('a.pj-row');
  await deep.scrollIntoViewIfNeeded();
  const yDeep = await page.evaluate(() => Math.round(scrollY));
  await deep.click();
  await page.waitForSelector('#v-project .pj-title');
  await page.locator('.pj-crumb a[href="#projects"]').click();
  await page.waitForSelector('.pj-over');
  await still(page);
  const yCrumb = await page.evaluate(() => Math.round(scrollY));
  check(where, 'パンくずで一覧へ来たときは、上（全体の姿）から', yDeep > 1000 && yCrumb === 0, { yDeep, yCrumb });
  await page.evaluate(() => history.back());
  await page.waitForSelector('#v-project .pj-title');
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash === '#projects');
  await page.waitForSelector('.pj-list > li');
  await still(page);
  const yBack = await page.evaluate(() => Math.round(scrollY));
  check(where, 'その一覧の履歴に「戻る」で戻ると、開く前の位置', Math.abs(yBack - yDeep) <= 40, { yDeep, yBack });

  // 府省の条件がアドレスにあっても、知らない府省なら、選択欄もそう示す
  await go('projects/m=zzz');
  await page.waitForSelector('#pjList .nr');
  const unknownM = await page.evaluate(() => {
    const s = document.querySelector('.pj-sels select');
    return s.options[s.selectedIndex].text;
  });
  check(where, '知らない府省は、選択欄に「いまのデータにない府省」。一覧は0件で、条件を外すボタン', unknownM.includes('いまのデータにない府省') && (await page.locator('#pjList .pj-list > li').count()) === 0 && (await page.locator('#pjList .nr button').count()) >= 1, unknownM);
  const none = (await page.locator('#v-projects .k-ans').innerText()).replace(/[\s\u200b]+/g, '');
  check(where, '0件のときの帯の1文（大きな 0 にしない）', none === '条件に合う事業は、0件です。' && (await page.locator('#v-projects .k-ans .n').count()) === 0, none);
  await done();
}

/** 並べ方、「もっと見る」、支出先のタブ */
async function sorting(v) {
  const { where, page, shot, go, noOverflow, sumCount, closeDock, done } = v;
  const m0 = ministryRank[0];
  await page.goto(BASE + '#projects');
  await page.waitForSelector('#v-projects .pj-list > li');
  await closeDock();
  const flat = async loc => (await loc.innerText()).replace(/[\s\u200b]+/g, '');
  /** 並べ方の札を押す（word は、札の名前の中のことば）。押した札だけが、えらんだ印（aria-pressed）になる */
  const sortBy = async word => {
    const chip = page.locator('.pj-sort .seg button', { hasText: word });
    await chip.click();
    await page.waitForFunction(w => { const on = [...document.querySelectorAll('.pj-sort .seg button[aria-pressed="true"]')]; return on.length === 1 && on[0].textContent.includes(w); }, word, { timeout: 5000 });
  };

  /* ---------- 並べ方と「もっと見る」 ---------- */
  await go('projects/' + paramsArg({ m: m0.id }));
  await page.waitForSelector('.pj-list > li');
  await sortBy('執行率');
  await page.waitForFunction(() => /sort=rate/.test(location.hash));
  // 100%を超える執行率（シートの数字が合わない）は、その数で順位を付けない（合う執行率のあと）
  const withRate = lite.filter(p => p.m === m0.id && p.r != null && p.r <= 100).sort((a, b) => a.r - b.r || b.b - a.b || (a.id < b.id ? -1 : 1));
  const firstX = await page.locator('.pj-list .pj-row-x').first().innerText();
  check(where, '執行率の低い順', withRate.length > 0 && firstX.includes(fmtRate(withRate[0].r)), { firstX, want: withRate[0] && withRate[0].r });
  check(where, '並べ方を変えても全体の姿は出さない', (await page.locator('.pj-over').count()) === 0);
  // 執行率が100%を超える事業（シートの数字が合わない。006511 があればそれ）：行に、その執行率を事実として出さない
  const overLite = lite.find(p => p.id === '006511' && p.r > 100) || lite.find(p => p.r != null && p.r > 100);
  if (overLite) {
    await go('projects/' + paramsArg({ q: overLite.id, sort: 'rate' }));
    const overRow = page.locator(`.pj-list > li:has(a.pj-row[href="#project/${overLite.id}"])`);
    await overRow.waitFor();
    const overX = await overRow.locator('.pj-row-x').innerText();
    check(where, '執行率の低い順：100%を超える執行率は出さず「シートの、（年度）の数字が合いません」', overX.replace(/[\s\u200b]+/g, '') === `シートの、${fyLabel(index.sheetYear - 1)}の数字が合いません` && !overX.includes('%') && !(await overRow.innerText()).includes(fmtRate(overLite.r)), { id: overLite.id, overX });
    check(where, '執行率の低い順：その行の「合いません」は、太い字（色だけで伝えない）', Number(await overRow.locator('.pj-row-x').evaluate(e => getComputedStyle(e).fontWeight)) >= 700);
    // 横棒も、事業の画面と同じく、割合としては描かない（合わない印のしまを端まで。使った・使わなかったの分け方はしない）
    const overBar = await overRow.locator('.pj-bar').evaluateAll(bs => bs.map(b => ({ cls: b.className, parts: [...b.children].map(i => i.className) })));
    check(where, '執行率の低い順：100%を超える行の横棒は、合わない印のしまだけ', overBar.length === 1 && /pj-rate/.test(overBar[0].cls) && overBar[0].parts.join() === 'pj-doubt', overBar);
    await noOverflow('#projects（執行率が合わない行）');
    await go('projects/' + paramsArg({ m: m0.id, sort: 'rate' }));
    await page.waitForSelector('.pj-list > li');
  } else check(where, 'データに、前年度の執行率が100%を超える事業がある', false);
  await sortBy('多く増えた順');
  await page.waitForFunction(() => /sort=request/.test(location.hash));
  const req = lite
    .filter(p => p.m === m0.id && p.q != null)
    .sort((a, b) => b.q - b.b - (a.q - a.b) || (a.id < b.id ? -1 : 1));
  check(where, '要求の増える額が大きい順', (await page.locator('.pj-list a.pj-row').first().getAttribute('href')) === '#project/' + req[0].id);
  check(where, '並べ方の1文は、要求の年度の名前で言う（札は「要求が多く増えた順」）', (await flat(page.locator('#pjList .pj-note-b .k-note').first())) === `${fyLabel(index.sheetYear + 1)}の要求が多く増えた順に並べています。`);
  const reqX = await page.locator('.pj-list .pj-row-x').first().innerText();
  check(where, '行には、シートの年度からの増える額（と割合）', new RegExp(`^${fyLabel(index.sheetYear)}より [+−±]`).test(reqX) && /（.+）$/.test(reqX), reqX);
  const shown0 = await page.locator('.pj-list > li').count();
  await page.locator('#pjList .feed-more .btn').click();
  check(where, '「もっと見る」で60件ふえる', (await page.locator('.pj-list > li').count()) === Math.min(shown0 + 60, lite.filter(p => p.m === m0.id).length));
  await noOverflow('#projects（府省・並べ方）');

  /* ---------- 支出先のタブ ---------- */
  await go('projects/tab=payees');
  await page.waitForSelector('#v-projects .pj-list a.pj-row[href^="#payee/"]');
  check(where, '支出先：法人の数', (await sumCount()) === payees.items.length);
  check(where, '支出先：はじめは支出額の大きい順', (await page.locator('.pj-list .pj-row-n').first().innerText()) === tidy(corps[0].n));
  const tabHeads = await titleOnly(page, '#v-projects', ['支出額の大きい支出先']);
  check(where, '支出先のタブ：見出しの名前は題だけ（並べ方の一言は見出しの横に）', tabHeads.ok && (await flat(page.locator('#pjList .k-side > .k-note'))).startsWith('記載された支出額の合計の大きい順です。'), tabHeads);
  await page.locator('#pjQ').fill('三菱重工');
  await listed(page, corps.filter(c => fold(tidy(c.n)).includes(fold('三菱重工'))).length);
  const corpNames = await page.locator('.pj-list .pj-row-n').allInnerTexts();
  check(where, '支出先：名前でさがす', corpNames.includes('三菱重工業株式会社'), corpNames.slice(0, 5));
  const mhi = corps.find(c => c.n === '三菱重工業株式会社');
  if (mhi) {
    await page.locator('#pjQ').fill(mhi.id);
    await listed(page, 1);
    check(where, '支出先：法人番号でさがす', (await page.locator('.pj-list > li').count()) === 1 && (await page.locator('.pj-list a.pj-row').first().getAttribute('href')) === '#payee/' + mhi.id);
  }
  await noOverflow('#projects/tab=payees');
  await go('projects/tab=payees');
  await page.waitForSelector('.pj-list > li');
  await shot('projects-payees');
  await done();
}

/** 1つの事業 */
async function project(v) {
  const { where, page, shot, go, noOverflow, closeDock, measure, done } = v;
  await page.goto(BASE + '#projects');
  await page.waitForSelector('#v-projects .pj-list > li');
  await closeDock();
  await fontsSettled(page);
  /* ---------- 1つの事業の中 ---------- */
  await go('project/000001');
  await page.waitForSelector('#v-project .pj-title');
  await page.evaluate(() => window.scrollTo(0, 0));
  await measure('#project/000001');
  // 目的と概要：描いた高さが3行を超えるときだけ「続きを読む」（000001 はどちらも超える）
  const clamps = await page.evaluate(() =>
    [...document.querySelectorAll('.pj-clamp-w')].map(el => {
      const t = el.querySelector('p');
      const lh = parseFloat(getComputedStyle(t).lineHeight);
      return { lines: Math.round(t.clientHeight / lh), over: t.scrollHeight > t.clientHeight + 1, button: !!el.querySelector('button') };
    })
  );
  check(where, '目的と概要は3行でたたみ、あふれるときは「続きを読む」', clamps.length === 2 && clamps.every(c => c.lines <= 3 && c.over === c.button), clamps);
  const more = page.locator('.pj-clamp-w > .lnk').first();
  if (await more.count()) {
    const h0 = await page.locator('.pj-clamp-w p').first().evaluate(el => el.clientHeight);
    await more.click();
    const h1 = await page.locator('.pj-clamp-w p').first().evaluate(el => el.clientHeight);
    check(where, '「続きを読む」で全文', (await more.getAttribute('aria-expanded')) === 'true' && h1 > h0 && (await more.innerText()).includes('とじる'), { h0, h1 });
    await more.click();
  }
  const ct = page.locator('.pj-pg .k-more-b').first();
  await ct.click();
  check(where, '契約の中身を開く', (await ct.getAttribute('aria-expanded')) === 'true' && (await page.locator('.pj-ct:not([hidden])').count()) === 1);
  await ct.click();
  check(where, '内訳の表は、はじめはたたんである', !(await page.locator('.pj-tbl .tbl').isVisible()));
  await page.locator('.pj-tbl .k-fold-t').click();
  check(where, '推移を表で見る', await page.locator('.pj-tbl .tbl').isVisible());
  const firstCols = await page.evaluate(() => {
    const w = document.querySelector('.pj-tbl .tbl-wrap').getBoundingClientRect();
    return [...document.querySelectorAll('.pj-tbl thead th')].slice(0, 4).map(th => ({ t: th.textContent, inside: th.getBoundingClientRect().right <= w.right + 1 }));
  });
  check(where, '表は、図と同じ列（年度・使えたお金・使ったお金・執行率）が先で、横にずらさず見える', firstCols.map(c => c.t).join() === '年度,使えたお金,使ったお金,執行率' && firstCols.every(c => c.inside), firstCols);
  const sheet = page.locator('.pj-links a[href^="https://rssystem.go.jp/"]');
  check(where, '公式のシートへのリンク（新しいタブ）', (await sheet.count()) === 1 && (await sheet.getAttribute('target')) === '_blank');
  const pjTabs = await newTabSaid(page, '#v-project');
  // 公式のことば（予算事業ID・主要経費・事業区分・進め方）：押す・フォーカスで短い説明。読み上げでは、ことばの説明として読む
  const headTerms = await page.locator('#v-project :is(.pj-meta, .pj-tags) .pj-term').evaluateAll(bs =>
    bs.map(b => ({ t: b.textContent.trim(), d: (document.getElementById(b.getAttribute('aria-describedby') || '') || {}).textContent || '' }))
  );
  const termOf = t => headTerms.find(x => x.t === t) || { d: '' };
  // 実施方法の値（「分担金・拠出金」は中に「・」を含むので、シートの値の一覧から拾う）
  const methodsText = await page.locator('#v-project .pj-tags dd.pj-kind').innerText();
  const methodsShown = ['直接実施', '補助', '負担', '交付', '分担金・拠出金', 'その他'].filter(m => methodsText.includes(m));
  // 事業区分の値（「前年度事業」など）
  const kindShown = (await page.locator('#v-project .pj-tags > div', { hasText: '事業区分' }).locator('dd').innerText()).trim();
  check(
    where,
    '事業：公式のことばには、公式の説明から書いた短い説明（この事業の値の説明だけ）',
    termOf('予算事業ID').d.includes('年度をまたいで同じ事業をつなぐ') &&
      termOf('主要経費').d.includes('主要経費別分類') &&
      methodsShown.length > 0 &&
      methodsShown.every(m => termOf('進め方').d.includes(`${m}：`)) &&
      /事業$/.test(kindShown) &&
      termOf('事業区分').d.includes(`${kindShown}：`) &&
      (await page.locator('#v-project .pj-cat[title]').count()) === 0,
    { headTerms, methodsShown, kindShown }
  );
  const tipNow = () =>
    page.evaluate(() => {
      const t = document.querySelector('.tip');
      if (!t || t.hidden) return null;
      const r = t.getBoundingClientRect();
      return { b: t.querySelector('b').textContent, s: t.querySelector('span').textContent, inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight };
    });
  // 描画を2回待つ（ことばまでページが動いたときの知らせ（scroll）は、次の描画で届く。届いたあとも出ているか）
  const twoFrames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const toEnd = () => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  // ページの下にいるところから、ことばを押す・フォーカスする（ページが動く）
  await toEnd();
  await page.locator('#v-project .pj-meta .pj-term').click();
  await twoFrames();
  const tipTap = await tipNow();
  await page.keyboard.press('Escape');
  await twoFrames();
  const tipEsc = await tipNow();
  await toEnd();
  await page.locator('#v-project .pj-tags .pj-term').first().focus();
  await twoFrames();
  const tipFocus = await tipNow();
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await twoFrames();
  const tipBlur = await tipNow();
  check(
    where,
    '事業：ことばを押すと説明が画面の中に出て、Esc で消える。フォーカスでも出て、外れると消える（ことばまでページが動いたあとも出たまま）',
    !!tipTap && tipTap.b === '予算事業ID' && tipTap.s.includes('年度をまたいで') && tipTap.inView && tipEsc === null && !!tipFocus && tipFocus.b === '主要経費' && tipFocus.inView && tipBlur === null,
    { tipTap, tipEsc, tipFocus, tipBlur }
  );
  const pjHeads = await titleOnly(page, '#v-project', ['お金のゆくえ', '支出先', '予算と執行の推移']);
  check(where, '事業：見出しの名前は題だけ（年度・件数・目盛りの一言は見出しの横に）', pjHeads.ok && (await page.locator('#v-project :is(#pjFlow, #pjPay, #pjYear) .k-side > .k-note').count()) === 3, pjHeads);
  // 支出先の一覧の見出し（h3）も、名前は題だけ（何先かは見出しの横に）。一覧ごとに、何先かの一言が1つ
  const plHeads = await titleOnly(page, '#v-project .pj-pl', [], 3);
  const plLists = await page.locator('#v-project .pj-pl').count();
  check(
    where,
    '事業：支出先の一覧の見出しの名前は題だけ（何先かは見出しの横に）',
    plLists >= 1 && plHeads.ok && plHeads.all.length === plLists && plHeads.all.every(n => ['府省から直接', 'その先（再委託など）'].includes(n)) && (await page.locator('#v-project .pj-pl .pj-pl-n').count()) === plLists,
    { ...plHeads, plLists }
  );
  check(where, '事業：新しいタブで開くリンクは、どれもそう伝える', pjTabs.n >= 3 && pjTabs.said === pjTabs.n, pjTabs);
  check(where, '「この事業名でさがす」', ((await page.locator('.pj-links a[href^="#search/"]').getAttribute('href')) || '').length > 8);
  check(where, 'お金のゆくえ：3本の横棒', (await page.locator('.pj-flow .pj-fb').count()) === 3);
  check(where, 'お金のゆくえ：3本目の端にも金額と、使ったお金に対する割合', /\d/.test(await page.locator('.pj-flow .pj-fb').nth(2).locator('.pj-fb-v').innerText()) && /使ったお金の[\d.]+%/.test(await page.locator('.pj-flow .pj-fb').nth(2).locator('.pj-fb-l').innerText()));
  check(where, 'お金のゆくえ：読み上げ用の表', (await page.locator('.pj-flow .sr table tr').count()) >= 3);
  const keyNames = await page.locator('.pj-flow-key .pj-flow-kn').allInnerTexts();
  const listNames = await page.locator('.pj-pl').first().locator('.pj-pg h4').evaluateAll(hs => hs.map(h => (h.querySelector('.pj-pg-a') || h).textContent.trim()));
  check(where, '横棒の色の支出先は、一覧の上から同じ順', keyNames.filter(n => !/^(使わなかったお金|そのほか|一覧に載っていない分|支出先の一覧に載っていない分)/.test(n)).every((n, i) => (listNames[i] || '').startsWith(n)), { keyNames, listNames: listNames.slice(0, 6) });
  await noOverflow('#project/000001');
  await shot('project');

  if (picks.exceed) {
    await go('project/' + picks.exceed.id);
    await page.waitForSelector('#v-project .pj-title');
    const note = await page.locator('.pj-flow .pj-note').innerText();
    check(where, '支出先が執行額を超える事業：割合を描かず、1行で知らせる（原因は決めつけない）', note.includes('大きい支払い') && note.includes('誤り') && (await page.locator('.pj-flow .pj-fb').count()) <= 2, note);
    check(where, '支出先が執行額を超える事業：一覧の行にも割合は出さない', (await page.locator('.pj-pg .pj-share').count()) === 0);
    await noOverflow('#project（超える）');
    await shot('project-exceed');
  }
  if (picks.unreconciled) {
    const p = picks.unreconciled;
    const l = latestSpent(p);
    await go('project/' + p.id);
    await page.waitForSelector('#v-project .pj-flow');
    const main = await page.locator('#v-project').innerText();
    const fig = await page.locator('.pj-keys .pj-figs').innerText();
    check(where, '数字が合わない事業：大きく出す数字に、執行率の代わりに「シートの数字が合いません」', fig.includes('シートの数字が合いません') && !fig.includes('執行率'), { id: p.id, fig });
    check(where, '数字が合わない事業：100%を超える執行率を、ページのどこにも出さない', !main.includes(fmtRate(l[7])), { id: p.id, rate: fmtRate(l[7]) });
    const warn = page.locator('.pj-flow .pj-note.is-doubt');
    const warnText = (await warn.count()) ? await warn.innerText() : '';
    check(where, '数字が合わない事業：お金のゆくえに、合わないことと、記入のまちがいかもしれないこと', warnText.includes('シートの数字が合いません') && warnText.includes('記入のまちがい'), warnText);
    if (p.sheet) {
      const link = warn.locator(`a[href="${p.sheet}"]`);
      check(where, '数字が合わない事業：その知らせから公式のシートへ1回で（新しいタブ）', (await link.count()) === 1 && (await link.getAttribute('target')) === '_blank');
      const unTabs = await newTabSaid(page, '#v-project');
      check(where, '数字が合わない事業：新しいタブで開くリンクは、どれもそう伝える', unTabs.n >= 3 && unTabs.said === unTabs.n, unTabs);
    }
    check(
      where,
      '数字が合わない事業：支出先の棒・割合・「一覧に載っていない分」を出さない',
      (await page.locator('.pj-flow .pj-fb').count()) <= 2 && (await page.locator('.pj-flow-key .pj-flow-kv').count()) === 0 && !main.includes('一覧に載っていない分'),
      p.id
    );
    check(where, '数字が合わない事業：使ったお金の横棒は、合わない印（しま）で描く', (await page.locator('.pj-flow .pj-fb i.pj-doubt').count()) === 1);
    check(where, '数字が合わない事業：支出先の一覧に割合を出さず、そのことを1行で', (await page.locator('.pj-pg .pj-share').count()) === 0 && main.includes('使ったお金に対する割合は出していません'));
    // 支出先の横棒は、支出先の金額で目盛りを決める（まちがっているかもしれない執行額にそろえない）。いちばん大きい支出先は、いっぱいまで
    const fill = await page.locator('.pj-pl').first().locator('.pj-bar').first().evaluate(el => {
      const i = el.querySelector('i');
      return i ? i.getBoundingClientRect().width / el.getBoundingClientRect().width : 0;
    });
    check(where, '数字が合わない事業：支出先の横棒は、支出先の金額の目盛り', fill > 0.9, fill);
    // 推移：合わない年度の使ったお金は右はしで止め、印を付ける。ほかの年度の横棒が見える
    const yr = await page.evaluate(() =>
      [...document.querySelectorAll('.pj-yr-b')].map(b => [...b.querySelectorAll('i')].map(i => ({ h: i.getBoundingClientRect().width / i.parentElement.getBoundingClientRect().width, doubt: i.classList.contains('pj-doubt') })))
    );
    const doubtBars = yr.flat().filter(x => x.doubt);
    const others = yr.flat().filter(x => !x.doubt);
    check(where, '数字が合わない事業：推移の目盛りは、合わない年度の執行額で決めない', doubtBars.length >= 1 && doubtBars.every(x => x.h <= 1.01) && Math.max(...others.map(x => x.h)) > 0.9, yr);
    // 凡例の「右はしで止めています」は、止めた年度があるときだけ
    const legend = await page.locator('#pjYear .pj-legend').innerText();
    check(where, '数字が合わない事業：推移の凡例は、止めたときだけ「右はしで止めています」', legend.includes('数字が合わない年度') && legend.includes('右はしで止めています') === yearScale(p).capped, { id: p.id, legend });
    await page.locator('.pj-tbl .k-fold-t').click();
    const tblText = await page.locator('.pj-tbl').innerText();
    check(where, '数字が合わない事業：表の執行率は「合わない」、理由を1行で', tblText.includes('合わない') && tblText.includes('シートの数字が合いません') && !tblText.includes(fmtRate(l[7])), tblText.slice(0, 200));
    await noOverflow('#project（数字が合わない）');
    await shot('project-unreconciled');
  } else check(where, 'データに、支出先の年度の執行率が100%を超える事業がある', false);
  if (picks.doubtShown) {
    // 合わない年度の使ったお金が目盛りの中に収まる事業：実際の長さで描き、凡例に「右はしで止めています」と書かない
    const p = picks.doubtShown;
    await go('project/' + p.id);
    await page.waitForSelector('#v-project .pj-years');
    const legend = await page.locator('#pjYear .pj-legend').innerText();
    check(where, '合わない年度が目盛りの中に収まる事業：凡例は「数字が合わない年度」だけ', legend.includes('数字が合わない年度') && !legend.includes('右はしで止めています'), { id: p.id, legend });
    const yr = await page.evaluate(() => [...document.querySelectorAll('.pj-yr-b i.pj-doubt')].map(i => i.getBoundingClientRect().width / i.parentElement.getBoundingClientRect().width));
    check(where, '合わない年度が目盛りの中に収まる事業：その線は、右はしより短い', yr.length >= 1 && yr.every(h => h < 0.999), { id: p.id, yr });
  } else check(where, 'データに、合わない年度が推移の目盛りの中に収まる事業がある', false);
  if (picks.band) {
    await go('project/' + picks.band.id);
    await page.waitForSelector('#v-project .pj-title');
    const pct = s => parseFloat(s.replace(/[^\d.]/g, '')) || 0;
    const keySum = (await page.locator('.pj-flow-key .pj-flow-kv').allInnerTexts()).reduce((a, s) => a + pct(s), 0);
    // 割合は、1つの行の中で、数の途中で折れない（390px で「4 / 7.6%」と分かれていた）
    const cut = await page.locator('.pj-pg .pj-share').evaluateAll(es => es.filter(e => e.getClientRects().length !== 1 || e.getBoundingClientRect().height > 32).map(e => e.textContent));
    check(where, '支出先の割合は、数の途中で折れない', cut.length === 0, cut);
    const rowSum = (await page.locator('.pj-pl').first().locator('.pj-pg .pj-share').allInnerTexts()).reduce((a, s) => a + pct(s), 0);
    check(where, '支出先が少し（1%以内）超える事業：割合を足しても100%を超えない', keySum <= 100.3 && rowSum <= 100.3, { id: picks.band.id, keySum, rowSum });
  }
  // 支出先が直接の相手だけで終わるシート：この先に、だれにいくら支払われたかはシートに書かれていないと言い、公式のシートへ。ほかの事業では言わない。
  // 「この先の支払いは、シートに書かれていない」とは言わない（シートの図に、名前も金額も無い「医療機関」のような先があることがある）
  for (const [kind, says] of [['ends', true], ['goesOn', false], ['cutOff', false]]) {
    const p = picks[kind];
    if (!p) {
      check(where, `データに、支出先の終わり方が「${kind}」の事業がある`, false);
      continue;
    }
    await go('project/' + p.id);
    await page.waitForSelector('#v-project #pjPay .pj-pl');
    const pay = (await page.locator('#pjPay').innerText()).replace(/\s+/g, '');
    const said = pay.includes('この先に支払い（再委託など）があっても、だれにいくら支払われたかは、シートに書かれていません。');
    const link = await page.locator('#pjPay .pj-more-note a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, says ? '支出先が直接の相手だけのシート：この先に、だれにいくら支払われたかは書かれていないと言い、公式のシートへのリンク' : `この先の支出先がシートにある（あるかもしれない）事業（${kind}）では、そう言わない`, said === says && (!says || !p.sheet || link.includes(p.sheet)), { id: p.id, said, link });
  }
  if (picks.namesOnly) {
    await go('project/' + picks.namesOnly.id);
    await page.waitForSelector('#v-project .pj-title');
    const head = await page.locator('#pjPay .k-side').innerText();
    const amounts = await page.locator('.pj-pg .k-amt').allInnerTexts();
    check(where, '支出先の金額がどれも0の事業：年度も0円も出さない', !head.includes('年度') && head.includes('金額の記載なし') && amounts.every(a => !/0円/.test(a)), { id: picks.namesOnly.id, head, amounts: amounts.slice(0, 3) });
  }
  if (picks.noExecPaid) {
    await go('project/' + picks.noExecPaid.id);
    await page.waitForSelector('#v-project .pj-title');
    const head = await page.locator('#pjPay .k-side').innerText();
    check(where, '支出先の年度の執行額が無い事業：その年度の支払いとは書かない', !head.includes('年度') && (await page.locator('.pj-pg .pj-share').count()) === 0, { id: picks.noExecPaid.id, head });
  }
  if (picks.multiCat) {
    await go('project/' + picks.multiCat.id);
    await page.waitForSelector('#v-project .pj-title');
    const cap = await page.locator('.pj-tags .k-note').innerText();
    check(where, '区分が2つ以上の事業：一覧は先頭の区分で数えることを1行で', cap.includes(`「${picks.multiCat.cats[0]}」`), cap);
  }
  if (picks.longName) {
    await go('project/' + picks.longName.id);
    await page.waitForSelector('#v-project .pj-title');
    const t = await page.evaluate(() => {
      const h = document.querySelector('#v-project .pj-title');
      const lh = parseFloat(getComputedStyle(h).lineHeight);
      return { lines: Math.round(h.clientHeight / lh), text: h.textContent };
    });
    check(where, 'とても長い名前：3行でたたみ、名前の文字はすべて残す', t.lines <= 3 && t.text === tidy(picks.longName.name) && (await page.locator('.pj-title-more').count()) === 1, t.lines);
    await page.locator('.pj-title-more').click();
    const open = await page.evaluate(() => {
      const h = document.querySelector('#v-project .pj-title');
      return h.scrollHeight <= h.clientHeight + 1;
    });
    check(where, '「名前をすべて見る」で全部見える', open && (await page.locator('.pj-title-more').getAttribute('aria-expanded')) === 'true');
  }
  if (picks.specialOnly) {
    await go('project/' + picks.specialOnly.id);
    await page.waitForSelector('#v-project .pj-title');
    const sub = await page.locator('.pj-keys .pj-fig-s').first().innerText();
    check(where, '特別会計だけの事業', sub.includes('特別会計') && sub.includes(picks.specialOnly.accounts[0]), sub);
  }
  if (picks.noExec) {
    await go('project/' + picks.noExec.id);
    await page.waitForSelector('#v-project .pj-title');
    // 「まだ」と言うのは、シートの年度から始まる事業だけ（前からの事業は、シートに書かれていないだけなので、そう言う）
    const none = (await page.locator('#pjFlow .k-text').innerText()).replace(/\u200b/g, '');
    const fresh = picks.noExec.start != null && picks.noExec.start >= index.sheetYear;
    check(where, '執行の記録がない事業：記録が無いことを言う（「まだ」は、今年度からの事業だけ）', none.includes('使ったお金（執行額）の記録がありません。') && none.includes('まだ') === fresh, { id: picks.noExec.id, start: picks.noExec.start, none });
    await noOverflow('#project（執行なし）');
  }
  await done();
}

/** 1つの支出先 */
async function payee(v) {
  const { where, page, shot, go, noOverflow, closeDock, done } = v;
  await page.goto(BASE + '#projects');
  await page.waitForSelector('#v-projects .pj-list > li');
  await closeDock();
  /* ---------- 1つの支出先 ---------- */
  await go('payee/' + corps[0].id);
  await page.waitForSelector('#v-payee .pj-title');
  check(where, '支出先：合計と件数', (await page.locator('#v-payee .pj-figs').innerText()).includes(num(corps[0].k)));
  check(where, '支出先：事業は最大5つ', (await page.locator('.pj-pps > li').count()) === new Set(corps[0].p).size);
  const nta = page.locator('#v-payee a[href^="https://www.houjin-bangou.nta.go.jp/"]');
  check(where, '支出先：国税庁の法人番号公表サイトへ', (await nta.count()) === 1 && (await nta.getAttribute('target')) === '_blank');
  check(where, '支出先：二重に数えることの注意', (await page.locator('#v-payee .pj-keys .k-sup').innerText()).includes('二重'));
  const paid = await page.locator('.pj-pp .k-amt .pj-yen').allInnerTexts();
  const yenOf = s => {
    const m = /([\d,.]+)(兆|億|万)?円/.exec(s.replace(/\s/g, ''));
    return m ? parseFloat(m[1].replace(/,/g, '')) * ({ 兆: 1e12, 億: 1e8, 万: 1e4 }[m[2]] || 1) : 0;
  };
  check(where, '支出先：事業は出している金額の大きい順', paid.map(yenOf).every((v, i, a) => i === 0 || a[i - 1] >= v), paid);
  check(where, '支出先：事業ごとに公式のシートへ（新しいタブ）', (await page.locator('.pj-pp a.pj-pp-s[target="_blank"]').count()) === (await page.locator('.pj-pp').count()));
  check(where, '支出先：数字の近くに出典', (await page.locator('#v-payee .pj-keys a.srcl[target="_blank"]').count()) === 1);
  const pyTabs = await newTabSaid(page, '#v-payee');
  const pyHeads = await titleOnly(page, '#v-payee', ['この支出先に支払った事業']);
  check(where, '支出先：見出しの名前は題だけ（並べ方の一言は見出しの横に）', pyHeads.ok && (await page.locator('#pyProj .k-side > .k-note').innerText()).length > 0, pyHeads);
  check(where, '支出先：新しいタブで開くリンクは、どれもそう伝える', pyTabs.n >= 3 && pyTabs.said === pyTabs.n, pyTabs);
  await noOverflow('#payee');
  await shot('payee');

  // 出しきれない記載がある法人：その数と、次の行き先（公式のサイトの「シート検索」。支出先名でさがせる）を1回で。新しいタブで開くと伝える
  const many = corps.find(c => c.id === '8010401050387') || corps.find(c => c.k > 20 && new Set(c.p).size >= 5);
  if (many) {
    await go('payee/' + many.id);
    await page.waitForSelector('#pyProjH');
    const note = page.locator('#v-payee .pj-more-note');
    const noteText = (await note.count()) ? await note.innerText() : '';
    const next = note.locator('a[href="https://rssystem.go.jp/project"]');
    check(
      where,
      '支出先：出しきれない記載は、数と、公式の「シート検索」への道（新しいタブ）',
      noteText.includes(`全部で${num(many.k)}回`) &&
        noteText.includes('「シート検索」で、支出先名からさがせます') &&
        (await next.count()) === 1 &&
        (await next.getAttribute('target')) === '_blank' &&
        (await note.getByRole('link', { name: /シート検索を開く.*（新しいタブで開きます）/ }).count()) === 1,
      { corp: many.id, k: many.k, noteText }
    );
    await noOverflow('#payee（出しきれない記載）');
    await shot('payee-more');
  } else check(where, 'データに、出しきれない記載のある法人がある', false);

  // 金額が0の記載：事業の画面と同じく「0円」と出さず、横棒も付けない。2つの画面で同じ行の言い方がそろう
  const ppOf = id => page.locator(`.pj-pp:has(a.pj-pp-n[href="#project/${id}"])`);
  const fig0 = async () => ({ dt: await page.locator('#v-payee .pj-figs dt').first().innerText(), dd: await page.locator('#v-payee .pj-figs dd').first().innerText() });
  if (payPicks.zeroRow) {
    const { corp: c, project: p } = payPicks.zeroRow;
    await go('payee/' + c.id);
    await page.waitForSelector('#pyProjH');
    const row = ppOf(p.id);
    const text = await row.innerText();
    check(where, '支出先：記載が0の事業は「金額の記載なし」（0円・横棒なし）', text.includes('金額の記載なし') && !/(^|[^\d,.])0円/.test(text) && (await row.locator('.pj-bar').count()) === 0, { corp: c.id, project: p.id, text });
    check(where, '支出先：記載が0の事業にも公式のシートへのリンク', (await row.locator('a.pj-pp-s[target="_blank"]').count()) === (p.sheet ? 1 : 0));
    const f0 = await fig0();
    check(where, '支出先：合計に年度を付けるのは、合計があり、どの事業にも支出先の年度の執行額があるときだけ', f0.dt.includes('年度') === payPicks.zeroRow.year && /円/.test(f0.dd), { corp: c.id, ...f0 });
    await noOverflow('#payee（記載が0の事業）');
    await shot('payee-zero-row');
    await go('project/' + p.id);
    await page.waitForSelector('#pjPayH');
    const same = await page.locator(`.pj-pg:has(a.pj-pg-a[href="#payee/${c.id}"]) .k-amt`).first().innerText();
    check(where, '事業の画面の同じ行も「金額の記載なし」', same.includes('金額の記載なし'), same);
  } else check(where, 'データに、記載が0の事業がある法人', false);
  if (payPicks.zeroTotal) {
    const { corp: c, project: p } = payPicks.zeroTotal;
    await go('payee/' + c.id);
    await page.waitForSelector('#pyProjH');
    const f = await fig0();
    check(where, '支出先：合計が0なら「金額の記載なし」、年度を付けない', f.dd.includes('金額の記載なし') && !f.dt.includes('年度') && !/円/.test(f.dd), { corp: c.id, ...f });
    const main = await page.locator('#v-payee').innerText();
    check(where, '支出先：合計が0の法人の画面に「0円」が無い', !/(^|[^\d,.])0円/.test(main), c.id);
    const pyHead = await page.locator('#pyProj .k-side').innerText();
    check(where, '支出先：合計が0の法人では「支出額の大きい順」と書かない', pyHead.startsWith('この支出先に支払った事業') && !pyHead.includes('大きい順'), pyHead);
    if (p && !p.payees.some(x => x.amount > 0) && !p.payees.some(x => x.corp === c.id)) {
      const na = await ppOf(p.id).innerText();
      check(where, '支出先がどれも0の事業では「上位10件に入っていない」と言わない', !na.includes('大きい') && na.includes('金額の記載はありません'), { corp: c.id, project: p.id, na });
    }
    const moreNote = await page.locator('#v-payee .pj-more-note').count();
    check(where, '支出先：「全部で…回」は、出していない記載があるときだけ', moreNote === (c.k > payPicks.zeroTotal.covered ? 1 : 0), { corp: c.id, k: c.k, covered: payPicks.zeroTotal.covered, moreNote });
    await noOverflow('#payee（合計が0）');
    await shot('payee-zero-total');
    // 支出先のタブでも、同じ法人を「0円」と出さない
    await go('projects/' + paramsArg({ tab: 'payees', q: c.id }));
    await page.waitForSelector(`.pj-list a.pj-row[href="#payee/${c.id}"]`);
    const listed = await page.locator(`.pj-list > li:has(a.pj-row[href="#payee/${c.id}"]) .k-amt`).innerText();
    check(where, '支出先のタブ：合計が0の法人は「金額の記載なし」', listed.includes('金額の記載なし') && !/円/.test(listed), listed);
  } else check(where, 'データに、記載の合計が0の法人がある', false);
  if (payPicks.noExecCorp) {
    const { corp: c } = payPicks.noExecCorp;
    await go('payee/' + c.id);
    await page.waitForSelector('#pyProjH');
    const f = await fig0();
    check(where, '支出先：執行額の記録がない年度の事業に記載のある法人は、合計に年度を付けない', !f.dt.includes('年度') && /円/.test(f.dd), { corp: c.id, ...f });
  }
  await done();
}

/** 見つからないとき・キーボード・押すところの大きさ */
async function keys(v) {
  const { where, size, scheme, page, go, noOverflow, closeDock, done } = v;
  await page.goto(BASE + '#projects');
  await page.waitForSelector('#v-projects .pj-list > li');
  await closeDock();
  /* ---------- 見つからないとき ---------- */
  for (const [h, text] of [
    ['project/999999', 'この事業は見つかりませんでした'],
    ['project/abc', 'この事業は見つかりませんでした'],
    ['payee/0000000000000', 'この支出先は見つかりませんでした'],
    ['payee/xyz', 'この支出先は見つかりませんでした']
  ]) {
    await go(h);
    await page.waitForSelector('.pj-missing h1');
    check(where, `見つからない：${h}`, (await page.locator('.pj-missing h1').innerText()) === text && (await page.locator('.pj-missing a.btn').count()) === 1);
    await noOverflow(h);
  }

  /* ---------- キーボード ---------- */
  await page.goto(BASE + '#projects');
  await page.waitForSelector('#v-projects .pj-over .pj-figs');
  // 「本文へ」：開いたページの最初の Tab で止まり、フォーカスしたときだけ見える（主なボタンと同じ塗り）。
  // 押すと、アドレスも履歴もそのままで、画面の見出し（画面が変わったときのフォーカスと同じ所）へ。次の Tab は本文の中。
  // 同じ文書の中でアドレスだけ変えると、画面が変わったときのフォーカスが本文に置かれるので、読み込み直して、文書のはじめから Tab する
  await page.reload();
  await page.waitForSelector('#v-projects .pj-over .pj-figs');
  await closeDock();
  const hiddenSkip = await page.evaluate(() => { const a = document.querySelector('a.skip'); const r = a && a.getBoundingClientRect(); return a ? { w: Math.round(r.width), h: Math.round(r.height) } : null; });
  check(where, '「本文へ」は、フォーカスするまで見えない', !!hiddenSkip && hiddenSkip.w <= 1 && hiddenSkip.h <= 1, hiddenSkip);
  await page.keyboard.press('Tab');
  const skip = await page.evaluate(() => {
    const a = document.activeElement;
    const r = a.getBoundingClientRect();
    const cs = getComputedStyle(a);
    // 主なボタン（塗り）と同じ色を、その場で測る
    const probe = document.createElement('span');
    probe.style.color = 'var(--on-fill)';
    probe.style.background = 'var(--fill)';
    document.body.append(probe);
    const fill = [getComputedStyle(probe).backgroundColor, getComputedStyle(probe).color];
    probe.remove();
    return { cls: a.className, text: a.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), win: innerWidth, bg: cs.backgroundColor, color: cs.color, outline: cs.outlineStyle, fill };
  });
  check(where, '最初の Tab は「本文へ」：画面の中に出て、フォーカスの枠が見える', skip.cls === 'skip' && skip.text === '本文へ' && skip.w >= 44 && skip.h >= 30 && skip.top >= 0 && skip.left >= 0 && skip.right <= skip.win && skip.outline === 'solid', skip);
  check(where, '「本文へ」は、主なボタンと同じ塗りと字の色で、字が読める（4.5以上）', skip.bg === skip.fill[0] && skip.color === skip.fill[1] && contrast(skip.bg, skip.color) >= 4.5, { ...skip, contrast: contrast(skip.bg, skip.color) });
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `projects-skip-${size.name}-${scheme}.png`), clip: { x: 0, y: 0, width: size.width, height: 120 } });
  }
  const skipBefore = await page.evaluate(() => ({ hash: location.hash, len: history.length, y: Math.round(scrollY) }));
  await page.keyboard.press('Enter');
  const skipAfter = await page.evaluate(() => ({ hash: location.hash, len: history.length, y: Math.round(scrollY), h1: !!document.activeElement && document.activeElement.matches('#main h1'), text: document.activeElement && document.activeElement.textContent.trim() }));
  check(where, '「本文へ」を押すと、アドレスも履歴もそのままで、画面の見出し（h1）へ', skipAfter.h1 && skipAfter.hash === skipBefore.hash && skipAfter.len === skipBefore.len, { skipBefore, skipAfter });
  await page.keyboard.press('Tab');
  check(where, '「本文へ」のあとの Tab は、本文の中', await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('#main') && !document.activeElement.matches('h1')), await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)));
  let reached = await page.evaluate(() => !!document.activeElement && document.activeElement.id === 'pjQ');
  for (let i = 0; i < 40 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => !!document.activeElement && document.activeElement.id === 'pjQ');
  }
  check(where, 'キーボードで検索欄に届く', reached);
  let rankFocus = null;
  for (let i = 0; i < 12 && !rankFocus; i++) {
    await page.keyboard.press('Tab');
    rankFocus = await page.evaluate(() => {
      const a = document.activeElement;
      // 行のどこを押しても動く名前なので、枠は行全体を囲む（名前の ::after）
      return a && a.matches('.pj-rank-row') ? getComputedStyle(a, '::after').outlineStyle : null;
    });
  }
  check(where, 'キーボードで府省の横棒に届き、フォーカスの枠が見える', rankFocus === 'solid', rankFocus);
  check(where, 'タブは押された状態を伝える', (await page.locator('.pj-tabs button[aria-pressed="true"]').count()) === 1);

  /* ---------- 電話の幅：押すところは44px以上（文の中のリンクは除く） ---------- */
  if (size.width < STEP.words) {
    for (const h of ['projects', 'project/000001', 'payee/' + corps[0].id]) {
      await go(h);
      await page.waitForSelector(h === 'projects' ? '.pj-over' : '#v-' + h.split('/')[0] + ' .pj-title');
      await still(page);
      const small = await lowTargets(page);
      check(where, `押すところは44px以上：${h}`, small.length === 0, small.slice(0, 6));
    }
  }
  await done();
}

/** 読み込み中：さがす欄は先に出ている */
async function waiting(size, scheme) {
  const where = `${size.name}/${scheme}`;
  // 届く前と後で検索欄の位置をくらべる。初めて開いた人には、どちらのときも書体はまだ無いので、書体を空で答えてそろえる
  const { context: c3, page: p3, errors: e3 } = await newPage(size, scheme, BASE, 'fallback');
  let release;
  const held = new Promise(r => (release = r));
  await c3.route('**/data/rs/index.json', async r => {
    await held;
    await r.continue();
  });
  await p3.goto(BASE + '#projects');
  await p3.waitForSelector('#v-projects .pj-sk-wrap');
  const st = await p3.evaluate(() => ({
    input: !!document.querySelector('#pjQ'),
    disabled: [...document.querySelectorAll('.pj-sels select')].map(s => s.disabled),
    sorts: document.querySelectorAll('.pj-sort .seg button').length,
    y: Math.round(document.querySelector('#pjQ').getBoundingClientRect().top)
  }));
  check(where, '読み込み中も、検索欄・選択欄・並べ方は出ている（選択欄は読み込めるまで押せない）', st.input && st.disabled.length === 2 && st.disabled.every(Boolean) && st.sorts === 3, st);
  if (size === SIZES[0] && scheme === 'light') {
    // 待つのが長くなったら（4秒）、灰色の箱だけでなく、まだ読み込んでいることを言葉で伝える
    check(where, '読み込み中：はじめは言葉を足さない', (await p3.locator('#v-projects .wait-note').count()) === 0);
    await p3.waitForSelector('#v-projects .pj-sk-wrap .wait-note', { timeout: 8000 });
    const note = await p3.locator('#v-projects .wait-note').innerText();
    check(where, '読み込み中：待つのが長くなったら、まだ読み込んでいると言葉で伝える', note.includes('まだ読み込んでいます') && note.includes('事業のデータ'), note);
  }
  await p3.locator('#pjQ').type('保育');
  release();
  await p3.waitForSelector('#v-projects .pj-list > li');
  await still(p3);
  const after = await p3.evaluate(() => ({ y: Math.round(document.querySelector('#pjQ').getBoundingClientRect().top), focus: document.activeElement && document.activeElement.id, hash: location.hash }));
  check(where, '読み込み中に打ったことばは残り、読み込めても検索欄は動かない', after.focus === 'pjQ' && after.hash === '#projects/' + paramsArg({ q: '保育' }) && after.y === st.y, { st, after });
  check(where, '読み込み中：コンソールのエラーがない', e3.length === 0, e3.slice(0, 5));
  await F.fallbackProof(p3, where);
  await c3.close();
}

/** データが無いとき */
async function absent(size, scheme) {
  const where = `${size.name}/${scheme}`;
  const absentBase = ABSENT || BASE;
  const { context: c2, page: p2, errors: e2 } = await newPage(size, scheme, absentBase);
  if (!ABSENT)
    await c2.route('**/data/rs/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>ゆくえ</title>' }));
  for (const h of ['projects', 'projects/tab=payees', 'project/000001', 'payee/' + corps[0].id]) {
    await p2.goto(absentBase + '#' + h);
    // ファイルが無い（ページが返ってきた）ときも、見に来た人には「読み込めませんでした」と「もう一度読み込む」（運営の言い方は出さない）
    await p2.waitForSelector('.pj-fail');
    const t = await p2.locator('.pj-fail .lf-h').innerText();
    const box = p2.locator('.pj-fail:not([data-lf="line"])');
    const whole = (await p2.locator('.pj-fail').allInnerTexts()).join('\n');
    check(where, `データが無いとき：${h}`, /^(事業|支出先)のデータを読み込めませんでした$/.test(t) && !whole.includes('まだ取り込まれていません') && (await box.getAttribute('role')) === 'status' && (await box.locator('button:has-text("もう一度読み込む")').count()) === 1, whole);
    check(where, `データが無いとき、一覧は節の大きさ（h2）、1件の画面は画面の大きさ（h1）：${h}`, (await p2.locator(`.pj-fail[data-lf="${h.startsWith('projects') ? 'section' : 'view'}"] ${h.startsWith('projects') ? 'h2' : 'h1'}.lf-h`).count()) === 1);
    check(where, `データが無いとき、ナビは使える：${h}`, (await p2.locator('.hdr').count()) === 1);
    const m = await p2.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth }));
    check(where, `データが無いとき、はみ出さない：${h}`, m.doc <= m.win, m);
  }
  if (SHOTS) await p2.screenshot({ path: path.join(SHOTS, `projects-absent-${size.name}-${scheme}.png`), fullPage: true });
  await p2.goto(absentBase + '#flow');
  await p2.waitForSelector('section.view[data-view="flow"]');
  check(where, 'データが無くても、お金の流れは出る', (await p2.locator('#v-flow').count()) === 1);
  check(where, 'データが無いとき、コンソールのエラーがない', e2.filter(e => !/404|Failed to load resource/.test(e)).length === 0, e2.slice(0, 5));
  await c2.close();
}

async function windowed() {
  /* ---------- 一覧に置く行：「もっと見る」を何度押しても、置く行は240件まで（上から外し、「前の60件を見る」でまた出す） ---------- */
  for (const [size, scheme] of [
    [SIZES[1], 'light'],
    [SIZES[0], 'dark']
  ]) {
    const WINDOW = 240;
    const where = `置く行/${size.name}/${scheme}`;
    console.log(`\n== ${where} ==`);
    const { context, page, errors } = await newPage(size, scheme);
    const rowsNow = () => page.locator('#v-projects .pj-list > li').count();
    const label = () => page.locator('#pjList .feed-more:not(#pjEarlier) .cap').innerText();
    const moreBtn = () => page.locator('#pjList .feed-more:not(#pjEarlier) .btn');
    const topOf = h => page.evaluate(x => { const a = document.querySelector(`#v-projects a.pj-row[href="${x}"]`); return a ? Math.round(a.getBoundingClientRect().top) : null; }, h);
    // 置いている行ごとの横棒の長さ（style の％）。押す前と後で、続けて置いている行の長さが変わらないか（目盛りは並べた全部から）
    const barsNow = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#v-projects .pj-list > li')].map(li => [li.querySelector('a.pj-row').getAttribute('href'), [...li.querySelectorAll('.pj-bar > i')].map(i => i.style.width).join(' ')])));
    const barCmp = { pairs: 0, moved: [] };
    const sameBars = (a, b, at) => {
      for (const h of Object.keys(b)) {
        if (!(h in a)) continue;
        barCmp.pairs++;
        if (a[h] !== b[h] && barCmp.moved.length < 5) barCmp.moved.push({ at, h, before: a[h], after: b[h] });
      }
    };
    const pressMore = async () => {
      const before = await label();
      await moreBtn().click();
      await page.waitForFunction(b => { const c = document.querySelector('#pjList .feed-more:not(#pjEarlier) .cap'); return c && c.textContent !== b; }, before);
    };
    await page.goto(BASE + '#projects/sort=rate');
    await page.waitForSelector('#v-projects .pj-list > li');
    if (size.width < STEP.dock && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
    const total = Number((await page.locator('#pjList .k-cnt .n').first().innerText()).replace(/,/g, ''));
    // 指やマウスで押す：読んでいる所（スクロール）は動かさず、フォーカスは足した行の最初へ（見える所にある）。足した件数を1回だけ読み上げる
    const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await moreBtn().scrollIntoViewIfNeeded();
    await frame();
    const lastBefore = await page.locator('#v-projects .pj-list > li:last-child a.pj-row').getAttribute('href');
    const yPress = await page.evaluate(() => Math.round(scrollY));
    await spyOn(page);
    await pressMore();
    const byPointer = await page.evaluate(h => {
      const a = document.activeElement;
      const next = document.querySelector(`#v-projects a.pj-row[href="${h}"]`)?.closest('li')?.nextElementSibling?.querySelector('a.pj-row');
      const r = a.getBoundingClientRect();
      const top = document.querySelector('.hdr').getBoundingClientRect().bottom;
      const tab = document.querySelector('.tabbar');
      const bottom = tab && tab.getBoundingClientRect().height ? tab.getBoundingClientRect().top : innerHeight;
      return { first: !!next && a === next, inView: r.top >= top - 1 && r.bottom <= bottom + 1, y: Math.round(scrollY) };
    }, lastBefore);
    check(where, '指やマウスで「もっと見る」：読んでいる所は動かず、フォーカスは足した行の最初（見える所）', byPointer.first && byPointer.inView && Math.abs(byPointer.y - yPress) <= 2, { ...byPointer, yPress });
    check(where, '「もっと見る」：足した件数を1回だけ読み上げる', JSON.stringify(await saidOn(page)) === JSON.stringify(['60件を追加しました']), await saidOn(page));
    for (let i = 0; i < 2; i++) await pressMore();
    check(where, '3回押すまで（240件まで）は、上を外さない', (await rowsNow()) === WINDOW && (await page.locator('#pjEarlier').count()) === 0 && (await label()) === `${num(total)}件のうち、${num(WINDOW)}件を表示しています`, await label());
    // 4回目：下に60件、上から60件を外す。押す前にいちばん下にあった行は、画面の同じ高さに残る
    const lastHref = await page.locator('#v-projects .pj-list > li:last-child a.pj-row').getAttribute('href');
    // 押す人は、ボタンが見える所まで来ている
    await moreBtn().scrollIntoViewIfNeeded();
    const lastTop = await topOf(lastHref);
    const bars3 = await barsNow();
    await pressMore();
    const lastTop2 = await topOf(lastHref);
    sameBars(bars3, await barsNow(), '4回目');
    check(where, '4回目：置く行は240件のまま、件数の行は「61〜300件目」', (await rowsNow()) === WINDOW && (await label()) === `${num(total)}件のうち、61〜300件目を表示しています`, { rows: await rowsNow(), label: await label() });
    check(where, '上の行を外しても、押す前にいちばん下にあった行は、画面の同じ高さ', lastTop != null && lastTop2 != null && Math.abs(lastTop2 - lastTop) <= 2, { lastTop, lastTop2 });
    check(where, '一覧の番号は61から（読み上げで、何件目かが分かる）', (await page.locator('#v-projects .pj-list').getAttribute('start')) === '61');
    const earlier = await textNow(page.locator('#pjEarlier'));
    check(where, '一覧の上に「前の60件を見る」「1件目から見る」と、件数の行', earlier.includes('前の60件を見る') && earlier.includes('1件目から見る') && earlier.includes('61〜300件目'), earlier);
    const m0 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth }));
    check(where, '一覧の上のボタンがあっても、横にはみ出さない', m0.doc <= m0.win, m0);
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.locator('#pjEarlier').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, `projects-window-${size.name}-${scheme}.png`) });
    }
    // キーボード：「もっと見る」で Enter を押すと、フォーカスは足した行の最初へ移り（見える所にある。ボタンのままだと、足した行より後ろで、
    // 押すたびに画面の外へ離れていく）、足した件数を1回だけ読み上げる。次の Tab は、足した2行目。
    // 押しつづけるときは、Tab で進む人と同じく、ボタンへ戻ってから押す。置く行は240件まで
    let most = 0;
    const keyMoves = [];
    for (let i = 0; i < 6; i++) {
      const before = await label();
      const barsBefore = await barsNow();
      const lastHref = await page.locator('#v-projects .pj-list > li:last-child a.pj-row').getAttribute('href');
      await moreBtn().focus();
      await spyOn(page);
      await page.keyboard.press('Enter');
      await page.waitForFunction(b => { const c = document.querySelector('#pjList .feed-more:not(#pjEarlier) .cap'); return c && c.textContent !== b; }, before);
      sameBars(barsBefore, await barsNow(), `キーボード${i + 1}回目`);
      most = Math.max(most, await rowsNow());
      const at = await page.evaluate(h => {
        const a = document.activeElement;
        const li = document.querySelector(`#v-projects a.pj-row[href="${h}"]`)?.closest('li');
        const first = li?.nextElementSibling?.querySelector('a.pj-row');
        const second = li?.nextElementSibling?.nextElementSibling?.querySelector('a.pj-row');
        const r = a.getBoundingClientRect();
        const top = document.querySelector('.hdr').getBoundingClientRect().bottom;
        const tab = document.querySelector('.tabbar');
        const bottom = tab && tab.getBoundingClientRect().height ? tab.getBoundingClientRect().top : innerHeight;
        return { first: !!first && a === first, inView: r.top >= top - 1 && r.bottom <= bottom + 1, second: second ? second.getAttribute('href') : null };
      }, lastHref);
      const spoken = await saidOn(page);
      await page.keyboard.press('Tab');
      const tabbed = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('href'));
      keyMoves.push({ ...at, said: spoken.join('/'), tab: !!at.second && tabbed === at.second });
    }
    const keyOk = keyMoves.every(m => m.first && m.inView && m.tab && m.said === '60件を追加しました');
    check(where, 'キーボードで6回押す：フォーカスは毎回、足した行の最初（見える所）、次の Tab は足した2行目、読み上げは1回ずつ。置く行は240件まで', keyOk && most === WINDOW && (await label()) === `${num(total)}件のうち、421〜660件目を表示しています`, { keyMoves: keyMoves.filter(m => !(m.first && m.inView && m.tab && m.said === '60件を追加しました')), most, label: await label() });
    // 深いところから1件を開いて「戻る」：同じ範囲、同じ位置
    const deepRow = page.locator('#v-projects .pj-list > li').nth(150).locator('a.pj-row');
    await deepRow.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -80));
    const yDeep = await page.evaluate(() => Math.round(scrollY));
    const deepHref = await deepRow.getAttribute('href');
    await deepRow.click();
    await page.waitForSelector('#v-project .pj-title');
    await page.evaluate(() => history.back());
    await page.waitForSelector('#v-projects .pj-list > li');
    await fontsSettled(page);
    await page.waitForFunction(y => Math.abs(scrollY - y) <= 40, yDeep, { timeout: 3000 }).catch(() => undefined);
    const yBack = await page.evaluate(() => Math.round(scrollY));
    const backTop = await topOf(deepHref);
    check(where, '深いところから開いて「戻る」：同じ範囲（421〜660件目）、同じ位置、開いた行が見える', (await label()) === `${num(total)}件のうち、421〜660件目を表示しています` && Math.abs(yBack - yDeep) <= 40 && backTop != null && backTop >= 0 && backTop <= size.height, { label: await label(), yDeep, yBack, backTop });
    await page.waitForFunction(h => !!document.activeElement && document.activeElement.getAttribute('href') === h, deepHref, { timeout: 10000 }).catch(() => undefined);
    check(where, '深いところから開いて「戻る」：フォーカスは開いた行', (await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('href'))) === deepHref, await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)));
    // 「前の60件を見る」：上に60件、下から60件を外す。一覧の上の端は、画面の同じ高さ
    await page.locator('#pjEarlier').scrollIntoViewIfNeeded();
    const olTop = await page.evaluate(() => Math.round(document.querySelector('#v-projects .pj-list').getBoundingClientRect().top));
    const barsLater = await barsNow();
    await page.locator('#pjEarlier .btn').first().click();
    await page.waitForFunction(() => /361〜600件目/.test(document.querySelector('#pjList .feed-more:not(#pjEarlier) .cap').textContent));
    const olTop2 = await page.evaluate(() => Math.round(document.querySelector('#v-projects .pj-list').getBoundingClientRect().top));
    sameBars(barsLater, await barsNow(), '前の60件');
    check(where, '「前の60件を見る」：361〜600件目、置く行は240件、一覧の上の端は同じ高さ', (await rowsNow()) === WINDOW && Math.abs(olTop2 - olTop) <= 2, { rows: await rowsNow(), olTop, olTop2 });
    // 執行率の順では、予算の大きな事業が下のほうにある。置く範囲から目盛りを取ると、押すたびに横棒が伸び縮みする
    check(where, '「もっと見る」「前の60件を見る」を押しても、続けて置いている行の横棒の長さは同じ（目盛りは並べた全部から）', barCmp.pairs >= WINDOW * 6 && barCmp.moved.length === 0, barCmp);
    // いちばん上まで戻ると、ボタンは消え、フォーカスは1件目へ
    await page.locator('#pjEarlier .btn').first().focus();
    for (let i = 0; i < 12 && (await page.locator('#pjEarlier').count()); i++) {
      const before = await label();
      await page.keyboard.press('Enter');
      await page.waitForFunction(b => { const c = document.querySelector('#pjList .feed-more:not(#pjEarlier) .cap'); return c && c.textContent !== b; }, before);
    }
    await page.waitForFunction(() => !document.querySelector('#pjEarlier'));
    const firstHref = await page.locator('#v-projects .pj-list > li:first-child a.pj-row').getAttribute('href');
    const focused = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('href'));
    check(where, 'いちばん上まで戻ると：1〜240件目、ボタンは消え、フォーカスは1件目の行', (await rowsNow()) === WINDOW && (await label()) === `${num(total)}件のうち、${num(WINDOW)}件を表示しています` && focused === firstHref, { label: await label(), focused, firstHref });
    // 「1件目から見る」：60件に戻し、一覧の見出しへ
    for (let i = 0; i < 5; i++) await pressMore();
    await page.locator('#pjEarlier .lnk').click();
    await page.waitForFunction(() => !document.querySelector('#pjEarlier'));
    await page.waitForFunction(() => document.activeElement && document.activeElement.matches('#pjListH'), null, { timeout: 3000 }).catch(() => undefined);
    const headIn = await page.evaluate(() => { const b = document.querySelector('#pjListH').getBoundingClientRect(); return b.top >= -1 && b.top < innerHeight; });
    check(where, '「1件目から見る」：60件に戻り、フォーカスと画面は一覧の見出しへ', (await rowsNow()) === 60 && headIn && (await page.evaluate(() => document.activeElement.matches('#pjListH'))), { rows: await rowsNow(), headIn });
    // 深いところで打つ：置く行は240件までなので、打ちかえたときに消す行も多くない
    for (let i = 0; i < 6; i++) await pressMore();
    const beforeType = await rowsNow();
    await page.locator('#pjQ').fill('補助');
    // 打ったことばで絞った一覧（件数の行が、全件ではない数で始まる）が出るのを待つ
    await page.waitForFunction(t => { const c = document.querySelector('#pjList .feed-more:not(#pjEarlier) .cap'); return /q=/.test(location.hash) && c && !c.textContent.startsWith(t); }, `${num(total)}件のうち、`);
    check(where, '深いところでことばを打つ：打つ前も240件まで、打つと60件から', beforeType === WINDOW && (await rowsNow()) <= 60 && (await page.locator('#pjEarlier').count()) === 0, { beforeType, after: await rowsNow(), label: await label() });
    // 条件を元に戻す（打ったことばを消す）：同じ条件にまた来ても、前に出していた件数（181〜420件目）は引き継がず、60件から。
    // アドレスが変わっても、一覧が描き直されるまでは、前の条件（「補助」）の一覧が画面に残っている（遅い機械では、その間に次の行まで進む）。
    // 条件なしの一覧（全件の件数の行）が出るのを待ってから、読む・押す
    await page.locator('#pjQ').fill('');
    await page.waitForFunction(t => { const c = document.querySelector('#pjList .feed-more:not(#pjEarlier) .cap'); return !/q=/.test(location.hash) && c && c.textContent.startsWith(t); }, `${num(total)}件のうち、`);
    check(where, '打ったことばを消して元の条件に戻すと、60件から（前に出していた件数は引き継がない）', (await rowsNow()) === 60 && (await page.locator('#pjEarlier').count()) === 0 && (await label()) === `${num(total)}件のうち、60件を表示しています`, { rows: await rowsNow(), label: await label() });
    if (size.width < STEP.dock) {
      // いちばん下まで（5,000件あまり）：置く行は240件のまま。最後は件数の行だけ。上で確かめた「執行率の順・条件なし・60件」から押していく
      let presses = 0;
      let peak = 0;
      while ((await moreBtn().count()) && presses < 200) {
        await pressMore();
        presses++;
        if (presses % 10 === 0) peak = Math.max(peak, await rowsNow());
      }
      check(where, `いちばん下まで（${presses}回）：置く行は240件のまま、「もっと見る」は消え、件数の行は残る`, peak === WINDOW && (await rowsNow()) === WINDOW && (await label()) === `${num(total)}件のうち、${num(total - WINDOW + 1)}〜${num(total)}件目を表示しています`, { presses, peak, label: await label() });
      const nodes = await page.evaluate(() => document.getElementsByTagName('*').length);
      check(where, 'いちばん下でも、ページの要素は数千まで（全部を置いたときは7万近く）', nodes < 6000, nodes);
    }
    // 支出先のタブも同じ
    await page.goto(BASE + '#projects/tab=payees');
    await page.waitForSelector('#v-projects .pj-list a.pj-row[href^="#payee/"]');
    for (let i = 0; i < 3; i++) await pressMore();
    const payBars = await barsNow();
    await pressMore();
    check(where, '支出先：4回押すと、置く行は240件、件数の行は「61〜300件目」', (await rowsNow()) === WINDOW && (await label()) === `${num(payees.items.length)}件のうち、61〜300件目を表示しています`, { rows: await rowsNow(), label: await label() });
    // 支出先は額の順なので、上を外すと、置く範囲のいちばん大きな額が変わる
    const payCmp = { pairs: 0, moved: [] };
    const payNow = await barsNow();
    for (const h of Object.keys(payNow)) if (h in payBars) { payCmp.pairs++; if (payBars[h] !== payNow[h] && payCmp.moved.length < 5) payCmp.moved.push({ h, before: payBars[h], after: payNow[h] }); }
    check(where, '支出先：上を外しても、続けて置いている行の横棒の長さは同じ', payCmp.pairs === WINDOW - 60 && payCmp.moved.length === 0, payCmp);
    // 予算の順・要求の順も同じ（予算の順は額の順なので、上を外すと、置く範囲のいちばん大きな額が変わる）
    for (const sort of ['budget', 'request']) {
      await page.goto(BASE + '#projects/' + paramsArg({ sort }));
      await page.waitForSelector('#v-projects .pj-list > li');
      const cmp = { pairs: 0, moved: [] };
      for (let i = 0; i < 4; i++) {
        const before = await barsNow();
        await pressMore();
        const after = await barsNow();
        for (const h of Object.keys(after)) if (h in before) { cmp.pairs++; if (before[h] !== after[h] && cmp.moved.length < 5) cmp.moved.push({ i, h, before: before[h], after: after[h] }); }
      }
      check(where, `${sort === 'budget' ? '予算の順' : '要求の順'}：4回押して上を外しても、続けて置いている行の横棒の長さは同じ`, (await rowsNow()) === WINDOW && cmp.pairs === 60 + 120 + 180 + (WINDOW - 60) && cmp.moved.length === 0, cmp);
    }
    check(where, 'コンソールのエラーがない（置く行）', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

async function entries() {
  /* ---------- 履歴の項目ごとの範囲と位置：「戻る」「進む」・読み込み直しで、件数の行と、いちばん上に見えている行がそろう ---------- */
  // 位置は、件数の行（出している範囲）と、上の帯のすぐ下に見えている行（とそのずれ）でくらべる（スクロールの量は、書体や幅で変わる）。
  // スクロールしたあとは、2コマ待ってから離れる（スクロールの知らせが届いてから。読む人が離れるまでには、いつも届いている）
  for (const [size, scheme] of [
    [SIZES[1], 'light'],
    [SIZES[0], 'dark']
  ]) {
    const where = `履歴の項目/${size.name}/${scheme}`;
    console.log(`\n== ${where} ==`);
    const { context, page, errors } = await newPage(size, scheme);
    const CAP = '#pjList .feed-more:not(#pjEarlier) .cap';
    const label = () => textNow(page.locator(CAP));
    const pressMore = async () => {
      const before = await label();
      await page.locator('#pjList .feed-more:not(#pjEarlier) .btn').click();
      await page.waitForFunction(([sel, b]) => { const c = document.querySelector(sel); return c && c.textContent !== b; }, [CAP, before]);
    };
    const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const closeDock = async () => {
      if (size.width < STEP.dock && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
    };
    // 上の帯のすぐ下に見えているもの：一覧の行ならその行き先、ほかは要素の名前と文のはじめ。ずれ（px）も。
    // 待つ条件の中からも呼ぶので、文書ごとに window に置く（このサイトは文字列を実行しない：CSP の script-src 'self'）
    await context.addInitScript(`window.__topSig = () => {
      const band = document.querySelector('.hdr').getBoundingClientRect().bottom;
      const main = document.getElementById('main');
      const box = main.getBoundingClientRect();
      for (let dy = 2; dy < 240; dy += 6) {
        const el = document.elementFromPoint(box.left + box.width / 2, band + dy);
        if (!el || !main.contains(el)) continue;
        const row = el.closest('.pj-list > li');
        const it = row || el.closest('li, tr, p, h1, h2, h3, dt, dd, button, a, section') || el;
        const a = row && row.querySelector('a.pj-row');
        const name = a ? a.getAttribute('href') : it.tagName + ':' + (it.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 24);
        return { name, off: Math.round(it.getBoundingClientRect().top - band) };
      }
      return null;
    };`);
    const TOP = '__topSig()';
    const place = async () => ({ label: await label(), top: await page.evaluate(TOP), hash: await page.evaluate(() => decodeURIComponent(location.hash)) });
    // 前と同じ件数の行・同じ行が上に来るまで待つ（来なければ、そのまま失敗に数える）
    const sameAs = async want => {
      await page
        .waitForFunction(
          ([w, cap]) => {
            const c = document.querySelector(cap);
            if ((c ? c.textContent : '') !== w.label) return false;
            const t = window.__topSig();
            return !!t && !!w.top && t.name === w.top.name && Math.abs(t.off - w.top.off) <= 24;
          },
          [want, CAP],
          { timeout: 20000 }
        )
        .catch(() => undefined);
      const now = await place();
      return { ok: now.label === want.label && !!now.top && !!want.top && now.top.name === want.top.name && Math.abs(now.top.off - want.top.off) <= 24, want, now };
    };
    // 上の帯（狭い幅では下のタブ）の「お金の流れ」で離れる。Playwright の click は、押す前に要素を見える所へ動かそうとして、
    // 上に貼りついた帯のリンクでもページを数十px動かすことがある（人が押すときは動かない）ので、押した知らせだけを送る
    const leaveByNav = async () => {
      await page.locator('a[href="#flow"]:visible').first().dispatchEvent('click');
      await page.waitForSelector('#v-flow');
    };

    await page.goto(BASE + '#projects/sort=rate');
    await page.waitForSelector('#v-projects .pj-list > li');
    await closeDock();
    await fontsSettled(page);

    // 1. 深いところ（181〜420件目）から、ナビで別の画面へ行き、「戻る」：同じ範囲、同じ行が上に
    for (let i = 0; i < 6; i++) await pressMore();
    await page.locator('#v-projects .pj-list > li').nth(150).scrollIntoViewIfNeeded();
    await frame();
    const left1 = await place();
    await leaveByNav();
    await page.goBack();
    const r1 = await sameAs(left1);
    check(where, 'ナビで離れて「戻る」：同じ範囲（181〜420件目）、いちばん上に見えている行も同じ', r1.ok && left1.label.includes('181〜420件目'), r1);
    // フォーカスは、戻した位置で見えている所（開いた行が無いときは、見えている最初の行）。戻し終えてから置くので、置かれるのを待つ
    await page.waitForFunction(() => !!document.activeElement && document.activeElement.matches('a.pj-row'), null, { timeout: 10000 }).catch(() => undefined);
    check(where, 'ナビで離れて「戻る」：フォーカスは、戻した位置で見えている行', await page.evaluate(() => { const a = document.activeElement; if (!a || !a.matches('a.pj-row')) return false; const r = a.getBoundingClientRect(); return r.top >= document.querySelector('.hdr').getBoundingClientRect().bottom - 1 && r.bottom <= innerHeight; }), await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)));

    // 2. 1件を開いて「戻る」のあと、さらに4回押して（421〜660件目）、ナビで離れて「戻る」：前に読んだ範囲（181〜420件目）ではなく、いまの範囲。
    // 1. の結果によらないよう、新しい項目で深くしなおす
    await page.goto(BASE + '#flow');
    await page.waitForSelector('#v-flow');
    await page.goto(BASE + '#projects/sort=rate');
    await page.waitForSelector('#v-projects .pj-list > li');
    for (let i = 0; i < 6; i++) await pressMore();
    const row = page.locator('#v-projects .pj-list > li').nth(150).locator('a.pj-row');
    await row.scrollIntoViewIfNeeded();
    await frame();
    const atOpen = await place();
    const openHref = await row.getAttribute('href');
    await row.click();
    await page.waitForSelector('#v-project .pj-title');
    await page.goBack();
    const r2a = await sameAs(atOpen);
    await page.waitForFunction(h => !!document.activeElement && document.activeElement.getAttribute('href') === h, openHref, { timeout: 10000 }).catch(() => undefined);
    check(where, '1件を開いて「戻る」：同じ範囲、同じ行が上に、フォーカスは開いた行', r2a.ok && (await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('href'))) === openHref, r2a);
    for (let i = 0; i < 4; i++) await pressMore();
    await page.locator('#v-projects .pj-list > li').nth(200).scrollIntoViewIfNeeded();
    await frame();
    const left2 = await place();
    await leaveByNav();
    await page.goBack();
    const r2 = await sameAs(left2);
    check(where, 'そのあと押して深くしてから離れて「戻る」：いまの範囲（421〜660件目）と行（古い範囲を読まない）', r2.ok && left2.label.includes('421〜660件目'), r2);

    // 3. 読み込み直す：同じ範囲、同じ行が上に（このタブに書いておいた位置）
    await page.reload();
    await page.waitForSelector('#v-projects .pj-list > li');
    const r3 = await sameAs(left2);
    check(where, '読み込み直す（深い一覧）：同じ範囲、同じ行が上に', r3.ok, r3);

    // 3a. 位置と目印は、その履歴の項目（history.state の ykAt）にだけ書く。このタブの保存場所（sessionStorage）には何も書かず、
    //     localStorage には、マイページが言う4つ（設定・申請の準備・「AIに聞く」を開いていたか・ウォッチ）のほかは書かない
    const kept = () => page.evaluate(() => ({ session: Object.keys(sessionStorage), local: Object.keys(localStorage).filter(k => k.startsWith('yukue.')), at: !!(history.state && history.state.ykAt) }));
    const k3 = await kept();
    check(where, '読み込み直しで戻す位置は、履歴の項目にだけ書く（sessionStorage には何も書かない。localStorage は設定・申請の準備・AIに聞く・ウォッチだけ）', k3.at && k3.session.length === 0 && k3.local.every(k => ['yukue.profile', 'yukue.apps', 'yukue.dock', 'yukue.watch'].includes(k)), k3);
    // マイページの「すべて消す」のあとも、読み込み直したあとも、このサイトのものは何も残らない（画面の説明「ほかにありません」「もうありません」のとおり）
    await page.goto(BASE + '#me');
    await page.waitForSelector('#me-keep');
    await wipeAll(page);
    await page.waitForFunction(() => /すべて消しました/.test(document.querySelector('#me-keep .me-msg')?.textContent || ''), null, { timeout: 10000 }).catch(() => undefined);
    const wiped = await kept();
    await page.reload();
    await page.waitForSelector('#me-keep');
    await frame();
    const wipedReload = await kept();
    // 「すべて消す」は「AIに聞く」を開いていたかも消すので、狭い幅では欄がまた開く
    await closeDock();
    check(where, '「すべて消す」のあと：localStorage にも sessionStorage にも、このサイトのものは残らない。読み込み直したあとも', wiped.session.length === 0 && wiped.local.length === 0 && wipedReload.session.length === 0 && wipedReload.local.length === 0, { wiped, wipedReload });

    // 3c. このタブの保存場所（sessionStorage）が使えない環境（サイトのデータを止める設定など）でも、読み込み直すと、範囲と位置がそろう
    //     （位置は履歴の項目に書くので、どちらも戻る）
    {
      const nb = await newPage(size, scheme);
      await nb.context.addInitScript(() => {
        Object.defineProperty(window, 'sessionStorage', {
          get() {
            throw new DOMException('このページでは使えません', 'SecurityError');
          }
        });
      });
      await nb.context.addInitScript(`window.__topSig = ${await page.evaluate(() => window.__topSig.toString())};`);
      const p = nb.page;
      const nbPlace = async () => ({ label: await textNow(p.locator(CAP)), top: await p.evaluate(() => window.__topSig()) });
      await p.goto(BASE + '#projects/sort=rate');
      await p.waitForSelector('#v-projects .pj-list > li');
      if (size.width < STEP.dock && (await p.locator('#shell.dock-open').count())) await p.click('.dock .icon-btn');
      await fontsSettled(p);
      for (let i = 0; i < 6; i++) {
        const before = await p.locator(CAP).innerText();
        await p.locator('#pjList .feed-more:not(#pjEarlier) .btn').click();
        await p.waitForFunction(([sel, b]) => { const c = document.querySelector(sel); return c && c.textContent !== b; }, [CAP, before]);
      }
      await p.locator('#v-projects .pj-list > li').nth(150).scrollIntoViewIfNeeded();
      await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const nbLeft = await nbPlace();
      await p.reload();
      await p.waitForSelector('#v-projects .pj-list > li');
      await p
        .waitForFunction(([w, cap]) => { const c = document.querySelector(cap); const t = window.__topSig(); return !!c && c.textContent === w.label && !!t && t.name === w.top.name && Math.abs(t.off - w.top.off) <= 24; }, [nbLeft, CAP], { timeout: 20000 })
        .catch(() => undefined);
      const nbNow = await nbPlace();
      check(where, 'sessionStorage が使えなくても、読み込み直すと同じ範囲（181〜420件目）、同じ行が上に', nbLeft.label.includes('181〜420件目') && nbNow.label === nbLeft.label && !!nbNow.top && !!nbLeft.top && nbNow.top.name === nbLeft.top.name && Math.abs(nbNow.top.off - nbLeft.top.off) <= 24, { nbLeft, nbNow });
      check(where, 'コンソールのエラーがない（sessionStorage が使えない）', nb.errors.length === 0, nb.errors.slice(0, 5));
      await nb.context.close();
    }

    // 3b. 書体が届く前に戻すとき（初めて開いたときのまま：書体は、戻したあとに届き、行の高さが変わる）。離れたときは書体が入っていて、
    //     戻した直後は代わりの書体なので、位置だけでは別の行になる。同じ行を上に合わせ、書体が届いたあとも、その行のまま。
    //     この確かめだけ 'first-visit'（書体が届く時期そのものを見るため）。測るのは、どちらも書体がそろってから
    {
      const fv = await newPage(size, scheme, BASE, 'first-visit');
      await fv.context.addInitScript(`window.__topSig = ${await page.evaluate(() => window.__topSig.toString())};`);
      const p = fv.page;
      const fontsIn = () =>
        p.waitForFunction(() => !!document.querySelector('link[href*="fonts-"]') && document.fonts.status === 'loaded' && [...document.fonts].some(f => f.status === 'loaded'), null, { timeout: 30000 });
      const fvPlace = async () => ({ label: await textNow(p.locator(CAP)), top: await p.evaluate(() => window.__topSig()) });
      await p.goto(BASE + '#projects/sort=rate');
      await p.waitForSelector('#v-projects .pj-list > li');
      if (size.width < STEP.dock && (await p.locator('#shell.dock-open').count())) await p.click('.dock .icon-btn');
      for (let i = 0; i < 6; i++) {
        const before = await p.locator(CAP).innerText();
        await p.locator('#pjList .feed-more:not(#pjEarlier) .btn').click();
        await p.waitForFunction(([sel, b]) => { const c = document.querySelector(sel); return c && c.textContent !== b; }, [CAP, before]);
      }
      await fontsIn();
      await p.locator('#v-projects .pj-list > li').nth(150).scrollIntoViewIfNeeded();
      await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const fvLeft = await fvPlace();
      await p.reload();
      await p.waitForSelector('#v-projects .pj-list > li');
      await fontsIn();
      await p
        .waitForFunction(([w, cap]) => { const c = document.querySelector(cap); const t = window.__topSig(); return !!c && c.textContent === w.label && !!t && t.name === w.top.name && Math.abs(t.off - w.top.off) <= 24; }, [fvLeft, CAP], { timeout: 20000 })
        .catch(() => undefined);
      await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const fvNow = await fvPlace();
      check(where, '読み込み直す（書体が届く前に戻す）：同じ範囲、同じ行が上に。書体が届いたあとも', fvNow.label === fvLeft.label && !!fvNow.top && !!fvLeft.top && fvNow.top.name === fvLeft.top.name && Math.abs(fvNow.top.off - fvLeft.top.off) <= 24, { fvLeft, fvNow });
      check(where, 'コンソールのエラーがない（書体が届く前に戻す）', fv.errors.length === 0, fv.errors.slice(0, 5));
      await fv.context.close();
    }

    // 4. 一覧の中の「戻る」「進む」（全体の姿の府省の横棒で条件をえらぶ）：深くしてから横棒まで戻って押し、「戻る」で範囲も位置も、「進む」でも
    await page.goto(BASE + '#projects');
    await page.waitForSelector('#v-projects .pj-over .pj-figs');
    for (let i = 0; i < 5; i++) await pressMore();
    await page.locator('#v-projects .pj-list > li').nth(150).scrollIntoViewIfNeeded();
    await frame();
    const bar = page.locator('#pjRankM .pj-rank-row').nth(1);
    await bar.scrollIntoViewIfNeeded();
    await frame();
    const left4 = await place();
    await bar.click();
    await page.waitForFunction(() => /#projects\/m=/.test(location.hash));
    await page.waitForFunction(() => !!document.activeElement && document.activeElement.matches('#pjListH'), null, { timeout: 5000 }).catch(() => undefined);
    await frame();
    const there4 = await place();
    await page.goBack();
    const r4 = await sameAs(left4);
    check(where, '一覧の中の「戻る」（府省の横棒でえらんだあと）：えらぶ前の範囲（121〜360件目）、同じ所が上に', r4.ok && left4.label.includes('121〜360件目'), r4);
    await page.goForward();
    const r4f = await sameAs(there4);
    check(where, '一覧の中の「進む」：えらんだ府省の一覧の、離れたときの所', r4f.ok && there4.hash.includes('m='), r4f);
    // 支出先のタブでも同じ（深くしてから、上のタブで「事業」へ行き、「戻る」）
    await page.goto(BASE + '#projects/tab=payees');
    await page.waitForSelector('#v-projects .pj-list a.pj-row[href^="#payee/"]');
    for (let i = 0; i < 5; i++) await pressMore();
    await page.locator('#v-projects .pj-list > li').nth(150).scrollIntoViewIfNeeded();
    await frame();
    const tabBtn = page.locator('.pj-tabs button').first();
    await tabBtn.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -40));
    await frame();
    const left5 = await place();
    await tabBtn.click();
    await page.waitForFunction(() => !/tab=payees/.test(location.hash));
    await page.waitForSelector('#v-projects .pj-list a.pj-row[href^="#project/"]');
    await page.goBack();
    const r5 = await sameAs(left5);
    check(where, '支出先のタブ：上のタブで離れて「戻る」：同じ範囲（121〜360件目）、同じ所が上に', r5.ok && left5.label.includes('121〜360件目'), r5);

    // 5. 長い1件の画面（事業）を下まで読んで読み込み直す：同じ所が上に
    const longId = (picks.exceed || picks.multiCat || lite[0]).id;
    await page.goto(BASE + '#project/' + longId);
    await page.waitForSelector('#v-project .pj-title');
    await page.waitForSelector('#v-project .pj-flow');
    await fontsSettled(page);
    await page.evaluate(() => window.scrollTo(0, Math.round((document.documentElement.scrollHeight - innerHeight) * 0.6)));
    await frame();
    const left6 = await place();
    await page.reload();
    await page.waitForSelector('#v-project .pj-title');
    await page
      .waitForFunction(w => { const t = window.__topSig(); return !!t && t.name === w.top.name && Math.abs(t.off - w.top.off) <= 24; }, left6, { timeout: 20000 })
      .catch(() => undefined);
    const now6 = await place();
    check(where, '長い1件の画面で読み込み直す：同じ所が上に', left6.top && now6.top && now6.top.name === left6.top.name && Math.abs(now6.top.off - left6.top.off) <= 24 && (await page.evaluate(() => scrollY)) > 400, { left6, now6 });

    // 6. 日本語の変換：変換しているあいだは絞り込まず、アドレスも読み上げも変えない。決めたら1回で絞り込み、件数を1回だけ読み上げる
    await page.goto(BASE + '#projects');
    await page.waitForSelector('#v-projects .pj-over .pj-figs');
    const cdp = await context.newCDPSession(page);
    await page.locator('#pjQ').focus();
    await spyOn(page);
    const sumNow = async () => Number((await page.locator('#pjList .k-cnt .n').first().innerText()).replace(/,/g, ''));
    const imeBefore = { hash: await page.evaluate(() => location.hash), len: await page.evaluate(() => history.length), sum: await sumNow() };
    const steps = [];
    for (const t of ['こ', 'こそ', 'こそだ', 'こそだて', '子育て']) {
      await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
      await page.waitForFunction(v => document.getElementById('pjQ').value === v, t);
      await frame();
      steps.push({ t, hash: await page.evaluate(() => location.hash), sum: await sumNow(), said: (await saidOn(page)).length });
    }
    check(where, '変換しているあいだは、絞り込まず、アドレスも読み上げも変えない', steps.every(x => x.hash === imeBefore.hash && x.sum === imeBefore.sum && x.said === 0), steps);
    await cdp.send('Input.insertText', { text: '子育て' });
    await page.waitForFunction(() => location.hash === '#projects/' + 'q=' + encodeURIComponent('子育て'));
    const wantIme = rows.filter(r => terms('子育て').every(t => r.folded.includes(t))).length;
    await page.waitForFunction(() => (window.__said || []).filter(Boolean).length > 0, null, { timeout: 10000 }).catch(() => undefined);
    const imeAfter = { len: await page.evaluate(() => history.length), sum: await sumNow(), said: await saidOn(page), focus: await page.evaluate(() => document.activeElement && document.activeElement.id) };
    check(where, '変換を決めたら1回で絞り込み、履歴は積まず、フォーカスは欄のまま', imeAfter.sum === wantIme && imeAfter.len === imeBefore.len && imeAfter.focus === 'pjQ', { imeAfter, wantIme });
    check(where, '打ち終えて落ち着いたら、件数を1回だけ読み上げる', JSON.stringify(imeAfter.said) === JSON.stringify([`${num(wantIme)}事業`]), imeAfter.said);
    await cdp.detach();

    // ページが止まるまで（なめらかに動かしている途中なら、着くまで）待つ：続けて8コマ、位置が変わらない
    const still = () => page.evaluate(() => new Promise(r => { let last = scrollY; let n = 0; const t = () => { if (scrollY === last) { if (++n >= 8) return r(); } else { n = 0; last = scrollY; } requestAnimationFrame(t); }; requestAnimationFrame(t); }));
    // 見えている高さ（上の帯の下から、下のタブの上まで）に、フォーカスしている要素の上の端があるか
    const focusBox = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        const r = a.getBoundingClientRect();
        const band = document.querySelector('.hdr').getBoundingClientRect().bottom;
        const tab = document.querySelector('.tabbar');
        const bottom = tab && tab.getBoundingClientRect().height ? tab.getBoundingClientRect().top : innerHeight;
        return { el: `${a.tagName}.${String(a.className).slice(0, 30)}`, text: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 24), top: Math.round(r.top), band: Math.round(band), bottom: Math.round(bottom), y: Math.round(scrollY), inView: r.top >= band - 1 && r.top < bottom };
      });

    // 7. 本文のリンクから、お金の流れの1項目へ（ホームの「社会保障」など。キーボードの Enter）：画面が図まで動かすので、
    //    フォーカスは見えている所（図の枠）。見出しに置くと、次の Tab でページがいちばん上へ戻ってしまう
    await page.goto(BASE + '#home');
    await page.waitForSelector('#v-home a[href^="#flow/"]');
    await closeDock();
    const flowLink = page.locator('#v-home a[href^="#flow/"]').first();
    const flowHref = await flowLink.getAttribute('href');
    await flowLink.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(h => location.hash === h, flowHref);
    await page.waitForFunction(() => { const a = document.activeElement; return !!a && !!a.closest('#v-flow'); }, null, { timeout: 10000 }).catch(() => undefined);
    await still();
    const fl1 = await focusBox();
    check(where, `本文のリンクでお金の流れの1項目へ（${flowHref}・Enter）：フォーカスは見えている所（上の帯の下）`, fl1.inView && fl1.el !== 'BODY.', fl1);
    await page.keyboard.press('Tab');
    await still();
    const fl2 = await focusBox();
    check(where, 'その次の Tab で、ページが動かない（いちばん上へ戻らない）', Math.abs(fl2.y - fl1.y) <= 4 && fl2.inView, { fl1, fl2 });

    // 8. 政策の動きの「もっと見る」（どの一覧とも同じ決まり）：キーボードで押すと、フォーカスは足した最初の1件（見える所）、
    //    次の Tab は足した1件の中かその先、足した件数を1回だけ読み上げる。指やマウスで押したときは、スクロールを動かさない
    const UP = '#v-updates .feed article.up';
    const upMore = page.locator('#v-updates .feed-more .btn');
    const upFocus = () =>
      page.evaluate(sel => {
        const cards = [...document.querySelectorAll(sel)];
        return cards.findIndex(c => c.contains(document.activeElement));
      }, UP);
    await page.goto(BASE + '#updates');
    await page.waitForSelector('#v-updates .feed-more .btn');
    await closeDock();
    await fontsSettled(page);
    const u0 = await page.locator(UP).count();
    await upMore.focus();
    await spyOn(page);
    await page.keyboard.press('Enter');
    await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length > n, [UP, u0]);
    const uAdded = (await page.locator(UP).count()) - u0;
    await page.waitForFunction(([sel, n]) => { const c = document.querySelectorAll(sel)[n]; return !!c && c.contains(document.activeElement); }, [UP, u0], { timeout: 5000 }).catch(() => undefined);
    const uk = { at: await upFocus(), ...(await focusBox()) };
    check(where, '政策の動き「もっと見る」（キーボード）：フォーカスは足した最初の1件（見える所）', uk.at === u0 && uk.inView, uk);
    await page.waitForFunction(() => (window.__said || []).filter(Boolean).length > 0, null, { timeout: 5000 }).catch(() => undefined);
    check(where, '政策の動き「もっと見る」（キーボード）：足した件数を1回だけ読み上げる', JSON.stringify(await saidOn(page)) === JSON.stringify([`${num(uAdded)}件を追加しました`]), await saidOn(page));
    await page.keyboard.press('Tab');
    check(where, 'その次の Tab は、足した1件の中か、その先', (await upFocus()) >= u0, await focusBox());
    const u1 = await page.locator(UP).count();
    if (await upMore.count()) {
      await upMore.scrollIntoViewIfNeeded();
      await frame();
      const yBefore = await page.evaluate(() => Math.round(scrollY));
      await spyOn(page);
      await upMore.click();
      await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length > n, [UP, u1]);
      const uAdded2 = (await page.locator(UP).count()) - u1;
      await page.waitForFunction(([sel, n]) => { const c = document.querySelectorAll(sel)[n]; return !!c && c.contains(document.activeElement); }, [UP, u1], { timeout: 5000 }).catch(() => undefined);
      await frame();
      const up = { at: await upFocus(), yBefore, ...(await focusBox()) };
      check(where, '政策の動き「もっと見る」（指・マウス）：スクロールは動かさず、フォーカスは足した最初の1件（見える所）', up.at === u1 && up.inView && Math.abs(up.y - yBefore) <= 1, up);
      await page.waitForFunction(() => (window.__said || []).filter(Boolean).length > 0, null, { timeout: 5000 }).catch(() => undefined);
      check(where, '政策の動き「もっと見る」（指・マウス）：足した件数を1回だけ読み上げる', JSON.stringify(await saidOn(page)) === JSON.stringify([`${num(uAdded2)}件を追加しました`]), await saidOn(page));
    } else check(where, '政策の動き：「もっと見る」が2回押せる（120件より多い）', false, u1);

    check(where, 'コンソールのエラーがない（履歴の項目）', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

async function bars() {
  /* ---------- 一覧の横棒：並べ方ごとの、はじめの画面 ---------- */
  // 予算の順・要求の順・支出先のタブは、額の横棒（目盛りは絞り込んだ全部から）。執行率の順は、並べている執行率を0〜100%の決まった目盛りで描く
  // （予算の目盛りでは、執行率の順のはじめの画面は、どれも最小の幅になる）。どの並べ方でも、はじめの画面の横棒が、どれも最小の幅ということはない
  for (const width of [320, 390, 1440]) {
    for (const scheme of SCHEMES) {
      const where = `横棒/${width}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage({ name: String(width), width, height: width > 1000 ? 900 : 844 }, scheme);
      for (const [arg, rate] of [['', false], ['sort=rate', true], ['sort=request', false], [paramsArg({ q: '研究', sort: 'rate' }), true], ['tab=payees', false]]) {
        // 並べ方ごとに、開き直した画面で読む（「はじめの画面」）。アドレスだけを変えると、一覧が描き直されるまで、前の並べ方の一覧
        // （ことばで絞るときは、絞る前の一覧）が画面に残っていて、遅い機械ではそれを読んでしまう
        await page.goto('about:blank');
        await page.goto(BASE + '#projects/' + arg);
        await page.waitForSelector('#v-projects .pj-list a.pj-row');
        if (width < STEP.dock && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
        const name = arg || '予算の順';
        // はじめに置く行（60件）の横棒：描いた幅（部分の計）、枠の幅、使った部分の幅、行に書いた執行率
        const rows = await page.evaluate(() =>
          [...document.querySelectorAll('#v-projects .pj-list > li')].map(a => {
            const bar = a.querySelector('.pj-bar');
            const m = /令和.+年度の執行率 ([\d.,]+)%/.exec(a.innerText);
            const said = m ? Number(m[1].replace(/,/g, '')) : null;
            // シートの数字が合わない行（執行率100%超）：執行率は書かず、合わない印
            const over = /年度の数字が合いません/.test(a.querySelector('.pj-row-x')?.textContent || '');
            if (!bar) return { bar: false, said, over };
            const parts = [...bar.children].map(i => ({ w: i.getBoundingClientRect().width, cls: i.className }));
            return {
              bar: true,
              said,
              over,
              rate: bar.classList.contains('pj-rate'),
              hidden: bar.getAttribute('aria-hidden') === 'true',
              box: bar.getBoundingClientRect().width,
              painted: parts.reduce((s, x) => s + x.w, 0),
              used: parts.filter(x => !x.cls).reduce((s, x) => s + x.w, 0),
              cls: parts.map(x => x.cls || 'used').join(' ')
            };
          })
        );
        const bars = rows.filter(r => r.bar);
        check(where, `${name}：はじめに置く行は60件`, rows.length === 60, rows.length);
        check(where, `${name}：はじめの画面の横棒が、どれも最小の幅（1px）ということはない`, bars.some(b => b.painted > 2.5), bars.slice(0, 4));
        check(where, `${name}：横棒は読み上げない（数は行に書いてある）`, bars.every(b => b.hidden));
        const key = page.locator('#v-projects .pj-rate-key');
        if (rate) {
          // 執行率の記載がある行には、執行率の横棒。端まで描き、使った部分は執行率のとおり（0〜100%の目盛り）。記載が無い行には描かない
          const bad = rows.filter(r => (r.said != null || r.over) !== (r.bar && r.rate)).slice(0, 3);
          check(where, `${name}：執行率の記載がある行だけに、執行率の横棒`, bad.length === 0 && bars.every(b => b.rate), bad);
          // 長さは、書いた執行率（小数1桁）のとおり（0より大きい部分は、いちばん短くても1pxを残す）
          const off = bars.filter(b => Math.abs(b.painted - b.box) > 1 || (!b.over && Math.abs(b.used - (b.said / 100) * b.box) > 1)).slice(0, 3);
          check(where, `${name}：執行率の横棒は端まで描き、使った部分の長さは執行率のとおり`, bars.length > 0 && off.length === 0, off);
          check(where, `${name}：執行率の横棒は、予算の横棒と見分けられる（使わなかったお金のしま）`, bars.filter(b => !b.over && b.said < 100).every(b => /pj-unspent/.test(b.cls)), bars.slice(0, 2));
          const keyText = (await key.count()) ? (await key.innerText()).replace(/[\s\u200b]+/g, '') : '';
          check(where, `${name}：横棒の見方を一覧の上に（横棒の名前と、使った・使わなかったお金）`, keyText.includes(`線は、${fyLabel(index.sheetYear - 1)}の執行率（使えたお金のうち、使った割合。0〜100%）`) && keyText.includes('使ったお金') && keyText.includes('使わなかったお金'), keyText);
          // 執行率で絞ると、長さはいろいろ（どれも同じ長さではない）
          if (arg.includes('q=')) check(where, `${name}：使った部分の長さは、行によってちがう`, new Set(bars.map(b => Math.round(b.used))).size >= 5, [...new Set(bars.map(b => Math.round(b.used)))].slice(0, 8));
        } else {
          check(where, `${name}：額の順の横棒は、額の横棒（執行率の横棒と、その見方は出さない）`, bars.length > 0 && bars.every(b => !b.rate) && (await key.count()) === 0, bars.slice(0, 2));
          // 目盛りは絞り込んだ全部から：額のいちばん大きい行（予算の順・支出先のタブの1件目）は、端まで
          if (arg !== 'sort=request') check(where, `${name}：1件目の横棒は端まで（目盛りは並べた全部の最大）`, Math.abs(bars[0].painted - bars[0].box) <= 1, bars[0]);
        }
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth }));
        check(where, `${name}：横にはみ出さない`, m.doc <= m.win, m);
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.evaluate(() => window.scrollTo(0, document.querySelector('#pjList').getBoundingClientRect().top + scrollY - 70));
          await page.screenshot({ path: path.join(SHOTS, `projects-bars-${(arg || 'budget').replace(/[^a-z]+/g, '-')}-${width}-${scheme}.png`) });
        }
      }
      check(where, 'コンソールのエラーがない（横棒）', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }
}

async function failure() {
  /* ---------- 読み込みに失敗したとき（もう一度読み込む） ---------- */
  // キーボードで押す：返事を待つあいだは、同じ箱のまま「〜を読み込んでいます…」で、フォーカスは箱に残る。届いたら、フォーカスは
  // 箱のあった所に入った中身の最初の見出しへ（一覧：府省ごと・支出額の大きい支出先、1件のページ：事業・支出先の名前）。本文の外（body）へは落とさない
  {
    const where = 'failure';
    const { context, page, errors } = await newPage(SIZES[0], 'light');
    const ix = await gateFile(context, '**/data/rs/index.json');
    await page.goto(BASE + '#projects');
    await page.waitForSelector('.pj-fail');
    check(where, '読み込めないときは知らせる（どの画面とも同じ形：見出し・ひとこと・「もう一度読み込む」）', (await page.locator('.pj-fail[role="status"] .lf-h').innerText()) === '事業のデータを読み込めませんでした' && (await page.locator('.pj-fail p').first().innerText()).includes('通信の状態を確かめて、もう一度お試しください。'));
    let r = await retryByKey(page, ix, '#v-projects .pj-fail', '#v-projects .pj-over .pj-figs');
    check(where, '事業：読み直しているあいだは、同じ箱のまま「読み込んでいます」で、フォーカスは箱に残る', r.during.onBox && r.during.text.startsWith('事業のデータを読み込んでいます…'), r.during);
    check(where, '事業：届いたら、フォーカスは入った中身の最初の見出しへ（本文の外へは一度も落とさない）', r.after.tag === 'H2' && r.after.text === '府省ごと' && r.after.atBody === 0, r.after);
    check(where, '「もう一度読み込む」で出る', (await page.locator('.pj-list > li').count()) === 60);
    // 支出先のタブ
    const pz = await gateFile(context, '**/data/rs/payees.json');
    await page.goto('about:blank');
    await page.goto(BASE + '#projects/tab=payees');
    await page.waitForSelector('#v-projects .pj-fail .lf-h');
    r = await retryByKey(page, pz, '#v-projects .pj-fail', '#v-projects .pj-list > li');
    check(where, '支出先：読み直しているあいだは、同じ箱のまま「読み込んでいます」で、フォーカスは箱に残る', r.during.onBox && r.during.text.startsWith('支出先のデータを読み込んでいます…'), r.during);
    check(where, '支出先：届いたら、フォーカスは一覧の見出しへ（本文の外へは一度も落とさない）', r.after.tag === 'H2' && r.after.text.startsWith('支出額の大きい支出先') && r.after.atBody === 0, r.after);
    // 1件の事業のページ（くわしい中身のファイル）
    const detail = await gateFile(context, '**/data/rs/detail/**');
    const pid = lite[0].id;
    await page.goto('about:blank');
    await page.goto(BASE + '#project/' + pid);
    await page.waitForSelector('#v-project .pj-fail h1');
    r = await retryByKey(page, detail, '#v-project .pj-fail', '#v-project .pj-title');
    check(where, '事業1件：読み直しているあいだは、同じ箱のまま「読み込んでいます」で、フォーカスは箱に残る', r.during.onBox && r.during.text.startsWith('事業のデータを読み込んでいます…'), r.during);
    check(where, '事業1件：届いたら、フォーカスは事業の名前（見出し）へ（本文の外へは一度も落とさない）', r.after.tag === 'H1' && r.after.atBody === 0 && (await page.evaluate(() => document.activeElement === document.querySelector('#v-project h1'))), r.after);
    check(where, 'コンソールのエラーがない（止めた返事のほかに）', errors.filter(e => !/Failed to load resource|ERR_FAILED/.test(e)).length === 0, errors.slice(0, 5));
    await context.close();
  }
  // 背の低い画面（320×568）：読めなかった箱は、帯と条件の下にある。フォーカスは、箱のあった所に入った中身のうち、見えている範囲のものへ移し、
  // ページは、押したときの所から動かさない。つぎの Tab は、入った中身の最初の行（読む順を飛ばさない）
  {
    const where = 'failure 320×568';
    const { context, page, errors } = await newPage({ name: '320x568', width: 320, height: 568 }, 'light');
    const ix = await gateFile(context, '**/data/rs/index.json');
    await page.goto(BASE + '#projects');
    await page.waitForSelector('#v-projects .pj-fail .lf-h');
    const r = await retryByKey(page, ix, '#v-projects .pj-fail', '#v-projects .pj-over .pj-figs');
    const at = await page.evaluate(() => {
      const a = document.activeElement;
      const hdr = document.querySelector('.hdr')?.getBoundingClientRect();
      const tab = document.querySelector('.tabbar')?.getBoundingClientRect();
      const top = hdr && hdr.height ? Math.max(0, hdr.bottom) : 0;
      const bottom = tab && tab.height ? Math.min(innerHeight, tab.top) : innerHeight;
      const box = a ? a.getBoundingClientRect() : null;
      return {
        tag: a ? a.tagName : null,
        cls: a ? String(a.className) : '',
        rect: box ? [Math.round(box.top), Math.round(box.bottom)] : null,
        band: [Math.round(top), Math.round(bottom)],
        inBand: !!box && (box.width > 0 || box.height > 0) && box.bottom > top && box.top < bottom,
        inMain: !!a && !!a.closest('#main'),
        // 帯の行が増えても（出典と版）、見えているもの（条件の欄）は画面の同じ高さに
        seen: Math.round(document.querySelector('.pj-ctrl').getBoundingClientRect().bottom)
      };
    });
    check(where, '事業：届いたら、フォーカスは見えている範囲の中（本文の外へは一度も落とさず、ページは動かさない）', at.inBand && at.inMain && Math.abs(at.seen - r.seen) <= 2 && r.after.atBody === 0, { at, seen: r.seen, after: r.after });
    await page.keyboard.press('Tab');
    // 箱のあった所は、さがす欄と条件のあと。入った中身のはじめ（府省ごとの1行目）へ進み、あいだを飛ばさない
    const next = await page.evaluate(() => ({ first: document.activeElement === document.querySelector('#pjRankM .pj-rank-row'), el: document.activeElement && document.activeElement.outerHTML.slice(0, 80) }));
    check(where, '事業：つぎの Tab は、入った中身の最初の行（読む順を飛ばさない）', next.first, next);
    check(where, 'コンソールのエラーがない（止めた返事のほかに）', errors.filter(e => !/Failed to load resource|ERR_FAILED/.test(e)).length === 0, errors.slice(0, 5));
    await context.close();
  }
}

async function nothing() {
  /* ---------- 0件のとき：読み上げの欄にはせず、0件になったときに1回だけ言う ---------- */
  // 0件の知らせは、打つたびに文が変わるので、読み上げの欄（role="status"）にしない。0件になったときに1回だけ、打つ手が止まってから
  // 「お知らせ」の欄（#ykSay）で、何で絞ったかを言う（件数の「0事業」と2回は言わない）。0件のまま打ち足しても、どの読み上げの欄の文も変わらない。
  // 押してえらぶ条件（府省）を変えたら、1回だけ言い直す。打つ手が止まってからの読み上げ（0.9秒あと）は、時計を進めて出し切る（実際の時間は待たない）
  {
    const where = '0件の読み上げ';
    const { context, page, errors } = await newPage(SIZES[1], 'light');
    await page.clock.install();
    const settleSay = () => page.clock.runFor(2000);
    const zero = async (hash, word, what) => {
      await page.goto('about:blank');
      await page.goto(BASE + '#' + hash);
      await page.waitForSelector('#v-projects .pj-list > li');
      await settleSay();
      await spyLive(page);
      await page.fill('#pjQ', word);
      await page.waitForSelector('#v-projects .nr');
      const nrLive = await page.locator('#v-projects .nr').evaluate((el, live) => !!el.closest(live) || !!el.querySelector(live), LIVE);
      await settleSay();
      const first = await liveLog(page);
      check(where, `${what}：0件は読み上げの欄ではなく、0件になったときに1回だけ「お知らせ」の欄で言う`, !nrLive && JSON.stringify(first) === JSON.stringify([{ at: 'ykSay', text: `「${word}」に合う${what}は、ありません。` }]), { nrLive, first });
      await page.focus('#pjQ');
      await page.keyboard.press('End');
      await page.keyboard.type('zzzzzz');
      await page.waitForFunction(() => /zzzzzz」/.test(document.querySelector('#v-projects .nr .nr-text').textContent));
      await settleSay();
      const typing = (await liveLog(page)).slice(first.length);
      check(where, `${what}：0件のまま打ち足しても、読み上げの欄の文は変わらない（打つたびに読み上げない）`, typing.length === 0, typing);
      return first.length + typing.length;
    };
    const seen = await zero('projects', 'xqzjwどこにもない', '事業');
    const m = { id: ministryRank[0].id, name: tidy(ministryRank[0].name) };
    await page.locator('.pj-sels select').first().selectOption(m.id);
    await page.waitForFunction(name => (document.querySelector('#v-projects .nr .nr-text') || {}).textContent === `「xqzjwどこにもないzzzzzz」「${name}」に合う事業は、ありません。`, m.name);
    await settleSay();
    const picked = (await liveLog(page)).slice(seen);
    check(where, '事業：0件のまま府省をえらび直したら、1回だけ言い直す', JSON.stringify(picked) === JSON.stringify([{ at: 'ykSay', text: `「xqzjwどこにもないzzzzzz」「${m.name}」に合う事業は、ありません。` }]), picked);
    await zero('projects/tab=payees', 'xqzjwどこにもない', '支出先');
    check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

async function termTips() {
  /*
   * ---------- 用語の説明：画面の下のほうにあることばを指で押しても、説明の吹き出しはことばを隠さない（320×640 と 390×844） ----------
   * 下に入らないときは、ことばの上に出す。吹き出しは画面の中で、ことばの四角と重ならない
   */
  for (const [width, height] of [[320, 640], [390, 844]]) {
    for (const scheme of SCHEMES) {
      const where = `用語の説明/${width}x${height}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 1, locale: 'ja-JP', hasTouch: true });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      // 一覧の「主要経費別の…」の見出しのことば（ページの中ほどにあり、画面の下のほうまで送れる）
      await page.goto(BASE + '#projects');
      await page.waitForSelector('#pjRankCH .pj-term');
      await fontsSettled(page);
      for (const sel of ['#pjRankCH .pj-term']) {
        const term = page.locator(sel).first();
        // ことばの下端を、下のタブのすぐ上（タブが無ければ画面の下端の少し上）に来るまでページを送る
        await term.evaluate(el => {
          const tab = document.querySelector('.tabbar');
          const floor = tab && tab.getClientRects().length ? tab.getBoundingClientRect().top : innerHeight;
          window.scrollBy(0, el.getBoundingClientRect().bottom - (floor - 12));
        });
        await term.tap();
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const m = await term.evaluate(el => {
          const tip = document.querySelector('.tip');
          const w = el.getBoundingClientRect();
          const t = tip && !tip.hidden ? tip.getBoundingClientRect() : null;
          const r4 = q => q && { top: Math.round(q.top), bottom: Math.round(q.bottom), left: Math.round(q.left), right: Math.round(q.right) };
          return {
            word: r4(w),
            tip: r4(t),
            text: tip ? tip.querySelector('b').textContent : null,
            overlap: !!t && t.top < w.bottom - 0.5 && t.bottom > w.top + 0.5 && t.left < w.right - 0.5 && t.right > w.left + 0.5,
            inView: !!t && t.top >= 0 && t.bottom <= innerHeight && t.left >= 0 && t.right <= innerWidth,
            nearBottom: w.bottom > innerHeight / 2
          };
        });
        check(where, `用語の説明（${(await term.innerText()).trim()}）：画面の下のほうのことばを押すと、説明は画面の中に出て、ことばを隠さない`, m.nearBottom && !!m.tip && m.inView && !m.overlap, m);
        await page.keyboard.press('Escape');
      }
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }
}

async function otherWidths() {
  /* ---------- ほかの幅 ---------- */
  {
    const pages = ['projects', 'projects/tab=payees', 'projects/' + paramsArg({ m: ministryRank[0].id }), 'project/000001', 'payee/' + corps[0].id];
    if (picks.exceed) pages.push('project/' + picks.exceed.id);
    for (const scheme of SCHEMES) {
      for (const w of MORE_WIDTHS) {
        const where = `${w}/${scheme}`;
        const { context, page, errors } = await newPage({ width: w, height: 800 }, scheme);
        for (const h of pages) {
          await page.goto(BASE + '#' + h);
          await page.waitForSelector(h.startsWith('payee/') ? '#v-payee .pj-title' : h.startsWith('project/') ? '#v-project .pj-title' : '#v-projects .pj-list > li');
          const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: innerWidth }));
          check(where, `横にはみ出さない：${h}`, m.doc <= m.win && m.body <= m.win, m);
          // 数字が枠からはみ出していない（金額は折り返さないので、狭い枠で確かめる）
          const clipped = await page.evaluate(() =>
            [...document.querySelectorAll('.pj-yen')]
              .filter(el => {
                const b = el.getBoundingClientRect();
                const p = el.parentElement.getBoundingClientRect();
                return b.width > 0 && (b.right > p.right + 1 || b.left < p.left - 1) && b.right > 0;
              })
              .map(el => el.textContent)
              .slice(0, 3)
          );
          check(where, `金額が枠からはみ出さない：${h}`, clipped.length === 0, clipped);
        }
        check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  }
}

async function longNames() {
  /* ---------- 名前の「名前をすべて見る」：3行に入りきらず、本当に切れている名前にだけ出す（サイトの書体で、1行・2行・4行以上の名前） ---------- */
  // 書体によっては、字の形が行の箱から少しはみ出す（1行の名前でも、描いた高さが見えている高さより大きい）。それで出さない。
  // 電話の1行に入らない長いかっこ書き（1つのまとまり）のある名前でも、3行でたたむ
  {
    // 名前の長さで候補をえらぶ（幅によって1〜3行になる長さ）。とても長い名前（picks.longName）は4行以上。指摘のあった 019935（8字）と 001732 も
    const nameOf = p => tidy(p.n);
    const byLen = L => lite.reduce((best, p) => (Math.abs(nameOf(p).length - L) < Math.abs(nameOf(best).length - L) ? p : best), lite[0]);
    const ids = [...new Set([...['019935', '001732'].filter(id => lite.some(p => p.id === id)), ...[8, 16, 22, 30, 45, 60, 90].map(L => byLen(L).id), ...lite.filter(p => nameOf(p).length > 34 && /（[^（）]{12}）/.test(nameOf(p))).slice(0, 3).map(p => p.id), ...(picks.longName ? [picks.longName.id] : [])])];
    const payeeIds = [...new Set([corps[0].id, ...(payees.items.some(c => c.id === '9012405001241') ? ['9012405001241'] : [])])];
    for (const w of [320, 390, 1440]) {
      const where = `名前のたたみ ${w}`;
      const { context, page, errors } = await newPage({ width: w, height: 800 }, 'light');
      await page.goto(BASE + '#project/' + ids[0]);
      await page.waitForSelector('#v-project .pj-title');
      const seen = new Set();
      for (const id of ids) {
        const name = nameOf(lite.find(p => p.id === id));
        await page.evaluate(h => (location.hash = h), 'project/' + id);
        // 前の事業の名前ではなく、この事業の名前が出るまで待つ
        await page.waitForFunction(n => { const h = document.querySelector('#v-project .pj-title'); return !!h && h.textContent === n; }, name);
        const t = await titleState(page, '#v-project');
        seen.add(Math.min(t.lines, 4));
        check(where, `事業 ${id}（${name.length}字・${t.lines}行）：たたんだ名前は3行まで。「名前をすべて見る」は、3行でたたんで切れているときだけ`, moreOnlyWhenCut(t), t);
      }
      check(where, '1行・2行・4行以上の名前を見た', seen.has(1) && seen.has(2) && seen.has(4), [...seen]);
      for (const id of payeeIds) {
        const c = payees.items.find(x => x.id === id);
        await page.evaluate(h => (location.hash = h), 'payee/' + id);
        await page.waitForFunction(n => { const h = document.querySelector('#v-payee .pj-title'); return !!h && h.textContent === n; }, tidy(c.n));
        const t = await titleState(page, '#v-payee');
        check(where, `支出先 ${id}（${t.lines}行）：「名前をすべて見る」は、3行でたたんで切れているときだけ`, moreOnlyWhenCut(t), t);
        // 事業ごとの「公式のシート」のボタンは、ことばの途中で折り返さない（ボタンの中の文字が1行）
        const sheetLines = await page.evaluate(() =>
          [...document.querySelectorAll('#v-payee a.pj-pp-s')].map(a => {
            const r = document.createRange();
            r.selectNodeContents(a.firstChild);
            return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size;
          })
        );
        check(where, `支出先 ${id}：「公式のシート」のボタンは1行（「公式のシー／ト」と折り返さない）`, sheetLines.length > 0 && sheetLines.every(n => n === 1), sheetLines);
      }
      check(where, 'コンソールのエラーがない（名前のたたみ）', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }
}

async function lateFaces() {
  /* ---------- 書体が届いたら、名前が切れているかを測り直す（初めて開いたときのまま。書体は、名前が出たあとに届く） ---------- */
  // 代わりの書体では3行に入るが、サイトの書体では4行になる（またはその逆の）名前と幅を、実際のデータからさがす。
  // 3行でたたんだ箱の高さは、どちらの書体でも変わらないので、書体が届いたことを知って測り直さないと、ボタンの有無がまちがったまま残る。
  // 書体のファイルは、名前が出てから届くように、こちらで止めておいて放す（書体が届く時期を、機械の速さに任せない）
  if (F.served(BASE)) {
    const where = '書体が届いたあとの名前のたたみ';
    // 長い名前（31字から。字の大きさは 320〜428px の幅で変わらない）を、幅を変えて測り、4行目が出る幅が2つの書体でちがう名前をさがす
    const { context, page } = await newPage({ width: 390, height: 800 }, 'light');
    const longOnes = lite.filter(p => tidy(p.n).length > 30 && tidy(p.n).length <= 60).slice(0, 400);
    await page.goto(BASE + '#project/' + longOnes[0].id);
    await page.waitForSelector('#v-project .pj-title');
    let plan = null;
    for (const p of longOnes) {
      // 名前は、文節の切れ目（wbr）を入れて出る。折れる所まで同じにするため、文字だけではなく、画面の題をそのまま写して測る
      plan = await page.evaluate(
        async ({ id, name }) => {
          location.hash = 'project/' + id;
          const title = () => document.querySelector('#v-project .pj-title');
          while (title()?.textContent !== name) await new Promise(r => requestAnimationFrame(r));
          const h = title();
          const cs = getComputedStyle(h);
          const [first, ...rest] = cs.fontFamily.split(',').map(f => f.trim());
          const gutter = innerWidth - h.parentElement.getBoundingClientRect().width;
          const c = h.cloneNode(true);
          c.classList.remove('is-fold');
          c.removeAttribute('id');
          c.style.cssText = 'visibility:hidden;position:absolute;left:0;top:0;height:auto;max-width:none';
          h.parentElement.appendChild(c);
          const lh = parseFloat(cs.lineHeight);
          const lines = (w, family) => {
            c.style.width = w + 'px';
            c.style.fontFamily = family;
            return Math.round(c.getBoundingClientRect().height / lh);
          };
          // サイトの書体は、字の範囲ごとのファイルで、使う字が出たときに届く。そろうまで待ってから測る
          await document.fonts.load(`${cs.fontWeight} ${cs.fontSize} ${first}`, name);
          // 3行に入る、いちばん狭い幅（幅が広いほど行は減る）
          const fit = family => {
            let lo = 320 - gutter;
            let hi = 428 - gutter;
            if (lines(hi, family) > 3 || lines(lo, family) <= 3) return null;
            while (hi - lo > 1) {
              const mid = Math.floor((lo + hi) / 2);
              if (lines(mid, family) <= 3) hi = mid;
              else lo = mid;
            }
            return hi;
          };
          const fallback = rest.join(', ');
          const site = fit('');
          const fb = fit(fallback);
          let out = null;
          if (site != null && fb != null && site !== fb) {
            // 2つの書体で4行目が出る幅のあいだ（片方は3行、片方は4行）
            const w = Math.min(site, fb);
            // 箱（<ja-b>）の中で2行になることばのある名前は、行の数とたたみ方が合わないので、えらばない
            const boxed = family => lines(w, family) > 0 && [...c.querySelectorAll('ja-b')].some(e => e.offsetHeight > lh * 1.5);
            if (!boxed('') && !boxed(fallback)) out = { id, face: first.replace(/"/g, ''), w, viewport: Math.round(w + gutter), siteLines: lines(w, ''), fbLines: lines(w, fallback), fallback };
          }
          c.remove();
          return out;
        },
        { id: p.id, name: tidy(p.n) }
      );
      if (plan) break;
    }
    await context.close();
    check(where, '代わりの書体とサイトの書体で、3行に入るかがちがう名前と幅がデータにある', !!plan && (plan.siteLines > 3) !== (plan.fbLines > 3), plan);
    if (plan) {
      const fv = await newPage({ width: plan.viewport, height: 800 }, 'light', BASE, 'first-visit');
      const held = [];
      const hold = route => held.push(route);
      await fv.context.route('**/*.woff2', hold);
      await fv.page.goto(BASE + '#project/' + plan.id);
      await fv.page.waitForSelector('#v-project .pj-title');
      const before = await titleState(fv.page, '#v-project');
      const noFace = await fv.page.evaluate(() => ![...document.fonts].some(f => f.status === 'loaded'));
      check(where, `書体が届く前（代わりの書体）：${before.lines}行で、「名前をすべて見る」は4行以上のときだけ`, noFace && before.btn === before.lines > 3 && before.lines === plan.fbLines, { plan, before, noFace });
      await fv.context.unroute('**/*.woff2', hold);
      for (const r of held.splice(0)) await r.continue().catch(() => {});
      // 名前の書体（題に使っている書体の1番目）が届くまで。書体の名前は画面から読む（書体を替えても、待ちが空振りしない）
      const came = await fv.page
        .waitForFunction(face => document.fonts.status === 'loaded' && [...document.fonts].some(f => f.family.replace(/"/g, '') === face && f.status === 'loaded'), plan.face, { timeout: 30000 })
        .then(() => true, () => false);
      check(where, '止めておいた書体を放すと、名前の書体が届く', came, { face: plan.face });
      await fv.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      // 測り直したあとの描き直しを待つ（行の数と、ボタンの有無がそろうまで。そろわなければ、下で失敗に数える）
      await fv.page.waitForFunction(() => { const h = document.querySelector('#v-project .pj-title'); const lines = Math.round(h.scrollHeight / parseFloat(getComputedStyle(h).lineHeight)); return !!document.querySelector('#v-project .pj-title-more') === lines > 3; }, null, { timeout: 5000 }).catch(() => {});
      const after = await titleState(fv.page, '#v-project');
      check(where, `書体が届いたあと（サイトの書体）：${after.lines}行になり、「名前をすべて見る」は4行以上のときだけ`, after.lines === plan.siteLines && after.btn === after.lines > 3, { plan, after });
      check(where, 'コンソールのエラーがない（書体が届いたあとの名前のたたみ）', fv.errors.length === 0, fv.errors.slice(0, 5));
      await fv.context.close();
    }
  } else console.log('\n（書体を配らないビルドなので、書体が届いたあとの名前のたたみは確かめていません）');
}

async function fallback() {
  /* ---------- 代わりの書体：書体のスタイルシートを空で答え（書体は1つも届かない）、320px と 1440px で、はみ出しの見回りをもう一度 ---------- */
  {
    const pages = ['projects', 'projects/tab=payees', 'projects/' + paramsArg({ m: ministryRank[0].id }), 'project/000001', 'payee/' + corps[0].id];
    if (picks.exceed) pages.push('project/' + picks.exceed.id);
    for (const w of [320, 1440]) {
      const where = `代わりの書体/${w}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await newPage({ width: w, height: 800 }, 'light', BASE, 'fallback');
      for (const h of pages) {
        await page.goto(BASE + '#' + h);
        await page.waitForSelector(h.startsWith('payee/') ? '#v-payee .pj-title' : h.startsWith('project/') ? '#v-project .pj-title' : '#v-projects .pj-list > li');
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: innerWidth }));
        check(where, `横にはみ出さない：${h}`, m.doc <= m.win && m.body <= m.win, m);
        const clipped = await page.evaluate(() =>
          [...document.querySelectorAll('.pj-yen')]
            .filter(el => {
              const b = el.getBoundingClientRect();
              const p = el.parentElement.getBoundingClientRect();
              return b.width > 0 && (b.right > p.right + 1 || b.left < p.left - 1) && b.right > 0;
            })
            .map(el => el.textContent)
            .slice(0, 3)
        );
        check(where, `金額が枠からはみ出さない：${h}`, clipped.length === 0, clipped);
      }
      await F.fallbackProof(page, where);
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }
}

async function component() {
  /* ---------- 部品「この区分の事業」（開発サーバーで、部品だけを出す） ---------- */
  if (DEV) {
    // 開発サーバー（StrictMode：最初の画面で effect が2回動く）でも、最初の画面ではフォーカスも読み上げも動かさない（本体と同じ）。
    // 最初の Tab は「本文へ」。読み込み直したときは、深い一覧の範囲と位置が戻る（2回目の effect で戻すのをやめない）
    for (const size of SIZES) {
      const where = `開発サーバー/${size.name}`;
      console.log(`\n== ${where} ==`);
      // 開発サーバーの画面は faces の準備した場所ではなく、ここでは文字の大きさを測らない（フォーカス・読み上げ・行き先だけを見る）
      const { context, page } = await newPage(size, 'light', DEV, 'first-visit');
      await context.addInitScript(() => {
        window.__said = [];
        const arm = () => {
          const el = document.getElementById('ykSay');
          if (!el) return requestAnimationFrame(arm);
          new MutationObserver(() => window.__said.push(el.textContent.trim())).observe(el, { childList: true, characterData: true, subtree: true });
        };
        document.addEventListener('DOMContentLoaded', arm);
      });
      const devStill = () => page.evaluate(() => new Promise(r => { let last = scrollY; let n = 0; const t = () => { if (scrollY === last) { if (++n >= 8) return r(); } else { n = 0; last = scrollY; } requestAnimationFrame(t); }; requestAnimationFrame(t); }));
      await page.goto(DEV + '#projects/sort=rate');
      await page.waitForSelector('#v-projects .pj-list > li', { timeout: 60000 });
      await devStill();
      // 件数の読み上げは、一覧が落ち着いて0.9秒あと（src/components/listWords.ts）。それより長く待って見る（すぐに見ると、読み上げても見つからない）
      await page.waitForTimeout(1500);
      const first = await page.evaluate(() => ({ active: document.activeElement ? document.activeElement.tagName : null, said: (window.__said || []).filter(Boolean) }));
      check(where, '最初の画面：フォーカスは動かさず（body のまま）、何も読み上げない', first.active === 'BODY' && first.said.length === 0, first);
      await page.keyboard.press('Tab');
      check(where, '最初の画面：最初の Tab は「本文へ」', await page.evaluate(() => !!document.activeElement && document.activeElement.matches('a.skip')), await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)));
      if (size.width < STEP.dock && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
      const DCAP = '#pjList .feed-more:not(#pjEarlier) .cap';
      for (let i = 0; i < 3; i++) {
        const before = await page.locator(DCAP).innerText();
        await page.locator('#pjList .feed-more:not(#pjEarlier) .btn').click();
        await page.waitForFunction(([sel, b]) => { const c = document.querySelector(sel); return c && c.textContent !== b; }, [DCAP, before]);
      }
      const devRow = page.locator('#v-projects .pj-list > li').nth(150).locator('a.pj-row');
      await devRow.scrollIntoViewIfNeeded();
      await devStill();
      const devLeft = { label: await page.locator(DCAP).innerText(), href: await devRow.getAttribute('href'), y: await page.evaluate(() => Math.round(scrollY)) };
      await page.reload();
      await page.waitForSelector('#v-projects .pj-list > li', { timeout: 60000 });
      await page.waitForFunction(([cap, w]) => { const c = document.querySelector(cap); return !!c && c.textContent === w.label && Math.abs(scrollY - w.y) <= 30; }, [DCAP, devLeft], { timeout: 20000 }).catch(() => undefined);
      await devStill();
      const devNow = { label: await textNow(page.locator(DCAP)), y: await page.evaluate(() => Math.round(scrollY)), seen: await page.evaluate(h => { const a = document.querySelector(`#v-projects a.pj-row[href="${h}"]`); if (!a) return false; const r = a.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }, devLeft.href) };
      check(where, '読み込み直す（深い一覧）：同じ範囲、同じ所（開発サーバーでも戻すのをやめない）', devNow.label === devLeft.label && devNow.seen && Math.abs(devNow.y - devLeft.y) <= 30, { devLeft, devNow });
      await context.close();
    }

    const items = budget.use.flatMap(u => (u.drill ? u.drill.items : [])).filter(d => d.cats && d.cats.length);
    const chosen = ['s-medical', 's-pension', 'f-gsdf'].map(id => items.find(d => d.id === id)).filter(Boolean);
    const url = `${DEV}scripts/projects-cats.html?items=${chosen.map(d => d.id).join(',')}&w=320,768,1440`;
    for (const scheme of SCHEMES) {
      const where = `component/${scheme}`;
      const { context, page, errors } = await newPage({ width: 1600, height: 900 }, scheme, DEV);
      await page.goto(url);
      await page.waitForFunction(n => document.querySelectorAll('.cats-list').length === n, chosen.length * 3, { timeout: 20000 });
      await fontsSettled(page);
      for (const item of chosen) {
        const want = lite.filter(p => item.cats.includes(p.c));
        const cards = page.locator(`[data-item="${item.id}"] aside`);
        check(where, `${item.id}：3つの幅`, (await cards.count()) === 3);
        for (let i = 0; i < 3; i++) {
          const card = cards.nth(i);
          const w = await card.getAttribute('data-w');
          const fit = await card.evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
          check(where, `${item.id}・幅${w}：枠に入る`, fit.sw <= fit.cw, fit);
          check(where, `${item.id}・幅${w}：事業の数`, (await card.locator('.cats-head .n').innerText()) === num(want.length));
          // 当初予算（一般会計と特別会計の合計）の大きい順。当初予算が0の事業は入らない
          const top = want.filter(p => p.b > 0).sort((a, b) => b.b - a.b || (a.id < b.id ? -1 : 1)).slice(0, 5);
          const hrefs = await card.locator('a.cats-row').evaluateAll(as => as.map(a => a.getAttribute('href')));
          check(where, `${item.id}・幅${w}：予算（一般会計と特別会計）の大きい順に5つまで`, hrefs.join() === top.map(p => '#project/' + p.id).join(), hrefs);
          const head = tight(await card.locator('.cats-top').innerText());
          check(where, `${item.id}・幅${w}：何の順かを書く`, head === `予算（一般会計と特別会計）の大きい順に${top.length}つ`, head);
          // 特別会計から払う事業には印（特別会計のみ／一部 特別会計）
          const kindOf = p => (!(p.g > 0) ? 'special' : p.g < p.b ? 'part' : 'general');
          const marks = await card.locator('a.cats-row').evaluateAll(as => as.map(a => a.querySelector('.cats-m b')?.textContent ?? ''));
          const wantMarks = top.map(p => ({ special: '特別会計のみ', part: '一部 特別会計', general: '' })[kindOf(p)]);
          check(where, `${item.id}・幅${w}：特別会計から払う事業に印`, marks.join('|') === wantMarks.join('|'), { marks, wantMarks });
          const links = await card.locator('.cats-links a').evaluateAll(as => as.map(a => a.getAttribute('href')));
          check(where, `${item.id}・幅${w}：区分ごとの一覧へのリンク`, links.join() === item.cats.map(c => '#projects/' + paramsArg({ c })).join(), links);
          // 一覧の下の1行：一般会計の分の合計が予算の資料とほぼ同じか合わないか（50億円か1%の大きいほうまでなら、ほぼ同じ）。
          // くわしい説明（主要経費の名前と、くらべた2つの金額）は「数え方のちがい」にたたんである（たたんだ中は textContent で読む）
          const general = want.reduce((s, p) => s + p.g, 0);
          // 予算の資料の金額は、公表の正確な金額（exact.oku）。お金の流れの画面と同じ文字で出す
          const amount = item.exact ? item.exact.oku * 1e8 : item.v * 1e12;
          const close = Math.abs(general - amount) <= Math.max(50e8, amount * 0.01);
          const line = tight(await card.locator('.cats-line').innerText());
          check(where, `${item.id}・幅${w}：予算の資料とのくらべを1文で`, line.includes(close ? 'ほぼ同じ' : '合いません') && (line.match(/。/g) || []).length === 1, { line, close });
          // 本文が広い幅では1行に。320px では文が枠より長いので、2行まで
          const rowsOf = await card.locator('.cats-line').evaluate(el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
          check(where, `${item.id}・幅${w}：予算の資料とのくらべが収まる行の数`, rowsOf >= 1 && rowsOf <= (Number(w) < STEP.sheet ? 2 : 1), rowsOf);
          const foldB = card.locator('.cats-fold .k-fold-t');
          const foldT = tight(await foldB.innerText());
          check(where, `${item.id}・幅${w}：くわしい説明はたたむ`, (await foldB.getAttribute('aria-expanded')) === 'false' && foldT.startsWith('数え方のちがい') && !(await card.locator('.cats-note').isVisible()), foldT);
          await foldB.click();
          const note = tight(await card.locator('.cats-note').innerText());
          check(
            where,
            `${item.id}・幅${w}：主要経費の名前と、予算の資料とのくらべ（たたんだ説明）`,
            note.includes('数え方がちがう') &&
              note.includes('一般会計の分を足すと') &&
              note.includes(close ? 'ほぼ同じです' : 'とは合いません') &&
              item.cats.every(c => note.includes(`「${c}」`)) &&
              (!item.exact || note.includes(`予算の資料の${tight(official(item.exact.oku))}`)),
            { note, close }
          );
          // 最後に出典（行政事業レビュー見える化サイトと、加工したこと）
          const credit = await card.locator('.cats-foot > .pj-credit:last-child').evaluate(el => ({ t: el.textContent, href: el.querySelector('a')?.getAttribute('href') ?? '' }));
          check(where, `${item.id}・幅${w}：出典`, credit.t.includes('加工') && /^https:\/\//.test(credit.href), credit);
          const specialOnly = want.filter(p => p.b > 0 && !(p.g > 0)).length;
          const partSpecial = want.filter(p => p.b > 0 && p.g > 0 && p.g < p.b).length;
          const special = (await card.locator('.cats-special').allInnerTexts()).map(tight);
          check(
            where,
            `${item.id}・幅${w}：開いた説明に、特別会計から払う事業の数`,
            specialOnly + partSpecial === 0
              ? special.length === 0
              : special.length === 1 &&
                  (specialOnly === 0 || special[0].includes(`${num(specialOnly)}事業（当初予算計`)) &&
                  (partSpecial === 0 || special[0].includes(`${num(partSpecial)}事業は一部を特別会計から`)),
            { specialOnly, partSpecial, special }
          );
        }
      }
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `component-${scheme}.png`), fullPage: true });
      }
      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();

      // 部品の中で知らせる：ファイルが無い・読み込めない（どちらも「読み込めませんでした」の1行と、もう一度読み込む）
      const { context: c2, page: p2 } = await newPage({ width: 1600, height: 900 }, scheme, DEV);
      await c2.route('**/data/rs/index.json', r => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
      await p2.goto(url);
      const line = '.pj-fail[data-lf="line"]';
      await p2.waitForSelector(line);
      const noFile = await p2.locator(line).first().innerText();
      check(where, '部品：データが無いときも、読み込めなかったと1行で小さく知らせる', noFile.includes('事業の一覧を読み込めませんでした。') && !noFile.includes('まだ取り込まれていません') && (await p2.locator(`${line} button.lnk`).first().innerText()) === 'もう一度読み込む', noFile);
      await c2.unroute('**/data/rs/index.json');
      const abort = r => r.abort();
      await c2.route('**/data/rs/index.json', abort);
      await p2.reload();
      await p2.waitForSelector(`${line} button`);
      await c2.unroute('**/data/rs/index.json', abort);
      await p2.locator(`${line} button`).first().click();
      await p2.waitForSelector('.cats-list');
      check(where, '部品：「もう一度読み込む」で出る', (await p2.locator('.cats-list').count()) >= 1);
      await c2.close();

      // 読み込み中の形：色の凡例の行と、事業の行の高さ（名前が2行の行の高さ）を、届いたあとと同じにとってある。
      // 事業が5件そろい、府省の行が折り返さなければ、一覧の高さも同じ（届いても、下の内容が動かない）
      // 初めて開いた人には、読み込み中の形も届いた行も、書体が届く前に出る。部品だけのページは自分では書体を読まないので、初めて開いたときのまま（代わりの書体）でくらべる
      const { context: c3, page: p3 } = await newPage({ width: 1600, height: 900 }, scheme, DEV, 'first-visit');
      let release;
      const held = new Promise(r => (release = r));
      await c3.route('**/data/rs/index.json', async r => {
        await held;
        await r.continue();
      });
      await p3.goto(url);
      await p3.waitForSelector('.cats-loading .cats-sk-list');
      const shapeOf = () =>
        p3.locator('aside[data-w]').evaluateAll(cards =>
          cards.map(card => {
            const h = sel => {
              const el = card.querySelector(sel);
              return el ? el.getBoundingClientRect().height : null;
            };
            const rows = [...card.querySelectorAll('.cats-sk-list > li, .cats-list > li')].map(li => ({
              h: li.getBoundingClientRect().height,
              // 府省の行が1行に収まっているか
              oneMeta: (() => {
                const m = li.querySelector('.cats-m');
                return !!m && m.getBoundingClientRect().height <= parseFloat(getComputedStyle(m).lineHeight) * 1.5;
              })()
            }));
            return { item: card.closest('[data-item]').getAttribute('data-item'), w: card.getAttribute('data-w'), legend: h('.cats-sk-key, .cats-key'), list: h('.cats-sk-list, .cats-list'), rows };
          })
        );
      const before = await shapeOf();
      release();
      await p3.waitForFunction(n => document.querySelectorAll('.cats-list').length === n, before.length, { timeout: 20000 });
      const after = await shapeOf();
      for (let i = 0; i < before.length; i++) {
        const b = before[i];
        const a = after[i];
        const at = `${a.item}・幅${a.w}`;
        check(where, `${at}：読み込み中も、色の凡例の行の高さをとる`, b.legend !== null && a.legend !== null && Math.abs(a.legend - b.legend) <= 1, { before: b.legend, after: a.legend });
        const rowH = b.rows[0] ? b.rows[0].h : 0;
        const same = a.rows.filter(r => r.oneMeta).every(r => Math.abs(r.h - rowH) <= 1);
        check(where, `${at}：読み込み中の行と、届いた行の高さが同じ（府省の行が1行のもの）`, b.rows.length === 5 && same, { skeleton: rowH, rows: a.rows.map(r => r.h) });
        if (a.rows.length === 5 && a.rows.every(r => r.oneMeta)) check(where, `${at}：届いても一覧の高さが変わらない`, Math.abs(a.list - b.list) <= 1, { before: b.list, after: a.list });
      }
      await c3.close();
    }
  } else console.log('\n（YUKUE_DEV_URL が無いので、部品だけのページは確かめていません）');

}

/** 大きさ（1440・390）と色（ライト・ダーク）ごとに回すもの。v を受けるものは、新しいページで */
const walk = fn => async () => {
  for (const size of SIZES) for (const scheme of SCHEMES) await fn(await visit(size, scheme));
};
const eachPair = fn => async () => {
  for (const size of SIZES) for (const scheme of SCHEMES) await fn(size, scheme);
};
/** 部分の名前（YUKUE_ONLY）→ 行うこと */
// データとくらべる確かめ（scripts/checks/shared/projects-data.cjs）。データは run() で入るので、使うときに受け取る
const dataChecks = require('./checks/shared/projects-data.cjs')({ BASE, check, getJson, newPage, fontsSettled, tidy, fold, terms, num, fmtRate, yenText, paramsArg, data: () => ({ index, lite, rows, ministryRank, corps }) });

const PARTS = {
  overview: walk(overview),
  typing: walk(typing),
  travel: walk(travel),
  sorting: walk(sorting),
  project: walk(project),
  payee: walk(payee),
  keys: walk(keys),
  waiting: eachPair(waiting),
  absent: eachPair(absent),
  windowed,
  entries,
  bars,
  failure,
  nothing,
  termTips,
  otherWidths,
  longNames,
  lateFaces,
  fallback,
  component,
  counts: dataChecks.counts,
  ranks: dataChecks.ranks,
  sheets: dataChecks.sheets,
  noSheet: dataChecks.noSheet,
  sums: dataChecks.sums,
  comeBack: dataChecks.comeBack,
  trouble: dataChecks.trouble
};

async function run() {
  const only = (process.env.YUKUE_ONLY || '').split(/[\s,、]+/).filter(Boolean);
  const unknown = only.filter(n => !(n in PARTS));
  if (unknown.length) {
    console.error(`YUKUE_ONLY に、知らない名前があります：${unknown.join('、')}\nある名前：${Object.keys(PARTS).join('、')}`);
    process.exit(2);
  }
  index = await getJson('rs/index.json');
  payees = await getJson('rs/payees.json');
  budget = await getJson('budget/fy2026.json');
  picks = await pickProjects(index);
  payPicks = await pickPayees(index, payees);
  lite = index.projects.filter(p => p.id);
  // さがす欄は、名前・府省・主要経費（「さがす」と同じ）
  const minName = new Map(index.ministries.map(m => [m.id, m.name]));
  rows = lite.map(p => ({ p, name: tidy(p.n), folded: [p.n, minName.get(p.m) || '', p.c].map(x => fold(tidy(x))).join('\n') }));
  ministryRank = [...index.ministries].sort((a, b) => b.general + b.special - (a.general + a.special) || (a.id < b.id ? -1 : 1));
  corps = [...payees.items].sort((a, b) => b.a - a.a || (a.id < b.id ? -1 : 1));
  console.log(
    `data: projects ${lite.length}, ministries ${index.ministries.length}, categories ${index.categories.length}, corps ${payees.items.length};` +
      ' ' + Object.entries(picks).map(([k, p]) => `${k} ${p && p.id}`).join(', ') +
      '; ' + Object.entries(payPicks).map(([k, x]) => `${k} ${x && x.corp.id}/${x && x.project && x.project.id}`).join(', ')
  );

  browser = await chromium.launch();
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）
  F = await faces.prepare(browser, { bases: [BASE, ABSENT], pages: DEV ? [{ url: `${DEV}scripts/projects-cats.html`, from: BASE }] : [], check });
  useFaces(F.settle);
  for (const [name, fn] of Object.entries(PARTS)) {
    if (only.length && !only.includes(name)) continue;
    console.log(`\n== ${name} ==`);
    // 1つの部分が途中で止まっても（押すものが無いなど）、ほかの部分は見る。止まったことは失敗に数える
    await inPart(name, async () => {
      try {
        await fn();
      } catch (e) {
        check(name, '終わりまで確かめられた', false, String((e && e.stack) || e).split('\n').slice(0, 6).join(' / '));
      }
    });
  }
  await browser.close();
  F.report();
  console.log('\n' + report.join('\n'));
  console.log('\n' + [...tally.parts].map(([n, t]) => `${n} ${t.checks}件（失敗 ${t.failed}）${Math.round(t.ms / 1000)}秒`).join('\n'));
  if (skipped.length) console.log(`\n見られなかった確かめ：\n${skipped.join('\n')}`);
  console.log(`\n${tally.checks} checks, ${failures.length} failures`);
  if (failures.length) {
    console.log(failures.join('\n'));
    process.exit(1);
  }
}

run().catch(e => {
  console.error(e);
  process.exit(1);
});

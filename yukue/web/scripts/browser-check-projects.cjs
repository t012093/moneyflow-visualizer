/**
 * 「事業と支出先」（#projects）・1つの事業（#project/…）・1つの支出先（#payee/…）と、
 * お金の流れに置く部品「この区分の事業」（components/ProjectsOfCats.tsx）を、実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方（Playwright の用意は scripts/browser-check.cjs と同じ）：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/browser-check-projects.cjs
 * 環境変数：
 *   YUKUE_URL         ビルドしたものの場所（既定 http://127.0.0.1:4173/）
 *   YUKUE_DEV_URL     開発サーバー（npx vite --port … ）の場所。あれば、部品だけを出すページ（scripts/projects-cats.html）も確かめる
 *   YUKUE_ABSENT_URL  data/rs を除いたビルドの場所。あれば、それで「まだ取り込まれていない」を確かめる。
 *                     無ければ、data/rs へのリクエストに、置き場所がファイルの代わりに返す最初のページ（HTML）を返して確かめる
 *   YUKUE_SHOTS       スクリーンショットの保存先（無ければ撮らない）
 *
 * 見るところ：1440px と 390px、ライトとダークで、
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める）、ページが横にはみ出さない
 *   ・条件が無いときの全体の姿（事業の数と合計、府省ごと・主要経費ごとの順位、「すべて見る」）
 *   ・ことばを打つと、一覧とアドレスが変わる（フォーカスもスクロール位置も失わない。履歴は積まない）
 *   ・全体の姿の府省の横棒から条件をえらぶ（履歴を積む。「戻る」で戻れる）
 *   ・一覧から事業を開く → いちばん大きい支出先を開く → 2回戻ると、一覧の同じ位置に戻る
 *   ・一覧の深いところから事業を開き、パンくずで一覧へ行くと、上（全体の姿）から見せる（位置を使うのは「戻る」のときだけ）
 *   ・読み込み中も、さがす欄は先に出ていて打てる（府省・区分の選択は読み込めてから）
 *   ・3つの並べ方、「もっと見る」、支出先のタブ（名前と法人番号）、事業の中の「続きを読む」・契約の中身・表
 *   ・「もっと見る」を何度押しても、一覧に置く行は240件まで（上から外し、件数の行は「◯〜◯件目」。いちばん下まで押しても同じ）。
 *     押す前にいちばん下にあった行は同じ高さに残り、キーボードで押しつづけてもフォーカスはボタンのまま。「前の60件を見る」
 *     「1件目から見る」、深いところから開いて「戻る」と同じ範囲・同じ位置。押す前と後で、続けて置いている行の横棒の長さは同じ
 *     （目盛りは置いている範囲ではなく、並べた全部から）。支出先のタブ、予算の順・要求の順も同じ
 *   ・一覧の横棒（320・390・1440px、ライトとダーク）：どの並べ方でも、はじめの画面の横棒が、どれも最小の幅ということはない。
 *     執行率の順は、予算の横棒ではなく執行率の横棒（0〜100%の決まった目盛りで端まで。使わなかったお金はしま。100%超は合わない印のしまだけ）と、
 *     その見方を一覧の上に。額の順（予算・要求・支出先）は額の横棒のまま
 *   ・支出先の合計が執行額を超える事業（割合を出さない）、少し（1%以内）超える事業（割合を足しても100%以下）、特別会計だけの事業、
 *     執行の記録がない事業、支出先の金額がどれも0の事業（年度も0円も出さない）、区分が2つ以上の事業、とても長い名前（3行でたたむ）
 *   ・支出先の画面の事業は、出している金額の大きい順。それぞれに公式のシートへのリンク
 *   ・金額が0の記載は、支出先の画面でも事業の画面と同じく「金額の記載なし」（0円・横棒を出さない）。合計が0の法人は合計に年度を付けず、
 *     支出先がどれも0の事業で「上位10件に入っていない」と言わない。執行額の記録がない年度の事業に記載のある法人も、合計に年度を付けない
 *   ・電話の幅（390px）で、押すところ（文の中のリンクを除く）は高さ44px以上
 *   ・見つからない事業・支出先、データが無いとき、読み込みに失敗したとき（もう一度読み込む）
 *   ・キーボードで届く、フォーカスの枠が見える
 *   ・ほかの幅（320・600・760・919・920・1180px）でも、はみ出さない
 *   ・部品「この区分の事業」：実際の内訳の主要経費で、幅 320・440・560px の枠に入る。予算（一般会計と特別会計）の大きい順で、
 *     特別会計から払う事業に印。予算の資料とのくらべ（ほぼ同じ／合わない）を一覧の下に1行で。くわしい説明と特別会計から払う事業の数は
 *     「数え方のちがい」にたたむ。最後に出典。読み込み中の形は、届いたあとと同じ高さ（色の凡例の行と、事業の行の高さ）で、届いても下が動かない
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs。部品だけのページにも、YUKUE_URL のビルドの書体を入れる）。
 * 代わりの書体（書体のスタイルシートを空で答える）でも、320px と 1440px で、はみ出しをもう一度見回す。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const faces = require('./lib/faces.cjs');

const BASE = process.env.YUKUE_URL || 'http://127.0.0.1:4173/';
const DEV = process.env.YUKUE_DEV_URL || '';
const ABSENT = process.env.YUKUE_ABSENT_URL || '';
const SHOTS = process.env.YUKUE_SHOTS || '';
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 }
];
const SCHEMES = ['light', 'dark'];
const MORE_WIDTHS = [320, 600, 760, 919, 920, 1180];

const failures = [];
let checks = 0;
function check(where, label, ok, detail) {
  checks++;
  if (!ok) {
    failures.push(`[${where}] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
    console.log(`  NG  ${label}`, detail !== undefined ? detail : '');
  }
}

/* ---------- 画面と同じ決まり（src/lib/text.ts・projects.ts・project.ts） ---------- */
const toHira = s => s.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
const fold = s => toHira(s.normalize('NFKC').toLowerCase()).replace(/\s+/g, ' ').trim();
const tidy = s => s.replace(/[\s　]+/g, ' ').trim();
const terms = q => [...new Set(fold(q).split(' ').filter(Boolean))];
const num = n => n.toLocaleString('ja-JP');
const fmtRate = p => p.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
/** 予算の公表の金額（億円）を、画面の決まりで書いたもの（億円に四捨五入。1兆円からは兆円の小数1桁） */
const official = oku => {
  const r = Math.round(oku);
  return r >= 1e4 ? (Math.round(r / 1000) / 10).toFixed(1) + '兆円' : r.toLocaleString('ja-JP') + '億円';
};
const paramsArg = o => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) u.set(k, v);
  return u.toString();
};
/**
 * 予算と執行の推移の目盛り（lib/project.ts の yearBars と同じ）：使えたお金と、合う年度の使ったお金の最大。
 * 合わない年度（執行率100%超）の使ったお金がそれをこえるときだけ、いちばん上で止める（capped）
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
 * 書体が届くまで待つ。書体は、最初の画面が使えるようになり、データの読み込みが落ち着いてから読む（src/main.tsx・App.tsx）。
 * 届くと文字の形が変わり、上の行の高さが数px変わる（ブラウザーは見ている所がずれないよう、スクロール位置を直す）。
 * 位置を測るまえに、書体がそろうのを待つ。共通の準備（scripts/lib/faces.cjs）の settle を呼ぶ（サイトの書体の文脈では、書体は
 * 文書のはじめから入り、測る呼び出しも自分でそろえる。ここでは、それを先に済ませる）。書体を配らないビルドや、ほかの状態の文脈では、
 * すぐ戻る（書体の CSS が入るのを時間の上限まで待つことはしない）。準備（faces.prepare）のあとで使う
 */
let settleFaces = null;
async function fontsSettled(page) {
  await settleFaces(page);
}

async function getJson(file) {
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

/**
 * 確かめに使う、実際のデータの中の事業：支出先が執行額を超える／少し（1%以内）超える・特別会計だけ・執行の記録がない・
 * 支出先の金額がどれも0・支出先の年度の執行額が無いのに金額のある支出先がある・区分が2つ以上・とても長い名前・
 * シートの数字が合わない（支出先の年度の執行率が100%を超える。006511 があればそれ）・合わない年度があるが推移の目盛りの中に収まる
 */
async function pickProjects(index) {
  const out = { exceed: null, band: null, specialOnly: null, noExec: null, namesOnly: null, noExecPaid: null, multiCat: null, longName: null, unreconciled: null, doubtShown: null };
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

async function run() {
  const index = await getJson('rs/index.json');
  const payees = await getJson('rs/payees.json');
  const budget = await getJson('budget/fy2026.json');
  const picks = await pickProjects(index);
  const payPicks = await pickPayees(index, payees);
  const lite = index.projects.filter(p => p.id);
  const rows = lite.map(p => ({ p, name: tidy(p.n), folded: `${p.id} ${fold(tidy(p.n))}` }));
  const ministryRank = [...index.ministries].sort((a, b) => b.general + b.special - (a.general + a.special) || (a.id < b.id ? -1 : 1));
  const corps = [...payees.items].sort((a, b) => b.a - a.a || (a.id < b.id ? -1 : 1));
  console.log(
    `data: projects ${lite.length}, ministries ${index.ministries.length}, categories ${index.categories.length}, corps ${payees.items.length};` +
      ' ' + Object.entries(picks).map(([k, p]) => `${k} ${p && p.id}`).join(', ') +
      '; ' + Object.entries(payPicks).map(([k, x]) => `${k} ${x && x.corp.id}/${x && x.project && x.project.id}`).join(', ')
  );

  const browser = await chromium.launch();
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）
  const F = await faces.prepare(browser, { bases: [BASE, ABSENT], pages: DEV ? [{ url: `${DEV}scripts/projects-cats.html`, from: BASE }] : [], check });
  settleFaces = F.settle;
  const report = [];

  const newPage = async (size, scheme, base = BASE, state) => {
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
  };

  for (const size of SIZES) {
    for (const scheme of SCHEMES) {
      const where = `${size.name}/${scheme}`;
      console.log(`\n== ${where} ==`);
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
      const sumCount = async () => Number((await page.locator('.pj-sum b').first().innerText()).replace(/,/g, ''));
      const closeDock = async () => {
        if (size.width < 1180 && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
      };

      /* ---------- 全体の姿 ---------- */
      await page.goto(BASE + '#projects');
      await page.waitForSelector('#v-projects .pj-over .pj-figs');
      await closeDock();
      const figs = await page.locator('#v-projects .pj-over .pj-figs').innerText();
      check(where, '事業の数', figs.includes(num(index.totals.projects)), figs);
      check(where, '府省ごとの順位：はじめは8つ', (await page.locator('#pjRankM > li').count()) === Math.min(8, index.ministries.length));
      check(where, '主要経費ごとの順位：はじめは8つ', (await page.locator('#pjRankC > li').count()) === Math.min(8, index.categories.length));
      const firstRank = await page.locator('#pjRankM .pj-rank-n').first().innerText();
      check(where, '府省の順位は当初予算の大きい順', firstRank.startsWith(tidy(ministryRank[0].name)), firstRank);
      const allBtn = page.locator('.pj-rank:has(#pjRankM) .pj-all');
      await allBtn.click();
      check(where, '「すべて見る」で全部', (await page.locator('#pjRankM > li').count()) === index.ministries.length && (await allBtn.getAttribute('aria-expanded')) === 'true');
      await allBtn.click();
      check(where, 'たたむと8つ', (await page.locator('#pjRankM > li').count()) === 8 && (await allBtn.getAttribute('aria-expanded')) === 'false');
      check(where, '一覧は60件', (await page.locator('.pj-list > li').count()) === Math.min(60, lite.length));
      check(where, '「このデータについて」はたたんである', (await page.locator('details.pj-about').getAttribute('open')) === null);
      const credit = await page.locator('#v-projects .pj-credit').innerText();
      check(where, '出典の1行', credit.includes(`出典：${index.source.name}（${index.source.url}）`) && credit.includes('加工'), credit);
      await noOverflow('#projects');
      await shot('projects');
      check(where, '数字の近くに出典（新しいタブ）', (await page.locator('.pj-figs-note a.srcl[target="_blank"]').count()) === 1 && (await page.locator('.pj-eyebrow a.pj-chip-a[target="_blank"]').count()) === 1);
      // 並べて見る2つの順位は、同じ目盛り：1円あたりの長さがそろう
      const scale = await page.evaluate(() =>
        ['#pjRankM', '#pjRankC'].map(id => {
          const row = document.querySelector(`${id} .pj-rank-row`);
          const w = [...row.querySelectorAll('.pj-bar i')].reduce((s, i) => s + i.getBoundingClientRect().width, 0);
          return { w, text: row.querySelector('.pj-rank-v').textContent };
        })
      );
      const perYen = scale.map(x => x.w / (parseFloat(x.text.replace(/,/g, '')) * (x.text.includes('兆') ? 1e12 : 1e8)));
      check(where, '府省ごと・主要経費ごとの横棒は、同じ目盛り', Math.abs(perYen[0] - perYen[1]) / perYen[0] < 0.05, scale);

      // 最初の画面に見えている文の量と、ページの長さ（報告用）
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
      await page.evaluate(() => window.scrollTo(0, 0));
      await measure('#projects');

      /* ---------- ことばを打つ ---------- */
      const input = page.locator('#pjQ');
      // 書体が打っているあいだに届くと、上の行の高さが変わってスクロール位置が数px動く。打つ前に書体がそろうのを待つ
      await fontsSettled(page);
      await page.evaluate(() => window.scrollTo(0, 120));
      await input.focus();
      const before = await page.evaluate(() => ({ len: history.length, y: scrollY }));
      await page.keyboard.type('保育', { delay: 40 });
      await page.waitForFunction(() => /q=/.test(location.hash));
      await page.waitForTimeout(250);
      const after = await page.evaluate(() => ({ len: history.length, y: scrollY, focus: document.activeElement && document.activeElement.id, hash: location.hash }));
      check(where, '打っても入力欄のフォーカスはそのまま', after.focus === 'pjQ', after);
      check(where, '打つとアドレスが変わる', after.hash === '#projects/' + paramsArg({ q: '保育' }), after.hash);
      check(where, '打っても履歴は積まない', after.len === before.len, { before, after });
      check(where, '打ってもスクロール位置はそのまま', Math.abs(after.y - before.y) <= 2, { before, after });
      const want = rows.filter(r => terms('保育').every(t => r.folded.includes(t))).length;
      check(where, 'ことばに合う事業の数', (await sumCount()) === want, { shown: await sumCount(), want });
      const names = await page.locator('.pj-list .pj-row-n').allInnerTexts();
      check(where, '並んだ事業は、どれもことばを含む', names.length > 0 && names.every(n => n.includes('保育')), names.slice(0, 3));
      check(where, '当たった部分に印', (await page.locator('.pj-list mark.pj-hit').count()) > 0);
      check(where, '全体の姿は、条件があると出さない', (await page.locator('.pj-over').count()) === 0);
      await page.keyboard.press('End');
      for (let i = 0; i < 2; i++) await page.keyboard.press('Backspace');
      await page.waitForFunction(() => location.hash === '#projects');
      check(where, 'ことばを消すと、全体の姿にもどる', (await page.locator('.pj-over').count()) === 1);
      check(where, '消しても入力欄のフォーカスはそのまま', (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'pjQ');
      await noOverflow('#projects（ことば）');

      /* ---------- 全体の姿から府省をえらぶ ---------- */
      await page.evaluate(() => window.scrollTo(0, 0));
      const lenBefore = await page.evaluate(() => history.length);
      await page.locator('#pjRankM .pj-rank-row').first().click();
      const m0 = ministryRank[0];
      await page.waitForFunction(id => location.hash === '#projects/m=' + id, m0.id);
      await page.waitForSelector('.pj-res-h');
      check(where, '府省をえらぶと履歴を積む', (await page.evaluate(() => history.length)) === lenBefore + 1);
      check(where, 'えらんだ府省の事業の数', (await sumCount()) === lite.filter(p => p.m === m0.id).length, await sumCount());
      check(where, 'えらんだ府省の札', (await page.locator('.pj-conds .chip').first().innerText()).includes(tidy(m0.name)));
      check(where, 'えらんだあと、結果の見出しにフォーカス', await page.evaluate(() => !!document.activeElement && document.activeElement.matches('.pj-res-h .sec-h')));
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
      await target.click();
      await page.waitForSelector('#v-project .pj-title');
      check(where, '事業を開く', (await page.evaluate(() => location.hash)) === href, href);
      const pid = href.replace('#project/', '');
      const pLite = lite.find(p => p.id === pid);
      check(where, '事業の名前', (await page.locator('#v-project .pj-title').innerText()) === tidy(pLite.n));
      check(where, '開いた事業は上から見せる', (await page.evaluate(() => scrollY)) === 0);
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
      await page.evaluate(() => history.back());
      await page.waitForFunction(h => location.hash === h, listHash);
      await page.waitForSelector('.pj-list > li');
      await page.waitForTimeout(300);
      const yAfter = await page.evaluate(() => Math.round(scrollY));
      check(where, '一覧に戻ると、開く前の位置', Math.abs(yAfter - yBefore) <= 40, { yBefore, yAfter });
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
      await page.waitForTimeout(300);
      const yCrumb = await page.evaluate(() => Math.round(scrollY));
      check(where, 'パンくずで一覧へ来たときは、上（全体の姿）から', yDeep > 1000 && yCrumb === 0, { yDeep, yCrumb });
      await page.evaluate(() => history.back());
      await page.waitForSelector('#v-project .pj-title');
      await page.evaluate(() => history.back());
      await page.waitForFunction(() => location.hash === '#projects');
      await page.waitForSelector('.pj-list > li');
      await page.waitForTimeout(300);
      const yBack = await page.evaluate(() => Math.round(scrollY));
      check(where, 'その一覧の履歴に「戻る」で戻ると、開く前の位置', Math.abs(yBack - yDeep) <= 40, { yDeep, yBack });

      // 府省の条件がアドレスにあっても、知らない府省なら、選択欄もそう示す
      await go('projects/m=zzz');
      await page.waitForSelector('.pj-res-h');
      const unknownM = await page.evaluate(() => {
        const s = document.querySelector('.pj-sels select');
        return s.options[s.selectedIndex].text;
      });
      check(where, '知らない府省は、選択欄に「いまのデータにない府省」', unknownM.includes('いまのデータにない府省') && (await sumCount()) === 0, unknownM);

      /* ---------- 並べ方と「もっと見る」 ---------- */
      await go('projects/' + paramsArg({ m: m0.id }));
      await page.waitForSelector('.pj-list > li');
      await page.locator('.pj-sels select').nth(2).selectOption('rate');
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
        const overRow = page.locator(`.pj-list a.pj-row[href="#project/${overLite.id}"]`);
        await overRow.waitFor();
        const overX = await overRow.locator('.pj-row-x').innerText();
        check(where, '執行率の低い順：100%を超える執行率は出さず「シートの数字が合いません」', overX.includes('シートの数字が合いません') && !overX.includes('%') && !(await overRow.innerText()).includes(fmtRate(overLite.r)), { id: overLite.id, overX });
        check(where, '執行率の低い順：その行は、目立つ色（合わない印）', (await overRow.locator('.pj-row-x.warn').count()) === 1);
        // 横棒も、事業の画面と同じく、割合としては描かない（合わない印のしまを端まで。使った・使わなかったの分け方はしない）
        const overBar = await overRow.locator('.pj-bar').evaluateAll(bs => bs.map(b => ({ cls: b.className, parts: [...b.children].map(i => i.className) })));
        check(where, '執行率の低い順：100%を超える行の横棒は、合わない印のしまだけ', overBar.length === 1 && /pj-rate/.test(overBar[0].cls) && overBar[0].parts.join() === 'pj-doubt', overBar);
        await noOverflow('#projects（執行率が合わない行）');
        await go('projects/' + paramsArg({ m: m0.id, sort: 'rate' }));
        await page.waitForSelector('.pj-list > li');
      } else check(where, 'データに、前年度の執行率が100%を超える事業がある', false);
      await page.locator('.pj-sels select').nth(2).selectOption('request');
      await page.waitForFunction(() => /sort=request/.test(location.hash));
      const req = lite
        .filter(p => p.m === m0.id && p.q != null)
        .sort((a, b) => b.q - b.b - (a.q - a.b) || (a.id < b.id ? -1 : 1));
      check(where, '要求の増える額が大きい順', (await page.locator('.pj-list a.pj-row').first().getAttribute('href')) === '#project/' + req[0].id);
      check(where, '並べ方の名前は「増える額」', (await page.locator('.pj-res-h .sec-h small').innerText()).includes('増える額が大きい順'));
      const reqX = await page.locator('.pj-list .pj-row-x').first().innerText();
      check(where, '行には、今年度からの増える額（と割合）', /^今年度より [+−±]/.test(reqX) && /（.+）$/.test(reqX), reqX);
      const shown0 = await page.locator('.pj-list > li').count();
      await page.locator('.feed-more .btn').click();
      check(where, '「もっと見る」で60件ふえる', (await page.locator('.pj-list > li').count()) === Math.min(shown0 + 60, lite.filter(p => p.m === m0.id).length));
      await noOverflow('#projects（府省・並べ方）');

      /* ---------- 支出先のタブ ---------- */
      await go('projects/tab=payees');
      await page.waitForSelector('#v-projects .pj-list a.pj-row[href^="#payee/"]');
      check(where, '支出先：法人の数', (await sumCount()) === payees.items.length);
      check(where, '支出先：はじめは支出額の大きい順', (await page.locator('.pj-list .pj-row-n').first().innerText()) === tidy(corps[0].n));
      await page.locator('#pjQ').fill('三菱重工');
      await page.waitForFunction(() => /q=/.test(location.hash));
      await page.waitForTimeout(200);
      const corpNames = await page.locator('.pj-list .pj-row-n').allInnerTexts();
      check(where, '支出先：名前でさがす', corpNames.includes('三菱重工業株式会社'), corpNames.slice(0, 5));
      const mhi = corps.find(c => c.n === '三菱重工業株式会社');
      if (mhi) {
        await page.locator('#pjQ').fill(mhi.id);
        await page.waitForTimeout(250);
        check(where, '支出先：法人番号でさがす', (await page.locator('.pj-list > li').count()) === 1 && (await page.locator('.pj-list a.pj-row').first().getAttribute('href')) === '#payee/' + mhi.id);
      }
      await noOverflow('#projects/tab=payees');
      await go('projects/tab=payees');
      await page.waitForSelector('.pj-list > li');
      await shot('projects-payees');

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
      const more = page.locator('.pj-clamp-w .mini').first();
      if (await more.count()) {
        const h0 = await page.locator('.pj-clamp-w p').first().evaluate(el => el.clientHeight);
        await more.click();
        const h1 = await page.locator('.pj-clamp-w p').first().evaluate(el => el.clientHeight);
        check(where, '「続きを読む」で全文', (await more.getAttribute('aria-expanded')) === 'true' && h1 > h0 && (await more.innerText()).includes('たたむ'), { h0, h1 });
        await more.click();
      }
      const ct = page.locator('.pj-pg .mini').first();
      await ct.click();
      check(where, '契約の中身を開く', (await ct.getAttribute('aria-expanded')) === 'true' && (await page.locator('.pj-ct:not([hidden])').count()) === 1);
      await ct.click();
      await page.locator('.pj-tbl summary').click();
      check(where, '推移を表で見る', await page.locator('.pj-tbl .tbl').isVisible());
      const firstCols = await page.evaluate(() => {
        const w = document.querySelector('.pj-tbl .tbl-wrap').getBoundingClientRect();
        return [...document.querySelectorAll('.pj-tbl thead th')].slice(0, 4).map(th => ({ t: th.textContent, inside: th.getBoundingClientRect().right <= w.right + 1 }));
      });
      check(where, '表は、図と同じ列（年度・使えたお金・使ったお金・執行率）が先で、横にずらさず見える', firstCols.map(c => c.t).join() === '年度,使えたお金,使ったお金,執行率' && firstCols.every(c => c.inside), firstCols);
      const sheet = page.locator('.pj-links a[href^="https://rssystem.go.jp/"]');
      check(where, '公式のシートへのリンク（新しいタブ）', (await sheet.count()) === 1 && (await sheet.getAttribute('target')) === '_blank');
      check(where, '「この事業名でさがす」', ((await page.locator('.pj-links a[href^="#search/"]').getAttribute('href')) || '').length > 8);
      check(where, 'お金のゆくえ：3本の横棒', (await page.locator('.pj-flow .pj-fb').count()) === 3);
      check(where, 'お金のゆくえ：3本目の端にも金額と、使ったお金に対する割合', /\d/.test(await page.locator('.pj-flow .pj-fb').nth(2).locator('.pj-fb-v').innerText()) && /使ったお金の[\d.]+%/.test(await page.locator('.pj-flow .pj-fb').nth(2).locator('.pj-fb-l').innerText()));
      check(where, 'お金のゆくえ：読み上げ用の表', (await page.locator('.pj-flow .sr table tr').count()) >= 3);
      const keyNames = await page.locator('.pj-flow-key .pj-flow-kn').allInnerTexts();
      const listNames = await page.locator('.pj-pl').first().locator('.pj-pg-n').allInnerTexts();
      check(where, '横棒の色の支出先は、一覧の上から同じ順', keyNames.filter(n => !/^(そのほか|一覧に載っていない分|支出先の一覧に載っていない分)/.test(n)).every((n, i) => (listNames[i] || '').startsWith(n)), { keyNames, listNames: listNames.slice(0, 6) });
      await noOverflow('#project/000001');
      await shot('project');

      if (picks.exceed) {
        await go('project/' + picks.exceed.id);
        await page.waitForSelector('#v-project .pj-title');
        const note = await page.locator('.pj-flow .pj-note').innerText();
        check(where, '支出先が執行額を超える事業：割合を描かず、1行で知らせる（原因は決めつけない）', note.includes('大きい支払い') && note.includes('誤り') && (await page.locator('.pj-flow .pj-fb').count()) <= 2, note);
        check(where, '支出先が執行額を超える事業：一覧の行にも割合は出さない', (await page.locator('.pj-pg-v > small').count()) === 0);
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
        const warn = page.locator('.pj-flow .pj-note.warn');
        const warnText = (await warn.count()) ? await warn.innerText() : '';
        check(where, '数字が合わない事業：お金のゆくえに、合わないことと、記入のまちがいかもしれないこと', warnText.includes('シートの数字が合いません') && warnText.includes('記入のまちがい'), warnText);
        if (p.sheet) {
          const link = warn.locator(`a[href="${p.sheet}"]`);
          check(where, '数字が合わない事業：その知らせから公式のシートへ1回で（新しいタブ）', (await link.count()) === 1 && (await link.getAttribute('target')) === '_blank');
        }
        check(
          where,
          '数字が合わない事業：支出先の棒・割合・「一覧に載っていない分」を出さない',
          (await page.locator('.pj-flow .pj-fb').count()) <= 2 && (await page.locator('.pj-flow-key .pj-flow-kv').count()) === 0 && !main.includes('一覧に載っていない分'),
          p.id
        );
        check(where, '数字が合わない事業：使ったお金の横棒は、合わない印（しま）で描く', (await page.locator('.pj-flow .pj-fb i.pj-doubt').count()) === 1);
        check(where, '数字が合わない事業：支出先の一覧に割合を出さず、そのことを1行で', (await page.locator('.pj-pg-v > small').count()) === 0 && main.includes('使ったお金に対する割合は出していません'));
        // 支出先の横棒は、支出先の金額で目盛りを決める（まちがっているかもしれない執行額にそろえない）。いちばん大きい支出先は、いっぱいまで
        const fill = await page.locator('.pj-pl').first().locator('.pj-bar').first().evaluate(el => {
          const i = el.querySelector('i');
          return i ? i.getBoundingClientRect().width / el.getBoundingClientRect().width : 0;
        });
        check(where, '数字が合わない事業：支出先の横棒は、支出先の金額の目盛り', fill > 0.9, fill);
        // 推移：合わない年度の使ったお金はいちばん上で止め、印を付ける。ほかの年度の横棒が見える
        const yr = await page.evaluate(() =>
          [...document.querySelectorAll('.pj-yr-b')].map(b => [...b.querySelectorAll('i')].map(i => ({ h: i.getBoundingClientRect().height / b.getBoundingClientRect().height, doubt: i.classList.contains('pj-doubt') })))
        );
        const doubtBars = yr.flat().filter(x => x.doubt);
        const others = yr.flat().filter(x => !x.doubt);
        check(where, '数字が合わない事業：推移の目盛りは、合わない年度の執行額で決めない', doubtBars.length >= 1 && doubtBars.every(x => x.h <= 1.01) && Math.max(...others.map(x => x.h)) > 0.9, yr);
        // 凡例の「いちばん上で止めています」は、止めた年度があるときだけ
        const legend = await page.locator('#pjYearH ~ .pj-legend').innerText();
        check(where, '数字が合わない事業：推移の凡例は、止めたときだけ「いちばん上で止めています」', legend.includes('数字が合わない年度') && legend.includes('いちばん上で止めています') === yearScale(p).capped, { id: p.id, legend });
        await page.locator('.pj-tbl summary').click();
        const tblText = await page.locator('.pj-tbl').innerText();
        check(where, '数字が合わない事業：表の執行率は「合わない」、理由を1行で', tblText.includes('合わない') && tblText.includes('シートの数字が合いません') && !tblText.includes(fmtRate(l[7])), tblText.slice(0, 200));
        await noOverflow('#project（数字が合わない）');
        await shot('project-unreconciled');
      } else check(where, 'データに、支出先の年度の執行率が100%を超える事業がある', false);
      if (picks.doubtShown) {
        // 合わない年度の使ったお金が目盛りの中に収まる事業：実際の高さで描き、凡例に「いちばん上で止めています」と書かない
        const p = picks.doubtShown;
        await go('project/' + p.id);
        await page.waitForSelector('#v-project .pj-years');
        const legend = await page.locator('#pjYearH ~ .pj-legend').innerText();
        check(where, '合わない年度が目盛りの中に収まる事業：凡例は「数字が合わない年度」だけ', legend.includes('数字が合わない年度') && !legend.includes('いちばん上で止めています'), { id: p.id, legend });
        const yr = await page.evaluate(() => [...document.querySelectorAll('.pj-yr-b i.pj-doubt')].map(i => i.getBoundingClientRect().height / i.parentElement.getBoundingClientRect().height));
        check(where, '合わない年度が目盛りの中に収まる事業：その横棒は、いちばん上より低い', yr.length >= 1 && yr.every(h => h < 0.999), { id: p.id, yr });
      } else check(where, 'データに、合わない年度が推移の目盛りの中に収まる事業がある', false);
      if (picks.band) {
        await go('project/' + picks.band.id);
        await page.waitForSelector('#v-project .pj-title');
        const pct = s => parseFloat(s.replace(/[^\d.]/g, '')) || 0;
        const keySum = (await page.locator('.pj-flow-key .pj-flow-kv').allInnerTexts()).reduce((a, s) => a + pct(s), 0);
        const rowSum = (await page.locator('.pj-pl').first().locator('.pj-pg-v > small').allInnerTexts()).reduce((a, s) => a + pct(s), 0);
        check(where, '支出先が少し（1%以内）超える事業：割合を足しても100%を超えない', keySum <= 100.3 && rowSum <= 100.3, { id: picks.band.id, keySum, rowSum });
      }
      if (picks.namesOnly) {
        await go('project/' + picks.namesOnly.id);
        await page.waitForSelector('#v-project .pj-title');
        const head = await page.locator('#pjPayH').innerText();
        const amounts = await page.locator('.pj-pg-v').allInnerTexts();
        check(where, '支出先の金額がどれも0の事業：年度も0円も出さない', !head.includes('年度') && head.includes('金額の記載なし') && amounts.every(a => !/0円/.test(a)), { id: picks.namesOnly.id, head, amounts: amounts.slice(0, 3) });
      }
      if (picks.noExecPaid) {
        await go('project/' + picks.noExecPaid.id);
        await page.waitForSelector('#v-project .pj-title');
        const head = await page.locator('#pjPayH').innerText();
        check(where, '支出先の年度の執行額が無い事業：その年度の支払いとは書かない', !head.includes('年度') && (await page.locator('.pj-pg-v > small').count()) === 0, { id: picks.noExecPaid.id, head });
      }
      if (picks.multiCat) {
        await go('project/' + picks.multiCat.id);
        await page.waitForSelector('#v-project .pj-title');
        const cap = await page.locator('.pj-head .cap').innerText();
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
        check(where, '執行の記録がない事業', (await page.locator('.pj-sec .pj-note').first().innerText()).includes('まだ使ったお金'));
        await noOverflow('#project（執行なし）');
      }

      /* ---------- 1つの支出先 ---------- */
      await go('payee/' + corps[0].id);
      await page.waitForSelector('#v-payee .pj-title');
      check(where, '支出先：合計と件数', (await page.locator('#v-payee .pj-figs').innerText()).includes(num(corps[0].k)));
      check(where, '支出先：事業は最大5つ', (await page.locator('.pj-pps > li').count()) === new Set(corps[0].p).size);
      const nta = page.locator('#v-payee a[href^="https://www.houjin-bangou.nta.go.jp/"]');
      check(where, '支出先：国税庁の法人番号公表サイトへ', (await nta.count()) === 1 && (await nta.getAttribute('target')) === '_blank');
      check(where, '支出先：二重に数えることの注意', (await page.locator('#v-payee .pj-keys .cap').innerText()).includes('二重'));
      const paid = await page.locator('.pj-pp-v .pj-yen').allInnerTexts();
      const yenOf = s => {
        const m = /([\d,.]+)(兆|億|万)?円/.exec(s.replace(/\s/g, ''));
        return m ? parseFloat(m[1].replace(/,/g, '')) * ({ 兆: 1e12, 億: 1e8, 万: 1e4 }[m[2]] || 1) : 0;
      };
      check(where, '支出先：事業は出している金額の大きい順', paid.map(yenOf).every((v, i, a) => i === 0 || a[i - 1] >= v), paid);
      check(where, '支出先：事業ごとに公式のシートへ（新しいタブ）', (await page.locator('.pj-pp a.pj-pp-s[target="_blank"]').count()) === (await page.locator('.pj-pp-v').count()));
      check(where, '支出先：数字の近くに出典', (await page.locator('#v-payee .pj-keys a.srcl[target="_blank"]').count()) === 1);
      await noOverflow('#payee');
      await shot('payee');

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
        const same = await page.locator(`.pj-pg:has(a.pj-pg-a[href="#payee/${c.id}"]) .pj-pg-v`).first().innerText();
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
        check(where, '支出先：合計が0の法人では「支出額の大きい順」と書かない', !(await page.locator('#pyProjH').innerText()).includes('大きい順'), await page.locator('#pyProjH').innerText());
        if (p && !p.payees.some(x => x.amount > 0) && !p.payees.some(x => x.corp === c.id)) {
          const na = await ppOf(p.id).innerText();
          check(where, '支出先がどれも0の事業では「上位10件に入っていない」と言わない', !na.includes('大きい') && na.includes('金額の記載はありません'), { corp: c.id, project: p.id, na });
        }
        const moreNote = await page.locator('#v-payee .pj-more-note').count();
        check(where, '支出先：「全部で…件」は、出していない記載があるときだけ', moreNote === (c.k > payPicks.zeroTotal.covered ? 1 : 0), { corp: c.id, k: c.k, covered: payPicks.zeroTotal.covered, moreNote });
        await noOverflow('#payee（合計が0）');
        await shot('payee-zero-total');
        // 支出先のタブでも、同じ法人を「0円」と出さない
        await go('projects/' + paramsArg({ tab: 'payees', q: c.id }));
        await page.waitForSelector(`.pj-list a.pj-row[href="#payee/${c.id}"]`);
        const listed = await page.locator(`.pj-list a.pj-row[href="#payee/${c.id}"] .pj-row-f`).innerText();
        check(where, '支出先のタブ：合計が0の法人は「金額の記載なし」', listed.includes('金額の記載なし') && !/円/.test(listed), listed);
      } else check(where, 'データに、記載の合計が0の法人がある', false);
      if (payPicks.noExecCorp) {
        const { corp: c } = payPicks.noExecCorp;
        await go('payee/' + c.id);
        await page.waitForSelector('#pyProjH');
        const f = await fig0();
        check(where, '支出先：執行額の記録がない年度の事業に記載のある法人は、合計に年度を付けない', !f.dt.includes('年度') && /円/.test(f.dd), { corp: c.id, ...f });
      }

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
      await closeDock();
      let reached = false;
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
          return a && a.matches('.pj-rank-row') ? getComputedStyle(a).outlineStyle : null;
        });
      }
      check(where, 'キーボードで府省の横棒に届き、フォーカスの枠が見える', rankFocus === 'solid', rankFocus);
      check(where, 'タブは押された状態を伝える', (await page.locator('.pj-tabs button[aria-pressed="true"]').count()) === 1);

      /* ---------- 電話の幅：押すところは44px以上（文の中のリンクは除く） ---------- */
      if (size.width < 560) {
        for (const h of ['projects', 'project/000001', 'payee/' + corps[0].id]) {
          await go(h);
          await page.waitForSelector(h === 'projects' ? '.pj-over' : '#v-' + h.split('/')[0] + ' .pj-title');
          await page.waitForTimeout(150);
          const small = await page.evaluate(() =>
            [...document.querySelectorAll('section.pj a, section.pj button, section.pj summary, section.pj select, section.pj input')]
              .filter(el => {
                const r = el.getBoundingClientRect();
                if (!(r.width > 0 && r.height > 0) || el.closest('.sr,[hidden]')) return false;
                // 文の中のリンク（出典の1行・このデータについての箇条書き）は除く
                return !el.closest('.pj-credit, .pj-about li');
              })
              .map(el => ({ tag: el.tagName, h: Math.round(el.getBoundingClientRect().height), text: (el.textContent || '').trim().slice(0, 16) }))
              .filter(x => x.h < 44)
          );
          check(where, `押すところは44px以上：${h}`, small.length === 0, small.slice(0, 6));
        }
      }

      check(where, 'コンソールのエラーがない', errors.length === 0, errors.slice(0, 5));
      await context.close();

      /* ---------- 読み込み中：さがす欄は先に出ている ---------- */
      {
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
          y: Math.round(document.querySelector('#pjQ').getBoundingClientRect().top)
        }));
        check(where, '読み込み中も、検索欄と選択欄は出ている（選択欄は読み込めるまで押せない）', st.input && st.disabled.length === 3 && st.disabled.every(Boolean), st);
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
        await p3.waitForTimeout(200);
        const after = await p3.evaluate(() => ({ y: Math.round(document.querySelector('#pjQ').getBoundingClientRect().top), focus: document.activeElement && document.activeElement.id, hash: location.hash }));
        check(where, '読み込み中に打ったことばは残り、読み込めても検索欄は動かない', after.focus === 'pjQ' && after.hash === '#projects/' + paramsArg({ q: '保育' }) && after.y === st.y, { st, after });
        check(where, '読み込み中：コンソールのエラーがない', e3.length === 0, e3.slice(0, 5));
        await F.fallbackProof(p3, where);
        await c3.close();
      }

      /* ---------- データが無いとき ---------- */
      {
        const absentBase = ABSENT || BASE;
        const { context: c2, page: p2, errors: e2 } = await newPage(size, scheme, absentBase);
        if (!ABSENT)
          await c2.route('**/data/rs/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>ゆくえ</title>' }));
        for (const h of ['projects', 'projects/tab=payees', 'project/000001', 'payee/' + corps[0].id]) {
          await p2.goto(absentBase + '#' + h);
          await p2.waitForSelector('.pj-fail');
          const t = await p2.locator('.pj-fail h1').innerText();
          check(where, `データが無いとき：${h}`, t.includes('まだ取り込まれていません'), t);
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
    }
  }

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
    const label = () => page.locator('#v-projects .pj-res > .feed-more:not(#pjEarlier) .cap').innerText();
    const moreBtn = () => page.locator('#v-projects .pj-res > .feed-more:not(#pjEarlier) .btn');
    const topOf = h => page.evaluate(x => { const a = document.querySelector(`#v-projects a.pj-row[href="${x}"]`); return a ? Math.round(a.getBoundingClientRect().top) : null; }, h);
    // 置いている行ごとの横棒の長さ（style の％）。押す前と後で、続けて置いている行の長さが変わらないか（目盛りは並べた全部から）
    const barsNow = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#v-projects .pj-list a.pj-row')].map(a => [a.getAttribute('href'), [...a.querySelectorAll('.pj-bar > i')].map(i => i.style.width).join(' ')])));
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
      await page.waitForFunction(b => { const c = document.querySelector('#v-projects .pj-res > .feed-more:not(#pjEarlier) .cap'); return c && c.textContent !== b; }, before);
    };
    await page.goto(BASE + '#projects/sort=rate');
    await page.waitForSelector('#v-projects .pj-list > li');
    if (size.width < 1180 && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
    const total = Number((await page.locator('.pj-sum b').first().innerText()).replace(/,/g, ''));
    for (let i = 0; i < 3; i++) await pressMore();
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
    const earlier = await page.locator('#pjEarlier').innerText().catch(() => '');
    check(where, '一覧の上に「前の60件を見る」「1件目から見る」と、件数の行', earlier.includes('前の60件を見る') && earlier.includes('1件目から見る') && earlier.includes('61〜300件目'), earlier);
    const m0 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth }));
    check(where, '一覧の上のボタンがあっても、横にはみ出さない', m0.doc <= m0.win, m0);
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.locator('#pjEarlier').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, `projects-window-${size.name}-${scheme}.png`) });
    }
    // キーボード：「もっと見る」で Enter を押しつづけても、フォーカスはそのボタンのまま、置く行は240件まで
    await moreBtn().focus();
    let most = 0;
    let kept = true;
    for (let i = 0; i < 6; i++) {
      const before = await label();
      const barsBefore = await barsNow();
      await page.keyboard.press('Enter');
      await page.waitForFunction(b => { const c = document.querySelector('#v-projects .pj-res > .feed-more:not(#pjEarlier) .cap'); return c && c.textContent !== b; }, before);
      sameBars(barsBefore, await barsNow(), `キーボード${i + 1}回目`);
      most = Math.max(most, await rowsNow());
      kept = kept && (await page.evaluate(() => (document.activeElement && document.activeElement.textContent) || '')).startsWith('もっと見る');
    }
    check(where, 'キーボードで6回押す：フォーカスは「もっと見る」のまま、置く行は240件まで', kept && most === WINDOW && (await label()) === `${num(total)}件のうち、421〜660件目を表示しています`, { kept, most, label: await label() });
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
    // 「前の60件を見る」：上に60件、下から60件を外す。一覧の上の端は、画面の同じ高さ
    await page.locator('#pjEarlier').scrollIntoViewIfNeeded();
    const olTop = await page.evaluate(() => Math.round(document.querySelector('#v-projects .pj-list').getBoundingClientRect().top));
    const barsLater = await barsNow();
    await page.locator('#pjEarlier .btn').first().click();
    await page.waitForFunction(() => /361〜600件目/.test(document.querySelector('#v-projects .pj-res > .feed-more:not(#pjEarlier) .cap').textContent));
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
      await page.waitForFunction(b => { const c = document.querySelector('#v-projects .pj-res > .feed-more:not(#pjEarlier) .cap'); return c && c.textContent !== b; }, before);
    }
    await page.waitForFunction(() => !document.querySelector('#pjEarlier'));
    const firstHref = await page.locator('#v-projects .pj-list > li:first-child a.pj-row').getAttribute('href');
    const focused = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('href'));
    check(where, 'いちばん上まで戻ると：1〜240件目、ボタンは消え、フォーカスは1件目の行', (await rowsNow()) === WINDOW && (await label()) === `${num(total)}件のうち、${num(WINDOW)}件を表示しています` && focused === firstHref, { label: await label(), focused, firstHref });
    // 「1件目から見る」：60件に戻し、一覧の見出しへ
    for (let i = 0; i < 5; i++) await pressMore();
    await page.locator('#pjEarlier .btn').nth(1).click();
    await page.waitForFunction(() => !document.querySelector('#pjEarlier'));
    await page.waitForFunction(() => document.activeElement && document.activeElement.matches('.pj-res-h .sec-h'), null, { timeout: 3000 }).catch(() => undefined);
    const headIn = await page.evaluate(() => { const b = document.querySelector('.pj-res-h .sec-h').getBoundingClientRect(); return b.top >= -1 && b.top < innerHeight; });
    check(where, '「1件目から見る」：60件に戻り、フォーカスと画面は一覧の見出しへ', (await rowsNow()) === 60 && headIn && (await page.evaluate(() => document.activeElement.matches('.pj-res-h .sec-h'))), { rows: await rowsNow(), headIn });
    // 深いところで打つ：置く行は240件までなので、打ちかえたときに消す行も多くない
    for (let i = 0; i < 6; i++) await pressMore();
    const beforeType = await rowsNow();
    await page.locator('#pjQ').fill('補助');
    // 打ったことばで絞った一覧（件数の行が、全件ではない数で始まる）が出るのを待つ
    await page.waitForFunction(t => { const c = document.querySelector('#v-projects .pj-res > .feed-more:not(#pjEarlier) .cap'); return /q=/.test(location.hash) && c && !c.textContent.startsWith(t); }, `${num(total)}件のうち、`);
    check(where, '深いところでことばを打つ：打つ前も240件まで、打つと60件から', beforeType === WINDOW && (await rowsNow()) <= 60 && (await page.locator('#pjEarlier').count()) === 0, { beforeType, after: await rowsNow(), label: await label() });
    // 条件を元に戻す（打ったことばを消す）：同じ条件にまた来ても、前に出していた件数（181〜420件目）は引き継がず、60件から。
    // アドレスが変わっても、一覧が描き直されるまでは、前の条件（「補助」）の一覧が画面に残っている（遅い機械では、その間に次の行まで進む）。
    // 条件なしの一覧（全件の件数の行）が出るのを待ってから、読む・押す
    await page.locator('#pjQ').fill('');
    await page.waitForFunction(t => { const c = document.querySelector('#v-projects .pj-res > .feed-more:not(#pjEarlier) .cap'); return !/q=/.test(location.hash) && c && c.textContent.startsWith(t); }, `${num(total)}件のうち、`);
    check(where, '打ったことばを消して元の条件に戻すと、60件から（前に出していた件数は引き継がない）', (await rowsNow()) === 60 && (await page.locator('#pjEarlier').count()) === 0 && (await label()) === `${num(total)}件のうち、60件を表示しています`, { rows: await rowsNow(), label: await label() });
    if (size.width < 1440) {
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
        if (width < 1180 && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
        const name = arg || '予算の順';
        // はじめに置く行（60件）の横棒：描いた幅（部分の計）、枠の幅、使った部分の幅、行に書いた執行率
        const rows = await page.evaluate(() =>
          [...document.querySelectorAll('#v-projects .pj-list a.pj-row')].map(a => {
            const bar = a.querySelector('.pj-bar');
            const m = /前年度の執行率 ([\d.,]+)%/.exec(a.innerText);
            const said = m ? Number(m[1].replace(/,/g, '')) : null;
            // シートの数字が合わない行（執行率100%超）：執行率は書かず、合わない印
            const over = !!a.querySelector('.pj-row-x.warn');
            if (!bar) return { bar: false, said, over };
            const parts = [...bar.children].map(i => ({ w: i.getBoundingClientRect().width, cls: i.className }));
            return {
              bar: true,
              said,
              over,
              rate: bar.classList.contains('pj-rate'),
              hidden: bar.getAttribute('aria-hidden') === 'true',
              box: bar.getBoundingClientRect().width,
              painted: parts.reduce((s, x) => s + x.w, 0) + Math.max(0, parts.length - 1) * 2,
              used: parts.filter(x => !x.cls).reduce((s, x) => s + x.w, 0),
              cls: parts.map(x => x.cls || 'used').join(' ')
            };
          })
        );
        const bars = rows.filter(r => r.bar);
        check(where, `${name}：はじめに置く行は60件`, rows.length === 60, rows.length);
        check(where, `${name}：はじめの画面の横棒が、どれも最小の幅（2px）ということはない`, bars.some(b => b.painted - Math.max(0, b.cls.split(' ').length - 1) * 2 > 2.5), bars.slice(0, 4));
        check(where, `${name}：横棒は読み上げない（数は行に書いてある）`, bars.every(b => b.hidden));
        const key = page.locator('#v-projects .pj-rate-key');
        if (rate) {
          // 執行率の記載がある行には、執行率の横棒。端まで描き、使った部分は執行率のとおり（0〜100%の目盛り）。記載が無い行には描かない
          const bad = rows.filter(r => (r.said != null || r.over) !== (r.bar && r.rate)).slice(0, 3);
          check(where, `${name}：執行率の記載がある行だけに、執行率の横棒`, bad.length === 0 && bars.every(b => b.rate), bad);
          // 長さは、書いた執行率（小数1桁）のとおり。0より大きい小さな部分は2pxを残すので、5pxまでのずれは見ない
          const off = bars.filter(b => Math.abs(b.painted - b.box) > 3 || (!b.over && Math.abs(b.used - (b.said / 100) * b.box) > 5)).slice(0, 3);
          check(where, `${name}：執行率の横棒は端まで描き、使った部分の長さは執行率のとおり`, bars.length > 0 && off.length === 0, off);
          check(where, `${name}：執行率の横棒は、予算の横棒と見分けられる（使わなかったお金のしま）`, bars.filter(b => !b.over && b.said < 100).every(b => /pj-unspent/.test(b.cls)), bars.slice(0, 2));
          const keyText = (await key.count()) ? await key.innerText() : '';
          check(where, `${name}：横棒の見方を一覧の上に（横棒の名前と、使った・使わなかったお金）`, /横棒は前年度の執行率（0〜100%）/.test(keyText) && keyText.includes('使ったお金') && keyText.includes('使わなかったお金'), keyText);
          // 執行率で絞ると、長さはいろいろ（どれも同じ長さではない）
          if (arg.includes('q=')) check(where, `${name}：使った部分の長さは、行によってちがう`, new Set(bars.map(b => Math.round(b.used))).size >= 5, [...new Set(bars.map(b => Math.round(b.used)))].slice(0, 8));
        } else {
          check(where, `${name}：額の順の横棒は、額の横棒（執行率の横棒と、その見方は出さない）`, bars.length > 0 && bars.every(b => !b.rate) && (await key.count()) === 0, bars.slice(0, 2));
          // 目盛りは絞り込んだ全部から：額のいちばん大きい行（予算の順・支出先のタブの1件目）は、端まで
          if (arg !== 'sort=request') check(where, `${name}：1件目の横棒は端まで（目盛りは並べた全部の最大）`, Math.abs(bars[0].painted - bars[0].box) <= 3, bars[0]);
        }
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth }));
        check(where, `${name}：横にはみ出さない`, m.doc <= m.win, m);
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.evaluate(() => window.scrollTo(0, document.querySelector('.pj-res').getBoundingClientRect().top + scrollY - 70));
          await page.screenshot({ path: path.join(SHOTS, `projects-bars-${(arg || 'budget').replace(/[^a-z]+/g, '-')}-${width}-${scheme}.png`) });
        }
      }
      check(where, 'コンソールのエラーがない（横棒）', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- 読み込みに失敗したとき（もう一度読み込む） ---------- */
  {
    const where = 'failure';
    const { context, page } = await newPage(SIZES[0], 'light');
    const fail = r => r.abort();
    await context.route('**/data/rs/index.json', fail);
    await page.goto(BASE + '#projects');
    await page.waitForSelector('.pj-fail');
    check(where, '読み込めないときは知らせる', (await page.locator('.pj-fail[role="alert"] h1').innerText()).includes('読み込めませんでした'));
    await context.unroute('**/data/rs/index.json', fail);
    await page.locator('.pj-fail .btn').click();
    await page.waitForSelector('#v-projects .pj-over .pj-figs');
    check(where, '「もう一度読み込む」で出る', (await page.locator('.pj-list > li').count()) === 60);
    await context.close();
  }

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

  /* ---------- 部品「この区分の事業」（開発サーバーで、部品だけを出す） ---------- */
  if (DEV) {
    const items = budget.use.flatMap(u => (u.drill ? u.drill.items : [])).filter(d => d.cats && d.cats.length);
    const chosen = ['s-medical', 's-pension', 'f-gsdf'].map(id => items.find(d => d.id === id)).filter(Boolean);
    const url = `${DEV}scripts/projects-cats.html?items=${chosen.map(d => d.id).join(',')}&w=320,440,560`;
    for (const scheme of SCHEMES) {
      const where = `component/${scheme}`;
      const { context, page, errors } = await newPage({ width: 1500, height: 900 }, scheme, DEV);
      await page.goto(url);
      await page.waitForSelector('.pjc-list', { timeout: 20000 });
      await page.waitForTimeout(300);
      for (const item of chosen) {
        const want = lite.filter(p => item.cats.includes(p.c));
        const cards = page.locator(`[data-item="${item.id}"] aside`);
        check(where, `${item.id}：3つの幅`, (await cards.count()) === 3);
        for (let i = 0; i < 3; i++) {
          const card = cards.nth(i);
          const w = await card.getAttribute('data-w');
          const fit = await card.evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
          check(where, `${item.id}・幅${w}：枠に入る`, fit.sw <= fit.cw, fit);
          check(where, `${item.id}・幅${w}：事業の数`, (await card.locator('.pjc-head b').innerText()) === num(want.length));
          // 当初予算（一般会計と特別会計の合計）の大きい順。当初予算が0の事業は入らない
          const top = want.filter(p => p.b > 0).sort((a, b) => b.b - a.b || (a.id < b.id ? -1 : 1)).slice(0, 5);
          const hrefs = await card.locator('a.pjc-row').evaluateAll(as => as.map(a => a.getAttribute('href')));
          check(where, `${item.id}・幅${w}：予算（一般会計と特別会計）の大きい順に5つまで`, hrefs.join() === top.map(p => '#project/' + p.id).join(), hrefs);
          const head = await card.locator('.pjc-head small').innerText();
          check(where, `${item.id}・幅${w}：何の順かを書く`, head === `予算（一般会計と特別会計）の大きい順に${top.length}つ`, head);
          // 特別会計から払う事業には印（特別会計のみ／一部 特別会計）
          const kindOf = p => (!(p.g > 0) ? 'special' : p.g < p.b ? 'part' : 'general');
          const marks = await card.locator('a.pjc-row').evaluateAll(as => as.map(a => a.querySelector('.pj-mk')?.textContent ?? ''));
          const wantMarks = top.map(p => ({ special: '特別会計のみ', part: '一部 特別会計', general: '' })[kindOf(p)]);
          check(where, `${item.id}・幅${w}：特別会計から払う事業に印`, marks.join('|') === wantMarks.join('|'), { marks, wantMarks });
          const links = await card.locator('.pjc-links a').evaluateAll(as => as.map(a => a.getAttribute('href')));
          check(where, `${item.id}・幅${w}：区分ごとの一覧へのリンク`, links.join() === item.cats.map(c => '#projects/' + paramsArg({ c })).join(), links);
          // 一覧の下の1行：一般会計の分の合計が予算の資料とほぼ同じか合わないか（50億円か1%の大きいほうまでなら、ほぼ同じ）。
          // くわしい説明（主要経費の名前と、くらべた2つの金額）は「数え方のちがい」にたたんである（たたんだ中は textContent で読む）
          const general = want.reduce((s, p) => s + p.g, 0);
          // 予算の資料の金額は、公表の正確な金額（exact.oku）。お金の流れの画面と同じ文字で出す
          const amount = item.exact ? item.exact.oku * 1e8 : item.v * 1e12;
          const close = Math.abs(general - amount) <= Math.max(50e8, amount * 0.01);
          const line = await card.locator('.pjc-line').evaluate(el => ({ t: el.textContent, h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight) }));
          check(where, `${item.id}・幅${w}：予算の資料とのくらべを1行で`, line.t.includes(close ? 'ほぼ同じ' : '合いません') && line.h <= line.lh * 1.5, { line, close });
          const fold = await card.locator('details.pjc-fold').evaluate(el => ({ open: el.open, summary: el.querySelector('summary').textContent }));
          check(where, `${item.id}・幅${w}：くわしい説明はたたむ`, !fold.open && fold.summary.startsWith('数え方のちがい'), fold);
          const note = await card.locator('.pjc-note').evaluate(el => el.textContent);
          check(
            where,
            `${item.id}・幅${w}：主要経費の名前と、予算の資料とのくらべ（たたんだ説明）`,
            note.includes('数え方がちがう') &&
              note.includes('一般会計の分を足すと') &&
              note.includes(close ? 'ほぼ同じです' : 'とは合いません') &&
              item.cats.every(c => note.includes(`「${c}」`)) &&
              (!item.exact || note.includes(`予算の資料の ${official(item.exact.oku)} `)),
            { note, close }
          );
          // 最後に出典（行政事業レビュー見える化サイトと、加工したこと）
          const credit = await card.locator('.pjc > .pj-credit').evaluate(el => ({ t: el.textContent, href: el.querySelector('a')?.getAttribute('href') ?? '' }));
          check(where, `${item.id}・幅${w}：出典`, credit.t.includes('加工') && /^https:\/\//.test(credit.href), credit);
          const specialOnly = want.filter(p => p.b > 0 && !(p.g > 0)).length;
          const partSpecial = want.filter(p => p.b > 0 && p.g > 0 && p.g < p.b).length;
          const special = await card.locator('.pjc-special').evaluateAll(els => els.map(el => el.textContent));
          check(
            where,
            `${item.id}・幅${w}：特別会計から払う事業の数を1行で`,
            specialOnly + partSpecial === 0
              ? special.length === 0
              : special.length === 1 &&
                  (specialOnly === 0 || special[0].includes(`${num(specialOnly)}事業（当初予算 計`)) &&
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

      // 部品の中で知らせる：まだ取り込まれていない・読み込めない（もう一度読み込む）
      const { context: c2, page: p2 } = await newPage({ width: 1500, height: 900 }, scheme, DEV);
      await c2.route('**/data/rs/index.json', r => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
      await p2.goto(url);
      await p2.waitForSelector('.pj-fail.compact');
      check(where, '部品：データが無いときは小さく知らせる', (await p2.locator('.pj-fail.compact').first().innerText()).includes('まだ取り込まれていません'));
      await c2.unroute('**/data/rs/index.json');
      const abort = r => r.abort();
      await c2.route('**/data/rs/index.json', abort);
      await p2.reload();
      await p2.waitForSelector('.pj-fail.compact .btn');
      await c2.unroute('**/data/rs/index.json', abort);
      await p2.locator('.pj-fail.compact .btn').first().click();
      await p2.waitForSelector('.pjc-list');
      check(where, '部品：「もう一度読み込む」で出る', (await p2.locator('.pjc-list').count()) >= 1);
      await c2.close();

      // 読み込み中の形：色の凡例の行と、事業の行の高さ（名前が2行の行の高さ）を、届いたあとと同じにとってある。
      // 事業が5件そろい、府省の行が折り返さなければ、一覧の高さも同じ（届いても、下の内容が動かない）
      // 初めて開いた人には、読み込み中の形も届いた行も、書体が届く前に出る。部品だけのページは自分では書体を読まないので、初めて開いたときのまま（代わりの書体）でくらべる
      const { context: c3, page: p3 } = await newPage({ width: 1500, height: 900 }, scheme, DEV, 'first-visit');
      let release;
      const held = new Promise(r => (release = r));
      await c3.route('**/data/rs/index.json', async r => {
        await held;
        await r.continue();
      });
      await p3.goto(url);
      await p3.waitForSelector('.pjc-loading .pjc-sk-list');
      const shapeOf = () =>
        p3.locator('aside[data-w]').evaluateAll(cards =>
          cards.map(card => {
            const h = sel => {
              const el = card.querySelector(sel);
              return el ? el.getBoundingClientRect().height : null;
            };
            const rows = [...card.querySelectorAll('.pjc-sk-list > li, .pjc-list > li')].map(li => ({
              h: li.getBoundingClientRect().height,
              // 府省の行が1行に収まっているか
              oneMeta: (() => {
                const m = li.querySelector('.pjc-m, .pjc-sk-m');
                return !!m && m.getBoundingClientRect().height <= parseFloat(getComputedStyle(m).lineHeight) * 1.5;
              })()
            }));
            return { item: card.closest('[data-item]').getAttribute('data-item'), w: card.getAttribute('data-w'), legend: h('.pjc-sk-legend, .pjc-legend'), list: h('.pjc-sk-list, .pjc-list'), rows };
          })
        );
      const before = await shapeOf();
      release();
      await p3.waitForFunction(n => document.querySelectorAll('.pjc-list').length === n, before.length, { timeout: 20000 });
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

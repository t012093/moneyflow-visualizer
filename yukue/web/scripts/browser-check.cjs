/**
 * ビルドした画面を、実際のブラウザーで確かめる（Playwright）。
 *
 * 使い方：
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   npm run browser-check
 *
 * Playwright はこのパッケージの依存には入れていない。別に用意する
 * （npm install --no-save playwright && npx playwright install chromium。ほかの場所にあるなら NODE_PATH で指す）。
 * 環境変数： YUKUE_URL（既定 http://127.0.0.1:4173/）、YUKUE_SHOTS（スクリーンショットの保存先。無ければ撮らない）
 *
 * 見るところ：1440px と 390px、ライトとダークで、
 *   ・コンソールのエラーがない（外へのリクエストはすべて止める。止めたことで出るエラーは別に数える）
 *   ・どの画面でも（事業と支出先・さがす・事業1件・支出先1つも）、ページが横にはみ出さない。ページの題
 *   ・ホーム：最初の画面に、ひとことと、さがす欄と、お金の帯（文より先に形と数）／動きのまとめ3件（見出しは、まとめの日で）／締切と予定／
 *     お金の帯の金額と長さ（公表の正確な金額から。お金の流れの画面と同じ文字）／
 *     事業と支出先の数（収集の記録の held から。数MBの事業のファイルは読まない）／受付中の補助金の数（受付前のものがあれば、その数。
 *     320〜390px でも「（受付前はN件）」を途中で折らない）／データの新しさ（収集の記録ごと）／数ごとの出典のリンク
 *   ・ヘッダー：事業と支出先へのリンク、「いまここ」の印、「/」のキー、広い幅の入力欄と狭い幅の虫めがね（自分の欄がある画面は虫めがねだけ）。
 *     320〜1920px・ライトとダーク・「AIに聞く」の開け閉め・変化の数（0・9・99+）で、ヘッダーが重ならない。電話の幅では、押せる範囲が 44px 四方で重ならない。
 *     文字のナビが出る幅（920〜1920px）では、ウォッチの数字を画面のふだんの道すじで「99+」にして（その日のデータにかかわらず）、
 *     どの項目が太字でも、ナビと右側のあいだに、すき間のほか 16px 以上の余裕がある（ヘッダーの余裕）
 *   ・画面が壊れたときの表示（ほかの画面へ移れる）、キーボードで進んだ欄が下のタブにも上のヘッダーにも隠れない
 *   ・このサイトについて：国や府省の公式のサイトではないこと、情報源の数と記録（ホームと同じ文）、出典と利用の条件（府省などのサイトごとの条件のページは、
 *     たたんだ中に、見出しの数だけ。加工していること）、たたんだ長い文、節へのリンク（#about/<節>。たたんだ本文を開く）、
 *     ファイルの名前・応答の番号・英語の略語を見せない。読めなかったデータは、ふつうの名前で
 *   ・さがす：「もっと見る」のあとで1件を開き、「戻る」で戻ると、広げた行と位置のまま
 *   ・流れ図：2段の内訳（分野と内訳）に進める／説明の欄の順と出典のリンク／事業の一覧（主要経費のある内訳だけ）／えらんだ項目とアドレス・戻る／単位と表の切り替え／強調
 *   ・「例でためす」で、あなたに合う制度の一覧が変わる
 *   ・申請の準備の4つの段階が進む
 *   ・チャットが質問の例に答え、画面を動かす
 *   ・政策の動き（キーワード、すべての発表、もっと見る、締切、正式な名前、リンク、資料と資料のポイント）と、Jグランツの一覧。
 *     段階はデータにあるときだけ（段階の無い制度の発表には札も並びも出さない。閣議で決めた制度の案件は、決める前の段階を言わない。
 *     閣議で配っただけの資料は、段階も「決定」も言わない）
 *   ・ウォッチ：はじめの一歩（候補の案件・待ち受けの例）→ 案件を足して中身を開く → 待ち受けを保存する
 *     → 制度をさがすで締切をウォッチする → 変化の数がナビ・ホーム・ウォッチでそろう → 「確認しました」で0件
 *     → 読み込み直しても残る → マイページで、すべて消す。案件のファイル（matters.json）が無いときも
 *   ・ウォッチは、ほかの幅（320・600・760・919・920・1100・1125・1150・1180・1240px）でも、はみ出さず、ヘッダーが重ならず、ナビのことばが途中で折れない
 *   ・段階・公募の状態・AIの札は、どの画面も同じ形とことば：ウォッチの段階の線（着いた段階・進めている段階・いまの段階のことば・その段階に着いた日）、
 *     行の大きさの段階の印（ことばの札と段階の数だけの点）、政策の動きの開いた中の段階の線、段階の無い発表（段階の線も「次の節目」も出さない）、
 *     AIの札（AIが書いた題のすぐあと。ひとつだけの札は札の説明へのリンク）。320・360・390px の段階の線は、どの句も列に3px以上の余りを持って入る
 *   ・ウォッチの締切（時計を動かして。締切より前に済ませる手順の期限のある制度のデータから、期限の前日・当日・翌日、締切の当日・翌日）：
 *     期限の前は、期限まであと何日かを大きく、何がいつまでかの札と締切。期限を過ぎたら「あと何日」と言わず、受付中の札のあとに並べ、
 *     制度のカードと同じ注意の文。前回からの変化・ホームの行・チャットの答え・待ち受けに合った行も、同じ日とことば。札の題から制度のカードを開く
 *   ・保存できないとき（保存を止める設定・空きがない）：設定・ウォッチ・申請の準備のところでそう言い、「保存しました」と言わない。
 *     押したウォッチのボタン（政策の動き）は「ウォッチ中（このタブだけ）」、お金の流れの待ち受けは「（このタブだけ）」、チャットの答えは
 *     保存できなかったと言う（もう一度頼んだとき：すでにウォッチしている・近い条件で待ち受けている、も）。どれも、すぐあとに1行と「ファイルに保存」。
 *     同じ並びの2つのボタンを押しても、1行は1つ。「（このタブだけ）」は、項目を開き直しても、画面を離れてもどっても同じ。
 *     左下の印「保存できていません」から、何が残っていないかと「ファイルに保存」（開くとフォーカスは中へ。キーボードでも）。Esc で閉じる。
 *     キーボードで進んだ先が、印に隠れない
 *   ・同じブラウザーのタブ：書きかえはほかのタブにも出る。知らせが届いていないタブで押すと、保存されている中身が見ていたものとちがえば、
 *     まず画面をそれにして、押した操作はしない（それを見てから押すと書く）。しなかったときは、押したところに1行
 *     （「ほかのタブで内容が変わったので…」。「保存しました」とは言わない。その場所に1行がない操作は、画面の左下に）。
 *     打った文字・貼りつけた文は落とさない（保存されている記録に、その欄だけ重ねる）。ひな形の下書きは、全部の欄を1回で書く。
 *     「すべて消す」はほかのタブに届き、知らせが届いていないタブで
 *     えらんである立場・「ウォッチ中」・答えの書き足しを押しても、何も書き戻さない。サーバーなしでは、AIに送る切りかえを出さず、その名前も言わない
 *   ・日付の関数で扱えない日時（とても遠い年）：保存されていても画面は出る。そのファイルは、どこが読めないかを言って断る
 *   ・画面全体が出せないとき：サイトの名前と1文（320px でも名前）、読み込み直す・保存した設定を使わずに始める（消す前にファイルに保存。
 *     「やめる」でフォーカスを戻す）。起動のときに止まったときも
 * 測るのは、サイトの書体が入った状態（scripts/lib/faces.cjs）。代わりの書体（書体のスタイルシートを空で答える）でも、
 * 320px と 1440px で、どの画面もはみ出しとヘッダーの重なりをもう一度見回す。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { dayGuard } = require('./day-guard.cjs');
const faces = require('./lib/faces.cjs');
const cases = require('./lib/cases.cjs');
/** 日付の書き方の決まり（docs/dates.md）を、このスクリプトの側で別に書いたもの */
const forms = require('./date-forms.cjs');
const { SITE_NAME, SITE_TITLE } = require('./lib/site.cjs');

const BASE = process.env.YUKUE_URL || 'http://127.0.0.1:4173/';
const SHOTS = process.env.YUKUE_SHOTS || '';
/**
 * Chromium に足す起動の引数（空白で区切る）。GitHub の CI の Chromium は、字の位置を整数の px にそろえて描く（手元の既定は、そろえない）。
 * CI と同じ描き方で見るには YUKUE_CHROMIUM_ARGS=--font-render-hinting=full（字の幅に左右される確かめが、CI でだけ落ちるのを手元で見られる）
 */
const CHROMIUM_ARGS = (process.env.YUKUE_CHROMIUM_ARGS || '').split(/\s+/).filter(Boolean);
const VIEWS = ['home', 'flow', 'projects', 'search', 'updates', 'find', 'watch', 'me', 'apply', 'connect', 'about'];
/** ページの題（lib/nav.ts の docTitle と同じ形） */
const SITE = SITE_TITLE;
const VIEW_TITLES = {
  home: SITE,
  flow: 'お金の流れ ・ ' + SITE,
  projects: '事業と支出先 ・ ' + SITE,
  search: 'さがす ・ ' + SITE,
  updates: '政策の動き ・ ' + SITE,
  find: '制度をさがす ・ ' + SITE,
  watch: 'ウォッチ ・ ' + SITE,
  me: 'マイページ ・ ' + SITE,
  apply: '申請の準備 ・ ' + SITE,
  connect: 'AIとつなぐ ・ ' + SITE,
  about: 'このサイトについて ・ ' + SITE
};
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 }
];
const SCHEMES = ['light', 'dark'];

const failures = [];
let checks = 0;
function check(where, label, ok, detail) {
  checks++;
  if (!ok) {
    failures.push(`[${where}] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
    console.log(`  NG  ${label}`, detail !== undefined ? detail : '');
  }
}

/**
 * データが足りずに見られなかった確かめ（たとえば、データの日に締切の先にあるものが1件もない）。黙って飛ばさず、その場で言い、
 * まとめにも並べる（失敗には数えない。見られた確かめの数が減ったことが、出力から分かるように）
 */
const skipped = [];
function skip(where, label, why) {
  skipped.push(`[${where}] ${label}（${why}）`);
  console.log(`  見ない  ${label}（${why}）`);
}

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
/**
 * 確かめの「いま」（ミリ秒）：集めたデータのいちばん新しい日時（政策の動き・補助金・収集の記録・まとめ・案件）の1分あと。
 * 日本時間の23時をすぎるときは、次の日の9時（ひとつの文脈を使うあいだに、日付が変わらないように）。
 * どのブラウザーの文脈の時計もここから始め（run の browser.newContext）、このスクリプトの「きょう」もこの日にする。
 * 締切がまだ先にあることを前提にする確かめ（締切をウォッチ・「あとN日」・受付中の補助金・申請の準備など）が、
 * データの古さ（実際の日付）で結果を変えないように（データが数週間古くなっても、同じ確かめを同じように行う）
 */
function pinOf(data) {
  const stamps = [data.updates.generatedAt, data.jgrants.generatedAt, data.run && data.run.finishedAt, data.datasets && data.datasets.finishedAt, data.briefing && data.briefing.generatedAt, data.matters && data.matters.generatedAt]
    .map(s => Date.parse(s || ''))
    .filter(Number.isFinite);
  if (!stamps.length) return null;
  const at = Math.max(...stamps) + 60 * 1000;
  if (new Date(at + 9 * HOUR_MS).getUTCHours() < 23) return at;
  const dayStart = Math.floor((at + 9 * HOUR_MS) / DAY_MS) * DAY_MS - 9 * HOUR_MS;
  return dayStart + DAY_MS + 9 * HOUR_MS;
}

/**
 * 読み上げの欄（role="status"・role="alert"・aria-live の要素。見えない「お知らせ」の欄 #ykSay も）の文が変わるたびに、ここから控える
 * （0件のまま打ち続けても、打つたびに同じ文を読み上げつづけないか。0件になったことを1回だけ言うか）。
 * 見張りは文書ごとに1つで、呼ぶたびに控えを空にする。1回の書きかえで記録が2つ（消す・入れる）来ても、同じ欄の同じ文は1つに数える
 * （#ykSay は、同じ文を続けて読むとき、終わりの見えない空白を付けたり外したりするので、続けて2回読めば2つに数える）
 */
const LIVE = '[role="status"], [role="alert"], [role="log"], [aria-live]';
const spyLive = page =>
  page.evaluate(LIVE => {
    window.__live = [];
    if (window.__liveSpy) return;
    window.__liveSpy = true;
    new MutationObserver(records => {
      for (const r of records) {
        const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        const host = el && el.closest(LIVE);
        const raw = host ? host.textContent : '';
        const last = window.__live[window.__live.length - 1];
        if (raw.trim() && !(last && last.host === host && last.raw === raw)) window.__live.push({ host, raw });
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, LIVE);
/** 控えた文（どの欄か：id か class と、文） */
const liveLog = page => page.evaluate(() => window.__live.map(x => ({ at: x.host.id || String(x.host.className), text: x.raw.trim() })));
/** 打つ手が止まってから読み上げるもの（0.9秒あと）を、時計を進めて出し切る（実際の時間は待たない。時計は run の browser.newContext が入れたもの） */
const settleSay = page => page.clock.runFor(2000);

/**
 * 政策の動きの絞り込みの欄（種類・分野の札、ことばの欄、「すべての発表を表示」）は、絞り込みのボタン #upF で開く（views/UpdatesView.tsx）。
 * 閉じていれば開く（開いたかどうかは、その画面にいるあいだ覚えている。読み直す・ほかの画面から来ると、閉じた形から）
 */
async function upOpen(page) {
  const b = page.locator('#upF');
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
}
/** 政策の動きの、ことばの欄に入れる（絞り込みの欄を開いてから） */
async function upFill(page, text) {
  await upOpen(page);
  await page.fill('#upQ', text);
}

/**
 * 「受付中の補助金」として並べ、数えるもの（画面の lib/jgrants.ts の isListedGrant、AIのサーバーの jgrantIsCall・jgrantNotClosed と同じ）：
 * 新しく申し込む公募（採択のあとの手続き・練習用の窓口の印 procedure が無い）で、締切を過ぎていないもの（受付前のものも入る）
 */
const listedGrants = (data, today) => data.jgrants.items.filter(g => !g.procedure && (!g.end || g.end >= today));

/** 画面と同じ決まり：その分野の、直近14日で重要度の高い動き（同じなら新しい順）。足りなければ前のものを足す */
function pickByTheme(items, theme, count, today, days = 14) {
  const pool = items.filter(u => !u.noise && u.theme === theme);
  const byWeight = (a, b) => b.importance - a.importance || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const age = u => Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(u.date + 'T00:00:00Z')) / 86400000);
  const recent = pool.filter(u => age(u) <= days).sort(byWeight);
  if (recent.length >= count) return recent.slice(0, count);
  return [...recent, ...pool.filter(u => age(u) > days).sort(byWeight)].slice(0, count);
}

/**
 * 審議が止まったことを表すことば（撤回・否決・審議未了・廃案・本院議了・参議院議了・議決不要。収集システムと画面と同じ：docs/derive.md）。
 * 国会が閉じているあいだの「閉会中審査」は、止まったことを表すことばではないので入れない
 */
const STOPPED = /撤回|未了|否決|廃案|本院議了|参議院議了|議決不要/;
/**
 * docs/derive.md の決まりで、案件が審議の止まった案件なら { label：状態のことば, idx：止まったことを記録した出来事の番号 }。動いていれば null。
 * 止まった印（stop：国会の審議状況のことば「本院議了」）があれば、それ。印の無い前のファイルでは、いちばん新しい出来事の文の中のことば
 */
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
/** 画面と同じ決まり：動いている（最後の段階の前で、審議が止まっていない）案件か */
const isMovingMatter = m => m.cur < m.steps.length - 1 && !stopOf(m);

/**
 * matters.json の、はじめの一歩に出す候補（top の付いた、動いている案件）。次の節目の記録（next）があるものを先に、ないものをそのあとに
 * （それぞれの中はファイルの順。画面の views/WatchView.tsx の suggestOrder）。all が無ければ、はじめに並ぶ6件まで
 */
function fileTopIds(file, all) {
  const top = file.items.filter(m => m.top && isMovingMatter(m));
  const order = [...top.filter(m => !!m.next), ...top.filter(m => !m.next)].map(m => m.id);
  return all ? order : order.slice(0, 6);
}

/**
 * matters.json が無いときの候補：段階の付いた議案と、人が書いた動きのうち、
 * 中身が決まっていく途中（公布の前）で、重要度が70以上のもの。新しい順に6件まで
 */
function derivedTopIds(items) {
  const isBill = u => u.sourceId === 'shugiin' || u.id.startsWith('gian:');
  const out = [];
  for (const u of items) {
    if (!u || u.noise || !u.stage || !u.stage.steps || !u.stage.steps.length) continue;
    const curated = u.sourceId === 'curated' || u.enriched === 'curated';
    if (!isBill(u) && !(curated && u.type !== 'news')) continue;
    const steps = u.stage.steps;
    const cur = Math.min(steps.length - 1, Math.max(0, Math.round(u.stage.index)));
    const label = (u.stage.label || '').trim();
    const first = (/^.+?。/.exec(u.summary || '') || [u.summary || ''])[0];
    const text = isBill(u) && label ? label : first.trim() || u.title;
    const moving = cur < steps.length - 1 && !STOPPED.test(text);
    const pub = steps.indexOf('公布');
    if (moving && (pub < 0 || cur < pub) && u.importance >= 70 && !STOPPED.test(label)) out.push(u);
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1));
  return out.slice(0, 6).map(u => u.id);
}

const sameSet = (a, b) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
const daysUntil = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);

const jst = iso => {
  const d = new Date(Date.parse(iso) + 9 * 3600 * 1000);
  const ymd = d.toISOString().slice(0, 10);
  return { ymd, date: ymd.replace(/-/g, '.'), dow: '日月火水木金土'[d.getUTCDay()], time: d.toISOString().slice(11, 16) };
};
const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
/** 公表の金額（億円）を、画面の決まりどおりに書いたもの（1兆円からは兆円の小数1桁）。lib/budgetAmounts.real.test.ts と同じ書き方 */
const officialText = oku => {
  const r = Math.round(oku);
  return r >= 1e4 ? `${(Math.round(r / 1000) / 10).toFixed(1)}兆円` : `${r.toLocaleString('ja-JP')}億円`;
};
/** 項目の公表の金額（億円）。無ければ v（兆円）から */
const okuOfItem = x => (x.exact ? x.exact.oku : x.v * 1e4);
/** 収集の記録にある、行政事業レビューの取り込んだ数（held。無い古い記録は、取れた数を事業の数に） */
const heldOf = datasets => {
  const rs = datasets && datasets.sources.find(s => s.id === 'rs');
  if (!rs) return null;
  if (rs.held) return { projects: rs.held.projects ?? null, payees: rs.held.payees ?? null };
  return rs.ok ? { projects: rs.fetched, payees: null } : null;
};
/**
 * 収集の記録ごとの「いつまでに集めたか」の書き方（ホームの「データの新しさ」と「このサイトについて」の直近の収集。lib/about.ts の groupAsOf と同じ決まり）。
 * 取れた情報源（取れた日時は確認した日時）と、手で取り込む情報源（最後に取り込んだ日時）の、いちばん古いもの。1つの記録に、取り込んだ日のちがう
 * 情報源があっても、新しいほうの日で記録の全体を新しく見せない。どれからも取れていなければ、最後に取れた日時の、いちばん新しいもの。「12月3日（木）5:33（きょう）」
 */
const groupAt = (sources, today) => {
  const valid = v => !!v && Number.isFinite(Date.parse(v));
  const read = sources
    .filter(s => s.ok || s.refresh === 'manual')
    .map(s => (s.refresh === 'manual' ? s.lastOk || (s.ok ? s.checkedAt : null) : s.checkedAt || s.lastOk))
    .filter(valid);
  const pick = read.length ? read.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a)) : sources.map(s => s.lastOk).filter(valid).reduce((a, b) => (a && Date.parse(a) >= Date.parse(b) ? a : b), null);
  return pick ? agoAt(pick, today) : null;
};
/** 集めた日時の書き方（lib/dates.ts の collectedText と同じ決まり。docs/dates.md）。「12月3日（木）5:33（きょう）」 */
const agoAt = (iso, today) => forms.collectedText(iso, today);
/**
 * 書体がそろうのを待つ。共通の準備（scripts/lib/faces.cjs）の settle を呼ぶ：サイトの書体の文脈では、書体は文書のはじめから入り、
 * 測る呼び出しも自分でそろえる。ここでは、それを先に済ませる。書体を配らないビルドや、ほかの状態の文脈では、すぐ戻る
 * （書体の CSS が入るのを時間の上限まで待つことはしない）。準備（faces.prepare）のあとで使う
 */
let settleFaces = null;
async function fontsSettled(page) {
  await settleFaces(page);
}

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

/**
 * ヘッダーの押せるところ（ロゴと右側のアイコン）の、押せる範囲（::after で広げた分を足した四角）。
 * 文字のナビがない幅（920px 未満）では、どれも 44px 四方以上で、隣どうしが重ならないこと
 */
async function headerHitAreas(page) {
  return page.evaluate(() => {
    const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const px = v => Math.min(0, parseFloat(v) || 0);
    const els = [...document.querySelectorAll('.hdr .brand, .hdr .hdr-act > a, .hdr .hdr-act > button.hdr-sx-to')].filter(vis);
    const areas = els.map(el => {
      const r = el.getBoundingClientRect();
      const a = getComputedStyle(el, '::after');
      const on = a.content && a.content !== 'none' && a.position === 'absolute';
      const box = on ? { l: r.left + px(a.left), r: r.right - px(a.right), t: r.top + px(a.top), b: r.bottom - px(a.bottom) } : { l: r.left, r: r.right, t: r.top, b: r.bottom };
      return { name: (el.getAttribute('aria-label') || el.className).slice(0, 14), ...Object.fromEntries(Object.entries(box).map(([k, v]) => [k, Math.round(v * 10) / 10])) };
    });
    const bad = [];
    for (const a of areas) {
      if (a.r - a.l < 43.5 || a.b - a.t < 43.5) bad.push(`小さい：${a.name} ${Math.round(a.r - a.l)}×${Math.round(a.b - a.t)}`);
      if (a.l < -0.5 || a.r > innerWidth + 0.5) bad.push(`画面の外：${a.name}`);
    }
    for (let i = 0; i < areas.length; i++)
      for (let j = i + 1; j < areas.length; j++) {
        const a = areas[i];
        const b = areas[j];
        if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) bad.push(`重なり：${a.name}／${b.name}`);
      }
    return { n: areas.length, bad };
  });
}

/**
 * 色を測る（page.evaluate に渡す）。sels：名前 → セレクター。見えている要素ごとに、塗り（SVG は fill）・枠・外の線（outline）・影（box-shadow。
 * 内側の輪やカードの上の線も）の色と、うしろの色（祖先の背景を、不透明なものまで重ねた色）との差（WCAG のコントラスト比）を返す。
 * vars：分野の色の CSS の変数の名前（データの budget.themes の c）。field：それを、いまの配色で rgb にしたもの。
 * hued：そのうち、色味のあるもの（灰色の「その他」「予算全体・税」は、ほかの所でも使う中立の色なので除く。分野のほかの意味に、
 * 色味のある分野の色を使っていないかを見る）。要素ごとの nearFill・nearShadow：塗り・影の色と、いちばん近い hued の色との差（CIEDE2000。
 * 0 は同じ色、10 より小さいと、ならべたときに同じ色の仲間に見える）。hued が無い・その色が無いときは null
 */
function paintOf({ sels, vars }) {
  const parse = c => {
    const m = /rgba?\(([^)]+)\)/.exec(c || '');
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]];
  };
  const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = c => {
    const f = v => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => {
    const x = lum(a);
    const y = lum(b);
    return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100;
  };
  const rgb = c => (c ? `rgb(${c.slice(0, 3).map(Math.round).join(', ')})` : null);
  const behind = el => {
    const layers = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 1) break;
      }
    }
    let bg = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    return bg;
  };
  const shown = e => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const name = e => `${e.tagName.toLowerCase()}${String(e.getAttribute('class') || '').split(/\s+/).filter(Boolean).map(c => '.' + c).join('')}`;
  const probe = document.createElement('i');
  document.body.appendChild(probe);
  const field = vars.map(k => {
    probe.style.background = `var(${k})`;
    return getComputedStyle(probe).backgroundColor;
  });
  probe.remove();
  // 色味：いちばん強い成分と弱い成分の差が 40 より小さいものは灰色
  const hued = field.filter(c => {
    const p = parse(c);
    return !!p && Math.max(p[0], p[1], p[2]) - Math.min(p[0], p[1], p[2]) >= 40;
  });
  // 色の差（CIEDE2000）。sRGB → XYZ（D65）→ Lab
  const lab = c => {
    const f = v => ((v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    const [r, g, b] = [f(c[0]), f(c[1]), f(c[2])];
    const t = v => (v > 216 / 24389 ? Math.cbrt(v) : (24389 / 27 * v + 16) / 116);
    const x = t((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = t(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = t((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const de00 = (c1, c2) => {
    const [L1, a1, b1] = lab(c1);
    const [L2, a2, b2] = lab(c2);
    const rad = Math.PI / 180;
    const cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
    const g = 0.5 * (1 - Math.sqrt(cb ** 7 / (cb ** 7 + 25 ** 7)));
    const [p1, p2] = [(1 + g) * a1, (1 + g) * a2];
    const [C1, C2] = [Math.hypot(p1, b1), Math.hypot(p2, b2)];
    const hOf = (b, a) => (Math.atan2(b, a) / rad + 360) % 360;
    const [h1, h2] = [hOf(b1, p1), hOf(b2, p2)];
    let dh = C1 * C2 === 0 ? 0 : h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
    const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad);
    const Lm = (L1 + L2) / 2;
    const Cm = (C1 + C2) / 2;
    const hm = C1 * C2 === 0 ? h1 + h2 : Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
    const T = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
    const sL = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2);
    const sC = 1 + 0.045 * Cm;
    const sH = 1 + 0.015 * Cm * T;
    const rT = -Math.sin(2 * 30 * Math.exp(-(((hm - 275) / 25) ** 2)) * rad) * 2 * Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7));
    const [l, c, h] = [(L2 - L1) / sL, (C2 - C1) / sC, dH / sH];
    return Math.sqrt(l * l + c * c + h * h + rT * c * h);
  };
  const huedRgb = hued.map(parse);
  const nearField = c => (c && huedRgb.length ? Math.round(Math.min(...huedRgb.map(f => de00(c, f))) * 10) / 10 : null);
  const groups = {};
  for (const [g, sel] of Object.entries(sels)) {
    groups[g] = [...document.querySelectorAll(sel)].filter(shown).map(e => {
      const cs = getComputedStyle(e);
      const svg = e instanceof SVGElement;
      const back = behind(svg ? e.ownerSVGElement.parentElement : e.parentElement);
      const fill = parse(svg ? cs.fill : cs.backgroundColor);
      if (fill && svg) fill[3] *= parseFloat(cs.fillOpacity) * parseFloat(cs.opacity);
      const bw = parseFloat(cs.borderTopWidth) || 0;
      const bc = parse(cs.borderTopColor);
      const ow = cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) || 0;
      const oc = parse(cs.outlineColor);
      const sh = cs.boxShadow && cs.boxShadow !== 'none' ? parse(cs.boxShadow) : null;
      const vs = c => (c && c[3] > 0 ? ratio(over(c, back), back) : 1);
      return {
        el: name(e),
        fill: fill && fill[3] > 0 ? rgb(fill) : null,
        fillRatio: vs(fill),
        nearFill: fill && fill[3] > 0 ? nearField(fill) : null,
        border: bw,
        borderRatio: bw > 0 ? vs(bc) : 1,
        outline: ow,
        outlineRatio: ow > 0 ? vs(oc) : 1,
        shadow: sh && sh[3] > 0 ? rgb(sh) : null,
        shadowRatio: vs(sh),
        nearShadow: sh && sh[3] > 0 ? nearField(sh) : null,
        fca: cs.forcedColorAdjust,
        underline: /underline/.test(cs.textDecorationLine),
        back: rgb(back)
      };
    });
  }
  return { field, hued, groups };
}

/**
 * 指で押す範囲（page.evaluate に渡す）。sel の要素ごとに、押せる範囲（枠の箱と、position:absolute の ::after の箱を合わせたもの）を測り、
 * 1つずつ画面のまん中に出して、その範囲の上の端・下の端（1px 内側）と、要素のまん中を押したとき、その要素に届くかを見る（はみ出しが切られて
 * いる・ほかのものが上にかぶさるときは届かない）。高さか幅が 44px に足りないもの、届かない所、ほかの押せるもの（a・button・input など）の範囲と重なるものを返す
 */
function hitAreasOf(sel) {
  const ANY = 'a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"]';
  const vis = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert],[aria-hidden="true"]');
  // 押せる範囲（文書の座標）
  const areaOf = el => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const a = getComputedStyle(el, '::after');
    const box = { l: r.left, r: r.right, t: r.top, b: r.bottom };
    if (a.content && a.content !== 'none' && a.position === 'absolute') {
      const pl = r.left + parseFloat(cs.borderLeftWidth);
      const pr = r.right - parseFloat(cs.borderRightWidth);
      const pt = r.top + parseFloat(cs.borderTopWidth);
      const pb = r.bottom - parseFloat(cs.borderBottomWidth);
      box.l = Math.min(box.l, pl + parseFloat(a.left));
      box.r = Math.max(box.r, pr - parseFloat(a.right));
      box.t = Math.min(box.t, pt + parseFloat(a.top));
      box.b = Math.max(box.b, pb - parseFloat(a.bottom));
    }
    return { l: box.l + scrollX, r: box.r + scrollX, t: box.t + scrollY, b: box.b + scrollY };
  };
  const nameOf = el => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 16);
  const els = [...document.querySelectorAll(sel)].filter(vis).filter(el => !el.disabled);
  // ほかの押せるもの：本文の中だけ（固定のヘッダー・下のタブは、文書の座標が読み進めた位置で変わるので、比べない）
  const others = [...document.querySelectorAll('#main :is(' + ANY + ')')].filter(vis).filter(el => !els.includes(el) && !els.some(e => e.contains(el) || el.contains(e)));
  const areas = new Map([...els, ...others].map(el => [el, areaOf(el)]));
  const bad = [];
  let minH = Infinity;
  for (const el of els) {
    const a = areas.get(el);
    const h = Math.round((a.b - a.t) * 10) / 10;
    const w = Math.round((a.r - a.l) * 10) / 10;
    minH = Math.min(minH, h);
    if (h < 43.5) bad.push(`低い：${nameOf(el)} ${h}px`);
    if (w < 43.5) bad.push(`狭い：${nameOf(el)} ${w}px`);
    for (const [o, b] of areas) {
      if (o === el || (els.includes(o) && els.indexOf(o) < els.indexOf(el))) continue;
      if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) bad.push(`重なり：${nameOf(el)}／${nameOf(o)}`);
    }
  }
  // 押して届くか（1つずつ画面のまん中に出して）
  const own = (hit, el) => !!hit && (hit === el || el.contains(hit));
  for (const el of els) {
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const a = areaOf(el);
    const r = el.getBoundingClientRect();
    const x = (r.left + r.right) / 2;
    const pts = [
      ['上の端', a.t - scrollY + 1],
      ['まん中', (r.top + r.bottom) / 2],
      ['下の端', a.b - scrollY - 1]
    ];
    for (const [k, y] of pts) if (!own(document.elementFromPoint(x, y), el)) bad.push(`届かない（${k}）：${nameOf(el)}`);
  }
  return { n: els.length, minH: els.length ? minH : null, bad: [...new Set(bad)] };
}
/** 「このサイトについて」とホームで、見せる文に出さないことば（ふつうのことばがあるもの）と、ファイルの名前・応答の番号 */
const JARGON = /RSS|ＲＳＳ|API|CSV|IPアドレス|HTTP|\.json|応答が \d{3}/;

async function getJson(file) {
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

async function run() {
  const data = {
    budget: await getJson('budget/current.json'),
    updates: await getJson('updates/latest.json'),
    programs: await getJson('programs/curated.json'),
    briefing: await getJson('briefing.json').catch(() => null),
    jgrants: await getJson('programs/jgrants.json').catch(() => ({ items: [] })),
    run: await getJson('runs/latest.json').catch(() => null),
    datasets: await getJson('runs/datasets.json').catch(() => null),
    matters: await getJson('matters.json').catch(() => null),
    rs: await getJson('rs/index.json').catch(() => null),
    payees: await getJson('rs/payees.json').catch(() => null)
  };
  /** 1件の事業と、1つの支出先（どの設定でも開いて、はみ出さないかと題を見る） */
  const deepViews = [];
  if (data.rs && data.rs.projects.length) deepViews.push({ view: 'project', id: data.rs.projects[0].id, name: data.rs.projects[0].n, kind: '事業' });
  if (data.payees && data.payees.items.length) deepViews.push({ view: 'payee', id: data.payees.items[0].id, name: data.payees.items[0].n, kind: '支出先' });
  // 確かめの「いま」は、データの日（pinOf）。日時の書かれていないデータだけのときは、始めたときの時計から（そう言う）。
  // どちらでも、どの文脈にも画面の時計を入れる（時計を進めて数える確かめを、データにかかわらず見る。pinned は、いつも入っている）
  const stamped = pinOf(data);
  const pinned = stamped ?? Date.now();
  const NOW_MS = pinned;
  const today = jst(new Date(NOW_MS).toISOString()).ymd;
  const visible = data.updates.items.filter(u => !u.noise);
  const noise = data.updates.items.length - visible.length;
  console.log(
    `data: updates ${data.updates.items.length}（noise ${noise}）, jgrants ${data.jgrants.items.length}, sources ${data.run ? data.run.sources.length : '-'}, today(JST) ${today}`
  );
  if (stamped != null) console.log(`画面の時計は、データの日時に合わせます：${new Date(NOW_MS).toISOString()}（日本時間 ${today}。実際の日付は ${todayJst()}）`);
  else console.log(`！！ データに日時が無いので、画面の時計は、始めたときの時計から進めます：${new Date(NOW_MS).toISOString()}（締切に頼る確かめは、実際の日付で決まります）`);

  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  if (CHROMIUM_ARGS.length) console.log(`Chromium に足した引数：${CHROMIUM_ARGS.join(' ')}`);
  // どの文脈も、サイトの書体が入った状態で測る（ここで1回だけ準備する。えらんだブロックだけ faces で別の状態にする）。
  // 時計の準備より先に置く（書体の init script が、時計を差しかえる前の本物のコマを覚える）
  const F = await faces.prepare(browser, { bases: [BASE], check, skip });
  settleFaces = F.settle;
  // どの文脈も、時計を NOW_MS から始める（時間は、そこから実際の速さで進む）。自分で時計を動かす確かめは、その中で setFixedTime・install を呼ぶ
  if (pinned != null) {
    const plainContext = browser.newContext.bind(browser);
    browser.newContext = async (...args) => {
      const c = await plainContext(...args);
      await c.clock.install({ time: NOW_MS });
      return c;
    };
  }
  const summary = [];

  for (const size of SIZES) {
    for (const scheme of SCHEMES) {
      const where = `${size.name}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        colorScheme: scheme,
        deviceScaleFactor: 1,
        locale: 'ja-JP',
        permissions: ['clipboard-read', 'clipboard-write']
      });
      const blocked = new Set();
      await context.route('**/*', route => {
        const url = route.request().url();
        if (url.startsWith(BASE)) return route.continue();
        blocked.add(url);
        return route.abort();
      });
      // 作った場合で確かめるあいだは、そのページになる（caseOf）。ほかのときは、この文脈のページ
      let page = await context.newPage();
      const mainPage = page;
      const errors = [];
      const blockedErrors = [];
      const listen = p => {
        p.on('console', m => {
          if (m.type() !== 'error' && m.type() !== 'warning') return;
          const url = m.location().url || '';
          if (m.type() === 'error' && blocked.has(url)) blockedErrors.push(url);
          else errors.push(`${m.type()}: ${m.text()} ${url}`);
        });
        p.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      };
      listen(page);

      const shot = async name => {
        if (!SHOTS) return;
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `${name}-${size.name}-${scheme}.png`), fullPage: true });
      };
      const go = async view => {
        await page.evaluate(v => {
          window.location.hash = v;
        }, view);
        await page.waitForSelector(`section.view[data-view="${view}"]`);
        await page.waitForTimeout(120);
      };
      /** ページ全体が横にはみ出していないか */
      const noOverflow = async label => {
        const m = await page.evaluate(() => ({
          doc: document.documentElement.scrollWidth,
          body: document.body.scrollWidth,
          win: window.innerWidth
        }));
        check(where, `横にはみ出さない：${label}`, m.doc <= m.win && m.body <= m.win, m);
      };
      const text = sel => page.locator(sel).first().innerText();
      const count = sel => page.locator(sel).count();
      const hashNow = () => page.evaluate(() => location.hash);
      /** 政策の動きの開いた中の段階の線を「検討 → 意見募集 → 【閣議決定】 → 開始」の形に（【】は、いまの段階：aria-current） */
      const lifeLine = async card => {
        // 段階の線が出なければ、空の文字（それを読む確かめが失敗する。ここで止まらない）
        if (!(await page.waitForSelector(`${card} .up-life > li`, { timeout: 8000 }).then(() => true).catch(() => false))) return '';
        return page.locator(`${card} .up-life > li`).evaluateAll(ls => ls.map(li => (li.getAttribute('aria-current') === 'step' ? `【${li.querySelector('.tk-l').textContent}】` : li.querySelector('.tk-l').textContent)).join(' → '));
      };
      /**
       * 政策の動きの行を開く。もう開いている行は押さない（押すと閉じて、中身を読む確かめが待ったまま止まる）。
       * データから項目をえらぶ確かめは、同じ項目を続けてえらぶことがある：成立して題が法律の名前になり、閣議のページへのリンクも持つ法案は、
       * 「#:~:text= の付いたリンク」と「正式な名前」のどちらでも最初の項目になる（2026-12-11 のデータで起きた）
       */
      const openUp = async id => {
        const head = page.locator(`[id="up-${id}"] .up-h`);
        if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
      };
      const isOverlay = size.width < 1180;
      const openDock = async () => {
        if (await page.locator('#shell.dock-open').count()) return;
        if (size.width < 760) await page.click('.tabbar button');
        else await page.click('.hdr .btn-ai');
        await page.waitForSelector('#shell.dock-open');
      };
      const closeDock = async () => {
        if (!(await page.locator('#shell.dock-open').count())) return;
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      };
      /** ヘッダーが伝える、ウォッチの変化の数（920px からはナビの数字、狭い画面は目のアイコンの点と読み上げの名前）。食い違えば -1 */
      const headerCount = async () => {
        if (size.width >= 920) {
          const pill = page.locator('.hdr .nav a[href="#watch"] .nav-n');
          return (await pill.count()) ? parseInt(await pill.innerText(), 10) : 0;
        }
        const eye = page.locator('.hdr a.hdr-link[href="#watch"]');
        const m = /（(\d+)件の変化）/.exec((await eye.getAttribute('aria-label')) || '');
        const dot = await eye.locator('.nav-dot').count();
        return m && dot ? Number(m[1]) : m || dot ? -1 : 0;
      };
      /**
       * label の確かめに要る項目。データにあれば、それ（item）。無ければ、作った項目（build()。scripts/lib/cases.cjs）：
       * 作った項目を入れたファイルを答える新しい文脈（この大きさ・色。保存した設定やウォッチは、いまの文脈から写す）で hash の画面を開き、
       * prep() で確かめの前の形にして、確かめのあいだ page をそのページにする。どちらで見たかを1行で言う。
       * 確かめのあとで done() を呼ぶ（作った場合は、その文脈を閉じ、page をこの文脈のページにもどす）。why は、作るわけ（データに何が無いか）
       */
      const caseOf = async (label, item, build, why, hash, prep) => {
        if (cases.real(item)) {
          cases.ran(where, label, item);
          return { item, done: async () => undefined };
        }
        const b = build();
        if (!b) {
          check(where, `${label}（作った場合）：データから、作るもとの項目が見つかる`, false, why);
          return { item: null, done: async () => undefined };
        }
        cases.ran(where, label, b.item, why, b.from);
        const c = await cases.open(browser, BASE, {
          files: b.files,
          blocked,
          options: { viewport: { width: size.width, height: size.height }, colorScheme: scheme, deviceScaleFactor: 1, locale: 'ja-JP', permissions: ['clipboard-read', 'clipboard-write'], storageState: await context.storageState() }
        });
        listen(c.page);
        await c.page.goto(BASE + hash);
        await c.page.waitForSelector(`section.view[data-view="${hash.slice(1).split('/')[0]}"]`);
        page = c.page;
        if (isOverlay) await closeDock();
        if (prep) await prep();
        return {
          ...b,
          done: async () => {
            await c.context.close();
            page = mainPage;
          }
        };
      };

      /* ---------- 読み込みと、すべての画面 ---------- */
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      check(where, 'データはビルドに埋め込まず、あとから読み込む', (await page.content()).includes('<div id="root">'), undefined);
      const tokens = await page.evaluate(() => {
        const cs = getComputedStyle(document.documentElement);
        return { plane: cs.getPropertyValue('--plane').trim(), bg: getComputedStyle(document.body).backgroundColor };
      });
      check(where, '配色のトークン', tokens.plane === (scheme === 'dark' ? '#0c1018' : '#f2f4f8'), tokens);
      check(where, '背景色', tokens.bg === (scheme === 'dark' ? 'rgb(12, 16, 24)' : 'rgb(242, 244, 248)'), tokens);

      if (isOverlay) await closeDock();
      for (const v of VIEWS) {
        await go(v);
        await noOverflow(v);
        const cur = await page.evaluate(() => [...document.querySelectorAll('.view')].map(s => s.getAttribute('data-view')));
        check(where, `画面は1つだけ出す：${v}`, cur.length === 1 && cur[0] === v, cur);
        check(where, `ページの題：${v}`, (await page.title()) === VIEW_TITLES[v], await page.title());
        check(where, `事業と支出先へのリンクは、どの画面にもある：${v}`, await page.locator('.hdr a.hdr-pj[href="#projects"]').isVisible(), undefined);
        await shot(v);
      }
      for (const d of deepViews) {
        await page.evaluate(h => {
          window.location.hash = h;
        }, `${d.view}/${d.id}`);
        await page.waitForSelector(`section.view[data-view="${d.view}"]`);
        await page.waitForFunction(t => document.title === t, `${d.name} ・ ${d.kind} ・ ${SITE}`, { timeout: 8000 }).catch(() => undefined);
        check(where, `ページの題に名前を入れる：${d.kind}`, (await page.title()) === `${d.name} ・ ${d.kind} ・ ${SITE}`, await page.title());
        await page.waitForTimeout(200);
        await noOverflow(`${d.kind}（${d.id}）`);
        await shot(d.view);
      }
      // 「AIに聞く」を開いた状態でも、はみ出さない
      await openDock();
      for (const v of ['home', 'flow', 'find']) {
        if (isOverlay) await closeDock();
        await go(v);
        await openDock();
        await noOverflow(`${v}（AIに聞くを開く）`);
      }
      if (isOverlay) {
        const lock = await page.evaluate(() => document.body.style.overflow);
        check(where, 'かぶせて開いているあいだは、うしろをスクロールさせない', lock === 'hidden', lock);
        check(where, 'うしろを覆う幕が出る', await page.locator('.scrim').isVisible(), undefined);
        await page.keyboard.press('Escape');
        await page.waitForSelector('#shell:not(.dock-open)');
        check(where, 'Esc で閉じる', (await page.evaluate(() => document.body.style.overflow)) === '', undefined);
      }

      /* ---------- ホーム ---------- */
      await go('home');
      await page.evaluate(() => window.scrollTo(0, 0));
      // 最初の画面：何のサイトかの一行、さがす欄、お金の帯。文の段落より先に、形と数を出す
      check(where, 'ホーム：何のサイトかの一行', (await text('#v-home h1.home-id')) === '国のお金と政策の動きを、ひと目で', await text('#v-home h1.home-id'));
      const firstView = await page.evaluate(() => {
        const tab = document.querySelector('.tabbar');
        const tabTop = tab && tab.getClientRects().length ? tab.getBoundingClientRect().top : window.innerHeight;
        const q = document.getElementById('homeQ').getBoundingClientRect();
        const bar = document.querySelector('#v-home .hm-bar').getBoundingClientRect();
        // 帯より上にある、文（「。」で終わる文）の数
        const walker = document.createTreeWalker(document.getElementById('v-home'), NodeFilter.SHOW_TEXT);
        const above = [];
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent.includes('。')) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          const b = r.getBoundingClientRect();
          if (b.width > 0 && b.top < bar.bottom) above.push(n.textContent.trim().slice(0, 30));
        }
        return { tabTop, qBottom: q.bottom, barBottom: bar.bottom, above };
      });
      check(where, 'ホーム：さがす欄とお金の帯が、スクロールしないで見える', firstView.qBottom <= firstView.tabTop && firstView.barBottom <= firstView.tabTop, firstView);
      check(where, 'ホーム：帯より上に、文の段落を置かない', firstView.above.length === 0, firstView.above);
      // お金の帯：使いみちの大きい順、長さは割合のとおり。読み上げは下の一覧で
      // 並び順・長さ・金額は、公表の正確な金額から（0.01兆円に丸めた v からではない）
      const uses = data.budget.use.filter(u => okuOfItem(u) > 0).sort((a, b) => okuOfItem(b) - okuOfItem(a));
      check(where, 'ホーム：帯は読み上げない（一覧で読む）', (await page.locator('#v-home .hm-bar').getAttribute('aria-hidden')) === 'true' && (await page.locator('#v-home .hm-seg[tabindex="-1"]').count()) === uses.length, undefined);
      const segW = await page.locator('#v-home .hm-seg').evaluateAll(es => es.map(e => e.getBoundingClientRect().width));
      const segSum = segW.reduce((s, w) => s + w, 0);
      const useSum = uses.reduce((s, u) => s + okuOfItem(u), 0);
      check(where, 'ホーム：帯の長さは公表の金額に比例する', segW.length === uses.length && segW.every((w, i) => Math.abs(w / segSum - okuOfItem(uses[i]) / useSum) < 0.012), segW.map(w => Math.round(w)));
      const legend = await page.locator('#v-home .hm-legend a').evaluateAll(as => as.map(a => a.getAttribute('href')));
      check(where, 'ホーム：使いみちの一覧は、お金の流れのその項目へ', JSON.stringify(legend) === JSON.stringify(uses.map(u => '#flow/' + encodeURIComponent(u.id))), legend);
      const fyOku = data.budget.fy.exact ? data.budget.fy.exact.oku : data.budget.fy.total * 1e4;
      const homeTotal = (await text('#v-home .hm-total')).replace(/\s+/g, '');
      check(where, 'ホーム：総額は公表の金額から（お金の流れの画面と同じ書き方）', homeTotal === officialText(fyOku), { homeTotal, want: officialText(fyOku) });
      const homeAmounts = (await page.locator('#v-home .hm-legend .hm-lv').allInnerTexts()).map(t => t.replace(/\s+/g, ''));
      check(where, 'ホーム：使いみちの金額は公表の金額から', JSON.stringify(homeAmounts) === JSON.stringify(uses.map(u => officialText(okuOfItem(u)))), { homeAmounts, want: uses.map(u => officialText(okuOfItem(u))) });
      check(where, 'ホーム：いちばん大きい使いみちの名前', (await text('#v-home .hm-lead-n')) === uses[0].name, await text('#v-home .hm-lead-n'));
      const lead = (await page.locator('#v-home .hm-lead span').nth(1).innerText()).trim();
      check(where, 'ホーム：いちばん大きい使いみちの金額', lead.startsWith(officialText(okuOfItem(uses[0])) + ' ・ '), lead);
      const ex = data.budget.fy.exact;
      const chg = (await count('#v-home .hm-chg')) ? (await text('#v-home .hm-chg')).replace(/\s+/g, '') : null;
      if (ex) {
        const up = ex.oku > ex.okuPrev;
        const rate = (((ex.oku - ex.okuPrev) / ex.okuPrev) * 100).toFixed(1);
        check(where, 'ホーム：前年度からの増減は、正確な金額から', !!chg && chg.startsWith('前年度から' + (up ? '+' : '−')) && chg.endsWith(`（${up ? '+' : '−'}${rate.replace('-', '')}%）`), chg);
      } else check(where, 'ホーム：正確な金額がなければ、増減を出さない', chg === null, chg);
      const stamp = jst(data.updates.generatedAt);
      const eyebrow = (await count('#v-home .home-hero .home-asof')) ? await text('#v-home .home-hero .home-asof') : null;
      // 集めた日時は、ほかの画面と同じ形で、古さつき（「更新 12月5日（土）7:05（きょう）」：docs/dates.md）
      check(where, '更新の日時は日本時間', eyebrow === `更新 ${agoAt(data.updates.generatedAt, today)}`, { eyebrow, stamp });
      // データの古さは、どの幅でも最初の画面に（上の段の、さがす欄のすぐ下。スマホの幅で、まとめの上に1行だけ置き、下の「データの新しさ」まで行かなくても読める）
      {
        const at = await page.evaluate(() => {
          const el = document.querySelector('#v-home .home-hero .home-asof');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          // 日付・時刻・古さのまとまり（KeepDates の .up-nw）が、2行に分かれていないか
          const split = [...el.querySelectorAll('.up-nw')].filter(n => new Set([...n.getClientRects()].map(x => Math.round(x.top))).size > 1).map(n => n.textContent);
          return { top: Math.round(r.top + window.scrollY), bottom: Math.round(r.bottom + window.scrollY), vh: window.innerHeight, spans: el.querySelectorAll('.up-nw').length, split, inBrief: !!el.closest('.brief') };
        });
        check(where, 'ホーム：データの古さ（更新の日時）は、上の段に1つ。最初の画面に入り、日付の途中で折れない', !!at && at.bottom <= at.vh && !at.inBrief && at.spans > 0 && at.split.length === 0 && (await count('#v-home .brief .eyebrow')) === 0, at);
      }
      const ids = new Set(data.updates.items.map(u => u.id));
      const briefExpected = data.briefing ? [...new Set(data.briefing.items.map(i => i.id).filter(id => ids.has(id)))].slice(0, 3).length : 0;
      const briefShown = await count('.brief-item');
      check(where, '動きのまとめは briefing.json から（3件まで）', briefExpected ? briefShown === briefExpected : briefShown <= 3, { briefShown, briefExpected });
      // 見出しは、並ぶ動きの日で（lib/home.ts の briefTitle と同じ決まり）。みな同じ日ならその日の言い方（きょうのものでなければ「きょうの動き」とは言わない）、
      // いくつかの日にまたがれば「最新の動き」で、行ごとにその動きの日。並ぶ動きが無ければ、まとめの日（無ければ、動きを集めた日）
      {
        const upOf = new Map(data.updates.items.map(u => [u.id, u]));
        const shownUps = data.briefing ? [...new Set(data.briefing.items.map(i => i.id).filter(id => upOf.has(id)))].slice(0, 3).map(id => upOf.get(id)) : null;
        const dayWord = d => {
          const n = daysUntil(d, today);
          return n <= 0 ? 'きょうの動き' : n === 1 ? 'きのうの動き' : `${forms.dayText(d, today)}の動き`;
        };
        const got = await text('#homeBriefH');
        if (shownUps && shownUps.length) {
          const days = new Set(shownUps.map(u => (/^\d{4}-\d{2}-\d{2}/.test(u.date || '') ? u.date.slice(0, 10) : '')));
          const [only] = days;
          const many = !(days.size === 1 && only);
          const want = many ? '最新の動き' : dayWord(only);
          const metas = await page.locator('#v-home .brief-item .brief-m').allInnerTexts();
          const dated = metas.map((m, i) => !!shownUps[i] && /^\d{4}-\d{2}-\d{2}/.test(shownUps[i].date || '') && m.includes(forms.dayText(shownUps[i].date, today)));
          check(
            where,
            `ホーム：動きのまとめの見出しは、並ぶ動きの日で（${many ? 'いくつかの日にまたがるので「最新の動き」、行ごとにその日' : 'みな同じ日'}）`,
            got === want && (many ? dated.every(Boolean) : dated.every(x => !x)),
            { got, want, days: [...days], metas }
          );
        } else {
          const bd = (data.briefing && data.briefing.date) || stamp.ymd;
          check(where, 'ホーム：動きのまとめの見出しは、並ぶ動きが無ければ、まとめの日で', got === dayWord(bd) || got === '最新の動き', { got, want: dayWord(bd) });
        }
      }
      // 「AI要約」の札は、AIが書いた行ごとに（行の下の1行）。動きの題・要約をそのまま使った行は、その動きをAIが書いたか。
      // まとめが自分で書いた文は、まとめをAIが作ったか（lib/updates.ts の resolveBriefing と同じ決まり）
      {
        const upOf = new Map(data.updates.items.map(u => [u.id, u]));
        const rows = [];
        for (const it of (data.briefing && data.briefing.items) || []) {
          const u = upOf.get(it.id);
          if (!u || rows.some(r => r.u === u)) continue;
          const t = it.text || u.title;
          rows.push({ u, ai: t === u.title || t === u.summary ? u.enriched === 'ai' : data.briefing.method === 'ai' });
        }
        const aiTags = await count('#v-home .brief-item .brief-m .up-ai');
        const want = rows.length ? rows.slice(0, 3).filter(r => r.ai).length : null;
        if (want != null) check(where, '「AI要約」の札は、AIが書いた行にだけ', aiTags === want && (await count('.brief-foot .tag')) === 0, { aiTags, want });
        else check(where, '「AI要約」の札は、AIが書いた行にだけ（まとめが無いときの動きは、AIが書いた動きか）', visible.some(u => u.enriched === 'ai') || aiTags === 0, aiTags);
      }
      // はじめての人は、何もウォッチしていない（あらかじめ置いたものはない）
      const watchHome = page.locator('.home-low section').nth(0);
      check(where, 'ホーム：「ウォッチ中の動き」', (await watchHome.locator('.sec-h').innerText()).startsWith('ウォッチ中の動き'), await watchHome.locator('.sec-h').innerText());
      // 見出しの名前は題だけ（読み上げソフトの見出しの一覧に、補いの一言や「すべて見る」が混ざらない）。補いの一言とリンクは見出しの横に
      const homeH2 = await page.locator('#v-home').getByRole('heading', { level: 2 }).evaluateAll(hs => hs.map(h => ({ id: h.id, text: h.textContent.trim(), inner: h.querySelectorAll('small, .sec-more').length })));
      const h2Of = id => homeH2.find(h => h.id === id) || {};
      check(
        where,
        'ホーム：見出しの名前は題だけ（補いの一言・「すべて見る」は見出しの横に）',
        h2Of('homeWatchH').text === 'ウォッチ中の動き' &&
          h2Of('homeAgendaH').text === '締切と予定' &&
          homeH2.every(h => h.inner === 0) &&
          (await page.locator('#v-home').getByRole('heading', { level: 2, name: 'ウォッチ中の動き', exact: true }).count()) === 1 &&
          (await page.locator('#v-home').getByRole('heading', { level: 2, name: '締切と予定', exact: true }).count()) === 1 &&
          (await watchHome.locator('.home-sh > a.sec-more[href="#watch"]').count()) === 1 &&
          (await watchHome.locator('.home-sh > .home-sh-n').innerText()).length > 0,
        homeH2
      );
      check(where, 'ホーム：はじめての人には、ウォッチの始め方を出す', (await watchHome.locator('.row').count()) === 0 && (await watchHome.locator('.empty a[href="#watch"]').innerText()) === 'ウォッチを始める', undefined);
      check(where, 'ホーム：追っている分野は、まだない', (await watchHome.locator('.home-follow .chip').count()) === 0, undefined);
      // 締切と予定：近い順に5件まで。残りの日数を大きく（日付の決まっていないものは「目安」「未定」）
      const agendaBox = page.locator('.home-low section').nth(1);
      check(where, 'ホーム：「締切と予定」', (await agendaBox.locator('.sec-h').innerText()).startsWith('締切と予定') && (await agendaBox.locator('.home-sh-n').innerText()) === '近い順', undefined);
      const lefts = (await agendaBox.locator('.ag-left').allInnerTexts()).map(t => t.replace(/\s+/g, ''));
      check(where, '締切と予定は、日付のあるもの5件と、日程の決まっていない節目1件まで', lefts.length >= 1 && lefts.length <= 6 && lefts.filter(t => t === '未定').length <= 1, lefts);
      check(where, '締切と予定：残りの日数（きょう・あとN日・目安・未定）', lefts.every(t => /^(きょう|あと\d+日|目安|未定)$/.test(t)), lefts);
      const dayNums = lefts.filter(t => t === 'きょう' || /^あと/.test(t)).map(t => (t === 'きょう' ? 0 : parseInt(t.slice(2), 10)));
      check(where, '締切と予定：近い順', dayNums.every((d, i) => i === 0 || d >= dayNums[i - 1]), dayNums);
      check(where, '締切と予定：日付や時期の一行がある', (await agendaBox.locator('.ag-m').allInnerTexts()).every(t => t.trim().length > 0), undefined);
      // 事業と支出先の数（収集の記録の held から）と、受付中の補助金の数
      await page.locator('#v-home .home-figs').scrollIntoViewIfNeeded();
      const held = heldOf(data.datasets);
      if (held && held.projects != null) {
        const want = [held.projects, held.payees].filter(n => n != null).map(n => n.toLocaleString('ja-JP'));
        await page.waitForFunction(w => (document.querySelector('#v-home .fig-card .fig-n') || {}).textContent?.includes(w), want[0], { timeout: 8000 }).catch(() => undefined);
        const nums = await page.locator('#v-home .fig-card').nth(0).locator('.fig-n b').allInnerTexts();
        check(where, 'ホーム：事業の数と支出先（法人）の数は、収集の記録の取り込んだ数', JSON.stringify(nums) === JSON.stringify(want), { nums, want });
      } else skip(where, 'ホーム：事業の数と支出先（法人）の数は、収集の記録の取り込んだ数', '収集の記録（datasets.json）に、事業の取り込んだ数が無い');
      // 受付中の補助金は「制度をさがす」の一覧と同じ数え方：新しく申し込む公募で、締切を過ぎていないもの（受付前も入る）。
      // 採択のあとの手続き・練習用の窓口（procedure）は数えない（AIのサーバーの jgrantIsCall・jgrantNotClosed と同じ）
      const openGrants = listedGrants(data, today);
      const closing = openGrants.filter(g => g.end && daysUntil(today, g.end) <= 14).length;
      const soonGrants = openGrants.filter(g => g.start && g.start > today).length;
      const gnums = await page.locator('#v-home .fig-card').nth(1).locator('.fig-n b').allInnerTexts();
      check(where, 'ホーム：受付中の補助金の数（採択のあとの手続きは数えない）と、2週間以内に締切の数', JSON.stringify(gnums) === JSON.stringify([openGrants.length, closing].map(n => n.toLocaleString('ja-JP'))), { gnums, procedures: data.jgrants.items.filter(g => g.procedure).length });
      const gunit = await page.locator('#v-home .fig-card').nth(1).locator('.fig-n small').first().innerText();
      check(where, 'ホーム：受付前のものがあれば、そう言う', gunit === (soonGrants ? `件の補助金が受付中・受付前（受付前は${soonGrants.toLocaleString('ja-JP')}件）` : '件の補助金が受付中'), gunit);
      // データの新しさ：収集の記録ごとに、最後に取れた日時と情報源の数（大きなデータの記録は、あとから読む）
      await page.waitForFunction(() => !(document.querySelector('#v-home .home-fresh') || {}).textContent?.includes('読み込んでいます'), null, { timeout: 8000 }).catch(() => undefined);
      const fresh = (await text('#v-home .home-fresh')).replace(/\s+/g, ' ');
      for (const [label, rec] of [['政策の動き・補助金', data.run], ['事業・データの目録', data.datasets]]) {
        if (!rec) continue;
        const at = groupAt(rec.sources, today);
        const ng = rec.sources.filter(s => !s.ok).length;
        check(where, `ホーム：データの新しさ（${label}：日本時間・何日前・情報源の数）`, fresh.includes(`${label} ${at} ・ ${rec.sources.length}の情報源${ng ? `（${ng}つは取れませんでした）` : ''}`), fresh);
      }
      check(where, 'ホーム：データの新しさに、ファイルの名前や英語の略語を出さない', !JARGON.test(fresh), fresh);
      // 出典は1回で：お金の帯は財務省の資料、事業と支出先は行政事業レビュー、補助金はJグランツ
      const moneySrc = await page.locator('#v-home .hm-src a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.target]));
      const srcUrl = id => ((data.budget.sources || []).find(x => x.id === id) || {}).url;
      const wantMoney = [srcUrl('mof-budget-page')];
      if (ex && ex.src && ex.src !== 'mof-budget-page' && srcUrl(ex.src)) wantMoney.push(srcUrl(ex.src));
      check(where, 'ホーム：お金の帯の出典（財務省の資料、新しいタブで）', JSON.stringify(moneySrc.map(x => x[0])) === JSON.stringify(wantMoney) && moneySrc.every(x => x[1] === '_blank'), { moneySrc, wantMoney });
      const figSrc = await page.locator('#v-home .fig-card .fig-acts a[target="_blank"]').evaluateAll(as => as.map(a => a.getAttribute('href')));
      check(where, 'ホーム：事業の数と補助金の数の出典', JSON.stringify(figSrc) === JSON.stringify(['https://rssystem.go.jp', 'https://www.jgrants-portal.go.jp/']), figSrc);
      // 新しいタブで開くリンクは、そのことを読み上げの名前で伝える（お金の流れ・さがす・AIとつなぐと同じことば）
      const homeTabs = page.locator('#v-home a[target="_blank"]:visible');
      const homeTabNames = await homeTabs.evaluateAll(as => as.map(a => a.getAttribute('aria-label') || a.textContent.trim()));
      const homeTabSaid = await page.locator('#v-home').getByRole('link', { name: /（新しいタブで開きます）/ }).count();
      check(where, 'ホーム：新しいタブで開くリンクは、どれもそう伝える', homeTabNames.length >= 3 && homeTabSaid === homeTabNames.length, { homeTabSaid, homeTabNames });
      check(where, 'ホーム：集め方と出どころへのリンク', (await count('#v-home .home-fresh a[href="#about/about-sources"]')) === 1, undefined);
      check(where, '「試作版」の帯や題名がない', (await count('.sample-note')) === 0 && !(await page.title()).includes('試作') && !(await page.locator('#main').innerText()).includes('試作版'), await page.title());
      check(where, '「サンプル」と書かない', !(await page.locator('#main').innerText()).includes('サンプル'), undefined);
      const homePh = await page.getAttribute('#homeQ', 'placeholder');
      // ホームのさがす欄 → さがす画面（ことばを持っていく）
      await page.fill('#homeQ', ' 子育て　支援 ');
      await page.press('#homeQ', 'Enter');
      await page.waitForSelector('section.view[data-view="search"]');
      check(where, 'ホームのさがす欄：さがす画面へ、ことばを持っていく', (await hashNow()) === '#search/' + encodeURIComponent('子育て 支援') && (await page.inputValue('#sxQ')) === '子育て 支援', [await hashNow(), await page.inputValue('#sxQ')]);
      check(where, 'さがす画面の題に、ことばを入れる', (await page.title()) === `子育て 支援 ・ さがす ・ ${SITE}`, await page.title());

      /* ---------- ヘッダー ---------- */
      if (isOverlay) await closeDock();
      // 「いまここ」の印：その画面は page、その下の画面にいるときは親にも true
      const marks = async () =>
        page.evaluate(() => {
          const at = sel => {
            const el = document.querySelector(sel);
            return el ? el.getAttribute('aria-current') : 'none';
          };
          return { flow: at('.hdr .nav a[href="#flow"]'), find: at('.hdr .nav a[href="#find"]'), pj: at('.hdr a.hdr-pj'), tabFlow: at('.tabbar a[href="#flow"]') };
        });
      const markCases = [
        ['flow', { flow: 'page', pj: null, tabFlow: 'page' }],
        ['projects', { flow: 'true', pj: 'page', tabFlow: 'true' }],
        ['search', { flow: null, find: null, pj: null }],
        ['apply', { find: 'true', flow: null }]
      ];
      if (deepViews.length) markCases.push([`${deepViews[0].view}/${deepViews[0].id}`, { flow: 'true', pj: 'true', tabFlow: 'true' }]);
      for (const [h, want] of markCases) {
        await page.evaluate(x => {
          window.location.hash = x;
        }, h);
        await page.waitForSelector(`section.view[data-view="${h.split('/')[0]}"]`);
        const got = await marks();
        check(where, `「いまここ」の印：#${h}`, Object.keys(want).every(k => got[k] === want[k]), got);
      }
      // 「/」のキー：ホームとさがす画面は、その画面の欄へ。ほかの画面は、ヘッダーの欄（狭い幅は、さがす画面を開く）
      const slash = async () => {
        await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
        await page.keyboard.press('/');
        await page.waitForTimeout(150);
        return page.evaluate(() => [location.hash, document.activeElement ? document.activeElement.id : '']);
      };
      await go('home');
      check(where, '「/」：ホームでは、ホームのさがす欄へ', (await slash())[1] === 'homeQ', undefined);
      check(where, '「/」は、欄に打たない', (await page.inputValue('#homeQ')) === '', await page.inputValue('#homeQ'));
      await go('search');
      check(where, '「/」：さがす画面では、その画面の欄へ', (await slash())[1] === 'sxQ', undefined);
      await go('flow');
      await page.waitForFunction(() => location.hash.startsWith('#flow/'));
      const wide = await page.locator('#hdrQ').isVisible();
      check(where, `ヘッダーのさがす欄は、${size.width >= 1240 ? '入る幅で出す' : '狭い幅では虫めがねにする'}`, wide === size.width >= 1240 && (await page.locator('.hdr a.hdr-sx-ico').isVisible()) === !wide, wide);
      check(where, 'さがす欄の案内は、ヘッダーとホームで同じことば', (await page.getAttribute('#hdrQ', 'placeholder')) === homePh && homePh === 'ことばでさがす', [await page.getAttribute('#hdrQ', 'placeholder'), homePh]);
      const sl = await slash();
      if (wide) check(where, '「/」：ほかの画面では、ヘッダーの欄へ', sl[1] === 'hdrQ' && sl[0].startsWith('#flow/'), sl);
      else {
        await page.waitForSelector('section.view[data-view="search"]');
        await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'sxQ', null, { timeout: 3000 }).catch(() => undefined);
        check(where, '「/」：欄の無い幅では、さがす画面を開いて欄へ', (await hashNow()) === '#search' && (await page.evaluate(() => document.activeElement.id)) === 'sxQ', sl);
      }
      // ヘッダーからさがす（広い幅は欄に打つ、狭い幅は虫めがねから）
      await go('updates');
      if (wide) {
        await page.fill('#hdrQ', '防災');
        await page.press('#hdrQ', 'Enter');
        await page.waitForSelector('section.view[data-view="search"]');
        await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'sxQ', null, { timeout: 3000 }).catch(() => undefined);
        check(where, 'ヘッダーの欄から、さがす画面へ（欄は空に戻す）', (await hashNow()) === '#search/' + encodeURIComponent('防災') && (await page.inputValue('#sxQ')) === '防災' && (await page.evaluate(() => document.activeElement.id)) === 'sxQ', await hashNow());
        check(where, 'さがす画面では、ヘッダーに欄を重ねて出さない', (await count('#hdrQ')) === 0 && (await page.locator('.hdr .hdr-sx-to').isVisible()), undefined);
        const toBox = await page.locator('.hdr .hdr-sx-to').evaluate(b => ({ w: Math.round(b.getBoundingClientRect().width), text: b.innerText.trim(), label: b.getAttribute('aria-label') }));
        check(where, 'さがす画面のヘッダーは、虫めがねだけ（欄の形にしない）', toBox.w <= 40 && toBox.text === '' && !!toBox.label, toBox);
      } else {
        await page.click('.hdr a.hdr-sx-ico');
        await page.waitForSelector('section.view[data-view="search"]');
        check(where, '虫めがねから、さがす画面へ', (await hashNow()) === '#search', await hashNow());
      }
      await go('home');
      const homeTo = await page.locator('.hdr .hdr-sx-to').evaluate(b => ({ w: Math.round(b.getBoundingClientRect().width), text: b.innerText.trim() }));
      check(where, 'ホームのヘッダーは、虫めがねだけ（さがす欄を2つ見せない）', homeTo.w <= 40 && homeTo.text === '' && (await count('#hdrQ')) === 0, homeTo);
      await page.click('.hdr .hdr-sx-to');
      check(where, 'ホームでは、ヘッダーのボタンでホームの欄へ', (await page.evaluate(() => document.activeElement.id)) === 'homeQ', undefined);
      // 右側のリンクは、名前を読み上げる（アイコンだけの幅でも）
      const hdrNames = await page.locator('.hdr .hdr-act a.hdr-link:visible').evaluateAll(as => as.map(a => a.getAttribute('aria-label')));
      check(where, 'ヘッダーのリンクには、どれも名前がある', hdrNames.length >= 3 && hdrNames.every(n => n && n.trim()), hdrNames);

      /* ---------- お金の流れ ---------- */
      await go('flow');
      const fyb = data.budget.fy;
      const sourceById = new Map((data.budget.sources || []).map(s => [s.id, s]));
      const pctText = v => ((v / fyb.total) * 100).toFixed(1) + '%';
      const choText = v => (v >= 1 ? (Math.round(v * 10) / 10).toFixed(1) + '兆円' : Math.round(v * 10000).toLocaleString('ja-JP') + '億円');
      /** 画面と同じ決まり：説明の見出し（名前に正式な名前を添える。名前に説明を足しただけの正式名は、それを見出しにする） */
      const titleOf = u => (u.long && u.long.startsWith(u.name + '（') ? u.long : u.long && u.long !== u.name ? `${u.name}（${u.long}）` : u.name);
      const rootNodes = data.budget.src.length + 1 + data.budget.use.length;
      check(where, '全体の図：項目の数', (await count('#v-flow svg.fl g.nd')) === rootNodes, await count('#v-flow svg.fl g.nd'));
      check(where, '全体の図：帯の数', (await count('#v-flow svg.fl path.rib')) === data.budget.src.length + data.budget.use.length, undefined);
      const fills = await page.evaluate(() =>
        [...document.querySelectorAll('#v-flow svg.fl path.rib')].map(p => getComputedStyle(p).fill).filter(f => !f || f === 'rgb(0, 0, 0)' || f === 'none')
      );
      check(where, '帯の色は CSS の変数から決まる（黒や無色にならない）', fills.length === 0, fills);
      const first = data.budget.use[0];
      check(where, '最初は、いちばん上の使いみちをえらんでいる', (await text('.sel-bar b')) === first.name, await text('.sel-bar b'));
      await page.waitForFunction(id => location.hash === '#flow/' + id, first.id);
      check(where, 'アドレス：#flow だけで来ても、えらんでいる項目がアドレスに付く', (await hashNow()) === `#flow/${first.id}`, await hashNow());
      check(where, 'えらんだ項目と帯の印', (await count('#v-flow g.nd.sel')) === 1 && (await count('#v-flow path.rib.sel')) === 1, undefined);
      const relTitles = (await page.locator('.detail .d-sub:has-text("関連する動き") ~ button .d-link-t').allInnerTexts()).map(t => t.trim());
      const relWant = pickByTheme(data.updates.items, first.theme, 2, today).map(u => u.title.trim());
      check(where, '関連する動き：直近14日で重要度の高い動きを出す', JSON.stringify(relTitles) === JSON.stringify(relWant), { relTitles, relWant });
      // 説明の欄の順：名前 → 金額 → 推移 → 説明 → 出典 → 関連する動き
      const panelOrder = await page.evaluate(() => {
        const d = document.querySelector('#v-flow .detail');
        const at = sel => {
          const el = d.querySelector(sel);
          return el ? [...d.querySelectorAll('*')].indexOf(el) : -1;
        };
        const rel = [...d.querySelectorAll('.d-sub')].find(e => e.textContent.startsWith('関連する動き'));
        return [at('.d-h1'), at('.fv-amt'), at('svg.trend'), at('.d-desc'), at('.fv-src'), rel ? [...d.querySelectorAll('*')].indexOf(rel) : -1];
      });
      check(where, '説明の欄の順（名前・金額・推移・説明・出典・関連する動き）', panelOrder.every(i => i >= 0) && panelOrder.every((v, i) => i === 0 || v > panelOrder[i - 1]), panelOrder);
      check(where, '分野の説明の見出しに、正式な名前を添える', (await text('.detail .d-h1')) === titleOf(first), await text('.detail .d-h1'));
      check(where, '金額を大きく、全体の割合と1人あたりを添える', (await text('.detail .fv-amt')).replace(/\s+/g, '') === choText(first.v) && (await text('.detail .fv-amt-sub')).includes(pctText(first.v)) && (await text('.detail .fv-amt-sub')).includes('1人あたり'), await text('.detail .fv-amt-sub'));
      const firstSrc = sourceById.get(first.src);
      const srcLink = page.locator('.detail .fv-src a').first();
      check(where, '出典：資料の名前のリンク（新しいタブ）と、資料の中の場所', !!firstSrc && (await srcLink.getAttribute('href')) === firstSrc.url && (await srcLink.getAttribute('target')) === '_blank' && (await srcLink.innerText()).includes(firstSrc.name.slice(0, 12)) && (await text('.detail .fv-where')).length > 4, firstSrc && firstSrc.id);
      check(where, '「サンプル」ということばを出さない', !/サンプル|sample/i.test(await page.locator('#v-flow').innerText()), undefined);
      check(where, '数字の扱いの説明はたたんである', (await count('#v-flow .flow-card details.fv-fold')) === 1 && (await count('#v-flow .flow-card details.fv-fold[open]')) === 0, undefined);

      // 内訳に進む（ボタン）。いちばん大きい内訳をえらび、アドレスはその内訳
      await page.click('.sel-bar .btn');
      await page.waitForSelector('.crumb button');
      const drill = first.drill.items;
      const largest = drill.reduce((a, b) => (b.v > a.v ? b : a));
      check(where, '内訳の図：2段だけ（分野と内訳）', (await count('#v-flow svg.fl g.nd')) === 1 + drill.length, await count('#v-flow svg.fl g.nd'));
      const colh = await page.locator('#v-flow svg.fl text.colh').evaluateAll(els => els.map(e => e.textContent));
      // 内訳の列の割合は、分野の中の割合（狭い画面では分野の短い名前）
      const colhWant = [first.name, first.short || first.name].map(n => `分野,内訳（${n}の中の割合）`);
      check(where, '内訳の図：列の見出しは「分野」と「内訳（分野の中の割合）」', colhWant.includes(colh.join()), colh);
      // 広い画面では分野の柱にもラベルがある（先頭）。狭い画面では分野の名前と金額は図の上の見出しにある
      const lns = await page.locator('#v-flow g.nd text.lab .ln').evaluateAll(els => els.map(e => e.textContent));
      const itemNames = lns.length === drill.length + 1 ? lns.slice(1) : lns;
      check(where, '内訳の図：内訳の名前を省かずに出す', itemNames.join('|') === drill.map(i => i.name).join('|'), itemNames);
      const shares = await page.locator('#v-flow g.nd text.lab .ls').evaluateAll(els => els.map(e => e.textContent));
      check(where, '内訳の図：内訳の金額の横に、分野の中の割合', shares.length === drill.length && shares.every(s => /^\d+\.\d%$/.test(s)), shares);
      check(where, '内訳の図：階層の表示', (await text('.crumb .cur')) === first.name, await text('.crumb .cur'));
      const scaleText = (await text('#v-flow .fv-scale')).replace(/\s+/g, ' ');
      check(where, '内訳の見出し：分野が全体の中でどれくらいか（金額と割合）', scaleText.includes(first.name) && scaleText.includes(choText(first.v)) && scaleText.includes(pctText(first.v)), scaleText);
      check(where, 'アドレス：内訳を開くと、いちばん大きい内訳', (await hashNow()) === `#flow/${largest.id}` && (await text('.sel-bar b')) === largest.name, await hashNow());
      const scroll = await page.evaluate(() => {
        const el = document.querySelector('#v-flow .flow-scroll');
        return { sw: el.scrollWidth, cw: el.clientWidth };
      });
      check(where, '内訳の図は、横スクロールなしで入る', scroll.sw <= scroll.cw + 1 && (await count('.crumb-hint')) === 0, scroll);
      await noOverflow('flow（内訳）');
      await shot('flowdrill');
      // 内訳の項目をえらぶ → 説明が変わる・アドレスが変わる・事業の一覧が出る
      const withCats = drill.find(i => i.cats && i.cats.length);
      await page.locator(`#v-flow g.nd[aria-label^="${withCats.name} "]`).click();
      check(where, '内訳の項目をえらぶと、説明が変わる', (await text('.detail .d-h1')).startsWith(withCats.name), await text('.detail .d-h1'));
      check(where, 'アドレス：えらんだ内訳', (await hashNow()) === `#flow/${withCats.id}`, await hashNow());
      await page.waitForSelector('.detail .pjc .pjc-head, .detail .pjc .pj-fail', { timeout: 20000 });
      // 主要経費の名前は、たたんだ説明（数え方のちがい）の中にある
      const pjcNote = await page.locator('.detail .pjc-note').first().evaluate(el => el.textContent);
      check(where, '主要経費のある内訳には、その区分の事業の一覧', (await count('.detail .pjc-list a.pjc-row')) >= 1 && pjcNote.includes(`「${withCats.cats[0]}」`), undefined);
      check(where, '内訳には推移の図を出さない', (await count('.detail svg.trend')) === 0, undefined);
      const itemSrc = sourceById.get(withCats.src);
      check(where, '内訳の出典：資料のリンク', !!itemSrc && (await page.locator('.detail .fv-src a').first().getAttribute('href')) === itemSrc.url, undefined);
      // ブラウザーの「戻る」：内訳を開く前（全体の図で分野をえらんだところ）に戻る
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.crumb button'));
      check(where, '「戻る」で内訳から全体の図に戻る', (await hashNow()) === `#flow/${first.id}` && (await text('.sel-bar b')) === first.name, await hashNow());
      await page.goForward();
      await page.waitForSelector('.crumb button');
      check(where, '「進む」でまた内訳を開く（最後にえらんだ内訳）', (await text('.sel-bar b')) === withCats.name, await text('.sel-bar b'));
      // 全体に戻る
      await page.click('.crumb button');
      await page.waitForFunction(() => !document.querySelector('.crumb button'));
      check(where, '全体に戻る（開いていた分野をえらぶ）', (await text('.sel-bar b')) === first.name && (await hashNow()) === `#flow/${first.id}`, await text('.sel-bar b'));

      // 図の項目を2回押して内訳に進む（内訳のある2つめの使いみち）
      const second = data.budget.use.filter(u => u.drill && u.drill.items.length)[1];
      const node = page.locator(`#v-flow g.nd[aria-label^="${second.name} "]`);
      await node.click();
      check(where, '図の項目を押すとえらべる', (await text('.sel-bar b')) === second.name, await text('.sel-bar b'));
      check(where, 'アドレス：えらんだ項目', (await hashNow()) === `#flow/${second.id}`, await hashNow());
      check(where, '説明の見出し', (await text('.detail .d-h1')) === titleOf(second), await text('.detail .d-h1'));
      check(where, '推移の図', (await count('.detail svg.trend')) === (second.trend ? 1 : 0), undefined);
      await node.click();
      await page.waitForSelector('.crumb button');
      check(where, 'もう一度押すと内訳に進む', (await text('.crumb .cur')) === second.name, await text('.crumb .cur'));
      // 主要経費のない内訳（国債費）には、事業の一覧を出さない
      const noCats = second.drill.items.filter(i => !i.cats || !i.cats.length);
      for (const it of noCats.slice(0, 2)) {
        await page.locator(`#v-flow g.nd[aria-label^="${it.name} "]`).click();
        check(where, `主要経費のない内訳（${it.name}）には事業の一覧を出さない`, (await text('.detail .d-h1')).startsWith(it.name) && (await count('.detail .pjc, .detail .fv-pj')) === 0, undefined);
      }
      await page.click('.crumb button');
      await page.waitForFunction(() => !document.querySelector('.crumb button'));

      // 強調：ポインターとフォーカス
      await page.locator('#v-flow g.nd').first().hover();
      check(where, 'ポインターを合わせると強調する', (await count('#v-flow svg.fl.has-hi')) === 1 && (await count('#v-flow path.rib.hi')) === 1, undefined);
      check(where, '吹き出しを出す', await page.locator('.tip').isVisible(), undefined);
      await page.mouse.move(2, 2);
      check(where, 'ポインターを外すと戻る', (await count('#v-flow svg.fl.has-hi')) === 0 && !(await page.locator('.tip').isVisible()), undefined);
      await page.locator('#v-flow g.nd').nth(2).focus();
      check(where, 'フォーカスでも強調する', (await count('#v-flow svg.fl.has-hi')) === 1 && (await count('#v-flow g.nd.hi')) === 2, await count('#v-flow g.nd.hi'));
      await page.keyboard.press('Enter');
      check(where, 'Enter でえらべる', (await text('.sel-bar b')) === data.budget.src[2].name, await text('.sel-bar b'));
      check(where, 'アドレス：キーボードでえらんでも変わる', (await hashNow()) === `#flow/${data.budget.src[2].id}`, await hashNow());
      await page.evaluate(() => document.activeElement && document.activeElement.blur());

      // 単位と表
      const labelOf = () => page.locator('#v-flow g.nd text.lab .lv').first().innerHTML();
      const choLabel = await labelOf();
      await page.click('#v-flow .seg button:has-text("1人あたり")');
      const pcLabel = await labelOf();
      check(where, '単位：1人あたり', /^約[\d.,]+万円$/.test(pcLabel) || /^約[\d.,]+万$/.test(pcLabel), pcLabel);
      check(where, '単位の説明が図の下に出る', (await text('.flow-card .cap')).includes('1人あたり＝'), undefined);
      await noOverflow('flow（1人あたり）');
      await page.click('#v-flow .seg button:has-text("1万円のうち")');
      check(where, '単位：1万円のうち', /^[\d.,]+円$/.test(await labelOf()), await labelOf());
      await noOverflow('flow（1万円のうち）');
      await page.click('#v-flow .seg button:has-text("兆円")');
      check(where, '単位：兆円に戻る', (await labelOf()) === choLabel, await labelOf());
      await page.click('#v-flow .seg button:has-text("表")');
      check(where, '表：行の数（1項目1行と、まとまりの見出し）', (await count('#v-flow table.tbl tbody tr')) === rootNodes + 3, await count('#v-flow table.tbl tbody tr'));
      const fnHrefs = await page.locator('#v-flow table.tbl .fv-fn a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.getAttribute('target')]));
      const known = new Set([...sourceById.values()].map(s => s.url));
      check(where, '表：どの行にも出典の番号（新しいタブで資料を開く）', (await count('#v-flow table.tbl tbody tr:not(.grp)')) <= fnHrefs.length && fnHrefs.every(([h, t]) => known.has(h) && t === '_blank'), fnHrefs.slice(0, 3));
      await page.locator(`#v-flow table.tbl .fv-row:has-text("${second.name}")`).click();
      check(where, '表：行の名前を押すとえらべる（アドレスも）', (await text('.sel-bar b')) === second.name && (await hashNow()) === `#flow/${second.id}`, await hashNow());
      await noOverflow('flow（表）');
      await page.click('#v-flow .seg button:has-text("流れ")');
      check(where, '流れに戻る', (await count('#v-flow svg.fl')) === 1, undefined);

      // 項目を指すアドレスで来たとき：その内訳の図を開き、えらんだ項目が画面に見える
      const deep = data.budget.use.find(u => u.id === 'infra') || second;
      const deepItem = deep.drill.items[0];
      await page.evaluate(h => {
        location.hash = h;
      }, 'flow/' + deepItem.id);
      await page.waitForSelector('#v-flow .crumb button');
      await page.waitForTimeout(900);
      check(where, '直接のアドレス：その内訳の図で、その項目をえらぶ', (await text('.crumb .cur')) === deep.name && (await text('.sel-bar b')) === deepItem.name, await text('.sel-bar b'));
      const seen = await page.locator('#v-flow g.nd.sel').evaluate(el => {
        const b = el.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, h: innerHeight };
      });
      check(where, '直接のアドレス：えらんだ項目が画面の中に見える', seen.top >= 0 && seen.bottom <= seen.h, seen);
      // 読み込み直して、知らない項目のアドレスで開く
      await page.goto('about:blank');
      await page.goto(BASE + '#flow/zzz-unknown');
      await page.waitForSelector('#v-flow .nh-line');
      // 知らない項目のアドレスは、図の上に「図にありません」の1行。図は最初の分野を見せるが、アドレスは書きかえない（黙って別の項目にしない）
      check(
        where,
        '知らない項目のアドレス：図の上に1行、図は最初の分野、アドレスはそのまま',
        (await text('#v-flow .nh-line b')) === 'この項目は、お金の流れの図にありません。' && (await text('.sel-bar b')) === first.name && (await page.evaluate(() => location.hash)) === '#flow/zzz-unknown',
        await page.evaluate(() => location.hash)
      );
      // 図で別の項目をえらび直すと、アドレスはその項目になり、1行は消える
      const other = data.budget.use[1];
      await page.locator(`#v-flow g.nd[aria-label^="${other.name} "]`).click();
      await page.waitForFunction(id => location.hash === '#flow/' + id, other.id, { timeout: 5000 }).catch(() => undefined);
      check(where, '知らない項目のアドレス：図でえらび直すと、アドレスはその項目になり、1行は消える', (await page.evaluate(() => location.hash)) === '#flow/' + other.id && (await count('#v-flow .nh-line')) === 0, await page.evaluate(() => location.hash));
      if (isOverlay) await closeDock();

      /* ---------- 政策の動き ---------- */
      await go('updates');
      // 決まった言葉で新しさを言わない（「毎日更新」とは書かない）。この一覧を集めた日時を、ホーム・このサイトについてと同じ言い方で
      const upEyebrow = await text('#v-updates .eyebrow');
      check(where, '見出しの上の言葉：この一覧を集めた日時と、集めたところ（集めていない官報は書かない）', upEyebrow === `集めた日時 ${agoAt(data.updates.generatedAt, today)} ・ 各府省・国会・Jグランツから`, upEyebrow);
      check(where, '政策の動き：「毎日更新」とは書かない', !(await text('#v-updates')).includes('毎日更新'), undefined);
      const shownAtFirst = await count('.up');
      check(where, '最初に出すのは60件まで', shownAtFirst === Math.min(60, visible.length), { shownAtFirst, visible: visible.length });
      check(where, '「もっと見る」', (await count('.feed-more button')) === (visible.length > 60 ? 1 : 0), undefined);
      // 同じ日のなかは、重要度の高い順
      const byId = new Map(data.updates.items.map(u => [u.id, u]));
      const order = await page.evaluate(() => [...document.querySelectorAll('.up')].map(a => a.id.slice(3)));
      let sorted = true;
      for (let i = 1; i < order.length; i++) {
        const a = byId.get(order[i - 1]);
        const b = byId.get(order[i]);
        if (!a || !b || a.date < b.date || (a.date === b.date && a.importance < b.importance)) sorted = false;
      }
      check(where, '新しい日付が先、同じ日は重要度の高い順', sorted, order.slice(0, 5));
      check(where, 'ふだんは人事・入札・会見などを出さない', order.every(id => !byId.get(id).noise), undefined);
      const dayHeads = await page.locator('.day-h').allInnerTexts();
      const hasToday = visible.some(u => u.date === today);
      check(where, 'きょうの日付に「きょう」を付ける', dayHeads.some(h => h.startsWith('きょう')) === hasToday, dayHeads.slice(0, 3));
      // 動きの題は、日付の見出し（h2）の下の見出し（h3）。見出しの名前は題だけ（種類・段階・要約・府省は見出しの外）で、
      // 見出しの中のボタンで開く・たたむ。読み上げの見出しの一覧には、題が並ぶ
      {
        const feedH3 = page.locator('#v-updates .feed').getByRole('heading', { level: 3 });
        const names = [];
        for (let i = 0; i < Math.min(8, await feedH3.count()); i++) {
          const m = /^- heading "(.*)" \[level=3\]/.exec(await feedH3.nth(i).ariaSnapshot());
          names.push(m ? m[1].replace(/\s+/g, '') : '');
        }
        const cards = await page.evaluate(() =>
          [...document.querySelectorAll('#v-updates .feed .up')].slice(0, 8).map(a => {
            const h = a.querySelector('h3');
            return {
              id: a.id.slice(3),
              title: ((a.querySelector('.up-title') || {}).textContent || '').replace(/\s+/g, ''),
              extra: !!h && !!h.querySelector('.up-type, .up-stage, .up-sum, .up-meta'),
              toggle: !!h && !!h.querySelector('button.up-h[aria-expanded]')
            };
          })
        );
        const ok =
          (await feedH3.count()) === shownAtFirst &&
          cards.length === names.length &&
          cards.every((c, i) => names[i] === c.title && c.title.startsWith(byId.get(c.id).title.replace(/\s+/g, '')) && !c.extra && c.toggle);
        check(where, '政策の動き：動きの題は見出し（h3）で、名前は題だけ。開く・たたむボタンは見出しの中', ok, { h3: await feedH3.count(), shownAtFirst, names: names.slice(0, 3), cards: cards.slice(0, 3) });
      }
      if (visible.length > 60) {
        await page.click('.feed-more button');
        check(where, 'もっと見る：60件ずつふえる', (await count('.up')) === Math.min(120, visible.length), await count('.up'));
      } else skip(where, 'もっと見る：60件ずつふえる', `ふだん出す動きが60件より多くない（${visible.length}件）`);
      // すべての発表
      await upOpen(page);
      await page.locator('#upAll').check();
      const allShown = await count('.up');
      check(where, 'すべての発表を表示', allShown === Math.min(60, data.updates.items.length), allShown);
      await upOpen(page);
      await page.locator('#upAll').uncheck();
      // 人事などが混ざる：ふだん外す発表のいちばん新しい1件は、ふだんは出ず、「すべての発表」で出る（ことばの欄にその題を入れて見る。
      // 動きが60件より多いと、はじめの60件にふだん外す発表が入るとはかぎらないので、1件を決めて見る）。データに無ければ、ふだん外す発表でない、
      // いちばん新しい実際の動きを写して、ふだん外す印を付けたもので見る（cases.cjs の noiseUpdate）
      const nzC = await caseOf('すべての発表：人事などが混ざる', data.updates.items.filter(u => u.noise).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0], () => cases.noiseUpdate(data), 'データに、ふだん外す発表が無い', '#updates');
      const nz = nzC.item;
      if (nz) {
        await upFill(page, nz.title);
        const usual = await count(`[id="up-${nz.id}"]`);
        await page.locator('#upAll').check();
        await page.waitForSelector(`[id="up-${nz.id}"]`, { timeout: 5000 }).catch(() => undefined);
        const all = await count(`[id="up-${nz.id}"]`);
        check(where, 'すべての発表：人事などが混ざる（ふだん外す発表の1件は、ふだんは出ず、すべての発表で出る）', usual === 0 && all === 1, { usual, all });
        await page.locator('#upAll').uncheck();
        await upFill(page, '');
      }
      await nzC.done();
      // キーワード
      const sample = visible.find(u => u.ministry && u.ministry.length >= 3) || visible[0];
      const kw = sample.ministry || sample.title.slice(0, 4);
      await upFill(page, kw);
      const norm = s => s.normalize('NFKC').toLowerCase();
      const expected = visible.filter(u => norm(`${u.title}\n${u.summary}\n${u.ministry}`).includes(norm(kw))).length;
      check(where, `キーワード「${kw}」で絞る`, (await count('.up')) === Math.min(60, expected), { got: await count('.up'), expected });
      if (pinned != null) await spyLive(page);
      await upFill(page, 'このことばはどこにもないはず');
      // 0件の知らせは、どの画面とも同じ形：何をさがしたかを言い、条件をはずすボタンを出す（はずすと一覧に戻り、フォーカスはことばの欄へ）
      check(where, '合うものがないとき、何をさがしたかを言う', (await text('#v-updates .nr .nr-text')) === '「このことばはどこにもないはず」に合う動きは、ありません。', await text('#v-updates .feed'));
      // 0件の知らせは、読み上げの欄にしない（打つたびに文が変わり、打つたびに読み上げてしまう）。0件になったときに1回だけ、
      // 打つ手が止まってから「お知らせ」の欄で読む。0件のまま打ち足しても読み直さず、押してえらぶ条件（種類）を変えたら1回読み直す
      if (pinned != null) {
        const nrLive = await page.locator('#v-updates .nr').evaluate((el, live) => !!el.closest(live) || !!el.querySelector(live), LIVE);
        await settleSay(page);
        const first = await liveLog(page);
        check(where, '0件：読み上げの欄ではなく、0件になったときに1回だけ「お知らせ」の欄で言う', !nrLive && JSON.stringify(first) === JSON.stringify([{ at: 'ykSay', text: '「このことばはどこにもないはず」に合う動きは、ありません。' }]), { nrLive, first });
        await upOpen(page);
        await page.focus('#upQ');
        await page.keyboard.press('End');
        await page.keyboard.type('zzzzzz');
        await page.waitForFunction(() => /zzzzzz」/.test(document.querySelector('#v-updates .nr .nr-text').textContent));
        await settleSay(page);
        const typing = (await liveLog(page)).slice(first.length);
        check(where, '0件：0件のまま打ち足しても、読み上げの欄の文は変わらない（打つたびに読み上げない）', typing.length === 0, typing);
        await upFill(page, 'このことばはどこにもないはず');
        await settleSay(page);
      }
      const beforeChip = pinned != null ? (await liveLog(page)).length : 0;
      await upOpen(page);
      await page.click('#v-updates .chips[aria-label="種類"] button:has-text("法律")');
      check(where, '合うものがないとき、効いている絞り込みを全部言う', (await text('#v-updates .nr .nr-text')) === '「法律」「このことばはどこにもないはず」に合う動きは、ありません。', await text('#v-updates .nr'));
      if (pinned != null) {
        await settleSay(page);
        const chip = (await liveLog(page)).slice(beforeChip);
        check(where, '0件：押してえらぶ条件を変えたら、1回だけ言い直す', JSON.stringify(chip) === JSON.stringify([{ at: 'ykSay', text: '「法律」「このことばはどこにもないはず」に合う動きは、ありません。' }]), chip);
      }
      await page.click('#v-updates .nr .nr-clear:has-text("条件をはずす")');
      await page.waitForSelector('#v-updates .nr', { state: 'detached' });
      check(
        where,
        '「条件をはずす」で、種類もことばも戻る',
        (await page.inputValue('#upQ')) === '' && (await count('.up')) === Math.min(60, visible.length) && (await page.locator('#v-updates .chips[aria-label="種類"] button[aria-pressed="true"]').innerText()) === 'すべて' && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'upQ',
        await count('.up')
      );
      await upFill(page, '');
      // 種類と分野
      for (const [chip, type] of [['法律', 'law'], ['発表', 'news']]) {
        await upOpen(page);
        await page.click(`#v-updates .chips[aria-label="種類"] button:has-text("${chip}")`);
        const n = visible.filter(u => u.type === type).length;
        check(where, `種類「${chip}」で絞る`, (await count('.up')) === Math.min(60, n), { got: await count('.up'), n });
      }
      await upOpen(page);
      await page.click('#v-updates .chips[aria-label="種類"] button:has-text("すべて")');
      await noOverflow('updates（絞り込みのあと）');

      // 開く：要点（qa）のある項目
      const withQa = visible.find(u => u.qa);
      if (withQa) {
        await upFill(page, withQa.title);
        await openUp(withQa.id);
        const body = page.locator(`[id="up-${withQa.id}"] .up-body`);
        check(where, '要点のある項目：何が変わる／だれに関係／いつから', (await body.locator('.qa div').count()) === 3, undefined);
        const qaBtns = (await body.locator('.up-acts .btn').allInnerTexts()).map(t => t.trim());
        check(where, '要点のある項目：ウォッチする と AIに聞く のボタン', qaBtns[0] === 'ウォッチする' && qaBtns.includes('AIに聞く'), qaBtns);
        const hrefs = await body.locator('a.srcl').evaluateAll(as => as.map(a => a.getAttribute('href')));
        const want = withQa.links.filter(l => l.url.startsWith('https://')).map(l => l.url);
        check(where, '一次情報のリンク', JSON.stringify(hrefs) === JSON.stringify(want), { hrefs, want });
        await upFill(page, '');
      } else skip(where, '要点のある項目：何が変わる／だれに関係／いつから', 'データに、要点のある動きが無い');
      // 開く：要点のない項目（集めたままの発表）
      const noQa = visible.find(u => !u.qa && u.links.some(l => l.url.startsWith('https://')));
      if (noQa) {
        await upFill(page, noQa.title);
        await openUp(noQa.id);
        const body = page.locator(`[id="up-${noQa.id}"] .up-body`);
        // 要点のない項目にも「ウォッチする」（締切があれば「締切をウォッチ」）だけは出す
        const noQaBtns = (await body.locator('.up-acts .btn').allInnerTexts()).map(t => t.trim());
        const noQaWant = ['ウォッチする', ...(noQa.deadline && noQa.deadline >= today ? ['締切をウォッチ'] : [])];
        check(where, '要点のない項目：要点の枠は出さず、ボタンはウォッチだけ', (await body.locator('.qa').count()) === 0 && JSON.stringify(noQaBtns) === JSON.stringify(noQaWant), noQaBtns);
        check(where, '要点のない項目：一次情報を出す', (await body.locator('a.srcl').count()) === noQa.links.filter(l => l.url.startsWith('https://')).length, undefined);
        check(where, '要点のない項目：段階の線は、段階があるときだけ', (await body.locator('.up-life').count()) === (noQa.stage && noQa.stage.steps && noQa.stage.steps.length ? 1 : 0), undefined);
        check(where, '要約は見出しの下に出ている', !noQa.summary || (await text(`[id="up-${noQa.id}"] .up-sum`)) === noQa.summary.trim(), undefined);
        await upFill(page, '');
      } else skip(where, '要点のない項目：要点の枠は出さず、ボタンはウォッチだけ', 'データに、要点が無く、一次情報のリンクのある動きが無い');
      // 段階は、このサイトが「いまこの段階です」と言うこと。データに段階があるときだけ出す（収集の規則は、題か説明に段階を言うことばがあるときと、
      // 閣議で決めた案件にだけ段階を付ける：collector/src/classify.ts。前は、分からない制度の発表にも「検討」を付けていた）。
      // 段階の無い制度の発表は、行に段階の印（ことばの札と点）を出さず、開いた中に段階の線も出さない
      // データに無ければ、制度の実際の発表を写して段階を除いたもので見る（cases.cjs の bareSystem。作った場合の文脈）
      const bareC = await caseOf(
        '段階の無い制度の発表：行と開いた中に段階を出さない',
        visible.find(u => u.type === 'system' && !u.stage && u.links.some(l => l.url.startsWith('https://'))),
        () => cases.bareSystem(data),
        'データに、段階の無い制度の発表が無い',
        '#updates'
      );
      const bare = bareC.item;
      if (bare) {
        const card = `[id="up-${bare.id}"]`;
        await upFill(page, bare.title);
        await openUp(bare.id);
        await page.waitForSelector(`${card} .up-body`);
        const all = await page.locator(card).innerText();
        check(where, '段階の無い制度の発表：行に段階の印（ことばの札と点）を出さない', (await page.locator(`${card} .up-stage, ${card} .sg`).count()) === 0, bare.id);
        check(where, '段階の無い制度の発表：開いた中に段階の線を出さない', !all.includes('段階：') && (await page.locator(`${card} .up-body .up-lifew, ${card} .up-body .up-life`).count()) === 0, all.slice(0, 200));
        check(where, '段階の無い制度の発表：種類は「制度」のまま', (await text(`${card} .up-type`)).trim() === '制度', undefined);
        await upFill(page, '');
      }
      await bareC.done();
      // 閣議で決めた・了解した制度の案件（集めたときの説明が「…の閣議で決定されました。」「…の閣議で了解されました。」）は、決める前の段階（検討・意見募集）を言わない。
      // 行の札があり、段階の点のいまの印は3つめ（決定）かそのあと。開いた中の段階の線にも、いまの段階が1つだけ（前は、規則が分からないときの「検討」を、
      // 「12月4日の閣議で決定。」のすぐ横に出していた）
      // データに無ければ、閣議の実際の案件を写して、閣議で決めた案件の形にしたもので見る（cases.cjs の decidedKakugi）
      const cabinetReal = visible.filter(u => u.sourceId === 'kakugi' && u.type === 'system' && /^\d+月\d+日の閣議で(決定|了解)されました。/.test(u.summary));
      const cabinetC = await caseOf(
        '閣議で決めた制度の案件：決める前の段階を言わない',
        cabinetReal[0],
        () => cases.decidedKakugi(data),
        'データに、閣議で決めた・了解した制度の案件（ふだん外す発表を除く）が無い',
        '#updates'
      );
      const cabinet = cabinetC.files ? [cabinetC.item] : cabinetC.item ? cabinetReal : [];
      if (cabinet.length) {
        await upFill(page, '閣議で');
        await page.waitForSelector(`[id="up-${cabinet[0].id}"]`);
        const rows = await page.evaluate(ids =>
          ids.map(id => {
            const el = document.getElementById(`up-${id}`);
            if (!el) return { id, shown: false };
            const ticks = [...el.querySelectorAll('.up-stage .sg-d i')];
            return { id, shown: true, label: (el.querySelector('.up-stage .sg-w, .up-stage .up-st') || { textContent: '' }).textContent.trim(), cur: ticks.findIndex(i => i.classList.contains('cur') || i.classList.contains('go')), n: ticks.length };
          }),
          cabinet.map(u => u.id)
        );
        const listed = rows.filter(r => r.shown);
        // 「閣議で」で絞ると、60件より多くなければ、どれも並ぶ
        const matching = visible.filter(u => norm(`${u.title}\n${u.summary}\n${u.ministry}`).includes(norm('閣議で'))).length;
        check(where, '閣議で決めた制度の案件：「閣議で」で絞ると並ぶ', matching > 60 ? listed.length > 0 : listed.length === cabinet.length, { listed: listed.length, cabinet: cabinet.length, matching });
        const early = listed.filter(r => !r.label || /^(検討|意見募集)/.test(r.label) || r.cur < 2);
        check(where, `閣議で決めた制度の案件：行の段階は、決めた段階かそのあと（${listed.length}件）`, listed.length > 0 && early.length === 0, early);
        const first = listed[0];
        await openUp(first.id);
        // 開いた中の段階の線を「検討 → 意見募集 → 【閣議決定】 → 開始」の形に読む（【】は、いまの段階：aria-current）
        const track = await lifeLine(`[id="up-${first.id}"]`);
        check(where, '閣議で決めた制度の案件：開いた中の段階の線に、いまの段階が1つ（意見募集より先）', (track.match(/【/g) || []).length === 1 && track.indexOf('【') > track.indexOf('意見募集'), track);
        await upFill(page, '');
      }
      await cabinetC.done();
      // 閣議で配っただけの資料（ページの「配布」の欄。集めたときの説明は「…の閣議で、資料として配布されました。」）は、決めたことではない。
      // 行に段階の札と目盛りを出さず、開いた中にも「段階：」の行と「決定」を出さない（前は、印の無い案件をすべて「閣議で決定」と書き、
      // 「労働力調査報告」に閣議決定の札を付けていた）。定型の扱いなので、「すべての発表を表示」で見る
      const handedC = await caseOf(
        '閣議で配った資料：段階も「決定」も言わない',
        data.updates.items.find(u => u.sourceId === 'kakugi' && /^\d+月\d+日の閣議で、資料として配布されました。/.test(u.summary)),
        () => cases.cabinetHandout(data, today),
        'データに、閣議で配った資料が無い（定型の扱いで、7日で一覧から外れる）',
        '#updates'
      );
      const handed = handedC.item;
      if (handed) {
        const card = `[id="up-${handed.id}"]`;
        await upOpen(page);
        await page.locator('#upAll').check();
        await upFill(page, handed.title);
        await page.waitForSelector(card);
        await openUp(handed.id);
        await page.waitForSelector(`${card} .up-body`);
        const all = await page.locator(card).innerText();
        check(where, '閣議で配った資料：行に段階の印を出さない', (await page.locator(`${card} .up-stage, ${card} .sg, ${card} .up-life`).count()) === 0, handed.id);
        check(where, '閣議で配った資料：「資料として配布」と言い、「決定」も「段階：」も言わない', all.includes('資料として配布') && !all.includes('決定') && !all.includes('段階：'), all.slice(0, 200));
        await upFill(page, '');
        await upOpen(page);
        await page.locator('#upAll').uncheck();
      }
      await handedC.done();
      // #:~:text= の付いたリンクは、そのまま
      const frag = visible.find(u => u.links.some(l => l.url.startsWith('https://') && l.url.includes('#:~:text=')));
      if (frag) {
        await upFill(page, frag.title);
        await openUp(frag.id);
        const hrefs = await page.locator(`[id="up-${frag.id}"] a.srcl`).evaluateAll(as => as.map(a => a.getAttribute('href')));
        const want = frag.links.filter(l => l.url.startsWith('https://')).map(l => l.url);
        check(where, '#:~:text= の付いたリンクは、書きかえずに出す', JSON.stringify(hrefs) === JSON.stringify(want), { hrefs, want });
        const attrs = await page.locator(`[id="up-${frag.id}"] a.srcl`).first().evaluate(a => [a.target, a.rel]);
        check(where, 'リンクは別のタブで開く', attrs[0] === '_blank' && attrs[1].includes('noopener'), attrs);
        await upFill(page, '');
      } else skip(where, '#:~:text= の付いたリンクは、書きかえずに出す', 'データに、#:~:text= の付いたリンクのある動きが無い');
      // 正式な名前
      const formal = visible.find(u => u.originalTitle && u.originalTitle !== u.title);
      if (formal) {
        await upFill(page, formal.title);
        await openUp(formal.id);
        const body = await page.locator(`[id="up-${formal.id}"] .up-body`).innerText();
        check(where, '「正式な名前」を出す', body.includes(`正式な名前：${formal.originalTitle}`), body.slice(0, 120));
        check(where, '見出しは短い題のまま', (await text(`[id="up-${formal.id}"] .up-title`)) === formal.title, undefined);
        await upFill(page, '');
      } else skip(where, '「正式な名前」を出す', 'データに、正式な名前が短い題とちがう動きが無い');
      // 締切
      // データに無ければ、締切のある実際の動きを写して、締切をデータの日の10日あと・10日前にしたもので見る（cases.cjs の deadlineUpdate）
      const dueC = await caseOf('締切を「あとN日」で出す', visible.find(u => u.deadline && u.deadline >= today), () => cases.deadlineUpdate(data, today, 10), `${today} より先に締切のある動きが、データに無い`, '#updates');
      const due = dueC.item;
      if (due) {
        await upFill(page, due.title);
        const meta = await text(`[id="up-${due.id}"] .up-meta`);
        // 締切は「締切 12月21日（月）・あと16日」（docs/dates.md）
        check(where, '締切を「あとN日」で出す', meta.includes(forms.deadlineLabel(due.deadline, today)), { meta, want: forms.deadlineLabel(due.deadline, today) });
        await upFill(page, '');
      }
      await dueC.done();
      const pastC = await caseOf('過ぎた締切は「締切 …」と出さない', visible.find(u => u.deadline && u.deadline < today), () => cases.deadlineUpdate(data, today, -10), `${today} より前に締切のある動きが、データに無い`, '#updates');
      const past = pastC.item;
      if (past) {
        await upFill(page, past.title);
        const meta = await text(`[id="up-${past.id}"] .up-meta`);
        check(where, '過ぎた締切は「締切 …」と出さない', !meta.includes('締切 '), meta);
        await upFill(page, '');
      }
      await pastC.done();
      // AI要約の印。AIが要約した動きがデータに無ければ、ふだん外す発表でない実際の動きを写して、AIが要約した印を付けたもので見る
      // （cases.cjs の aiUpdate）。AIが要約していない動きは、データにある（無いときは見ない）
      const aiC = await caseOf('「AI要約」の札は題のすぐあと（ai）', visible.find(u => u.enriched === 'ai'), () => cases.aiUpdate(data), 'データに、AIが要約した動きが無い', '#updates');
      const notAi = visible.find(u => u.enriched !== 'ai');
      for (const [u, want] of [[aiC.item, 1], [notAi, 0]]) {
        if (!u) {
          if (!want) skip(where, '「AI要約」の札は題のすぐあと（AIでない）', 'データに、AIが要約していない動きが無い');
          continue;
        }
        await upFill(page, u.title);
        check(where, `「AI要約」の札は題のすぐあと（${u.enriched}）`, (await page.locator(`[id="up-${u.id}"] .up-title .up-ai`).count()) === want && (await page.locator(`[id="up-${u.id}"] .up-meta .up-ai`).count()) === 0, undefined);
        await upFill(page, '');
        if (want) await aiC.done();
      }
      // ほかの画面から1件を開く（ホームの「きょうの動き」）
      await go('home');
      if (await count('.brief-item')) {
        await page.locator('.brief-item').first().click();
        await page.waitForSelector('section.view[data-view="updates"]');
        // なめらかに動くので、止まるまで待つ。動く長さは、その日の1件めが一覧のどこにあるかで決まる：下のほうにあると、決めた 0.7 秒では
        // まだ動いている途中で、行の上端が画面の下の端のあたりにある（2026-12-11 のデータでは約 5,900px。測るたびに 576〜999px だった）。
        // 開いた行が画面の中にあって、位置が続けて同じになったら読む。そうならなければ、待ちきったあとの位置を読む（下の確かめが失敗する）
        const openRow = () =>
          page.evaluate(() => {
            const b = document.querySelector('.up-h[aria-expanded="true"]');
            if (!b) return null;
            const r = b.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, h: window.innerHeight, y: window.scrollY };
          });
        const inView = o => !!o && o.bottom > 0 && o.top < o.h;
        let open = null;
        for (let last = null, i = 0; i < 40; i++) {
          await page.waitForTimeout(150);
          open = await openRow();
          if (inView(open) && open.y === last) break;
          last = open ? open.y : null;
        }
        check(where, 'ホームから1件を開くと、その件を開いて見える位置まで動く', inView(open), open);
      } else skip(where, 'ホームから1件を開くと、その件を開いて見える位置まで動く', 'ホームの「きょうの動き」に行が無い');

      /* ---------- ウォッチ ---------- */
      {
        if (isOverlay) await closeDock();
        await go('watch');
        const W = '#v-watch';
        const firstText = await text(W);
        check(where, 'ウォッチ：はじめては「はじめに」を出し、変化の欄と数は出さない', (await count(`${W} .w-start`)) === 1 && (await count(`${W} .w-digest`)) === 0 && (await headerCount()) === 0, await headerCount());
        check(where, 'ウォッチ：何のための画面かを1文で', (await text(`${W} .w-start-p`)).includes('前回から動いたことを上にまとめて出します'), await text(`${W} .w-start-p`));
        check(where, 'ウォッチ：「サンプル」と書かない', !firstText.includes('サンプル'), undefined);
        check(
          where,
          'ウォッチ：あらかじめ置いたものはない',
          (await count(`${W} .wm`)) + (await count(`${W} .ws`)) + (await count(`${W} .wd`)) === 0 && (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === null,
          undefined
        );
        // 候補の案件：matters.json の top（無ければ、動きから組み立てた案件の top）
        const suggIds = await page.locator(`${W} .w-start button[id^="wa-"]`).evaluateAll(bs => bs.map(b => b.id.slice(3)));
        const topWant = data.matters ? fileTopIds(data.matters) : derivedTopIds(data.updates.items);
        // 並ぶ順も：次の節目の記録がある案件（これから政府案が決まる予算など）が先。成立したあとの法律ばかりで、それを隠さない
        check(where, 'ウォッチ：候補は、top の付いた動いている案件。次の節目の記録があるものから並ぶ', suggIds.length > 0 && (data.matters ? suggIds.join() === topWant.join() : sameSet(suggIds, topWant)), { suggIds, topWant });
        // 6件より多ければ、残りの数を言うボタン（押すと残りも並び、もう一度押すと、はじめの6件に戻る）
        {
          const allWant = data.matters ? fileTopIds(data.matters, true) : topWant;
          const more = page.locator(`${W} .w-start button[aria-controls="w-sugg"]`);
          if (allWant.length > topWant.length && !(await more.count())) check(where, `ウォッチ：候補が${allWant.length}件のとき、「ほかの${allWant.length - topWant.length}件も見る」がある`, false, 'ボタンが無い');
          else if (allWant.length > topWant.length) {
            const label0 = ((await more.textContent()) || '').trim();
            await more.click();
            await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length === n, [`${W} .w-start #w-sugg button[id^="wa-"]`, allWant.length]);
            const opened = await page.locator(`${W} .w-start #w-sugg button[id^="wa-"]`).evaluateAll(bs => bs.map(b => b.id.slice(3)));
            const label1 = ((await more.textContent()) || '').trim();
            const exp1 = await more.getAttribute('aria-expanded');
            await more.click();
            await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length === n, [`${W} .w-start #w-sugg button[id^="wa-"]`, topWant.length]);
            check(
              where,
              `ウォッチ：候補が${allWant.length}件のとき、はじめの${topWant.length}件のあとに「ほかの${allWant.length - topWant.length}件も見る」。押すと残りも同じ順で並び、もう一度押すと戻る`,
              label0 === `ほかの${allWant.length - topWant.length}件も見る` && opened.join() === allWant.join() && exp1 === 'true' && label1 === `はじめの${topWant.length}件だけにする` && (await more.getAttribute('aria-expanded')) === 'false',
              { label0, opened, label1, exp1 }
            );
          } else if (data.matters) check(where, 'ウォッチ：候補が6件までなら、「ほかのN件も見る」は出さない', (await more.count()) === 0, await more.count());
        }
        // 待ち受けの例：いまのデータで合うものがある2〜3件。合う数の多い順
        const examples = await page.locator(`${W} .w-start button.w-addc:not([id^="wa-"])`).evaluateAll(bs =>
          bs.map(b => [b.querySelector('span').textContent, Number((/^いま(\d+)件$/.exec(b.querySelector('small').textContent) || [0, 0])[1])])
        );
        check(
          where,
          'ウォッチ：待ち受けの例は2〜3件、いまのデータで合うものがある',
          examples.length >= 2 && examples.length <= 3 && examples.every(([p, n], i) => /^.+の補助金が出たら$/.test(p) && n > 0 && (i === 0 || examples[i - 1][1] >= n)),
          examples
        );
        await noOverflow('watch（はじめて）');
        await shot('watch-start');

        // 1. 候補の案件を足す → その案件まで動いて、フォーカスが移る
        const mid = suggIds[0];
        const mfile = data.matters ? data.matters.items.find(m => m.id === mid) : null;
        await page.click(`[id="wa-${mid}"]`);
        await page.waitForSelector(`[id="wm-${mid}"]`);
        await page.waitForTimeout(900);
        const card = `[id="wm-${mid}"]`;
        const pos = await page.evaluate(id => {
          const el = document.getElementById(id);
          const r = el.getBoundingClientRect();
          return { top: Math.round(r.top), h: innerHeight, focus: document.activeElement === el };
        }, `wm-${mid}`);
        check(where, 'ウォッチ：候補を押すと、足した案件まで動いて、フォーカスを移す', pos.top >= 0 && pos.top < pos.h * 0.7 && pos.focus, pos);
        check(where, 'ウォッチ：足すと「はじめに」は消え、前回からの変化の欄になる', (await count(`${W} .w-start`)) === 0 && (await count('#w-digest')) === 1, undefined);
        // 変わったことは、ページにひとつの読み上げの場所（#ykSay）で、1文だけ言う。欄そのものは読み上げの場所にしない（2度読ませない）
        check(where, 'ウォッチ：前回からの変化の欄そのものは、読み上げの場所ではない', (await count('#w-digest[aria-live]')) === 0 && (await count('#w-digest [aria-live]')) === 0, undefined);
        const trackSteps = await count(`${card} ol.life > li`);
        check(where, 'ウォッチ：案件の段階の線と「いま」', (mfile ? trackSteps === mfile.steps.length : trackSteps >= 1) && (await count(`${card} ol.life > li[aria-current="step"]`)) === 1, trackSteps);
        if (mfile && mfile.open && mfile.open.length) {
          const qchips = await page.locator(`${card} .tk-q .qchip`).evaluateAll(bs => bs.map(b => b.className.replace('qchip', '').trim()));
          check(where, 'ウォッチ：まだ決まっていないことを、段階の下に札で（塗り＝未定と発表、点線＝書かれていない）', JSON.stringify(qchips) === JSON.stringify(mfile.open.map(o => o.basis)), qchips);
        } else {
          // 候補の1つめの案件に無ければ、まだ決まっていないことのある実際の動いている案件（無ければ、動いている案件に、次の段階で決まる点を
          // 2つ足したもの）を写して候補のいちばん前に置いた、作った場合の文脈で見る（cases.cjs の openMatter）。ウォッチを空にして、その候補を押す
          const omC = await caseOf('ウォッチ：まだ決まっていないことを、段階の下に札で', null, () => cases.openMatter(data), `候補の1つめの案件（${mid}）に、まだ決まっていないことが無い`, '#watch', async () => {
            await page.evaluate(() => localStorage.removeItem('yukue.watch'));
            await page.reload();
            await page.waitForSelector(`${W} .w-start`);
            if (isOverlay) await closeDock();
          });
          const om = omC.item;
          if (om) {
            await page.click(`[id="wa-${om.id}"]`);
            await page.waitForSelector(`[id="wm-${om.id}"]`);
            const qchips = await page.locator(`[id="wm-${om.id}"] .tk-q .qchip`).evaluateAll(bs => bs.map(b => b.className.replace('qchip', '').trim()));
            check(where, 'ウォッチ：まだ決まっていないことを、段階の下に札で（塗り＝未定と発表、点線＝書かれていない）', JSON.stringify(qchips) === JSON.stringify(om.open.map(o => o.basis)), qchips);
          }
          await omC.done();
        }
        // 2. 中身を開く
        const openBtn = page.locator(`${card} .wm-open`);
        check(where, 'ウォッチ：中身は、はじめは閉じている', (await openBtn.getAttribute('aria-expanded')) === 'false' && !(await page.locator(`[id="wlog-${mid}"]`).isVisible()), undefined);
        await openBtn.click();
        const more = await page.locator(`[id="wlog-${mid}"]`).innerText();
        check(
          where,
          'ウォッチ：開くと、内容・まだ決まっていないこと・次の節目・これまでの経過・ウォッチをやめる',
          (await openBtn.getAttribute('aria-expanded')) === 'true' && ['内容', 'まだ決まっていないこと', '次の節目', 'これまでの経過', 'ウォッチをやめる'].every(w => more.includes(w)),
          more.slice(0, 200)
        );
        if (mfile) check(where, 'ウォッチ：これまでの経過は、出来事の数だけ', (await count(`${card} .wm-ev > li`)) === mfile.events.length, await count(`${card} .wm-ev > li`));
        await noOverflow('watch（案件を開く）');

        // 3. 書いた言葉から、待ち受けを保存する（下書きの札を1つはずしてから）
        const [exPhrase, exHits] = examples[0] || ['GXの補助金が出たら', 0];
        await page.fill('#standInput', exPhrase);
        await page.press('#standInput', 'Enter');
        await page.waitForSelector(`${W} .w-draft`);
        const draftChips = page.locator(`${W} .w-draft .chips button`);
        const nChips = await draftChips.count();
        check(where, '待ち受け：書いた言葉を、条件の札にする', nChips >= 2, await page.locator(`${W} .w-draft`).innerText());
        check(where, '待ち受け：いま合うものの数（例の数と同じ）', (await text(`${W} .w-draft .cap`)) === `いまのデータで、この条件に合うものは${exHits}件です。`, await text(`${W} .w-draft .cap`));
        check(where, '待ち受け：下書きができたら「保存する」にフォーカス', (await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim())) === '保存する', undefined);
        const lastChip = await draftChips.last().getAttribute('aria-label');
        await draftChips.last().click();
        check(
          where,
          '待ち受け：札を押すと、その条件をはずす',
          (await draftChips.count()) === nChips - 1 && /をはずす$/.test(lastChip) && (await page.evaluate(() => !!document.activeElement.closest('.w-draft'))),
          lastChip
        );
        await page.click(`${W} .w-draft button:has-text("保存する")`);
        await page.waitForSelector(`${W} .ws`);
        await page.waitForTimeout(900);
        const ws = await page.evaluate(() => {
          const el = document.querySelector('#v-watch .ws');
          const r = el.getBoundingClientRect();
          return { id: el.id, top: Math.round(r.top), h: innerHeight, focus: document.activeElement === el, text: el.innerText };
        });
        check(where, '待ち受け：保存すると、その待ち受けまで動いて、フォーカスを移す', ws.focus && ws.top >= 0 && ws.top < ws.h * 0.7, { top: ws.top, h: ws.h, focus: ws.focus });
        const whys = await page.locator(`[id="${ws.id}"] .whit .w-why`).allInnerTexts();
        check(where, '待ち受け：いま合うものと、合った理由', /いま合うもの \d+件/.test(ws.text) && whys.length >= 1 && whys.every(w => w.trim().length > 0), whys.slice(0, 2));
        const savedW = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
        check(where, '待ち受け：この端末に保存する（yukue.watch）', !!savedW && savedW.conds.length === 1 && savedW.matters.length === 1 && savedW.matters[0].id === mid, savedW && savedW.conds);

        // 4. 制度をさがす（Jグランツ）で、締切をウォッチする
        // 締切をウォッチしたものの、ウォッチの締切の札（jgTile）と、チャットの「締切が近いものは？」の答え（jgChat）。実データでも作った場合でも同じ確かめ
        const jgTile = async (jg, jgLeft) => {
          const tile = await page.evaluate(() => {
            const t = document.querySelector('#v-watch .wd');
            const shown = el => [...el.childNodes].filter(n => !(n.classList && n.classList.contains('sr'))).map(n => n.textContent).join('');
            return t && { title: t.querySelector('.w-row-t').textContent, left: shown(t.querySelector('.wd-left')), bar: !!t.querySelector('.wd-bar i'), links: [...t.querySelectorAll('a')].map(a => a.getAttribute('href')) };
          });
          // 締切より前に済ませる手順の期限のある制度と同じ補助金なら、大きな数はその期限まで。期限を過ぎていれば「依頼済みの人だけ」
          const same = data.programs.find(p => (p.cutoffs || []).length && p.status !== 'closed' && [p.link, ...(p.sources || [])].some(l => l && (l.url || '').includes('/subsidy/' + jg.id.slice(3))));
          const cuts = same ? [...same.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1)) : [];
          const nextCut = cuts.find(c => c.date >= today);
          const passedCut = cuts.filter(c => c.date < today).pop();
          const cutLeft = nextCut ? daysUntil(today, nextCut.date) : null;
          const leftWant = nextCut ? (cutLeft > 0 ? `あと${cutLeft}日` : 'きょうまで') : passedCut ? '依頼済みの人だけ' : jgLeft > 0 ? `あと${jgLeft}日` : 'きょうまで';
          check(where, '締切：残りの日数を大きく、棒と、リンク', !!tile && tile.title === jg.title && tile.left === leftWant && tile.bar && tile.links.every(h => h.startsWith('https://')), { tile, leftWant });
        };
        const jgChat = async jg => {
          await openDock();
          const before = await count('.dock .msg.ai');
          await page.fill('#q', '締切が近いものは？');
          await page.keyboard.press('Enter');
          await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelectorAll('.dock .msg.ai .act').length > 0, before, { timeout: 15000 });
          await page.waitForTimeout(300);
          const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
          check(where, 'チャット：ウォッチしている締切を、近い順に答える', ans.includes('ウォッチしている締切は1件です') && ans.includes(jg.title), ans.slice(0, 120));
          if (isOverlay) await closeDock();
        };
        /** 受付中の補助金（Jグランツ）の一覧で、締切をウォッチできるカードの1つめ（{ id: 'jg-…', title }） */
        const jgFirst = () =>
          page.evaluate(() => {
            const b = [...document.querySelectorAll('#v-find .prog .prog-act button')].find(x => x.textContent.includes('締切をウォッチ'));
            const art = b && b.closest('.prog');
            return art ? { id: art.id, title: art.querySelector('.prog-name').textContent } : null;
          });
        /** そのカードの「締切をウォッチ」を押して、押した状態を伝えるかを見る。返すのは、締切まであと何日か */
        const jgWatch = async (jg, items) => {
          const g = items.find(x => 'jg-' + x.id === jg.id);
          const btn = page.locator(`[id="${jg.id}"] .prog-act button`);
          await btn.click();
          check(where, '制度をさがす：締切をウォッチ（押した状態を伝える）', (await btn.getAttribute('aria-pressed')) === 'true' && (await btn.innerText()).trim() === 'ウォッチ中', await btn.innerText());
          return g ? daysUntil(today, g.end) : null;
        };
        await go('find');
        await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
        const jg = cases.real(await jgFirst());
        let jgLeft = null;
        if (jg) {
          cases.ran(where, '制度をさがす：Jグランツの締切をウォッチ（と、ウォッチの締切の札・チャットの締切の答え）', { id: jg.id.slice(3) });
          jgLeft = await jgWatch(jg, data.jgrants.items);
        } else {
          // データの日に受付中の補助金が無ければ、作った補助金（cases.cjs の openGrant）を答える文脈で、締切をウォッチし、
          // ウォッチの締切の札とチャットの答えまでを、続けて見る（この文脈のウォッチには、締切を足さない）
          const jgC = await caseOf(
            '制度をさがす：Jグランツの締切をウォッチ（と、ウォッチの締切の札・チャットの締切の答え）',
            null,
            () => cases.openGrant(data, today),
            `${today} に受付中で締切のある補助金が、データに無い`,
            '#find',
            () => page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")')
          );
          if (jgC.files) {
            const jgB = { id: 'jg-' + jgC.item.id, title: jgC.item.title };
            await page.fill('#jgQ', jgC.item.title);
            await page.waitForSelector(`[id="${jgB.id}"] .prog-act button`, { timeout: 8000 }).catch(() => undefined);
            const left = await jgWatch(jgB, jgC.files['programs/jgrants.json'].items);
            await page.fill('#jgQ', '');
            await go('watch');
            if (isOverlay) await closeDock();
            await jgTile(jgB, left);
            await jgChat(jgB);
          }
          await jgC.done();
        }
        await page.click('#v-find .seg button:has-text("すべての制度")');
        await go('watch');
        if (jg) await jgTile(jg, jgLeft);

        // 5. 分野をまとめて追う → ホームにその分野の動き
        for (const name of ['社会保障', '産業・エネルギー']) await page.click(`#w-follow .chips[aria-label="追う分野"] button:has-text("${name}")`);
        check(where, '分野をまとめて追う：押した状態を伝える', (await count('#w-follow .chips[aria-label="追う分野"] button[aria-pressed="true"]')) === 2, undefined);
        // メールやアプリへのお知らせはない（押せないボタンは置かず、1行で言う）
        const notify = await text('#w-follow .w-notify-t');
        check(where, 'お知らせは、サイトを開いたときだけ（メール・アプリは無いと言う）', notify.includes('このサイトを開いたときに出します') && notify.includes('メールやアプリへのお知らせはありません') && (await count('#w-follow button:disabled')) === 0, notify);
        await go('home');
        const followTitles = (await page.locator('.home-follow .rows .row .row-t').allInnerTexts()).map(t => t.trim());
        const followWant = ['social', 'industry'].flatMap(t => pickByTheme(data.updates.items, t, 1, today)).map(u => u.title.trim());
        check(where, 'ホーム：追っている分野の、直近14日で重要度の高い動き', JSON.stringify(followTitles) === JSON.stringify(followWant), { followTitles, followWant });

        // 6. 前回見たのを60日前にして読み込み直す → 変化の数が、ウォッチ・ナビ・ホームでそろう
        const back = new Date(NOW_MS - 60 * 86400000).toISOString();
        await page.evaluate(iso => {
          const w = JSON.parse(localStorage.getItem('yukue.watch'));
          w.seen = iso;
          localStorage.setItem('yukue.watch', JSON.stringify(w));
        }, back);
        await page.evaluate(() => {
          window.location.hash = 'watch';
        });
        await page.reload();
        await page.waitForSelector('section.view[data-view="watch"]');
        if (isOverlay) await closeDock();
        const n = Number(await text('#w-digest .wg-n b'));
        check(where, 'ウォッチ：前回見たときからの変化を数える', n >= 1, n);
        const parts = await page.evaluate(() => [...document.querySelectorAll('#w-digest .wg-n, #w-digest .rows, #w-digest .d-act')].map(e => e.className));
        check(where, 'ウォッチ：数 → 変化の一覧 → 「確認しました」の順', JSON.stringify(parts) === JSON.stringify(['wg-n', 'rows', 'd-act']) && (await count('#w-digest .rows .row')) === n, parts);
        check(where, 'ウォッチ：数は読み上げでも伝わる', (await text('#w-digest p.sr')).includes(`${n}件の変化があります`), undefined);
        check(where, 'ウォッチ：変化の数は、ナビ（狭い画面は目のアイコンの点）と同じ', (await headerCount()) === n, { header: await headerCount(), n });
        const seenDay = jst(back).ymd;
        if (mfile && mfile.events.some(e => e.date > seenDay)) check(where, 'ウォッチ：前回からの出来事に「新」の印', (await count(`${card} .pill-n`)) >= 1, undefined);
        await noOverflow('watch（変化あり）');
        await shot('watch-changes');
        await go('home');
        const homeSmall = await page.locator('.home-low section').nth(0).locator('.home-sh-n').innerText();
        check(where, 'ホーム：ウォッチ中の動きの数も同じ', homeSmall === `前回見たときからの変化 ・ ${n}件` && (await page.locator('#homeWatchRows .row').count()) === Math.min(3, n), homeSmall);
        // チャット：「締切が近いものは？」（作った場合は、上で見た）
        if (jg) await jgChat(jg);

        // 7. 「確認しました」で0件に。読み込み直しても残る
        await go('watch');
        await page.click('#w-digest button:has-text("確認しました")');
        check(
          where,
          'ウォッチ：「確認しました」で、変化の数を0にする',
          (await text('#w-digest .wg-n b')) === '0' && (await count('#w-digest .wg-calm')) === 1 && (await headerCount()) === 0 && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'w-digest',
          await text('#w-digest')
        );
        const seenNow = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).seen);
        check(where, 'ウォッチ：見た時刻を保存する', seenNow > back, seenNow);
        await page.reload();
        await page.waitForSelector('section.view[data-view="watch"]');
        if (isOverlay) await closeDock();
        check(
          where,
          'ウォッチ：読み込み直しても残る（案件・待ち受け・締切・0件）',
          (await count(card)) === 1 && (await count(`[id="${ws.id}"]`)) === 1 && (await count('#v-watch .wd')) === (jg ? 1 : 0) && (await text('#w-digest .wg-n b')) === '0' && (await headerCount()) === 0,
          undefined
        );
        // 政策の動きにも「ウォッチ中」の印
        const watchedUp = (mfile ? [...(mfile.updateIds || []), ...mfile.events.map(e => e.updateId)] : [mid]).find(id => id && data.updates.items.some(u => u.id === id && !u.noise));
        if (watchedUp) {
          await go('updates');
          await upFill(page, data.updates.items.find(u => u.id === watchedUp).title);
          check(where, '政策の動き：ウォッチしている案件に「ウォッチ中」の印', (await page.locator(`[id="up-${watchedUp}"] .up-meta .w-on`).count()) === 1, watchedUp);
          await upFill(page, '');
        } else skip(where, '政策の動き：ウォッチしている案件に「ウォッチ中」の印', `ウォッチした案件（${mid}）の動きが、政策の動きに無い`);
        // チャット（実データ）：種類だけが題と重なる「AIの補助金が決まったら教えて」は、題に「補助金」がある案件を足さず、待ち受けに足す。
        // 名前として似ているかは、種類・ありふれたことばでない字（AI）が題に重なるときだけ数える（chat/watch.ts の nameScorer）。
        // 題に「補助金」がある案件・段階の付いた動きが無ければ、この答えは確かめにならないので、題に「補助金」がある案件を作り（cases.cjs の titledMatter）、
        // ウォッチをこの文脈から写した、作った場合の文脈で聞く
        {
          const PH = 'AIの補助金';
          const what = `チャット（実データ）：「${PH}が決まったら教えて」は、題に「補助金」がある案件をウォッチに足さず、待ち受けに足す`;
          const withWord = [...(data.matters ? data.matters.items : []), ...data.updates.items.filter(u => u.stage && !u.noise)].map(x => x.title).filter(t => t && t.includes('補助金'));
          const wordC = await caseOf(what, withWord.length ? { id: withWord[0] } : null, () => cases.titledMatter(data, '補助金', ['AI']), '題に「補助金」がある案件・段階の付いた動きが、データに無い', '#watch');
          if (wordC.files) withWord.push(wordC.item.title);
          if (wordC.item) {
            const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
            const was = await kept();
            await openDock();
            const before = await count('.dock .msg.ai');
            await page.fill('#q', `${PH}が決まったら教えて`);
            await page.keyboard.press('Enter');
            await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelector('.dock .msgs[aria-busy="false"]'), before, { timeout: 15000 });
            const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
            const now = await kept();
            check(
              where,
              what,
              ans.split('\n')[0] === `待ち受けに足しました：「${PH}」` && !ans.includes('ウォッチに足しました') && JSON.stringify(now.matters) === JSON.stringify(was.matters) && now.conds.some(c => c.q === PH),
              { answer: ans.split('\n')[0], matters: now.matters.map(m => m.id), titles: withWord.slice(0, 2) }
            );
            if (isOverlay) await closeDock();
          }
          await wordC.done();
        }
        // チャット（実データ）：ふつうのことば（「支援」）だけが題と重なる「子育ての支援が決まったら教えて」は、話題（子育て）の無い案件を足さない。
        // 待ち受けに足すか、どの案件か分からないと言う（chat/watch.ts の nameScorer：「の」の前の話題も題に要る）。
        // 題に「支援」があり「子育て」が無い案件・段階の付いた動きが無ければ、この答えは確かめにならないので、そういう案件を作り（cases.cjs の titledMatter）、
        // 作った場合の文脈で聞く
        {
          const PH = '子育ての支援';
          const what = `チャット（実データ）：「${PH}が決まったら教えて」は、題に「子育て」の無い案件をウォッチに足さない（待ち受けに足すか、分からないと言う）`;
          const titles = [...(data.matters ? data.matters.items : []), ...data.updates.items.filter(u => u.stage && !u.noise)].map(x => x.title).filter(Boolean);
          const withWord = titles.filter(t => t.includes('支援') && !t.includes('子育'));
          const wordC = await caseOf(what, withWord.length ? { id: withWord[0] } : null, () => cases.titledMatter(data, '支援', ['子育']), '題に「支援」があり「子育て」が無い案件・段階の付いた動きが、データに無い', '#watch');
          if (wordC.files) withWord.push(wordC.item.title);
          if (wordC.item) {
            const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')));
            const was = await kept();
            await openDock();
            const before = await count('.dock .msg.ai');
            await page.fill('#q', `${PH}が決まったら教えて`);
            await page.keyboard.press('Enter');
            await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelector('.dock .msgs[aria-busy="false"]'), before, { timeout: 15000 });
            const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
            const now = await kept();
            const line = ans.split('\n')[0];
            // 足したなら、題に「子育て」がある案件だけ（そういう案件がデータにあれば、それは正しい答え）
            const added = /^ウォッチに足しました：「(.*)」$/.exec(line);
            const ok = added
              ? added[1].includes('子育')
              : (line === `待ち受けに足しました：「${PH}」` || line.startsWith('どの案件のことか、分かりませんでした。')) && JSON.stringify(now.matters) === JSON.stringify(was.matters);
            check(where, what, ok, { answer: line, matters: now.matters.map(m => m.id), titles: withWord.slice(0, 2) });
            if (isOverlay) await closeDock();
          }
          await wordC.done();
        }

        // 8. マイページで、ウォッチをすべて消す（2回押す）
        await go('me');
        await page.click('#v-me button:has-text("ウォッチをすべて消す")');
        check(where, 'ウォッチを消す前に、もう一度たしかめる', (await count('#v-me button:has-text("もう一度押すと、ウォッチが消えます")')) === 1 && (await page.evaluate(() => localStorage.getItem('yukue.watch'))) !== null, undefined);
        await page.click('#v-me button:has-text("もう一度押すと、ウォッチが消えます")');
        check(
          where,
          'ウォッチをすべて消す',
          (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === null && (await text('#v-me .f-save:has-text("ウォッチ")')) === 'ウォッチを、すべて消しました' && (await count('#v-me button:has-text("ウォッチをすべて消す"):disabled')) === 1,
          undefined
        );
        await go('watch');
        check(where, 'ウォッチ：消したあとは「はじめに」に戻る', (await count(`${W} .w-start`)) === 1 && (await headerCount()) === 0, undefined);

        // 9. まだウォッチしていない案件を、アドレスで指して開く（さがした結果などから来たとき）
        if (data.matters && data.matters.items.length) {
          // 候補のボタンに並ばない案件でも開けること（一覧のいちばん後ろの案件でためす）
          const pm = data.matters.items[data.matters.items.length - 1];
          const openAt = async id => {
            await page.evaluate(h => {
              window.location.hash = h;
            }, 'watch/' + encodeURIComponent(id));
            await page.waitForSelector(`article[id="wa-${id}"]`);
            await page.waitForTimeout(150);
          };
          await openAt(pm.id);
          const pv = `article[id="wa-${pm.id}"]`;
          check(
            where,
            'ウォッチ：まだウォッチしていない案件をアドレスで開くと、その中身をいちばん上に出す',
            (await count(`[id="wa-${pm.id}"]`)) === 1 &&
              (await text(`${pv} .wm-title`)) === pm.title &&
              (await count(`${pv} ol.life > li`)) === pm.steps.length &&
              (await count(`${pv} .wm-more:not([hidden])`)) === 1 &&
              (await count(`${pv} button:has-text("ウォッチする")`)) >= 1 &&
              (await page.evaluate(id => document.activeElement && document.activeElement.id === 'wa-' + id, pm.id)) &&
              (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === null,
            { title: await text(`${pv} .wm-title`), focus: await page.evaluate(() => document.activeElement && document.activeElement.id) }
          );
          await noOverflow('watch（まだウォッチしていない案件）');
          await shot('watch-preview');
          await page.click(`${pv} .up-acts button:has-text("閉じる")`);
          await page.waitForSelector(pv, { state: 'detached' });
          check(where, 'ウォッチ：「閉じる」で、いつものウォッチに戻る', (await page.evaluate(() => location.hash)) === '#watch' && (await count(`${W} .w-start`)) === 1, await page.evaluate(() => location.hash));
          await openAt(pm.id);
          await page.click(`${pv} .wm-acts button:has-text("ウォッチする")`);
          await page.waitForSelector(`article[id="wm-${pm.id}"]`);
          check(
            where,
            'ウォッチ：そのカードの「ウォッチする」で、追っている案件に入る',
            (await count(pv)) === 0 &&
              (await page.evaluate(() => location.hash)) === '#watch' &&
              (await page.evaluate(id => JSON.parse(localStorage.getItem('yukue.watch')).matters.some(m => m.id === id), pm.id)),
            await page.evaluate(() => location.hash)
          );
          // ウォッチしている案件を指したときは、追っている案件のカードまで動かす（上には出さない）
          await go('home');
          await page.evaluate(h => {
            window.location.hash = h;
          }, 'watch/' + encodeURIComponent(pm.id));
          await page.waitForSelector(`article[id="wm-${pm.id}"]`);
          await page.waitForTimeout(150);
          check(
            where,
            'ウォッチ：ウォッチしている案件をアドレスで開くと、そのカードまで動かす',
            (await count(`[id="wa-${pm.id}"]`)) === 0 && (await page.evaluate(id => document.activeElement && document.activeElement.id === 'wm-' + id, pm.id)),
            await page.evaluate(() => document.activeElement && document.activeElement.id)
          );
          // もとに戻す
          await page.evaluate(() => {
            localStorage.removeItem('yukue.watch');
            window.location.hash = 'home';
          });
          await page.reload();
          await page.waitForSelector('section.view[data-view="home"]');
          if (isOverlay) await closeDock();
        } else skip(where, 'ウォッチ：まだウォッチしていない案件を、アドレスで指して開く', 'データに、案件が無い');
      }

      /* ---------- 制度をさがす ---------- */
      await go('find');
      const names = () => page.locator('#v-find .prog-name').allInnerTexts();
      const allNames = await names();
      check(where, 'すべての制度', allNames.length === data.programs.length, allNames.length);
      check(where, '設定がないときは「あなたに合う制度」を出さない', (await count('#v-find .seg button:has-text("あなたに合う制度")')) === 0, undefined);
      check(where, '設定がないときは、段階の印を出さない', (await count('#v-find .fd-lv')) === 0, undefined);
      await page.click('#v-find .chips[aria-label="立場"] button:has-text("NPO・団体")');
      check(where, '立場で絞る', (await names()).length === data.programs.filter(p => p.aud.includes('npo')).length, await names());
      await page.click('#v-find .chips[aria-label="立場"] button:has-text("すべて")');
      check(where, '制度をさがす：「サンプル」と書かない', !(await text('#v-find')).includes('サンプル'), undefined);
      // 例でためす：子育て中の会社員（設定がまだの人への案内は、狭い画面（760px 未満）では1行にたたんであるので、開いてから押す。
      // 広い画面では、はじめから開いている）
      if (size.width < 760) {
        check(where, '設定がないときの案内は、1行にたたんである（押すと開く）', (await page.locator('#v-find .fd-invite-t[aria-expanded="false"]').count()) === 1 && !(await page.locator('#v-find .fd-invite-b').isVisible()), undefined);
        await page.click('#v-find .fd-invite-t');
      } else check(where, '設定がないときの案内は、広い画面でははじめから開いている（押すとたためる）', (await page.locator('#v-find .fd-invite-t[aria-expanded="true"]').count()) === 1 && (await page.locator('#v-find .fd-invite-b').isVisible()), undefined);
      await page.click('#v-find button:has-text("例でためす：子育て中の会社員")');
      await page.waitForSelector('#v-find .seg button[aria-pressed="true"]:has-text("あなたに合う制度")');
      const person = await names();
      check(where, '例（会社員）：あなたに合う制度が上に並ぶ', person[0] === '児童手当' && person.length === data.programs.length, person.slice(0, 4));
      // 並べ方：段階 → 動くべき日の近い順（先に済ませる手順の期限がまだなら、その日。なければ締切）
      //   → 締切のないもの → 先の手順の期限を過ぎたもの → 受付が終わったもの・締切を過ぎたもの → データの順。数や条件は年ごとに変わるので、画面のなかのつじつまを見る
      const LVS = ['high', 'when', 'later', 'maybe', 'no'];
      const progOf = id => data.programs.find(p => p.id === id);
      const isOverP = p => p.status === 'closed' || (!!p.deadline && p.deadline < today);
      const cutsOf = p => (isOverP(p) ? [] : (p.cutoffs || []).map(c => c.date).sort());
      const isCutPastP = p => cutsOf(p).some(d => d < today);
      const actByP = p => cutsOf(p).find(d => d >= today) || p.deadline;
      const dueRank = p => (isOverP(p) ? 3 : isCutPastP(p) ? 2 : p.deadline ? 0 : 1);
      const cardOrder = () =>
        page.evaluate(lvs => [...document.querySelectorAll('#v-find .fd-card')].map(a => ({ id: a.id.slice(5), lv: lvs.find(l => a.classList.contains(l)) || '', over: a.classList.contains('over') })), LVS);
      const inOrder = list =>
        list.every((x, i) => {
          if (!i) return true;
          const a = list[i - 1];
          const pa = progOf(a.id);
          const pb = progOf(x.id);
          if (a.lv !== x.lv) return LVS.indexOf(a.lv) < LVS.indexOf(x.lv);
          if (dueRank(pa) !== dueRank(pb)) return dueRank(pa) < dueRank(pb);
          if (dueRank(pa) === 0 && actByP(pa) !== actByP(pb)) return actByP(pa) < actByP(pb);
          return data.programs.indexOf(pa) < data.programs.indexOf(pb);
        });
      const pOrder = await cardOrder();
      check(where, '例（会社員）：並べ方（段階 → 締切の近い順 → データの順）', pOrder.length === data.programs.length && inOrder(pOrder), pOrder.map(x => `${x.lv}:${x.id}`));
      check(where, '受付が終わった制度・締切を過ぎた制度だけに「終わった」印', pOrder.every(x => x.over === isOverP(progOf(x.id))), pOrder.filter(x => x.over).map(x => x.id));
      // 段階ごとの数（絞りこみの札）
      const chipCount = async lv => Number(await page.locator(`#v-find .fd-chips button:has(.fd-mk.${lv}) b`).innerText());
      const pCounts = {};
      for (const lv of LVS) pCounts[lv] = await chipCount(lv);
      check(
        where,
        '段階ごとの数：合計は制度の数、カードの印と同じ',
        LVS.reduce((n, lv) => n + pCounts[lv], 0) === data.programs.length && LVS.every(lv => pCounts[lv] === pOrder.filter(x => x.lv === lv).length) && Number(await text('#v-find .fd-chips button.all b')) === data.programs.length,
        pCounts
      );
      const pick = LVS.find(lv => lv !== 'high' && lv !== 'no' && pCounts[lv] > 0) || 'high';
      await page.click(`#v-find .fd-chips button:has(.fd-mk.${pick})`);
      check(
        where,
        `段階で絞る（${pick}）：押した状態を伝え、その段階のカードだけ`,
        (await page.locator(`#v-find .fd-chips button:has(.fd-mk.${pick})`).getAttribute('aria-pressed')) === 'true' && (await count('#v-find .fd-card')) === pCounts[pick] && (await count(`#v-find .fd-card.${pick}`)) === pCounts[pick],
        await count('#v-find .fd-card')
      );
      await page.click('#v-find .fd-chips button.all');
      check(where, '例（会社員）：対象外は折りたたむ', (await text('#v-find details.more summary')) === `対象外の見込みの制度（${pCounts.no}件）` && pCounts.no >= 1, await text('#v-find details.more summary'));
      check(where, 'めやすであることを、一覧の上に1回だけ', (await count('#v-find .fd-note')) === 1 && (await text('#v-find .fd-note')).includes('担当の窓口が決めます'), undefined);
      const highNames = () => page.locator('#v-find .fd-card.high .prog-name').allInnerTexts();
      const audOf = name => (data.programs.find(p => p.name === name) || { aud: [] }).aud;
      check(where, '例（会社員）：判定の段階が付く', (await count('#v-find .fd-lv')) === data.programs.length && pCounts.high >= 1, pCounts.high);
      check(where, '例（会社員）：対象の可能性が高いのは、個人・子育て世帯向けの制度だけ', (await highNames()).every(n => audOf(n).some(a => a === 'person' || a === 'family')), await highNames());
      check(where, '設定の要約', (await text('#v-find .pf-bar')).includes('個人 ・ 東京都 ・ 子ども：小・中学生 ・ 会社員・公務員'), await text('#v-find .pf-bar'));
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.profile')));
      check(where, '設定はこのブラウザーに保存する（yukue.profile）', saved && saved.kind === 'person' && saved.pref === '東京都', saved);
      // カード：理由は3つまで。くわしい条件・自分で確かめること・公式ページ（確かめた日）・申請のしかたは、1回押すと開く
      // 確かめた日は、文と一覧の日の形（「12月2日（水）」。年がちがえば年から：docs/dates.md）
      const fullDate = ymd => forms.dayText(ymd, today);
      const cards = await page.evaluate(() => [...document.querySelectorAll('#v-find .fd-card')].map(a => ({ id: a.id.slice(5), ticks: a.querySelectorAll('.fd-ticks li').length, more: !!a.querySelector('.fd-tmore') })));
      check(where, 'カード：理由は3つまで見せる', cards.every(c => c.ticks <= 3), cards.filter(c => c.ticks > 3));
      const cp = data.programs.find(p => p.id === pOrder[0].id);
      const card = `[id="prog-${cp.id}"]`;
      check(where, 'カード：金額を大きく、締切か受付の状態', (await text(`${card} .fd-amt`)).startsWith(cp.amt) && (await count(`${card} .prog-top .fd-due, ${card} .prog-top .st`)) === 1, await text(`${card} .prog-top`));
      const tab = name => page.locator(`${card} .fd-tabs button:has-text("${name}")`);
      await tab('くわしい条件').click();
      check(
        where,
        'カード：くわしい条件（公式ページに書かれている条件）',
        (await tab('くわしい条件').getAttribute('aria-expanded')) === 'true' && (await count(`${card} .fd-pane ul li`)) === (cp.criteria || []).length && (await text(`${card} .fd-pane`)).includes(cp.who),
        await count(`${card} .fd-pane ul li`)
      );
      await noOverflow('find（カードを開く）');
      await shot('find-card');
      if ((cp.confirm || []).length) {
        await tab('自分で確かめること').click();
        check(where, 'カード：自分で確かめること', (await count(`${card} .fd-pane li`)) === new Set(cp.confirm).size && (await tab('くわしい条件').getAttribute('aria-expanded')) === 'false', undefined);
      } else skip(where, 'カード：自分で確かめること', `はじめの制度（${cp.id}）に、自分で確かめることが無い`);
      await tab('公式ページ').click();
      const srcLinks = await page.locator(`${card} .fd-pane a.srcl`).evaluateAll(as => as.map(a => ({ href: a.getAttribute('href'), target: a.getAttribute('target') })));
      const wantSrc = new Set([...(cp.sources || []), cp.link].map(l => l.url).filter(u => u.startsWith('https://'))).size;
      check(
        where,
        'カード：公式ページ（新しいタブ）と、確かめた日',
        srcLinks.length === wantSrc && srcLinks.every(l => l.href.startsWith('https://') && l.target === '_blank') && (await text(`${card} .fd-checked`)) === `公式ページで確かめた日：${fullDate(cp.checkedAt)}`,
        { srcLinks, checked: await text(`${card} .fd-checked`) }
      );
      await tab('申請のしかた').click();
      check(where, 'カード：申請のしかた', (await text(`${card} .fd-pane`)).includes(cp.apply ? cp.apply.where : '公式ページで確かめてください'), undefined);
      await tab('申請のしかた').click();
      check(where, 'カード：もう一度押すと閉じる', (await count(`${card} .fd-pane`)) === 0, undefined);
      await noOverflow('find（あなたに合う制度）');
      await shot('find-match');
      // 設定を消して、もう1つの例
      await go('me');
      const tally = (await page.locator('#v-me .fd-tally li b').allInnerTexts()).map(Number);
      check(where, 'マイページ：段階ごとの数（制度をさがすと同じ）', JSON.stringify(tally) === JSON.stringify(LVS.map(lv => pCounts[lv])), tally);
      check(where, 'マイページ：設定はこのブラウザーの中にだけあると書く', (await text('#v-me .fd-store')).includes('このブラウザーの中にだけあります'), undefined);
      check(where, 'マイページ：「サンプル」と書かない', !(await text('#v-me')).includes('サンプル'), undefined);
      await page.click('#v-me .fd-store button:has-text("すべて消す")');
      check(where, '消す前に、もう一度たしかめる', (await count('#v-me button:has-text("もう一度押すと、すべて消えます")')) === 1 && (await page.evaluate(() => localStorage.getItem('yukue.profile'))) !== null, undefined);
      await page.click('#v-me button:has-text("もう一度押すと、すべて消えます")');
      check(
        where,
        'すべて消す（このサイトが保存したもの：設定・申請の記録・ウォッチ・パネルの開け閉めなど）',
        (await page.evaluate(() => Object.keys(localStorage).every(k => !k.startsWith('yukue.')))) && (await text('#v-me .fd-store .f-save')).startsWith('すべて消しました。'),
        await text('#v-me .fd-store .f-save')
      );
      await page.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
      check(where, 'マイページ：保存したことを伝える', (await text('#v-me .me-card .f-save')) === 'このブラウザーに保存しました', await text('#v-me .me-card .f-save'));
      check(where, 'マイページ：事業者の項目が出る', (await page.locator('#pf-staff').inputValue()) === '3' && (await page.locator('#pf-years').inputValue()) === '2', undefined);
      // 答えると分かること：設定がまだの項目を、マイページのその項目へのリンクで
      await page.fill('#pf-staff', '');
      await go('find');
      const askHrefs = await page.locator('#v-find .fd-asks a').evaluateAll(as => as.map(a => a.getAttribute('href')));
      check(where, '答えると分かること：設定がまだの項目へのリンク', askHrefs.includes('#me/staff') && askHrefs.every(h => /^#me\/(kids|work|koyo|income|bform|industry|years|staff|aims|oform)$/.test(h)) && new Set(askHrefs).size === askHrefs.length, askHrefs);
      await page.click('#v-find .fd-asks a[href="#me/staff"]');
      await page.waitForSelector('section.view[data-view="me"]');
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'pf-staff', null, { timeout: 3000 }).catch(() => {});
      check(where, '答えると分かること：押すと、マイページのその項目にフォーカスを移す', await page.evaluate(() => document.activeElement && document.activeElement.id === 'pf-staff'), await page.evaluate(() => document.activeElement && document.activeElement.id));
      await page.fill('#pf-staff', '3');
      await page.click('#v-me button:has-text("合う制度を見る")');
      await page.waitForSelector('section.view[data-view="find"]');
      const biz = await names();
      check(where, '例（事業主）：一覧が入れ替わる', audOf(biz[0]).includes('biz') && JSON.stringify(biz) !== JSON.stringify(person), biz.slice(0, 4));
      check(where, '例（事業主）：対象の可能性が高いのは、事業者向けの制度だけ', (await count('#v-find .fd-card.high')) >= 1 && (await highNames()).every(n => audOf(n).includes('biz')), await highNames());
      const bOrder = await cardOrder();
      check(where, '例（事業主）：並べ方（段階 → 締切の近い順 → データの順）', bOrder.length === data.programs.length && inOrder(bOrder), bOrder.map(x => `${x.lv}:${x.id}`));
      const overCards = bOrder.filter(x => x.over);
      // 受付が終わった札は、日によっては折りたたんだ「対象外の見込みの制度」の中にある（描かれていないので innerText は空）。中身の文字で見る
      const rawText = async sel => ((await page.locator(sel).first().textContent()) || '').trim();
      for (const x of overCards.slice(0, 2)) {
        const sel = `[id="prog-${x.id}"]`;
        check(
          where,
          `受付が終わった制度（${x.id}）：「受付終了」か「締切を過ぎました」と書き、申請の準備・締切のウォッチを出さない`,
          /^(受付終了|締切を過ぎました)$/.test(await rawText(`${sel} .fd-due`)) && (await count(`${sel} .prog-act button:has-text("申請の準備をする")`)) === 0 && (await count(`${sel} .prog-act button:has-text("締切をウォッチ")`)) === 0 && !(await rawText(`${sel} .prog-top`)).includes('受付中'),
          await rawText(`${sel} .prog-top`)
        );
      }
      const many = (await page.evaluate(() => [...document.querySelectorAll('#v-find .fd-card')].filter(a => a.querySelector('.fd-tmore')).map(a => a.id)))[0];
      if (many) {
        const before = await count(`[id="${many}"] .fd-ticks li`);
        await page.click(`[id="${many}"] .fd-tmore`);
        check(where, 'カード：「理由をすべて見る」で残りの理由を出す', (await count(`[id="${many}"] .fd-ticks li`)) > before && (await page.locator(`[id="${many}"] .fd-tmore`).getAttribute('aria-expanded')) === 'true', before);
      } else skip(where, 'カード：「理由をすべて見る」で残りの理由を出す', '「理由をすべて見る」のある制度のカードが無い');
      await noOverflow('find（事業者）');
      await shot('find-biz');
      // マイページ：項目を変えると、判定が変わる（従業員の数に上限のある制度が、対象外に回る）
      const bizHigh = await highNames();
      const staffCap = data.programs.filter(p => bizHigh.includes(p.name) && (p.rules || []).some(r => r.field === 'staff' && typeof r.max === 'number' && r.max < 30 && (r.otherwise || 'no') === 'no'));
      await go('me');
      await page.fill('#pf-staff', '30');
      await go('find');
      const afterHigh = await highNames();
      check(where, '従業員を30名にすると、従業員の数に上限のある制度は「対象の可能性が高い」から外れる', staffCap.length >= 1 && staffCap.every(p => !afterHigh.includes(p.name)) && afterHigh.length < bizHigh.length, { before: bizHigh, after: afterHigh });
      await go('me');
      await page.fill('#pf-staff', '3');
      /*
       * 数の欄と日本語入力（Chromium の IME の命令 Input.imeSetComposition・insertText で、入力方法を動かす）：
       * 変換しているあいだは、入力方法が組み立てている字をそのまま見せ、設定にも「いまの設定で合う制度」の数にも入れない。
       * 確定したら全角の数字を半角にして数として保存し（１２ → 12）、合う制度の数は 12 で数える（入力方法を使わずに 12 と打ったときと同じ数）。
       * 前は、変換中に欄の値を書きかえて「１」「１２」が「112」と出て、確定で 11212 が入っていた。
       * 読めない字は黙って落とさない：数字でない字（「12人」の「人」、「十二」）は、確定したとき・欄を離れたときに、欄のすぐ下の1行（role=status）で言う。
       * 打っているあいだは言わない
       */
      {
        const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const field = () =>
          page.evaluate(() => ({
            shown: document.getElementById('pf-staff').value,
            stored: JSON.parse(localStorage.getItem('yukue.profile') || '{}').staff,
            tally: [...document.querySelectorAll('#v-me .fd-tally li b')].map(b => b.textContent).join(','),
            note: document.getElementById('n-staff') ? document.getElementById('n-staff').textContent : null,
            role: document.getElementById('n-staff') ? document.getElementById('n-staff').getAttribute('role') : null
          }));
        await page.fill('#pf-staff', '12');
        const want = (await field()).tally;
        await page.fill('#pf-staff', '');
        const empty = (await field()).tally;
        const cdp = await page.context().newCDPSession(page);
        await page.locator('#pf-staff').focus();
        const seen = [];
        for (const s of ['１', '１２']) {
          await cdp.send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length });
          await settle();
          seen.push({ composing: s, ...(await field()) });
        }
        check(where, 'マイページ：数の欄で変換しているあいだは、組み立てている字をそのまま見せ、設定にも合う制度の数にも入れない', seen.every(x => x.shown === x.composing && x.stored === '' && x.tally === empty && x.note === ''), seen);
        await cdp.send('Input.insertText', { text: '１２' });
        await settle();
        const done = await field();
        check(where, 'マイページ：変換を確定すると 12 を保存し、「いまの設定で合う制度」は 12 で数える（入力方法を使わずに 12 と打ったときと同じ）', done.shown === '12' && done.stored === '12' && done.tally === want && done.note === '' && want !== empty, { done, want, empty });
        // 入力方法を使わずに「12人」：打っているあいだは打ったまま見せて 12 を保存し、何も言わない。離れたら 12 にそろえて、「人」を読まなかったと言う
        await page.fill('#pf-staff', '');
        await page.locator('#pf-staff').pressSequentially('12人');
        const typing = await field();
        await page.locator('#pf-staff').blur();
        await settle();
        const left = await field();
        check(
          where,
          'マイページ：数の欄の読めない字（12人）は、離れたときに欄の下の1行で言う（打っているあいだは言わない）',
          typing.shown === '12人' && typing.stored === '12' && typing.note === '' && left.shown === '12' && left.stored === '12' && left.role === 'status' && left.note.includes('「人」') && left.note.includes('12'),
          { typing, left }
        );
        // 変換で「十二」：数として読めないので、何も保存せず、そう言う
        await page.fill('#pf-staff', '');
        await page.locator('#pf-staff').focus();
        for (const s of ['じゅうに', '十二']) await cdp.send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length });
        await cdp.send('Input.insertText', { text: '十二' });
        await settle();
        const kanji = await field();
        check(where, 'マイページ：変換で「十二」と入れると、保存せず、数字で入れてほしいと欄の下の1行で言う', kanji.shown === '' && kanji.stored === '' && kanji.note !== null && kanji.note.includes('「十二」') && kanji.note.includes('数字'), kanji);
        /*
         * その1行の置き場所：欄の枠（.field）の中ではなく、横に並んだ項目（.f-row）の直下に置き、並びの幅いっぱいに出す（keep.css の .f-row > .keep-stale）。
         * 欄の説明（h-staff）とその1行（n-staff）を、欄の aria-describedby で読む。前は枠の中にあって、1440px では1つの欄の幅（約200px）に押しこまれていた
         */
        const place = await page.evaluate(() => {
          const n = document.getElementById('n-staff');
          const row = n && n.closest('.f-row');
          const f = document.getElementById('pf-staff').closest('.field');
          const w = el => (el ? Math.round(el.getBoundingClientRect().width) : 0);
          return { parentIsRow: !!n && !!n.parentElement && n.parentElement.classList.contains('f-row'), inField: !!n && !!n.closest('.field'), cols: row ? getComputedStyle(row).gridTemplateColumns.split(' ').length : 0, note: w(n), row: w(row), field: w(f), below: !!n && Math.round(n.getBoundingClientRect().top) >= Math.round(f.getBoundingClientRect().bottom), describedby: document.getElementById('pf-staff').getAttribute('aria-describedby') };
        });
        check(
          where,
          `マイページ：数の欄の1行は、欄の枠の外で、横に並んだ項目の幅いっぱい（${size.name}px）。欄の下に出て、欄の説明として読む`,
          place.parentIsRow && !place.inField && place.row > 0 && Math.abs(place.note - place.row) <= 1 && place.below && place.describedby === 'h-staff n-staff' && (place.cols === 1 || place.note > place.field) && (size.width < 1440 || place.cols > 1),
          place
        );
        /*
         * 小数・マイナス・けた区切り（入力方法を使わずに打つ）：数にするのは、はじめの数字のまとまりだけ。けた区切りのカンマは黙って飛ばす。
         * 前は数字を全部つないで、1.5 を 15、-3 を 3 にし、1,200 には「「,」は数字ではない」と言っていた
         */
        for (const [id, typed, keep, note] of [
          ['years', '1.5', '1', '小数点から先は読みませんでした。1 を保存しました。'],
          ['staff', '-3', '', 'マイナスの数は入れられません。数字（例：12）で入れてください。'],
          ['staff', '1,200', '1200', '']
        ]) {
          const one = () =>
            page.evaluate(id => ({ shown: document.getElementById('pf-' + id).value, stored: JSON.parse(localStorage.getItem('yukue.profile') || '{}')[id], note: (document.getElementById('n-' + id) || { textContent: '' }).textContent.trim() }), id);
          await page.fill(`#pf-${id}`, '');
          await page.locator(`#pf-${id}`).pressSequentially(typed);
          const typing = await one();
          await page.locator(`#pf-${id}`).blur();
          await settle();
          const left = await one();
          check(
            where,
            `マイページ：数の欄（${id === 'years' ? '年数' : '従業員の数'}）に「${typed}」と打つと、打ったまま見せて${keep ? ` ${keep} を保存` : '何も保存せず'}、離れたら${note ? `「${note}」と言う` : '何も言わない'}`,
            typing.shown === typed && typing.stored === keep && typing.note === '' && left.shown === keep && left.stored === keep && left.note === note,
            { typing, left }
          );
        }
        await page.fill('#pf-years', '2');
        await page.fill('#pf-staff', '十二');
        await page.locator('#pf-staff').blur();
        await settle();
        await shot('me-number-note');
        await cdp.detach();
        await page.fill('#pf-staff', '3');
      }
      // ことばは入りきる幅（1560px 以上）でだけ出す。どの幅でも、読み上げる名前は「マイページ」
      const meLink = page.locator('.hdr a[href="#me"]');
      check(where, 'ヘッダーは「マイページ」', (await meLink.getAttribute('aria-label')) === 'マイページ' && (await meLink.getAttribute('title')) === 'マイページ' && (await meLink.innerText()).trim() === (size.width >= 1560 ? 'マイページ' : ''), undefined);
      await noOverflow('me（事業者）');
      await shot('me');
      // ファイルに保存 → すべて消す → 読み込む → 設定とウォッチがもどる
      await go('find');
      // 締切をウォッチできる、あなたに合う制度のカード。データの日に無ければ、事業者の受付中の制度を作り（cases.cjs の openProgramFor）、
      // 設定とウォッチをこの文脈から写した、作った場合の文脈で、保存から読み込みまでを見る（この文脈の設定とウォッチは、そのまま）
      const dlFirst = () =>
        page.evaluate(() => {
          const b = [...document.querySelectorAll('#v-find .fd-card .prog-act button')].find(x => x.textContent.includes('締切をウォッチ'));
          const art = b && b.closest('.prog');
          return art ? { id: art.id.replace(/^prog-/, '') } : null;
        });
      const dlC = await caseOf(
        'ファイルに保存・読み込み：ウォッチした締切も保存して戻す',
        await dlFirst(),
        () => {
          const b = cases.openProgramFor(data, today, 'biz');
          return b && { ...b, files: { 'programs/curated.json': [...data.programs, b.item] } };
        },
        `${today} より先に締切のある、事業者に合う制度が、データに無い`,
        '#find'
      );
      const dlBtn = page.locator('#v-find .fd-card .prog-act button:has-text("締切をウォッチ")').first();
      const hasDl = (await dlBtn.count()) > 0;
      if (hasDl) await dlBtn.click();
      check(where, 'ファイルに保存・読み込み：あなたに合う制度のカードに「締切をウォッチ」がある（データに無ければ作る）', hasDl, dlC.item);
      await go('me');
      const stored = () => page.evaluate(() => ({ profile: JSON.parse(localStorage.getItem('yukue.profile')), watch: JSON.parse(localStorage.getItem('yukue.watch')) }));
      const before = await stored();
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#v-me .fd-store button:has-text("ファイルに保存")')]);
      const backupPath = await download.path();
      const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
      check(
        where,
        'ファイルに保存：名前と中身（設定とウォッチ）',
        download.suggestedFilename() === `yukue-settings-${today}.json` &&
          backup.app === 'yukue' &&
          backup.kind === 'settings' &&
          backup.profile.kind === 'biz' &&
          (!hasDl || (!!before.watch && !!backup.watch && backup.watch.deadlines.length === before.watch.deadlines.length && before.watch.deadlines.length >= 1)),
        { name: download.suggestedFilename(), deadlines: backup.watch && backup.watch.deadlines }
      );
      await page.click('#v-me .fd-store button:has-text("すべて消す")');
      await page.click('#v-me button:has-text("もう一度押すと、すべて消えます")');
      const wiped = await stored();
      check(where, 'すべて消したあとは、設定もウォッチもない', wiped.profile === null && wiped.watch === null, wiped);
      await page.setInputFiles('#v-me .fd-store input[type="file"]', { name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
      await page.waitForSelector('#v-me .fd-load.bad');
      check(where, 'ちがうファイルは断り、何も変えない', (await text('#v-me .fd-load.bad')).includes(`${SITE_NAME}で保存した設定のファイルではありません`) && (await stored()).profile === null, await text('#v-me .fd-load.bad'));
      await page.setInputFiles('#v-me .fd-store input[type="file"]', backupPath);
      await page.waitForSelector('#v-me .fd-load:not(.bad)');
      check(where, '読み込む前に、ファイルの中身を見せる', (await text('#v-me .fd-load')).includes('設定：事業者') && (await stored()).profile === null, await text('#v-me .fd-load'));
      // 読み込みは、ページを読み直さずに画面へ反映する（読み直すと、目印が消える）
      await page.evaluate(() => {
        window.__noReload = true;
      });
      await page.click('#v-me button:has-text("この内容で置きかえる")');
      await page.waitForFunction(() => (document.querySelector('#v-me .fd-store .f-save') || {}).textContent?.startsWith('ファイルから読み込みました'), null, { timeout: 5000 }).catch(() => {});
      const back = await stored();
      check(
        where,
        '読み込むと、設定とウォッチがもどる（ページは読み直さない）',
        JSON.stringify(back.profile) === JSON.stringify(before.profile) &&
          (!hasDl || JSON.stringify(back.watch && back.watch.deadlines) === JSON.stringify(before.watch.deadlines)) &&
          (await text('#v-me .fd-store .f-save')).startsWith('ファイルから読み込みました') && (await page.locator('#pf-staff').inputValue()) === '3' && (await page.evaluate(() => window.__noReload === true)),
        { back, status: await text('#v-me .fd-store .f-save') }
      );
      if (isOverlay) await closeDock();
      if (dlC.files) {
        await dlC.done();
        await go('me');
      }

      // Jグランツ
      await go('find');
      await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
      // 同じ公募の、人が確かめた制度（制度のデータが、その補助金のページを書いていて、締切が同じ日。画面の lib/callProgram.ts の grantProgram）の、
      // 締切より前の手順の期限を過ぎた補助金も、Jグランツの締切までは一覧と数に入れる（ホーム・さがす・このサイトについて・AIのサーバーと同じ数）。
      // そのカードの札と文は、制度のカードと同じ（「依頼済みの人だけ」と、締め切られたことの文。画面の lib/jgrants.ts の held）で、制度のカードへのリンクがある
      const JG_PAGE_ID = /^https:\/\/(?:(?:www\.)?jgrants-portal\.go\.jp\/subsidy|api\.jgrants-portal\.go\.jp\/exp\/v\d+\/public\/subsidies\/id)\/([A-Za-z0-9]+)(?:[/?#]|$)/;
      const jgPageIdsOf = p => {
        const own = (JG_PAGE_ID.exec((p.link && p.link.url) || '') || [])[1];
        return own ? [own] : [...new Set((p.sources || []).map(x => (JG_PAGE_ID.exec(x.url || '') || [])[1]).filter(Boolean))];
      };
      const jgHeldProgOf = (g, programs = data.programs) =>
        programs.find(p => p.status !== 'closed' && !!g.end && p.deadline === g.end && p.deadline >= today && jgPageIdsOf(p).includes(g.id) && (p.cutoffs || []).some(c => c.date < today)) || null;
      const open = listedGrants(data, today);
      const jgHeld = open.filter(g => jgHeldProgOf(g));
      // 一覧のカード（アドレスで指した「この補助金」のカードは数えない）
      const LISTED = '#v-find > .progs > .prog';
      if (!open.length) {
        // 1件も集まっていないのか、集めたが受付中のものがないのかを分けて言う
        const none = await text('#v-find .fd-jg-none .empty');
        const want = data.jgrants.items.length ? `補助金${data.jgrants.items.length.toLocaleString('ja-JP')}件のうち、いま受付中のものはありません` : '補助金は、0件でした';
        check(where, 'Jグランツ：受付中のものが無いときの表示', none.includes(want) && (await count('#v-find .fd-jg-none a.srcl[href="https://www.jgrants-portal.go.jp/"]')) === 1, none);
      } else {
        check(where, 'Jグランツ：60件まで出す', (await count(LISTED)) === Math.min(60, open.length), { got: await count(LISTED), open: open.length });
        check(where, 'Jグランツ：件数', (await text('#v-find .ctrl [role="status"]')) === `${open.length.toLocaleString('ja-JP')}件`, await text('#v-find .ctrl [role="status"]'));
        const links = await page.locator('#v-find .prog a.srcl').evaluateAll(as => as.map(a => a.getAttribute('href')));
        check(where, 'Jグランツ：リンクは https だけ', links.length > 0 && links.every(h => h.startsWith('https://')), links.slice(0, 2));
        const card = await page.locator(LISTED).first().innerText();
        check(where, 'Jグランツ：上限額と締切', /上限 [\d,.]+(万|億)|上限額の記載なし/.test(card) && /締切\s*((\d{4}年)?\d+月\d+日（[日月火水木金土]）・(あと\d+日|きょうまで)|記載なし)/.test(card), card.slice(0, 200));
        const areas = await page.locator('#jgArea option').allInnerTexts();
        check(where, 'Jグランツ：地域の選択肢はデータから作る', areas.length >= 2 && areas[0] === 'すべての地域', areas.slice(0, 5));
        const area = areas.find(a => a !== 'すべての地域' && a !== '全国') || areas[1];
        await page.selectOption('#jgArea', area);
        const parts = g => (g.area || '').split(/[/／、,，]/).map(s => s.trim());
        const inArea = open.filter(g => parts(g).includes(area)).length;
        check(where, `Jグランツ：地域「${area}」で絞る`, (await count(LISTED)) === Math.min(60, inArea), { got: await count(LISTED), inArea });
        await page.selectOption('#jgArea', '');
        const word = open[0].title.replace(/[【】「」（）()\[\]［］]/g, ' ').split(/\s+/).filter(w => w.length >= 3)[0] || open[0].title.slice(0, 3);
        await page.fill('#jgQ', word);
        const hit = open.filter(g => norm(`${g.title}\n${g.area}`).includes(norm(word))).length;
        check(where, `Jグランツ：キーワード「${word}」で絞る`, (await count(LISTED)) === Math.min(60, hit), { got: await count(LISTED), hit });
        if (pinned != null) await spyLive(page);
        await page.fill('#jgQ', 'このことばはどこにもないはず');
        // 0件の知らせは、どの画面とも同じ形：何をさがしたかを言い、条件をはずすボタンを出す
        check(where, 'Jグランツ：合うものがないとき、何をさがしたかを言う', (await text('#v-find .nr .nr-text')) === '「このことばはどこにもないはず」に合う受付中の補助金は、ありません。', await text('#v-find .nr'));
        // 読み上げの欄にはしない。0件になったときに1回だけ「お知らせ」の欄で言い、0件のまま打ち足しても、どの読み上げの欄の文も変わらない
        // （件数の欄は「0件」のまま）
        if (pinned != null) {
          const nrLive = await page.locator('#v-find .nr').evaluate((el, live) => !!el.closest(live) || !!el.querySelector(live), LIVE);
          await settleSay(page);
          const first = await liveLog(page);
          const nrSaid = first.filter(x => x.at === 'ykSay');
          check(where, 'Jグランツ：0件は読み上げの欄ではなく、0件になったときに1回だけ「お知らせ」の欄で言う', !nrLive && JSON.stringify(nrSaid) === JSON.stringify([{ at: 'ykSay', text: '「このことばはどこにもないはず」に合う受付中の補助金は、ありません。' }]), { nrLive, first });
          await page.focus('#jgQ');
          await page.keyboard.press('End');
          await page.keyboard.type('zzzzzz');
          await page.waitForFunction(() => /zzzzzz」/.test(document.querySelector('#v-find .nr .nr-text').textContent));
          await settleSay(page);
          const typing = (await liveLog(page)).slice(first.length);
          check(where, 'Jグランツ：0件のまま打ち足しても、読み上げの欄の文は変わらない', typing.length === 0, typing);
        }
        await page.click('#v-find .nr .nr-clear:has-text("条件をはずす")');
        await page.waitForSelector('#v-find .nr', { state: 'detached' });
        check(where, 'Jグランツ：「条件をはずす」で一覧に戻り、フォーカスはことばの欄へ', (await page.inputValue('#jgQ')) === '' && (await count(LISTED)) === Math.min(60, open.length) && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'jgQ', await count(LISTED));
        await page.fill('#jgQ', '');
        if (open.length > 60) {
          await page.click('#v-find .feed-more button');
          check(where, 'Jグランツ：もっと見る', (await count(LISTED)) === Math.min(120, open.length), await count(LISTED));
        } else skip(where, 'Jグランツ：もっと見る', `受付中の補助金が60件より多くない（${open.length}件）`);
        await noOverflow('find（Jグランツ）');
        await shot('find-jgrants');
      }
      // データの日に、そういう補助金が無ければ、作った補助金と制度で見る（Jグランツの一覧を開いた、作った場合の文脈で）
      const heldC = await caseOf(
        'Jグランツ：同じ公募の制度の手順の期限を過ぎたものは、一覧と数に入れたまま、札と文が制度のカードと同じ',
        jgHeld[0],
        () => cases.heldGrant(data, today),
        `${today} に、制度の手順の期限を過ぎた補助金が、データに無い`,
        '#find',
        () => page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")')
      );
      for (const g of heldC.files ? [heldC.item] : jgHeld) {
        const p = jgHeldProgOf(g, heldC.files ? heldC.files['programs/curated.json'] : data.programs);
        if (!p) {
          check(where, `Jグランツ：同じ公募の制度の手順の期限を過ぎた補助金（${g.id}）に、結ぶ制度がある`, false, g.id);
          continue;
        }
        const cut = [...p.cutoffs].filter(c => c.date < today).sort((a, b) => (a.date < b.date ? -1 : 1)).pop();
        // 文と一覧の日（「12月16日（水）」：docs/dates.md）
        const mdOf = ymd => forms.dayText(ymd, today);
        const flatOf = t => (t || '').replace(/\s+/g, '');
        // その補助金の題で絞る（締切の近い順の最初の60件に入るとは限らないので）。絞ったあとの画面にだけあるもの（そのカード）を待つ
        await page.fill('#jgQ', g.title);
        const sel = `${LISTED}[id="jg-${g.id}"]`;
        await page.waitForSelector(sel, { timeout: 5000 }).catch(() => undefined);
        const jc = (await count(sel))
          ? {
              st: flatOf(await text(`${sel} .prog-top .st`)),
              // 締切は「締切」の欄だけが言う（受付の札は状態だけ：docs/dates.md）
              due: await page.locator(sel).evaluate(el => {
                const row = [...el.querySelectorAll('.prog-dl > div')].find(d => (d.querySelector('dt') || {}).textContent === '締切');
                return row ? row.querySelector('dd').textContent.replace(/\s+/g, '') : '';
              }),
              held: await page.locator(sel).evaluate(el => el.classList.contains('held')),
              past: (await count(`${sel} .fd-cutpast`)) ? flatOf(await text(`${sel} .fd-cutpast`)) : '',
              link: await count(`${sel} a.lnk[href="#find/${encodeURIComponent(p.id)}"]`)
            }
          : null;
        check(
          where,
          `Jグランツ：同じ公募の制度（${p.id}）の手順の期限を過ぎた補助金（${g.id}）は、一覧と数に入れたまま、札と文が制度のカードと同じで、制度のカードへのリンクがある`,
          !!jc &&
            jc.held &&
            jc.st === '依頼済みの人だけ' &&
            jc.due.startsWith(flatOf(forms.dayText(g.end, today))) &&
            jc.past === flatOf(`${cut.what}は${mdOf(cut.date)}で締め切られました。すでに依頼した人だけが申請できます。`) &&
            jc.link === 1,
          jc
        );
        await page.fill('#jgQ', '');
      }
      await heldC.done();
      await page.click('#v-find .seg button:has-text("すべての制度")');

      /* ---------- 申請の準備 ---------- */
      // データの日に受付中で下書きのある制度が無ければ、作った制度で見る（すべての制度の一覧を開いた、作った場合の文脈で）
      const applyC = await caseOf(
        '申請の準備の4つの段階',
        data.programs.find(p => p.apply && p.apply.draft && !isOverP(p)),
        () => cases.openDraftProgram(data, today),
        `${today} に受付中で下書きのある制度が、データに無い`,
        '#find',
        () => page.click('#v-find .seg button:has-text("すべての制度")')
      );
      const target = applyC.item;
      if (target) {
        await page.locator(`[id="prog-${target.id}"] button:has-text("申請の準備をする")`).click();
        await page.waitForSelector('section.view[data-view="apply"]');
        const stepNow = () => page.locator('#v-apply .life [aria-current="step"]').innerText();
        const status = () => text('#v-apply .apply-card [role="status"]');
        check(where, '申請の準備：制度の名前', (await text('#v-apply .vt')) === target.name, undefined);
        check(where, '申請の準備：1 対象の確認', (await stepNow()) === '対象の確認' && (await text('#v-apply .apply-card h2')) === '対象になりそうか', await stepNow());
        check(where, '申請の準備：判定の段階と理由', (await count('#v-apply .apply-card .fd-lv')) === 1 && (await count('#v-apply .apply-card .fd-ticks li')) >= 1, undefined);
        // 対象外の見込みのときは、たしかめることを出さない（判定の結果に合わせる）
        const wantConfirm = (await count('#v-apply .apply-card .fd-lv.no')) ? 0 : new Set(target.confirm || []).size;
        check(where, '申請の準備：ご自身で確かめること', (await count('#v-apply .apply-card .fd-crit li')) === wantConfirm, await count('#v-apply .apply-card .fd-crit li'));
        if ((target.criteria || []).length) {
          const crit = page.locator('#v-apply .apply-card button:has-text("くわしい条件")');
          await crit.click();
          check(
            where,
            '申請の準備：公式ページに書かれている条件と、確かめた日',
            (await crit.getAttribute('aria-expanded')) === 'true' && (await count('#v-apply .apply-card .fd-pane ul li')) === target.criteria.length && (await count('#v-apply .apply-card .fd-pane .fd-checked')) === (target.checkedAt ? 1 : 0),
            await count('#v-apply .apply-card .fd-pane ul li')
          );
        } else skip(where, '申請の準備：公式ページに書かれている条件と、確かめた日', `制度（${target.id}）に、公式ページに書かれている条件が無い`);
        await noOverflow('apply（対象の確認）');
        await shot('apply-check');
        await page.click('#v-apply .apply-card button:has-text("次へ：そろえるもの")');
        check(where, '申請の準備：2 そろえるもの', (await stepNow()) === 'そろえるもの' && (await count('#v-apply .needs li')) === target.apply.needs.length, await stepNow());
        check(where, '段階を切り替えたら、いまの段階にフォーカスを移す', await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-current') === 'step'), undefined);
        const got0 = await text('#v-apply .fd-cnt .big-n');
        await page.locator('#v-apply .needs input').first().check();
        const got1 = await text('#v-apply .fd-cnt .big-n');
        check(where, 'そろえるもの：そろった数', got0.startsWith('0') && got1.startsWith('1') && got1.replace(/\s+/g, '').endsWith(`/${target.apply.needs.length}そろった`), { got0, got1 });
        await page.click('#v-apply .apply-card button:has-text("次へ：下書き")');
        check(where, '申請の準備：3 下書き', (await stepNow()) === '下書き' && (await text('#v-apply .apply-card h2')) === '下書きをつくる', await stepNow());
        check(where, '下書き：ご自身の申請の手助けで、提出はご本人だと書く', (await text('#v-apply .apply-card .fd-law')).includes('提出は、ご本人が行います') && (await page.locator('#v-apply .apply-card .fd-law a').getAttribute('href')) === '#about/about-apply', undefined);
        check(where, '下書き：AIに頼むボタンは、サーバーがあるときだけ（送るものも、そのときだけ書く）', (await count('#v-apply button:has-text("AIに下書きを頼む")')) === (await count('#v-apply .fd-send')), await count('#v-apply .fd-send'));
        await page.click('#v-apply .apply-card button:has-text("ひな形で下書きを作る")');
        check(where, '下書き：答えがないと作らない', (await status()) === '2つの質問に答えてから押してください。' && (await count('#v-apply textarea[id^="ad-"]')) === 0, await status());
        await page.fill('#aq1', '自家焙煎のコーヒー豆を、店頭とオンラインで販売しています。');
        await page.fill('#aq2', 'オンラインショップを作り直して、定期便を案内するチラシを配りたい。');
        await page.click('#v-apply .apply-card button:has-text("ひな形で下書きを作る")');
        const parts = target.apply.draft.parts;
        check(where, '下書き：項目ごとのひな形ができる', (await count('#v-apply textarea[id^="ad-"]')) === parts.length, await count('#v-apply textarea[id^="ad-"]'));
        const values = () => page.locator('#v-apply textarea[id^="ad-"]').evaluateAll(ts => ts.map(t => ({ id: t.id, v: t.value })));
        const holes = list => list.reduce((n, x) => n + (x.v.match(/【要記入：[^】\n]*】/g) || []).length, 0);
        const v0 = await values();
        check(where, '下書き：本人の答えと【要記入】が入る', v0.some(x => x.v.includes('自家焙煎のコーヒー豆')) && holes(v0) >= 1, v0[0] && v0[0].v.slice(0, 120));
        check(where, '下書き：できたことを伝える', (await status()).startsWith('ひな形で下書きを作りました。'), await status());
        check(
          where,
          '下書き：【要記入】に色をつけ、残りの数を出す',
          (await count('#v-apply .fd-hl-back mark')) === holes(v0) && (await text('#v-apply p.fd-fill')).replace(/\s+/g, '') === `書き足すところあと${holes(v0)}か所`,
          { marks: await count('#v-apply .fd-hl-back mark'), holes: holes(v0), line: await text('#v-apply p.fd-fill') }
        );
        check(where, '下書き：ボタンが「作り直す」に変わる', (await count('#v-apply button:has-text("ひな形で作り直す")')) === 1, undefined);
        // 書き足すと、残りの数が減る
        const one = v0.find(x => /【要記入：/.test(x.v));
        const filled = one.v.replace(/【要記入：[^】\n]*】/, '店頭とオンライン');
        await page.fill(`#${one.id}`, filled);
        check(where, '下書き：書き足すと、残りの数が減る', (await count('#v-apply .fd-hl-back mark')) === holes(v0) - 1, await count('#v-apply .fd-hl-back mark'));
        // 作り直すときは、もう一度押してもらう
        await page.click('#v-apply .apply-card button:has-text("ひな形で作り直す")');
        check(
          where,
          '下書き：作り直す前に、もう一度たしかめる（まだ置きかえない）',
          (await status()) === 'もう一度押すと、いまの下書きを置きかえます。' && (await page.locator(`#${one.id}`).inputValue()) === filled,
          await status()
        );
        await page.click('#v-apply .apply-card button:has-text("もう一度押すと置きかえます")');
        check(where, '下書き：もう一度押すと、ひな形にもどる', (await page.locator(`#${one.id}`).inputValue()) === one.v && (await count('#v-apply .fd-hl-back mark')) === holes(v0), undefined);
        await noOverflow('apply（下書き）');
        await shot('apply-draft');
        await page.click('#v-apply .apply-card button:has-text("次へ：提出")');
        check(where, '申請の準備：4 提出', (await stepNow()) === '提出' && (await text('#v-apply .apply-card h2')) === '提出する', await stepNow());
        check(where, '提出：書き足すところが残っていると伝える', (await text('#v-apply .apply-card .fd-why')).includes(`${holes(v0)}か所あります`) && (await count('#v-apply .apply-card button:has-text("下書きにもどる")')) === 1, await text('#v-apply .apply-card .fd-why'));
        // 窓口を開くボタンは、先に済ませる手順の期限を過ぎていれば、依頼した人のために出すが目立たせない（強さの印ではさがさない）
        const extLink = page.locator('#v-apply .apply-card a.btn[target="_blank"]');
        const href = await extLink.getAttribute('href');
        check(where, '提出：公式の窓口へのリンク', href === target.apply.url && href.startsWith('https://'), href);
        const extCls = (await extLink.getAttribute('class')) || '';
        check(where, `提出：窓口を開くボタンは、手順の期限を${isCutPastP(target) ? '過ぎたので目立たせない' : '過ぎていなければ目立たせる'}`, extCls.split(/\s+/).includes(isCutPastP(target) ? 'btn-ghost' : 'btn-solid'), extCls);
        await page.click('#v-apply .apply-card button:has-text("下書きをコピー")');
        await page.waitForTimeout(150);
        const copied = await text('#v-apply .apply-card button:has(svg use[href="#i-copy"]) span');
        check(where, '提出：下書きをコピー', copied === 'コピーしました' || copied === 'コピーできませんでした', copied);
        await page.locator('#adone').check();
        // 提出した日は、文と一覧の日の形（「12月17日（木）」。docs/dates.md）。画面の時計はデータの日
        const doneDay = forms.dayText(today, today);
        check(where, '提出：記録する（その日を、日付の決まりの形で）', (await text('#v-apply .sw small')) === `${doneDay}に提出ずみとして記録しました。`, await text('#v-apply .sw small'));
        const apps = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.apps')));
        check(where, '申請の記録はこのブラウザーに保存する（yukue.apps）', apps && apps[target.id] && apps[target.id].step === 3 && !!apps[target.id].done, apps && apps[target.id]);
        await noOverflow('apply（提出）');
        await shot('apply-submit');
        await page.click('#v-apply .apply-card button:has-text("戻る")');
        check(where, '申請の準備：戻る', (await stepNow()) === '下書き', await stepNow());
        await page.click('#v-apply .life button:has-text("提出")');
        check(where, '申請の準備：上の段階から直接うつれる', (await stepNow()) === '提出', await stepNow());
        await go('me');
        check(where, 'マイページに記録が残る（提出した日は、日付の決まりの形で）', (await text('#me-apps')).includes(`${doneDay}に提出ずみ`), await text('#me-apps'));
        // 読み込み直しても残る
        await page.reload();
        await page.waitForSelector('section.view[data-view="me"]');
        check(where, '読み込み直しても、設定と記録が残る', (await text('#me-apps')).includes(`${doneDay}に提出ずみ`) && (await count('#pf-staff')) === 1, undefined);
      }
      await applyC.done();

      /* ---------- AIに聞く ---------- */
      if (isOverlay) await closeDock();
      await go('home');
      await openDock();
      // サーバーの場所を入れずにビルドした画面：決まった規則で答える「かんたん応答」が答え、AIではないと名乗る
      // 札の文字（読み上げ用の説明は除く）
      const tagText = await page.locator('.dock .dock-t .tag').first().evaluate(el => el.firstChild.textContent);
      check(where, 'AIに聞く：答え方の表示', tagText === 'かんたん応答', tagText);
      check(where, 'AIに聞く：AIではなく決まった規則で答え、何も送らないと説明する', /AIではなく/.test(await text('.dock .dock-foot')) && /何も送りません/.test(await text('.dock .dock-foot')), await text('.dock .dock-foot'));
      const ctxLine = (await text('.dock .ctx')).replace(/\s+/g, '');
      check(where, 'AIに聞く：いま見ている画面', ctxLine === 'いま見ている画面：ホーム', ctxLine);
      const debt = data.budget.use.find(u => u.id === 'debt');
      await page.click('.dock .sugg button:has-text("国の借金の返済にいくら使っている？")');
      await page.waitForSelector('.dock .msg.ai .act', { timeout: 15000 });
      const answer = await page.locator('.dock .msg.ai .bub').last().innerText();
      check(where, 'チャット：質問の例に答える', debt ? answer.includes(`${debt.long || debt.name}は`) && answer.includes('兆円') : answer.length > 20, answer.slice(0, 80));
      const srcHrefs = await page.locator('.dock .msg.ai .ch-src a.srcl').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.getAttribute('target')]));
      check(where, 'チャット：答えに図と出典（公式のページへのリンク、新しいタブ）が付く', (await count('.dock .msg.ai .fig .hb')) >= 2 && srcHrefs.length >= 1 && srcHrefs.every(([h, t]) => h.startsWith('https://') && t === '_blank'), srcHrefs);
      // 内訳を開く答えは、図の上で内訳を開いたときと同じ：いちばん大きい内訳をえらび、アドレスはその内訳（src/lib/flowNav.ts の breakdownPatch）
      const debtTop = debt && debt.drill ? debt.drill.items.reduce((a, b) => (b.v > a.v ? b : a)) : null;
      const debtHash = debtTop ? `#flow/${debtTop.id}` : '#flow/debt';
      check(where, 'チャット：画面を動かす（アドレスは、内訳の図でえらんだ内訳）', (await page.evaluate(() => location.hash)) === debtHash && (await count('section.view[data-view="flow"]')) === 1, await page.evaluate(() => location.hash));
      if (debt) check(where, 'チャット：流れ図でその分野の内訳を開く', (await text('.crumb .cur')) === debt.name && (!debtTop || (await text('.sel-bar b')) === debtTop.name), [await text('.crumb .cur'), await text('.sel-bar b')]);
      // 「戻る」で、もとの画面（ホーム）へ。「進む」で、同じ内訳の図へ
      await page.goBack();
      await page.waitForSelector('section.view[data-view="home"]', { state: 'attached' });
      check(where, 'チャット：「戻る」で、もとの画面へ', (await page.evaluate(() => location.hash)) === '#home', await page.evaluate(() => location.hash));
      await page.goForward();
      await page.waitForSelector('section.view[data-view="flow"]', { state: 'attached' });
      check(where, 'チャット：「進む」で、同じ内訳の図へ', (await page.evaluate(() => location.hash)) === debtHash && (!debt || (await text('.crumb .cur')) === debt.name), await page.evaluate(() => location.hash));
      // 内訳の図で内訳をえらんでいるときの質問の例は、開いている分野について（ホームの例とは変わる）
      {
        const sugg = await page.locator('.dock .sugg button').allInnerTexts();
        const want = debt ? [`${debt.name}は何に使われているの？`, `${debt.name}に関係する最近の動きは？`] : ['いちばん大きい支出は？'];
        check(where, 'チャット：質問の例が画面に合わせて変わる（開いている分野の名前で聞く）', want.every((q, i) => sugg[i] === q), sugg);
      }
      if (isOverlay) {
        await page.click('.dock .msg.ai .act');
        await page.waitForSelector('#shell:not(.dock-open)');
        check(where, 'チャット：答えのボタンで、かぶせた画面を閉じて見せる', (await count('section.view[data-view="flow"]')) === 1, undefined);
        await openDock();
      }
      // 入力して聞く
      await page.fill('#q', '最近の大きな動きをまとめて教えて');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelectorAll('.dock .msg.ai .act').length >= 2, null, { timeout: 15000 });
      check(where, 'チャット：入力して聞くと、政策の動きを開く', (await page.evaluate(() => location.hash)) === '#updates', await page.evaluate(() => location.hash));
      {
        // まとめの答えは、いつ集めたものかを書く（まとめの日がきょうでなくても「けさ」とは言わない）
        const lead = (await page.locator('.dock .msg.ai .bub').last().innerText()).split('\n')[0];
        const bday = data.briefing && /^\d{4}-\d{2}-\d{2}$/.test(data.briefing.date) ? data.briefing.date : null;
        const dated = lead.includes('集めた中で') ? !!bday && lead.includes(forms.dayText(bday, today)) : /1週間に発表された|最近の動き|いちばん新しいまとめ/.test(lead);
        check(where, 'チャット：まとめの答えは、集めた日を書く（「けさ」とは言わない）', !lead.includes('けさ') && dated, lead);
      }
      check(where, 'チャット：入力欄は空に戻る', (await page.locator('#q').inputValue()) === '', undefined);
      check(where, 'チャット：会話が積み重なる', (await count('.dock .msg.user')) === 2 && (await count('.dock .msg.ai')) === 3, undefined);
      // 設定を使った答え
      await page.fill('#q', '私に合う制度は？');
      await page.click('.dock .send');
      await page.waitForFunction(() => document.querySelectorAll('.dock .msg.ai .act').length >= 3, null, { timeout: 15000 });
      check(where, 'チャット：設定に合う制度を答えて、一覧を開く', (await page.evaluate(() => location.hash)) === '#find' && (await page.locator('.dock .msg.ai .bub').last().innerText()).includes('いまの設定（'), undefined);
      await noOverflow('find（チャットのあと）');
      await shot('chat');
      if (isOverlay) await closeDock();

      /* ---------- このサイトについて ---------- */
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
      // 国の公式のサイトと取り違えられないように、はじめの文で言う。政策の動きの集め先は、どのサイトの決まりで使い、どう加工しているかを、たたんだ中に
      check(where, 'このサイトについて：国や府省の公式のサイトではないと、はじめに言う', (await text('#v-about .about-head')).includes('国や府省の公式のサイトではありません'), undefined);
      const siteFold = page.locator('#about-credits .credit-docs', { has: page.locator('summary', { hasText: /（\d+のサイト）/ }) });
      check(where, 'このサイトについて：政策の動きの集め先の、使う条件の欄がある（たたんである）', (await siteFold.count()) === 1 && !(await siteFold.first().evaluate(d => d.open)), await siteFold.count());
      if (await siteFold.count()) {
        await siteFold.locator('summary').click();
        const sites = await siteFold.locator('.credit-sites a').evaluateAll(as => {
          const box = document.querySelector('#about-credits').getBoundingClientRect();
          return as.map(a => { const b = a.getBoundingClientRect(); return { name: a.childNodes[0].textContent, href: a.getAttribute('href'), in: b.left >= box.left - 1 && b.right <= box.right + 1, h: Math.round(b.height) }; });
        });
        const said = Number(((await siteFold.locator('summary').innerText()).match(/（(\d+)のサイト）/) || [])[1]);
        check(where, 'このサイトについて：集め先のサイトごとに、利用の条件のページへのリンク（見出しの数と同じ・https・欄からはみ出さない）', sites.length > 5 && sites.length === said && new Set(sites.map(s => s.href)).size === sites.length && sites.every(s => s.href.startsWith('https://') && s.in && s.h <= 60), { said, n: sites.length, bad: sites.filter(s => !s.href.startsWith('https://') || !s.in || s.h > 60) });
        const siteText = await siteFold.innerText();
        check(where, 'このサイトについて：集めた発表を加工していることを書く', siteText.includes(`${SITE_NAME}では、`) && siteText.includes('加工しています') && !JARGON.test(siteText), siteText.slice(0, 160));
        await noOverflow('about（使う条件を開く）');
        await siteFold.locator('summary').click();
      }
      check(where, 'このサイトについて：国会の議案は、どこから集め、何を読み取って加工しているかを書く', aboutText.includes('衆議院ホームページから集めています') && aboutText.includes('説明の文は、このサイトで書いています'), undefined);
      // 受付中の補助金：集め先はいつも出し、使う条件と加工は、政策の動きと同じく、たたんだ中に
      const grantFold = page.locator('#about-credits dl > div', { has: page.locator('dt', { hasText: /^受付中の補助金$/ }) }).locator('.credit-docs');
      check(where, 'このサイトについて：受付中の補助金の集め先を書く。使う条件と加工の欄は、たたんである', aboutText.includes('Jグランツ（補助金の一覧）から集めています') && (await grantFold.count()) === 1 && !(await grantFold.first().evaluate(d => d.open)), await grantFold.count());
      if (await grantFold.count()) {
        await grantFold.locator('summary').click();
        const grantText = await grantFold.innerText();
        check(where, 'このサイトについて：受付中の補助金も、使う条件と、何を取り込んで加工しているかを書く', grantText.includes('Jグランツのサイトで確かめてください') && grantText.includes('補助金の名前・上限額・締切などを取り込み') && !JARGON.test(grantText), grantText.slice(0, 160));
        await noOverflow('about（補助金の使う条件を開く）');
        await grantFold.locator('summary').click();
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

      /* ---------- AIとつなぐ ---------- */
      await go('connect');
      // 道具の一覧は、サーバーの道具の定義から書き出したもの（yukue/server/connector-tools.json）と同じ
      const connectorTools = JSON.parse(fs.readFileSync(path.join(__dirname, '../../server/connector-tools.json'), 'utf8')).tools.map(t => t.name);
      const shownTools = await page.locator('#v-connect .cn-tool code').allInnerTexts();
      check(where, 'AIとつなぐ：道具の一覧（サーバーの定義と同じ）', JSON.stringify(shownTools) === JSON.stringify(connectorTools), shownTools);
      // この確かめは、公開しているコネクターの場所を入れずにビルドした画面で行う
      // アプリごとの手順は、名前のついた開閉にたたんである。手元で動かす方法の「Claude Code」を開いて確かめる
      check(where, 'AIとつなぐ：アプリごとの手順は、はじめはたたんである', (await count('#v-connect details[open]')) === 0, undefined);
      const codeSteps = page.locator('#v-connect details.cn-app', { has: page.locator('summary span', { hasText: /^Claude Code$/ }) }).last();
      await codeSteps.locator('summary').click();
      check(where, 'AIとつなぐ：公開していないと言い、手元で動かす手順を出す', (await count('#v-connect .cn-none')) === 1 && (await text('#v-connect')).includes('claude mcp add --transport stdio'), undefined);
      await codeSteps.locator('.cn-copy').click();
      await page.waitForTimeout(100);
      check(where, 'AIとつなぐ：コマンドをコピー', (await codeSteps.locator('.cn-copy span').first().innerText()) === 'コピー済み', await codeSteps.locator('.cn-copy span').first().innerText());
      const connectLinks = await page.locator('#v-connect a[target="_blank"]').evaluateAll(as => as.map(a => a.getAttribute('href')));
      check(where, 'AIとつなぐ：公式の説明へのリンクは https', connectLinks.length >= 3 && connectLinks.every(h => h.startsWith('https://')), connectLinks);
      await noOverflow('connect');
      await go('flow');

      /* ---------- 戻る・進む、直接のURL ---------- */
      await page.goBack();
      await page.waitForSelector('section.view[data-view="connect"]');
      check(where, 'ブラウザーの「戻る」で前の画面に戻る', (await count('section.view[data-view="connect"]')) === 1, undefined);
      await page.goto(BASE + '#notes');
      await page.waitForSelector('section.view');
      check(where, '昔の #notes は「このサイトについて」を出す', (await count('section.view[data-view="about"]')) === 1, undefined);
      await page.goto(BASE + '#nothing');
      await page.waitForSelector('section.view');
      check(where, '知らない # はホームを出す', (await count('section.view[data-view="home"]')) === 1, undefined);

      // あと片づけ（次の組み合わせに持ちこさない）
      await page.evaluate(() => localStorage.clear());

      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      summary.push({ where, errors: errors.length, blockedExternal: [...new Set(blockedErrors.map(u => new URL(u).host))] });
      await context.close();
    }
  }

  /* ---------- 作ったデータで確かめる（いまのデータに無い形も、型のとおりに出るか） ---------- */
  for (const size of SIZES) {
    const where = `作ったデータ/${size.name}`;
    console.log(`\n== ${where} ==`);
    const day = n => new Date(NOW_MS + 9 * 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);
    const base = { sourceId: 'syn', firstSeen: '2026-11-24T00:00:00.000Z', importance: 50, enriched: 'rules', links: [], summary: '', ministry: '' };
    const fragment = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm#:~:text=%E6%B3%95%E5%BE%8B%E6%A1%88';
    const long = 'https://www.example.go.jp/' + 'a'.repeat(260);
    const synUpdates = {
      generatedAt: '2026-12-31T15:30:00.000Z',
      items: [
        {
          ...base,
          id: 'syn:ai',
          date: today,
          type: 'law',
          theme: 'social',
          importance: 90,
          enriched: 'ai',
          title: '給付金の請求期限を延ばす法案',
          originalTitle: '特定の給付金の支給に関する特別措置法の一部を改正する法律案',
          summary: 'AIが整えた要約です。',
          ministry: '内閣提出の法案',
          amount: '約10億円',
          deadline: day(10),
          stage: { steps: ['提出', '審議', '成立'], index: 1, label: '審議中' },
          qa: { what: '請求できる期限が延びる。', who: '対象の人。', when: '成立すれば来年から。' },
          links: [
            { name: '衆議院 議案経過', url: fragment },
            { name: 'http のリンク', url: 'http://example.go.jp/' },
            { name: 'あぶないリンク', url: 'javascript:alert(1)' }
          ],
          // 資料：http の資料は捨て、知らない種類は「ファイル」、名前が無ければURLの最後から
          docs: [
            { title: '法律案の概要', url: 'https://www.example.go.jp/gaiyo.pdf', kind: 'pdf' },
            { title: 'http の資料', url: 'http://example.go.jp/a.pdf', kind: 'pdf' },
            { title: '新旧対照表', url: 'https://www.example.go.jp/taisho.xlsx', kind: 'sheet' },
            { title: '', url: 'https://www.example.go.jp/x.bin', kind: 'mystery' }
          ],
          // ポイント：捨てた資料を指すものと、文の無いものは出さない。資料の番号は、残った資料に合わせて付け直す
          points: [
            { text: '請求の期限を2年延ばします。', doc: 0, page: 3, quote: '請求期限を二年延長する' },
            { text: '対照表の点です。', doc: 2, page: null, quote: '対照表の文' },
            { text: 'http の資料の点', doc: 1, page: 2, quote: 'x' },
            { text: '', doc: 0, page: 1, quote: 'y' }
          ]
        },
        { ...base, id: 'syn:min', date: today, type: 'news', theme: 'other', importance: 10, title: 'いちばん少ない項目' },
        { ...base, id: 'syn:odd', date: today, type: 'mystery', theme: 'unknown', title: '知らない種類と分野の発表', summary: '要約。', ministry: 'どこかの省', links: [{ name: '発表', url: 'https://example.go.jp/a' }] },
        { ...base, id: 'syn:noise', date: today, type: 'news', theme: 'other', importance: 99, noise: true, title: '人事異動のお知らせ' },
        { ...base, id: 'syn:long', date: day(-1), type: 'news', theme: 'other', title: long, summary: 'X'.repeat(300), ministry: 'M'.repeat(90), amount: '9'.repeat(60) },
        { ...base, id: 'syn:today', date: day(-1), type: 'grant', theme: 'industry', title: 'きょうが締切の補助金', deadline: today, ministry: 'Jグランツ掲載' },
        { ...base, id: 'syn:past', date: day(-2), type: 'grant', theme: 'industry', title: '締切を過ぎた補助金', deadline: day(-1) },
        { ...base, id: 'syn:same', date: day(-2), type: 'law', theme: 'edu', title: '題と同じ正式な名前', originalTitle: '題と同じ正式な名前' },
        { title: 'IDのない、こわれた項目' },
        { ...base, id: 'syn:baddate', date: 'きのう', type: 'news', theme: 'other', title: '日付の読めない項目' },
        'もじれつ',
        null
      ]
    };
    const synBriefing = { date: today, generatedAt: synUpdates.generatedAt, method: 'ai', items: [{ id: 'syn:ai', text: 'AIがまとめた、きょうの動き。' }, { id: 'もう無い', text: '消えた動き' }] };
    const synRun = {
      startedAt: '2026-12-31T15:00:00.000Z',
      finishedAt: '2026-12-31T15:30:00.000Z',
      sources: [
        { id: 'syn', name: 'うまくいった収集元', kind: 'rss', url: 'https://example.go.jp/news.rdf', ok: true, fetched: 1234, added: 5, ms: 800, checkedAt: '2026-12-31T15:29:00.000Z', failures: 0, lastOk: '2026-12-31T15:29:00.000Z' },
        { id: 'ng', name: '失敗した収集元', kind: 'html', url: 'http://example.go.jp/', ok: false, fetched: 0, added: 0, error: 'HTTP 503 ' + 'e'.repeat(120), ms: 30000, checkedAt: '2026-12-31T15:29:30.000Z', failures: 3, lastOk: '2026-12-30T00:00:00.000Z' },
        { id: 'once', name: '1回だけ失敗した収集元', kind: 'html', url: '', ok: false, fetched: 0, added: 0, error: '時間切れ', ms: 30000, failures: 1 },
        { id: 'same', name: '変わっていない収集元', kind: 'rss', url: '', ok: true, fetched: 0, added: 0, unchanged: true, ms: 300, checkedAt: '2026-12-25T03:00:00.000Z' },
        { id: 'jgrants', name: 'APIの収集元', kind: 'api', url: '', ok: true, fetched: 10, added: 0, ms: 5 }
      ],
      totals: { fetched: 1244, added: 5, items: 6 }
    };
    const synDatasets = {
      startedAt: '2026-12-31T14:00:00.000Z',
      finishedAt: '2026-12-31T14:01:00.000Z',
      // held：いま載せている（取り込んだ）数。直近の収集が失敗しても、この数を出す
      sources: [{ id: 'rs', name: '事業のファイル', kind: 'file', url: 'https://rssystem.go.jp/download-csv', ok: false, fetched: 0, added: 0, error: 'HTTP 500', ms: 10, checkedAt: '2026-12-31T14:00:00.000Z', failures: 2, lastOk: '2026-12-01T00:00:00.000Z', held: { projects: 1234, payees: 5678 } }],
      totals: { fetched: 0, added: 0, items: 0 }
    };
    const prefs = '北海道 / 青森県 / 岩手県 / 宮城県 / 秋田県 / 山形県 / 福島県 / 茨城県 / 栃木県 / 群馬県 / 埼玉県 / 千葉県 / 東京都';
    const synJ = {
      generatedAt: synUpdates.generatedAt,
      items: [
        { id: 'j1', title: '上限が億円の補助金', area: '全国', maxAmount: 25000000000, start: day(-10), end: day(40), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/j1' },
        { id: 'j2', title: '地域がたくさんある補助金', area: prefs, maxAmount: 2000000, start: null, end: day(0), employees: '20名以下', url: 'http://example.go.jp/j2' },
        { id: 'j3', title: 'L'.repeat(200), area: 'A'.repeat(120), maxAmount: null, start: null, end: null, employees: null, url: '' },
        { id: 'j4', title: '受付が終わった補助金', area: '東京都', maxAmount: 100, start: null, end: day(-1), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/j4' },
        { id: 'j5', title: 'これから受付の補助金', area: '東京都', maxAmount: 123456789, start: day(5), end: day(400), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/j5' },
        { title: 'IDのない補助金' }
      ]
    };
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP' });
    const json = body => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.endsWith('/data/updates/latest.json')) return route.fulfill(json(synUpdates));
      if (url.endsWith('/data/briefing.json')) return route.fulfill(json(synBriefing));
      if (url.endsWith('/data/runs/latest.json')) return route.fulfill(json(synRun));
      if (url.includes('/data/runs/datasets.json')) return route.fulfill(json(synDatasets));
      if (url.endsWith('/data/programs/jgrants.json')) return route.fulfill(json(synJ));
      if (url.endsWith('/data/calendar.json')) return route.fulfill(json([{ date: day(3), when: '', title: 'when のない予定', note: '', updateId: 'syn:ai' }, { title: '日付のない予定' }]));
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    const noOverflow = async label => {
      const m = await page.evaluate(() => {
        const win = window.innerWidth;
        const wide = [];
        if (document.documentElement.scrollWidth > win) {
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.right > win + 1 && r.width > 0 && !el.closest('.flow-scroll, .tbl-wrap, .dock')) wide.push(`${el.tagName.toLowerCase()}.${el.className && el.className.baseVal === undefined ? el.className : ''} ${Math.round(r.right)}`);
          }
        }
        return { doc: document.documentElement.scrollWidth, win, wide: wide.slice(0, 6) };
      });
      check(where, `横にはみ出さない：${label}`, m.doc <= m.win, m);
    };
    const go = async view => {
      await page.evaluate(v => {
        window.location.hash = v;
      }, view);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      await page.waitForTimeout(100);
    };
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    if (await page.locator('#shell.dock-open').count()) await page.click('.dock .icon-btn');

    // ホーム：日付は日本時間（UTC の 12月31日 15:30 は、日本では 1月1日 0:30）
    const eyebrow = (await page.locator('#v-home .home-hero .home-asof').count()) ? await page.locator('#v-home .home-hero .home-asof').innerText() : '';
    check(where, '年をまたぐ更新日時も、日本時間で出す', eyebrow === `更新 ${agoAt('2026-12-31T15:30:00.000Z', today)}` && eyebrow.includes('2027年1月1日（金）0:30'), eyebrow);
    check(where, 'きょうの動き：見つからない id は飛ばす', (await page.locator('.brief-item').count()) === 1, await page.locator('.brief-item').count());
    check(where, 'きょうの動き：AIがまとめた行に「AI要約」（行の下の1行。まとめの下には出さない）', (await page.locator('.brief-item .brief-m .up-ai').allInnerTexts()).join() === 'AI要約' && (await page.locator('.brief-foot .tag').count()) === 0, undefined);
    check(where, 'きょうの動き：一次情報は https のリンクだけを数える', (await page.locator('.brief-foot').innerText()).includes('一次情報 1件にもとづく'), await page.locator('.brief-foot').innerText());
    // 締切と予定：過ぎた締切・地域の補助金・日付の無い予定は出さず、同じ動き（予定と動きの締切）は1行に
    const agRows = await page.locator('.home-low section').nth(1).locator('.ag-row').evaluateAll(rs =>
      rs.map(r => ({ left: r.querySelector('.ag-left').innerText.replace(/\s+/g, ''), t: r.querySelector('.ag-t').innerText, m: r.querySelector('.ag-m').innerText, href: r.getAttribute('href') }))
    );
    const agT = agRows.map(r => r.t);
    // 同じ日に、実データの制度の期限（次に動く期限）が重なることがある。きょうのものが先頭にまとまり、その中にあればよい
    const todayAt = agRows.findIndex(r => r.t === 'きょうが締切の補助金');
    check(where, '締切と予定：きょうが締切のものは「きょう」で先頭に', todayAt >= 0 && agRows[todayAt].left === 'きょう' && agRows[todayAt].href === '#updates/' + encodeURIComponent('syn:today') && agRows.slice(0, todayAt + 1).every(r => r.left === 'きょう'), agRows.slice(0, todayAt + 1));
    const calRow = agRows.filter(r => r.t === 'when のない予定');
    check(where, '締切と予定：同じ動きは重ねず、when が無ければ日付から作る', calRow.length === 1 && calRow[0].left === 'あと3日' && calRow[0].m.startsWith(forms.dayText(day(3), today)) && !agT.includes('給付金の請求期限を延ばす法案'), calRow);
    check(where, '締切と予定：全国が対象の補助金だけ（Jグランツ）', agT.includes('上限が億円の補助金の締切') && !agT.some(t => t.includes('地域がたくさんある補助金')), agT);
    check(where, '締切と予定：過ぎた締切と、日付の無い予定は出さない', !agT.some(t => t.includes('締切を過ぎた補助金') || t.includes('受付が終わった補助金') || t === '日付のない予定'), agT);
    await noOverflow('home');

    // 政策の動き
    await go('updates');
    const idsShown = await page.evaluate(() => [...document.querySelectorAll('.up')].map(a => a.id));
    check(where, 'こわれた項目は捨て、ふだん外す発表は出さない', JSON.stringify(idsShown) === JSON.stringify(['up-syn:ai', 'up-syn:odd', 'up-syn:min', 'up-syn:long', 'up-syn:today', 'up-syn:past', 'up-syn:same']), idsShown);
    await noOverflow('updates（長い文字列）');
    const meta = await page.locator('[id="up-syn:ai"] .up-meta').innerText();
    check(where, 'AIが整えた項目：金額、締切（「AI要約」の札は、下の行ではなく題のすぐあと）', !meta.includes('AI要約') && meta.includes('約10億円') && /締切 (\d{4}年)?\d+月\d+日（[日月火水木金土]）・あと10日/.test(meta), meta);
    const aiTitle = await page.locator('[id="up-syn:ai"] .up-title').evaluate(t => ({ last: t.lastElementChild && t.lastElementChild.matches('span.up-ai') ? t.lastElementChild.textContent : null, before: t.lastElementChild && t.lastElementChild.previousSibling ? t.lastElementChild.previousSibling.textContent : '' }));
    check(where, 'AIが整えた項目：「AI要約」の札は、題のすぐあと（行全体がボタンなので、札はリンクにしない）', aiTitle.last === 'AI要約' && aiTitle.before === '給付金の請求期限を延ばす法案', aiTitle);
    check(where, 'AIが整えた項目：段階の印は、いまの段階のことばと、段階の数の点', (await page.locator('[id="up-syn:ai"] .up-stage .sg-w').innerText({ timeout: 3000 }).catch(() => '')).trim() === '審議中' && (await page.locator('[id="up-syn:ai"] .up-stage .sg-d i').count()) === 3, undefined);
    await page.locator('[id="up-syn:ai"] .up-h').click();
    const aiBody = page.locator('[id="up-syn:ai"] .up-body');
    check(where, '正式な名前を出す', (await aiBody.innerText()).includes('正式な名前：特定の給付金の支給に関する特別措置法の一部を改正する法律案'), undefined);
    const hrefs = await aiBody.locator('.srcs a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'リンクは https だけ。#:~:text= はそのまま', JSON.stringify(hrefs) === JSON.stringify([fragment]), hrefs);
    // 資料と、資料のポイント
    const docRows = await aiBody.locator('ul.docs li').evaluateAll(lis =>
      lis.map(li => {
        const a = li.querySelector('a');
        return [li.querySelector('.doc-k').textContent, a.textContent.trim(), a.getAttribute('href'), a.target, a.rel];
      })
    );
    // 新しいタブで開くリンクは、名前のあとに読み上げだけのひと言（components/Bits.tsx の NewTab）
    const NEW_TAB = '（新しいタブで開きます）';
    const docWant = [
      ['PDF', '法律案の概要' + NEW_TAB, 'https://www.example.go.jp/gaiyo.pdf', '_blank', 'noopener'],
      ['表', '新旧対照表' + NEW_TAB, 'https://www.example.go.jp/taisho.xlsx', '_blank', 'noopener'],
      ['ファイル', 'x.bin' + NEW_TAB, 'https://www.example.go.jp/x.bin', '_blank', 'noopener']
    ];
    check(where, '資料：https だけ、種類の印、別のタブで開く（そのことを名前のあとに言う）', JSON.stringify(docRows) === JSON.stringify(docWant), docRows);
    const ptHead = await aiBody.locator('.up-docs').nth(1).locator('.d-sub').innerText();
    check(where, '資料のポイント：「AIが作成」と、確かめてほしいこと', ptHead.includes('資料のポイント') && ptHead.includes('AIが作成') && ptHead.includes('元の文と照らして'), ptHead);
    const pts = await aiBody.locator('ul.pts li').evaluateAll(lis =>
      lis.map(li => {
        const a = li.querySelector('.pt-p');
        return [li.querySelector('.pt-t').firstChild.textContent.trim(), a && a.textContent.trim(), a && a.getAttribute('href'), a && a.target, li.querySelector('.pt-q').textContent];
      })
    );
    const ptWant = [
      ['請求の期限を2年延ばします。', '法律案の概要・3ページ' + NEW_TAB, 'https://www.example.go.jp/gaiyo.pdf#page=3', '_blank', '「請求期限を二年延長する」'],
      ['対照表の点です。', '新旧対照表' + NEW_TAB, 'https://www.example.go.jp/taisho.xlsx', '_blank', '「対照表の文」']
    ];
    check(where, '資料のポイント：ページへのリンク（#page=N）と、元の文', JSON.stringify(pts) === JSON.stringify(ptWant), pts);
    // 開いた中の段階の線：いまの段階には、行の印と同じことば
    const aiLine = await page.locator('[id="up-syn:ai"] .up-life > li').evaluateAll(ls => ls.map(li => (li.getAttribute('aria-current') === 'step' ? `【${li.querySelector('.tk-l').textContent}】` : li.querySelector('.tk-l').textContent)).join(' → '));
    check(where, '段階の線（いまの段階は、行の印と同じことば）', aiLine === '提出 → 【審議中】 → 成立', aiLine);
    check(where, 'AIが書いた動きを開くと、札の説明の1行と、その説明へのリンク', (await aiBody.locator('.ai-help a[href="#about/about-rules"]').count()) === 1 && (await aiBody.locator('.ai-help').innerText()).includes('「AI要約」の札：'), await aiBody.locator('.ai-help').allInnerTexts());
    const odd = await page.locator('[id="up-syn:odd"]').innerText();
    check(where, '知らない種類は「発表」、知らない分野は「その他」', odd.includes('発表') && odd.includes('その他'), odd);
    check(where, '段階のない項目には、段階の目盛りを出さない', (await page.locator('[id="up-syn:odd"] .up-stage').count()) === 0, undefined);
    await page.locator('[id="up-syn:min"] .up-h').click();
    // 何もない項目でも「ウォッチする」は出す。要点・資料の枠は出さない
    const minBody = page.locator('[id="up-syn:min"] .up-body');
    const minBtns = (await minBody.locator('.btn').allInnerTexts()).map(t => t.trim());
    check(
      where,
      '何もない項目を開いたとき',
      JSON.stringify(minBtns) === JSON.stringify(['ウォッチする']) &&
        (await minBody.innerText()).trim().endsWith('この発表には、一次情報のリンクがありません。') &&
        (await minBody.locator('.qa, .up-docs').count()) === 0,
      await minBody.innerText()
    );
    check(where, 'きょうが締切', (await page.locator('[id="up-syn:today"] .up-meta').innerText()).includes('・きょうまで'), undefined);
    check(where, '過ぎた締切は出さない', !(await page.locator('[id="up-syn:past"] .up-meta').innerText()).includes('締切'), undefined);
    await page.locator('[id="up-syn:same"] .up-h').click();
    check(where, '題と同じ「正式な名前」は出さない', !(await page.locator('[id="up-syn:same"]').innerText()).includes('正式な名前：'), undefined);
    await upOpen(page);
    await page.locator('#upAll').check();
    check(where, 'すべての発表を表示：人事なども出る（同じ日は重要度の高い順で先頭）', (await page.locator('.up').first().getAttribute('id')) === 'up-syn:noise', await page.locator('.up').first().getAttribute('id'));
    await upOpen(page);
    await page.locator('#upAll').uncheck();
    await upFill(page, 'どこかの省');
    check(where, 'キーワード：発表元でも見つかる', (await page.locator('.up').count()) === 1, undefined);
    await upFill(page, '');
    await noOverflow('updates（開いたあと）');
    await page.screenshot({ path: SHOTS ? path.join(SHOTS, `synthetic-updates-${size.name}.png`) : undefined, fullPage: true });

    // Jグランツ
    await go('find');
    await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
    const cards = await page.locator('#v-find .prog').allInnerTexts();
    check(where, 'Jグランツ：受付が終わったものと、こわれた項目は出さない', cards.length === 4, cards.length);
    check(where, 'Jグランツ：締切の近い順（締切のないものは最後）', cards[0].includes('地域がたくさんある補助金') && cards[3].includes('LLLL'), cards.map(c => c.slice(0, 30)));
    check(where, 'Jグランツ：万円と、きょうまで', cards[0].includes('上限 200万円') && cards[0].includes('・きょうまで') && cards[0].includes('北海道、青森県、ほか11地域') && cards[0].includes('20名以下'), cards[0]);
    check(where, 'Jグランツ：億円と、あとN日', cards[1].includes('上限 250億円') && cards[1].includes('・あと40日'), cards[1]);
    // 上限額は切り上げない（1億2,345万6,789円を「1億2,346万円」と、公表より多く言わない）
    check(where, 'Jグランツ：これから受付（上限額は公表の額どおり）', cards[2].includes('受付前') && cards[2].includes('上限 1億2,345万6,789円'), cards[2]);
    check(where, 'Jグランツ：上限額や締切が分からないとき', cards[3].includes('上限額の記載なし') && cards[3].includes('受付中'), cards[3].slice(0, 80));
    const jHrefs = await page.locator('#v-find .prog a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'Jグランツ：https でないリンクは出さない', JSON.stringify(jHrefs) === JSON.stringify(['https://www.jgrants-portal.go.jp/subsidy/j1', 'https://www.jgrants-portal.go.jp/subsidy/j5']), jHrefs);
    const opts = await page.locator('#jgArea option').allInnerTexts();
    check(where, 'Jグランツ：地域の選択肢', opts[1] === '全国' && opts.includes('東京都') && opts.includes('宮城県') && opts.length === 16, opts);
    await page.selectOption('#jgArea', '宮城県');
    check(where, 'Jグランツ：並んだ地域の1つでも絞れる', (await page.locator('#v-find .prog').count()) === 1, undefined);
    await page.selectOption('#jgArea', '');
    await noOverflow('find（Jグランツ、長い文字列）');
    await page.screenshot({ path: SHOTS ? path.join(SHOTS, `synthetic-jgrants-${size.name}.png`) : undefined, fullPage: true });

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

    // チャット：作ったデータでも答える
    if (size.width < 760) await page.click('.tabbar button');
    else await page.click('.hdr .btn-ai');
    await page.fill('#q', '「給付金の請求期限を延ばす法案」をわかりやすく説明して');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.dock .msg.ai .act');
    const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
    check(where, 'チャット：1件の動きを説明して開く', ans.includes('AIが整えた要約です。') && ans.includes('いまの段階は「審議中」です。') && (await page.evaluate(() => location.hash)).startsWith('#updates/'), ans + ' ／ ' + (await page.evaluate(() => location.hash)));
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  /*
   * ---------- このサイトについて：情報源ごとの記録の「直近の確認」を、表の形と札の形のどの幅でも ----------
   * 表の形（760・1180・1440・1920）：どの行も、件数の行（取得 …件 ・ 新着 …件）と「…に確認」の行がそれぞれ1行で、字は欄の中（欄は行の幅を保つ）。
   * 札の形（320・390）：日付・時刻・「に確認」・「取得 …件 ・」・「新着 …件」の途中では折り返さず、どの字も札の外に出ない（0.5px まで）
   */
  if (!(data.run && data.run.sources.length)) {
    skip('このサイトについて（情報源ごとの記録）', '情報源ごとの記録：「直近の確認」の行の形', 'データに、情報源ごとの記録が無い');
  } else {
    for (const width of [320, 390, 760, 1180, 1440, 1920]) {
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
        const shape = width < 600 ? '札' : '表';
        check(where, `情報源ごとの記録は${shape}の形`, m.stacked === (width < 600), m.stacked);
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

  /*
   * ---------- 公募・意見募集の、きょうの状態と、AIが書いた文の札（実データに、作った動きを足して） ----------
   * 締切を過ぎた公募・意見募集は、どこでも「…は終了」と、その日（題は発表元の言葉のまま。状態は題の横の印で言う）。
   * 締切の日付の無い公募は、状態を言わない。AIが書いた題・要約・要点は、政策の動きのカードのほかでも（お金の流れの「関連する動き」・さがすの行
   * （動きと、その動きから題を写した追える案件）・ウォッチの案件・待ち受けに合った行・締切の札・前回からの変化・ホームの行・かんたん応答の答え）
   * 「AI要約」の札を付ける（「このサイトについて」の「札のないものは、発表元の文か、人が書いた文です」）。
   * いまの実データにはAIが書いた動きが無いので、1件を足して確かめる。追える案件（matters.json）にも、その動きと、締め切られた意見募集の案件を足す
   * （いまの段階が「意見募集」の案件は、実データにはまだ無い）
   */
  {
    const theme = data.budget.use[0].theme;
    const dayAt = n => new Date(Date.parse(today + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
    // 文と一覧の日（「12月20日（日）」。年がちがえば年から：docs/dates.md）
    const dl = ymd => forms.dayText(ymd, today);
    // 見つけた日時は、確かめの「いま」の1時間前（「確認しました」のあとは、前回からの変化にしない）
    const base = { sourceId: 'syn', firstSeen: new Date(NOW_MS - HOUR_MS).toISOString(), date: today, theme, links: [{ name: '発表', url: 'https://www.example.go.jp/syn' }], ministry: '厚生労働省', importance: 60, enriched: 'rules' };
    const AI_T = 'AI題テスト：作った省令案への意見募集';
    const CLOSED_T = 'テストの補助金（三次公募）';
    const syn = [
      // AIが書いた題・要約・要点。意見募集は、あと3日
      { ...base, id: 'syn:ai-call', type: 'system', importance: 100, enriched: 'ai', title: AI_T, summary: 'AIが書いた要約の文です。', qa: { what: 'AIが書いた何が変わる', who: 'AIが書いただれに', when: 'AIが書いたいつ' }, stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, deadline: dayAt(3) },
      // 3日前に締め切られた公募（収集したときの段階の名前は「公募中」のまま）
      { ...base, id: 'syn:closed-call', type: 'grant', importance: 99, title: CLOSED_T, summary: 'Jグランツに掲載された補助金です。', stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' }, deadline: dayAt(-3) },
      // きのう締め切られた意見募集
      { ...base, id: 'syn:closed-comment', type: 'system', importance: 40, title: 'テストの告示案への意見募集', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, deadline: dayAt(-1) },
      // 締切の日付の無い公募（状態は言わない）
      { ...base, id: 'syn:nodate-call', type: 'grant', importance: 30, title: 'テストの締切の書かれていない公募', stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' } }
    ];
    const brief = { date: today, generatedAt: `${today}T00:00:00.000Z`, method: 'rules', items: [{ id: 'syn:ai-call', text: '' }, { id: 'syn:closed-call', text: '' }] };
    // 動きから題と段階を写した案件（国会の議案と同じく、動きと同じID）。いまの段階は「意見募集」
    const matterOf = u => ({ id: u.id, title: u.title, type: u.type, theme: u.theme, steps: u.stage.steps, cur: u.stage.index, ...(u.summary ? { summary: u.summary } : {}), events: [{ date: today, at: 0, text: u.title, updateId: u.id, links: u.links }], links: u.links, updateIds: [u.id], origin: 'bill', updatedAt: today });
    // 未定の点の札を見る案件：同じ段階に、AIが整理した点（by: 'ai'）と、そのあとに人が整理した点を1つずつ（実データの点は、どれも人が整理した点）。
    // 「AIが整理」の札が2つの札のあいだに入るので、どちらの札の印かが、間の広さで分かるかも見る。
    // ウォッチはせず、#watch/案件 で上に出して見る。分野は書かない（お金の流れの「関連する動き」に並ばないように）
    const OPEN_M = 'syn:open-points';
    const OPEN_AI = '作った点：交付の時期';
    const OPEN_HUMAN = '作った点：対象の範囲';
    const openMatter = {
      id: OPEN_M,
      title: '作った案件：未定の点の札',
      type: 'system',
      steps: ['閣議決定', '国会に提出', '成立'],
      cur: 0,
      events: [{ date: today, at: 0, text: '作った案件の閣議決定', links: base.links }],
      open: [
        { q: OPEN_AI, s: '交付時期', at: 1, basis: 'silent', by: 'ai' },
        { q: OPEN_HUMAN, s: '対象', at: 1, basis: 'said', by: 'curated' }
      ],
      links: base.links,
      updateIds: [],
      origin: 'curated',
      updatedAt: today
    };
    const synMatters = [matterOf(syn[0]), matterOf(syn[2]), openMatter];
    // 人が書いた題で、要点のある動き（「AIに聞く」のボタンは、要点のある動きに出る）。データに無ければ、人が書いた実際の動きを写して
    // 要点を足したもの（cases.cjs の humanQaUpdate）を、この確かめの動きのファイルに足す
    const humanQaReal = cases.real(data.updates.items.find(x => x.qa && x.enriched !== 'ai' && !x.noise) || null);
    const humanQaC = humanQaReal ? null : cases.humanQaUpdate(data);
    const humanQa = humanQaReal || (humanQaC && humanQaC.item);
    const COMMENT_T = syn[2].title;
    for (const size of SIZES) {
      const where = `受付の状態とAIの札/${size.name}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP' });
      // 最後に「ウォッチしたあと、データから消えた」を見るときは、AIが書いた動きと、その案件を外す（gone）。
      // そのあと、案件のファイルも読めなくする（mattersFail。ウォッチの案件は、控えの題だけで出る）
      let gone = false;
      let mattersFail = false;
      const kept = xs => (gone ? xs.filter(x => x.id !== 'syn:ai-call') : xs);
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (url.endsWith('/data/updates/latest.json')) {
          const res = await route.fetch();
          const j = await res.json();
          j.items = [...kept(syn), ...(humanQaC ? [humanQaC.item] : []), ...j.items];
          return route.fulfill({ response: res, json: j });
        }
        if (url.endsWith('/data/matters.json')) {
          if (mattersFail) return route.fulfill({ status: 500, contentType: 'text/plain', body: 'error' });
          const res = await route.fetch();
          const j = await res.json();
          j.items = [...kept(synMatters), ...j.items];
          return route.fulfill({ response: res, json: j });
        }
        if (url.endsWith('/data/briefing.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...brief, items: kept(brief.items) }) });
        return route.continue();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        const at = m.location().url || '';
        // 案件のファイルをわざと読めなくしたあとの、その読み込みの失敗は数えない
        if ((m.type() === 'error' || m.type() === 'warning') && !at.startsWith('https://fonts.') && !(mattersFail && at.endsWith('/data/matters.json'))) errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      const go = async hash => {
        await page.evaluate(h => {
          window.location.hash = h;
        }, hash);
        await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
        await page.waitForTimeout(150);
      };
      const inner = async sel => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
      const NOW_WORDS = /受付中|公募中|意見募集中/;
      // 行の1行目（.row-t）・2行目（.row-s）の文（札の文字は除く）と、札ごとに、その行の始めから札までの文（札が、どの文字のすぐあとにあるか）
      const tagRows = sel =>
        page.locator(sel).evaluateAll(rs =>
          rs.map(r => {
            const plain = el => {
              const c = el.cloneNode(true);
              for (const t of c.querySelectorAll('.up-ai')) t.remove();
              return c.textContent;
            };
            const before = [...r.querySelectorAll('.up-ai')].map(tag => {
              const g = document.createRange();
              g.setStart(tag.closest('.row-t, .row-s') || r, 0);
              g.setEndBefore(tag);
              return g.toString();
            });
            return { t: plain(r.querySelector('.row-t')), s: plain(r.querySelector('.row-s')), ai: before.length > 0, before };
          })
        );
      /**
       * どの札も、AIが書いた題のすぐあと（「の締切」「が出ました」・日付など、サイトが書いた文の横には付けない）。
       * 題をかぎかっこで囲んだ文（「「題」が出ました」）では、閉じかっこのすぐあと（かっこの中には入れない）
       */
      const afterTitle = rows => rows.every(r => r.before.every(b => b.endsWith(AI_T) || b.endsWith(`${AI_T}」`)));
      // AIに聞く（狭い画面は下のタブの帯から、広い画面はヘッダーのボタンから開く）
      const setDock = async open => {
        if ((await page.locator('#shell.dock-open').count()) === (open ? 1 : 0)) return;
        if (open) await page.click(size.width < 920 ? '.tabbar button' : '.hdr .btn-ai');
        else await page.click('.dock .icon-btn');
        await page.waitForSelector(open ? '#shell.dock-open' : '#shell:not(.dock-open)');
      };
      const ask = async q => {
        const before = await page.locator('.dock .msg.ai').count();
        await page.fill('#q', q);
        await page.keyboard.press('Enter');
        await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
        // 答えを出し終えるまで待つ（出しているあいだは、次の質問を送れない）
        await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
        return page.locator('.dock .msg.ai .bub').last().innerText();
      };
      // 読み上げに使う名前は、Chromium の読み上げの木（アクセシビリティツリー）で見る
      const cdp = await context.newCDPSession(page);
      /** sel に合う要素ごとの、Chromium が計算した名前（文書の順） */
      const axNames = async sel => {
        const { result } = await cdp.send('Runtime.evaluate', { expression: `Array.from(document.querySelectorAll(${JSON.stringify(sel)}))` });
        const { result: props } = await cdp.send('Runtime.getProperties', { objectId: result.objectId, ownProperties: true });
        const names = [];
        for (const p of props.filter(x => /^\d+$/.test(x.name)).sort((a, b) => Number(a.name) - Number(b.name))) {
          const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { objectId: p.value.objectId, fetchRelatives: false });
          names.push(nodes[0] && nodes[0].name ? nodes[0].name.value : '');
        }
        await cdp.send('Runtime.releaseObject', { objectId: result.objectId });
        return names;
      };
      /** 題のボタン（sel）ごとに、題の文（中の札の文字は除く）・札がボタンの中にあるか・Chromium の名前 */
      const lkRows = async sel => {
        const names = await axNames(sel);
        const rows = await page.locator(sel).evaluateAll(bs =>
          bs.map(b => {
            const c = b.cloneNode(true);
            for (const t of c.querySelectorAll('.up-ai')) t.remove();
            return { t: c.textContent, tag: !!b.querySelector('.up-ai') };
          })
        );
        return rows.map((r, i) => ({ ...r, name: names[i] }));
      };
      // 作ったAIの文（題・要約・要点・AIが整理した未定の点）。名前や説明がこれを引くなら、AIの印（「AI要約」「［AI要約］」「AIが整理」）が要る
      const AI_TEXTS = [AI_T, syn[0].summary.replace(/。$/, ''), ...Object.values(syn[0].qa), OPEN_AI];
      /**
       * いまの画面の読み上げの木の、名前と説明（文字だけの節は除く。リンク・ボタン・見出し・名前の付いた欄など）のうち、作ったAIの文を引くものの数と、
       * AIの印の無いもの。見えていないもの（折りたたまれた中身など）は木に無いので、見ない
       */
      const axAudit = async () => {
        const { nodes } = await cdp.send('Accessibility.getFullAXTree');
        const out = { n: 0, bad: [] };
        for (const x of nodes) {
          if (x.ignored || !x.role || ['StaticText', 'InlineTextBox', 'LineBreak'].includes(x.role.value)) continue;
          for (const [k, v] of [['名前', x.name && x.name.value], ['説明', x.description && x.description.value]]) {
            if (!v || !AI_TEXTS.some(s => v.includes(s))) continue;
            out.n++;
            if (!/AI要約|AIが整理/.test(v)) out.bad.push(`${x.role.value}の${k}「${v.replace(/\s+/g, ' ')}」`);
          }
        }
        return out;
      };
      /** 画面を移る（決まった時間は待たない。その画面と、待つもの（sel）が出るまで待つ） */
      const visit = async (hash, sel) => {
        await page.evaluate(h => {
          window.location.hash = h;
        }, hash);
        await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
        await page.waitForSelector(sel, { timeout: 8000 }).catch(() => undefined);
      };
      await page.goto(BASE + '#updates');
      await page.waitForSelector('section.view[data-view="updates"]');
      if (await page.locator('#shell.dock-open').count()) await page.click('.dock .icon-btn');

      // 政策の動きのカード
      const card = id => `[id="up-${id}"]`;
      await upFill(page, 'テスト');
      const ai = { st: await inner(`${card('syn:ai-call')} .up-stage .up-st`), meta: await inner(`${card('syn:ai-call')} .up-meta`), tag: await page.locator(`${card('syn:ai-call')} .up-title .up-ai`).count() };
      check(where, '政策の動き：受付中の意見募集は「意見募集中」と締切（あと3日）。AIが書いた動きに「AI要約」', ai.st === '意見募集中' && ai.meta.includes(`締切 ${dl(dayAt(3))}・あと3日`) && ai.tag === 1, ai);
      const closed = { title: await inner(`${card('syn:closed-call')} .up-title`), st: await inner(`${card('syn:closed-call')} .up-stage .up-st`), cls: await page.locator(`${card('syn:closed-call')} .up-st.closed`).count(), all: await inner(card('syn:closed-call')) };
      check(
        where,
        '政策の動き：締切を過ぎた公募は「公募は終了」とその日。題は発表元の言葉のまま、受付中とは言わない',
        closed.title === CLOSED_T && closed.st === '公募は終了' && closed.cls === 1 && closed.all.includes(`${dl(dayAt(-3))}で締め切られました`) && !NOW_WORDS.test(closed.all.replace(closed.title, '')),
        closed
      );
      const cc = await inner(card('syn:closed-comment'));
      check(where, '政策の動き：締切を過ぎた意見募集は「意見募集は終了」とその日', cc.includes('意見募集は終了') && cc.includes(`${dl(dayAt(-1))}で締め切られました`) && !NOW_WORDS.test(cc), cc);
      const nd = await inner(card('syn:nodate-call'));
      check(where, '政策の動き：締切の日付が無い公募は、状態を言わない（段階の名前だけ）', !NOW_WORDS.test(nd) && !nd.includes('終了') && (await page.locator(`${card('syn:nodate-call')} .up-st`).count()) === 0 && nd.includes('公募'), nd);
      // 開くと、段階の線も、状態を言わない名前（「公募中」→「公募」）
      await page.locator(`${card('syn:closed-call')} .up-h`).click();
      await page.waitForSelector(`${card('syn:closed-call')} .up-life > li`, { timeout: 8000 }).catch(() => undefined);
      const steps = await page.locator(`${card('syn:closed-call')} .up-life > li`).evaluateAll(ls => ls.map(li => (li.getAttribute('aria-current') === 'step' ? `【${li.querySelector('.tk-l').textContent}】` : li.querySelector('.tk-l').textContent)).join(' → '));
      check(where, '政策の動き：段階の線は、状態を言わない名前', steps === '【公募】 → 採択', steps);
      await page.locator(`${card('syn:closed-call')} .up-h`).click();
      // ウォッチに足しておく（あとでウォッチの案件を見る）。AIが書いた動きは、締切もウォッチする（締切の札を見る）
      for (const id of ['syn:ai-call', 'syn:closed-call']) {
        await page.locator(`${card(id)} .up-h`).click();
        await page.locator(`${card(id)} .up-acts button:has-text("ウォッチする")`).click();
        if (id === 'syn:ai-call') await page.locator(`${card(id)} .up-acts button:has-text("締切をウォッチ")`).click();
        await page.locator(`${card(id)} .up-h`).click();
        if (id !== 'syn:ai-call') continue;
        // ウォッチ中の案件が、AIが書いた動きから題を写した案件だけのとき：ウォッチの画面の質問の例は、その題を引かない
        // （質問の例は、押すとそのまま聞いた文になり、札を付けられない）。かわりに、ウォッチの一覧を聞く
        await go('watch');
        await setDock(true);
        await page.waitForSelector('.dock .sugg button');
        const ws = await page.locator('.dock .sugg button').allTextContents();
        check(where, 'AIに聞く：ウォッチの画面の質問の例に、AIが書いた題を引かない（「いま何をウォッチしている？」を聞く）', ws[0] === 'いま何をウォッチしている？' && !ws.some(q => q.includes(AI_T)), ws);
        await setDock(false);
        await go('updates');
        await upFill(page, 'テスト');
      }
      await upFill(page, '');

      // AIに聞く：開いている動きの題がAIの題なら、「いま見ている画面」の1行で、その題のすぐあとに「AI要約」。人の題には付けない。
      // 質問の例にも、AIが書いたことばを引かない
      /** 「いま見ている画面」の1行（札の数と、札の前までの文）と、質問の例 */
      const ctxNow = () =>
        page.evaluate(() => {
          const b = document.querySelector('.dock .ctx b');
          const tag = b.querySelector('.up-ai');
          const g = document.createRange();
          g.setStart(b, 0);
          if (tag) g.setEndBefore(tag);
          return {
            line: b.textContent,
            before: tag ? g.toString() : null,
            tags: b.querySelectorAll('.up-ai').length,
            mark: tag ? { tag: tag.tagName, href: tag.getAttribute('href'), name: tag.getAttribute('aria-label') } : null,
            sugg: [...document.querySelectorAll('.dock .sugg button')].map(x => x.textContent)
          };
        });
      /**
       * 札のうち、リンクやボタンの中に無いのに、札の説明（#about/about-rules）へのリンクでないもの（その札からは、説明へ行けない）。
       * 「このサイトについて」の札の説明の中で見せている札（説明そのもの）は除く
       */
      const loneMarks = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('.up-ai')]
            .filter(t => !t.closest('#about-rules') && !(t.parentElement && t.parentElement.closest('a, button')) && !(t.matches('a') && t.getAttribute('href') === '#about/about-rules'))
            .map(t => `${(t.closest('[id]') || {}).id || ''} ${t.tagName}「${t.textContent}」`)
        );
      const dockLine = async id => {
        await go('updates/' + encodeURIComponent(id));
        await setDock(true);
        await page.waitForSelector('.dock .ctx b');
        return ctxNow();
      };
      /** 画面のボタン（sel）で聞く：聞いた文（自分の吹き出し）・答え・そのときのアドレスと「いま見ている画面」の1行 */
      const pressAsk = async sel => {
        // 狭い画面では、開いた「AIに聞く」が画面をおおうので、閉じてから押す（押すと開く）
        await setDock(false);
        const before = await page.locator('.dock .msg.ai').count();
        await page.locator(sel).first().click();
        await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
        await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
        await page.waitForSelector('.dock .ctx b');
        return {
          q: (await page.locator('.dock .msg.user').last().innerText()).trim(),
          a: await page.locator('.dock .msg.ai .bub').last().innerText(),
          hash: await page.evaluate(() => decodeURIComponent(location.hash)),
          ...(await ctxNow())
        };
      };
      const dAi = await dockLine('syn:ai-call');
      check(
        where,
        'AIに聞く：画面の1行で、開いている動きのAIが書いた題のすぐあとに「AI要約」。質問の例には、その題も要約も引かない',
        dAi.tags === 1 && dAi.before.endsWith(` › ${AI_T}`) && dAi.sugg.length > 0 && !dAi.sugg.some(q => q.includes(AI_T) || q.includes('AIが書いた')),
        dAi
      );
      // 「いま見ている画面」の1行は、リンクやボタンの外なので、札そのものが札の説明へのリンク（読み上げの名前つき）。
      // この画面（AIが書いた動きを開き、AIに聞くを開いたところ）の、リンクやボタンの外の札は、どれも札の説明へのリンク
      check(
        where,
        'AIに聞く：画面の1行の札は、リンクやボタンの外なので、札の説明（#about/about-rules）へのリンクで、読み上げの名前つき',
        !!dAi.mark && dAi.mark.tag === 'A' && dAi.mark.href === '#about/about-rules' && dAi.mark.name === 'AI要約：AIが、発表のページと資料から作った文です。札の説明を開きます',
        dAi.mark
      );
      const lone = await loneMarks();
      check(where, '札：リンクやボタンの外にある札は、どれも札の説明（#about/about-rules）へのリンク（政策の動きを開き、AIに聞くを開いたところ）', lone.length === 0, lone);
      // その札をキーボードで押すと、「このサイトについて」の札の説明の節へ移り、フォーカスもそこ（本文にかぶせて開いていた「AIに聞く」は閉じる）
      const dockMark = page.locator('.dock .ctx b a.up-ai');
      if (await dockMark.count()) {
        await dockMark.focus();
        await page.keyboard.press('Enter');
        await page
          .waitForFunction(() => location.hash === '#about/about-rules' && !!document.activeElement && !!document.activeElement.closest('#about-rules'), null, { timeout: 8000 })
          .catch(() => undefined);
      }
      const fromDock = await page.evaluate(() => ({
        hash: location.hash,
        focus: document.activeElement ? `${document.activeElement.tagName}#${document.activeElement.id}` : null,
        inSection: !!document.activeElement && !!document.activeElement.closest('#about-rules'),
        dock: !!document.querySelector('#shell.dock-open')
      }));
      check(
        where,
        `AIに聞く：画面の1行の札をキーボードで押すと、札の説明の節へ移り、フォーカスもそこ${size.width < 920 ? '（かぶせて開いていた「AIに聞く」は閉じる）' : ''}`,
        fromDock.hash === '#about/about-rules' && fromDock.inSection && (size.width >= 920 || !fromDock.dock),
        fromDock
      );
      const dHuman = await dockLine('syn:closed-call');
      check(where, 'AIに聞く：人が書いた題の動きを開いているときは、画面の1行に札を付けない', dHuman.tags === 0 && dHuman.line.endsWith(` › ${CLOSED_T}`), dHuman);
      // 政策の動きのカードの「AIに聞く」：AIが書いた題は、聞いた文（自分の吹き出し。札を付けられない）に引かず、「この件」で聞く。
      // 答えは開いている動きのことで、画面の1行に、その題と札。人が書いた題なら、これまでどおり題で聞く
      await go('updates/' + encodeURIComponent('syn:ai-call'));
      const bAi = await pressAsk(`${card('syn:ai-call')} .up-body button:has-text("AIに聞く")`);
      check(
        where,
        '政策の動きのカードの「AIに聞く」：AIが書いた題を聞いた文に引かず「この件」で聞く。答えはその動きのこと、画面の1行に題と札',
        bAi.q === 'この件をわかりやすく説明して' && bAi.a.includes('［AI要約］AIが書いた要約の文です。') && bAi.a.includes(`意見募集は${dl(dayAt(3))}まで（あと3日）です。`) && bAi.tags === 1 && bAi.before.endsWith(` › ${AI_T}`),
        bAi
      );
      // 人が書いた題で、要点のある動き（上の humanQa。データに無ければ作ったもの）
      const humanLabel = '政策の動きのカードの「AIに聞く」：人が書いた題は、題で聞く（「「題」をわかりやすく説明して」）';
      cases.ran(where, humanLabel, humanQa, '人が書いた題で、要点のある動きが、データに無い', humanQaC && humanQaC.from);
      if (!humanQa) check(where, `${humanLabel}（作った場合）：データから、作るもとの動きが見つかる`, false, '人が書いた、ふだん外す発表でない動きが無い');
      else {
        await go('updates/' + encodeURIComponent(humanQa.id));
        await page.waitForSelector(`${card(humanQa.id)} .up-body`, { timeout: 8000 }).catch(() => undefined);
        const bHuman = await pressAsk(`${card(humanQa.id)} .up-body button:has-text("AIに聞く")`);
        check(where, humanLabel, bHuman.q === `「${humanQa.title}」をわかりやすく説明して` && bHuman.tags === 0, bHuman);
      }
      await setDock(false);
      await go('updates');

      // お金の流れ：関連する動き（いちばん上の使いみちの分野。足した2件が、重要度の高い順に出る）
      // 段階の印は、政策の動き・ホームの行と同じ（状態の札と、締切の日付の1行）
      await go('flow');
      if (size.width < 1180 && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
      const rel = await page.locator('.detail .d-sub:has-text("関連する動き") ~ button.d-link').evaluateAll(bs =>
        bs.map(b => ({
          t: b.querySelector('.d-link-t').firstChild.textContent,
          ai: !!b.querySelector('.d-link-t .up-ai'),
          m: b.querySelector('.d-link-m').textContent,
          st: (b.querySelector('.d-link-m .sg .up-st, .d-link-m .sg .sg-w') || {}).textContent || ''
        }))
      );
      check(
        where,
        'お金の流れ：関連する動きにも、AIの札と、きょうの状態の札と日付（締切を過ぎたら「…は終了」と締め切られた日）',
        rel.length === 2 &&
          rel[0].t === AI_T && rel[0].ai && rel[0].st === '意見募集中' && rel[0].m.includes(`締切 ${dl(dayAt(3))}・あと3日`) &&
          rel[1].t === CLOSED_T && !rel[1].ai && rel[1].st === '公募は終了' && rel[1].m.includes(`${dl(dayAt(-3))}で締め切られました`) && !NOW_WORDS.test(rel[1].m),
        rel
      );

      // さがす：行の札と状態
      // 行き先で見分ける：政策の動きは #updates/…、追える案件は #watch/…
      const rowOf = async (word, t, kind = 'updates') => {
        await go('search/' + encodeURIComponent(word));
        await page.waitForSelector('#v-search a.sx-row', { timeout: 8000 }).catch(() => undefined);
        // 追える案件のファイルは、最初の画面のあとに届くことがある
        if (kind === 'watch') await page.waitForSelector('#v-search a.sx-row[href^="#watch/"]', { timeout: 8000 }).catch(() => undefined);
        // st：段階の印の札のことば（公募・意見募集の状態の札か、いまの段階のことばの札）、dots：段階の点の数
        const rows = await page.locator('#v-search a.sx-row').evaluateAll(as =>
          as.map(a => ({
            t: a.querySelector('.sx-t').textContent,
            ai: !!a.querySelector('.sx-t .up-ai'),
            c: (a.querySelector('.sx-c') || {}).textContent || '',
            st: (a.querySelector('.sx-c .sg .up-st, .sx-c .sg .sg-w') || {}).textContent || '',
            dots: a.querySelectorAll('.sx-c .sg-d i').length,
            href: a.getAttribute('href')
          }))
        );
        return rows.find(r => r.t.startsWith(t) && r.href.startsWith(`#${kind}/`)) || null;
      };
      const rAi = await rowOf('AI題テスト', AI_T);
      const rClosed = await rowOf('テストの補助金', CLOSED_T);
      // 公募・意見募集の状態は、政策の動きのカードと同じ札（「意見募集中」「公募は終了」）と、締切の日付の1行。段階の点も並べる
      check(where, 'さがす：AIが書いた題の行に「AI要約」、受付中なら状態の札と締切の日', !!rAi && rAi.ai && rAi.st === '意見募集中' && rAi.dots >= 2 && rAi.c.includes(`締切 ${dl(dayAt(3))}・あと3日`), rAi);
      check(where, 'さがす：締切を過ぎた公募の行は「公募は終了」の札と締め切られた日（受付中とは言わない）', !!rClosed && !rClosed.ai && rClosed.st === '公募は終了' && rClosed.c.includes(`${dl(dayAt(-3))}で締め切られました`) && !NOW_WORDS.test(rClosed.c), rClosed);
      // 追える案件の行：題を写した動きがAIの題なら札。いまの段階が意見募集なら、ウォッチの案件の札と同じく、きょうの状態と日付（「いま：意見募集」と言わない）
      const mAi = await rowOf('AI題テスト', AI_T, 'watch');
      const mClosed = await rowOf('テストの告示案', COMMENT_T, 'watch');
      check(where, 'さがす：AIが書いた動きから題を写した案件の行に「AI要約」と、意見募集中の札・締切の日', !!mAi && mAi.ai && mAi.st === '意見募集中' && mAi.c.includes(`締切 ${dl(dayAt(3))}・あと3日`) && !mAi.c.includes('いま：'), mAi);
      check(where, 'さがす：締切を過ぎた意見募集の段階にある案件の行は「意見募集は終了」の札と締め切られた日（「いま：意見募集」と言わない）', !!mClosed && !mClosed.ai && mClosed.st === '意見募集は終了' && mClosed.c.includes(`${dl(dayAt(-1))}で締め切られました`) && !mClosed.c.includes('いま：') && !NOW_WORDS.test(mClosed.c), mClosed);

      // ウォッチの案件：題の札と、公募・意見募集の、きょうの状態
      await go('watch');
      const wm = async id => ({
        title: await inner(`article[id="wm-${id}"] .wm-title`),
        ai: await page.locator(`article[id="wm-${id}"] .wm-title .up-ai`).count(),
        call: (await page.locator(`article[id="wm-${id}"] .wm-call`).count()) ? await inner(`article[id="wm-${id}"] .wm-call`) : ''
      });
      const wAi = await wm('syn:ai-call');
      const wClosed = await wm('syn:closed-call');
      check(where, 'ウォッチ：AIが書いた動きの案件の題に「AI要約」、意見募集中と締切', wAi.ai === 1 && wAi.call.includes('意見募集中') && wAi.call.includes(`締切 ${dl(dayAt(3))}・あと3日`), wAi);
      // 押せる行の外の札は、それ自体が「このサイトについて」の札の説明へのリンク（題のすぐあと。読み上げの名前は、何の札かと、説明を開くこと）。
      // キーボードで札まで進んで Enter を押すと、その節が開く
      const wLink = await page.locator('article[id="wm-syn:ai-call"] .wm-title').evaluate(h => {
        const a = h.lastElementChild;
        return { tag: a && a.tagName, href: a && a.getAttribute('href'), name: a && a.getAttribute('aria-label'), before: a && a.previousSibling ? a.previousSibling.textContent : '' };
      });
      check(
        where,
        'ウォッチ：AIが書いた題のすぐあとの札は、札の説明（#about/about-rules）へのリンクで、読み上げの名前つき',
        wLink.tag === 'A' && wLink.href === '#about/about-rules' && wLink.name === 'AI要約：AIが、発表のページと資料から作った文です。札の説明を開きます' && wLink.before === AI_T,
        wLink
      );
      const loneW = await loneMarks();
      check(where, '札：リンクやボタンの外にある札は、どれも札の説明（#about/about-rules）へのリンク（ウォッチの画面）', loneW.length === 0, loneW);
      // 札がリンクでなければ押さない（そのときは、下の確かめが失敗する）
      const markLink = page.locator('article[id="wm-syn:ai-call"] .wm-title a.up-ai');
      if (await markLink.count()) {
        await markLink.focus();
        await page.keyboard.press('Enter');
        await page.waitForSelector('#about-rules', { timeout: 8000 }).catch(() => undefined);
      }
      const helpAt = await page.evaluate(() => ({ hash: location.hash, text: (document.getElementById('about-rules') || {}).innerText || '' }));
      check(where, 'ウォッチ：札のリンクをキーボードで押すと、「このサイトについて」の札の説明の節が開く', helpAt.hash === '#about/about-rules' && helpAt.text.includes('の札が付いた文'), { hash: helpAt.hash, text: helpAt.text.slice(0, 120) });
      await go('watch');
      check(where, 'ウォッチ：締切を過ぎた公募の案件は「公募は終了」とその日', wClosed.ai === 0 && wClosed.call.includes('公募は終了') && wClosed.call.includes(`${dl(dayAt(-3))}で締め切られました`) && !NOW_WORDS.test(wClosed.call), wClosed);
      // 開いた中身の「内容」にも札。段階の線は、状態を言わない名前
      await page.locator(`article[id="wm-syn:ai-call"] .wm-open`).click();
      check(where, 'ウォッチ：AIが書いた「内容」に「AI要約」', (await page.locator('article[id="wm-syn:ai-call"] .wm-body .d-sub .up-ai').count()) === 1, undefined);
      const track = await page.locator('article[id="wm-syn:closed-call"] .tk-l').allInnerTexts();
      check(where, 'ウォッチ：段階の線は、状態を言わない名前（「公募中」→「公募」）', JSON.stringify(track) === JSON.stringify(['公募', '採択']), track);
      // 段階の線の日付のボタンの、押す前に出る文（title）は出来事の文。AIが書いた動きから作った文なら、前に［AI要約］（人が書いた文には付けない）
      const tkTitles = id => page.locator(`article[id="wm-${id}"] .tk-b`).evaluateAll(bs => bs.map(b => b.getAttribute('title')));
      const tkAi = await tkTitles('syn:ai-call');
      const tkHuman = await tkTitles('syn:closed-call');
      check(
        where,
        'ウォッチ：段階の線の日付のボタンの文は、AIが書いた動きから作った出来事なら［AI要約］から',
        tkAi.length > 0 && tkAi.every(t => t === `［AI要約］${AI_T}`) && tkHuman.every(t => !!t && !t.includes('AI要約')),
        { tkAi, tkHuman }
      );
      // ウォッチの案件の「その後は？」：AIが書いた題は、聞いた文に引かず、その案件を指してウォッチの画面を開き（#watch/案件）「この件」で聞く。
      // 答えはその案件のことで、画面の1行に、その題と札。人が書いた題なら、これまでどおり題で聞く
      const mAsk = await pressAsk('article[id="wm-syn:ai-call"] button:has-text("その後は")');
      check(
        where,
        'ウォッチの案件の「その後は？」：AIが書いた題を聞いた文に引かず「この件」で聞く。答えはその案件のこと、画面の1行に題と札',
        mAsk.q === 'この件は、その後どうなった？' && mAsk.hash === '#watch/syn:ai-call' && mAsk.a.includes(`［AI要約］「${AI_T}」の意見募集は${dl(dayAt(3))}まで（あと3日）です。`) && mAsk.tags === 1 && mAsk.before.endsWith(` › ${AI_T}`),
        mAsk
      );
      const mHuman = await pressAsk('article[id="wm-syn:closed-call"] button:has-text("その後は")');
      check(where, 'ウォッチの案件の「その後は？」：人が書いた題は、題で聞く', mHuman.q === `「${CLOSED_T}」は、その後どうなった？` && mHuman.a.includes(CLOSED_T), mHuman);
      // 押したあと「戻る」で、押す前の場所に戻る（AIが書いた題も、人が書いた題と同じ。押したときに、いまの履歴を書きかえない）。
      // まだウォッチしていない案件の中身を上に出していたとき（#watch/案件）は、その中身も戻る
      for (const from of ['watch', 'watch/' + encodeURIComponent('syn:closed-comment')]) {
        for (const [id, kind] of [['syn:ai-call', 'AIが書いた題'], ['syn:closed-call', '人が書いた題']]) {
          await setDock(false);
          await go(from);
          await page.waitForSelector(`article[id="wm-${id}"]`);
          const pressed = await pressAsk(`article[id="wm-${id}"] button:has-text("その後は")`);
          await page.goBack();
          const want = '#' + decodeURIComponent(from);
          await page.waitForFunction(h => decodeURIComponent(location.hash) === h, want, { timeout: 5000 }).catch(() => undefined);
          const preview = from.includes('/') ? 'article[id="wa-syn:closed-comment"]' : null;
          if (preview) await page.waitForSelector(preview, { timeout: 5000 }).catch(() => undefined);
          const back = { pressed: pressed.hash, back: await page.evaluate(() => decodeURIComponent(location.hash)), preview: preview ? await page.locator(preview).count() : null };
          check(
            where,
            `ウォッチの案件の「その後は？」（${kind}、${want} から）：押すとその案件（#watch/${id}）、「戻る」で押す前の場所${preview ? 'と、上に出していた案件の中身' : ''}に戻る`,
            back.pressed === `#watch/${id}` && back.back === want && (!preview || back.preview === 1),
            back
          );
        }
      }
      await setDock(false);
      await go('watch');
      // 締切の札：題がAIの題なら、その題のすぐあとに札
      const tileRows = () =>
        page.locator('#w-dl .wd').evaluateAll(ds =>
          ds.map(d => {
            const t = d.querySelector('.w-row-t');
            const tag = t.querySelector('.up-ai');
            const g = document.createRange();
            g.setStart(t, 0);
            if (tag) g.setEndBefore(tag);
            return { t: t.textContent, ai: !!tag, before: tag ? g.toString() : null, x: d.querySelector('button.w-x').getAttribute('aria-label') };
          })
        );
      const tiles = await tileRows();
      const tAi = tiles.find(d => d.t.startsWith(AI_T));
      check(where, 'ウォッチ：締切の札の、AIが書いた題に「AI要約」（題のすぐあと）', !!tAi && tAi.ai && tAi.before.endsWith(AI_T) && tiles.filter(d => d.ai).length === 1, tiles);
      // 「やめる」ボタンの読み上げの名前も題を引くので、AIが書いた題なら［AI要約］を前に（札の無い題の札には付けない）
      check(
        where,
        'ウォッチ：締切の札の「やめる」の読み上げの名前は、AIが書いた題なら［AI要約］から（人が書いた題には付けない）',
        !!tAi && tAi.x === `［AI要約］「${AI_T}」の締切のウォッチをやめる` && tiles.every(d => d.x.startsWith('［AI要約］') === d.ai),
        tiles.map(d => d.x)
      );
      // 待ち受けに合った行：AIが書いた題なら札
      await page.fill('#standInput', 'AI題テスト');
      await page.press('#standInput', 'Enter');
      await page.click('#v-watch .w-draft button:has-text("保存する")');
      await page.waitForSelector('#w-stand .whit', { timeout: 8000 }).catch(() => undefined);
      const hitRows = await page.locator('#w-stand .whit').evaluateAll(hs =>
        hs.map(h => {
          // 題のボタンの文（札はボタンの中にあるので、札の文字は除く）
          const b = h.querySelector('.w-row-t button').cloneNode(true);
          for (const t of b.querySelectorAll('.up-ai')) t.remove();
          return { t: b.textContent, ai: !!h.querySelector('.w-row-t .up-ai') };
        })
      );
      check(where, 'ウォッチ：待ち受けに合った行の、AIが書いた題に「AI要約」', hitRows.some(h => h.t === AI_T && h.ai) && hitRows.every(h => h.ai === (h.t === AI_T)), hitRows);
      // 締切の札と待ち受けに合った行の、題のボタン（.w-lk）：AIが書いた題なら、札はボタンの中で、Chromium の読み上げの名前にも「AI要約」が入る。
      // 人が書いた題のボタンの名前には入らない（人が書いた題の行も並べるため、「テスト」の待ち受けを足して見る。見たら外す）
      const lkOk = rows => rows.every(r => r.tag === (r.t === AI_T) && r.name.startsWith(r.t) && r.name.includes('AI要約') === (r.t === AI_T));
      const dlLk = await lkRows('#w-dl .wd button.w-lk');
      check(where, 'ウォッチ：締切の札の題のボタンは、AIが書いた題なら札がボタンの中で、読み上げの名前（Chromium）にも「AI要約」', dlLk.some(r => r.t === AI_T) && lkOk(dlLk), dlLk);
      const humanTitles = syn.slice(1).map(u => u.title);
      await page.fill('#standInput', 'テスト');
      await page.press('#standInput', 'Enter');
      await page.click('#v-watch .w-draft button:has-text("保存する")');
      await page
        .waitForFunction(ts => [...document.querySelectorAll('#w-stand .whit button.w-lk')].some(b => ts.includes(b.textContent)), humanTitles, { timeout: 8000 })
        .catch(() => undefined);
      const hitLk = await lkRows('#w-stand .whit button.w-lk');
      check(
        where,
        'ウォッチ：待ち受けに合った行の題のボタンは、AIが書いた題なら札がボタンの中で、読み上げの名前（Chromium）にも「AI要約」。人が書いた題の名前には入らない',
        hitLk.some(r => r.t === AI_T) && hitLk.some(r => humanTitles.includes(r.t)) && lkOk(hitLk),
        hitLk
      );
      await page.click('#w-stand button[aria-label="待ち受け「テスト」をやめる"]');
      await page.waitForSelector('#w-stand button[aria-label="待ち受け「テスト」をやめる"]', { state: 'detached' });

      // 段階の線の、まだ決まっていないことの札：AIが整理した点（by: 'ai'）は、札のすぐあとに「AIが整理」の札。押す前に出る文（title）と
      // 読み上げの名前（aria-label。Chromium の名前でも見る）の終わりに「（AIが整理）」。人が整理した点には、どれも付けない
      await setDock(false);
      const chipSel = `article[id="wa-${OPEN_M}"] .tk-q .qchip`;
      await visit('watch/' + encodeURIComponent(OPEN_M), chipSel);
      const chipNames = await axNames(chipSel);
      const chips = (
        await page.locator(chipSel).evaluateAll(qs =>
          qs.map(q => ({ s: q.textContent, title: q.getAttribute('title'), label: q.getAttribute('aria-label'), tag: q.nextElementSibling && q.nextElementSibling.matches('.up-ai') ? q.nextElementSibling.textContent : null }))
        )
      ).map((c, i) => ({ ...c, name: chipNames[i] }));
      const cAi = chips.find(c => c.s === '交付時期');
      const cHuman = chips.find(c => c.s === '対象');
      check(
        where,
        'ウォッチ：段階の線の、AIが整理した未定の点の札のすぐあとに「AIが整理」の札。押す前に出る文と読み上げの名前（Chromium）の終わりに「（AIが整理）」（人が整理した点には付けない）',
        chips.length === 2 &&
          !!cAi &&
          !!cHuman &&
          cAi.tag === 'AIが整理' &&
          cAi.title.startsWith(`${OPEN_AI}：`) &&
          cAi.title.endsWith('（AIが整理）') &&
          cAi.label.startsWith(`まだ決まっていないこと：${OPEN_AI}（`) &&
          cAi.label.endsWith('（AIが整理）') &&
          cAi.name === cAi.label &&
          cHuman.tag === null &&
          cHuman.title.startsWith(`${OPEN_HUMAN}：`) &&
          cHuman.name === cHuman.label &&
          ![cHuman.title, cHuman.label].some(v => v.includes('AIが整理')),
        chips
      );
      // 札と「AIが整理」の札は、ひとまとまり：AIが整理した点の札から「AIが整理」の札までの間は、「AIが整理」の札から次の札までの間より狭い
      // （広い画面の、札が横に並ぶ形でも、狭い画面の、札を縦に積む形でも）。間は、2つの四角のいちばん近いところの距離
      const tagGaps = await page.locator(`article[id="wa-${OPEN_M}"] .tk-q .tk-qa`).evaluateAll(qs =>
        qs.map(qa => {
          const gap = (a, b) => Math.hypot(Math.max(0, b.left - a.right, a.left - b.right), Math.max(0, b.top - a.bottom, a.top - b.bottom));
          const chip = qa.querySelector('.qchip');
          const tag = qa.querySelector('.up-ai');
          const sib = qa.nextElementSibling;
          const next = sib && (sib.matches('.qchip') ? sib : sib.querySelector('.qchip'));
          const at = el => el.getBoundingClientRect();
          return { s: chip.textContent, toTag: Math.round(gap(at(chip), at(tag)) * 10) / 10, toNext: next ? Math.round(gap(at(tag), at(next)) * 10) / 10 : null, next: next ? next.textContent : null };
        })
      );
      check(
        where,
        'ウォッチ：段階の線の「AIが整理」の札は、次の札より、自分の札（AIが整理した点）の近くにある',
        tagGaps.length === 1 && tagGaps[0].s === '交付時期' && tagGaps[0].next === '対象' && tagGaps[0].toTag < tagGaps[0].toNext,
        tagGaps
      );
      // 札を押すと開く、まだ決まっていないことの一覧（OpenPoints）：AIが整理した点の札は、段階の線と同じ共通の札（.up-ai。ことばも、押す前に出る文も同じ）。
      // 人が整理した点には付けない
      const chipTag = await page.locator(`article[id="wa-${OPEN_M}"] .tk-q .up-ai`).evaluateAll(ts => ts.map(t => ({ cls: t.className, text: t.textContent, title: t.getAttribute('title') })));
      await page.locator(chipSel).first().click();
      await page.waitForSelector(`[id="wo-${OPEN_M}"] .wo li`, { timeout: 8000 }).catch(() => undefined);
      const listTags = await page.locator(`[id="wo-${OPEN_M}"] .wo li`).evaluateAll(ls =>
        ls.map(l => ({ q: l.querySelector('b').textContent, tags: [...l.querySelectorAll('.up-ai')].map(t => ({ cls: t.className, text: t.textContent, title: t.getAttribute('title') })) }))
      );
      const lAi = listTags.find(l => l.q === OPEN_AI);
      const lHuman = listTags.find(l => l.q === OPEN_HUMAN);
      check(
        where,
        'ウォッチ：まだ決まっていないことの一覧の、AIが整理した点の札は、段階の線と同じ共通の札（ことばと押す前に出る文も同じ）。人が整理した点には付けない',
        chipTag.length === 1 && !!lAi && !!lHuman && JSON.stringify(lAi.tags) === JSON.stringify(chipTag) && lHuman.tags.length === 0,
        { chipTag, listTags }
      );
      // AIが整理した点の札は、点の頭（問いのすぐあと、点の説明より前）で、札の説明へのリンク
      const lHead = await page.locator(`[id="wo-${OPEN_M}"] .wo li`).evaluateAll((ls, q) => {
        const l = ls.find(x => x.querySelector('b').textContent === q);
        const a = l && l.querySelector('.up-ai');
        const body = l && l.querySelector('.wo-b');
        return a ? { tag: a.tagName, href: a.getAttribute('href'), afterQ: a.previousElementSibling && a.previousElementSibling.tagName, beforeBody: !body || !!(a.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) } : null;
      }, OPEN_AI);
      check(where, 'ウォッチ：AIが整理した点の札は、点の頭（問いのすぐあと）で、札の説明へのリンク', !!lHead && lHead.tag === 'A' && lHead.href === '#about/about-rules' && lHead.afterQ === 'B' && lHead.beforeBody, lHead);

      // 読み上げの名前（Chromium）の見回り：AIが書いた題・要約・要点や、AIが整理した点を引く名前と説明に、AIの印があるか。
      // 見るのは、ホーム・政策の動き（一覧と、開いた動き）・さがす・ウォッチ（一覧、ウォッチ中の案件、上に出した案件）・制度をさがす・お金の流れ・
      // AIに聞く（答えのあと）。制度をさがすは、いまは作った動きを出さない画面なので、引く名前が無いこと（0）も合格
      const tour = [
        ['home', '#homeWatchRows .row'],
        ['updates', card('syn:ai-call')],
        ['updates/' + encodeURIComponent('syn:ai-call'), `${card('syn:ai-call')} .up-body`],
        ['search/' + encodeURIComponent('AI題テスト'), '#v-search a.sx-row'],
        ['watch', '#w-dl .wd'],
        ['watch/' + encodeURIComponent('syn:ai-call'), 'article[id="wm-syn:ai-call"]'],
        ['watch/' + encodeURIComponent(OPEN_M), chipSel],
        ['find', '#v-find .ctrl [role="status"]'],
        ['flow', '.detail .d-sub:has-text("関連する動き") ~ button.d-link']
      ];
      for (const [hash, sel] of tour) {
        await visit(hash, sel);
        const a = await axAudit();
        check(where, `読み上げの名前（Chromium）：#${decodeURIComponent(hash)} の、AIが書いた文を引く名前と説明に、AIの印`, (hash === 'find' || a.n > 0) && a.bad.length === 0, a);
      }
      await visit('watch/' + encodeURIComponent('syn:ai-call'), 'article[id="wm-syn:ai-call"]');
      await setDock(true);
      await ask('いま何をウォッチしている？');
      await ask('この件は、その後どうなった？');
      const dockAudit = await axAudit();
      check(where, '読み上げの名前（Chromium）：AIに聞く（ウォッチの一覧と、その後を聞いたあと）の、AIが書いた文を引く名前と説明に、AIの印', dockAudit.bad.length === 0, dockAudit);
      await setDock(false);

      // ホーム：ウォッチ中の動き（前回からの変化、無ければこれからの締切と節目）。AIの題が入る行に札
      await go('home');
      const upRows = await tagRows('#homeWatchRows .row');
      check(
        where,
        'ホーム：ウォッチ中の動きの行に、AIの題が入るなら「AI要約」（人の題の行には付けない）',
        upRows.some(r => (r.t + r.s).includes(AI_T) && r.ai) && upRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))),
        upRows
      );
      check(where, 'ホーム：ウォッチ中の動きの行の札は、AIが書いた題のすぐあと（1行目でも2行目でも。サイトが書いた文の横ではない）', afterTitle(upRows), upRows);
      // ホーム：動きのまとめの行
      // AIの札は、文のすぐ下の行の頭。公募・意見募集は、政策の動きのカードと同じ状態の札と、締切の日付
      const brows = await page.locator('#v-home .brief-item').evaluateAll(bs =>
        bs.map(b => {
          const m = b.querySelector('.brief-m');
          return { t: b.querySelector('.brief-t').textContent, m: m.textContent, ai: !!m.querySelector('.up-ai'), head: !!m.firstElementChild && m.firstElementChild.matches('.up-ai'), st: (m.querySelector('.sg .up-st, .sg .sg-w') || {}).textContent || '' };
        })
      );
      check(
        where,
        'ホーム：動きのまとめの行に、AIの札（行の頭）と、きょうの状態の札と日付',
        brows.length === 2 &&
          brows[0].t === AI_T &&
          brows[0].ai &&
          brows[0].head &&
          brows[0].st === '意見募集中' &&
          brows[0].m.includes(`締切 ${dl(dayAt(3))}・あと3日`) &&
          brows[1].t === CLOSED_T &&
          !brows[1].ai &&
          brows[1].st === '公募は終了' &&
          brows[1].m.includes(`${dl(dayAt(-3))}で締め切られました`) &&
          (await page.locator('#v-home .brief-foot .tag').count()) === 0,
        brows
      );

      // かんたん応答：題で聞く。AIが書いた要約・要点は［AI要約］から。締切を過ぎた公募は、終わったことと、その日を先に
      if (size.width >= 1180) {
        await setDock(true);
        const a1 = await ask(`「${AI_T}」について教えて`);
        check(where, 'かんたん応答：AIが書いた要約と要点の前に［AI要約］。受付中なら締切まで', a1.includes('［AI要約］AIが書いた要約の文です。') && a1.includes('AIが書いた何が変わる') && a1.includes(`意見募集は${dl(dayAt(3))}まで（あと3日）です。`), a1);
        const a2 = await ask(`「${CLOSED_T}」について教えて`);
        check(where, 'かんたん応答：締切を過ぎた公募は、終わったことと、その日（受付中とは言わない）', a2.includes(`公募は${dl(dayAt(-3))}で締め切られました。`) && !NOW_WORDS.test(a2) && !a2.includes('［AI要約］'), a2);
        const a3 = await ask('ウォッチ中の案件は？');
        check(where, 'かんたん応答：ウォッチ中の案件にも、AIの印と、きょうの状態', a3.includes(`［AI要約］${AI_T}（意見募集中・${dl(dayAt(3))}まで）`) && a3.includes(`${CLOSED_T}（公募は${dl(dayAt(-3))}で終了）`), a3);
        const a4 = await ask('締切が近いものは？');
        check(where, 'かんたん応答：締切の行も、AIが書いた題なら［AI要約］', a4.includes(`・［AI要約］${AI_T}：${dl(dayAt(3))}まで（あと3日）`), a4);
        const a5 = await ask(`「${AI_T}」は、その後どうなった？`);
        check(where, 'かんたん応答：これまでの動きの行も、AIが書いた題なら［AI要約］', /・\d+月\d+日（.） ［AI要約］AI題テスト/.test(a5) && a5.includes(`［AI要約］「${AI_T}」の意見募集は${dl(dayAt(3))}まで（あと3日）です。`), a5);
      }
      // 前回見たのを20日前にして読み込み直す：前回からの変化（ウォッチ・ホーム）にも、AIの題なら札
      await page.evaluate(iso => {
        const w = JSON.parse(localStorage.getItem('yukue.watch'));
        w.seen = iso;
        localStorage.setItem('yukue.watch', JSON.stringify(w));
        window.location.hash = 'watch';
      }, new Date(Date.parse(today + 'T03:00:00Z') - 20 * DAY_MS).toISOString());
      await page.reload();
      await page.waitForSelector('section.view[data-view="watch"]');
      await page.waitForSelector('#w-digest .row', { timeout: 8000 }).catch(() => undefined);
      const digest = await tagRows('#w-digest .row');
      check(
        where,
        'ウォッチ：前回からの変化の、AIの題が入る行に「AI要約」（人の題の行には付けない）',
        digest.some(r => r.t.includes(AI_T) && r.ai) && digest.some(r => (r.t + r.s).includes(CLOSED_T) && !r.ai) && digest.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))),
        digest
      );
      check(where, 'ウォッチ：前回からの変化の札は、AIが書いた題のすぐあと（「」が出ました」や日付の横ではない）', afterTitle(digest), digest);
      // 題をかぎかっこで囲んだ行（「「題」が出ました」）：札は閉じかっこのあと（「題」［AI要約］が出ました。かっこの中に札を入れない）
      const quoted = digest.filter(r => r.t.includes(`「${AI_T}」`));
      const quotedLabel = 'ウォッチ：前回からの変化の、題をかぎかっこで囲んだ行の札は、閉じかっこのすぐあと（かっこの中ではない）';
      // この行は、上で保存した待ち受け「AI題テスト」に、作った動き（1時間前に見つけた）が新しく合った行（lib/watch.ts の「「題」が出ました」）。
      // どの日のデータでも出るので、無ければ失敗にする（前は、無ければ飛ばしていた）
      check(where, quotedLabel, quoted.length > 0 && quoted.every(r => r.ai && r.before.every(b => b.endsWith(`「${AI_T}」`))), quoted.length ? quoted : digest);
      await go('home');
      const chRows = await tagRows('#homeWatchRows .row');
      check(where, 'ホーム：ウォッチ中の変化の行も、AIの題が入るなら「AI要約」', chRows.some(r => r.t.includes(AI_T) && r.ai) && chRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))), chRows);
      check(where, 'ホーム：ウォッチ中の変化の行の札は、AIが書いた題のすぐあと', afterTitle(chRows), chRows);
      // 「確認しました」のあとは、これからの締切と節目の行（締切の札の題、追っている案件の題）
      await go('watch');
      await page.click('#w-digest button:has-text("確認しました")');
      await go('home');
      const nextRows = await tagRows('#homeWatchRows .row');
      check(
        where,
        'ホーム：これからの締切と節目の行も、AIの題が入るなら「AI要約」（締切の行と、次の節目の行）',
        nextRows.some(r => r.t.startsWith(`${AI_T}の締切`) && r.ai) && nextRows.some(r => r.s.includes(AI_T) && r.ai) && nextRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))),
        nextRows
      );
      check(where, 'ホーム：これからの締切と節目の行の札は、AIが書いた題のすぐあと（「の締切」や「追っている案件 ・」の横ではない）', afterTitle(nextRows), nextRows);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await go('updates');
        await upFill(page, 'テスト');
        await page.screenshot({ path: path.join(SHOTS, `callstate-updates-${size.name}.png`), fullPage: false });
        await upFill(page, '');
      }

      // ウォッチしたあと、AIが書いた動き（と、その題を写した案件）がデータから消えたとき：ウォッチの控えの題だけが残る。
      // 控えた題がAIの題なら（控えの印 ai）、締切の札・「いまのデータには見当たりません」の案件・ホームの行・チャットの締切の行にも札
      gone = true;
      await page.evaluate(() => (window.location.hash = 'watch'));
      await page.reload();
      await page.waitForSelector('section.view[data-view="watch"]');
      await page.waitForSelector('[id="wm-syn:ai-call"] .d-empty', { timeout: 8000 }).catch(() => undefined);
      const gm = '[id="wm-syn:ai-call"]';
      const goneCard = (await page.locator(`${gm} .d-empty`).count())
        ? { title: await inner(`${gm} .wm-title`), tags: await page.locator(`${gm} .wm-title .up-ai`).count(), note: await inner(`${gm} .d-empty`) }
        : null;
      check(
        where,
        'ウォッチ（データから消えた）：「いまのデータには見当たりません」の案件も、控えた題がAIの題なら「AI要約」',
        !!goneCard && goneCard.note.startsWith('いまのデータには見当たりません') && goneCard.title.startsWith(AI_T) && goneCard.tags === 1,
        goneCard
      );
      const goneTiles = await tileRows();
      const gtAi = goneTiles.find(d => d.t.startsWith(AI_T));
      check(where, 'ウォッチ（データから消えた）：控えの題で出る締切の札にも「AI要約」（題のすぐあと）', !!gtAi && gtAi.ai && gtAi.before.endsWith(AI_T) && goneTiles.filter(d => d.ai).length === 1, goneTiles);
      await go('home');
      const goneRows = await tagRows('#homeWatchRows .row');
      check(
        where,
        'ホーム（データから消えた）：控えの題の締切の行にも、題のすぐあとに「AI要約」',
        goneRows.some(r => r.t.startsWith(`${AI_T}の締切`) && r.ai) && goneRows.every(r => r.ai === (r.t.includes(AI_T) || r.s.includes(AI_T))) && afterTitle(goneRows),
        goneRows
      );
      if (size.width >= 1180) {
        await setDock(true);
        const a6 = await ask('締切が近いものは？');
        check(where, 'かんたん応答（データから消えた）：控えの題の締切の行も［AI要約］から', a6.includes(`・［AI要約］${AI_T}：${dl(dayAt(3))}まで（あと3日）`), a6);
      }
      // さらに、案件のファイルが読めないとき：ウォッチの案件は、控えの題だけで「この案件の中身を読み込めませんでした」。
      // 控えた題がAIの題なら（控えの印 ai）、その題にも、かんたん応答のウォッチの一覧と「その後どうなった？」の答えにも札
      mattersFail = true;
      await page.evaluate(() => (window.location.hash = 'watch'));
      await page.reload();
      await page.waitForSelector('section.view[data-view="watch"]');
      await page.waitForSelector('[id="wm-syn:ai-call"].wm-wait[aria-busy="false"]', { timeout: 15000 }).catch(() => undefined);
      const waits = await page.locator('#v-watch .wm-wait').evaluateAll(ws => ws.map(w => ({ id: w.id, t: w.querySelector('.wm-title').textContent, tags: w.querySelectorAll('.wm-title .up-ai').length, note: w.querySelector('.file-note[data-lf="line"]').textContent })));
      const wf = waits.find(w => w.id === 'wm-syn:ai-call') || null;
      check(
        where,
        'ウォッチ（案件のファイルが読めない）：控えの題だけの案件も、控えた題がAIの題なら「AI要約」（人の題には付けない）',
        !!wf && wf.t.startsWith(AI_T) && wf.tags === 1 && wf.note.startsWith('この案件の中身を読み込めませんでした') && waits.every(w => (w.tags === 1) === w.t.startsWith(AI_T)),
        waits
      );
      if (size.width >= 1180) {
        await setDock(true);
        const a7 = await ask('いま何をウォッチしている？');
        check(where, 'かんたん応答（案件のファイルが読めない）：ウォッチの一覧の、控えの題の行も［AI要約］から（人の題には付けない）', a7.includes(`・［AI要約］${AI_T}（中身を読み込めませんでした）`) && !a7.includes(`［AI要約］${CLOSED_T}`), a7);
        const a8 = await ask(`「${AI_T}」は、その後どうなった？`);
        check(where, 'かんたん応答（案件のファイルが読めない）：「その後どうなった？」の答えの、控えの題も［AI要約］から', a8.includes(`［AI要約］「${AI_T}」の中身（ウォッチの案件）を読み込めませんでした。`), a8);
      }
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
    // ホーム：締切と予定の行も、AIが書いた題には札。自動で集めた締切は近い2行までなので、実データの近い締切に押し出されないように、
    // 動きは足したものだけ、補助金は無しにして見る（人が書いた予定・制度の行は、実データのまま）
    {
      const where = '受付の状態とAIの札/締切と予定';
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        const only = url.endsWith('/data/updates/latest.json') ? syn : url.endsWith('/data/programs/jgrants.json') ? [] : null;
        if (!only) return route.continue();
        const res = await route.fetch();
        return route.fulfill({ response: res, json: { ...(await res.json()), items: only } });
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.goto(BASE + '#home');
      await page.waitForSelector('#v-home .ag-row');
      // 札は1行目（.ag-t）にも2行目（.ag-m）にも入りうる。札ごとに、その行の始めから札までの文
      const arows = await page.locator('#v-home .ag-row').evaluateAll(rs =>
        rs.map(r => ({
          t: r.querySelector('.ag-t').firstChild.textContent,
          ai: !!r.querySelector('.up-ai'),
          m: r.querySelector('.ag-m').textContent,
          before: [...r.querySelectorAll('.up-ai')].map(tag => {
            const g = document.createRange();
            g.setStart(tag.closest('.ag-t, .ag-m') || r, 0);
            g.setEndBefore(tag);
            return g.toString();
          })
        }))
      );
      const aAi = arows.find(r => r.t === AI_T);
      check(where, 'ホーム：締切と予定の、AIが書いた題の行に「AI要約」（人が書いた予定・制度の行には付けない）', !!aAi && aAi.ai && arows.filter(r => r.ai).length === 1, arows);
      check(where, 'ホーム：締切と予定の札は、AIが書いた題のすぐあと', arows.every(r => r.before.every(b => b.endsWith(AI_T))), arows.filter(r => r.ai));
      check(where, 'ホーム：締切と予定に、締切を過ぎた公募・意見募集は出さない', !arows.some(r => r.t === CLOSED_T || r.t.startsWith('テストの告示案')), arows.map(r => r.t));
      check(where, 'ページは止まらない', errors.length === 0, errors);
      await context.close();
    }
  }

  /*
   * ---------- 公募の動きと、同じ公募の人が確かめた制度の、締切より前に済ませる手順の期限（時計を、期限の前の日・当日・次の日に） ----------
   * 同じ公募の制度（lib/callProgram.ts：同じJグランツの補助金のページか、同じ公式・申請のページで、しかも同じ回。制度の締切が動きの締切と同じ日）に
   * 手順の期限があれば、動きの状態の印は公式の状態（「公募中」）のまま、期限までは期限の札、期限を過ぎたら「依頼済みの人だけ」の印と
   * 「…で締め切られました。すでに依頼した人だけが申請できます。」（制度をさがすと同じことば）を、動きのカード・お金の流れの関連する動き・
   * かんたん応答で言う。カードから1回押すと、その制度（#find/<ID>）。同じ動きをウォッチすると、ウォッチの案件のカードも同じ印と期限の1行
   * （そこから1回押すと、その制度）で、かんたん応答の「その後どうなった？」「いま何をウォッチしている？」も同じ期限のことを言う。
   * さがすの行は scripts/browser-check-search.cjs で見る
   */
  {
    const CALL_STEP = { 公募中: 'call', 公募: 'call', 意見募集: 'comment' };
    const callKindOf = u => (u.stage ? CALL_STEP[u.stage.steps[u.stage.index]] || CALL_STEP[u.stage.label] || null : null);
    const jgIdOf = url => (/\/subsidy\/([A-Za-z0-9]+)/.exec(url || '') || [])[1] || null;
    // lib/callProgram.ts と同じ決まり（ウォッチの索引の「同じ補助金」は、Jグランツの補助金のページの番号で見る。
    // どちらの決まりでも、同じ回（lib/updates.ts の sameRound：制度の締切が、動きの締切と同じ日）のものだけ）
    const progOfCall = u => {
      if (callKindOf(u) !== 'call' || !u.deadline) return null;
      const urls = new Set(u.links.map(l => l.url));
      const ids = new Set(u.links.map(l => jgIdOf(l.url)).filter(Boolean));
      return data.programs.find(p => p.deadline === u.deadline && ([p.link, ...(p.sources || [])].some(l => l && ids.has(jgIdOf(l.url))) || (p.link && urls.has(p.link.url)) || (p.apply && urls.has(p.apply.url)))) || null;
    };
    const firstCut = (u, p) => [...(p.cutoffs || [])].sort((a, b) => (a.date < b.date ? -1 : 1)).find(c => c.date < p.deadline && c.date < u.deadline) || null;
    // お金の流れの関連する動きも見るので、動きの分野に、予算の使いみちがあるもの
    const useOf = u => data.budget.use.find(x => x.theme === u.theme) || null;
    const realPick = cases.real(
      data.updates.items
        .filter(u => !u.noise && u.deadline)
        .map(u => ({ u, p: progOfCall(u) }))
        .find(({ u, p }) => p && p.status !== 'closed' && p.deadline && firstCut(u, p) && useOf(u))
    );
    const where0 = '公募の動きと制度の手順の期限';
    // データに無ければ、公募中の実際の動きと手順の期限のある実際の制度を写して作り（cases.cjs の callWithCutoff）、どの文脈でも、
    // 制度のファイルと動きのファイルに足して答える
    const callC = realPick ? null : cases.callWithCutoff(data, today, data.budget.use.map(x => x.theme));
    const pick = realPick || (callC && { u: callC.item, p: callC.program });
    cases.ran(where0, '公募の動きの印・カード・関連する動き・かんたん応答で、手順の期限の前とあと', pick && pick.u, '同じ公募の制度に手順の期限があり、分野に予算の使いみちがある、公募中の動きが、データに無い', callC && callC.from);
    /** 作った場合は、制度のファイルを答え、動きのファイルに作った動きを足す（route の中で、ほかの書きかえの前に呼ぶ。答えたら true） */
    const callServe = (route, url) => (callC && url.endsWith('/data/programs/curated.json') ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(callC.files['programs/curated.json']) }).then(() => true) : Promise.resolve(false));
    const callItems = items => (callC ? [...items, callC.item] : items);
    if (!pick) check(where0, '公募の動きの印・カード・関連する動き・かんたん応答で、手順の期限の前とあと（作った場合）：データから、作るもとの動きと制度が見つかる', false, '公募中の動きか、手順の期限のある制度が無い');
    else {
      const { u, p } = pick;
      const cut0 = firstCut(u, p);
      const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
      // 文の中の日付は、その回の時計の日から書く（docs/dates.md：同じ年なら「12月31日（木）」、ちがう年なら「2026年12月31日（木）」）
      let clockDay = today;
      const md = ymd => forms.dayText(ymd, clockDay);
      const dlOn = (ymd, day) => forms.dayText(ymd, day);
      const flat = t => t.replace(/\s+/g, '');
      const nextText = c => (c.left === 0 ? `${c.what}は、きょう${md(c.date)}まで` : `${c.what}は${md(c.date)}まで（あと${c.left}日）`);
      /** 手順の期限の札：「…の発行依頼 あと1日・12月31日（木）まで」 */
      const nextChip = c => `${c.what} ${forms.leftText(c.left)}・${md(c.date)}まで`;
      const days = [addDays(cut0.date, -1), cut0.date, addDays(cut0.date, 1)];
      const use = data.budget.use.find(x => x.theme === u.theme) || null;
      console.log(`\n${where0}：${u.id}（${u.title}）と ${p.id}、期限 ${cut0.date}（${cut0.what}）、時計 ${days.join(' / ')}`);
      const runs = [
        ...days.map(day => ({ day, size: SIZES[0], scheme: 'light' })),
        ...[days[0], days[2]].map(day => ({ day, size: SIZES[1], scheme: 'dark' })),
        // いちばん狭い幅でも、印と期限の1行がはみ出さない（期限の前は、関連する動きの行がいちばん長い）
        ...[days[0], days[2]].map(day => ({ day, size: { name: '320', width: 320, height: 700 }, scheme: 'light' }))
      ];
      for (const { day, size, scheme } of runs) {
        const where = `${where0} ${day}/${size.name}/${scheme}`;
        clockDay = day;
        console.log(`\n== ${where} ==`);
        // その日の期限（制度をさがすの cutoffOf と同じ：期限の日までは「まだ」、次の日から「過ぎた」）
        const cuts = [...p.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1));
        const nx = cuts.find(c => c.date >= day);
        const next = nx ? { ...nx, left: daysUntil(day, nx.date) } : null;
        const passed = cuts.filter(c => c.date < day).pop() || null;
        const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' });
        // お金の流れの関連する動きは、その分野の、14日以内の重要度の高い2件。この動きをそこに出すために、確かめの中だけで、日付を期限の前の日、重要度を100にする
        await context.route('**/*', async route => {
          const url = route.request().url();
          if (!url.startsWith(BASE)) return route.abort();
          if (await callServe(route, url)) return;
          if (!url.endsWith('/data/updates/latest.json')) return route.continue();
          const res = await route.fetch();
          const j = await res.json();
          j.items = callItems(j.items).map(x => (x.id === u.id ? { ...x, date: days[0], importance: 100 } : x));
          return route.fulfill({ response: res, json: j });
        });
        const page = await context.newPage();
        const errors = [];
        page.on('console', m => {
          if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
        });
        page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
        await page.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
        const wide = () => page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: document.documentElement.clientWidth }));
        const card = `[id="up-${u.id}"]`;
        await page.goto(BASE + '#updates/' + encodeURIComponent(u.id));
        await page.waitForSelector(`${card} .up-stage`);
        if (size.width < 1180 && (await page.locator('#shell.dock-open').count())) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
        const chips = await page.locator(`${card} .up-stage .up-st`).allTextContents();
        const cutLine = (await page.locator(`${card} .up-cut`).count()) ? flat(await page.locator(`${card} .up-cut`).textContent()) : '';
        const href = await page.locator(`${card} .up-cut a`).getAttribute('href').catch(() => null);
        check(
          where,
          passed ? '動きのカード：印は「公募中」のまま、となりに「依頼済みの人だけ」' : '動きのカード：期限まえは、印は「公募中」だけ（「依頼済みの人だけ」は出さない）',
          JSON.stringify(chips) === JSON.stringify(passed ? ['公募中', '依頼済みの人だけ'] : ['公募中']),
          chips
        );
        check(
          where,
          passed ? '動きのカード：期限を過ぎたことと、すでに依頼した人だけが申請できること（制度をさがすと同じことば）' : `動きのカード：期限の札（${next && next.left === 0 ? 'きょうまで' : `あと${next ? next.left : '-'}日`}）`,
          passed
            ? cutLine.includes(flat(`${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`))
            : !!next && cutLine.includes(flat(nextChip(next))),
          cutLine
        );
        const w1 = await wide();
        check(where, '動きのカード：横にはみ出さない', w1.doc <= w1.win, w1);
        /**
         * 期限を過ぎたことの1文（.up-cut .fd-cutpast）の日付と短いかっこ書き（「12月4日」「（様式4）」）は、狭い画面でも途中で折れない：
         * 折らない囲み（.up-nw）に入り、それぞれ1つの四角に収まる。期限の日付と、文の中の短いかっこ書きは、どれもその囲みの中
         */
        const pastWhole = async sel => {
          const ps = await page.locator(`${sel} .up-cut .fd-cutpast`).evaluateAll(els =>
            els.map(p => {
              const nws = [...p.querySelectorAll('.up-nw')];
              return { text: p.textContent, kept: nws.map(s => s.textContent), broken: nws.filter(s => s.getClientRects().length !== 1).map(s => s.textContent) };
            })
          );
          const p0 = ps[0];
          // 日付の曜日（「（木）」）は日付の囲みの中なので、短いかっこ書きは日付を除いた文から拾う
          const want = p0 ? [md(passed.date), ...(p0.text.split(md(passed.date)).join('').match(/（[^（）]{1,10}）/g) || [])] : [];
          return { ok: ps.length === 1 && want.every(w => p0.kept.includes(w)) && p0.broken.length === 0, want, ps };
        };
        if (passed) {
          const pw = await pastWhole(card);
          check(where, '動きのカード：期限を過ぎたことの1文の日付と短いかっこ書きは、途中で折れない', pw.ok, pw);
        }
        // 1回押すと、その制度のカード（同じ期限の札か、注意の文）
        if (href) await page.click(`${card} .up-cut a`);
        await page.waitForSelector(`[id="prog-${p.id}"]`, { timeout: 8000 }).catch(() => undefined);
        const hashNow = await page.evaluate(() => decodeURIComponent(location.hash));
        const progCut = (await page.locator(`[id="prog-${p.id}"] ${passed ? '.fd-cutpast' : '.fd-cut'}`).count()) === 1;
        check(where, `動きのカードから1回押すと、制度のカード（#find/${p.id}）。そこにも同じ期限の${passed ? '注意の文' : '札'}`, decodeURIComponent(href || '') === `#find/${p.id}` && hashNow === `#find/${p.id}` && progCut, { href, hashNow, progCut });
        // お金の流れの関連する動き（実データの動きも作った動きも、分野に予算の使いみちがあるものをえらんでいる）
        check(where, 'お金の流れの関連する動き：動きの分野に、予算の使いみちがある', !!use, u.theme);
        if (use) {
          await page.evaluate(h => (window.location.hash = h), 'flow/' + encodeURIComponent(use.id));
          await page.waitForSelector('section.view[data-view="flow"]');
          await page.waitForSelector('.detail .d-sub:has-text("関連する動き") ~ button.d-link', { timeout: 8000 }).catch(() => undefined);
          // 日付・残りの日数・短いかっこ書き（.up-nw）は、行が折り返しても途中で折れない（1つの四角に収まる）
          const rel = await page.locator('.detail .d-sub:has-text("関連する動き") ~ button.d-link').evaluateAll(bs =>
            bs.map(b => {
              const nws = [...b.querySelectorAll('.d-link-m .up-nw')];
              return {
                t: b.querySelector('.d-link-t').firstChild.textContent,
                m: b.querySelector('.d-link-m').textContent,
                chips: [...b.querySelectorAll('.d-link-m .sg .up-st')].map(c => c.textContent),
                dates: nws.length,
                broken: nws.filter(s => s.getClientRects().length !== 1).map(s => s.textContent)
              };
            })
          );
          const row = rel.find(r => r.t === u.title);
          // 動きのカードと同じ印（「公募中」、期限を過ぎたら、となりに「依頼済みの人だけ」）と、締切の日付の1行（期限まえは、そのあとに手順の期限）
          const left = daysUntil(day, u.deadline);
          const wantChips = passed ? ['公募中', '依頼済みの人だけ'] : ['公募中'];
          const want = `${forms.deadlineLabel(u.deadline, day)}${passed ? '' : ` ・ ${nextText(next)}`}`;
          check(
            where,
            `お金の流れ：関連する動きの行も、印「${wantChips.join('」「')}」と「${want}」`,
            !!row && JSON.stringify(row.chips) === JSON.stringify(wantChips) && row.m.includes(want),
            rel
          );
          check(where, 'お金の流れ：関連する動きの行の日付・残りの日数・短いかっこ書き（「12月15日（火）」「あと1日」「（あと1日）」）は、途中で折れない', !!row && row.dates >= (passed ? 1 : 2) && row.broken.length === 0, row);
          const w2 = await wide();
          check(where, 'お金の流れ：横にはみ出さない', w2.doc <= w2.win, w2);
        }
        // かんたん応答：公募の締切の文のあとに、手順の期限のこと
        if (size.width >= 1180) {
          if (!(await page.locator('#shell.dock-open').count())) {
            await page.click('.hdr .btn-ai');
            await page.waitForSelector('#shell.dock-open');
          }
          const before = await page.locator('.dock .msg.ai').count();
          await page.fill('#q', `「${u.title}」について教えて`);
          await page.keyboard.press('Enter');
          await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
          await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
          const a = await page.locator('.dock .msg.ai .bub').last().innerText();
          const head = `公募は${dlOn(u.deadline, day)}まで（あと${daysUntil(day, u.deadline)}日）です。`;
          check(
            where,
            'かんたん応答：公募の締切のあとに、手順の期限のこと（過ぎたら、依頼した人だけが申請できること）',
            a.includes(head + (passed ? `${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。` : `${nextText(next)}です。`)),
            a
          );
        }
        // 同じ動きを、カードの「ウォッチする」でウォッチの案件にする：ウォッチの案件のカードも、動きのカードと同じ印と、題の下の期限の1行
        await page.goto(BASE + '#updates/' + encodeURIComponent(u.id));
        await page.waitForSelector(`${card} .up-acts`);
        if (size.width < 1180 && (await page.locator('#shell.dock-open').count())) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
        await page.locator(`${card} .up-acts button:has-text("ウォッチする")`).first().click();
        await page.evaluate(() => (window.location.hash = 'watch'));
        const wcard = `article[id="wm-${u.id}"]`;
        await page.waitForSelector(`${wcard} .wm-call`, { timeout: 8000 }).catch(() => undefined);
        const wChips = await page.locator(`${wcard} .wm-call .up-st`).allTextContents();
        const wCut = (await page.locator(`${wcard} .up-cut`).count()) ? flat(await page.locator(`${wcard} .up-cut`).textContent()) : '';
        const wHref = (await page.locator(`${wcard} .up-cut a`).count()) ? await page.locator(`${wcard} .up-cut a`).getAttribute('href') : null;
        check(
          where,
          passed ? 'ウォッチの案件（同じ動き）：印は「公募中」のまま、となりに「依頼済みの人だけ」' : 'ウォッチの案件（同じ動き）：期限まえは、印は「公募中」だけ',
          JSON.stringify(wChips) === JSON.stringify(passed ? ['公募中', '依頼済みの人だけ'] : ['公募中']),
          wChips
        );
        check(
          where,
          passed ? 'ウォッチの案件（同じ動き）：題の下に、期限を過ぎたことと、すでに依頼した人だけが申請できること' : `ウォッチの案件（同じ動き）：題の下に、期限の札（${next && next.left === 0 ? 'きょうまで' : `あと${next ? next.left : '-'}日`}）`,
          passed
            ? wCut.includes(flat(`${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`))
            : !!next && wCut.includes(flat(nextChip(next))),
          wCut
        );
        const w3 = await wide();
        check(where, 'ウォッチの案件：横にはみ出さない', w3.doc <= w3.win, w3);
        if (passed) {
          const pw = await pastWhole(wcard);
          check(where, 'ウォッチの案件：期限を過ぎたことの1文の日付と短いかっこ書きは、途中で折れない', pw.ok, pw);
        }
        if (wHref) await page.click(`${wcard} .up-cut a`);
        await page.waitForSelector(`[id="prog-${p.id}"]`, { timeout: 8000 }).catch(() => undefined);
        const wHash = await page.evaluate(() => decodeURIComponent(location.hash));
        check(where, `ウォッチの案件の期限の1行から1回押すと、制度のカード（#find/${p.id}）`, decodeURIComponent(wHref || '') === `#find/${p.id}` && wHash === `#find/${p.id}`, { wHref, wHash });
        // かんたん応答：ウォッチの案件の「その後どうなった？」と、ウォッチの一覧も、公募の締切のあとに同じ期限のこと
        if (size.width >= 1180) {
          if (!(await page.locator('#shell.dock-open').count())) {
            await page.click('.hdr .btn-ai');
            await page.waitForSelector('#shell.dock-open');
          }
          const askNow = async q => {
            const before = await page.locator('.dock .msg.ai').count();
            await page.fill('#q', q);
            await page.keyboard.press('Enter');
            await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
            await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
            return page.locator('.dock .msg.ai .bub').last().innerText();
          };
          const cutSentence = passed ? `${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。` : `${nextText(next)}です。`;
          const after = await askNow(`「${u.title}」は、その後どうなった？`);
          check(where, 'かんたん応答：ウォッチの案件の「その後どうなった？」も、公募の締切のあとに手順の期限のこと', after.includes(`「${u.title}」の公募は${dlOn(u.deadline, day)}まで（あと${daysUntil(day, u.deadline)}日）です。${cutSentence}`), after);
          const list = await askNow('いま何をウォッチしている？');
          const listRow = `${u.title}（公募中・${dlOn(u.deadline, day)}まで・${passed ? '依頼済みの人だけ' : nextText(next)}）`;
          check(where, `かんたん応答：ウォッチの一覧の行も「${listRow}」`, list.includes(listRow), list);
        }
        if (SHOTS && size.width <= 390) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.goto(BASE + '#updates/' + encodeURIComponent(u.id));
          await page.waitForSelector(`${card} .up-stage`);
          await page.locator(card).screenshot({ path: path.join(SHOTS, `callcut-${day}-${size.name}-${scheme}.png`) });
        }
        check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
        await context.close();

        // ウォッチに足す候補の札（この動きから作った案件。公募の状態に手順の期限を言い足した札 .w-addc-cut）：目の印は題の横にあり
        // （題の上の行に1つだけ残らない。となりの札と同じ形）、状態の行の日付と短いかっこ書きは折れず、横にはみ出さない。
        // 実データの案件のファイルに、この動きを段階に持つ案件を1つ足し（はじめの一歩の候補の先頭）、何もウォッチしていない画面で見る。
        // となりに、AIが書いた題の意見募集の案件も1つ足す（手順の期限は無く、状態「意見募集中（…まで）」は折らない）：
        // 状態が題を押しつぶさず（入らなければ状態を題の下の行に送り）、題が1文字ずつの縦の列にならず、札「AI要約」も1行のまま
        {
          const cctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' });
          const CM = 'syn:cut-matter';
          const AM = 'syn:ai-addc';
          const amEnd = new Date(Date.parse(`${day}T00:00:00Z`) + 3 * DAY_MS).toISOString().slice(0, 10);
          const am = { id: AM, sourceId: 'syn', firstSeen: `${day}T00:00:00.000Z`, date: day, theme: u.theme, links: [], ministry: '厚生労働省', importance: 100, enriched: 'ai', type: 'system', title: 'AI題テスト：作った省令案への意見募集', summary: 'AIが書いた要約の文です。', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, deadline: amEnd };
          await cctx.route('**/*', async route => {
            const url = route.request().url();
            if (!url.startsWith(BASE)) return route.abort();
            if (await callServe(route, url)) return;
            if (url.endsWith('/data/updates/latest.json')) {
              const res = await route.fetch();
              const j = await res.json();
              j.items = [am, ...callItems(j.items)];
              return route.fulfill({ response: res, json: j });
            }
            if (!url.endsWith('/data/matters.json')) return route.continue();
            const res = await route.fetch();
            const j = await res.json();
            const ev = { date: u.date, at: u.stage.index, text: u.title, updateId: u.id, links: [] };
            const aev = { date: day, at: 0, text: am.title, updateId: AM, links: [] };
            j.items = [
              { id: CM, title: u.title, type: u.type, theme: u.theme, steps: u.stage.steps, cur: u.stage.index, summary: u.summary || u.title, events: [ev], links: [], updateIds: [u.id], origin: 'update', top: true, updatedAt: u.date },
              { id: AM, title: am.title, type: am.type, theme: am.theme, steps: am.stage.steps, cur: 0, summary: am.summary, events: [aev], links: [], updateIds: [AM], origin: 'update', top: true, updatedAt: day },
              ...j.items
            ];
            return route.fulfill({ response: res, json: j });
          });
          const cpage = await cctx.newPage();
          const cerrors = [];
          cpage.on('console', m => {
            if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) cerrors.push(m.text());
          });
          cpage.on('pageerror', e => cerrors.push('pageerror: ' + String(e)));
          await cpage.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
          await cpage.goto(BASE + '#watch');
          const chipSel = `#v-watch .w-start button[id="wa-${CM}"]`;
          await cpage.waitForSelector(chipSel, { timeout: 8000 }).catch(() => undefined);
          if (size.width < 1180 && (await cpage.locator('#shell.dock-open').count())) {
            await cpage.click('.dock .icon-btn');
            await cpage.waitForSelector('#shell:not(.dock-open)');
          }
          /** 札の形：目の印が題の横か、題の幅（1行にしたときの幅と、札の中の幅の半分の、小さいほう以上か）、札「AI要約」が1行か、はみ出さないか */
          const chipOf = sel =>
            cpage
              .locator(sel)
              .evaluate(c => {
                const ic = c.querySelector('svg.ic').getBoundingClientRect();
                const tEl = c.querySelector('.w-addc-h > span:not(.sr)') || c.querySelector('span:not(.sr)');
                const t = tEl.getBoundingClientRect();
                const one = tEl.cloneNode(true);
                one.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
                c.appendChild(one);
                const full = one.getBoundingClientRect().width;
                one.remove();
                const cs = getComputedStyle(c);
                const room = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
                const tag = c.querySelector('.up-ai');
                const cr = c.getBoundingClientRect();
                const nws = [...c.querySelectorAll('small .up-nw')];
                return {
                  cls: c.className,
                  beside: ic.right <= t.left + 1 && ic.bottom > t.top && ic.top < t.bottom,
                  icon: [Math.round(ic.top), Math.round(ic.bottom)],
                  title: [Math.round(t.top), Math.round(t.bottom)],
                  titleW: [Math.round(t.width), Math.round(full), Math.round(room)],
                  roomy: t.width + 1 >= Math.min(full, room / 2),
                  // 札は1行で、幅も縮んでいない（文字が切れたり、はみ出したりしない）
                  tagOne: !tag || (tag.getBoundingClientRect().height < parseFloat(getComputedStyle(tag).fontSize) * 2.2 && tag.scrollWidth <= tag.clientWidth + 1),
                  inside: cr.left >= 0 && cr.right <= document.documentElement.clientWidth,
                  small: (c.querySelector('small') || { textContent: '' }).textContent,
                  // 状態の札（段階の印 .sg の中の .up-st：「意見募集中」「公募中」「依頼済みの人だけ」）
                  chips: [...c.querySelectorAll('.sg .up-st')].map(x => x.textContent.trim()),
                  broken: nws.filter(s => s.getClientRects().length !== 1).map(s => s.textContent)
                };
              })
              .catch(e => ({ error: String(e) }));
          const chip = await chipOf(chipSel);
          const aiChip = await chipOf(`#v-watch .w-start button[id="wa-${AM}"]`);
          const cw = await cpage.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: document.documentElement.clientWidth }));
          check(
            where,
            'ウォッチに足す候補の札（手順の期限を言い足した札）：目の印は題の横、状態の行の日付と短いかっこ書きは折れず、横にはみ出さない',
            // 期限を過ぎたら、状態の札の横に「依頼済みの人だけ」の札（components/UpdateBits.tsx の CallChip）。まだなら、日付の1行に、その期限
            !!chip.cls && chip.cls.split(/\s+/).includes('w-addc-cut') && chip.beside && chip.roomy && chip.inside && chip.broken.length === 0 && (passed ? (chip.chips || []).includes('依頼済みの人だけ') : chip.small.includes(next.what)) && cw.doc <= cw.win,
            { chip, cw }
          );
          check(
            where,
            'ウォッチに足す候補の札（AIが書いた題・長い状態）：目の印は題の横、題は状態に押しつぶされず（入らなければ状態は題の下の行）、札「AI要約」は1行、横にはみ出さない',
            // 状態は札（「意見募集中」）で、日付は札の横の1行（「締切 …」）
            !!aiChip.cls && aiChip.beside && aiChip.roomy && aiChip.tagOne && aiChip.inside && aiChip.broken.length === 0 && (aiChip.chips || [])[0] === '意見募集中' && aiChip.small.startsWith('締切 '),
            aiChip
          );
          if (SHOTS && size.width <= 390) {
            fs.mkdirSync(SHOTS, { recursive: true });
            await cpage.locator(chipSel).screenshot({ path: path.join(SHOTS, `addchip-${day}-${size.name}-${scheme}.png`) });
            await cpage.locator(`#v-watch .w-start button[id="wa-${AM}"]`).screenshot({ path: path.join(SHOTS, `addchip-ai-${day}-${size.name}-${scheme}.png`) });
          }
          check(where, 'ウォッチに足す候補の札：コンソールにエラーや警告がない', cerrors.length === 0, cerrors.slice(0, 5));
          await cctx.close();
        }
      }
    }
  }

  /*
   * ---------- 受付中の補助金の数は、どの画面でも1つ（AIのサーバーの決まりと同じ） ----------
   * ホームの数・「制度をさがす」の件数・さがすの「制度・補助金」の札・「このサイトについて」の札が、同じ数で、
   * それが、新しく申し込む公募（採択のあとの手続き・練習用の窓口の印 procedure が無い）で締切を過ぎていないものの数
   * （yukue/server/src/tools.ts の jgrantIsCall かつ jgrantNotClosed）。除いたものは「制度をさがす」で、サーバーと同じことばで数を言う
   */
  {
    const where = '受付中の補助金の数';
    console.log(`\n== ${where} ==`);
    // 採択のあとの手続き・練習用の窓口が、データの日に無ければ、印を付けた補助金を作り（cases.cjs の procedureGrant）、
    // この文脈のJグランツのファイルに足して答える（数は、足したファイルで数える）
    const procReal = cases.reals(data.jgrants.items.filter(g => g.procedure && (!g.end || g.end >= today)));
    const procC = procReal.length ? null : cases.procedureGrant(data, today);
    const jgData = procC ? { ...data, jgrants: procC.files['programs/jgrants.json'] } : data;
    cases.ran(where, '制度をさがす：除いたものの数を、AIのサーバーと同じことばで言う', procC ? procC.item : procReal[0], '採択のあとの手続き・練習用の窓口が、データに無い', procC && procC.from);
    const want = listedGrants(jgData, today).length;
    const procs = jgData.jgrants.items.filter(g => g.procedure && (!g.end || g.end >= today)).length;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    await context.route('**/*', cases.serve(BASE, procC ? procC.files : {}));
    const page = await context.newPage();
    const num = s => (/([\d,]+)/.exec(s || '') || [])[1] || null;
    const go = async hash => {
      await page.evaluate(h => (window.location.hash = h), hash);
      await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
    };
    await page.goto(BASE + '#home');
    await page.waitForFunction(() => /\d/.test((document.querySelectorAll('#v-home .fig-card')[1] || {}).querySelector?.('.fig-n b')?.textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
    const home = num(await page.locator('#v-home .fig-card').nth(1).locator('.fig-n b').first().innerText());
    await go('find');
    await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
    await page.waitForSelector('#v-find .ctrl [role="status"]');
    const find = num(await page.locator('#v-find .ctrl [role="status"]').innerText());
    const procNote = (await page.locator('#v-find .fd-jg-proc').count()) ? (await page.locator('#v-find .fd-jg-proc').textContent()).replace(/\s+/g, '') : '';
    await go('search');
    await page.waitForFunction(() => /受付中の補助金 [\d,]+件/.test(document.querySelector('#v-search .sx-kinds')?.textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
    const search = num((/受付中の補助金 ([\d,]+)件/.exec((await page.locator('#v-search .sx-kinds').textContent()) || '') || [])[1]);
    await go('about');
    const about = num(await page.locator('#v-about .src-card').nth(1).locator('.src-n').first().textContent());
    const got = { home, find, search, about };
    check(where, `ホーム・制度をさがす・さがす・このサイトについての数が同じで、AIのサーバーの決まりの数（${want.toLocaleString('ja-JP')}件。採択のあとの手続き・練習用の窓口 ${procs}件は数えない）`, Object.values(got).every(v => v === want.toLocaleString('ja-JP')), got);
    check(
      where,
      '制度をさがす：除いたものの数を、AIのサーバーと同じことばで言う',
      procs > 0 && procNote.includes(`Jグランツには、このほかに、新しい申請を受け付けていない窓口（採択されたあとの手続き・公募が終わった補助金・練習用など）が${procs.toLocaleString('ja-JP')}件載っています。受付中の補助金ではないので、除いています。`),
      procNote
    );
    await context.close();
  }

  /*
   * ---------- ホーム：受付前の補助金があるとき、狭い幅でも「（受付前はN件）」を途中で折らない ----------
   * 実際のデータに受付前のものが無い日もあるので、受付の始まりが5日あとの補助金を1件足して確かめる（ほかの補助金は、実際のデータのまま）
   */
  for (const width of [320, 360, 390]) {
    const where = `ホームの補助金の数/${width}px`;
    console.log(`\n== ${where} ==`);
    const dayAfter = n => new Date(Date.parse(today + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
    const soon = { id: 'syn-soon', title: '受付前テストの補助金', area: '全国', maxAmount: 1000000, start: dayAfter(5), end: dayAfter(60), employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/syn-soon' };
    const synJ = { ...data.jgrants, items: [...data.jgrants.items, soon] };
    const listed = listedGrants({ jgrants: synJ }, today);
    const nSoon = listed.filter(g => g.start && g.start > today).length;
    const context = await browser.newContext({ viewport: { width, height: 700 }, locale: 'ja-JP' });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.endsWith('/data/programs/jgrants.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(synJ) });
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#home');
    await page.waitForFunction(() => /\d/.test((document.querySelectorAll('#v-home .fig-card')[1] || {}).querySelector?.('.fig-n b')?.textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
    const card = page.locator('#v-home .fig-card').nth(1);
    await card.scrollIntoViewIfNeeded();
    const unit = (await card.locator('.fig-n small').first().innerText()).replace(/\n/g, '');
    check(where, 'ホーム：受付前のものの数を言う', unit === `件の補助金が受付中・受付前（受付前は${nSoon.toLocaleString('ja-JP')}件）`, { unit, listed: listed.length, nSoon });
    const m = await card.evaluate(el => {
      const nw = el.querySelector('.fig-n small .fig-nw');
      if (!nw) return null;
      const lines = new Set([...nw.getClientRects()].map(r => Math.round(r.top)));
      const r = nw.getBoundingClientRect();
      const c = el.getBoundingClientRect();
      return { lines: lines.size, right: Math.round(r.right), cardRight: Math.round(c.right), scroll: document.documentElement.scrollWidth, win: window.innerWidth };
    });
    check(where, '「（受付前はN件）」は途中で折れない（1行に収まる）', !!m && m.lines === 1, m);
    check(where, '「（受付前はN件）」はカードからはみ出さず、ページも横にずれない', !!m && m.right <= m.cardRight && m.scroll <= m.win, m);
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }

  /*
   * ---------- 開いたままのタブで、日本時間の日付が変わる（時計を動かして） ----------
   * 23時59分に開き、0時を過ぎると、読み込み直さなくても「きょうまで」は終わった状態に、「あと1日」は「きょうまで」に変わる
   * （0時のタイマーで。見えていないあいだにタイマーが遅れても、タブが見えるようになったとき・窓にフォーカスが来たときに）。
   * 読む人の場所（スクロール）・フォーカス・打った文字・開いたカードは、そのまま
   */
  {
    const D = today;
    const D1 = new Date(Date.parse(D + 'T00:00:00Z') + DAY_MS).toISOString().slice(0, 10);
    // 日付は、0時のあと（D1）と前（D）の時計で書く（docs/dates.md の dayText）
    const dl = ymd => forms.dayText(ymd, D1);
    const dl0 = ymd => forms.dayText(ymd, D);
    const jstAt = (ymd, hms) => new Date(Date.parse(`${ymd}T${hms}+09:00`));
    // 人が書いた動きにする（締切と予定に、件数の上限なしで並ぶ）
    const base = { sourceId: 'syn', firstSeen: `${D}T00:00:00.000Z`, date: D, theme: 'industry', links: [{ name: '発表', url: 'https://www.example.go.jp/syn' }], ministry: '経済産業省', importance: 95, enriched: 'curated', summary: '' };
    const syn = [
      { ...base, id: 'syn:due-today', type: 'system', title: '日付テスト：きょうが締切の意見募集', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, deadline: D },
      { ...base, id: 'syn:due-tomorrow', type: 'grant', title: '日付テスト：あすが締切の公募', stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' }, deadline: D1 }
    ];
    const brief = { date: D, generatedAt: `${D}T00:00:00.000Z`, method: 'rules', items: syn.map(u => ({ id: u.id, text: '' })) };
    const freshWant = day => [['政策の動き・補助金', data.run]].filter(x => x[1]).map(([label, rec]) => `${label} ${groupAt(rec.sources, day)}`);
    for (const how of ['timer', 'visible', 'focus']) {
      const where = `日付が変わる/${how === 'timer' ? '0時のタイマー' : how === 'visible' ? 'タブがまた見えたとき' : '窓にフォーカスが来たとき'}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (url.endsWith('/data/updates/latest.json')) {
          const res = await route.fetch();
          const j = await res.json();
          j.items = [...syn, ...j.items];
          return route.fulfill({ response: res, json: j });
        }
        if (url.endsWith('/data/briefing.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(brief) });
        return route.continue();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.clock.install({ time: jstAt(D, '23:59:00') });
      const inner = async sel => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
      const agenda = () =>
        page.locator('#v-home .home-low section').nth(1).locator('.ag-row').evaluateAll(rs => rs.map(r => ({ left: r.querySelector('.ag-left').innerText.replace(/\s+/g, ''), t: r.querySelector('.ag-t').innerText })));
      // まとめの行の、札と日付の1行（札・点・日付は折り返せる並びの1つずつなので、読んだ文字の改行と空白を除いて比べる）
      const briefM = async () => (await page.locator('#v-home .brief-item .brief-m').allInnerTexts()).map(m => m.replace(/\s+/g, ''));
      // データの新しさ（収集の記録は、最初の画面のあとに届くことがある）
      const freshText = async () => {
        await page.waitForFunction(() => /情報源/.test((document.querySelector('#v-home .home-fresh') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
        return page.locator('#v-home .home-fresh').innerText();
      };

      // ホーム（0時の前）
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      await page.waitForTimeout(300);
      await page.evaluate(() => {
        window.__sameLoad = true;
      });
      const ag0 = await agenda();
      const b0 = await briefM();
      const f0 = (await freshText()).replace(/\s+/g, ' ');
      check(
        where,
        'ホーム（23時59分）：きょうが締切は「きょう」、あすが締切は「あと1日」。まとめの行は「意見募集中」の札と「締切 …・きょうまで」',
        ag0.some(r => r.t.startsWith('日付テスト：きょうが締切') && r.left === 'きょう') &&
          ag0.some(r => r.t.startsWith('日付テスト：あすが締切') && r.left === 'あと1日') &&
          b0.some(m => m.includes('意見募集中') && m.includes(`締切${dl0(D)}・きょうまで`)),
        { ag0: ag0.slice(0, 4), b0 }
      );
      check(where, 'ホーム（23時59分）：データの新しさは、その日から数える', freshWant(D).every(l => f0.includes(l)), { f0, want: freshWant(D) });

      // 政策の動き：打った文字・開いたカード・フォーカス・スクロールを用意して、0時をまたぐ
      await page.evaluate(() => {
        window.location.hash = 'updates';
      });
      await page.waitForSelector('section.view[data-view="updates"]');
      await upFill(page, '日付テスト');
      await page.locator('[id="up-syn:due-tomorrow"] .up-h').click();
      await upOpen(page);
      await page.focus('#upQ');
      await page.evaluate(() => window.scrollTo(0, 120));
      await page.waitForTimeout(200);
      const meta = id => inner(`[id="up-${id}"] .up-meta`);
      const st = id => inner(`[id="up-${id}"] .up-stage .up-st`);
      const u0 = { today: await meta('syn:due-today'), todaySt: await st('syn:due-today'), tomorrow: await meta('syn:due-tomorrow') };
      check(where, '政策の動き（23時59分）：「きょうまで」と「あと1日」', u0.today.includes(`締切 ${dl0(D)}・きょうまで`) && u0.todaySt === '意見募集中' && u0.tomorrow.includes(`締切 ${dl0(D1)}・あと1日`), u0);
      const place0 = await page.evaluate(() => ({ y: window.scrollY, top: document.querySelector('[id="up-syn:due-tomorrow"]').getBoundingClientRect().top }));
      // ここから時計を止めて、0時の前で確かめ、それから0時をまたぐ
      await page.clock.pauseAt(jstAt(D, '23:59:50'));
      check(where, '（確かめの前提）0時の前は、まだ前の日のまま', (await meta('syn:due-today')).includes('・きょうまで'), await meta('syn:due-today'));
      if (how === 'timer') {
        // 0時のタイマー（0時を少し過ぎたところ）
        await page.clock.fastForward('00:15');
      } else {
        // 見えていないあいだに、タイマーが動かないまま0時を過ぎた（タイマーは遅れる）。時刻だけ進める
        await page.clock.setSystemTime(jstAt(D1, '00:40:00'));
        await page.waitForTimeout(200);
        check(where, '（確かめの前提）タイマーが動かないあいだは、前の日のまま', (await meta('syn:due-today')).includes('・きょうまで'), await meta('syn:due-today'));
        if (how === 'visible') await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        else await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      }
      await page.waitForTimeout(200);
      const u1 = { today: await meta('syn:due-today'), todaySt: await st('syn:due-today'), tomorrow: await meta('syn:due-tomorrow'), tomorrowSt: await st('syn:due-tomorrow') };
      check(
        where,
        '政策の動き（0時を過ぎて）：きょうまでだった意見募集は「意見募集は終了」とその日、あと1日だった公募は「きょうまで」（読み込み直さない）',
        u1.todaySt === '意見募集は終了' && u1.today.includes(`${dl(D)}で締め切られました`) && !u1.today.includes('きょうまで') && u1.tomorrowSt === '公募中' && u1.tomorrow.includes(`締切 ${dl(D1)}・きょうまで`) && (await page.evaluate(() => window.__sameLoad === true)),
        u1
      );
      const place1 = await page.evaluate(() => ({
        y: window.scrollY,
        top: document.querySelector('[id="up-syn:due-tomorrow"]').getBoundingClientRect().top,
        focus: document.activeElement && document.activeElement.id,
        q: document.getElementById('upQ').value,
        open: document.querySelector('[id="up-syn:due-tomorrow"] .up-h').getAttribute('aria-expanded')
      }));
      check(
        where,
        '政策の動き：日付が変わっても、読んでいた場所・フォーカス・打った文字・開いたカードはそのまま',
        place1.y === place0.y && Math.abs(place1.top - place0.top) <= 1 && place1.focus === 'upQ' && place1.q === '日付テスト' && place1.open === 'true',
        { place0, place1 }
      );
      // ホームも、同じ新しい日で（どの画面も、同じ「きょう」）
      await page.evaluate(() => {
        window.location.hash = 'home';
      });
      await page.waitForSelector('section.view[data-view="home"]');
      await page.waitForTimeout(200);
      const ag1 = await agenda();
      const b1 = await briefM();
      const f1 = (await freshText()).replace(/\s+/g, ' ');
      check(
        where,
        'ホーム（0時を過ぎて）：締め切られたものは締切と予定から消え、あすが締切だったものは「きょう」。まとめの行は「…は終了」の札と締め切られた日',
        !ag1.some(r => r.t.startsWith('日付テスト：きょうが締切')) &&
          ag1.some(r => r.t.startsWith('日付テスト：あすが締切') && r.left === 'きょう') &&
          b1.some(m => m.includes('意見募集は終了') && m.includes(`${dl(D)}で締め切られました`)) &&
          b1.some(m => m.includes('公募中') && m.includes(`締切${dl(D1)}・きょうまで`)),
        { ag1: ag1.slice(0, 4), b1 }
      );
      check(where, 'ホーム（0時を過ぎて）：データの新しさも、新しい日から数える', freshWant(D1).every(l => f1.includes(l)), { f1, want: freshWant(D1) });
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }

    // ウォッチの待ち受けの欄に打っているときに0時をまたぎ、上の「前回からの変化」に行がふえる（締切まで15日の3件が、14日以内に入る）。
    // 届いたファイルと同じく、打っている欄は画面の同じ高さのまま（広い画面では、ブラウザーのスクロールの固定が効かないことがある）
    for (const width of [1280, 390]) {
      const where = `日付が変わる/ウォッチで打っているとき（${width}px）`;
      console.log(`\n== ${where} ==`);
      const D15 = new Date(Date.parse(D + 'T00:00:00Z') + 15 * DAY_MS).toISOString().slice(0, 10);
      const near = [1, 2, 3].map(n => ({ ...base, id: `syn:near-${n}`, type: 'grant', title: `日付テスト：締切まで15日の公募${n}`, stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' }, deadline: D15 }));
      const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ja-JP' });
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (url.endsWith('/data/updates/latest.json')) {
          const res = await route.fetch();
          const j = await res.json();
          j.items = [...near, ...j.items];
          return route.fulfill({ response: res, json: j });
        }
        return route.continue();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.clock.install({ time: jstAt(D, '23:59:00') });
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      await page.evaluate(
        ([deadlines, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters: [], conds: [], deadlines, follow: [], seen })),
        [near.map(u => ({ key: 'up:' + u.id, title: u.title, date: D15 })), jstAt(D, '12:00:00').toISOString()]
      );
      await page.evaluate(() => {
        window.location.hash = 'watch';
      });
      await page.reload();
      await page.waitForSelector('#w-digest');
      await page.waitForSelector('#w-dl .wd');
      // 起動のあとに届くファイルが、みな届いてから（届いたときの描き直しと、0時の描き直しを分けて見る）
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      await page.fill('#standInput', '日付テストの補助金');
      await page.evaluate(() => {
        const el = document.getElementById('standInput');
        window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 520);
      });
      await page.waitForTimeout(200);
      const place = () =>
        page.evaluate(() => {
          const el = document.getElementById('standInput');
          return {
            top: Math.round(el.getBoundingClientRect().top),
            focus: document.activeElement && document.activeElement.id,
            typed: el.value,
            rows: document.querySelectorAll('#w-digest .row').length,
            below: Math.round(document.documentElement.scrollHeight - window.innerHeight - window.scrollY)
          };
        });
      const p0 = await place();
      await page.clock.pauseAt(jstAt(D, '23:59:50'));
      await spyLive(page);
      await page.clock.fastForward('00:15');
      await page.waitForTimeout(400);
      const p1 = await place();
      const grown = await liveLog(page);
      const nearRows = (await page.locator('#w-digest .row').allInnerTexts()).filter(t => t.includes('締切が近づいています（あと14日）')).length;
      // 下にスクロールできる余地が無ければ、ブラウザーは読んでいる所を保てない（ページの長さの話で、ここで見たいことではない）
      check(where, '（確かめの前提）0時を過ぎて、前回からの変化に「締切が近づいています（あと14日）」の行が3つふえた。欄の下に、スクロールの余地がある', p0.rows === 0 && p1.rows === 3 && nearRows === 3 && p0.below >= 200, { p0, p1, nearRows });
      check(where, '打っている欄は、画面の同じ高さのまま。フォーカスと打った文字もそのまま', Math.abs(p1.top - p0.top) <= 1 && p1.focus === 'standInput' && p1.typed === '日付テストの補助金', { p0, p1 });
      check(where, '変化がふえたことを、お知らせの欄で1文だけ言う（ふえた行をどれも読み上げない）', grown.length === 1 && grown[0].at === 'ykSay' && /^前回.+に見たときから、3件の変化があります$/.test(grown[0].text), grown);
      check(where, 'ページは止まらない', errors.length === 0, errors);
      await context.close();
    }

    // 0時を過ぎて、「前回からの変化」の数が変わらないとき：行の文が変わった（「あと1日」が「きょうが締切です」に）・1つ消えて別の1つがふえた
    // なら、ふえたときと同じ1文を言う。行が減っただけ・何も変わらないときは言わない
    {
      const where = '日付が変わる/ウォッチを開いたまま（変化の数は同じ・減る）';
      console.log(`\n== ${where} ==`);
      const dayAt = n => new Date(Date.parse(D + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
      const call = (id, n) => ({ ...base, id: `syn:${id}`, type: 'grant', title: `日付テスト：${id}の公募`, stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' }, deadline: dayAt(n) });
      for (const [what, calls, n0, n1, speaks] of [
        ['同じ行の文が変わる（あと1日 → きょうが締切です）', [call('あすまで', 1)], 1, 1, true],
        ['1つ消えて、別の1つがふえる', [call('きょうまで', 0), call('15日あと', 15)], 1, 1, true],
        ['行が減るだけ', [call('きょうまで', 0)], 1, 0, false],
        ['行は変わらない', [call('30日あと', 30)], 0, 0, false]
      ]) {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
        await context.route('**/*', async route => {
          const url = route.request().url();
          if (!url.startsWith(BASE)) return route.abort();
          if (url.endsWith('/data/updates/latest.json')) {
            const res = await route.fetch();
            const j = await res.json();
            j.items = [...calls, ...j.items];
            return route.fulfill({ response: res, json: j });
          }
          return route.continue();
        });
        const page = await context.newPage();
        await page.clock.install({ time: jstAt(D, '23:59:00') });
        await page.goto(BASE + '#home');
        await page.waitForSelector('section.view[data-view="home"]');
        await page.evaluate(w => localStorage.setItem('yukue.watch', JSON.stringify(w)), { matters: [], conds: [], deadlines: calls.map(u => ({ key: 'up:' + u.id, title: u.title, date: u.deadline })), follow: [], seen: jstAt(dayAt(-20), '12:00:00').toISOString() });
        await page.evaluate(() => {
          window.location.hash = 'watch';
        });
        await page.reload();
        await page.waitForSelector('#w-dl .wd');
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(300);
        const rows = () => page.locator('#w-digest .rows .row').allInnerTexts();
        await page.clock.pauseAt(jstAt(D, '23:59:50'));
        const r0 = await rows();
        await spyLive(page);
        await page.clock.fastForward('00:15');
        await page.waitForTimeout(400);
        const r1 = await rows();
        const spoken = await liveLog(page);
        check(where, `（確かめの前提）${what}：0時の前は ${n0} 行、過ぎたら ${n1} 行`, r0.length === n0 && r1.length === n1 && (JSON.stringify(r0) !== JSON.stringify(r1)) === (n0 > 0), { r0, r1 });
        check(where, `${what}：${speaks ? 'お知らせの欄で、いくつあるかの1文だけを1回言う' : '何も言わない'}`, speaks ? spoken.length === 1 && spoken[0].at === 'ykSay' && /^前回.+に見たときから、1件の変化があります$/.test(spoken[0].text) : spoken.length === 0, spoken);
        await context.close();
      }
    }
  }

  /* ---------- 案件のファイル（matters.json）が無いとき・こわれているとき・中身が0件のとき ---------- */
  // 無い（404）・ページが返る・こわれている：見に来た人には、どれも「読み込めませんでした」と「もう一度読み込む」（data/load.ts）。
  // 動きから案件を作らない（作ると、ファイルにある案件を「見当たりません」と言ってしまう）。アドレスが指す案件にも「ここにはありません」と言わない。
  // 中身が0件（読めたが空）のときだけ、段階の付いた動きから案件を組み立てる
  for (const [label, reply] of [
    ['無い（404）', { status: 404, body: '' }],
    ['HTMLが返る', { status: 200, contentType: 'text/html', body: '<!doctype html><html><body>見つかりません</body></html>' }],
    ['こわれている', { status: 200, contentType: 'application/json', body: '{"items": [' }],
    ['中身が0件', { status: 200, contentType: 'application/json', body: '{"items": []}' }]
  ]) {
    const where = `案件のファイルが${label}`;
    const empty = label === '中身が0件';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    let broken = true;
    // 作った場合（下の、待ち受けだけのとき・案件を追っているとき）に足したデータのファイル（data/ からの道 → 中身。cases.cjs）
    let extra = {};
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (broken && url.includes('/data/matters.json')) return route.fulfill(reply);
      const file = cases.fileOf(BASE, url);
      if (file && Object.prototype.hasOwnProperty.call(extra, file)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(extra[file]) });
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      const url = m.location().url || '';
      // 404 のときにブラウザー自身が出す「読み込めなかった」は、画面の作りとは関係がないので数えない
      if ((m.type() === 'error' || m.type() === 'warning') && !url.startsWith('https://fonts.') && !url.endsWith('/data/matters.json')) errors.push(m.text());
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#watch');
    await page.waitForSelector('section.view[data-view="watch"]');
    const sugg = await page.locator('#v-watch .w-start button[id^="wa-"]').evaluateAll(bs => bs.map(b => b.id.slice(3)));
    const want = derivedTopIds(data.updates.items);
    if (!empty) {
      const note = page.locator('#v-watch .w-start .file-note');
      check(
        where,
        '読めないときは（ファイルが無いときも）、動きから案件を作らず、読めなかったと書いて、読み直せる',
        sugg.length === 0 && (await note.getAttribute('data-state')) === 'failed' && (await note.innerText()).includes('ウォッチの案件を読み込めませんでした。') && (await note.locator('button:has-text("もう一度読み込む")').count()) === 1 && !JARGON.test(await note.innerText()),
        { sugg, note: await note.innerText().catch(() => '') }
      );
      // アドレスが、動きではない案件を指している：ファイルが読めないあいだは「ここにはありません」と言わず、読めなかったと書いて読み直せる
      await page.evaluate(() => (window.location.hash = 'watch/' + encodeURIComponent('zz-ここにない案件')));
      await page.waitForSelector('#v-watch .wm-wait .file-note[data-state="failed"]');
      const box = await page.locator('#v-watch .wm-wait').first().innerText();
      check(
        where,
        'アドレスの案件：ファイルが読めないときは「ありません」と言わず、読めなかったと書き、読み直せる',
        box.includes('読み込めませんでした。') && (await page.locator('#v-watch .wm-wait button:has-text("もう一度読み込む")').count()) === 1 && (await page.locator('#v-watch .nh').count()) === 0 && !box.includes('ありません'),
        box
      );
      // 読めなかった1行は、画面に1つ：「この案件」の節が言っているので、「はじめに」には同じ1行と「もう一度読み込む」を重ねない
      const failedLines = () => page.locator('#v-watch [data-lf][data-state="failed"]').evaluateAll(ls => ls.map(l => ({ text: l.textContent.trim(), card: !!l.closest('[id^="wm-"]') })));
      const retries = () => page.locator('#v-watch button', { hasText: 'もう一度読み込む' }).count();
      const oneLine = await failedLines();
      check(where, 'アドレスの案件：読めなかった1行と「もう一度読み込む」は、画面に1つだけ（「はじめに」に重ねない）', oneLine.length === 1 && oneLine[0].text.startsWith('ウォッチの案件を読み込めませんでした。') && (await retries()) === 1, { oneLine, retries: await retries() });
      // 読み直して読めたら：その案件は、本当にいまのデータに無いので、一覧の上に1行（アドレスは変えない）
      broken = false;
      await page.locator('#v-watch .wm-wait button:has-text("もう一度読み込む")').click();
      await page.waitForSelector('#v-watch .nh-line', { timeout: 10000 }).catch(() => undefined);
      const line = await page.locator('#v-watch .nh-line').innerText().catch(() => '');
      check(
        where,
        '読み直して読めたら、無い案件は「いまのデータにありません」の1行に変わり、ウォッチの一覧への道を出す（アドレスはそのまま）',
        line.startsWith('この案件は、いまのデータにありません。') && (await page.locator('#v-watch .nh-line a[href="#watch"]').count()) === 1 && (await page.locator('#v-watch .wm-wait').count()) === 0 && (await page.evaluate(() => decodeURIComponent(location.hash))) === '#watch/zz-ここにない案件',
        line
      );
      broken = true;
      // 待ち受けだけを置いているとき（「ほかに動いている案件」の1行）と、案件を追っているとき（「前回からの変化」の1行と、案件のカード）も、
      // 画面全体の「ウォッチの案件を読み込めませんでした」は1つ。追っている案件のカードには、そのカードの中身のことを言う1行が残る
      if (label === 'HTMLが返る') {
        const pointAt = async () => {
          await page.goto('about:blank');
          await page.goto(BASE + '#watch/' + encodeURIComponent('zz-ここにない案件'));
          await page.waitForSelector('#v-watch .wm-wait .file-note[data-state="failed"]');
        };
        const example = page.locator('#v-watch .w-start .w-addc:not(.w-addm)').first();
        await page.goto('about:blank');
        await page.goto(BASE + '#watch');
        await page.waitForSelector('section.view[data-view="watch"]');
        // 待ち受けの例（はじめの一歩。lib/watch.ts の exampleConditions：話題のことばが題にある、受付中の補助金などに合う「…の補助金」）が出なければ、
        // 題に話題のことばのある実際の補助金を写して受付中にしたもの（cases.cjs の openGrant）を、この文脈のJグランツのファイルに足して開き直す
        const exLabel = '待ち受けだけのとき：読めなかった1行は1つ';
        const exReal = cases.real((await example.count()) ? { id: await example.innerText() } : null);
        if (!exReal) {
          const b = cases.openGrant(data, today, 0, g => /AI|デジタル|DX|省エネ|脱炭素|GX|子育て|創業|賃上げ|防災|農業|観光|輸出|介護|住宅|医療|教育|研究|再エネ|半導体|物価高/.test(g.title));
          cases.ran(where, exLabel, b.item, '待ち受けの例が出ていない（話題のことばが題にある、受付中の補助金などが無い）', b.from);
          extra = { ...extra, ...b.files };
          await page.goto('about:blank');
          await page.goto(BASE + '#watch');
          await page.waitForSelector('section.view[data-view="watch"]');
          await example.waitFor({ timeout: 8000 }).catch(() => undefined);
        } else cases.ran(where, exLabel, exReal);
        check(where, '待ち受けだけのとき：待ち受けの例が出ている（データに無ければ作る）', (await example.count()) > 0, undefined);
        if (await example.count()) {
          await example.click();
          await page.waitForFunction(() => (JSON.parse(localStorage.getItem('yukue.watch') || '{}').conds || []).length === 1);
          await pointAt();
          const lines = await failedLines();
          check(where, '待ち受けだけのとき：読めなかった1行と「もう一度読み込む」は、画面に1つだけ', lines.length === 1 && lines[0].text.startsWith('ウォッチの案件を読み込めませんでした。') && (await retries()) === 1, { lines, retries: await retries() });
        }
        // 案件を追う（案件のファイルを読めるあいだに、候補から1つ）。追うのは、案件のファイルにしか無い案件（id が動きの id でないもの。
        // 「令和9年度予算」など）。動きと同じ id の案件（法案）は、ファイルが読めないあいだも、その動きだけの案件としてカードが出る
        // （lib/matters.ts の matterOf）ので、「この案件の中身を読み込めませんでした」のカードにならず、下の確かめは待ったまま止まる。
        // 候補の1つめがどちらになるかは、その日のデータで決まる（2026-12-11 は、成立した法案が1つめだった）
        await page.evaluate(() => localStorage.removeItem('yukue.watch'));
        broken = false;
        await page.goto('about:blank');
        await page.goto(BASE + '#watch');
        await page.waitForSelector('#v-watch .w-start button[id^="wa-"]');
        const upIds = new Set(data.updates.items.map(u => u.id));
        let fileOnly = cases.real((await page.locator('#v-watch .w-start button[id^="wa-"]').evaluateAll(bs => bs.map(b => b.id))).find(id => !upIds.has(id.slice(3))));
        const foLabel = '案件を追っているとき：画面全体の1行は1つ、追っている案件のカードには、その中身の1行';
        if (!fileOnly && data.matters && data.matters.items.length) {
          // 候補に、案件のファイルにしか無い案件が無ければ、実際の案件を写し（id は「syn:」で、動きの id ではない）、候補のいちばん前に置いて開き直す
          const c = cases.candidateMatter(data, data.matters.items.find(m => !upIds.has(m.id)) || data.matters.items[0]);
          cases.ran(where, foLabel, c.item, '候補に、案件のファイルにしか無い案件（動きの id でないもの）が出ていない', c.from);
          extra = { ...extra, ...c.files };
          await page.goto('about:blank');
          await page.goto(BASE + '#watch');
          await page.waitForSelector(`[id="wa-${c.item.id}"]`, { timeout: 8000 }).catch(() => undefined);
          if (await page.locator(`[id="wa-${c.item.id}"]`).count()) fileOnly = `wa-${c.item.id}`;
        } else if (fileOnly) cases.ran(where, foLabel, { id: fileOnly.slice(3) });
        if (fileOnly) {
          await page.locator(`[id="${fileOnly}"]`).click();
          await page.waitForFunction(() => (JSON.parse(localStorage.getItem('yukue.watch') || '{}').matters || []).length === 1);
        }
        broken = true;
        check(where, '案件を追っているとき：候補に、案件のファイルにしか無い案件がある（無ければ作る）', !!fileOnly, undefined);
        if (fileOnly) {
          await pointAt();
          await page.waitForSelector('#v-watch [id^="wm-"].wm-wait .file-note[data-state="failed"]');
          const lines = await failedLines();
          const whole = lines.filter(l => !l.card);
          check(
            where,
            '案件を追っているとき：画面全体の1行は1つ（「前回からの変化」に重ねない）、追っている案件のカードには、その中身の1行',
            whole.length === 1 && whole[0].text.startsWith('ウォッチの案件を読み込めませんでした。') && lines.filter(l => l.card).every(l => l.text.startsWith('この案件の中身を読み込めませんでした。')) && lines.length === 2,
            lines
          );
          // 「前回からの変化」は、数を言い切れない（「—」）わけを、欄の中でも言う（上の節の1行は「この案件」のこととして読めるので）。
          // その1行は、読めなかったので変化を言い切れないと言うだけで、「もう一度読み込む」のボタンは重ねない（画面全体のボタンは1つ）
          const dig = await page.evaluate(() => {
            const d = document.querySelector('#w-digest');
            if (!d) return null;
            const buttons = [...d.querySelectorAll('button')].map(b => b.textContent.trim());
            return {
              n: ((d.querySelector('.wg-n b') || {}).textContent || '').trim(),
              notes: [...d.querySelectorAll('.file-note')].map(x => ({ state: x.getAttribute('data-state'), text: x.textContent.trim() })),
              retry: buttons.filter(t => t.includes('もう一度読み込む')).length,
              seen: buttons.some(t => t.includes('確認しました'))
            };
          });
          const wholeRetries = await page.locator('#v-watch button', { hasText: 'もう一度読み込む' }).evaluateAll(bs => bs.filter(b => !b.closest('[id^="wm-"]')).length);
          check(
            where,
            '案件を追っているとき：「前回からの変化」が「—」でも、欄の中に、言い切れないわけの1行がある（「確認しました」は出さず、「もう一度読み込む」は重ねない。画面全体のボタンは1つ）',
            !!dig &&
              dig.notes.some(x => x.state === 'failed' && x.text.startsWith('ウォッチの案件を読み込めなかったので、前回見たときからの変化を言い切れません。')) &&
              (dig.n !== '—' || dig.notes.some(x => x.state === 'failed' || x.state === 'waiting')) &&
              !dig.seen &&
              dig.retry === 0 &&
              wholeRetries === 1,
            { dig, wholeRetries }
          );
        }
        await page.evaluate(() => localStorage.removeItem('yukue.watch'));
      }
    } else check(where, '段階の付いた動きから案件を組み立て、候補を出す', sugg.length > 0 && sameSet(sugg, want), { sugg, want });
    if (sugg.length) {
      await page.click(`[id="wa-${sugg[0]}"]`);
      await page.waitForSelector(`[id="wm-${sugg[0]}"]`);
      const u = data.updates.items.find(x => x.id === sugg[0]);
      check(where, '組み立てた案件にも、段階の線', (await page.locator(`[id="wm-${sugg[0]}"] ol.life > li`).count()) === u.stage.steps.length, undefined);
    }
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
    else check(where, '中身が0件のときは、知らせずに動きから組み立てる', !about.includes('ウォッチの案件（') && !about.includes('matters.json'), undefined);
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  /* ---------- アドレスの1件が、いまのデータに無いとき（ここにはありません） ---------- */
  // 一覧の上に1行（何が無いか・なぜか・どこへ行けるか）。下の一覧はいつもどおり。出たときに1回だけ、静かに読み上げる。
  // アドレスは、読む人がこの1行を見る前に書きかえない（お金の流れは、これまで黙って #flow/social に書きかえていた）。
  // 知らない画面の名前は、ホームを出し、その上に1行。申請の準備の知らない段階は、ふだんの段階を出し、その上に1行
  for (const [width, scheme] of [[390, 'light'], [1440, 'dark']]) {
    const where = `ここにはありません/${width}/${scheme}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
    // 受付を終えた補助金（集めた記録の締切が、きのう）。ほかは実データのまま
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
    // 受付中の補助金の1つを、きのう受付を終えたことにする。データの日に受付中の補助金が無ければ、実際の補助金を写して作った
    // 受付中の補助金（cases.cjs の openGrant）を足して、それをきのう終えたことにする
    const endedReal = cases.real(listedGrants(data, today)[0] || null);
    const endedC = endedReal ? null : cases.openGrant(data, today);
    const ended = endedReal || endedC.item;
    const jgBase = endedC ? endedC.files['programs/jgrants.json'] : data.jgrants;
    const jgFake = { ...jgBase, items: jgBase.items.map(g => (g === ended ? { ...g, start: g.start && g.start < yesterday ? g.start : null, end: yesterday } : g)) };
    // 作った場合に足したデータのファイル（下の、申請の準備のある制度）。画面は制度のファイルを最初に1回だけ読むので、開く前に足しておく
    const extra = {};
    // 申請の準備のある制度。データに無ければ、作った制度（cases.cjs の applyProgram）を、この文脈の制度のファイルに足して答える
    const progReal = cases.real(data.programs.find(p => p.apply));
    const progC = progReal ? null : cases.applyProgram(data, today);
    if (progC) extra['programs/curated.json'] = [...data.programs, progC.item];
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (jgFake && url.includes('/data/programs/jgrants.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(jgFake) });
      const file = cases.fileOf(BASE, url);
      if (file && Object.prototype.hasOwnProperty.call(extra, file)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(extra[file]) });
      return route.continue();
    });
    // 見えない「お知らせ」の欄（#ykSay）に書かれた文を、順に控える（同じ文が何回読まれたかを数える）
    await context.addInitScript(() => {
      window.__said = [];
      new MutationObserver(records => {
        for (const r of records) if (r.target && r.target.id === 'ykSay') for (const n of r.addedNodes) window.__said.push((n.textContent || '').trim());
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    /** そのアドレスを新しく開き、1行が出るまで待って、1行・アドレス・読み上げを返す */
    const arrive = async (hash, view) => {
      await page.goto(BASE + '#' + hash);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      await page.waitForSelector('main .nh-line', { timeout: 8000 }).catch(() => undefined);
      // 1行の読み上げ（描き終わりのあと）を待つ
      await page.waitForFunction(() => window.__said.some(t => /ありません。/.test(t)), null, { timeout: 4000 }).catch(() => undefined);
      return {
        line: await page.locator('main .nh-line').innerText().catch(() => ''),
        lines: await page.locator('main .nh-line').count(),
        ways: await page.locator('main .nh-line .nh-ways a').evaluateAll(as => as.map(a => [a.getAttribute('href'), a.textContent])),
        hash: await page.evaluate(() => decodeURIComponent(location.hash)),
        said: await page.evaluate(() => window.__said.slice()),
        first: await page.evaluate(() => {
          // 1行は、その画面の見出しのすぐあと（一覧より上）にある
          const nh = document.querySelector('main .nh-line');
          const list = document.querySelector('main .feed, main .progs, main .watch > section, main svg.fl, main .home-agenda, main ol.life');
          return !!nh && !!list && !!(nh.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING);
        })
      };
    };
    const count = sel => page.locator(sel).count();
    const once = (said, text) => said.filter(t => t === text).length === 1;
    const sayOf = (title, text) => `${title.replace(/。$/, '')}。${text}`;

    // 政策の動き
    {
      const title = 'この動きは、いまの一覧にありません。';
      const text = '政策の動きの一覧には、発表の日から7〜60日の動きを並べています（大事な動きほど長く残します）。古くなった動きは、一覧から外れます。';
      const r = await arrive('updates/zz-もう無い動き', 'updates');
      check(where, '政策の動き：無い動きを指すと、一覧の上に1行（何が無いか・なぜか）', r.lines === 1 && r.line.startsWith(title) && r.line.includes(text) && r.first, r);
      check(where, '政策の動き：行き先は一覧とサイト内をさがす', JSON.stringify(r.ways) === JSON.stringify([['#updates', '政策の動きの一覧へ'], ['#search', 'サイト内をさがす']]), r.ways);
      check(where, '政策の動き：一覧は、いつもどおり下に出る', (await count('#v-updates .up')) === Math.min(60, visible.length), await count('#v-updates .up'));
      check(where, '政策の動き：アドレスは書きかえない', r.hash === '#updates/zz-もう無い動き', r.hash);
      check(where, '政策の動き：1回だけ、静かに読み上げる', once(r.said, sayOf(title, text)) && (await page.locator('#ykSay[role="status"]').count()) === 1 && (await page.locator('main .nh-line[role], main .nh-line [role="alert"]').count()) === 0, r.said);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-updates-${width}-${scheme}.png`) });
      await page.click('main .nh-line a[href="#updates"]');
      await page.waitForFunction(() => location.hash === '#updates');
      // アドレスが変わってから、画面が描き直されるのを待つ
      await page.waitForFunction(() => !document.querySelector('main .nh-line'), null, { timeout: 4000 }).catch(() => undefined);
      check(where, '政策の動き：一覧へ行くと、1行は消える', (await page.locator('main .nh-line').count()) === 0, undefined);
      // 一覧にある動きを指すときは、1行を出さない
      const r2 = await arrive('updates/' + encodeURIComponent(visible[0].id), 'updates');
      check(where, '政策の動き：一覧にある動きには、1行を出さない', r2.lines === 0, r2);
    }

    // 制度をさがす：無い制度・補助金と、受付を終えた補助金
    {
      const title = 'この制度・補助金は、いまの一覧にありません。';
      const r = await arrive('find/zz-もう無い補助金', 'find');
      check(where, '制度をさがす：無いものを指すと、一覧の上に1行', r.lines === 1 && r.line.startsWith(title) && r.line.includes('受付中の補助金の一覧は、集めるたびに入れかわります。') && !r.line.includes('終わりました'), r);
      check(where, '制度をさがす：行き先は制度をさがすとサイト内をさがす', JSON.stringify(r.ways) === JSON.stringify([['#find', '制度をさがすへ'], ['#search', 'サイト内をさがす']]), r.ways);
      check(where, '制度をさがす：制度の一覧は、いつもどおり下に出る', (await count('#v-find .progs .prog')) > 0, undefined);
      check(where, '制度をさがす：アドレスは書きかえず、1回だけ読み上げる', r.hash === '#find/zz-もう無い補助金' && once(r.said, sayOf(title, '受付中の補助金の一覧は、集めるたびに入れかわります。')), r);
      cases.ran(where, '制度をさがす：受付を終えた補助金は、集めた記録の締切の日を言う', ended, '受付中の補助金が、データに無い', endedC && endedC.from);
      {
        const r2 = await arrive('find/' + encodeURIComponent(ended.id), 'find');
        // 日付は、文と一覧の日の形（「12月16日（水）」：docs/dates.md）
        const endedSaid = `この補助金は、もう一覧に並べていません。受付は${forms.dayText(yesterday, today)}で終わりました。`;
        check(where, '制度をさがす：受付を終えた補助金は、集めた記録の締切の日（きのう）を言う', r2.line.replace(/\s+/g, '').startsWith(endedSaid) && r2.lines === 1, r2.line);
        check(where, '制度をさがす：受付を終えた補助金のカードは出さない', (await page.locator(`#v-find [id="jg-${ended.id}"], #v-find .fd-landed`).count()) === 0, undefined);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-find-ended-${width}-${scheme}.png`) });
      }
    }

    // ウォッチ（案件のファイルは読めている）
    {
      const title = 'この案件は、いまのデータにありません。';
      const r = await arrive('watch/zz-もう無い案件', 'watch');
      check(where, 'ウォッチ：無い案件を指すと、いちばん上に1行（「読み込んでいます」とは言わない）', r.lines === 1 && r.line.startsWith(title) && (await page.locator('#v-watch .wm-wait').count()) === 0, r);
      check(where, 'ウォッチ：行き先はウォッチの一覧と政策の動き', JSON.stringify(r.ways) === JSON.stringify([['#watch', 'ウォッチの一覧へ'], ['#updates', '政策の動きの一覧へ']]), r.ways);
      check(where, 'ウォッチ：アドレスは書きかえず、1回だけ読み上げる', r.hash === '#watch/zz-もう無い案件' && once(r.said, sayOf(title, 'ウォッチの一覧か、政策の動きから、いま動いている案件をさがせます。')), r);
    }

    // お金の流れ：これまでは、黙って #flow/social に書きかえていた
    {
      const title = 'この項目は、お金の流れの図にありません。';
      const r = await arrive('flow/zz-もう無い項目', 'flow');
      await page.waitForSelector('#v-flow svg.fl g.nd');
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      check(where, 'お金の流れ：図に無い項目を指すと、図の上に1行。図は出る', r.lines === 1 && r.line.startsWith(title) && (await count('#v-flow svg.fl g.nd')) > 5, r);
      check(where, 'お金の流れ：アドレスを書きかえない（黙って別の項目に変えない）', (await page.evaluate(() => decodeURIComponent(location.hash))) === '#flow/zz-もう無い項目', await page.evaluate(() => location.hash));
      check(where, 'お金の流れ：1回だけ読み上げる', once(r.said, sayOf(title, '下の図から、えらび直せます。')), r.said);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-flow-${width}-${scheme}.png`) });
    }

    // 知らない画面の名前：ホームを出し、その上に1行
    {
      const title = '「updatez」という画面は、このサイトにありません。';
      const r = await arrive('updatez', 'home');
      check(where, '知らない画面の名前：ホームを出し、その上に1行', r.lines === 1 && r.line.startsWith(title) && r.line.includes('ホームを出しています。'), r);
      check(where, '知らない画面の名前：行き先はサイト内をさがす。アドレスは書きかえない', JSON.stringify(r.ways) === JSON.stringify([['#search', 'サイト内をさがす']]) && r.hash === '#updatez', r);
      check(where, '知らない画面の名前：1回だけ読み上げる', once(r.said, sayOf(title, 'ホームを出しています。')), r.said);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-view-${width}-${scheme}.png`) });
      await page.evaluate(() => (window.location.hash = 'home'));
      await page.waitForFunction(() => !document.querySelector('main .nh-line'), null, { timeout: 4000 }).catch(() => undefined);
      check(where, '知らない画面の名前：ホームへ行くと、1行は消える', (await page.locator('main .nh-line').count()) === 0, undefined);
    }

    // 申請の準備：知らない段階の名前
    {
      // 申請の準備のある制度（データに無ければ、上で作って足した制度）
      const prog = progReal || progC.item;
      cases.ran(where, '申請の準備：知らない段階の名前', prog, '申請の準備ができる制度が、データに無い', progC && progC.from);
      {
        const r = await arrive(`apply/${prog.id}/zzz`, 'apply');
        check(where, '申請の準備：知らない段階の名前は、ふだんの段階を出し、その上に1行', r.lines === 1 && r.line.startsWith('「zzz」という段階は、申請の準備にありません。') && (await count('#v-apply ol.life')) === 1, r);
        // 行き先のリンクは、画面が id を番地の形にしたもの（作った制度の id の「:」は %3A）。もどして比べる
        check(where, '申請の準備：行き先は「対象の確認」から始める。アドレスは書きかえない', r.ways.length === 1 && r.ways[0][1] === '「対象の確認」から始める' && decodeURIComponent(r.ways[0][0]).startsWith(`#apply/${prog.id}`) && r.hash === `#apply/${prog.id}/zzz`, r);
        const r2 = await arrive(`apply/${prog.id}/needs`, 'apply');
        check(where, '申請の準備：知っている段階には、1行を出さない', r2.lines === 0, r2);
      }
    }
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  /* ---------- ウォッチ：いろいろな幅で、はみ出さない・ヘッダーが重ならない ---------- */
  for (const width of [320, 600, 760, 919, 920, 1100, 1125, 1150, 1180, 1240]) {
    for (const scheme of SCHEMES) {
      const where = `ウォッチ/${width}/${scheme}`;
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      const go = async view => {
        await page.evaluate(v => {
          window.location.hash = v;
        }, view);
        await page.waitForSelector(`section.view[data-view="${view}"]`);
        await page.waitForTimeout(100);
      };
      const closeDock = async () => {
        if (await page.locator('#shell.dock-open').count()) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
      };
      const noOverflow = async label => {
        const m = await page.evaluate(() => {
          const win = window.innerWidth;
          const wide = [];
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.right > win + 1 && r.width > 0 && getComputedStyle(el).position !== 'fixed' && !el.closest('.flow-scroll, .tbl-wrap, .dock')) wide.push(`${el.tagName.toLowerCase()}.${typeof el.className === 'string' ? el.className : ''} ${Math.round(r.right)}`);
            if (wide.length > 5) break;
          }
          return { doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win, wide };
        });
        check(where, `横にはみ出さない：${label}`, m.doc <= m.win && m.body <= m.win, m);
      };
      const header = async label => {
        const h = await page.evaluate(() => {
          const shown = el => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
          const nav = document.querySelector('.hdr .nav');
          const act = document.querySelector('.hdr .hdr-act');
          const brand = document.querySelector('.hdr .brand');
          const navShown = shown(nav);
          const left = Math.min(...[...act.children].filter(shown).map(x => x.getBoundingClientRect().left));
          const right = navShown ? Math.max(...[...nav.querySelectorAll('a')].map(a => a.getBoundingClientRect().right)) : brand.getBoundingClientRect().right;
          // ナビとリンクの文字が、ことばの途中で2行に折れていないか（読み上げ用の文字は見ない）。
          // 行は、文字の箱のまん中の高さでくらべる（数字の札は字が小さく、上端だけでは同じ行でもずれる）
          const wrapped = [...nav.querySelectorAll('a'), ...act.children].filter(shown).filter(el => {
            const mids = [];
            const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = tw.nextNode(); n; n = tw.nextNode()) {
              if (n.parentElement.closest('.sr') || !n.textContent.trim()) continue;
              const r = document.createRange();
              r.selectNodeContents(n);
              for (const x of r.getClientRects()) if (x.width > 2) mids.push((x.top + x.bottom) / 2);
            }
            return mids.length > 1 && Math.max(...mids) - Math.min(...mids) > 8;
          }).map(el => el.textContent.trim().slice(0, 10));
          return { navShown, eyeShown: shown(document.querySelector('.hdr a.hdr-link[href="#watch"]')), right: Math.round(right), left: Math.round(left), end: Math.round(act.getBoundingClientRect().right), win: innerWidth, navOver: navShown ? nav.scrollWidth - nav.clientWidth : 0, wrapped };
        });
        check(where, `ヘッダーが重ならない：${label}`, h.right <= h.left && h.end <= h.win, h);
        check(where, `ヘッダーのナビが枠からはみ出さず、ことばの途中で折れない：${label}`, h.navOver <= 0 && h.wrapped.length === 0, h);
        check(where, `ヘッダー：920px からは文字のナビ、それより狭いと目のアイコン：${label}`, width >= 920 ? h.navShown && !h.eyeShown : !h.navShown && h.eyeShown, h);
      };
      await page.goto(BASE + '#watch');
      await page.waitForSelector('section.view[data-view="watch"]');
      await closeDock();
      await noOverflow('watch（はじめて）');
      await header('変化なし');
      // 案件・待ち受け・締切を置き、案件の中身を開く
      const first = page.locator('#v-watch .w-start button[id^="wa-"]').first();
      if (await first.count()) await first.click();
      const ex = page.locator('#w-stand button.w-addc').first();
      if (await ex.count()) await ex.click();
      await go('find');
      await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
      const dl = page.locator('#v-find .prog .prog-act button:has-text("締切をウォッチ")');
      for (let i = 0; i < Math.min(2, await dl.count()); i++) await dl.first().click();
      await noOverflow('find（Jグランツ、締切をウォッチ）');
      await page.click('#v-find .seg button:has-text("すべての制度")');
      // 前回見たのを60日前にして読み込み直す（変化の数が出る）
      await page.evaluate(iso => {
        const w = JSON.parse(localStorage.getItem('yukue.watch'));
        w.seen = iso;
        w.follow = ['social', 'industry'];
        localStorage.setItem('yukue.watch', JSON.stringify(w));
        window.location.hash = 'watch';
      }, new Date(NOW_MS - 60 * 86400000).toISOString());
      await page.reload();
      await page.waitForSelector('section.view[data-view="watch"]');
      await closeDock();
      const opener = page.locator('#v-watch .wm-open').first();
      if (await opener.count()) await opener.click();
      const more = page.locator('#v-watch .ws .w-row-a .mini').first();
      if (await more.count()) await more.click();
      await page.waitForTimeout(150);
      await noOverflow('watch（変化あり、中身を開く）');
      await header('変化あり');
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `watch-filled-${width}-${scheme}.png`), fullPage: true });
      }
      await go('home');
      await noOverflow('home（ウォッチ中の動き）');
      await go('updates');
      const h = page.locator('#v-updates .up .up-h').first();
      await h.click();
      await noOverflow('updates（ウォッチのボタン）');
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /*
   * ---------- ウォッチ：狭い幅の段階の線（6つの段階） ----------
   * 実データのどの案件もウォッチして並べ、320・360・390px で、段階の名前と次の節目の時期が、ことばの途中で折れない。
   * 折れてよいところは、画面の決まり（components/UpdateBits.tsx の phraseParts）からではなく、ここに手で書いた句の切れ目（PHRASES。「国会に｜提出」は
   * よく、「国会に提｜出」「受け｜付け開始」はだめ）。1つの句が列より長いとき（その句を折らずに並べた幅で測る）だけ、句の中で折れてよい。
   * どのときも、行が「、」「。」「）」「」」「ー」などで始まらない。ひらがなも「、」も無い名前（「概算要求」）は、それで1つの句。
   * 句の切れ目を手で書いていない名前（データに新しく出たもの）は、行のはじめの字だけを見て、名前を並べて飛ばす（skip）。
   * どこで折れたかは、1文字ずつの範囲（Range）の矩形で測る。段階の名前・日付・次の節目の時期・未定の札は、隣の列のものと重ならず、
   * くっつかない（横に2px以上あく）。作った案件（6つの段階。未定の点の短い名前が6字・12字と、実データのいちばん長い問いより長い字数。
   * 短い名前の無い点は、問いがそのまま札に出る）でも、札は自分の列の中に収まり、ページも横にずれない。AIが整理した点の「AIが整理」の札は、
   * 札の下に積む形でも、次の札より自分の札の近く。もう1つの作った案件は、送りがなのある名前（「受け付け開始」「申し込み締切」）と、
   * 「、」のある時期（「早ければ、年内にも」）。3つめの作った案件は、国会の議案の審議状況のことば（「衆議院で｜閉会中｜審査」「参議院で｜議決不要」）
   */
  {
    const realMatters = data.matters ? data.matters.items.filter(m => Array.isArray(m.steps) && m.steps.length) : [];
    /** 手で書いた句の切れ目（「｜」）。ひらがなも「、」も無い名前は、句の切れ目のあるもの（「参議院｜議了」）だけを書く（書かなければ、それで1つの句） */
    const PHRASES = Object.fromEntries(
      [
        // 実データの段階の名前と次の節目の時期（いまの段階のことば「参議院で審議中」「政府案を編成中」も：lib/updates.ts の matterStage）
        '編成を｜指示',
        '政府案を｜決定',
        '政府案を｜編成中',
        '参議院で｜審議中',
        '衆議院で｜審議中',
        // 審議が止まった法案のいまの段階のことば（止まったことを記録した出来事の文）
        '衆議院で｜否決',
        '参議院で｜否決',
        // 国会の議案の経過のことばが、そのまま段階の名前になったもの（参議院で否決された法案）。漢字だけの名前だが、院の名前のあとが句の切れ目
        '参議院｜議了',
        '参議院で｜議決不要',
        // 国会が閉じているあいだの審議状況（止まった印ではない）。漢字5字の「閉会中審査」は列に入らないので、「閉会中」のあとも句の切れ目
        '衆議院で｜閉会中｜審査',
        '参議院で｜閉会中｜審査',
        '閉会中｜審査',
        '国会に｜提出',
        '審議会の｜提言',
        '政令を｜決定',
        '日程は｜未公表',
        '例年は｜12月｜下旬',
        // 成立して執行に入った予算の、次の節目（決算）の時期（collector の derive/matters.ts の BUDGET_SETTLEMENT）
        '年度の｜終了後',
        // 作った案件
        '受け付け｜開始',
        '申し込み｜締切',
        '結果の｜お知らせ',
        '交付の｜決定',
        '支払い',
        '早ければ、｜年内にも'
      ].map(s => [s.replace(/｜/g, ''), s.split('｜')])
    );
    const PHRASE_M = 'syn:phrases';
    const phraseLinks = [{ name: '発表', url: 'https://www.example.go.jp/syn' }];
    const phraseMatter = {
      id: PHRASE_M,
      title: '作った案件：送りがなと「、」のある名前',
      type: 'system',
      steps: ['受け付け開始', '申し込み締切', '審査', '結果のお知らせ', '交付の決定', '支払い'],
      cur: 0,
      events: [{ date: today, at: 0, text: '作った案件の受け付け開始', links: phraseLinks }],
      next: { at: 1, when: '早ければ、年内にも', what: '申し込み締切' },
      open: [],
      links: phraseLinks,
      updateIds: [],
      origin: 'curated',
      updatedAt: today
    };
    /** 作った案件：国会の議案の審議状況のことばが段階の名前になったもの（「衆議院で閉会中審査」は、いまの実データに無いこともある） */
    const BILL_M = 'syn:bill-phrases';
    const billLinks = [{ name: '経過', url: 'https://www.example.go.jp/syn' }];
    const billMatter = {
      id: BILL_M,
      title: '作った案件：国会の議案の審議状況の名前',
      type: 'law',
      steps: ['国会審議', '衆議院で閉会中審査', '参議院で閉会中審査', '閉会中審査', '参議院で議決不要', '参議院議了'],
      cur: 0,
      events: [{ date: today, at: 0, text: '作った案件の提出', links: billLinks }],
      open: [],
      links: billLinks,
      updateIds: [],
      origin: 'curated',
      updatedAt: today
    };
    const longestQ = Math.max(0, ...realMatters.flatMap(m => (m.open || []).map(o => [...o.q].length)));
    const NAME_LENS = [6, 12, Math.max(60, longestQ + 12)];
    const longName = n => '作った点の名前がとても長いときに列からはみ出さないかを確かめるための名前です。'.repeat(Math.ceil(n / 30) + 1).slice(0, n);
    const LONG_M = 'syn:long-chips';
    const longLinks = [{ name: '発表', url: 'https://www.example.go.jp/syn' }];
    const longMatter = {
      id: LONG_M,
      title: '作った案件：長い名前の未定の点',
      type: 'system',
      steps: ['編成を指示', '政府案を決定', '国会に提出', '成立', '執行', '決算'],
      cur: 0,
      events: [{ date: today, at: 0, text: '作った案件の編成の指示', links: longLinks }],
      open: [
        // AIが整理した点（短い名前は6字まで）のあとに12字の札。隣どうしの列に、いちばん長い札。その間の列に、AIが整理した点と次の札
        { q: '作った点：AIが整理した6字', s: longName(NAME_LENS[0]), at: 1, basis: 'silent', by: 'ai' },
        { q: '作った点：12字', s: longName(NAME_LENS[1]), at: 1, basis: 'said', by: 'curated' },
        { q: '作った点：いちばん長い名前', s: longName(NAME_LENS[2]), at: 2, basis: 'said', by: 'curated' },
        { q: '作った点：AIが整理した2字', s: '規模', at: 2, basis: 'silent', by: 'ai' },
        { q: '作った点：次の札', s: '日程', at: 2, basis: 'said', by: 'curated' },
        { q: '作った点：隣の列のいちばん長い名前', s: longName(NAME_LENS[2]), at: 3, basis: 'silent', by: 'curated' },
        { q: '作った点：列の終わりのAIが整理した6字', s: longName(NAME_LENS[0]), at: 4, basis: 'silent', by: 'ai' },
        { q: '作った点：終わりの列の12字', s: longName(NAME_LENS[1]), at: 5, basis: 'said', by: 'curated' }
      ],
      links: longLinks,
      updateIds: [],
      origin: 'curated',
      updatedAt: today
    };
    // 政策の動きの開いた中の段階の線を見る、段階のある動き。データに無ければ、閣議の実際の案件を写して、閣議で決めた案件の形
    // （段階のある動き）にしたもの（cases.cjs の decidedKakugi）を、この文脈の動きのファイルに足して答える
    const stagedUpC = cases.reals(data.updates.items.filter(u => !u.noise && u.stage && Array.isArray(u.stage.steps) && u.stage.steps.length)).length ? null : cases.decidedKakugi(data);
    for (const width of [320, 360, 390]) {
      for (const scheme of SCHEMES) {
        const where = `ウォッチの段階の線/${width}/${scheme}`;
        console.log(`\n== ${where} ==`);
        if (!realMatters.length) {
          skip(where, '実データのどの案件も、狭い幅の段階の線で、ことばの途中で折れず、重ならない', '案件のデータ（matters.json）が無い');
          continue;
        }
        const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
        await context.route('**/*', async route => {
          const url = route.request().url();
          if (!url.startsWith(BASE)) return route.abort();
          if (url.endsWith('/data/matters.json')) {
            const res = await route.fetch();
            const j = await res.json();
            j.items = [...j.items, longMatter, phraseMatter, billMatter];
            return route.fulfill({ response: res, json: j });
          }
          if (stagedUpC && url.endsWith('/data/updates/latest.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stagedUpC.files['updates/latest.json']) });
          return route.continue();
        });
        const page = await context.newPage();
        const errors = [];
        page.on('console', m => {
          if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
        });
        page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
        await page.goto(BASE + '#watch');
        await page.waitForSelector('section.view[data-view="watch"]');
        const watched = [...realMatters, longMatter, phraseMatter, billMatter].map(m => ({ id: m.id, cur: m.cur, title: m.title }));
        await page.evaluate(([matters, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters, conds: [], deadlines: [], follow: [], seen })), [watched, new Date(NOW_MS).toISOString()]);
        await page.reload();
        await page.waitForSelector('section.view[data-view="watch"]');
        if (await page.locator('#shell.dock-open').count()) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
        await page.waitForFunction(n => document.querySelectorAll('#v-watch article.wm ol.life').length >= n, watched.length, { timeout: 10000 }).catch(() => undefined);
        await fontsSettled(page);
        const t = await page.evaluate(([longId, phrases, phraseId]) => {
          /** 行のはじめに来てはいけない字 */
          const noStart = c => '、。，．）」』】〕ー・…ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ'.includes(c);
          /** 2つの四角のいちばん近いところの距離（重なっていれば0） */
          const gap = (a, b) => Math.hypot(Math.max(0, b.left - a.right, a.left - b.right), Math.max(0, b.top - a.bottom, a.top - b.bottom));
          /** 文字の行ごとの四角 */
          const textRects = el => {
            const g = document.createRange();
            g.selectNodeContents(el);
            return [...g.getClientRects()].filter(r => r.width > 0.5 && r.height > 0.5);
          };
          /** 句を折らずに並べた幅（同じ列の中に、同じ札の形で、折り返さずに置いて測る） */
          const phraseWidth = (el, li, phrase) => {
            const probe = document.createElement('span');
            probe.className = el.className;
            probe.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;white-space:nowrap';
            probe.textContent = phrase;
            li.appendChild(probe);
            const w = probe.getBoundingClientRect().width;
            probe.remove();
            return w;
          };
          /** 名前の句（手で書いた句の切れ目。ひらがなも「、」も無い名前は、それで1つの句。分からなければ null） */
          const partsOf = text => phrases[text] || (/[\p{sc=Hiragana}、]/u.test(text) ? null : [text]);
          /**
           * 句が入る幅：列の中身の幅を小数のまま測る（clientWidth は整数に丸まる。丸めた数で比べると、列より 1px ほど長くて折れた句を「入るのに折れた」と見誤る。
           * 字の幅は機械ごとに 1〜2px ちがう：CI の機械では「12月下旬」が 320px の列に 1.7px の余りしかなく、手元ではもう少しある。
           * そのため「12月｜下旬」も句の切れ目にしている：UpdateBits.tsx の PHRASE_BREAK）
           */
          const roomOf = li => {
            const cs2 = getComputedStyle(li);
            return li.getBoundingClientRect().width - parseFloat(cs2.paddingLeft) - parseFloat(cs2.paddingRight) - parseFloat(cs2.borderLeftWidth) - parseFloat(cs2.borderRightWidth);
          };
          /**
           * 1文字ずつの矩形から、行ごとの文字と、折れてはいけないところで折れたか（前の字の高さのまん中より下から始まる字が、次の行の始め）。
           * 折れてよいのは、手で書いた句の切れ目（phrases）か、列より長い句の中だけ。どこで折れても、行のはじめに来てはいけない字では始めない。
           * 句の切れ目を手で書いていない名前（ひらがなか「、」のあるもの）は、unknown にして、行のはじめの字だけを見る
           */
          const wrapOf = (el, li) => {
            const cs = [];
            const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = tw.nextNode(); n; n = tw.nextNode())
              for (let i = 0; i < n.length; i++) {
                const r = document.createRange();
                r.setStart(n, i);
                r.setEnd(n, i + 1);
                const x = [...r.getClientRects()].find(y => y.width > 0);
                if (x) cs.push({ c: n.data[i], at: cs.length, top: x.top, mid: (x.top + x.bottom) / 2 });
              }
            const text = cs.map(x => x.c).join('');
            const parts = partsOf(text);
            const room = roomOf(li);
            const lines = [''];
            let bad = false;
            let why = '';
            cs.forEach((x, i) => {
              if (i > 0 && x.top > cs[i - 1].mid) {
                lines.push('');
                if (noStart(x.c)) bad = true;
                else if (parts) {
                  let end = 0;
                  const p = parts.find(q => (end += q.length) > x.at);
                  const start = end - p.length;
                  // 句のはじめなら、句の切れ目。句の中なら、その句が列より長いときだけ（列に、はっきり入る＝0.5px 以上の余りがあるのに折れたら、だめ）
                  if (x.at !== start) {
                    const w = phraseWidth(el, li, p);
                    if (w <= room - 0.5) {
                      bad = true;
                      why = `（句「${p}」${w.toFixed(2)}px／列 ${room.toFixed(2)}px）`;
                    }
                  }
                }
              }
              lines[lines.length - 1] += x.c;
            });
            return { lines, bad, why, unknown: parts ? null : text };
          };
          const cards = [...document.querySelectorAll('#v-watch article.wm')].filter(a => a.querySelector('ol.life'));
          const out = { cards: cards.length, labels: 0, broken: [], unknown: [], seen: [], close: [], chips: 0, outside: [], tagGaps: [], phrases: 0, tight: [], asks: [], doc: document.documentElement.scrollWidth, win: innerWidth };
          for (const a of cards) {
            const id = a.id.replace(/^wm-/, '');
            const marks = [];
            [...a.querySelectorAll('ol.life > li')].forEach((li, col) => {
              for (const el of li.querySelectorAll('.tk-l, .tk-w, .tk-x')) {
                out.labels++;
                const w = wrapOf(el, li);
                if (w.bad) out.broken.push(`${id}：${w.lines.join('｜')}${w.why}`);
                if (w.unknown && !out.unknown.includes(w.unknown)) out.unknown.push(w.unknown);
                if (id === phraseId) out.seen.push(w.lines.join('｜'));
                for (const r of textRects(el)) marks.push({ col, t: el.textContent, r });
                // 実データの名前の、どの句も、列に3px以上の余りを持って入る（字の幅が少し広い機械でも、句の中で折れない）
                const parts = id === longId || id === phraseId ? null : partsOf(el.textContent);
                for (const p of parts || []) {
                  out.phrases++;
                  const pw = phraseWidth(el, li, p);
                  const room = roomOf(li);
                  if (room - pw < 3) out.tight.push(`${id}「${p}」${pw.toFixed(2)}px／列 ${room.toFixed(2)}px`);
                }
              }
              const box = li.getBoundingClientRect();
              for (const el of li.querySelectorAll('.tk-d, .qchip, .up-ai')) {
                const r = el.getBoundingClientRect();
                marks.push({ col, t: el.textContent, r });
                if (el.matches('.tk-d')) continue;
                out.chips++;
                if (r.left < box.left - 0.5 || r.right > box.right + 0.5) out.outside.push(`${id} ${col + 1}列目「${el.textContent.slice(0, 8)}」${Math.round(r.left)}〜${Math.round(r.right)}（列 ${Math.round(box.left)}〜${Math.round(box.right)}）`);
              }
            });
            // 隣の列のものと、同じ高さで横に2px未満（重なる・くっつく）
            for (let i = 0; i < marks.length; i++)
              for (let j = i + 1; j < marks.length; j++) {
                const [p, q] = [marks[i], marks[j]];
                if (p.col === q.col || Math.min(p.r.bottom, q.r.bottom) - Math.max(p.r.top, q.r.top) <= 0) continue;
                const h = Math.max(q.r.left - p.r.right, p.r.left - q.r.right);
                if (h < 2) out.close.push(`${id}「${p.t.slice(0, 6)}」と「${q.t.slice(0, 6)}」の間 ${h.toFixed(1)}px`);
              }
            // 「その後は？」の位置（カードの右上からの距離）
            const ask = [...a.querySelectorAll('.wm-top button')].find(x => x.textContent.includes('その後は'));
            if (ask) {
              const [ra, rb] = [a.getBoundingClientRect(), ask.getBoundingClientRect()];
              out.asks.push({ id, right: Math.round((ra.right - rb.right) * 10) / 10, top: Math.round((rb.top - ra.top) * 10) / 10 });
            }
            if (id !== longId) continue;
            for (const qa of a.querySelectorAll('.tk-q .tk-qa')) {
              const chip = qa.querySelector('.qchip');
              const tag = qa.querySelector('.up-ai');
              const sib = qa.nextElementSibling;
              const next = sib && (sib.matches('.qchip') ? sib : sib.querySelector('.qchip'));
              const at = el => el.getBoundingClientRect();
              out.tagGaps.push({ s: chip.textContent, toTag: Math.round(gap(at(chip), at(tag)) * 10) / 10, toNext: next ? Math.round(gap(at(tag), at(next)) * 10) / 10 : null });
            }
          }
          return out;
        }, [LONG_M, PHRASES, PHRASE_M]);
        const nChips = longMatter.open.length + longMatter.open.filter(o => o.by === 'ai').length;
        check(where, 'ウォッチの段階の線：実データのどの案件も（と作った案件）、ウォッチの一覧に段階の線つきで並ぶ', t.cards === watched.length, t.cards);
        check(
          where,
          'ウォッチの段階の線：段階の名前と次の節目の時期は、手で書いた句の切れ目か、列より長い句の中でだけ折れ、行が「、」「）」「ー」などで始まらない（1文字ずつの矩形で測る）',
          t.labels > 0 && t.broken.length === 0,
          { labels: t.labels, broken: t.broken.slice(0, 8) }
        );
        // 作った案件の、送りがなと「、」のある名前：「受け付け」「申し込み」の中では折れず、「、」で始まる行が無い。どの名前も、この幅で見えている
        const seenLines = t.seen.join('　');
        /** 語の中の、どこか1か所で折れた形（「受｜け付け」「受け｜付け」「受け付｜け」） */
        const insideOf = w => [...w].slice(1).map((_, i) => `${w.slice(0, i + 1)}｜${w.slice(i + 1)}`);
        check(
          where,
          'ウォッチの段階の線：送りがなのある名前（「受け付け開始」「申し込み締切」）は送りがなの中で折れず、「早ければ、年内にも」は「、」で始まる行を作らない',
          t.seen.length === phraseMatter.steps.length + 1 &&
            !['受け付け', '申し込み', 'お知らせ'].flatMap(insideOf).some(x => seenLines.includes(x)) &&
            !t.seen.some(l => l.split('｜').some(x => /^[、。）」ー]/.test(x))) &&
            t.seen.some(l => l.replace(/｜/g, '') === '早ければ、年内にも'),
          t.seen
        );
        if (t.unknown.length) skip(where, 'ウォッチの段階の線：句の切れ目を手で書いていない名前の、句の中で折れていないか（行のはじめの字だけ見た）', `手で書いた句の切れ目が無い：${t.unknown.join('・')}`);
        check(where, 'ウォッチの段階の線：実データの段階の名前と次の節目の時期の、どの句も、列に3px以上の余りを持って入る', t.phrases > 0 && t.tight.length === 0, { phrases: t.phrases, tight: t.tight.slice(0, 8) });
        // 字の幅が広い機械のまね（CI の機械の字は、ここより1〜2px 広い）：段階の名前と次の節目の時期の字の間を、1字ごとに 0.35px 広げても、
        // 実データの名前は、句の中で折れない（句の切れ目でだけ折れる）
        const wide = await page.evaluate(
          ([longId, phrases, phraseId]) => {
            const els = [...document.querySelectorAll('#v-watch article.wm ol.life .tk-l, #v-watch article.wm ol.life .tk-w, #v-watch article.wm ol.life .tk-x')];
            const was = els.map(el => el.style.letterSpacing);
            for (const el of els) el.style.letterSpacing = `${(parseFloat(getComputedStyle(el).letterSpacing) || 0) + 0.35}px`;
            const out = { labels: 0, broken: [] };
            for (const el of els) {
              const id = el.closest('article.wm').id.replace(/^wm-/, '');
              if (id === longId || id === phraseId) continue;
              const cs = [];
              const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
              for (let n = tw.nextNode(); n; n = tw.nextNode())
                for (let i = 0; i < n.length; i++) {
                  const r = document.createRange();
                  r.setStart(n, i);
                  r.setEnd(n, i + 1);
                  const x = [...r.getClientRects()].find(y => y.width > 0);
                  if (x) cs.push({ c: n.data[i], top: x.top, mid: (x.top + x.bottom) / 2 });
                }
              const text = cs.map(x => x.c).join('');
              const parts = phrases[text] || (/[\p{sc=Hiragana}、]/u.test(text) ? null : [text]);
              if (!parts) continue;
              out.labels++;
              let end = 0;
              const starts = new Set(parts.map(p => ((end += p.length), end - p.length)));
              const lines = [''];
              let bad = false;
              cs.forEach((x, i) => {
                if (i > 0 && x.top > cs[i - 1].mid) {
                  lines.push('');
                  if (!starts.has(i)) bad = true;
                }
                lines[lines.length - 1] += x.c;
              });
              if (bad) out.broken.push(`${id}：${lines.join('｜')}`);
            }
            els.forEach((el, i) => (el.style.letterSpacing = was[i]));
            return out;
          },
          [LONG_M, PHRASES, PHRASE_M]
        );
        check(where, 'ウォッチの段階の線：字の幅が広い機械のまね（1字ごとに +0.35px）でも、実データの名前は句の中で折れない', wide.labels > 0 && wide.broken.length === 0, { labels: wide.labels, broken: wide.broken.slice(0, 8) });
        const ask0 = t.asks[0];
        check(
          where,
          'ウォッチ：「その後は？」は、どのカードでも右上の同じ所（ひとつだけ下の行に落ちない）',
          t.asks.length === watched.length && t.asks.every(x => Math.abs(x.right - ask0.right) <= 0.5 && Math.abs(x.top - ask0.top) <= 0.5),
          t.asks.filter(x => !ask0 || Math.abs(x.right - ask0.right) > 0.5 || Math.abs(x.top - ask0.top) > 0.5).slice(0, 5)
        );
        check(where, 'ウォッチの段階の線：段階の名前・日付・次の節目の時期・未定の札が、隣の列のものと重ならず、くっつかない（横に2px以上あく）', t.close.length === 0, t.close.slice(0, 8));
        check(
          where,
          `ウォッチの段階の線：未定の札は、短い名前が${NAME_LENS.join('字・')}字でも、自分の列の中に収まる（「AIが整理」の札も）`,
          t.chips >= nChips && t.outside.length === 0,
          { chips: t.chips, outside: t.outside.slice(0, 8) }
        );
        check(where, 'ウォッチの段階の線：長い名前の札があっても、ページは横にずれない', t.doc <= t.win, { doc: t.doc, win: t.win });
        const followed = t.tagGaps.filter(g => g.toNext !== null);
        check(
          where,
          'ウォッチの段階の線：札を縦に積む形でも、「AIが整理」の札は、次の札より、自分の札（AIが整理した点）の近くにある',
          t.tagGaps.length === 3 && followed.length === 2 && followed.every(g => g.toTag < g.toNext),
          t.tagGaps
        );
        check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.locator(`article[id="wm-${LONG_M}"]`).screenshot({ path: path.join(SHOTS, `watch-track-${width}-${scheme}.png`) });
          await page.locator(`article[id="wm-${PHRASE_M}"]`).screenshot({ path: path.join(SHOTS, `watch-phrases-${width}-${scheme}.png`) });
        }
        /*
         * 政策の動きの開いた中の段階の線（components/UpdateBits.tsx の StageLine。ウォッチの段階の線と同じ形）も、同じ幅で：
         * 段階の並び・いまの段階・ことばのちがう動きを1件ずつ開き、どの句も列に3px以上の余りを持って入り、句の中で折れない（字の色は関係ないので、はじめの色だけ）
         */
        if (scheme === SCHEMES[0]) {
          const groups = new Map();
          for (const u of stagedUpC ? [stagedUpC.item] : data.updates.items) {
            if (u.noise || !u.stage || !Array.isArray(u.stage.steps) || !u.stage.steps.length) continue;
            const k = JSON.stringify([u.stage.steps, u.stage.index, u.stage.label]);
            if (!groups.has(k)) groups.set(k, u);
          }
          const up = { opened: 0, phrases: 0, tight: [], broken: [], unknown: [] };
          for (const u of groups.values()) {
            await page.goto(BASE + '#updates/' + encodeURIComponent(u.id));
            const sel = `[id="up-${u.id}"] .up-life`;
            if (!(await page.waitForSelector(sel, { timeout: 8000 }).then(() => true).catch(() => false))) continue;
            up.opened++;
            await fontsSettled(page);
            const r = await page.evaluate(
              ([sel, phrases]) => {
                const out = { phrases: 0, tight: [], broken: [], unknown: [] };
                const partsOf = text => phrases[text] || (/[\p{sc=Hiragana}、]/u.test(text) ? null : [text]);
                for (const li of document.querySelectorAll(`${sel} > li`)) {
                  const cs2 = getComputedStyle(li);
                  const room = li.getBoundingClientRect().width - parseFloat(cs2.paddingLeft) - parseFloat(cs2.paddingRight) - parseFloat(cs2.borderLeftWidth) - parseFloat(cs2.borderRightWidth);
                  for (const el of li.querySelectorAll('.tk-l')) {
                    const text = el.textContent;
                    const parts = partsOf(text);
                    if (!parts) {
                      out.unknown.push(text);
                      continue;
                    }
                    for (const p of parts) {
                      out.phrases++;
                      const probe = document.createElement('span');
                      probe.className = el.className;
                      probe.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;white-space:nowrap';
                      probe.textContent = p;
                      li.appendChild(probe);
                      const w = probe.getBoundingClientRect().width;
                      probe.remove();
                      if (room - w < 3) out.tight.push(`「${p}」${w.toFixed(2)}px／列 ${room.toFixed(2)}px`);
                    }
                    // 句のはじめ以外で始まる行があれば、句の中で折れた（1文字ずつの矩形で測る）
                    let end = 0;
                    const starts = new Set(parts.map(p => ((end += p.length), end - p.length)));
                    const cs = [];
                    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                    for (let n = tw.nextNode(); n; n = tw.nextNode())
                      for (let i = 0; i < n.length; i++) {
                        const g = document.createRange();
                        g.setStart(n, i);
                        g.setEnd(n, i + 1);
                        const x = [...g.getClientRects()].find(y => y.width > 0);
                        if (x) cs.push({ top: x.top, mid: (x.top + x.bottom) / 2 });
                      }
                    if (cs.some((x, i) => i > 0 && x.top > cs[i - 1].mid && !starts.has(i))) out.broken.push(text);
                  }
                }
                return out;
              },
              [sel, PHRASES]
            );
            up.phrases += r.phrases;
            up.tight.push(...r.tight.map(x => `${u.id}${x}`));
            up.broken.push(...r.broken.map(x => `${u.id}：${x}`));
            for (const x of r.unknown) if (!up.unknown.includes(x)) up.unknown.push(x);
          }
          cases.ran(where, '政策の動きの開いた中の段階の線：どの句も列に3px以上の余りを持って入る', stagedUpC ? stagedUpC.item : { id: `段階のある動き ${groups.size}組` }, '段階のある動きが、データに無い', stagedUpC && stagedUpC.from);
          if (!groups.size) check(where, '政策の動きの開いた中の段階の線（作った場合）：データから、作るもとの動きが見つかる', false, undefined);
          else {
            check(where, `政策の動きの開いた中の段階の線：段階の並びとことばのちがう動き（${groups.size}件）が、どれも開いて段階の線を出す`, up.opened === groups.size, up.opened);
            check(where, '政策の動きの開いた中の段階の線：どの句も、列に3px以上の余りを持って入り、句の中で折れない', up.phrases > 0 && up.tight.length === 0 && up.broken.length === 0, { phrases: up.phrases, tight: up.tight.slice(0, 8), broken: up.broken.slice(0, 8) });
            if (up.unknown.length) skip(where, '政策の動きの開いた中の段階の線：句の切れ目を手で書いていない名前', `手で書いた句の切れ目が無い：${up.unknown.join('・')}`);
          }
        }
        await context.close();
      }
    }
  }

  /*
   * ---------- 段階・公募の状態・AIの札：どの画面も同じ形とことば（実データ） ----------
   * 段階の読み方（docs/derive.md の「段階の読み方」・lib/updates.ts の matterStage）：案件の cur は、着いた段階のうち、いちばん先のもの。
   * cur より先の段階に置かれた出来事は、その段階へ進めているところ（まだ着いていない）。ここでは、その読み方をデータから組み直し（stageOf）、画面と比べる。
   *   ・実データのどの案件も（1440px ライト・390px ダーク）、ウォッチの段階の線が、段階の数・着いた段階（塗り）・いまの段階（aria-current）・
   *     進めている段階の形（半分の塗りの点と点線：.now.go）・いまの段階のことばで、データとそろう。段階の下の日付は、その段階に進んだ日だけで、
   *     その上の名前も読み上げの名前も、段階そのものの名前（「「国会審議」の段階に進んだ日」）。いまの段階のことばが段階の名前とちがい、進んだ日があるときは、
   *     ことばを進んだ日の下に分けて出す（.tk-w。読み上げの前置きは「いまは」、審議が止まった案件は「この段階で」）。いま立っている段階の、いちばん新しい動きの日は「最新」と書き添える
   *   ・衆議院から参議院へ進んだ法案：「参議院で審議中」の上に、提出の日（国会審議に進んだ日）を置かない
   *   ・審議が止まった法案（否決・審議未了・本院議了など：docs/derive.md）：#watch/<id> で（320px・1440px、ライト・ダーク）、次の節目の欄の代わりに
   *     「審議の状況」の欄で記録だけを形で出す（「11月6日」「本院議了」「衆議院で否決。この先の段階の記録はありません」。要約の文はくり返さず、
   *     次の段階の名前も、次の節目の印も出さない）、段階のことばは止まったことを記録した出来事（「衆議院で否決」）で、その先の段階を進めているところとしても、
   *     これから進む道としても描かない（.stp：線でつながず、点は着いていない段階と同じ、ふつうの輪）。ウォッチに足す候補にも、ホームの「次は…」にも出さない
   *   ・審議が止まった法案の動き：#updates/<id> で（320px・1440px、ライト・ダーク）、開いた中の段階の線と行の段階の点も、ウォッチの案件の段階の線と
   *     同じ止まった形（.stp と同じ読み上げ）。動いている法案の動きの線と点は、これまでどおり
   *   ・議員が提出した法案（衆法・参法）：段階の線に「閣議決定」が無く、はじめの段階は「国会審議」
   *   ・進んだ日の読み上げの全文（進んだ日のいちばん多い案件）：「「国会に提出」の段階に進んだ日（6月3日（水））の内容を見る」
   *   ・進めている段階のある案件（令和9年度予算など）：ウォッチの段階の線・ウォッチに足す候補の札・さがすの行・政策の動きの行と開いた中の段階の線・
   *     かんたん応答の答えで、同じことばと形（政策の動きの行も、着いた段階の先は進めているところの点）
   *   ・段階の無い発表（#watch/mof:68fcbcfd2d73）：段階の線も「次の節目」も出さず、発表であることと、その日の1行。政策の動きの行にも段階の印を出さない
   *   ・行の大きさの段階の印：段階の数だけの点（いまの段階は、段階の線と同じ形の点）と、いまの段階のことば。ことばの札は、公募の状態の札と同じ形
   *   ・「その後は？」は、どのカードでも右上の同じ所（1440px。320〜390px は、ウォッチの段階の線のところで）
   *   ・AIの札：分類の札（.tag）と形がちがう（点線のふちの丸い札と星の印）
   */
  {
    const upById = new Map(data.updates.items.map(u => [u.id, u]));
    const CALL_NAME = { 公募中: '公募', 公募: '公募', 意見募集: '意見募集' };
    const stepName = s => CALL_NAME[s] || s;
    const byDate = (a, b) => (a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.idx - b.idx);
    /** 案件のいまの段階を、データから組み直す（画面の決まりの写しではなく、docs/derive.md の読み方どおりに） */
    const stageOf = m => {
      const n = m.steps.length;
      const reached = Math.min(n - 1, Math.max(0, Math.round(Number.isFinite(m.cur) ? m.cur : 0)));
      const evs = m.events.map((e, idx) => ({ e, idx })).filter(({ e }) => Number.isInteger(e.at));
      // 審議が止まった案件は、先の段階へ進めているところとしては読まない
      const stop = stopOf(m);
      const ahead = stop ? [] : evs.filter(({ e }) => e.at > reached && e.at < n).map(({ e }) => e.at);
      const toward = ahead.length ? Math.max(...ahead) : null;
      const at = toward ?? reached;
      // いまの段階のことば：立っている段階と同じ名前の段階にある、案件の動きのうち、いちばん新しいものの段階の呼び名
      // （段階は名前で引く。議員が提出した法案のように、案件の段階の並びが、動きの段階の並びとちがっても）。無ければ段階の名前（進めているところなら「…に向けて進行中」）
      const own = [m.id, ...(m.updateIds || [])]
        .map(id => upById.get(id))
        .filter(u => u && u.stage && u.stage.steps[u.stage.index] === m.steps[at])
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
      const step = stepName(m.steps[at]);
      // 止まった段階のことばは、止まったことを記録した出来事の文（「衆議院で否決」）
      const stopEvent = stop && stop.idx != null ? m.events[stop.idx] : null;
      const label = stopEvent && stopEvent.at === at ? stopEvent.text : own ? stepName((own.stage.label || '').trim() || step) : step;
      const word = toward != null && label === step ? `${step}に向けて進行中` : label;
      // 段階に進んだ日は、その段階に進んだことの記録のうち、いちばん古いものの日。閣議で公布を決めたこと（収集システムが成立の段階に置く）は、
      // 成立した日の記録ではないので数えない（いちばん新しい動きには数える。lib/updates.ts の marksStep）
      const marksStep = ({ e }) => e.text !== '閣議で公布を決定';
      const reachedOn = m.steps.map((_, i) => {
        const first = i <= reached ? evs.filter(x => x.e.at === i && marksStep(x)).sort(byDate)[0] : null;
        return first ? first.e.date : null;
      });
      const firstAt = evs.filter(x => x.e.at === at && marksStep(x)).sort(byDate)[0];
      const last = evs.filter(({ e }) => e.at === at).sort((a, b) => -byDate(a, b))[0];
      const latest = last && !(at <= reached && firstAt && (last.idx === firstAt.idx || last.e.date === firstAt.e.date)) ? last.e.date : null;
      // 進んだ日の上の名前は、段階そのものの名前。ことばがそれとちがい、立っている段階に進んだ日があれば、ことばは分けて出す
      const apart = !!reachedOn[at] && word !== step;
      // 段階ごとの記録の有無（その段階に置いた出来事があるか）。いまの段階より前で記録の無い段階は、済みの形にせず「記録なし」の形（components/UpdateBits.tsx の stepForm）
      const recorded = m.steps.map((_, i) => evs.some(({ e }) => e.at === i));
      // いまの段階の日付が記録に無い（記録に出来事があるのに、立っている段階に進んだことの記録が無い。成立させた議決の日が記録に無い法案）
      const undated = m.events.length > 0 && !evs.some(x => x.e.at === at && marksStep(x));
      return { n, reached, toward, at, word, step, apart, steps: m.steps.map(stepName), reachedOn, latest, stopped: !!stop, stopLabel: stop ? stop.label : null, recorded, undated };
    };
    const staged = data.matters ? data.matters.items.filter(m => Array.isArray(m.steps) && m.steps.length) : [];
    const want = staged.map(m => ({ id: m.id, title: m.title, ...stageOf(m) }));
    /** 進めている段階のある案件（令和9年度予算があれば、それ） */
    const going = want.find(w => w.id === 'm:r9-budget' && w.toward != null) || want.find(w => w.toward != null);
    // 進めている段階の案件の、ウォッチの段階の線・かんたん応答・さがすの行・政策の動きの行は、データに無ければ、動いている実際の案件を写し、
    // 次の段階に出来事とその段階の動きを1つずつ足して作り（cases.cjs の goingCase）、それだけをウォッチした、作った場合の文脈で見る
    const goingC = cases.real(going) ? null : cases.goingCase(data, today);
    if (goingC) upById.set(goingC.update.id, goingC.update);
    const goingW = cases.real(going) || (goingC && { id: goingC.item.id, title: goingC.item.title, ...stageOf(goingC.item) });
    // 段階の無い発表（ウォッチの画面・政策の動きの行）。この動きが一覧から外れたか段階があれば、段階の無い制度の発表を写して作り
    // （cases.cjs の bareSystem）、作った場合の文脈で見る
    const BARE0 = 'mof:68fcbcfd2d73';
    const bareReal = cases.real(upById.get(BARE0));
    const bareC = bareReal && !bareReal.stage ? null : cases.bareSystem(data);
    const bare = bareC ? bareC.item : bareReal;
    const BARE = bare ? bare.id : BARE0;
    /** いまの段階より前の段階か（着いた段階より前と、進めている段階があるときの着いた段階） */
    const before = (w, i) => i < w.reached || (w.toward != null && i === w.reached);
    /** 行の大きさの段階の印の、点の形（on：記録のある前の段階／nr：記録の無い前の段階（class は unrec）／cur：いまの段階／go：進めている段階／''：まだ） */
    const dotsOf = w => Array.from({ length: w.n }, (_, i) => (before(w, i) ? (w.recorded[i] ? 'on' : 'nr') : i === w.at ? (w.toward != null ? 'go' : 'cur') : ''));
    for (const [width, scheme] of [
      [1440, 'light'],
      [390, 'dark']
    ]) {
      const where = `段階と札の形/${width}/${scheme}`;
      console.log(`\n== ${where} ==`);
      if (!want.length) {
        skip(where, '実データのどの案件も、段階の線がデータの読み方とそろう', '案件のデータ（matters.json）が無い');
        continue;
      }
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      // 作った場合で確かめるあいだは、そのページになる（useCase）
      let page = await context.newPage();
      const mainPage = page;
      const errors = [];
      const listen = p => {
        p.on('console', m => {
          if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
        });
        p.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      };
      listen(page);
      /**
       * 作った場合（scripts/lib/cases.cjs）：作った案件を入れたファイル（files）を答える、この幅・色の新しい文脈で、作った案件 watch を
       * ウォッチした（watch が無ければ、何もウォッチしていない）ウォッチの画面を開き、確かめのあいだ page をそのページにする。返す関数でもどす
       */
      const useCase = async (files, watch) => {
        const c = await cases.open(browser, BASE, { files, options: { viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' } });
        listen(c.page);
        if (watch)
          await c.context.addInitScript(([matters, seen]) => {
            if (!localStorage.getItem('yukue.watch')) localStorage.setItem('yukue.watch', JSON.stringify({ matters, conds: [], deadlines: [], follow: [], seen }));
          }, [watch.map(m => ({ id: m.id, cur: m.cur, title: m.title })), new Date(NOW_MS).toISOString()]);
        await c.page.goto(BASE + '#watch');
        await c.page.waitForSelector('section.view[data-view="watch"]');
        page = c.page;
        await closeDock();
        if (watch) {
          await page.waitForSelector(`article[id="wm-${watch[0].id}"] ol.life`, { timeout: 15000 }).catch(() => undefined);
          await fontsSettled(page);
        }
        return async () => {
          await c.context.close();
          page = mainPage;
        };
      };
      const closeDock = async () => {
        if (await page.locator('#shell.dock-open').count()) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
      };
      /** 行の大きさの段階の印（.sg）の、ことばと点の形 */
      const markOf = sel =>
        page.locator(sel).evaluateAll(ss =>
          ss.map(s => ({
            word: (s.querySelector('.sg-w, .up-st') || {}).textContent || '',
            call: !!s.querySelector('.up-st'),
            dots: [...s.querySelectorAll('.sg-d i')].map(i => (i.classList.contains('on') ? 'on' : i.classList.contains('unrec') ? 'nr' : i.classList.contains('go') ? 'go' : i.classList.contains('cur') ? 'cur' : '')),
            sr: (s.querySelector('.sg-d .sr') || {}).textContent || ''
          }))
        );

      // ウォッチに足す候補の札（まだ何もウォッチしていないとき）：進めている段階のある案件は、そのことばと点
      await page.goto(BASE + '#watch');
      await page.waitForSelector('section.view[data-view="watch"]');
      await closeDock();
      // 候補（top の付いた案件のはじめの6つ）に並んでいなければ、その案件を写して候補のいちばん前に置いた、作った場合の文脈で見る。
      // 進めている段階のある案件がデータに無ければ、動いている案件を写し、次の段階に出来事を1つ足して作る
      {
        const onChip = cases.real(going && (await page.locator(`button[id="wa-${going.id}"]`).count()) ? going : null);
        const c = onChip ? null : cases.candidateMatter(data, going ? staged.find(x => x.id === going.id) : cases.goingMatter(data, today));
        const w = onChip || (c && { id: c.item.id, title: c.item.title, ...stageOf(c.item) });
        cases.ran(where, 'ウォッチに足す候補の札の、進めている段階', w, going ? `「${going.title}」が候補に並んでいない` : '実データに、着いた段階より先に出来事のある案件が無い', c && c.from);
        const back = c ? await useCase(c.files) : null;
        const [mk] = await markOf(`button[id="wa-${w.id}"] .sg`);
        check(where, `ウォッチに足す候補の札：「${w.title}」は、いまの段階のことば（${w.word}）と、進めている段階の点`, w.toward != null && !!mk && mk.word === w.word && mk.dots.join() === dotsOf(w).join(), mk);
        if (back) await back();
      }

      // 実データのどの案件もウォッチして、段階の線をデータの読み方と比べる
      await page.evaluate(([matters, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters, conds: [], deadlines: [], follow: [], seen })), [
        staged.map(m => ({ id: m.id, cur: m.cur, title: m.title })),
        new Date(NOW_MS).toISOString()
      ]);
      await page.reload();
      await page.waitForSelector('section.view[data-view="watch"]');
      await closeDock();
      await page.waitForFunction(n => document.querySelectorAll('#v-watch article.wm ol.life').length >= n, want.length, { timeout: 15000 }).catch(() => undefined);
      await fontsSettled(page);
      const t = await page.evaluate(want => {
        const out = { cards: 0, bad: [], asks: [] };
        /** 読み上げだけの文（.sr）を除いた文字 */
        const textOf = el => {
          const c = el.cloneNode(true);
          for (const s of c.querySelectorAll('.sr')) s.remove();
          return c.textContent;
        };
        for (const w of want) {
          const a = document.getElementById('wm-' + w.id);
          if (!a) {
            out.bad.push(`${w.id}：カードが無い`);
            continue;
          }
          out.cards++;
          const lis = [...a.querySelectorAll('ol.life > li')];
          if (lis.length !== w.n) {
            out.bad.push(`${w.id}：段階の数 ${lis.length}（${w.n}のはず）`);
            continue;
          }
          lis.forEach((li, i) => {
            const at = `${w.id} ${i + 1}段階め`;
            // いまの段階より前の段階は、記録（その段階に置いた出来事）があれば塗り（done）、無ければ記録なしの形（unrec）と「記録なし」のことば
            const done = li.classList.contains('done');
            const nr = li.classList.contains('unrec');
            const prior = i < w.reached || (w.toward != null && i === w.reached);
            if (done !== (prior && w.recorded[i])) out.bad.push(`${at}：着いた段階の塗り ${done}`);
            if (nr !== (prior && !w.recorded[i])) out.bad.push(`${at}：記録の無い段階の形 ${nr}`);
            // 段階の下の、記録が無いことのことば：記録の無い前の段階は「記録なし」、日付の記録が無いいまの段階は「日付は未記録」（政策の動きの行の段階の印と同じことば）
            const marks = [...li.querySelectorAll(':scope > .tk-unrec')].map(x => x.textContent);
            const wantMarks = [...(nr ? ['記録なし'] : []), ...(i === w.at && w.undated ? ['日付は未記録'] : [])];
            if (marks.join() !== wantMarks.join()) out.bad.push(`${at}：記録が無いことのことば「${marks.join('・') || 'なし'}」（「${wantMarks.join('・') || 'なし'}」のはず）`);
            if ((li.getAttribute('aria-current') === 'step') !== (i === w.at)) out.bad.push(`${at}：いまの段階の印`);
            const go = li.classList.contains('go');
            if (go !== (i === w.at && w.toward != null)) out.bad.push(`${at}：進めている段階の形 ${go}`);
            if (go) {
              // 進めている段階：点は半分の塗り、そこまでの線は点線（着いた段階の、塗りの点と実線とちがう）
              const dot = getComputedStyle(li, '::after').backgroundImage;
              const line = getComputedStyle(li, '::before').backgroundImage;
              if (!/linear-gradient/.test(dot) || !/repeating-linear-gradient/.test(line)) out.bad.push(`${at}：進めている段階の点と線（${dot}／${line}）`);
              if (!/進めているところ/.test((li.querySelector(':scope > .sr') || {}).textContent || '')) out.bad.push(`${at}：読み上げで、進めているところと言わない`);
            }
            // 段階の名前の欄：いまの段階は、いまの段階のことば（分けて出すときは、段階そのものの名前で、ことばは .tk-w）。ほかの段階は、段階の名前
            const label = textOf(li.querySelector('.tk-l'));
            const sep = li.querySelector('.tk-w');
            const wantLabel = i === w.at && !w.apart ? w.word : w.steps[i];
            if (label !== wantLabel) out.bad.push(`${at}：段階の名前の欄「${label}」（「${wantLabel}」のはず）`);
            if (i === w.at && w.apart) {
              const plainB = li.querySelector('.tk-b:not(.tk-new)');
              const newB = li.querySelector('.tk-new');
              // いまの段階のことばは、進んだ日の下に分けて（区切りの線の下に）出し、「最新」の日はそのあと
              const below = !!sep && !!plainB && sep.getBoundingClientRect().top >= plainB.getBoundingClientRect().bottom - 0.5 && !!(plainB.compareDocumentPosition(sep) & Node.DOCUMENT_POSITION_FOLLOWING);
              const beforeNew = !newB || (!!sep && !!(sep.compareDocumentPosition(newB) & Node.DOCUMENT_POSITION_FOLLOWING));
              const rule = sep ? getComputedStyle(sep).borderTopStyle : '';
              if (!sep || textOf(sep) !== w.word || !below || !beforeNew || rule === 'none') out.bad.push(`${at}：いまの段階のことば「${sep ? textOf(sep) : 'なし'}」が、進んだ日の下に分けて出ていない（「${w.word}」のはず。下 ${below}・最新の前 ${beforeNew}・線 ${rule}）`);
              // 読み上げの前置き：動いている案件は「いまは」、審議が止まった案件は、止まったことを記録した出来事なので「この段階で」
              const lead = sep && sep.previousElementSibling && sep.previousElementSibling.matches('.sr') ? sep.previousElementSibling.textContent : null;
              const wantLead = w.stopped ? 'この段階で' : 'いまは';
              if (lead !== wantLead) out.bad.push(`${at}：分けて出すことばの読み上げの前置き「${lead}」（「${wantLead}」のはず）`);
            } else if (sep) out.bad.push(`${at}：分けて出すことばが、ここにある「${textOf(sep)}」`);
            // 段階の下の日付は、その段階に進んだ日だけ。読み上げの名前は、段階そのものの名前で言う。いちばん新しい動きの日は「最新」と書き添える
            const reached = [...li.querySelectorAll('.tk-b:not(.tk-new) time')].map(x => x.getAttribute('datetime'));
            const wantR = w.reachedOn[i] ? [w.reachedOn[i]] : [];
            if (reached.join() !== wantR.join()) out.bad.push(`${at}：着いた日 ${reached.join() || 'なし'}（${wantR.join() || 'なし'}のはず）`);
            for (const b of li.querySelectorAll('.tk-b:not(.tk-new)')) {
              const name = b.getAttribute('aria-label') || '';
              if (!name.startsWith(`「${w.steps[i]}」の段階に進んだ日（`)) out.bad.push(`${at}：進んだ日の読み上げ「${name}」（「「${w.steps[i]}」の段階に進んだ日（…」のはず）`);
            }
            const latest = [...li.querySelectorAll('.tk-new')].map(b => ({ d: b.querySelector('time').getAttribute('datetime'), lt: (b.querySelector('.tk-lt') || {}).textContent || '' }));
            const wantL = i === w.at && w.latest ? [w.latest] : [];
            if (latest.map(x => x.d).join() !== wantL.join() || latest.some(x => x.lt !== '最新')) out.bad.push(`${at}：最新の動きの日 ${JSON.stringify(latest)}（${wantL.join() || 'なし'}のはず）`);
          });
        }
        // 「その後は？」の位置（カードの右上からの距離）。どのカードでも同じ所
        for (const a of document.querySelectorAll('#v-watch article.wm')) {
          const b = [...a.querySelectorAll('.wm-top button')].find(x => x.textContent.includes('その後は'));
          if (!b) continue;
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          out.asks.push({ id: a.id, right: Math.round((ra.right - rb.right) * 10) / 10, top: Math.round((rb.top - ra.top) * 10) / 10 });
        }
        return out;
      }, want);
      check(where, `実データのどの案件も（${want.length}件）、ウォッチの一覧に段階の線つきで並ぶ`, t.cards === want.length, t.cards);
      check(
        where,
        `段階の線がデータの読み方とそろう：着いた段階は塗り、進めている段階は半分の塗りと点線、いまの段階のことば、段階の下は着いた日だけ、いちばん新しい動きには「最新」、日付の記録が無いいまの段階には「日付は未記録」（${want.filter(w => w.undated).length}件）`,
        t.bad.length === 0,
        t.bad.slice(0, 10)
      );
      // 衆議院から参議院へ進んだ法案（実データ：いまの段階のことばが「参議院で…」で、立っている段階の出来事に、衆議院での議決のあと参議院のことがあるもの）。
      // 「参議院で審議中」の上に、国会審議に進んだ日（衆議院への提出の日）を置かない：進んだ日の上は「国会審議」、ことばは進んだ日の下に分け、最新の日はそのあと
      const isMoved = (w, m) => {
        if (!w.apart || !/^参議院/.test(w.word)) return false;
        const evs = m.events.filter(e => e.at === w.at);
        const shu = evs.findIndex(e => /^衆議院で/.test(e.text));
        return shu >= 0 && evs.slice(shu + 1).some(e => /参議院/.test(e.text));
      };
      // データに無ければ、衆議院で議決した審議中の法案を写し、参議院の委員会への付託を1つ足して作り、それだけをウォッチした、作った場合の文脈で見る
      const movedReal = cases.real(want.find(w => isMoved(w, staged.find(x => x.id === w.id))));
      const movedC = movedReal ? null : cases.houseToCouncillors(data, today, m => isMoved(stageOf(m), m));
      const moved = movedReal || (movedC && { id: movedC.item.id, title: movedC.item.title, ...stageOf(movedC.item) });
      if (moved) cases.ran(where, '衆議院から参議院へ進んだ法案の段階の線', moved, '実データに、衆議院での議決のあと参議院の出来事がある、審議中の法案が無い', movedC && movedC.from);
      else check(where, '衆議院から参議院へ進んだ法案の段階の線（作った場合）：データから、作るもとの法案が見つかる', false, '衆議院で議決し、いまの段階のことばが「参議院…」の、審議中の法案が無い');
      const movedBack = movedC ? await useCase(movedC.files, [movedC.item]) : null;
      if (moved) {
        const g = await page.locator(`article[id="wm-${moved.id}"] ol.life > li`).nth(moved.at).evaluate(li => {
          const textOf = el => {
            if (!el) return null;
            const c = el.cloneNode(true);
            for (const s of c.querySelectorAll('.sr')) s.remove();
            return c.textContent;
          };
          const b = li.querySelector('.tk-b:not(.tk-new)');
          const w = li.querySelector('.tk-w');
          const n = li.querySelector('.tk-new time');
          return {
            label: textOf(li.querySelector('.tk-l')),
            date: b && b.querySelector('time').getAttribute('datetime'),
            name: b && b.getAttribute('aria-label'),
            word: textOf(w),
            below: !!(b && w) && w.getBoundingClientRect().top >= b.getBoundingClientRect().bottom - 0.5,
            latest: n && n.getAttribute('datetime')
          };
        });
        check(
          where,
          `衆議院から参議院へ進んだ法案（${moved.title}）：「${moved.word}」の上に提出の日を置かず、「${moved.step}」と、その段階に進んだ日の下に分けて出す。最新の動きの日はそのあと`,
          g.label === moved.step && g.date === moved.reachedOn[moved.at] && (g.name || '').startsWith(`「${moved.step}」の段階に進んだ日（`) && g.word === moved.word && g.below && g.latest === moved.latest,
          { id: moved.id, ...g }
        );
      }
      if (movedBack) await movedBack();
      const ask0 = t.asks[0];
      check(where, '「その後は？」は、どのカードでも右上の同じ所', t.asks.length >= want.length && t.asks.every(x => Math.abs(x.right - ask0.right) <= 0.5 && Math.abs(x.top - ask0.top) <= 0.5), t.asks.filter(x => !ask0 || x.right !== ask0.right || x.top !== ask0.top).slice(0, 5));

      cases.ran(where, '進めている段階の案件の段階の線・かんたん応答・さがすの行・政策の動きの行', goingW, '実データに、着いた段階より先に出来事のある案件が無い', goingC && goingC.from);
      if (!goingW) check(where, '進めている段階の案件（作った場合）：データから、作るもとの案件と動きが見つかる', false, undefined);
      const goingBack = goingC ? await useCase(goingC.files, [goingC.item]) : null;
      // この中の going は、実データの案件か、作った案件（goingW）
      {
      const going = goingW;
      if (going) {
        // 進めている段階の案件：その段階の下に着いた日は無く、「最新」の日だけ。かんたん応答の答えも同じことば
        const card = `article[id="wm-${going.id}"]`;
        const g = await page.locator(`${card} ol.life > li`).nth(going.at).evaluate(li => ({ cls: li.className, plain: li.querySelectorAll('.tk-b:not(.tk-new)').length, latest: li.querySelectorAll('.tk-new').length }));
        check(where, `「${going.title}」：「${going.word}」の段階は進めているところの形で、その下に着いた日の日付を出さない`, g.cls === 'now go' && g.plain === 0, g);
        const before = await page.locator('.dock .msg.ai').count();
        await page.locator(`${card} .wm-top button:has-text("その後は")`).click();
        await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k, before, { timeout: 15000 });
        await page.waitForSelector('.dock .msgs[aria-busy="false"]', { timeout: 15000 });
        const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
        check(where, `かんたん応答：「${going.title}」のその後は、段階の線と同じことば（いま「${going.word}」の段階）`, ans.includes(`いま「${going.word}」の段階です。`), ans.split('\n')[0]);
        await closeDock();

        // さがすの行：案件の行も、その案件の動きの行も、同じことばと、進めている段階の点
        await page.goto(BASE + '#search/' + encodeURIComponent(going.title));
        await page.waitForSelector('section.view[data-view="search"]');
        await closeDock();
        await page.waitForSelector('#v-search a.sx-row', { timeout: 15000 });
        const rows = await page.locator('#v-search a.sx-row').evaluateAll(as => as.map(a => ({ href: decodeURIComponent(a.getAttribute('href') || ''), t: (a.querySelector('.sx-t') || {}).textContent || '' })));
        const mRow = rows.findIndex(r => r.href === `#watch/${going.id}`);
        if (mRow >= 0) {
          const [mk] = await markOf(`#v-search a.sx-row >> nth=${mRow} >> .sg`);
          check(where, `さがすの行：「${going.title}」の案件の行は、段階の線と同じことばと点`, !!mk && mk.word === going.word && mk.dots.join() === dotsOf(going).join() && /進めている/.test(mk.sr), mk);
        } else check(where, `さがすの行：「${going.title}」でさがすと、案件の行が出る`, false, rows.slice(0, 5));
        // 案件と同じ段階にある、案件の動き（政策の動きの行・開いた中の段階の線も、同じことばと形）
        const m = staged.find(x => x.id === going.id) || goingC.item;
        const ups = [m.id, ...(m.updateIds || [])].map(id => upById.get(id)).filter(u => u && !u.noise && u.stage && u.stage.index === going.at && u.stage.steps.join() === m.steps.join());
        const top = ups.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
        if (top) {
          const uRow = rows.findIndex(r => r.href === `#updates/${top.id}`);
          if (uRow >= 0) {
            const [mk] = await markOf(`#v-search a.sx-row >> nth=${uRow} >> .sg`);
            check(where, 'さがすの行：案件のいちばん新しい動きの行も、段階の線と同じことばと点', !!mk && mk.word === going.word && mk.dots.join() === dotsOf(going).join(), mk);
          } else skip(where, 'さがすの行：案件のいちばん新しい動きの行も、段階の線と同じことばと点', `「${going.title}」でさがした結果に、${top.id} の行が無い`);
          await page.goto(BASE + '#updates/' + encodeURIComponent(top.id));
          await page.waitForSelector(`[id="up-${top.id}"] .up-body`, { timeout: 15000 });
          await closeDock();
          const [mk] = await markOf(`[id="up-${top.id}"] .up-stage .sg`);
          check(where, '政策の動きの行：案件のいちばん新しい動きは、段階の線と同じことばと点', !!mk && mk.word === going.word && mk.dots.join() === dotsOf(going).join(), mk);
          const line = await page.locator(`[id="up-${top.id}"] .up-life > li`).evaluateAll(ls =>
            ls.map(li => {
              const l = li.querySelector('.tk-l').cloneNode(true);
              for (const s of l.querySelectorAll('.sr')) s.remove();
              return { cls: li.className, cur: li.getAttribute('aria-current') === 'step', t: l.textContent };
            })
          );
          check(
            where,
            '政策の動きの開いた中の段階の線：着いた段階は塗り、進めている段階は半分の塗りの形で、行の印と同じことば',
            line.length === going.n && line.every((l, i) => l.cls === ({ on: 'done', nr: 'unrec', go: 'now go', cur: 'now', '': '' })[dotsOf(going)[i]] && l.cur === (i === going.at)) && line[going.at].t === going.word,
            line
          );
        } else check(where, `政策の動きの行：「${going.title}」の、進めている段階の動きが、政策の動きにある`, false, ups.map(u => u.id));
      }
      }
      if (goingBack) await goingBack();

      // 段階の無い発表：ウォッチの画面に段階の線も「次の節目」も出さず、発表であることと、その日の1行。政策の動きの行にも段階の印を出さない
      cases.ran(where, '段階の無い発表のウォッチの画面', bare, `${BARE0} が無いか、段階がある`, bareC && bareC.from);
      const bareBack = bareC ? await useCase(bareC.files) : null;
      if (bare && !bare.stage) {
        await page.goto(BASE + '#watch/' + encodeURIComponent(BARE));
        await page.waitForSelector(`article[id="wa-${BARE}"]`, { timeout: 15000 });
        await closeDock();
        const card = `article[id="wa-${BARE}"]`;
        await page.locator(`${card} .wm-open`).click();
        const ymd = bare.date;
        const b = {
          track: await page.locator(`${card} ol.life`).count(),
          ann: (await page.locator(`${card} .wm-ann`).allInnerTexts()).join(''),
          next: await page.locator(`${card} .d-sub:text-is("次の節目")`).count(),
          all: await page.locator(card).innerText()
        };
        const day = forms.dayText(ymd, today);
        check(
          where,
          `段階の無い発表（#watch/${BARE}）：段階の線も「次の節目」も出さず、発表であることとその日の1行`,
          b.track === 0 && b.next === 0 && b.ann.includes(`${day}`) && b.ann.includes('の発表です。段階の情報はありません。') && !/最後の段階|次の段階/.test(b.all),
          { ...b, all: b.all.slice(0, 200) }
        );
        await page.goto(BASE + '#updates/' + encodeURIComponent(BARE));
        await page.waitForSelector(`[id="up-${BARE}"] .up-body`, { timeout: 15000 });
        check(where, '段階の無い発表：政策の動きの行にも、開いた中にも、段階の印と線を出さない', (await page.locator(`[id="up-${BARE}"] .sg, [id="up-${BARE}"] .up-life`).count()) === 0, undefined);
      } else check(where, '段階の無い発表のウォッチの画面（作った場合）：データから、作るもとの発表が見つかる', false, BARE);
      if (bareBack) await bareBack();

      // 行の大きさの段階の印：段階の数の点と、いまの段階のことば。ことばの札は、公募の状態の札と同じ形
      await page.goto(BASE + '#updates');
      await page.waitForSelector('section.view[data-view="updates"]');
      await closeDock();
      await page.waitForSelector('#v-updates .up');
      const rowsU = await page.locator('#v-updates .up').evaluateAll(cs =>
        cs.slice(0, 60).map(c => {
          const s = c.querySelector('.up-stage .sg');
          return { id: c.id.replace(/^up-/, ''), has: !!s, n: s ? s.querySelectorAll('.sg-d i').length : 0, word: s ? (s.querySelector('.sg-w, .up-st') || {}).textContent || '' : '' };
        })
      );
      const wrongU = rowsU.filter(r => {
        const u = upById.get(r.id);
        const n = u && u.stage && u.stage.steps ? u.stage.steps.length : 0;
        return r.has !== n > 0 || (n > 0 && (r.n !== n || !r.word));
      });
      check(where, '政策の動きの行：段階のある動きだけに、段階の数の点と、いまの段階のことば（段階の無い動きには出さない）', rowsU.some(r => r.has) && wrongU.length === 0, wrongU.slice(0, 5));
      // ことばの札と、公募の状態の札は、同じ形（大きさ・太さ・ふち・丸み・余白）。状態の点は、状態のある札だけ
      const looks = await page.evaluate(() => {
        const pick = el => {
          const s = getComputedStyle(el);
          return { font: s.fontSize, weight: s.fontWeight, border: `${s.borderTopWidth} ${s.borderTopStyle}`, radius: s.borderTopLeftRadius, pad: `${s.paddingLeft} ${s.paddingRight}`, line: s.lineHeight };
        };
        const w = document.querySelector('#v-updates .sg .sg-w');
        const c = document.querySelector('#v-updates .sg .up-st');
        // 公募の状態の札が一覧に無いときは、同じ場所に置いた札で比べる
        let made = null;
        if (w && !c) {
          made = document.createElement('span');
          made.className = 'st open up-st';
          made.textContent = '公募中';
          w.parentElement.insertBefore(made, w);
        }
        const r = w ? { word: pick(w), call: pick(c || made) } : null;
        if (made) made.remove();
        return r;
      });
      check(where, '段階のことばの札は、公募の状態の札と同じ形', !!looks && JSON.stringify(looks.word) === JSON.stringify(looks.call), looks);

      // AIの札の形：分類の札（.tag の四角い札）とちがう、点線のふちの丸い札に星の印
      const shape = await page.evaluate(() => {
        const host = document.querySelector('#v-updates .up-title') || document.body;
        const ai = document.createElement('span');
        ai.className = 'up-ai';
        ai.textContent = 'AI要約';
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = '分類';
        host.append(ai, tag);
        const a = getComputedStyle(ai);
        const g = getComputedStyle(tag);
        const r = { ai: { border: a.borderTopStyle, radius: parseFloat(a.borderTopLeftRadius), star: getComputedStyle(ai, '::before').clipPath }, tag: { border: g.borderTopStyle, radius: parseFloat(g.borderTopLeftRadius) } };
        ai.remove();
        tag.remove();
        return r;
      });
      check(
        where,
        'AIの札は、分類の札と形でちがう（点線のふちの丸い札と、星の印。色だけでは分けない）',
        shape.ai.border === 'dashed' && shape.tag.border !== 'dashed' && shape.ai.radius >= 99 && shape.tag.radius < 8 && /polygon/.test(shape.ai.star),
        shape
      );
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }

    /*
     * 審議が止まった法案（否決・審議未了・本院議了・参議院議了・議決不要など）・議員が提出した法案・進んだ日の読み上げの全文（320px・1440px、ライト・ダーク）。
     * 止まった法案は、どの案件も動いている扱いにしない（次の節目の欄の代わりに「審議の状況」の欄で記録だけを形で出し、要約の文はくり返さない・
     * 次の段階の名前も次の節目の印も出さない・未定の点が無ければ「まだ決まっていないこと」の欄も出さない・段階のことばは止まったことを
     * 記録した出来事で、その先を進めているところとしても、これから進む道としても描かない（止まった段階より先の段階は .stp：前の段階とつなぐ線が無く、
     * 点は着いていない段階と同じ、ふつうの輪（点線にしない）、読み上げは「この段階には進んでいません」）・ウォッチに足す候補にも、ホームの「次は…」にも出さない）。
     * 候補に出さないことを確かめるため、この確かめの中だけ、止まった法案にだけ top を付けた案件のファイルを渡す（前の決まりでは、それが候補の1件めになる）。
     * 見る案件は、決まった番号ではなく、そのときのデータから決まりで選ぶ（止まった法案は止まった印 stop のあるものを先に。議員の法案は動いているものを先に。
     * 進んだ日の読み上げは、進んだ日のいちばん多い案件）。320px・ライトでは、止まったことを記録したどの法案も「審議の状況」の欄を見て、
     * 止まった印の無い前のファイル（stop を抜いて渡す）でも、出来事の文の中のことばで止まった法案として出すことを見る
     */
    const DONE_BY = /(?:提出|付託|可決|否決|修正|議決|公布)$/;
    const ymdOf = d => /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
    /** 記録の日付（「11月6日（金）」。きょうと年がちがえば年も。月までの日付は「6月」「2025年6月」：docs/dates.md） */
    const recordDay = d => {
      const p = ymdOf(d);
      const mo = /^(\d{4})-(\d{2})$/.exec(d || '');
      if (!p) return mo ? `${mo[1] === today.slice(0, 4) ? '' : `${mo[1]}年`}${Number(mo[2])}月` : d;
      return forms.dayText(d, today);
    };
    /** 段階の線の日付の読み上げ（「6月3日（水）」。きょうと年がちがえば年も）。文の中の日付と同じ形 */
    const eventDay = recordDay;
    /** 止まったことを記録した出来事のある、審議が止まった法案（撤回・廃案は、出来事の無いものがあるので除く） */
    const recordedStops = staged.filter(m => {
      const s = stopOf(m);
      return s && s.idx != null && !/撤回|廃案/.test(s.label);
    });
    // 止まった印（stop）のあるものを先に（画面が印のことばで言うことを見るため）
    const stopped = recordedStops.find(m => (m.stop || '').trim()) || recordedStops[0];
    const sw = stopped ? want.find(w => w.id === stopped.id) : null;
    /** 止まった印を抜いても、いちばん新しい出来事の文の中のことばで止まった法案と読める法案（印の無い前のファイルの見え方を見る） */
    const unmarked = recordedStops.find(m => stopOf({ ...m, stop: undefined }));
    const members = staged.filter(m => /^gian:(shu|san)-/.test(m.id));
    const member = members.find(m => !stopOf(m)) || members[0];
    /** 段階の付いた国会の議案の動きのうち、議員が提出した法案のもの（収集システムの決まり：段階の並びも議員の並び） */
    const memberUps = data.updates.items.filter(u => u.sourceId === 'shugiin' && /議員提出の法案/.test(u.ministry || '') && u.stage && Array.isArray(u.stage.steps));
    /** 進んだ日の読み上げを見る案件：進んだ日のいちばん多い案件（同じなら id の順） */
    const reachCount = w => w.reachedOn.filter(Boolean).length;
    const rw = want.filter(w => reachCount(w) > 0).sort((a, b) => reachCount(b) - reachCount(a) || (a.id < b.id ? -1 : 1))[0] || null;
    for (const [width, scheme] of [
      [320, 'light'],
      [320, 'dark'],
      [1440, 'light'],
      [1440, 'dark']
    ]) {
      const where = `止まった法案・議員の法案/${width}/${scheme}`;
      console.log(`\n== ${where} ==`);
      if (!stopped)
        skip(where, '審議が止まった法案の、審議の状況の欄・段階のことば・候補・ホームの「次は…」', '実データ（matters.json）に、否決・審議未了・本院議了・参議院議了・議決不要などで止まったことを記録した法案が無い');
      if (!members.length) skip(where, '議員が提出した法案の段階の線', '実データ（matters.json）に、衆法・参法の案件が無い');
      if (!memberUps.length) skip(where, '議員が提出した法案の動きの段階の並び', '実データ（updates/latest.json）に、段階の付いた、議員が提出した法案の動きが無い');
      if (!rw) skip(where, '進んだ日の読み上げの全文', '実データ（matters.json）に、進んだ日の記録のある案件が無い');
      if (!stopped && !members.length && !memberUps.length && !rw) continue;
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
      /** true のあいだ、案件のファイルから止まった印（stop）を抜いて渡す（印の無い前のファイル） */
      let dropStop = false;
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (!stopped || !url.endsWith('/data/matters.json')) return route.continue();
        const res = await route.fetch();
        const j = await res.json();
        j.items = j.items.map(x => {
          const { top, stop, ...rest } = x;
          const kept = dropStop || stop === undefined ? rest : { ...rest, stop };
          return x.id === stopped.id ? { ...kept, top: true } : kept;
        });
        return route.fulfill({ response: res, json: j });
      });
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      const closeDock = async () => {
        if (await page.locator('#shell.dock-open').count()) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
      };
      const wide = () => page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: document.documentElement.clientWidth }));
      /** #watch/<id> の、まだウォッチしていない案件のカード（開いた形） */
      const openPreview = async id => {
        await page.goto(BASE + '#watch/' + encodeURIComponent(id));
        await page.waitForSelector(`article[id="wa-${id}"] ol.life`, { timeout: 15000 });
        await closeDock();
        await fontsSettled(page);
        return `article[id="wa-${id}"]`;
      };

      if (stopped) {
        const s = stopOf(stopped);
        const e = stopped.events[s.idx];
        /** 要約の文と同じ形の、止まった記録の文（lib/watch.ts の stoppedNote。「12月14日に参議院で否決されました。いまの状況は「参議院議了」です」）。カードでは、くり返さない */
        const noteOf = (m, st) => {
          const ev = st.idx != null ? m.events[st.idx] : null;
          const told = ev && ev.text !== st.label ? `${recordDay(ev.date)}に${ev.text}${DONE_BY.test(ev.text) ? 'されました' : 'となりました'}` : null;
          return `${told ? `${told}。` : ''}いまの状況は「${st.label}」です`;
        };
        /**
         * 「審議の状況」の欄（lib/watch.ts の stoppedState）：止まったことを記録した日（time）、審議状況のことば（b。止まった印 stop があれば、そのことば）、
         * その出来事の文と、先の段階の記録が無いこと（small）。文にせず形で出す
         */
        const stateOf = (m, st) => {
          const ev = st.idx != null ? m.events[st.idx] : null;
          const small = `${ev && ev.text !== st.label ? `${ev.text}。` : ''}この先の段階の記録はありません`;
          return { date: ev ? ev.date : null, day: ev ? recordDay(ev.date) : null, b: st.label, small, text: `${ev ? recordDay(ev.date) : ''}${st.label}${small}` };
        };
        /** カードの「審議の状況」の欄の中身と、欄の見出し */
        const stateIn = c =>
          page.locator(c).evaluate(a => {
            const nx = a.querySelector('.w-next');
            const time = nx && nx.querySelector('time');
            const subs = [...a.querySelectorAll('.d-sub')].map(x => x.textContent);
            return {
              head: nx && nx.parentElement.querySelector('.d-sub') ? nx.parentElement.querySelector('.d-sub').textContent : null,
              text: nx ? nx.textContent : null,
              date: time ? time.getAttribute('datetime') : null,
              b: nx ? [...nx.querySelectorAll('b')].map(x => x.textContent) : [],
              small: nx ? [...nx.querySelectorAll('small')].map(x => x.textContent) : [],
              subs
            };
          });
        const sameState = (got, want) =>
          !!got.text && got.text === want.text && got.head === '審議の状況' && !got.subs.includes('次の節目') && got.date === want.date && JSON.stringify(got.b) === JSON.stringify([want.b]) && JSON.stringify(got.small) === JSON.stringify([want.small]);
        const note = noteOf(stopped, s);
        const want = stateOf(stopped, s);
        const card = await openPreview(stopped.id);
        const g = await page.locator(card).evaluate((a, at) => {
          const textOf = el => {
            if (!el) return null;
            const c = el.cloneNode(true);
            for (const x of c.querySelectorAll('.sr')) x.remove();
            return c.textContent;
          };
          const nx = a.querySelector('.w-next');
          const lis = [...a.querySelectorAll('ol.life > li')];
          const li = lis[at];
          const w = li && li.querySelector('.tk-w');
          const lead = w && w.previousElementSibling && w.previousElementSibling.matches('.sr') ? w.previousElementSibling.textContent : null;
          const sum = a.querySelector('.wm-sum');
          return {
            next: nx ? nx.textContent : null,
            sum: sum ? sum.textContent : null,
            cur: lis.findIndex(x => x.getAttribute('aria-current') === 'step'),
            cls: lis.map(x => x.className),
            label: li ? textOf(li.querySelector('.tk-l')) : null,
            word: textOf(w),
            lead,
            spoken: li ? li.textContent : '',
            marks: a.querySelectorAll('.tk-x').length,
            // 止まった段階より先の段階：前の段階とつなぐ線（::before）と点（::after）の形、読み上げの一言
            after: lis.slice(at + 1).map(x => ({
              line: getComputedStyle(x, '::before').display,
              ring: getComputedStyle(x, '::after').borderTopStyle,
              sr: [...x.querySelectorAll('.sr')].map(y => y.textContent).join('')
            })),
            // 着いていない段階の、ふつうの輪の形（同じカードの、止まった形でない段階の輪を、class を外して測る。止まった段階より先の段階の輪は、これと同じ）
            plain: (() => {
              const li = lis[at + 1];
              if (!li) return null;
              const was = li.className;
              li.className = '';
              const cs = getComputedStyle(li, '::after');
              const ring = [cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor, cs.backgroundColor].join(' ');
              li.className = was;
              return ring;
            })(),
            rings: lis.slice(at + 1).map(x => {
              const cs = getComputedStyle(x, '::after');
              return [cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor, cs.backgroundColor].join(' ');
            }),
            all: a.innerText
          };
        }, sw.at);
        const st0 = await stateIn(card);
        const later = stopped.steps.slice(sw.at + 1);
        check(
          where,
          `止まった法案（#watch/${stopped.id}）：次の節目の欄の代わりに「審議の状況」の欄で、記録だけを形で出す（${want.day || ''}・${want.b}・「${want.small}」）。次の段階の名前も「次の段階」も言わない`,
          sameState(st0, want) && !later.some(x => g.next.includes(x)) && !/次の段階/.test(g.all) && !/次は/.test(g.next),
          { want, got: st0, stop: stopped.stop }
        );
        check(
          where,
          '止まった法案：要約（内容の欄）が言う止まった記録の文を、「審議の状況」の欄でくり返さない。未定の点が無ければ「まだ決まっていないこと」の欄も出さない',
          !!g.next && !g.next.includes(note) && !(g.sum || '').includes(g.next) && (st0.subs.includes('まだ決まっていないこと') === !!(stopped.open && stopped.open.length)),
          { note, next: g.next, sum: g.sum, subs: st0.subs, open: stopped.open }
        );
        check(
          where,
          `止まった法案：止まった段階より先の段階（${later.join('・') || 'なし'}）は、これから進む道としては描かない（.stp：前の段階とつなぐ線が無く、点は着いていない段階と同じ、ふつうの輪で点線にしない。読み上げは「（審議が止まり、この段階には進んでいません）」）`,
          later.length === 0 ||
            (g.after.length === later.length &&
              g.cls.slice(sw.at + 1).every(c => /\bstp\b/.test(c)) &&
              g.after.every(x => x.line === 'none' && x.ring === 'solid' && x.sr.includes('（審議が止まり、この段階には進んでいません）')) &&
              g.rings.every(r => r === g.plain)),
          { cls: g.cls, after: g.after, rings: g.rings, plain: g.plain }
        );
        check(
          where,
          `止まった法案：段階のことばは止まったことを記録した出来事（「${sw.word}」）で、読み上げは「この段階で${sw.word}」`,
          sw.stopped && sw.toward == null && g.cur === sw.at && g.label === sw.step && g.word === sw.word && g.word === (e ? e.text : null) && g.lead === 'この段階で' && g.spoken.includes(`この段階で${sw.word}`),
          { want: { at: sw.at, step: sw.step, word: sw.word }, label: g.label, word: g.word, lead: g.lead, spoken: g.spoken }
        );
        check(
          where,
          '止まった法案：その先の段階を進めているところとしては描かず（.go も塗りも無い）、次の節目の印（.tk-x）も付けない',
          g.marks === 0 && g.cls.every((c, i) => !/\bgo\b/.test(c) && (i <= sw.at || !/\bdone\b/.test(c))),
          { cls: g.cls, marks: g.marks }
        );
        const w1 = await wide();
        check(where, '止まった法案のカード：横にはみ出さない', w1.doc <= w1.win, w1);

        if (width === 320 && scheme === 'light') {
          // 止まったことを記録した、どの法案も（参議院議了・議決不要を含む）：「審議の状況」の欄は記録のとおり（止まった日・審議状況のことば・その出来事）
          const notes = [];
          for (const x of recordedStops) {
            const c = await openPreview(x.id);
            const want = stateOf(x, stopOf(x));
            const got = await stateIn(c);
            notes.push({ id: x.id, stop: x.stop, got: got.text, want: want.text, ok: sameState(got, want) });
          }
          const off = notes.filter(n => !n.ok || /(?:不要|議了|未了|廃案|撤回)されました/.test(n.got || ''));
          check(where, `止まったことを記録したどの法案（${notes.length}件）も、「審議の状況」の欄は記録のとおり（止まった印があれば、そのことば）`, notes.length > 0 && off.length === 0, off.length ? off : notes.map(n => n.got));
          // 止まった印の無い前のファイル：いちばん新しい出来事の文の中のことばで、止まった法案として出す
          if (!unmarked) skip(where, '止まった印の無い前のファイルの、止まった法案の審議の状況の欄', '実データに、いちばん新しい出来事の文で止まったと読める法案が無い');
          else {
            const plain = stopOf({ ...unmarked, stop: undefined });
            dropStop = true;
            await page.goto(BASE + '#watch/' + encodeURIComponent(unmarked.id));
            await page.reload();
            await page.waitForSelector(`article[id="wa-${unmarked.id}"] ol.life`, { timeout: 15000 });
            await closeDock();
            const got = await stateIn(`article[id="wa-${unmarked.id}"]`);
            const marks = await page.locator(`article[id="wa-${unmarked.id}"] .tk-x`).count();
            const stp = await page.locator(`article[id="wa-${unmarked.id}"] ol.life > li.stp`).count();
            const want = stateOf(unmarked, plain);
            check(
              where,
              `止まった印の無い前のファイルでも（#watch/${unmarked.id}）、出来事の文の中のことば（「${plain.label}」）で、止まった法案として記録だけを出す（先の段階も止まった形）`,
              sameState(got, want) && marks === 0 && stp === unmarked.steps.length - 1 - unmarked.cur,
              { got, want, marks, stp }
            );
            dropStop = false;
            await page.reload();
          }
        }

        // ウォッチに足す候補：止まった法案にだけ top を付けても、候補には並べない（ほかの動いている案件が並ぶ）
        await page.goto(BASE + '#watch');
        await page.waitForSelector('section.view[data-view="watch"]');
        await closeDock();
        await page.waitForSelector('.w-start-g button[id^="wa-"]', { timeout: 15000 }).catch(() => undefined);
        const chips = await page.locator('button[id^="wa-"]').evaluateAll(bs => bs.map(b => b.id.slice(3)));
        check(where, `止まった法案は、top が付いていても、ウォッチに足す候補に並ばない`, chips.length > 0 && !chips.includes(stopped.id), chips);

        // ウォッチしても、ホームの「これからの節目と締切」に「次は…」を出さない
        await page.evaluate(([matters, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters, conds: [], deadlines: [], follow: [], seen })), [
          [{ id: stopped.id, cur: stopped.cur, title: stopped.title }],
          new Date(NOW_MS).toISOString()
        ]);
        // 保存したウォッチは、読み込み直したときに読む
        await page.goto(BASE + '#home');
        await page.reload();
        await page.waitForSelector('section.view[data-view="home"]');
        await closeDock();
        await page.waitForFunction(() => document.querySelector('#homeWatchRows button.row') || document.querySelector('.home-watch p.empty'), undefined, { timeout: 15000 }).catch(() => undefined);
        const rows = await page.locator('#homeWatchRows button.row').allTextContents();
        const empty = await page.locator('.home-watch p.empty').count();
        check(where, 'ウォッチした止まった法案は、ホームに「次は…」の行を出さない（これからの節目は無い）', empty === 1 && !rows.some(r => /次は/.test(r) || r.includes(stopped.title)), { rows, empty });
        await page.evaluate(() => localStorage.removeItem('yukue.watch'));
      }

      if (members.length) {
        // 議員が提出した法案（衆法・参法）：閣議決定を経ない。段階の並びに「閣議決定」が無く、はじめの段階は「国会審議」
        const plain = members.filter(m => m.steps[0] !== '国会審議' || m.steps.includes('閣議決定')).map(m => m.id);
        check(where, `議員が提出した法案（${members.length}件）の段階の並びは、どれも「国会審議」から始まり、「閣議決定」が無い`, plain.length === 0, plain.slice(0, 5));
        const card = await openPreview(member.id);
        const t = await page.locator(card).evaluate(a => {
          const lis = [...a.querySelectorAll('ol.life > li')];
          return {
            n: lis.length,
            track: lis.map(li => li.textContent).join('｜'),
            first: (lis[0] && lis[0].querySelector('.tk-b:not(.tk-new)') && lis[0].querySelector('.tk-b:not(.tk-new)').getAttribute('aria-label')) || null,
            stp: a.querySelectorAll('ol.life > li.stp').length,
            // 2つめから先の段階の、前の段階とつなぐ線
            lines: lis.slice(1).map(li => getComputedStyle(li, '::before').display)
          };
        });
        check(
          where,
          `議員が提出した法案（#watch/${member.id}）：段階の線に「閣議決定」が無く、はじめの段階は「国会審議」（進んだ日の読み上げ）`,
          t.n === member.steps.length && !t.track.includes('閣議決定') && (t.first || '').startsWith('「国会審議」の段階に進んだ日（'),
          t
        );
        // 動いている法案は、先の段階も、これまでどおり線でつなぐ（止まった形 .stp は、止まった法案だけ）
        if (!stopOf(member)) check(where, `動いている議員の法案（#watch/${member.id}）：先の段階も線でつなぎ、止まった形（.stp）は使わない`, t.stp === 0 && t.lines.every(d => d !== 'none'), { stp: t.stp, lines: t.lines });
        const w2 = await wide();
        check(where, '議員が提出した法案のカード：横にはみ出さない', w2.doc <= w2.win, w2);
      }

      if (memberUps.length) {
        // 議員が提出した法案の動き（政策の動きの行・関連する動きの行の段階の印）も、議員の段階の並び（「閣議決定」が無く、はじめは「国会審議」）
        const cabinet = memberUps.filter(u => u.stage.steps[0] !== '国会審議' || u.stage.steps.includes('閣議決定')).map(u => `${u.id}：${u.stage.steps.join('→')}`);
        check(where, `議員が提出した法案の動き（${memberUps.length}件）の段階の並びも、どれも「国会審議」から始まり、「閣議決定」が無い`, cabinet.length === 0, cabinet.slice(0, 5));
      }

      if (rw) {
        // 進んだ日の読み上げの全文：「「国会に提出」の段階に進んだ日（6月3日（水））の内容を見る」
        const card = await openPreview(rw.id);
        const names = await page.locator(`${card} ol.life .tk-b:not(.tk-new)`).evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')));
        const wantNames = rw.reachedOn.map((d, i) => (d ? `「${rw.steps[i]}」の段階に進んだ日（${eventDay(d)}）の内容を見る` : null)).filter(Boolean);
        check(where, `進んだ日の読み上げの全文（#watch/${rw.id}）：「「段階の名前」の段階に進んだ日（日付）の内容を見る」`, wantNames.length > 0 && JSON.stringify(names) === JSON.stringify(wantNames), { names, wantNames });
      }
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }

    /*
     * 政策の動きの段階の線と行の段階の点も、審議が止まった法案は、ウォッチの案件の段階の線と同じ止まった形（320px・1440px、ライト・ダーク）。
     * 見る法案は、上の止まった法案と同じ決まり（recordedStops）で選んだ法案の動き（案件と同じIDの動き）。#updates/<id> で開き、
     *   ・開いた中の段階の線（.up-life）：止まった段階がいまの段階（.now。進めているところの .go は無い）。その先の段階は .stp で、前の段階とつなぐ線が無く、
     *     点は着いていない段階と同じ、ふつうの輪（点線にしない）。読み上げは、ウォッチの案件の段階の線と同じ「（審議が止まり、この段階には進んでいません）」
     *   ・行の段階の点（.sg-d）：止まった段階より先の点は .stp で、前の点とつなぐ線が無く、輪は着いていない点と同じ
     * 動いている法案（止まっていない国会の議案の動きで、いまの段階より先の段階のあるもの。案件の並びの順で最初のもの）は、これまでどおり、
     * 先の段階も線でつなぎ、止まった形も、止まったことの読み上げも使わない
     */
    {
      const STOP_SR = '（審議が止まり、この段階には進んでいません）';
      const stopUp = stopped ? upById.get(stopped.id) : null;
      const stopAt = stopUp && stopUp.stage && Array.isArray(stopUp.stage.steps) && STOPPED.test(stopUp.stage.label || '') ? stopUp.stage.index : null;
      const movingUp = staged
        .filter(m => /^gian:/.test(m.id) && !stopOf(m))
        .map(m => upById.get(m.id))
        .find(u => u && u.stage && Array.isArray(u.stage.steps) && u.stage.index < u.stage.steps.length - 1);
      for (const [width, scheme] of [
        [320, 'light'],
        [320, 'dark'],
        [1440, 'light'],
        [1440, 'dark']
      ]) {
        const where = `政策の動きの止まった段階/${width}/${scheme}`;
        console.log(`\n== ${where} ==`);
        if (stopAt == null)
          skip(
            where,
            '止まった法案の動きの、段階の線と行の点の止まった形',
            stopped ? `止まった法案（${stopped.id}）の動きが、いまの動き（updates/latest.json）に、止まった審議状況のことばで無い` : '実データ（matters.json）に、止まったことを記録した法案が無い'
          );
        if (!movingUp) skip(where, '動いている法案の動きの、段階の線と行の点', '実データに、止まっていない国会の議案の動きで、いまの段階より先の段階のあるものが無い');
        if (stopAt == null && !movingUp) continue;
        const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
        await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
        const page = await context.newPage();
        const errors = [];
        page.on('console', m => {
          if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
        });
        page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
        /** #updates/<id> で開いた動きのカードの、段階の線と行の点の形 */
        const shapeOf = async id => {
          await page.goto(BASE + '#updates/' + encodeURIComponent(id));
          const card = `[id="up-${id}"]`;
          await page.waitForSelector(`${card} .up-life > li`, { timeout: 15000 });
          if (await page.locator('#shell.dock-open').count()) {
            await page.click('.dock .icon-btn');
            await page.waitForSelector('#shell:not(.dock-open)');
          }
          await fontsSettled(page);
          if (SHOTS) {
            fs.mkdirSync(SHOTS, { recursive: true });
            await page.locator(card).screenshot({ path: path.join(SHOTS, `updates-stage-${id.replace(/[^\w-]/g, '_')}-${width}-${scheme}.png`) });
          }
          return page.locator(card).evaluate(a => {
            /** 点の形：輪の形・太さ・色と、中の色 */
            const ringOf = (el, pseudo) => {
              const cs = getComputedStyle(el, pseudo);
              return [cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor, cs.backgroundColor].join(' ');
            };
            /** class を外したときの点の形（着いていない段階の、ふつうの輪） */
            const plainOf = (el, pseudo) => {
              const was = el.className;
              el.className = '';
              const ring = ringOf(el, pseudo);
              el.className = was;
              return ring;
            };
            const lis = [...a.querySelectorAll('.up-life > li')];
            return {
              track: lis.map(li => ({
                cls: li.className,
                line: getComputedStyle(li, '::before').display,
                ring: ringOf(li, '::after'),
                plain: plainOf(li, '::after'),
                sr: [...li.querySelectorAll('.sr')].map(x => x.textContent).join('')
              })),
              dots: [...a.querySelectorAll('.sg-d i')].map(i => ({ cls: i.className, line: getComputedStyle(i, '::before').display, ring: ringOf(i, null), plain: plainOf(i, null) })),
              cur: lis.findIndex(li => li.getAttribute('aria-current') === 'step'),
              wide: document.documentElement.scrollWidth <= document.documentElement.clientWidth
            };
          });
        };

        if (stopAt != null) {
          const g = await shapeOf(stopUp.id);
          const steps = stopUp.stage.steps;
          const later = g.track.slice(stopAt + 1);
          check(
            where,
            `止まった法案の動き（#updates/${stopUp.id}）：段階の線は、止まった段階（${steps[stopAt]}）がいまの段階で、その先を進めているところとしては描かない`,
            g.track.length === steps.length &&
              g.cur === stopAt &&
              // 止まった段階より前は、済み（記録のある段階）か記録なし（記録の無い段階：components/UpdateBits.tsx の stepForm）
              g.track.every((x, i) => !/\bgo\b/.test(x.cls) && (i < stopAt ? /\b(?:done|unrec)\b/.test(x.cls) : i === stopAt ? /\bnow\b/.test(x.cls) : !/\b(?:done|unrec|now)\b/.test(x.cls))),
            { stopAt, cls: g.track.map(x => x.cls), cur: g.cur }
          );
          check(
            where,
            `止まった法案の動き（#updates/${stopUp.id}）：止まった段階より先の段階（${steps.slice(stopAt + 1).join('・') || 'なし'}）は、ウォッチの案件の段階の線と同じ止まった形（.stp：前の段階とつなぐ線が無く、点は着いていない段階と同じ、ふつうの輪。読み上げは「${STOP_SR}」）`,
            later.length === 0 || later.every(x => /\bstp\b/.test(x.cls) && x.line === 'none' && x.ring.startsWith('solid ') && x.ring === x.plain && x.sr.includes(STOP_SR)),
            later
          );
          check(
            where,
            `止まった法案の動き（#updates/${stopUp.id}）：行の段階の点も、止まった段階より先の点は止まった形（.stp：前の点とつなぐ線が無く、輪は着いていない点と同じ）`,
            g.dots.length === steps.length &&
              g.dots.every((x, i) => (i > stopAt ? /\bstp\b/.test(x.cls) && x.line === 'none' && x.ring === x.plain : !/\bstp\b/.test(x.cls))),
            g.dots
          );
          check(where, '止まった法案の動きのカード：横にはみ出さない', g.wide, undefined);
        }

        if (movingUp) {
          const g = await shapeOf(movingUp.id);
          check(
            where,
            `動いている法案の動き（#updates/${movingUp.id}）：段階の線は、これまでどおり、先の段階も前の段階と線でつなぎ（点はふつうの輪）、止まった形（.stp）も、止まったことの読み上げも使わない`,
            g.track.length === movingUp.stage.steps.length &&
              g.cur >= 0 &&
              g.cur < g.track.length - 1 &&
              g.track.every(x => !/\bstp\b/.test(x.cls) && !x.sr.includes(STOP_SR)) &&
              g.track.slice(1).every(x => x.line !== 'none') &&
              g.track.slice(g.cur + 1).every(x => x.ring === x.plain),
            g.track
          );
          check(
            where,
            `動いている法案の動き（#updates/${movingUp.id}）：行の段階の点も、これまでどおり、先の点も前の点と線でつなぎ、止まった形（.stp）は使わない`,
            g.dots.length === movingUp.stage.steps.length && g.dots.every(x => !/\bstp\b/.test(x.cls)) && g.dots.slice(1).every(x => x.line !== 'none'),
            g.dots
          );
          check(where, '動いている法案の動きのカード：横にはみ出さない', g.wide, undefined);
        }
        check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  }

  /* ---------- 待ち受け：決まりの外のことばを、下書きと札で数で見せる。ことばの組の一言と札の名前。前の読み方の札（いろいろな幅で） ---------- */
  /** 題にはあるが、補助金の題には無いことば2つと、補助金の数（いまのデータから、はじめの幅で1回だけさがす。null は、まださがしていない） */
  let away = null;
  // 下の3つの確かめ（中小企業向け・ことばをどれもはずした数・個人向け）は、受付中の補助金に合う数を見る。データの日に受付中の補助金
  // （Jグランツ）が無ければ、実際の補助金を写して受付中にしたもの（cases.cjs の openGrant）を、どの幅の文脈でも、Jグランツのファイルに足して答える
  const draftGrantC = cases.reals(listedGrants(data, today)).length ? null : cases.openGrant(data, today);
  for (const label of ['待ち受けの下書き：決まりの外のことばの行（と、待ち受けの札の行）', '待ち受けの下書きと札：ことばをどれもはずした数の行', '前の読み方の札「法人や個人の補助金」：対象だけなら合うものがあるときの一言'])
    cases.ran('待ち受けの下書き', label, draftGrantC ? draftGrantC.item : { id: `受付中の補助金 ${listedGrants(data, today).length}件` }, `${today} のデータに、受付中の補助金が無い`, draftGrantC && draftGrantC.from);
  for (const width of [320, 390, 760, 1440]) {
    for (const scheme of SCHEMES) {
      const where = `待ち受けの下書き/${width}/${scheme}`;
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', cases.serve(BASE, draftGrantC ? draftGrantC.files : {}));
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      const W = '#v-watch';
      const text = sel => page.locator(sel).first().innerText();
      const count = sel => page.locator(sel).count();
      const noOverflow = async label => {
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
        check(where, `横にはみ出さない：${label}`, m.doc <= m.win && m.body <= m.win, m);
      };
      /** 欄に入れて「条件にする」。下書きが出て、受付中の補助金も読めて数が言い切られるまで待つ */
      const draftOf = async phrase => {
        await page.fill('#standInput', phrase);
        await page.press('#standInput', 'Enter');
        await page.waitForFunction(
          p => {
            const d = document.querySelector('#v-watch .w-draft');
            const cap = d && d.querySelector('.cap');
            return !!cap && d.querySelector('.d-sub').textContent.includes(`「${p}」`) && !cap.textContent.includes('読み込');
          },
          phrase
        );
      };
      const cancel = async () => {
        await page.click(`${W} .w-draft button:has-text("やめる")`);
        await page.waitForSelector(`${W} .w-draft`, { state: 'detached' });
      };
      const capOf = () => text(`${W} .w-draft .cap`);
      const chipNames = () => page.locator(`${W} .w-draft .chips button`).evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')));
      /** 見張りの行の、文・数・ボタン（名前と高さ）と、数が折り返していないか、行の中ではみ出していないか */
      const missRows = sel =>
        page.locator(`${sel} .w-miss li`).evaluateAll(lis =>
          lis.map(li => {
            const span = li.querySelector(':scope > span');
            const b = li.querySelector('b');
            const btn = li.querySelector('button');
            return {
              text: span ? span.textContent : '',
              num: b ? b.textContent : '',
              numLines: b ? b.getClientRects().length : 0,
              inside: !!span && span.scrollWidth <= span.clientWidth + 1 && li.scrollWidth <= li.clientWidth + 1,
              btn: btn ? { name: btn.getAttribute('aria-label'), h: Math.round(btn.getBoundingClientRect().height), text: btn.textContent.trim() } : null
            };
          })
        );
      await page.goto(BASE + '#watch');
      await page.waitForSelector('section.view[data-view="watch"]');
      if (await page.locator('#shell.dock-open').count()) {
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      }

      // 1. 合うもののある下書き：見張りの行は出さない。その数を、決まりの外のことばをはずした数としてくらべる
      await draftOf('中小企業向けの補助金');
      // 対象を条件にしているので、数のあとに、だれ向けかが書かれていないものの数の一言が続くことがある。一言ごとくらべる
      const cap0 = await capOf();
      const known = /^いまのデータで、この条件に合うものは(\d+)件です。/.exec(cap0);
      const n0 = known ? Number(known[1]) : 0;
      check(where, '待ち受けの下書き：合うものがあれば、見張りの行は出さない', (await count(`${W} .w-draft .w-miss`)) === 0, await capOf());
      await cancel();
      if (!n0) {
        // 数が読めないのは、データに無いときだけ（一言の形が変わったのなら、見ないで済ませずに失敗にする）
        check(where, '待ち受けの下書き：中小企業向けの補助金の数の一言が読める', cap0.startsWith('いまのデータには、この条件に合うものはありません'), cap0);
        check(where, '待ち受けの下書き：決まりの外のことばの行（と、待ち受けの札の行）：中小企業向けの補助金がある（受付中の補助金が無ければ作っている）', false, cap0);
      } else {
        // 2. 決まりの外の言い方（「ならば」）：残ったことばと、それをはずした数を、数の一言の下に。ボタンは札の「×」と同じ
        const phrase = '中小企業ならば使える補助金';
        const want = `題に「中小企業ならば」があるものは、いまはありません（ほかの条件に合うものは${n0}件）`;
        await draftOf(phrase);
        const rows = await missRows(`${W} .w-draft`);
        const row = rows[0] || {};
        check(where, '待ち受けの下書き：何にも合わないことを、数の一言で', (await capOf()).startsWith('いまのデータには、この条件に合うものはありません'), await capOf());
        check(where, '待ち受けの下書き：題に無いことばと、ほかの条件に合う数を、数の一言の下に1行で', rows.length === 1 && row.text === want && row.num === `${n0}件`, { rows, want });
        check(where, '待ち受けの下書き：見張りの行の数は折り返さず、行からはみ出さない', row.numLines === 1 && row.inside, row);
        check(
          where,
          '待ち受けの下書き：行のボタンは、はずすことばを名前で言う（狭い画面では高さ44px以上）',
          !!row.btn && row.btn.name === 'ことば「中小企業ならば」をはずす' && row.btn.text === 'はずす' && (width >= 760 || row.btn.h >= 44),
          row.btn
        );
        check(where, '待ち受けの下書き：ことばの札も、これまでどおり押してはずせる', (await chipNames()).includes('ことば「中小企業ならば」をはずす'), await chipNames());
        await noOverflow('待ち受けの下書き（見張りの行）');
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-draft-miss-${width}-${scheme}.png`) });
        }
        await page.click(`${W} .w-draft .w-miss button`);
        await page.waitForSelector(`${W} .w-draft .w-miss`, { state: 'detached' });
        check(
          where,
          '待ち受けの下書き：行のボタンでことばをはずすと、数がその行の数になり、フォーカスは下書きの中',
          (await capOf()) === cap0 &&
            !(await chipNames()).some(n => n.startsWith('ことば')) &&
            (await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.w-draft'))),
          { cap: await capOf(), chips: await chipNames() }
        );
        await cancel();

        // 3. 保存した待ち受けの札にも同じ行。ボタンで、そのことばをはずした待ち受けに置きかえる（チャットで足した待ち受けを直すところ）
        await draftOf(phrase);
        await page.click(`${W} .w-draft button:has-text("保存する")`);
        await page.waitForSelector(`${W} .ws .w-miss li`);
        const cardRows = await missRows(`${W} .ws`);
        check(where, '待ち受けの札：何にも合わなければ、下書きと同じ行とボタン', cardRows.length === 1 && cardRows[0].text === want && !!cardRows[0].btn && cardRows[0].btn.name === 'ことば「中小企業ならば」をはずす' && (width >= 760 || cardRows[0].btn.h >= 44), cardRows);
        if (SHOTS) await page.locator(`${W} .ws`).first().screenshot({ path: path.join(SHOTS, `watch-card-miss-${width}-${scheme}.png`) });
        const oldId = await page.locator(`${W} .ws`).first().getAttribute('id');
        await page.click(`${W} .ws .w-miss button`);
        await page.waitForFunction(id => !document.getElementById(id) && !!document.querySelector('#v-watch .ws'), oldId);
        // フォーカスは、置きかえた札が描かれた次のフレームで移る（ほかの「足した札へ移る」と同じ）。移るのを待ってから見る
        await page
          .waitForFunction(() => !!document.activeElement && document.activeElement === document.querySelector('#v-watch .ws'), null, { timeout: 3000 })
          .catch(() => undefined);
        const card = await page.evaluate(() => {
          const el = document.querySelector('#v-watch .ws');
          return { text: el.innerText, focus: document.activeElement === el, miss: !!el.querySelector('.w-miss') };
        });
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).conds);
        check(
          where,
          '待ち受けの札：行のボタンで、そのことばをはずした待ち受けに置きかえ、合う数はその行の数',
          card.text.includes(`いま合うもの ${n0}件`) && !card.miss && card.focus && saved.length === 1 && saved[0].words.length === 0,
          { card: card.text.slice(0, 160), saved }
        );
        await noOverflow('待ち受けの札（置きかえたあと）');
        await page.evaluate(() => localStorage.removeItem('yukue.watch'));
        await page.reload();
        await page.waitForSelector('section.view[data-view="watch"]');
      }

      // 3b. どのことばも題にはあるのに、1つずつはずしても合うものが出ない条件（「高齢者向けの住宅の補助金」）：
      //     組ごとの行は出せないので、ことばをどれもはずした数を1行で。ボタンは、ことばを全部はずす（下書きも、札も）
      if (away === null) {
        away = { words: [], n: 0 };
        for (const w of ['住宅', '高齢者', '学生', '介護', '教育', '観光', '医療', '防災']) {
          await draftOf(`${w}の補助金`);
          const rs = await missRows(`${W} .w-draft`);
          const m = rs.length === 1 ? new RegExp(`^ほかの条件に合う(\\d+)件の題には、「${w}」がありません$`).exec(rs[0].text) : null;
          await cancel();
          if (m && Number(m[1]) > 0 && (!away.n || away.n === Number(m[1]))) {
            away.words.push(w);
            away.n = Number(m[1]);
          }
          if (away.words.length === 2) break;
        }
      }
      if (away.words.length < 2) {
        check(where, '待ち受けの下書きと札：ことばをどれもはずした数の行：題にはあるが補助金の題には無いことばが2つある', false, away);
      } else {
        const [a, b] = away.words;
        const phrase = `${a}の${b}の補助金`;
        const wantAll = `ことばのほかの条件に合う${away.n}件に、ことばがどれも題にあるものはありません`;
        const nameAll = `ことば「${a}」と「${b}」を、どれもはずす`;
        const focusInDraft = () => page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.w-draft'));
        await draftOf(phrase);
        const rows = await missRows(`${W} .w-draft`);
        const row = rows[0] || {};
        const names = await chipNames();
        check(
          where,
          '待ち受けの下書き：どのことばも題にはあるのに何にも合わないときは、ことばをどれもはずした数を、数の一言の下に1行で',
          (await capOf()).startsWith('いまのデータには、この条件に合うものはありません') && names.filter(n => n.startsWith('ことば')).length === 2 && rows.length === 1 && row.text === wantAll && row.num === `${away.n}件`,
          { cap: await capOf(), names, rows, wantAll }
        );
        check(where, '待ち受けの下書き：その行の数は折り返さず、行からはみ出さない', row.numLines === 1 && row.inside, row);
        check(
          where,
          '待ち受けの下書き：その行のボタンは、はずすことばを全部、名前で言う（見えている文字を含む。狭い画面では高さ44px以上）',
          !!row.btn && row.btn.name === nameAll && row.btn.text === 'どれもはずす' && row.btn.name.includes(row.btn.text) && (width >= 760 || row.btn.h >= 44),
          row.btn
        );
        await noOverflow('待ち受けの下書き（ことばをどれもはずした数の行）');
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-draft-miss-all-${width}-${scheme}.png`) });
        }
        await page.click(`${W} .w-draft .w-miss button`);
        await page.waitForSelector(`${W} .w-draft .w-miss`, { state: 'detached' });
        check(
          where,
          '待ち受けの下書き：そのボタンでことばを全部はずすと、数がその行の数になり、フォーカスは下書きの中',
          (await capOf()).startsWith(`いまのデータで、この条件に合うものは${away.n}件です。`) && !(await chipNames()).some(n => n.startsWith('ことば')) && (await focusInDraft()),
          { cap: await capOf(), chips: await chipNames() }
        );
        await cancel();

        await draftOf(phrase);
        await page.click(`${W} .w-draft button:has-text("保存する")`);
        await page.waitForSelector(`${W} .ws .w-miss li`);
        const cardRows = await missRows(`${W} .ws`);
        check(
          where,
          '待ち受けの札：下書きと同じ行とボタン（ことばをどれもはずした数）',
          cardRows.length === 1 && cardRows[0].text === wantAll && !!cardRows[0].btn && cardRows[0].btn.name === nameAll && cardRows[0].numLines === 1 && cardRows[0].inside && (width >= 760 || cardRows[0].btn.h >= 44),
          cardRows
        );
        if (SHOTS) await page.locator(`${W} .ws`).first().screenshot({ path: path.join(SHOTS, `watch-card-miss-all-${width}-${scheme}.png`) });
        const oldId = await page.locator(`${W} .ws`).first().getAttribute('id');
        await page.click(`${W} .ws .w-miss button`);
        await page.waitForFunction(id => !document.getElementById(id) && !!document.querySelector('#v-watch .ws'), oldId);
        // フォーカスは、置きかえた札が描かれた次のフレームで移る。移るのを待ってから見る
        await page
          .waitForFunction(() => !!document.activeElement && document.activeElement === document.querySelector('#v-watch .ws'), null, { timeout: 3000 })
          .catch(() => undefined);
        const card = await page.evaluate(() => {
          const el = document.querySelector('#v-watch .ws');
          return { text: el.innerText, focus: document.activeElement === el, miss: !!el.querySelector('.w-miss') };
        });
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch')).conds);
        check(
          where,
          '待ち受けの札：そのボタンで、ことばを全部はずした待ち受けに置きかえ、合う数はその行の数',
          card.text.includes(`いま合うもの ${away.n}件`) && !card.miss && card.focus && saved.length === 1 && saved[0].words.length === 0,
          { card: card.text.slice(0, 160), saved }
        );
        await noOverflow('待ち受けの札（ことばを全部はずしたあと）');
        await page.evaluate(() => localStorage.removeItem('yukue.watch'));
        await page.reload();
        await page.waitForSelector('section.view[data-view="watch"]');
      }

      // 4. ことばの組が2つ：どれも題に要ることを一言で。札の名前は、ほかの組との関係を言う
      await draftOf('建築 DX');
      const rel = await page.locator(`${W} .w-draft .d-sub small`).allInnerTexts();
      const names = await chipNames();
      check(
        where,
        '待ち受けの下書き：ことばの組が2つなら「ことばは、どれも題にあるものだけ」。札の名前も、そう言う',
        rel.includes('ことばは、どれも題にあるものだけ') && names.includes('ことば「建築」（題に「DX」もあるものだけ）をはずす') && names.includes('ことば「DX」（題に「建築」もあるものだけ）をはずす'),
        { rel, names }
      );
      await cancel();
      await draftOf('建築か省エネのDX');
      const rel2 = await page.locator(`${W} .w-draft .d-sub small`).allInnerTexts();
      const names2 = await chipNames();
      check(
        where,
        '待ち受けの下書き：「か」でつないだことばは、どれか1つ（一言と札の名前）',
        rel2.includes('ことばは、どれも題にあるものだけ（「か」でつないだものは、どれか1つ）') && names2.includes('ことば「建築」か「省エネ」のうち、「省エネ」（題に「DX」もあるものだけ）をはずす'),
        { rel2, names2 }
      );
      await cancel();

      // 5. 前の読み方で保存した「法律と税」「全国の補助金」：いまの読み方と同じ意味なので、札に一言は出ない
      const legacy = [
        { id: 'slegacy1', q: '法律と税', kind: ['法律', '税'], words: [], aud: [], theme: [], area: ['全国'] },
        { id: 'slegacy2', q: '全国の補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] }
      ];
      // 前の読み方の「法人や個人の補助金」（種類だけ）：いまの読み方は、対象「個人」と、並べたことば「法人」（並べた意味より狭い）。
      // 対象だけの条件（個人向けの補助金）に合うものがあれば、「合うものは、いまはありません」とは言わない（ちがいだけを言い、入れ直すようにも言わない）
      await draftOf('個人向けの補助金');
      const personCap = await capOf();
      const personN = Number((/^いまのデータで、この条件に合うものは(\d+)件です。/.exec(personCap) || [])[1] || 0);
      await cancel();
      const narrowCard = { id: 'slegacy3', q: '法人や個人の補助金', kind: ['補助金・助成金'], words: [], aud: [], theme: [], area: ['全国'] };
      await page.evaluate(
        ([conds, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters: [], conds, deadlines: [], follow: [], seen })),
        [[...legacy, narrowCard], new Date(NOW_MS).toISOString()]
      );
      await page.reload();
      await page.waitForSelector('[id="ws-slegacy1"]');
      await page.waitForSelector('[id="ws-slegacy2"]');
      await page.waitForSelector('[id="ws-slegacy3"]');
      if (!personN) {
        check(where, '待ち受けの下書き：個人向けの補助金の数の一言が読める', personCap.startsWith('いまのデータには、この条件に合うものはありません'), personCap);
        check(where, '前の読み方の札「法人や個人の補助金」：個人向けの補助金がある（受付中の補助金が無ければ作っている）', false, personCap);
      } else {
        const caps = await page.locator('[id="ws-slegacy3"] .cap').allInnerTexts();
        check(
          where,
          '前の読み方の札「法人や個人の補助金」：対象「個人」が入っていないことだけを言う（対象だけなら合うものがあるので、「いまはありません」とも、入れ直すようにも言わない）',
          caps.includes('「個人」は、この条件に入っていません。') && !caps.some(t => /いまはありません|入れ直して/.test(t)),
          { caps, personN }
        );
      }
      for (const c of legacy) {
        const caps = await page.locator(`[id="ws-${c.id}"] .cap`).allInnerTexts();
        const body = await text(`[id="ws-${c.id}"]`);
        check(
          where,
          `前の読み方の札「${c.q}」：入れたことばと同じ意味なので、ちがいの一言も、入れ直すようにも言わない`,
          !caps.some(t => /入っていません|入れ直して|だけでも合います|いまはありません/.test(t)) && /いま合うもの \d+件|まだ出ていません/.test(body),
          { caps, body: body.slice(0, 120) }
        );
      }
      await noOverflow('前の読み方の札');
      if (SHOTS) await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-legacy-cards-${width}-${scheme}.png`) });
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- ヘッダー：いろいろな幅で重ならない（「AIに聞く」の開け閉め、変化の数 0・9・99+） ---------- */
  for (const width of [320, 360, 390, 600, 760, 919, 920, 1024, 1180, 1440, 1920]) {
    for (const scheme of SCHEMES) {
      const where = `ヘッダー/${width}/${scheme}`;
      const context = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      const setDock = async open => {
        if ((await page.locator('#shell.dock-open').count()) === (open ? 1 : 0)) return;
        if (open) await page.click(width < 920 ? '.tabbar button' : '.hdr .btn-ai');
        else await page.click('.dock .icon-btn');
        await page.waitForSelector(open ? '#shell.dock-open' : '#shell:not(.dock-open)');
      };
      for (const view of ['flow', 'home']) {
        await page.goto(BASE + '#' + view);
        await page.waitForSelector(`section.view[data-view="${view}"]`);
        await fontsSettled(page);
        for (const dock of [false, true]) {
          await setDock(dock);
          if (width >= 920) check(where, `「AIに聞く」の開け閉めを伝える：${view}`, (await page.locator('.hdr .btn-ai').getAttribute('aria-expanded')) === String(dock), undefined);
          for (const c of ['', '9', '99+']) {
            // 変化の数は、ナビの数字（920px から）と目のアイコンの点（それより狭い幅）。数を作って、いちばん長い形で測る
            const r = await page.evaluate(c => {
              document.querySelectorAll('.nav-n.fake,.nav-dot.fake').forEach(e => e.remove());
              if (c) {
                const a = document.querySelector('.hdr .nav a[href="#watch"]');
                if (a && !a.querySelector('.nav-n')) {
                  const s = document.createElement('span');
                  s.className = 'nav-n fake';
                  s.textContent = c;
                  a.append(s);
                }
                const eye = document.querySelector('.hdr .hdr-act a[href="#watch"]');
                if (eye && !eye.querySelector('.nav-dot')) {
                  const d = document.createElement('i');
                  d.className = 'nav-dot fake';
                  eye.append(d);
                }
              }
              const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
              const box = el => el.getBoundingClientRect();
              const label = el => (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 12);
              const parts = [...document.querySelectorAll('.hdr .brand, .hdr .nav a, .hdr .hdr-act > *')].filter(vis);
              const bad = [];
              for (let i = 0; i < parts.length; i++) {
                const a = box(parts[i]);
                if (a.left < -0.5 || a.right > innerWidth + 0.5) bad.push(`はみ出し：${label(parts[i])}（${Math.round(a.left)}〜${Math.round(a.right)}）`);
                if (a.height > 58) bad.push(`2行：${label(parts[i])}（${Math.round(a.height)}px）`);
                for (let j = i + 1; j < parts.length; j++) {
                  const b = box(parts[j]);
                  if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom && b.top < a.bottom) bad.push(`重なり：${label(parts[i])}／${label(parts[j])}`);
                }
              }
              const inner = document.querySelector('.hdr-in');
              if (inner.scrollWidth > inner.clientWidth + 1) bad.push(`ヘッダーの中が横にあふれる ${inner.scrollWidth}>${inner.clientWidth}`);
              if (document.documentElement.scrollWidth > innerWidth) bad.push(`ページが横にはみ出す ${document.documentElement.scrollWidth}`);
              return { bad, bottom: Math.ceil(document.querySelector('.hdr').getBoundingClientRect().bottom) };
            }, c);
            check(where, `ヘッダーが重ならない：${view}・AIに聞く${dock ? 'を開く' : 'は閉じる'}・変化 ${c || '0'}`, r.bad.length === 0, r.bad);
            if (width < 920 && !dock && c === '99+') {
              const h = await headerHitAreas(page);
              check(where, `ヘッダーの押せる範囲は 44px 四方以上で、重ならない：${view}`, h.n >= 4 && h.bad.length === 0, h);
            }
            if (SHOTS && view === 'flow') {
              fs.mkdirSync(path.join(SHOTS, 'header'), { recursive: true });
              await page.screenshot({ path: path.join(SHOTS, 'header', `${width}-${scheme}-${dock ? 'dock' : 'nodock'}-${c === '99+' ? '99plus' : c || '0'}.png`), clip: { x: 0, y: 0, width, height: r.bottom + 8 } });
            }
          }
        }
        await setDock(false);
      }
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- ヘッダーの余裕：ウォッチの数字がいちばん長い「99+」でも、ナビと右側のあいだに、すき間のほか 16px 以上 ---------- */
  // 文字のナビが出る幅（920px から）で、ナビの最後のリンクの右端と右側の操作の左端のあいだから、列のすき間（.hdr-in の column-gap）を
  // 引いた余裕を測る。重ならないかだけでなく余裕を見るのは、字の幅が機械によって少しちがうため（CI の Chromium は字の位置を整数の px に
  // そろえて描く。ナビの字が 13.5px だったときは、そこで1字 14px になり、ナビ全体で約 14px 広かった。いまのナビは 13px なので同じ幅。
  // CI と同じ描き方で手元で見るには YUKUE_CHROMIUM_ARGS=--font-render-hinting=full）。
  // 数字は、その日のデータにかかわらず「99+」にする：案件のファイルに確かめ用の案件（出来事100件）を1つ足して答え、それだけをウォッチして、
  // 前回見た日時を出来事より前にしておく。画面がふだんどおりに変化を数え（100件）、ナビの数字を書く（lib/nav.ts の countLabel。3けたからは「99+」）。
  // 数字が「99+」でないとき・思った項目が太字でないときは、測る前提がくずれたとして失敗に数える（黙って別の形で測らない）。
  // どの画面も開き、太字の項目を順に変える（「いまここ」の印。事業と支出先は「お金の流れ」と右側のリンク、このサイトについて・マイページは
  // 右側のリンクが太字。ホーム・さがすは、右側のさがすが虫めがねのボタン）。
  // 幅は、幅の区切り（styles.css の media）ごとに余裕がいちばん小さくなるところ：920・1120・1240・1400・1560px と、ヘッダーの中の幅が止まる
  // 1560px より広い 1920px（広い画面で伸びるものがあれば、ここで減る）。ほかの確かめの幅（1000・1024・1100・1180・1440px）も見る
  {
    const ROOM = 16;
    const WIDTHS = [920, 1000, 1024, 1100, 1120, 1180, 1240, 1400, 1440, 1560, 1920];
    /** 開く画面と、太字になる項目（ナビのリンクの href、右側のリンクの href） */
    const ROOM_VIEWS = [
      { view: 'home', nav: ['#home'], act: [] },
      { view: 'flow', nav: ['#flow'], act: [] },
      { view: 'updates', nav: ['#updates'], act: [] },
      { view: 'find', nav: ['#find'], act: [] },
      { view: 'watch', nav: ['#watch'], act: [] },
      { view: 'connect', nav: ['#connect'], act: [] },
      { view: 'projects', nav: ['#flow'], act: ['#projects'] },
      { view: 'search', nav: [], act: [] },
      { view: 'about', nav: [], act: ['#about'] },
      { view: 'me', nav: [], act: ['#me'] }
    ];
    const fixture = {
      id: 'm:check-header-room',
      title: '確かめ用の案件（ヘッダーの数字）',
      type: 'system',
      theme: 'other',
      steps: ['検討', '決定'],
      cur: 0,
      events: Array.from({ length: 100 }, (_, i) => ({ date: '2001-01-01', text: `確かめ用の出来事 ${i + 1}` })),
      links: [],
      updateIds: [],
      origin: 'curated',
      updatedAt: '2001-01-01'
    };
    const mattersFile = JSON.stringify({ generatedAt: data.matters ? data.matters.generatedAt : '', items: [...(data.matters ? data.matters.items : []), fixture] });
    const watchState = { matters: [{ id: fixture.id, cur: 0, title: fixture.title }], conds: [], deadlines: [], follow: [], seen: '2000-01-01T00:00:00.000Z' };
    for (const scheme of SCHEMES) {
      const where = `ヘッダーの余裕/${scheme}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width: WIDTHS[0], height: 800 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (new URL(url).pathname.endsWith('/data/matters.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: mattersFile });
        return route.continue();
      });
      // ページを開く前に、ウォッチを置く（画面は、読み込むときに読む）
      await context.addInitScript(w => {
        try {
          localStorage.setItem('yukue.watch', JSON.stringify(w));
        } catch {}
      }, watchState);
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      // 案件のファイルは、起動のあとに届く（必須でないファイル）。ナビの数字が出るまで待つ（出なければ、下の「測る前提」で失敗に数える）
      await page
        .waitForFunction(() => {
          const b = document.querySelector('.hdr .nav a[href="#watch"] .nav-n');
          return !!b && !!b.firstChild && b.firstChild.nodeValue === '99+';
        }, null, { timeout: 30000 })
        .catch(() => undefined);
      for (const v of ROOM_VIEWS) {
        await page.evaluate(view => {
          window.location.hash = view;
        }, v.view);
        await page.waitForSelector(`section.view[data-view="${v.view}"]`);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 800 });
          const h = await page.evaluate(() => {
            const shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
            const nav = document.querySelector('.hdr .nav');
            const act = document.querySelector('.hdr .hdr-act');
            const links = [...nav.querySelectorAll('a')];
            const badge = nav.querySelector('a[href="#watch"] .nav-n');
            // 数字の札の、見える文字（読み上げ用の「件の変化」は除く）
            const label = badge ? [...badge.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.nodeValue).join('').trim() : '';
            const parts = [...act.children].filter(shown);
            const left = Math.min(...parts.map(x => x.getBoundingClientRect().left));
            const right = Math.max(...links.map(a => a.getBoundingClientRect().right));
            const gap = parseFloat(getComputedStyle(document.querySelector('.hdr .hdr-in')).columnGap) || 0;
            return {
              navShown: shown(nav),
              label,
              free: Math.round((left - right - gap) * 10) / 10,
              gap,
              navOver: nav.scrollWidth - nav.clientWidth,
              navBold: links.filter(a => a.hasAttribute('aria-current')).map(a => a.getAttribute('href')),
              actBold: parts.filter(x => x.hasAttribute('aria-current')).map(x => x.getAttribute('href'))
            };
          });
          const at = `${where}/${width}/${v.view}`;
          const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
          check(at, 'ヘッダーの余裕：測る前提（文字のナビが出ていて、ウォッチの数字は「99+」、太字はこの画面の項目）', h.navShown && h.label === '99+' && same(h.navBold, v.nav) && same(h.actBold, v.act), h);
          check(at, `ヘッダーの余裕：ナビと右側のあいだに、すき間のほか ${ROOM}px 以上（数字「99+」、ナビは枠からはみ出さない）`, h.free >= ROOM && h.navOver <= 0, h);
        }
        if (SHOTS && v.view === 'watch') {
          fs.mkdirSync(path.join(SHOTS, 'header-room'), { recursive: true });
          for (const width of WIDTHS) {
            await page.setViewportSize({ width, height: 800 });
            await page.screenshot({ path: path.join(SHOTS, 'header-room', `${width}-${scheme}.png`), clip: { x: 0, y: 0, width, height: 64 } });
          }
        }
      }
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- ホーム：事業と支出先の数は、収集の記録（runs/datasets.json）から。数MBの事業のファイルは読まない。記録が無いとき・読めないとき ---------- */
  {
    const real = data.datasets;
    const realRs = real && real.sources.find(s => s.id === 'rs');
    /** held の無い古い記録（取れた数を事業の数に） */
    const oldRecord = real && realRs ? { ...real, sources: real.sources.map(s => (s.id === 'rs' ? (({ held, refresh, ...rest }) => ({ ...rest, ok: true, fetched: 4321 }))(s) : s)) } : null;
    /** 行政事業レビューの無い記録 */
    const noRs = real ? { ...real, sources: real.sources.filter(s => s.id !== 'rs') } : null;
    for (const [label, reply] of [
      ['ふつう', null],
      ['記録が無い（404）', { status: 404, body: '' }],
      ['記録が読めない（503）', { status: 503, body: 'busy' }],
      ['held の無い古い記録', oldRecord && { status: 200, contentType: 'application/json', body: JSON.stringify(oldRecord) }],
      ['記録に事業が無い', noRs && { status: 200, contentType: 'application/json', body: JSON.stringify(noRs) }]
    ]) {
      if (label !== 'ふつう' && !reply) continue;
      const where = `ホームの数/${label}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
      let fail = !!reply;
      const asked = [];
      await context.route('**/*', route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (url.includes('/data/rs/')) asked.push(url.replace(BASE, ''));
        if (fail && url.includes('/data/runs/datasets.json')) return route.fulfill(reply);
        return route.continue();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      const card = page.locator('#v-home .fig-card').first();
      await card.scrollIntoViewIfNeeded();
      await page.waitForFunction(() => !document.querySelector('#v-home .fig-card[aria-busy="true"]'), null, { timeout: 8000 }).catch(() => undefined);
      const go = await card.locator('a.fig-go').getAttribute('href');
      check(where, '事業と支出先の画面へのリンクは、いつも出す', go === '#projects', go);
      if (!reply) {
        const nums = await card.locator('.fig-n b').allInnerTexts();
        const held = heldOf(real);
        const want = held ? [held.projects, held.payees].filter(n => n != null).map(n => n.toLocaleString('ja-JP')) : [];
        check(where, '数は、収集の記録の取り込んだ数（事業・支出先）', held != null && JSON.stringify(nums) === JSON.stringify(want), { nums, want });
      } else if (reply.status === 404 || reply.status === 503) {
        // 記録が無い（404）ときも、読めない（503）ときも、見に来た人には同じ「読み込めませんでした」の1行と「もう一度読み込む」
        // （運営の言い方「まだ収集の記録にありません」は出さない。0 とも「—」とも書かない）
        await card.locator('.fig-fail').waitFor();
        const said = await card.locator('.fig-fail').innerText();
        check(
          where,
          '読めなかったと、どの画面とも同じ1行で伝え、もう一度読み込める（0 とも「—」とも書かない）',
          said.includes('事業の数を読み込めませんでした。') && !said.includes('まだ収集の記録にありません') && (await card.locator('.fig-fail[data-lf="line"]').getAttribute('role')) === 'status' && (await card.locator('.fig-n').count()) === 0,
          await card.innerText()
        );
        fail = false;
        await card.locator('.fig-fail button:has-text("もう一度読み込む")').click();
        await page.waitForFunction(() => /\d/.test((document.querySelector('#v-home .fig-card .fig-n b') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
        check(where, '「もう一度読み込む」で数が出る', (await card.locator('.fig-n b').allInnerTexts()).every(t => /^[\d,]+$/.test(t)), await card.locator('.fig-n b').allInnerTexts());
      } else if (label === 'held の無い古い記録') {
        const nums = await card.locator('.fig-n b').allInnerTexts();
        check(where, '古い記録でも読める（取れた数を事業の数にし、支出先の数は出さない）', JSON.stringify(nums) === JSON.stringify(['4,321']), nums);
      } else {
        await card.locator('.fig-fail').waitFor();
        check(where, '記録に数が無いと伝える', (await card.locator('.fig-fail').innerText()).includes('事業の数は、収集の記録にありません。') && (await card.locator('.fig-n').count()) === 0, await card.innerText());
      }
      check(where, 'ホームでは、事業と支出先のファイル（数MB）を読み込まない', asked.length === 0, asked);
      check(where, 'ほかの数は、記録が無くても出る', /\d/.test(await page.locator('#v-home .fig-card').nth(1).locator('.fig-n').innerText()), undefined);
      check(where, 'ページのエラーがない', errors.length === 0, errors);
      await context.close();
    }
  }

  /*
   * ---------- ホーム：まとめの見出しは、並ぶ動きの日で（lib/home.ts の briefTitle）。「このまとめについて聞く」は、見出しと同じ日の言い方で聞く
   * （何日も前の動きを「きょう」と呼ばない） ----------
   * 作った場合の文脈：まとめに並ぶ動き（briefing.json の動き。無ければ、はじめの3つの動き）の日を、8日前・きょう・いくつかの日（きょうと3日前）に
   * 置きかえ、まとめの日は、いつもきょうにする（まとめを作った日ではなく、並ぶ動きの日で見出しが決まることを見る）
   */
  for (const [label, ago] of [
    ['8日前の動き', 8],
    ['きょうの動き', 0],
    ['いくつかの日の動き', 'mix']
  ]) {
    const where = `ホームのまとめを聞く/${label}`;
    console.log(`\n== ${where} ==`);
    const dayAgo = n => new Date(NOW_MS + 9 * 3600 * 1000 - n * 86400000).toISOString().slice(0, 10);
    const pinnedDay = jst(new Date(NOW_MS).toISOString()).ymd;
    const known = new Set(data.updates.items.map(u => u.id));
    const items = data.briefing && data.briefing.items.some(i => known.has(i.id)) ? data.briefing.items : data.updates.items.slice(0, 3).map(u => ({ id: u.id }));
    const ids = [...new Set(items.map(i => i.id).filter(id => known.has(id)))].slice(0, 3);
    const dateOf = (id, i) => (ago === 'mix' ? dayAgo(i === 0 ? 0 : 3) : dayAgo(ago));
    const brief = { ...(data.briefing || { method: 'rules' }), items, date: dayAgo(0) };
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.endsWith('/data/briefing.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(brief) });
      if (url.endsWith('/data/updates/latest.json')) {
        const res = await route.fetch();
        const j = await res.json();
        j.items = j.items.map(u => (ids.includes(u.id) ? { ...u, date: dateOf(u.id, ids.indexOf(u.id)) } : u));
        return route.fulfill({ response: res, json: j });
      }
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    await page.waitForSelector('#v-home .brief-item');
    const want = ago === 'mix' ? '最新の動き' : ago === 0 ? 'きょうの動き' : `${forms.dayText(dayAgo(ago), pinnedDay)}の動き`;
    const heading = await page.locator('#homeBriefH').innerText();
    const metas = await page.locator('#v-home .brief-item .brief-m').allInnerTexts();
    // いくつかの日にまたがるときは、行ごとにその動きの日。みな同じ日なら、行に日は出さない（見出しが言う）
    const rowDays = metas.map((m, i) => (ids[i] ? m.includes(forms.dayText(dateOf(ids[i], i), pinnedDay)) : false));
    check(where, '見出しは、並ぶ動きの日で（まとめを作った日ではない）', heading === want && metas.length === ids.length && (ago === 'mix' ? rowDays.every(Boolean) : !rowDays.some(Boolean)), { heading, want, metas });
    await page.click('#v-home .brief-foot button:has-text("このまとめについて聞く")');
    await page.waitForSelector('.dock .msg.user .bub');
    const asked = (await page.locator('.dock .msg.user .bub').last().innerText()).trim();
    check(where, '「このまとめについて聞く」の質問は、見出しと同じ日の言い方', asked === `${want}をまとめて教えて` && (ago === 0 || !asked.includes('きょう')), asked);
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }

  /* ---------- 画面が壊れたとき：本文の場所に知らせを出し、ナビはそのまま使える ---------- */
  {
    const where = '画面が壊れたとき';
    console.log(`\n== ${where} ==`);
    for (const size of SIZES) {
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      // ホームの画面（id が v-home の section）を作るところで、問題を起こす
      await context.addInitScript(() => {
        const set = Element.prototype.setAttribute;
        Element.prototype.setAttribute = function (name, value) {
          if (name === 'id' && value === 'v-home') throw new Error('確かめるために、ホームの画面を作るところで起こした問題');
          return set.call(this, name, value);
        };
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', e => pageErrors.push(String(e)));
      await page.goto(BASE + '#home');
      await page.waitForSelector('#v-failed');
      const box = page.locator('#v-failed .state');
      check(where, `${size.name}：「この画面を表示できませんでした」と、読み込み直すボタン`, (await box.getAttribute('role')) === 'alert' && (await box.locator('h1').innerText()) === 'この画面を表示できませんでした' && (await box.locator('button:has-text("読み込み直す")').count()) === 1, undefined);
      check(where, `${size.name}：ホームにいるときは「ホームへ」を出さない`, (await box.locator('a[href="#home"]').count()) === 0, undefined);
      check(where, `${size.name}：上のナビ（狭い幅は下のタブ）は残る`, size.width >= 920 ? await page.locator('.hdr .nav a[href="#flow"]').isVisible() : await page.locator('.tabbar a[href="#flow"]').isVisible(), undefined);
      if (size.width >= 920) await page.click('.hdr .nav a[href="#flow"]');
      else await page.click('.tabbar a[href="#flow"]');
      await page.waitForSelector('section.view[data-view="flow"]');
      check(where, `${size.name}：ナビで、ほかの画面へ移れる`, (await page.locator('#v-failed').count()) === 0 && (await page.locator('svg.fl g.nd').count()) > 5, undefined);
      check(where, `${size.name}：ページ全体は止まらない`, pageErrors.length === 0, pageErrors);
      await context.close();
    }
  }

  /* ---------- 保存できないとき（保存を止める設定・空きがない）：変えたところでそう言い、「保存しました」と言わない。左下の印から、何が残っていないかと「ファイルに保存」 ---------- */
  {
    const where = '保存できないとき';
    console.log(`\n== ${where} ==`);
    const blockers = {
      // 保存を止める設定：localStorage にふれるだけで断られる
      blocked: () => {
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get() {
            throw new DOMException('The operation is insecure.', 'SecurityError');
          }
        });
      },
      // 空きがない：読めるが、書くと断られる
      full: () => {
        Storage.prototype.setItem = function () {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        };
      }
    };
    const target = data.programs.find(p => p.apply && p.apply.draft && p.status !== 'closed' && !(p.deadline && p.deadline < today));
    for (const [mode, size, scheme] of [
      ['blocked', SIZES[0], 'light'],
      ['blocked', SIZES[1], 'dark'],
      ['full', SIZES[0], 'dark'],
      ['full', SIZES[1], 'light']
    ]) {
      const at = `${mode === 'blocked' ? '保存を止める設定' : '空きがない'}・${size.name}・${scheme}`;
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP', acceptDownloads: true });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      await context.addInitScript(blockers[mode]);
      // 作った場合で確かめるあいだは、そのページになる（申請の準備）
      let page = await context.newPage();
      const mainPage = page;
      const pageErrors = [];
      page.on('pageerror', e => pageErrors.push(String(e)));
      const go = async view => {
        await page.evaluate(v => (window.location.hash = v), view);
        await page.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
      };
      await page.goto(BASE + '#me');
      await page.waitForSelector('section.view[data-view="me"]');
      check(where, `${at}：何も変えないうちは、印を出さない`, (await page.locator('.keep-mark').count()) === 0 && (await page.locator('.keep-note').count()) === 0, undefined);
      await page.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
      await page.waitForSelector('.keep-mark');
      const me = await page.locator('#v-me').innerText();
      check(
        where,
        `${at}：マイページ：設定のところで、保存できていないと言い、「保存しました」と言わない`,
        (await page.locator('#v-me .keep-note').innerText()).includes('この設定は、このブラウザーに保存できていません。このタブを閉じると消えます。') && !me.includes('保存しました') && (await page.locator('#v-me .keep-note button:has-text("ファイルに保存")').count()) === 1,
        me.slice(0, 300)
      );
      check(where, `${at}：保存する場所の欄も、いまは保存できていないと言う`, (await page.locator('#v-me .fd-store-p').innerText()).includes('いまは、このブラウザーに保存できていません（設定）'), await page.locator('#v-me .fd-store-p').innerText());
      // 左下の小さな印：押すと、何が残っていないかと「ファイルに保存」
      const mark = page.locator('.keep-mark');
      check(where, `${at}：左下の印「保存できていません」（はじめは閉じている）`, (await mark.innerText()).includes('保存できていません') && (await mark.getAttribute('aria-expanded')) === 'false' && (await page.locator('.keep-pane').isHidden()), undefined);
      const box = await mark.boundingBox();
      const tabTop = size.width < 920 ? await page.locator('.tabbar').evaluate(e => e.getBoundingClientRect().top) : size.height;
      check(where, `${at}：印は画面の中で、下のタブにかからない`, !!box && box.x >= 0 && box.y + box.height <= tabTop + 0.5, { box, tabTop });
      await mark.click();
      const pane = await page.locator('.keep-pane').innerText();
      check(where, `${at}：印を押すと、何が残っていないかと「ファイルに保存」`, (await mark.getAttribute('aria-expanded')) === 'true' && pane.includes('保存できていないもの：設定') && (await page.locator('.keep-pane button:has-text("ファイルに保存")').count()) === 1, pane);
      /** フォーカスのある所：印か、開いた中の「ファイルに保存」か */
      const focusAt = () =>
        page.evaluate(() => {
          const a = document.activeElement;
          if (!a) return '';
          if (a.classList.contains('keep-mark')) return 'mark';
          return a.closest('.keep-pane') && a.textContent.trim() === 'ファイルに保存' ? 'save' : a.tagName + ':' + a.textContent.trim().slice(0, 20);
        });
      check(where, `${at}：印を押して開くと、フォーカスは中の「ファイルに保存」へ`, (await focusAt()) === 'save', await focusAt());
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `unsaved-${mode}-${size.name}-${scheme}.png`) });
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.keep-pane button:has-text("ファイルに保存")')]);
      const saved = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
      check(where, `${at}：印からファイルに保存すると、このタブの中身が入る`, saved.app === 'yukue' && saved.profile.kind === 'biz' && /^yukue-settings-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());
      check(where, `${at}：保存したことを、印の中で言う`, (await page.locator('.keep-pane .keep-msg').innerText()).startsWith('ファイルに保存しました'), await page.locator('.keep-pane .keep-msg').innerText());
      await page.keyboard.press('Escape');
      check(where, `${at}：Esc で閉じ、印にフォーカスを戻す`, (await page.locator('.keep-pane').isHidden()) && (await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('keep-mark'))), undefined);
      // キーボードだけで：Enter で開くと中へ。印と「ファイルに保存」は、Tab で隣どうし（開いた中身は、文書の順で印のすぐあと）
      await page.keyboard.press('Enter');
      const kOpen = await focusAt();
      await page.keyboard.press('Shift+Tab');
      const kBack = await focusAt();
      await page.keyboard.press('Tab');
      const kNext = await focusAt();
      check(where, `${at}：キーボード：Enter で開くと「ファイルに保存」へ。Shift+Tab で印、Tab でまた「ファイルに保存」`, kOpen === 'save' && kBack === 'mark' && kNext === 'save', { kOpen, kBack, kNext });
      await page.keyboard.press('Escape');
      // 開いたまま、キーボードでページの部品へもどると閉じる（開いた中身が、フォーカスした所を隠さない）
      await page.keyboard.press('Enter');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Shift+Tab');
      const left = await page.evaluate(() => ({
        out: !!document.activeElement && document.activeElement !== document.body && !document.activeElement.closest('.keep'),
        hidden: document.querySelector('.keep-pane').hidden,
        expanded: document.querySelector('.keep-mark').getAttribute('aria-expanded')
      }));
      check(where, `${at}：開いたまま、キーボードでページの部品へ移ると閉じる（開いた中身が、フォーカスした所を隠さない）`, left.out && left.hidden && left.expanded === 'false', left);
      // ウォッチ：足したところで言う
      await go('watch');
      const watchedId = ((await page.locator('#v-watch .w-start button[id^="wa-"]').first().getAttribute('id')) || '').slice(3);
      await page.locator('#v-watch .w-start button[id^="wa-"]').first().click();
      await page.waitForSelector('#v-watch .keep-note');
      check(where, `${at}：ウォッチ：保存できていないと言う`, (await page.locator('#v-watch .keep-note').innerText()).includes('ウォッチは、このブラウザーに保存できていません。') && !(await page.locator('#v-watch').innerText()).includes('保存しました'), undefined);
      await mark.click();
      check(where, `${at}：印の中は、設定・ウォッチ`, (await page.locator('.keep-pane').innerText()).includes('保存できていないもの：設定・ウォッチ'), await page.locator('.keep-pane').innerText());
      await mark.click();
      // 政策の動き：押した「ウォッチする」が「ウォッチ中（このタブだけ）」になり、すぐあとに1行と「ファイルに保存」（ボタンの説明として読み上げる）
      {
        await go('updates');
        // まだウォッチしていない項目（押すと「ウォッチ中」の印が付くので、id で押さえておく）
        const rowId = await page.locator('#v-updates article.up:not(:has(.w-on))').first().getAttribute('id');
        const row = page.locator(`[id="${rowId}"]`);
        await row.locator('.up-h').click();
        const wb = row.locator('.up-acts button[aria-pressed="false"]:has-text("ウォッチする")').first();
        await wb.click();
        const wbNow = row.locator('.up-acts button[aria-pressed="true"]').first();
        const label = ((await wbNow.innerText().catch(() => '')) || '').trim();
        const desc = await wbNow.getAttribute('aria-describedby').catch(() => null);
        const descText = desc ? await page.locator(`[id="${desc}"]`).innerText().catch(() => '') : '';
        const note = row.locator('.up-acts .keep-note.keep-in');
        check(
          where,
          `${at}：政策の動き：押したボタンは「ウォッチ中（このタブだけ）」。すぐあとに、保存できていないと1行と「ファイルに保存」`,
          label === 'ウォッチ中（このタブだけ）' && descText === 'ウォッチの変更は、このブラウザーに保存できていません。このタブを閉じると消えます。' && (await note.locator('button:has-text("ファイルに保存")').count()) === 1,
          { label, descText }
        );
        // 同じ並びのほかのボタン（お金の流れで見る など）より後ろ、並びの最後の行に、幅いっぱいで出す
        const order = await row.locator('.up-acts').evaluate(el => {
          const kids = [...el.children].filter(c => c.getClientRects().length);
          const n = el.querySelector('.keep-note');
          const nb = n.getBoundingClientRect();
          const cs = getComputedStyle(el);
          const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          return { last: kids.every(c => c === n || c.getBoundingClientRect().bottom <= nb.top + 1), full: Math.abs(nb.width - inner) <= 2, w: nb.width, inner };
        });
        check(where, `${at}：政策の動き：その1行は、ボタンの並びの最後の行に幅いっぱいで出る`, order.last && order.full, order);
        if (SHOTS) await row.screenshot({ path: path.join(SHOTS, `unsaved-watch-button-${mode}-${size.name}-${scheme}.png`) });
      }
      // 政策の動き：同じ並びの2つのボタン（「ウォッチする」「締切をウォッチ」）を押しても、知らせと「ファイルに保存」は並びの最後に1つだけ。
      // 「（このタブだけ）」は、押したかどうかではなく、保存されている中身とのちがいで決まる（閉じて開き直しても、画面を離れてもどっても同じ）
      {
        // データの日より先に締切のある動きが無ければ、締切のある実際の動きを写して締切を10日あとにしたもの（cases.cjs の deadlineUpdate）を答える、
        // 同じ保存の止め方の、作った場合の文脈で見る
        const twoReal = cases.real(data.updates.items.find(u => !u.noise && u.deadline && u.deadline >= today));
        const twoC = twoReal ? null : cases.deadlineUpdate(data, today, 10);
        const two = twoReal || (twoC && twoC.item);
        cases.ran(where, `${at}：政策の動き：2つのボタン（ウォッチする・締切をウォッチ）を押しても、1行は1つ`, two, `${today} より先に締切のある動きが、データに無い`, twoC && twoC.from);
        const twoOwn = twoC ? await cases.open(browser, BASE, { files: twoC.files, init: blockers[mode], options: { viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' } }) : null;
        if (twoOwn) {
          page = twoOwn.page;
          page.on('pageerror', e => pageErrors.push(String(e)));
          await page.goto(BASE + '#home');
          await page.waitForSelector('section.view[data-view="home"]');
        }
        if (!two) check(where, `${at}：政策の動き：2つのボタン（作った場合）：データから、作るもとの動きが見つかる`, false, undefined);
        if (two) {
          await go('updates');
          await upFill(page, two.title);
          const row = page.locator(`[id="up-${two.id}"]`);
          const openRow = async () => {
            if (!(await row.locator('.up-body').count())) await row.locator('.up-h').click();
          };
          await openRow();
          for (const name of ['ウォッチする', '締切をウォッチ']) {
            const b = row.locator(`.up-acts button[aria-pressed="false"]:has-text("${name}")`);
            if (await b.count()) await b.first().click();
          }
          const look = async () => ({
            labels: (await row.locator('.up-acts button[aria-pressed="true"]').allInnerTexts()).map(t => t.trim()),
            notes: await row.locator('.up-acts .keep-note').count(),
            saves: await row.locator('.up-acts button:has-text("ファイルに保存")').count()
          });
          const want = v => v.labels.length === 2 && v.labels.every(l => l === 'ウォッチ中（このタブだけ）') && v.notes === 1 && v.saves === 1;
          const v1 = await look();
          check(where, `${at}：政策の動き：同じ並びの2つを押しても、保存できていない1行と「ファイルに保存」は1つだけ`, want(v1), v1);
          await row.locator('.up-h').click();
          // たたんだ行の印も、開いた中のボタンと同じく「（このタブだけ）」と朱の点
          const badge = { text: (await row.locator('.up-hw .w-on').innerText()).trim(), dot: await row.locator('.up-hw .w-on .keep-dot').count() };
          check(where, `${at}：政策の動き：たたんだ行の印も「ウォッチ中（このタブだけ）」`, badge.text === 'ウォッチ中（このタブだけ）' && badge.dot === 1, badge);
          await openRow();
          const v2 = await look();
          check(where, `${at}：政策の動き：項目を閉じて開き直しても「ウォッチ中（このタブだけ）」と1行のまま`, want(v2), v2);
          await go('home');
          await go('updates');
          await upFill(page, two.title);
          await openRow();
          const v3 = await look();
          check(where, `${at}：政策の動き：ほかの画面へ行ってもどっても同じ`, want(v3), v3);
          if (SHOTS) await row.screenshot({ path: path.join(SHOTS, `unsaved-watch-two-${mode}-${size.name}-${scheme}.png`) });
          await upFill(page, '');
        }
        if (twoOwn) {
          await twoOwn.context.close();
          page = mainPage;
        }
      }
      // お金の流れ：「この分野の補助金を待ち受ける」を押すと、チェックの印のかわりに朱の点と「（このタブだけ）」。すぐあとに1行と「ファイルに保存」
      {
        await go('flow/social');
        await page.click('.detail button.qbtn:has-text("この分野の補助金を待ち受ける")');
        await page.waitForSelector('.detail .chk li');
        const li = page.locator('.detail .chk li').first();
        const line = (await li.innerText()).replace(/\s+/g, '');
        const link = page.locator('.detail .chk li button.lnk');
        const desc = await link.getAttribute('aria-describedby');
        check(
          where,
          `${at}：お金の流れ：待ち受けは「（このタブだけ）」と言い、チェックの印を出さない。すぐあとに1行と「ファイルに保存」。フォーカスは「ウォッチで見る」`,
          line === '「社会保障の補助金」を待ち受けています（このタブだけ）。ウォッチで見る' &&
            !(await li.getAttribute('class')) &&
            (await li.locator('.keep-dot').count()) === 1 &&
            !!desc &&
            (await page.locator(`[id="${desc}"]`).innerText()) === 'この待ち受けは、このブラウザーに保存できていません。このタブを閉じると消えます。' &&
            (await page.locator('.detail .keep-note button:has-text("ファイルに保存")').count()) === 1 &&
            (await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim())) === 'ウォッチで見る',
          line
        );
        if (SHOTS) await page.locator('.detail').screenshot({ path: path.join(SHOTS, `unsaved-flow-stand-${mode}-${size.name}-${scheme}.png`) });
        await go('updates');
        await go('flow/social');
        await page.waitForSelector('.detail .chk li');
        const back = (await page.locator('.detail .chk li').first().innerText()).replace(/\s+/g, '');
        check(
          where,
          `${at}：お金の流れ：ほかの画面へ行ってもどっても「（このタブだけ）」と1行・「ファイルに保存」のまま`,
          back === '「社会保障の補助金」を待ち受けています（このタブだけ）。ウォッチで見る' && (await page.locator('.detail .keep-note').count()) === 1 && (await page.locator('.detail .keep-note button:has-text("ファイルに保存")').count()) === 1,
          back
        );
      }
      // チャット：答えで足したのに保存できないときは、知らせる約束をせず、保存できなかったと言い、答えの下に「ファイルに保存」
      {
        const dockOpen = async () => {
          if (await page.locator('#shell.dock-open').count()) return;
          if (size.width < 760) await page.click('.tabbar button');
          else await page.click('.hdr .btn-ai');
          await page.waitForSelector('#shell.dock-open');
        };
        const askDock = async q => {
          await dockOpen();
          const before = await page.locator('.dock .msg.ai').count();
          await page.fill('#q', q);
          await page.keyboard.press('Enter');
          await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelector('.dock .msgs[aria-busy="false"]'), before, { timeout: 15000 });
          const last = page.locator('.dock .msg.ai').last();
          return { text: await last.locator('.bub').last().innerText(), save: await last.locator('.keep-chat button:has-text("ファイルに保存")').count() };
        };
        const NOT_STORED = 'ただし、このブラウザーに保存できませんでした。このタブを閉じると消えます。';
        // かぶさって開いているあいだは、左下の印にも触れない（うしろの画面と同じ）
        if (size.width < 1180) {
          await dockOpen();
          const k = await page.evaluate(() => [...document.querySelectorAll('.keep, .keep-float')].map(el => el.inert));
          check(where, `${at}：チャット：かぶさって開いているあいだ、左下の印にも触れない（inert）`, k.length === 2 && k.every(Boolean), k);
        }
        const mt = data.matters && data.matters.items.find(x => x.id !== watchedId && x.title);
        if (mt) {
          const a = await askDock(`「${mt.title}」が決まったら教えて`);
          check(
            where,
            `${at}：チャット：案件を足したのに保存できないときは「ウォッチとホームに出します」と言わず、保存できなかったと言い、答えの下に「ファイルに保存」`,
            a.text.startsWith(`ウォッチに足しました：「${mt.title}」`) && a.text.endsWith(NOT_STORED) && !a.text.includes('ウォッチとホームに出します') && a.save === 1,
            a
          );
          if (SHOTS) await page.locator('.dock').screenshot({ path: path.join(SHOTS, `unsaved-chat-${mode}-${size.name}-${scheme}.png`) });
          // もう一度頼む：すでにウォッチしているが、このタブの中だけ。知らせる約束は言わない
          const a2 = await askDock(`「${mt.title}」が決まったら教えて`);
          check(
            where,
            `${at}：チャット：もう一度頼んでも（すでにウォッチしている）、このタブの中だけなら約束を言わず、保存できなかったと言い、「ファイルに保存」`,
            a2.text.startsWith(`「${mt.title}」は、すでにウォッチしています。`) && a2.text.endsWith(NOT_STORED) && !a2.text.includes('ウォッチとホームに出します') && a2.save === 1,
            a2
          );
        } else skip(where, `${at}：チャット：案件を足したのに保存できないとき`, 'データに、ウォッチしていない案件が無い');
        const b = await askDock('省エネの補助金が出たら教えて');
        check(where, `${at}：チャット：待ち受けも同じ`, b.text.startsWith('待ち受けに足しました：「省エネの補助金」') && b.text.endsWith(NOT_STORED) && !b.text.includes('ウォッチとホームに出します') && b.save === 1, b);
        const b2 = await askDock('省エネの補助金を待ち受けたい');
        check(
          where,
          `${at}：チャット：近い条件で待ち受けているときも、このタブの中だけなら同じ`,
          b2.text.startsWith('すでに、近い条件で待ち受けています：「省エネの補助金」') && b2.text.endsWith(NOT_STORED) && !b2.text.includes('ウォッチとホームに出します') && b2.save === 1,
          b2
        );
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      }
      // 制度をさがす：「例でためす」と「締切をウォッチ」の画面でも言う（保存できていないものの呼び名を並べる）
      await go('find');
      check(where, `${at}：制度をさがす：設定・ウォッチは保存できていないと言う`, (await page.locator('#v-find .keep-note').innerText()).includes('設定・ウォッチは、このブラウザーに保存できていません。このタブを閉じると消えます。'), await page.locator('#v-find .keep-note').innerText().catch(() => ''));
      // 申請の準備：段階を進めたところで言う。データの日に受付中で下書きのある制度が無ければ、作った制度を答える、
      // 同じ保存の止め方の、作った場合の文脈で（scripts/lib/cases.cjs）
      const applyC = cases.real(target) ? null : cases.openDraftProgram(data, today);
      const applyT = applyC ? applyC.item : target;
      cases.ran(where, `${at}：申請の準備：保存できていないと言う`, applyT, `${today} に受付中で下書きのある制度が、データに無い`, applyC && applyC.from);
      const own = applyC ? await cases.open(browser, BASE, { files: applyC.files, init: blockers[mode], options: { viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' } }) : null;
      if (own) {
        page = own.page;
        page.on('pageerror', e => pageErrors.push(String(e)));
        await page.goto(BASE + '#me');
        await page.waitForSelector('section.view[data-view="me"]');
      }
      {
        await go('apply/' + applyT.id);
        await page.click('#v-apply .life button >> nth=1');
        await page.waitForSelector('#v-apply .keep-note');
        check(where, `${at}：申請の準備：この準備の記録は保存できていないと言う`, (await page.locator('#v-apply .keep-note').innerText()).includes('この準備の記録は、このブラウザーに保存できていません。'), undefined);
      }
      if (own) {
        await own.context.close();
        page = mainPage;
      }
      // キーボードで進んだ先が、左下の印に隠れない（ページの下は印の分あけ、それでも重なったら見える所まで動かす）
      {
        await go('updates');
        await page.evaluate(() => {
          window.scrollTo(0, 0);
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        });
        const under = [];
        for (let i = 0; i < 60; i++) {
          await page.keyboard.press('Tab');
          const r = await page.evaluate(async () => {
            await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
            const el = document.activeElement;
            const mk = document.querySelector('.keep-mark');
            if (!el || el === document.body || !mk || el.closest('.keep, .keep-float, .hdr, .tabbar, .dock')) return null;
            const a = el.getBoundingClientRect();
            const b = mk.getBoundingClientRect();
            return a.bottom > b.top && a.top < b.bottom && a.right > b.left && a.left < b.right ? (el.textContent || el.tagName).trim().slice(0, 24) : null;
          });
          if (r) under.push(r);
        }
        check(where, `${at}：キーボードで進んだ先（60か所）が、左下の印に隠れない`, under.length === 0, under);
      }
      const m = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(where, `${at}：横にはみ出さない`, m <= 0, m);
      check(where, `${at}：ページは止まらない`, pageErrors.length === 0, pageErrors);
      await context.close();
    }
  }

  /* ---------- 同じブラウザーのタブ：書きかえはほかのタブにも出る。知らせが届いていないタブは、保存されている中身が見ていたものと
     ちがえば、まず画面をそれにして、押した操作はしない（前の画面に向けた操作を、いまの中身にしない）。足すだけの操作は、読み直して重ねる。
     「すべて消す」はほかのタブに届き、知らせが届いていないタブで押しても、消したものは戻らない ---------- */
  {
    const where = 'ほかのタブ';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    // 申請の準備のタブ（G）の、受付中で下書きのある制度。データの日に無ければ、作った制度を、この文脈の制度のファイルに足して答える
    // （scripts/lib/cases.cjs。タブどうしが同じ保存を使うので、G だけを別の文脈にはできない。ほかのタブの確かめは、制度の一覧によらない）
    const gReal = cases.real(data.programs.find(p => p.apply && p.apply.draft && p.status !== 'closed' && !(p.deadline && p.deadline < today)));
    const gCase = gReal ? null : cases.openDraftProgram(data, today);
    await context.route('**/*', cases.serve(BASE, gCase ? gCase.files : {}));
    const open = async (view, deaf = false) => {
      const p = await context.newPage();
      // deaf：ほかのタブからの知らせ（storage）が、まだ届いていないタブ
      if (deaf) await p.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
      await p.goto(BASE + '#' + view);
      await p.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
      return p;
    };
    const go = async (p, view) => {
      await p.evaluate(v => (window.location.hash = v), view);
      await p.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
    };
    const stored = (p, key) => p.evaluate(k => JSON.parse(localStorage.getItem('yukue.' + k) || 'null'), key);
    /** しなかった操作の1行（components/Unsaved.tsx の STALE_LINE） */
    const STALE = 'ほかのタブで内容が変わったので、いまの内容を表示しました。もう一度操作してください。';
    /** 画面の左下の1行（その場所に1行がない操作のとき） */
    const floatSaid = p => p.locator('.keep-float .keep-stale-t').allInnerTexts();
    const kindOf = p => p.evaluate(() => {
      const b = document.querySelector('#v-me .chips[aria-labelledby="l-kind"] button[aria-pressed="true"]');
      return b ? b.textContent : '';
    });
    const a = await open('me');
    const b = await open('me');
    const c = await open('me', true);
    const errors = [];
    const watchErrors = p => p.on('pageerror', e => errors.push(String(e)));
    for (const p of [a, b, c]) watchErrors(p);
    // サーバーにつないでいない作りでは、AIに送る切りかえは出さない（送る先がない）。出していない切りかえの名前も言わない
    {
      const me = await a.locator('#v-me').innerText();
      check(where, 'サーバーなし：マイページに「設定の要約をAIに送る」を出さず、外に出ないと言う（出していない切りかえの名前は言わない）', (await a.locator('#pf-ai').count()) === 0 && me.includes('このサイトはAIのサーバーにつないでいないので、設定がこのブラウザーの外に出ることはありません。') && !me.includes('設定の要約をAIに送る'), undefined);
    }
    await a.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
    await b.waitForFunction(() => !!document.querySelector('#v-me .chips[aria-labelledby="l-kind"] button[aria-pressed="true"]'), null, { timeout: 5000 }).catch(() => undefined);
    check(where, '1つのタブで変えた設定は、ほかのタブにも出る', (await kindOf(b)) === '事業者', await kindOf(b));
    await b.selectOption('#pf-pref', '北海道');
    await a.waitForFunction(() => document.querySelector('#pf-pref') && document.querySelector('#pf-pref').value === '北海道', null, { timeout: 5000 }).catch(() => undefined);
    check(where, 'もう1つのタブで変えた項目も、もとのタブに出る（立場はそのまま）', (await a.locator('#pf-pref').inputValue()) === '北海道' && (await kindOf(a)) === '事業者', await a.locator('#pf-pref').inputValue());
    // 知らせが届いていないタブ（C）：はじめに押すと、保存されている中身を出すだけ（書かない）。それを見てから押すと、その中身に重ねて書く
    check(where, '（確かめの前提）知らせが届いていないタブは、まだ前のまま', (await kindOf(c)) === '', await kindOf(c));
    const pf0 = await stored(c, 'profile');
    await c.click('#v-me .chips[aria-labelledby="l-kind"] button:has-text("個人")');
    check(
      where,
      '知らせが届いていないタブで押すと、まず保存されている中身を出し（事業者・北海道）、押した操作はしない',
      JSON.stringify(await stored(c, 'profile')) === JSON.stringify(pf0) && (await kindOf(c)) === '事業者' && (await c.locator('#pf-pref').inputValue()) === '北海道',
      { kind: await kindOf(c), stored: await stored(c, 'profile') }
    );
    /** 設定の欄のいちばん下の1行（「保存しました」と、操作した項目が画面から消えたときの「しなかった」の1行） */
    const pfSaid = p => p.locator('#v-me section[aria-labelledby="fd-pf-h"] p.f-save').innerText();
    /** 設定の欄の「しなかった」の1行と、その場所（操作した項目の data-stale-at。欄のいちばん下なら bottom） */
    const pfLine = p =>
      p.evaluate(() =>
        [...document.querySelectorAll('#v-me section[aria-labelledby="fd-pf-h"] .keep-stale-t')].map(t => {
          const box = t.parentElement;
          const prev = box.previousElementSibling;
          const own = box.closest('[data-stale-at]');
          const at = box.classList.contains('f-save') ? 'bottom' : prev && prev.hasAttribute('data-stale-at') ? prev.getAttribute('data-stale-at') : own ? own.getAttribute('data-stale-at') : '?';
          return `${at}:${t.textContent}`;
        })
      );
    {
      const said = await pfLine(c);
      check(
        where,
        'しなかったことを、押した項目（立場）のすぐ下で1行で言う（「保存しました」とは言わない）',
        JSON.stringify(said) === JSON.stringify([`kind:${STALE}`]) && (await pfSaid(c)) === '' && (await c.locator('.keep-float .keep-stale-t').count()) === 0,
        said
      );
      if (SHOTS) await c.locator('#v-me section[aria-labelledby="fd-pf-h"]').screenshot({ path: path.join(SHOTS, 'tabs-stale-me-1440.png') });
    }
    await c.click('#v-me .chips[aria-labelledby="l-kind"] button:has-text("個人")');
    const pf1 = await stored(c, 'profile');
    check(where, 'それを見てから押すと書く。ほかのタブの値（都道府県）は消さない', pf1 && pf1.kind === 'person' && pf1.pref === '北海道', pf1);
    check(where, '書いたら、その1行は消え、「保存しました」', (await pfSaid(c)) === 'このブラウザーに保存しました' && (await c.locator('#v-me .keep-stale-t').count()) === 0, await pfSaid(c));
    // ウォッチ：A で足すと B に出る。C の「追う分野」は、はじめは中身を出すだけ。足すだけの操作（案件を足す）は、読み直して重ねる
    await go(a, 'watch');
    await go(b, 'watch');
    await go(c, 'watch');
    const mid = (await a.locator('#v-watch .w-start button[id^="wa-"]').first().getAttribute('id')).slice(3);
    await a.click(`[id="wa-${mid}"]`);
    await b.waitForFunction(() => !document.querySelector('#v-watch .w-start'), null, { timeout: 5000 }).catch(() => undefined);
    check(where, 'ウォッチ：1つのタブで足した案件は、ほかのタブにも出る', (await b.locator('#v-watch .w-start').count()) === 0, undefined);
    const follow = name => c.locator(`#w-follow .chips[aria-label="追う分野"] button:has-text("${name}")`);
    await follow('社会保障').click();
    const w0 = await stored(c, 'watch');
    check(where, 'ウォッチ：知らせが届いていないタブで押すと、まず足された案件を出し、追う分野は変えない', w0 && w0.matters.map(x => x.id).join() === mid && w0.follow.length === 0 && (await c.locator('#v-watch .w-start').count()) === 0, w0);
    check(where, 'ウォッチ：しなかったことを、画面の左下に1行で言う（その場所に1行がない操作）', JSON.stringify(await floatSaid(c)) === JSON.stringify([STALE]), await floatSaid(c));
    if (SHOTS) await c.screenshot({ path: path.join(SHOTS, 'tabs-stale-float-1440.png') });
    await follow('社会保障').click();
    const w1 = await stored(c, 'watch');
    check(where, 'ウォッチ：それを見てから押すと書く。ほかのタブの案件は消さない', w1 && w1.matters.map(x => x.id).join() === mid && w1.follow.length === 1, w1);
    check(where, 'ウォッチ：書いたら、左下の1行は消える', (await floatSaid(c)).length === 0, await floatSaid(c));

    // 「すべて消す」の前に、知らせが届かないタブを3つ開いておく（それぞれ、消す前の画面のまま押す）：
    // E：マイページで「個人」をえらんだまま／F：政策の動きで「ウォッチ中」を出したまま／G：申請の準備で答えを書いたまま
    const e = await open('me', true);
    const f = await open('updates', true);
    const target = gReal || gCase.item;
    cases.ran(where, '申請の準備（G）：知らせが届いていないタブで書いた答え', target, `${today} に受付中で下書きのある制度が、データに無い`, gCase && gCase.from);
    const g = await open('apply/' + target.id, true);
    for (const p of [e, f, g]) if (p) watchErrors(p);
    check(where, '（確かめの前提）E は「個人」をえらんでいる', (await kindOf(e)) === '個人', await kindOf(e));
    const fRow = f.locator('#v-updates article.up').first();
    await fRow.locator('.up-h').click();
    const fBtn = fRow.locator('.up-acts button[aria-pressed]').first();
    if ((await fBtn.getAttribute('aria-pressed')) !== 'true') await fBtn.click();
    check(where, '（確かめの前提）F は「ウォッチ中」を出している', (await fBtn.getAttribute('aria-pressed')) === 'true' && (await fBtn.innerText()).trim() === 'ウォッチ中', await fBtn.innerText());
    const ANS = '自家焙煎のコーヒー豆を、店頭とオンラインで販売しています。';
    if (g) {
      await g.click('#v-apply .life button:has-text("下書き")');
      await g.fill('#aq1', ANS);
      check(where, '（確かめの前提）G は答えを書いた（保存もした）', (await g.locator('#aq1').inputValue()) === ANS && JSON.stringify(await stored(g, 'apps')).includes(ANS), undefined);
      // A でもう1つの答えを変えると、G は知らせが届いていないまま。G でひな形の下書きを押すと、書かずに、押したところ（下書きの知らせの行）で1行。
      // それを見てから押すと、全部の欄を1回で書く
      const rec = async () => ((await stored(g, 'apps')) || {})[target.id] || null;
      const Q2 = ['常連のお客さまが増え、焙煎の量が足りません。', '焙煎機を入れかえ、量を2倍にします。', '通販の注文に、すぐ応えられるようにします。'];
      await go(a, 'apply/' + target.id);
      await a.fill('#aq2', Q2[0]);
      await g.evaluate(() => {
        const set = Storage.prototype.setItem;
        window.__writes = [];
        Storage.prototype.setItem = function (k, v) {
          window.__writes.push(k);
          return set.call(this, k, v);
        };
      });
      const gStatus = () => g.locator('#v-apply .apply-card [role="status"]').first().innerText();
      await g.click('#v-apply button:has-text("ひな形で下書きを作る")');
      const r0 = await rec();
      check(
        where,
        '下書き：知らせが届いていないタブでひな形を押すと、書かずに、いまの答えを出し、押したところで1行（「作りました」と言わない）',
        (await gStatus()) === STALE && r0 && Object.values(r0.draft || {}).every(v => !v) && (await g.locator('#aq2').inputValue()) === Q2[0] && (await floatSaid(g)).length === 0,
        { said: await gStatus(), draft: r0 && r0.draft }
      );
      if (SHOTS) await g.locator('#v-apply .apply-card').screenshot({ path: path.join(SHOTS, 'tabs-stale-draft-1440.png') });
      await g.evaluate(() => (window.__writes = []));
      await g.click('#v-apply button:has-text("ひな形で下書きを作る")');
      const r1 = await rec();
      const writes = await g.evaluate(() => window.__writes.filter(k => k === 'yukue.apps').length);
      check(
        where,
        '下書き：それを見てから押すと、全部の欄を1回で書く（1行は消える）',
        (await gStatus()).startsWith('ひな形で下書きを作りました') && r1 && target.apply.draft.parts.every(x => (r1.draft || {})[x.id]) && r1.q2 === Q2[0] && writes === 1 && (await g.locator('#v-apply .keep-stale-t').count()) === 0,
        { said: await gStatus(), writes, draft: r1 && Object.keys(r1.draft || {}) }
      );
      // 打った1字：A でまた変える。G で1字打つと、保存されている記録にその欄だけ重ねる（A の答えも、下書きも残る。1行は出さない）
      await a.fill('#aq2', Q2[1]);
      await g.locator('#aq1').press('End');
      await g.keyboard.type('x');
      const r2 = await rec();
      check(
        where,
        '打った1字は落とさない：知らせが届いていないタブで打っても、その欄だけを、いまの記録に重ねる（ほかのタブの答えも下書きも残る）',
        r2 && r2.q1 === ANS + 'x' && r2.q2 === Q2[1] && target.apply.draft.parts.every(x => (r2.draft || {})[x.id]) && (await g.locator('#aq1').inputValue()) === ANS + 'x' && (await g.locator('#aq2').inputValue()) === Q2[1] && (await g.locator('#v-apply .keep-stale-t').count()) === 0,
        r2 && { q1: r2.q1, q2: r2.q2 }
      );
      // 貼りつけた文も同じ
      await a.fill('#aq2', Q2[2]);
      await g.locator('#aq1').selectText();
      await g.keyboard.insertText(ANS);
      const r3 = await rec();
      check(where, '貼りつけた文も落とさない（ほかのタブの答えは残る）', r3 && r3.q1 === ANS && r3.q2 === Q2[2] && (await g.locator('#aq1').inputValue()) === ANS, r3 && { q1: r3.q1, q2: r3.q2 });
      // 段階：A が「提出」まで進めた。G は知らせが届いていないまま、答えを打ちつづける。打っている欄は消えず（段階は G のまま）、どの字も落ちない
      await a.click('#v-apply .life button:has-text("提出")');
      check(where, '（確かめの前提）A は「提出」の段階にした', ((await rec()) || {}).step === 3, (await rec()) && (await rec()).step);
      await g.locator('#aq1').press('End');
      await g.keyboard.type('こんにちは');
      const r4 = await rec();
      const gNow = await g.evaluate(() => ({
        focus: document.activeElement ? document.activeElement.id : '',
        cur: (document.querySelector('#v-apply .life [aria-current="step"]') || {}).textContent || '',
        lines: document.querySelectorAll('#v-apply .keep-stale-t').length + document.querySelectorAll('.keep-float .keep-stale-t').length
      }));
      check(
        where,
        'ほかのタブが段階を進めていても、打っている欄は消えず、続けて打った字も落ちない（段階は打っているタブのまま。1行は出さない）',
        r4 && r4.q1 === ANS + 'こんにちは' && r4.step === 2 && r4.q2 === Q2[2] && (await g.locator('#aq1').inputValue()) === ANS + 'こんにちは' && gNow.focus === 'aq1' && gNow.cur === '下書き' && gNow.lines === 0,
        { q1: r4 && r4.q1, step: r4 && r4.step, gNow }
      );
    }

    // A で「すべて消す」
    await go(a, 'me');
    await a.click('#v-me .fd-store button:has-text("すべて消す")');
    await a.click('#v-me .fd-store button:has-text("もう一度押すと、すべて消えます")');
    await b.waitForFunction(() => !!document.querySelector('#v-watch .w-start'), null, { timeout: 5000 }).catch(() => undefined);
    check(where, '「すべて消す」は、ほかのタブの画面からも消える', (await b.locator('#v-watch .w-start').count()) === 1 && (await b.locator('#w-follow button[aria-pressed="true"]').count()) === 0, undefined);
    /** 保存されている、設定・申請の準備・ウォッチ（「AIに聞く」の開け閉めは、ここでは見ない） */
    const nothing = p => p.evaluate(() => ['yukue.profile', 'yukue.apps', 'yukue.watch'].filter(k => localStorage.getItem(k) !== null));

    // E：消したことを知らないまま、えらんである「個人」を押す。何も書かず、消したあとの画面（何もえらんでいない）になる
    check(where, '（確かめの前提）E は、まだ消す前の画面', (await kindOf(e)) === '個人' && (await e.locator('#pf-pref').inputValue()) === '北海道', await kindOf(e));
    await e.click('#v-me .chips[aria-labelledby="l-kind"] button:has-text("個人")');
    check(
      where,
      '「すべて消す」のあと、知らせが届いていないタブで、えらんである立場を押しても、何も書かない。画面は消したあとの中身になる',
      (await nothing(e)).length === 0 && (await kindOf(e)) === '' && ((await e.locator('#pf-pref').count()) === 0 || (await e.locator('#pf-pref').inputValue()) === ''),
      { keys: await nothing(e), kind: await kindOf(e) }
    );
    check(where, '（E）しなかったことを、押した項目（立場）のすぐ下で1行で言う', JSON.stringify(await pfLine(e)) === JSON.stringify([`kind:${STALE}`]), await pfLine(e));
    // F：「ウォッチ中」を押す（はずす）。何も書かず、ボタンは「ウォッチする」に戻る
    check(where, '（確かめの前提）F は、まだ「ウォッチ中」', (await fBtn.getAttribute('aria-pressed')) === 'true', undefined);
    await fBtn.click();
    const fBtnNow = fRow.locator('.up-acts button[aria-pressed]').first();
    check(
      where,
      '「すべて消す」のあと、知らせが届いていないタブで「ウォッチ中」を押しても、残りのウォッチを書き戻さない。ボタンは「ウォッチする」',
      (await nothing(f)).length === 0 && (await fBtnNow.getAttribute('aria-pressed')) === 'false' && (await fBtnNow.innerText()).trim() === 'ウォッチする',
      { keys: await nothing(f), label: await fBtnNow.innerText() }
    );
    {
      const said = await fRow.locator('.up-acts .keep-stale-t').allInnerTexts();
      check(where, '（F）しなかったことを、押したボタンの並びの最後に1行で言う', JSON.stringify(said) === JSON.stringify([STALE]) && (await floatSaid(f)).length === 0, said);
      if (SHOTS) await fRow.screenshot({ path: path.join(SHOTS, 'tabs-stale-row-1440.png') });
    }
    // G：書いてある答えに1文字足す。何も書かず、申請の準備の記録は消えたまま（画面も、消したあとの中身）
    if (g) {
      await g.locator('#aq1').press('End');
      await g.keyboard.type('x');
      const aq = (await g.locator('#aq1').count()) ? await g.locator('#aq1').inputValue() : '';
      check(where, '「すべて消す」のあと、知らせが届いていないタブで答えを書き足しても、消した答えを書き戻さない。欄は空', (await nothing(g)).length === 0 && aq === '', { keys: await nothing(g), aq });
      const gTop = await g.locator('#v-apply .keep-stale-t').allInnerTexts();
      const gFocus = await g.evaluate(() => {
        const el = document.activeElement;
        return el ? { cur: el.getAttribute('aria-current'), inLife: !!el.closest('#v-apply .life') } : null;
      });
      check(where, '（G）しなかったことを、段階の線のすぐ下で1行で言い、フォーカスをいまの段階へ移す（打っていた欄は消えた）', JSON.stringify(gTop) === JSON.stringify([STALE]) && !!gFocus && gFocus.inLife && !!gFocus.cur, { gTop, gFocus });
      if (SHOTS) await g.screenshot({ path: path.join(SHOTS, 'tabs-stale-apply-1440.png') });
    }

    // C：消したことを知らないまま、追う分野を押す。はじめは消したあとの中身を出すだけ。それを見てから押すと、その分野だけを書く
    check(where, '（確かめの前提）C は、まだ消す前の中身', (await c.locator('#v-watch .w-start').count()) === 0, undefined);
    await follow('産業・エネルギー').click();
    check(where, '「すべて消す」のあと、知らせが届いていないタブで押しても、まず消したあとの中身を出し、何も書かない', (await nothing(c)).length === 0 && (await c.locator('#v-watch .w-start').count()) === 1, await nothing(c));
    check(where, '（C）しなかったことを、画面の左下に1行で言う', JSON.stringify(await floatSaid(c)) === JSON.stringify([STALE]), await floatSaid(c));
    await follow('産業・エネルギー').click();
    const w2 = await stored(c, 'watch');
    check(where, 'それを見てから押すと、その分野だけを書く（消した案件と分野は戻らない）', w2 && w2.matters.length === 0 && w2.follow.length === 1 && w1.follow[0] !== w2.follow[0], w2);
    await go(c, 'me');
    await c.click('#v-me .chips[aria-labelledby="l-kind"] button:has-text("団体")');
    const pf2 = await stored(c, 'profile');
    check(where, '「すべて消す」のあと、設定を書いても、消した都道府県は戻らない', pf2 && pf2.kind === 'npo' && pf2.pref === '', pf2);
    check(where, '申請の準備の記録も戻らない', (await c.evaluate(() => localStorage.getItem('yukue.apps'))) === null, undefined);
    const d = await open('watch');
    check(where, '新しいタブで開いても、消した案件は出ない', (await d.locator('#v-watch .w-start').count()) === 1, undefined);
    check(where, 'どのタブも止まらない', errors.length === 0, errors);
    await context.close();

    // 電話の幅（390px）：しなかったことの1行は、操作した項目のすぐ下で、画面の中に見える（欄のいちばん下の、画面の外ではなく）。
    // 打っていた欄が消えたとき（ほかのタブで、すべて消した）は、欄のいちばん下で言い、フォーカスもそこへ移す（ページの先頭に落とさない）
    {
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', colorScheme: 'dark' });
      // 下書きのある制度を作ったときは、この文脈でも、それを足した制度のファイルで答える（上と同じ）
      await phone.route('**/*', cases.serve(BASE, gCase ? gCase.files : {}));
      const openP = async (view, deaf = false) => {
        const p = await phone.newPage();
        if (deaf) await p.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
        await p.goto(BASE + '#' + view);
        await p.waitForSelector(`section.view[data-view="${view.split('/')[0]}"]`);
        p.on('pageerror', e => errors.push(String(e)));
        return p;
      };
      const pa = await openP('me');
      await pa.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
      const pb = await openP('me', true);
      await pa.selectOption('#pf-pref', '秋田県');
      // 選ぶ欄が、画面の下のほう（下のタブのすぐ上）にあるところで選ぶ
      await pb.evaluate(() => {
        const sel = document.getElementById('pf-pref');
        const tab = document.querySelector('.tabbar');
        const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
        window.scrollBy(0, sel.getBoundingClientRect().bottom - room + 8);
      });
      await pb.selectOption('#pf-pref', '青森県');
      await pb.waitForTimeout(500);
      const seen = await pb.evaluate(() => {
        const t = document.querySelector('#v-me section[aria-labelledby="fd-pf-h"] .keep-stale-t');
        const tab = document.querySelector('.tabbar');
        const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
        const r = t ? t.parentElement.getBoundingClientRect() : null;
        return { in: !!r && r.top >= 0 && r.bottom <= room + 0.5, sel: document.getElementById('pf-pref').value };
      });
      check(
        where,
        '390px：知らせが届いていないタブで都道府県を選ぶと、選ばずに、いまの中身を出し、選ぶ欄のすぐ下の1行が画面の中に見える',
        (await stored(pb, 'profile')).pref === '秋田県' && seen.sel === '秋田県' && seen.in && JSON.stringify(await pfLine(pb)) === JSON.stringify([`pref:${STALE}`]) && !(await pb.locator('#v-me').innerText()).includes('保存しました'),
        { seen, line: await pfLine(pb) }
      );
      if (SHOTS) await pb.screenshot({ path: path.join(SHOTS, 'tabs-stale-me-390-dark.png') });
      // 申請の準備（そろえるもの）：画面の下の端にある印を、知らせが届いていないタブで押す。しなかったことの1行は、押した印のすぐ下に出て、
      // 上に貼りつくヘッダーの下に入らない。押した印も画面の中に残る（段階の線まで、画面を動かさない）
      if (target && (target.apply.needs || []).length >= 2) {
        const qa = await openP('apply/' + target.id);
        await qa.click('#v-apply .life button:has-text("そろえるもの")');
        await qa.waitForSelector('#v-apply input[id^="need-"]');
        const qb = await openP('apply/' + target.id, true);
        await qb.waitForSelector('#v-apply input[id^="need-"]');
        await qa.locator('#v-apply input[id^="need-"]').first().check();
        const lastNeed = qb.locator('#v-apply input[id^="need-"]').last();
        await lastNeed.evaluate(el => {
          const tab = document.querySelector('.tabbar');
          const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
          window.scrollBy(0, el.closest('li').getBoundingClientRect().bottom - room + 8);
        });
        await lastNeed.focus({ preventScroll: true });
        await qb.keyboard.press('Space');
        await qb.waitForTimeout(900);
        const low = await qb.evaluate(() => {
          const lines = [...document.querySelectorAll('#v-apply .keep-stale-t')];
          const t = lines[0];
          const hdr = document.querySelector('.hdr');
          const tab = document.querySelector('.tabbar');
          const top = hdr ? hdr.getBoundingClientRect().bottom : 0;
          const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
          const r = t ? t.parentElement.getBoundingClientRect() : null;
          const box = document.activeElement;
          const b = box ? box.getBoundingClientRect() : null;
          return {
            lines: lines.length,
            said: t ? t.innerText : '',
            underRow: !!t && !!box && t.closest('li') === box.closest('li'),
            lineIn: !!r && r.top >= top - 0.5 && r.bottom <= room + 0.5,
            boxIn: !!b && b.top >= top - 0.5 && b.bottom <= room + 0.5,
            box: box ? box.id : '',
            checked: !!box && box.checked === true
          };
        });
        const rec = ((await stored(qb, 'apps')) || {})[target.id] || null;
        const firstId = target.apply.needs[0].id;
        const lastId = target.apply.needs[target.apply.needs.length - 1].id;
        check(
          where,
          '390px：申請の準備で、下の端の印を知らせが届いていないタブで押すと、印は付けずに、押した印のすぐ下で1行。1行はヘッダーの下に入らず、押した印も画面の中に残る',
          low.lines === 1 && low.said === STALE && low.underRow && low.lineIn && low.boxIn && low.box === 'need-' + lastId && !low.checked && !!rec && rec.checks[firstId] === true && !rec.checks[lastId],
          { low, checks: rec && rec.checks }
        );
        if (SHOTS) await qb.screenshot({ path: path.join(SHOTS, 'tabs-stale-apply-need-390-dark.png') });
        // 「次へ」も同じ：押したボタンのすぐ下で言い、段階はそのまま
        await qa.locator('#v-apply input[id^="need-"]').nth(1).check();
        const nextBtn = qb.locator('#v-apply .apply-card .d-act button.btn-solid').last();
        await nextBtn.evaluate(el => el.scrollIntoView({ block: 'center' }));
        await nextBtn.click();
        await qb.waitForTimeout(900);
        const nav = await qb.evaluate(() => {
          const lines = [...document.querySelectorAll('#v-apply .keep-stale-t')];
          const t = lines[0];
          const hdr = document.querySelector('.hdr');
          const tab = document.querySelector('.tabbar');
          const top = hdr ? hdr.getBoundingClientRect().bottom : 0;
          const room = window.innerHeight - (tab ? tab.getBoundingClientRect().height : 0);
          const r = t ? t.parentElement.getBoundingClientRect() : null;
          const act = document.querySelector('#v-apply .apply-card .d-act');
          return {
            lines: lines.length,
            afterNav: !!t && !!act && t.parentElement.previousElementSibling === act,
            lineIn: !!r && r.top >= top - 0.5 && r.bottom <= room + 0.5,
            needs: document.querySelectorAll('#v-apply input[id^="need-"]').length > 0
          };
        });
        check(where, '390px：「次へ」も、押したボタンのすぐ下で1行（画面の中）。段階は進めない', nav.lines === 1 && nav.afterNav && nav.lineIn && nav.needs, nav);
        await qa.close();
        await qb.close();
      } else skip(where, '申請の準備（そろえるもの）：知らせが届いていないタブで押した印', `${today} に受付中の、そろえるものが2つ以上ある制度が無い`);
      // ほかのタブで、すべて消す。知らせが届いていないタブで、従業員の数に打つ
      await pa.click('#v-me .fd-store button:has-text("すべて消す")');
      await pa.click('#v-me .fd-store button:has-text("もう一度押すと、すべて消えます")');
      await pb.locator('#pf-staff').focus();
      await pb.keyboard.type('5');
      await pb.waitForTimeout(300);
      const gone = await pb.evaluate(() => {
        const el = document.activeElement;
        const r = el ? el.getBoundingClientRect() : null;
        return { field: !!document.getElementById('pf-staff'), focus: el && el.classList.contains('f-save') ? 'f-save' : el ? el.tagName : '', in: !!r && r.top >= 0 && r.bottom <= window.innerHeight };
      });
      check(
        where,
        '390px：打っていた欄が消えたら（ほかのタブで、すべて消した）、何も書かず、欄のいちばん下で1行。フォーカスはその1行（画面の中）',
        (await stored(pb, 'profile')) === null && !gone.field && gone.focus === 'f-save' && gone.in && JSON.stringify(await pfLine(pb)) === JSON.stringify([`bottom:${STALE}`]),
        { gone, line: await pfLine(pb) }
      );
      if (SHOTS) await pb.screenshot({ path: path.join(SHOTS, 'tabs-stale-me-gone-390-dark.png') });
      check(where, '390px：どのタブも止まらない', errors.length === 0, errors);
      await phone.close();
    }
  }

  /* ---------- 日付の関数で扱えない日時（とても遠い年）：保存されていても画面は出る。ファイルからは、どこが読めないかを言って断る ---------- */
  {
    const where = '扱えない日時';
    console.log(`\n== ${where} ==`);
    const FAR = '+275760-09-13T00:00:00.000Z';
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP', acceptDownloads: true });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(String(e)));
    await page.goto(BASE + '#watch');
    await page.waitForSelector('section.view[data-view="watch"]');
    await page.locator('#v-watch .w-start button[id^="wa-"]').first().click();
    // 保存されている「確認した日時」を、とても遠い年にして読み込み直す
    await page.evaluate(far => {
      const w = JSON.parse(localStorage.getItem('yukue.watch'));
      localStorage.setItem('yukue.watch', JSON.stringify({ ...w, seen: far }));
    }, FAR);
    await page.reload();
    await page.waitForSelector('section.view[data-view="watch"]');
    check(where, '保存された日時がとても遠い年でも、ウォッチの画面とナビが出る', (await page.locator('#v-broken').count()) === 0 && (await page.locator('#v-failed').count()) === 0 && (await page.locator('#v-watch .w-start').count()) === 0 && (await page.locator('header.hdr .nav').count()) === 1, undefined);
    await page.evaluate(() => (window.location.hash = 'home'));
    await page.waitForSelector('section.view[data-view="home"]');
    check(where, 'ホームも出る', (await page.locator('#v-broken').count()) === 0 && (await page.locator('#v-failed').count()) === 0, undefined);
    // ファイル：保存したファイルの「確認した日時」を、とても遠い年にして読み込む
    await page.evaluate(() => (window.location.hash = 'me'));
    await page.waitForSelector('section.view[data-view="me"]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-me .fd-store button:has-text("ファイルに保存")')]);
    const file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    check(where, '（確かめの前提）保存したファイルの日時は、ふつうの日時に直っている', /^\d{4}-\d{2}-\d{2}T/.test(file.watch.seen), file.watch.seen);
    const before = await page.evaluate(() => localStorage.getItem('yukue.watch'));
    await page.setInputFiles('#v-me .fd-file', { name: 'far.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...file, watch: { ...file.watch, seen: FAR } })) });
    await page.waitForSelector('#v-me .fd-load.bad');
    check(where, 'とても遠い年の日時を持つファイルは、どこが読めないかを言って断り、何も変えない', (await page.locator('#v-me .fd-load.bad').innerText()).includes('ファイルの「ウォッチ」の、確認した日時が読めませんでした。何も変えていません。') && (await page.evaluate(() => localStorage.getItem('yukue.watch'))) === before, await page.locator('#v-me .fd-load.bad').innerText());
    check(where, 'ページは止まらない', pageErrors.length === 0, pageErrors);
    await context.close();
  }

  /* ---------- 画面全体が出せないとき：サイトの名前と1文、読み込み直す・保存した設定を使わずに始める（消す前にファイルに保存できる） ---------- */
  {
    const where = '画面全体が出せないとき';
    console.log(`\n== ${where} ==`);
    for (const [size, scheme] of [
      [SIZES[0], 'light'],
      [SIZES[1], 'dark'],
      // ふだんのヘッダーが印だけになる幅（360px 未満）でも、サイトの名前を出す
      [{ name: '320', width: 320, height: 640 }, 'light']
    ]) {
      const at = `${size.name}・${scheme}`;
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP', acceptDownloads: true });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      // 確かめるために、日時を文字にする関数を、合図のあとだけ壊す（ナビのウォッチの数を描くところでも使う。
      // その数は、ウォッチの中身かきょうが変わったときだけ数え直すので、壊したあとにウォッチに1件足して、数え直させる）
      await context.addInitScript(() => {
        const iso = Date.prototype.toISOString;
        Date.prototype.toISOString = function () {
          if (window.__break) throw new RangeError('Invalid time value');
          return iso.call(this);
        };
      });
      const page = await context.newPage();
      await page.goto(BASE + '#me');
      await page.waitForSelector('section.view[data-view="me"]');
      await page.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
      await page.evaluate(() => (window.location.hash = 'watch'));
      await page.waitForSelector('section.view[data-view="watch"]');
      await page.evaluate(() => (window.__break = true));
      await page.locator('#v-watch .w-start button[id^="wa-"]').first().click();
      await page.waitForSelector('#v-broken');
      const box = page.locator('#v-broken .shell-failed');
      check(
        where,
        `${at}：サイトの名前と、「ページを表示できませんでした」と1文、読み込み直す・保存した設定を使わずに始める`,
        (await page.locator('.hdr .brand-name').innerText()) === SITE_NAME &&
          (await page.locator('.hdr .brand-name').isVisible()) &&
          (await box.getAttribute('role')) === 'alert' &&
          (await box.locator('h1').innerText()) === 'ページを表示できませんでした' &&
          (await box.locator('p').first().innerText()) === '読み込み直しても直らないときは、このブラウザーに保存した設定を使わずに始められます。' &&
          (await box.locator('button:has-text("読み込み直す")').count()) === 1 &&
          (await box.locator('button:has-text("保存した設定を使わずに始める")').count()) === 1,
        await box.innerText()
      );
      await page.evaluate(() => (window.__break = false));
      await page.click('#v-broken button:has-text("保存した設定を使わずに始める")');
      check(where, `${at}：消す前に、ファイルに保存できる（フォーカスはそのボタンへ）`, (await page.evaluate(() => document.activeElement && document.activeElement.textContent)) === 'ファイルに保存' && (await box.locator('button:has-text("消して始める")').count()) === 1 && (await box.locator('button:has-text("やめる")').count()) === 1, undefined);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `shell-failed-${size.name}-${scheme}.png`) });
      // 「やめる」（キーボードで）：消すかどうかの欄を閉じ、フォーカスを「保存した設定を使わずに始める」に戻す（フォーカスを落とさない）
      await box.locator('button:has-text("やめる")').focus();
      await page.keyboard.press('Enter');
      check(
        where,
        `${at}：「やめる」で閉じ、フォーカスは「保存した設定を使わずに始める」へ戻る`,
        (await box.locator('button:has-text("消して始める")').count()) === 0 && (await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim())) === '保存した設定を使わずに始める',
        await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80))
      );
      await page.click('#v-broken button:has-text("保存した設定を使わずに始める")');
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-broken button:has-text("ファイルに保存")')]);
      const file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
      check(where, `${at}：保存したファイルに、設定が入る`, file.app === 'yukue' && file.profile.kind === 'biz' && (await page.locator('.shell-failed-msg').innerText()).startsWith('ファイルに保存しました'), file.profile && file.profile.kind);
      await Promise.all([page.waitForEvent('load'), page.click('#v-broken button:has-text("消して始める")')]);
      await page.waitForSelector('section.view[data-view="home"]');
      const keys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('yukue.')));
      check(where, `${at}：消して始めると、ホームが出て、このサイトが保存したものは残らない`, keys.length === 0 && (await page.locator('#v-broken').count()) === 0, keys);
      const m = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(where, `${at}：横にはみ出さない`, m <= 0, m);
      await context.close();
    }
    // 起動のときの組み立て（データを読んだあと）で止まったときも、読み込み中のままにしない
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    await context.addInitScript(() => {
      const mm = window.matchMedia.bind(window);
      window.matchMedia = q => {
        if (window.__breakMM) throw new Error('確かめるために壊した matchMedia');
        return mm(q);
      };
      const f = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const r = await f(...args);
        if (String(args[0]).includes('/data/')) window.__breakMM = true;
        return r;
      };
    });
    const page = await context.newPage();
    await page.goto(BASE + '#home');
    await page.waitForSelector('#v-broken', { timeout: 10000 }).catch(() => undefined);
    check(where, '起動のときに止まっても、読み込み中のままにせず、受け皿を出す（保存したものが無ければ「読み込み直す」だけ）', (await page.locator('#v-broken').count()) === 1 && (await page.locator('.state[role="status"]').count()) === 0 && (await page.locator('#v-broken button').count()) === 1, await page.locator('#root').innerText());
    await context.close();
  }

  /* ---------- さがす：「もっと見る」で広げてから1件を開き、「戻る」で戻ると、広げた行と位置のまま ---------- */
  for (const [width, height] of [
    [1440, 900],
    [390, 844]
  ]) {
    const where = `さがすの「戻る」/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    await page.goto(BASE + '#search/' + encodeURIComponent('医療'));
    await page.waitForSelector('section.view[data-view="search"]');
    const grp = page.locator('#v-search .sx-g:has(#sx-g-projects)');
    await grp.locator('.sx-more').waitFor({ timeout: 10000 }).catch(() => undefined);
    if (!(await grp.locator('.sx-more').count())) {
      check(where, '事業のまとまりに「もっと見る」がある', false, undefined);
    } else {
      for (let i = 0; i < 2 && (await grp.locator('.sx-more').count()); i++) {
        const n = await grp.locator('.sx-rows > li').count();
        await grp.locator('.sx-more').click();
        await page.waitForFunction(([sel, k]) => document.querySelectorAll(sel).length > k, ['#v-search .sx-g:has(#sx-g-projects) .sx-rows > li', n]);
      }
      const rowsBefore = await grp.locator('.sx-rows > li').count();
      const link = grp.locator('.sx-rows > li a[href^="#project/"]').last();
      // 書体はデータのあとに届き、届くと行の高さが変わる。位置を測る前に、書体がそろうのを待つ
      await fontsSettled(page);
      await link.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, -120));
      await page.waitForTimeout(300);
      const yBefore = await page.evaluate(() => Math.round(scrollY));
      await link.click();
      await page.waitForSelector('section.view[data-view="project"]');
      await page.goBack();
      await page.waitForSelector('section.view[data-view="search"]');
      await page.waitForFunction(k => document.querySelectorAll('#v-search .sx-g:has(#sx-g-projects) .sx-rows > li').length >= k, rowsBefore, { timeout: 10000 }).catch(() => undefined);
      await page.waitForFunction(y => Math.abs(scrollY - y) <= 3, yBefore, { timeout: 4000 }).catch(() => undefined);
      const after = { rows: await grp.locator('.sx-rows > li').count(), y: await page.evaluate(() => Math.round(scrollY)) };
      check(where, '「戻る」で、広げた行の数のまま', after.rows === rowsBefore, { rowsBefore, after });
      check(where, '「戻る」で、離れたときの位置へ', Math.abs(after.y - yBefore) <= 3, { yBefore, after });
      // 新しく同じことばで来たとき（リンク）は、最初の行の数から
      await page.evaluate(() => {
        window.location.hash = 'home';
      });
      await page.waitForSelector('section.view[data-view="home"]');
      await page.evaluate(() => {
        window.location.hash = 'search/' + encodeURIComponent('医療');
      });
      await page.waitForSelector('section.view[data-view="search"]');
      await grp.locator('.sx-more').waitFor({ timeout: 10000 }).catch(() => undefined);
      check(where, '新しく来たときは、最初の行の数から', (await grp.locator('.sx-rows > li').count()) < rowsBefore, await grp.locator('.sx-rows > li').count());
    }
    check(where, 'ページのエラーがない', errors.length === 0, errors);
    await context.close();
  }

  /* ---------- キーボード：上へ戻っても、フォーカスした所がヘッダーの下に隠れない（1440px） ---------- */
  {
    const where = 'キーボードとヘッダー';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const view of ['home', 'about']) {
      await page.goto(BASE + '#' + view);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      await page.waitForTimeout(300);
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        document.activeElement && document.activeElement.blur && document.activeElement.blur();
      });
      const under = [];
      let seen = 0;
      const look = async () => {
        const r = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body || el.closest('.hdr, .tabbar, .dock')) return null;
          const b = el.getBoundingClientRect();
          const hdr = document.querySelector('.hdr').getBoundingClientRect();
          return { what: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 16), top: Math.round(b.top), hdr: Math.round(hdr.bottom), h: Math.round(b.height) };
        });
        if (!r || r.h === 0) return;
        seen++;
        if (r.top < r.hdr - 1) under.push(r);
      };
      for (let i = 0; i < 45; i++) {
        await page.keyboard.press('Tab');
        await look();
      }
      for (let i = 0; i < 45; i++) {
        await page.keyboard.press('Shift+Tab');
        await look();
      }
      check(where, `${view}：上へ戻っても、フォーカスした所がヘッダーの下に隠れない`, seen >= 40 && under.length === 0, { seen, under: under.slice(0, 3) });
    }
    await context.close();
  }

  /* ---------- キーボード：上の帯・下のタブ・横の「AIに聞く」にフォーカスが来ても、読んでいたページは動かない（どれも、いつも見えているので） ---------- */
  for (const [width, height, unsaved] of [[320, 568, false], [390, 844, false], [1000, 800, false], [1440, 900, false], [1440, 900, true]]) {
    const where = `貼りついた帯とフォーカス/${width}${unsaved ? '/保存できないとき' : ''}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    // 保存できないときは、左下に「保存できていません」の印が出て、ページの下にその分のあき（scroll-padding-bottom）が付く
    if (unsaved)
      await context.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        };
      });
    const page = await context.newPage();
    if (unsaved) {
      await page.goto(BASE + '#me');
      await page.click('#v-me button:has-text("例でためす：創業2年の個人事業主")');
      await page.waitForSelector('.keep');
      await page.evaluate(() => {
        window.location.hash = 'home';
      });
    } else await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    await fontsSettled(page);
    await page.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight + 350);
    // 画面を移ったときは、ページが止まると、画面がフォーカスを本文の始まりへ移す（App.tsx の useViewArrival）。それが済んでから始める
    if (unsaved) await page.waitForFunction(() => !!document.activeElement && !!document.activeElement.closest('section.view[data-view="home"]'));
    // 1つずつフォーカスを置く。動くなら、置いたその場で動く（なめらかには動かない）ので、待たずに測る。
    // はじめから全部は見えていないもの（ページの終わりで、横の欄の上の端が上の帯の下に入ったときの「閉じる」など）は、数えない
    const bars = await page.evaluate(() => {
      const moved = [];
      const seen = { hdr: 0, tabbar: 0, dock: 0 };
      const end = document.documentElement.scrollHeight - window.innerHeight;
      const hdr = document.querySelector('.hdr');
      for (const bar of Object.keys(seen))
        for (const el of document.querySelectorAll(`.${bar} :is(a[href], button:not([disabled]), input, textarea, summary)`)) {
          for (const y of [260, Math.round(end / 2), end]) {
            if (document.activeElement) document.activeElement.blur();
            window.scrollTo(0, y);
            const r = el.getBoundingClientRect();
            const top = bar === 'dock' ? hdr.getBoundingClientRect().bottom : 0;
            if (!r.width || r.top < top || r.bottom > window.innerHeight) continue;
            const from = window.scrollY;
            el.focus();
            if (document.activeElement !== el) continue;
            seen[bar]++;
            if (Math.abs(window.scrollY - from) > 0.5) moved.push({ bar, what: (el.getAttribute('aria-label') || el.textContent || el.id).trim().slice(0, 16), from, by: window.scrollY - from });
          }
        }
      return { seen, moved, dockOpen: !!document.querySelector('#shell.dock-open') };
    });
    const enough = bars.seen.hdr >= 9 && (width >= 760 || bars.seen.tabbar >= 9) && (width < 1180 || (bars.dockOpen && bars.seen.dock >= 9));
    check(where, '見えている帯の中のどれにフォーカスを置いても、ページは動かない', enough && bars.moved.length === 0, { seen: bars.seen, count: bars.moved.length, moved: bars.moved.slice(0, 3) });

    // Tab と Shift+Tab で：上の帯のいちばん後ろから前へ、前から後ろへ。帯の中にいるあいだ、ページは動かない。
    // 帯を出て本文に入ったら、その所は、上の帯の下に隠れない
    const now = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        const r = a.getBoundingClientRect();
        return { bar: !!a.closest('.hdr'), main: !!a.closest('#main'), what: (a.getAttribute('aria-label') || a.textContent || a.id).trim().slice(0, 16), y: window.scrollY, top: Math.round(r.top), hdr: Math.round(document.querySelector('.hdr').getBoundingClientRect().bottom) };
      });
    const start = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.hdr :is(a[href], button:not([disabled]), input)')].filter(e => e.getClientRects().length > 0);
      window.scrollTo(0, 300);
      all[all.length - 1].focus({ preventScroll: true });
      return window.scrollY;
    });
    const off = [];
    let back = 0;
    for (; back < 40; back++) {
      await page.keyboard.press('Shift+Tab');
      const n = await now();
      if (!n.bar) break;
      if (Math.abs(n.y - start) > 0.5) off.push({ key: 'Shift+Tab', ...n });
      // いちばん前（「本文へ」）まで来たら、そこから先はブラウザーの外
      if (await page.evaluate(() => document.activeElement === [...document.querySelectorAll('.hdr :is(a[href], button, input)')].find(e => e.getClientRects().length > 0))) break;
    }
    let forth = 0;
    let into = null;
    for (; forth < 60; forth++) {
      await page.keyboard.press('Tab');
      const n = await now();
      if (!n.bar) {
        into = n;
        break;
      }
      if (Math.abs(n.y - start) > 0.5) off.push({ key: 'Tab', ...n });
    }
    check(where, 'Tab と Shift+Tab で上の帯の中を行き来しても、ページは動かない', back >= 2 && forth >= 2 && off.length === 0, { back, forth, count: off.length, off: off.slice(0, 2) });
    check(where, '上の帯から本文に入ると、フォーカスした所は、上の帯の下に隠れない', !!into && into.main && into.top >= into.hdr - 1, into);
    // 本文のものは、下から上へ順に置いても、上の帯の下に隠れない（帯の中だけの決まりが、本文にまで効いていない）
    const page2 = await page.evaluate(() => {
      const hdr = document.querySelector('.hdr').getBoundingClientRect().bottom;
      const all = [...document.querySelectorAll('#main :is(a[href], button:not([disabled]), summary)')].filter(e => !e.closest('.dock') && e.getClientRects().length > 0);
      window.scrollTo(0, document.documentElement.scrollHeight);
      const under = [];
      for (const el of all.reverse()) {
        el.focus();
        const r = el.getBoundingClientRect();
        if (document.activeElement === el && r.top < hdr - 1) under.push({ what: (el.textContent || '').trim().slice(0, 16), top: Math.round(r.top), hdr: Math.round(hdr) });
      }
      return { n: all.length, under };
    });
    check(where, '本文のものは、下から順にフォーカスを置いても、上の帯の下に隠れない', page2.n >= 10 && page2.under.length === 0, { n: page2.n, count: page2.under.length, under: page2.under.slice(0, 3) });
    await context.close();
  }

  /* ---------- 電話の幅：ヘッダーの押せる範囲（ロゴの印・名前を出す・しまう境目のまわり）と、サイトの名前 ---------- */
  for (const width of [320, 359, 360, 375, 389, 390, 399, 400, 414, 420, 439, 440, 480]) {
    const where = `ヘッダーの押せる範囲/${width}`;
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ja-JP', hasTouch: true });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const view of ['home', 'flow']) {
      await page.goto(BASE + '#' + view);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      await fontsSettled(page);
      const h = await headerHitAreas(page);
      const over = await page.evaluate(() => {
        const inner = document.querySelector('.hdr-in');
        return { inner: inner.scrollWidth - inner.clientWidth, doc: document.documentElement.scrollWidth - innerWidth };
      });
      check(where, `${view}：44px 四方以上で、重ならず、はみ出さない`, h.n >= 6 && h.bad.length === 0 && over.inner <= 1 && over.doc <= 0, { ...h, over });
      // よく使われるスマホの幅（360px 以上）では、サイトの名前を出す（入らない幅では印だけ）
      const brand = await page.evaluate(() => {
        const shown = el => !!el && el.getClientRects().length > 0;
        return { name: shown(document.querySelector('.hdr .brand-name')) ? document.querySelector('.hdr .brand-name').textContent : null, seal: shown(document.querySelector('.hdr .brand-seal')) };
      });
      check(where, `${view}：${width >= 360 ? `サイトの名前「${SITE_NAME}」が見える` : 'ロゴの印が見える'}`, width >= 360 ? brand.name === SITE_NAME : brand.seal, brand);
    }
    await context.close();
  }

  /* ---------- キーボード：進んだ先が、下のタブに隠れない（390px） ---------- */
  {
    const where = 'キーボードとタブの帯';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const view of ['home', 'find', 'about']) {
      await page.goto(BASE + '#' + view);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      await page.waitForTimeout(200);
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        document.activeElement && document.activeElement.blur && document.activeElement.blur();
      });
      const hidden = [];
      let seen = 0;
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        const r = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body || el.closest('.hdr, .tabbar, .dock')) return null;
          const b = el.getBoundingClientRect();
          const tab = document.querySelector('.tabbar').getBoundingClientRect();
          return { what: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 16), bottom: Math.round(b.bottom), top: Math.round(b.top), tab: Math.round(tab.top), h: Math.round(b.height) };
        });
        if (!r || r.h === 0) continue;
        seen++;
        if (r.bottom > r.tab + 1) hidden.push(r);
      }
      check(where, `${view}：フォーカスした所が、下のタブの帯に隠れない`, seen >= 10 && hidden.length === 0, { seen, hidden: hidden.slice(0, 3) });
    }
    await context.close();
  }

  /* ---------- ウォッチ：締切より前に済ませる手順の期限（時計を動かして） ---------- */
  // 期限（cutoffs）のある制度のデータから、日を決める：期限の前日・当日・翌日、締切の当日・翌日（日本時間の正午）。
  // その制度の締切をウォッチした札・前回からの変化・ホームの行・チャットの答えが、同じ日（動く日）とことばになっているか
  {
    // 期限のある、受付を終えていない制度がデータに無ければ（公募の回が終わると、制度のデータから期限が外れる）、実際の制度を写して、
    // 期限をデータの日の14日あと・締切を30日あとにした受付中の制度を作り（cases.cjs の cutoffProgram）、この確かめの文脈の中だけで答える
    const cutReal = cases.reals(data.programs.filter(p => (p.cutoffs || []).length && p.deadline && p.status !== 'closed'));
    const cutC = cutReal.length ? null : cases.cutoffProgram(data, today);
    const cutProgs = cutC ? [cutC.item] : cutReal;
    const cutFiles = cutC ? { 'programs/curated.json': [...data.programs, cutC.item] } : {};
    if (cutProgs.length) cases.ran('ウォッチ/時計', 'ウォッチの締切で時計を動かす確かめ', cutProgs[0], '先に済ませる手順の期限のある、受付を終えていない制度が、データに無い', cutC && cutC.from);
    const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    // 日付は、その回の時計の日から書く（docs/dates.md：同じ年なら「12月31日（木）」、ちがう年なら年から。短い形は「12.31」）
    let clockDay = today;
    const md = ymd => forms.dayText(ymd, clockDay);
    const mdw = md;
    const flat = t => t.replace(/\s+/g, '');
    if (cutProgs.length) {
      const p0 = cutProgs[0];
      const cut0 = [...p0.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1))[0];
      const days = [addDays(cut0.date, -1), cut0.date, addDays(cut0.date, 1), p0.deadline, addDays(p0.deadline, 1)];
      // 前回見たのは、期限の20日前（期限が14日以内に入ったことも、期限を過ぎたことも、前回のあと）
      const seenDay = addDays(cut0.date, -20);
      const seen = `${seenDay}T03:00:00.000Z`;
      // 並びを見るために、期限と締切の間に締切のある、手順の期限の無い補助金（Jグランツ）を1つ足す（データにあれば。
      // 採択のあとの手続き・練習用の窓口は、補助金として扱わないので選ばない）
      const cutKeys = new Set(cutProgs.flatMap(p => [p.link, ...(p.sources || [])].map(l => (/\/subsidy\/([A-Za-z0-9]+)/.exec((l && l.url) || '') || [])[1]).filter(Boolean)));
      const midReal = cases.real(data.jgrants.items.find(g => !g.procedure && g.end && g.end > cut0.date && g.end < p0.deadline && (!g.start || g.start <= days[0]) && !cutKeys.has(g.id)));
      // データに無ければ、実際の補助金を写して、受付の始まりを期限の30日前、締切を期限と締切のあいだ（期限の翌日）にしたものを、この確かめの文脈の中だけで足す
      const midC = midReal ? null : cases.grantBetween(data, addDays(cut0.date, -30), addDays(cut0.date, 1));
      if (midC) Object.assign(cutFiles, midC.files);
      const mid = midReal || midC.item;
      cases.ran('ウォッチ/時計', '並び：手順の期限と締切のあいだに締切のある補助金', mid, '手順の期限と締切のあいだに締切のある補助金が、データに無い', midC && midC.from);
      const keys = [...cutProgs.map(p => 'prog:' + p.id), ...(mid ? ['jg:' + mid.id] : [])];
      // 待ち受けに合った行：制度の名前のかっこの前（「小規模事業者持続化補助金」）を、ことばの条件にする。
      // Jグランツの補助金と同じものとしてまとめた制度は、その補助金の題で出る
      const condWords = [...new Set(cutProgs.map(p => p.name.split(/[（(＜<【\s]/)[0]).filter(w => w.length >= 2))];
      const jgOf = p =>
        [p.link, ...(p.sources || [])]
          .map(l => (/\/subsidy\/([A-Za-z0-9]+)/.exec((l && l.url) || '') || [])[1])
          .filter(Boolean)
          .map(id => data.jgrants.items.find(g => g.id === id))
          .find(Boolean);
      const hitTitle = p => (jgOf(p) || { title: p.name }).title;
      const runs = [];
      for (const size of SIZES) {
        for (const day of days) runs.push({ size, scheme: 'light', day });
        for (const day of [days[0], days[2], days[4]]) runs.push({ size, scheme: 'dark', day });
      }
      // いちばん狭い幅（320px）でも、期限の前・過ぎたあと・締切の当日に、日付が途中で折れないか
      for (const day of [days[0], days[2], days[3]]) runs.push({ size: { name: '320', width: 320, height: 700 }, scheme: 'light', day });
      for (const { size, scheme, day } of runs) {
        const where = `ウォッチ/時計 ${day}/${size.name}/${scheme}`;
        clockDay = day;
        console.log(`\n== ${where} ==`);
        const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, locale: 'ja-JP' });
        await context.route('**/*', cases.serve(BASE, cutFiles));
        const page = await context.newPage();
        const errors = [];
        page.on('console', m => {
          if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
        });
        page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
        await page.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
        await page.addInitScript(
          ([keys, seen]) => {
            if (sessionStorage.getItem('seeded')) return;
            sessionStorage.setItem('seeded', '1');
            localStorage.setItem('yukue.watch', JSON.stringify({ matters: [], conds: [], follow: [], seen, deadlines: keys.map(key => ({ key, title: '', date: '2000-01-01' })) }));
          },
          [keys, seen]
        );
        const text = sel => page.locator(sel).first().innerText();
        const count = sel => page.locator(sel).count();
        const isOverlay = size.width < 1180;
        await page.goto(BASE + '#watch');
        await page.waitForSelector('#w-dl .wd');
        if (isOverlay && (await count('#shell.dock-open'))) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
        const tiles = await page.$$eval('#w-dl .wd', ts =>
          ts.map(t => ({
            id: t.id,
            cls: t.className,
            left: [...t.querySelector('.wd-left').childNodes].filter(n => !(n.classList && n.classList.contains('sr'))).map(n => n.textContent).join(''),
            sr: (t.querySelector('.wd-left .sr') || { textContent: '' }).textContent,
            title: t.querySelector('.w-row-t').textContent,
            step: (t.querySelector('.wd-step') || { textContent: '' }).textContent,
            cutpast: (t.querySelector('.fd-cutpast') || { textContent: '' }).textContent,
            meta: t.querySelector('.w-row-m').textContent,
            apply: !!t.querySelector('.w-row-a button')
          }))
        );
        // 変化の文（読み上げだけの「締切：」は見ない）
        const digest = await page.$$eval('#w-digest .rows .row .row-t', rs => rs.map(r => [...r.childNodes].filter(n => !(n.classList && n.classList.contains('sr'))).map(n => n.textContent).join('').trim()));
        const wants = [];
        /** 前回からの変化として出るはずの文（同じ期限の制度がいくつあれば、その数だけ） */
        const changes = [];
        for (const p of cutProgs) {
          const tile = tiles.find(t => t.id === 'wd-prog:' + p.id);
          const cuts = [...p.cutoffs].sort((a, b) => (a.date < b.date ? -1 : 1));
          const over = p.deadline < day;
          const next = over ? null : cuts.find(c => c.date >= day);
          const passed = over ? null : cuts.filter(c => c.date < day).pop();
          const left = next ? daysUntil(day, next.date) : daysUntil(day, p.deadline);
          wants.push({ p, tile, next, passed, over, left });
          if (!tile) {
            check(where, `${p.id}：締切の札がある`, false, tiles.map(t => t.id));
            continue;
          }
          check(where, `${p.id}：札の締切は、制度の締切`, flat(tile.meta).startsWith(flat(`締切 ${mdw(p.deadline)}`)), tile.meta);
          if (over) {
            check(where, `${p.id}：締切を過ぎたら、手順の期限のことは言わず「締切を過ぎました」`, tile.left === '締切を過ぎました' && tile.cls.includes('past') && !tile.step && !tile.cutpast && !tile.apply, tile);
            check(where, `${p.id}：締切を過ぎたら、変化として知らせない`, !digest.some(t => cuts.some(c => t.startsWith(c.what))), digest);
          } else if (next) {
            const want = left === 0 ? 'きょうまで' : `あと${left}日`;
            check(
              where,
              `${p.id}：期限（${next.date}）の前は、大きな数は期限まで（${want}）。何がいつまでかの札と、締切`,
              tile.left === want && tile.sr === `（${next.what}の期限）` && flat(tile.step) === flat(`${next.what}${mdw(next.date)}まで`) && !tile.cutpast && tile.cls.includes('near') === left <= 7 && tile.apply === !!p.apply,
              tile
            );
            // 前回見たときは、まだ14日より先で、いま14日以内なら、変化
            if (daysUntil(seenDay, next.date) > 14 && left <= 14) changes.push(left === 0 ? `${next.what}は、きょうが期限です` : `${next.what}の期限が近づいています（あと${left}日）`);
            else check(where, `${p.id}：手順の期限が前回から14日以内のままなら、変化として知らせない`, !digest.some(t => t.startsWith(next.what)), digest);
          } else if (passed) {
            check(
              where,
              `${p.id}：期限（${passed.date}）を過ぎたら「あと何日」ではなく、ひとことと、制度のカードと同じ注意の文`,
              tile.left === '依頼済みの人だけ' && tile.cls.includes('wd-cutpast') && !tile.cls.includes('near') && !tile.step && flat(tile.cutpast) === flat(`${passed.what}は${md(passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`) && tile.apply === !!p.apply,
              tile
            );
            if (passed.date >= seenDay) changes.push(`${passed.what}は${md(passed.date)}で締め切られました`);
          }
        }
        for (const c of new Set(changes)) {
          const n = changes.filter(x => x === c).length;
          check(where, `前回からの変化：「${c}」を、制度ごとに1件（${n}件）`, digest.filter(t => t === c).length === n, digest);
        }
        // 並び：受付中（動く日の近い順）→ 手順の期限を過ぎたもの → 締切を過ぎたもの
        const rank = t => (t.cls.includes('past') && !t.cls.includes('wd-cutpast') ? 2 : t.cls.includes('wd-cutpast') ? 1 : 0);
        const ranks = tiles.map(rank);
        check(where, '締切の札の並び：受付中 → 手順の期限を過ぎたもの → 締切を過ぎたもの', ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), tiles.map(t => `${rank(t)}:${t.id}`));
        if (mid) {
          const at = tiles.findIndex(t => t.id === 'wd-jg:' + mid.id);
          const w0 = wants.find(x => x.tile);
          const j = w0 ? tiles.indexOf(w0.tile) : -1;
          if (at >= 0 && j >= 0 && mid.end >= day) {
            const before = w0.next ? true : w0.passed ? false : null;
            if (before !== null) check(where, `並び：手順の期限の前は期限の日で並べ、過ぎたら受付中の補助金（${mid.end}締切）のあと`, before ? j < at : j > at, tiles.map(t => t.id));
          }
        }
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.locator('#w-dl').screenshot({ path: path.join(SHOTS, `watch-cutoff-${day}-${size.name}-${scheme}.png`) });
        }
        // 横にはみ出さない
        const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
        check(where, '横にはみ出さない：ウォッチ（時計を動かす）', m.doc <= m.win && m.body <= m.win, m);

        if (size.name === '1440' && scheme === 'light') {
          // チャット：「締切が近いものは？」も、同じ日とことば
          if (!(await count('#shell.dock-open'))) {
            await page.click('.hdr .btn-ai');
            await page.waitForSelector('#shell.dock-open');
          }
          const k = await count('.dock .msg.ai');
          await page.fill('#q', '締切が近いものは？');
          await page.keyboard.press('Enter');
          await page.waitForFunction(k => document.querySelectorAll('.dock .msg.ai').length > k && document.querySelectorAll('.dock .msg.ai .act').length > 0, k, { timeout: 15000 });
          await page.waitForTimeout(200);
          const ans = await page.locator('.dock .msg.ai .bub').last().innerText();
          for (const w of wants) {
            if (!w.tile) continue;
            const line = (ans.split('\n').find(l => l.startsWith(`・${w.tile.title}：`)) || '').trim();
            if (w.over) check(where, `チャット：${w.p.id} の締切を過ぎたら「締切を過ぎました」`, line.endsWith('（締切を過ぎました）'), line);
            else if (w.next)
              check(
                where,
                `チャット：${w.p.id} は、手順の期限を先に言う`,
                line.includes(w.left === 0 ? `${w.next.what}は、きょう${md(w.next.date)}まで。申請の締切は${md(w.p.deadline)}` : `${w.next.what}は${md(w.next.date)}まで（あと${w.left}日）。申請の締切は${md(w.p.deadline)}`),
                line
              );
            else if (w.passed) check(where, `チャット：${w.p.id} は、期限を過ぎたことを言い、「あと何日」と言わない`, line.includes(`${w.passed.what}は${md(w.passed.date)}で締め切られました。すでに依頼した人だけが、${md(w.p.deadline)}`) && !line.includes('あと'), line);
          }
          // 「確認しました」のあと、ホームの「これからの節目と締切」も同じ日とことば（ホームに出る3行の中のもの）
          if (await count('#w-digest button:has-text("確認しました")')) await page.click('#w-digest button:has-text("確認しました")');
          await page.evaluate(() => {
            window.location.hash = 'home';
          });
          await page.waitForSelector('section.view[data-view="home"]');
          const rows = await page.$$eval('#homeWatchRows .row', rs => rs.map(r => ({ d: r.querySelector('.row-d').textContent, t: r.querySelector('.row-t').textContent, s: r.querySelector('.row-s').textContent })));
          for (const w of wants) {
            if (!w.tile || w.over || tiles.indexOf(w.tile) >= 3) continue;
            const dot = ymd => forms.dayCompact(ymd, day);
            if (w.next) check(where, `ホーム：${w.p.id} の行は、期限の日と名前`, rows.some(r => r.d === dot(w.next.date) && r.t === `${w.next.what}の期限` && r.s.includes(w.tile.title)), rows);
            else if (w.passed) check(where, `ホーム：${w.p.id} の行は、締切の日と、期限を過ぎたこと`, rows.some(r => r.d === dot(w.p.deadline) && r.t === `${w.tile.title}の締切` && r.s.includes(`${w.passed.what}は${md(w.passed.date)}で締め切られました`)), rows);
          }
          // 札の題から、制度のカード（手順の期限の札と説明がある）を開く
          await page.evaluate(() => {
            window.location.hash = 'watch';
          });
          await page.waitForSelector('#w-dl .wd');
          const w0 = wants.find(x => x.tile && !x.over);
          if (w0) {
            await page.click(`[id="wd-prog:${w0.p.id}"] .w-row-t button`);
            await page.waitForSelector(`[id="prog-${w0.p.id}"]`);
            const hash = await page.evaluate(() => location.hash);
            const card = `[id="prog-${w0.p.id}"]`;
            check(where, `札の題から、制度のカード（#find/${w0.p.id}）を開き、同じ期限の札か注意の文がある`, decodeURIComponent(hash) === `#find/${w0.p.id}` && (await count(w0.next ? `${card} .fd-cut` : `${card} .fd-cutpast`)) === 1, hash);
          }
        }

        // 待ち受けに合った行も、同じ補助金の制度の手順の期限で読む：期限の前は何がいつまでかの札（制度のカードと同じことば）と締切、
        // 過ぎたら「依頼済みの人だけ」と制度のカードと同じ注意の文（受付中のようには見せない）。締切を過ぎたら、どちらも出さない
        if (condWords.length) {
          await page.evaluate(words => {
            const w = JSON.parse(localStorage.getItem('yukue.watch'));
            w.conds = words.map((word, i) => ({ id: `bc-cut-${i}`, q: `${word}が出たら`, kind: [], words: [word], aud: [], theme: [], area: [] }));
            localStorage.setItem('yukue.watch', JSON.stringify(w));
          }, condWords);
          await page.goto(BASE + '#watch');
          await page.reload();
          await page.waitForSelector('[id="ws-bc-cut-0"]');
          if (isOverlay && (await count('#shell.dock-open'))) {
            await page.click('.dock .icon-btn');
            await page.waitForSelector('#shell:not(.dock-open)');
          }
          for (const b of await page.locator('[id^="ws-bc-cut-"] button[aria-controls^="wsl-"][aria-expanded="false"]').all()) await b.click();
          const hits = await page.$$eval('[id^="ws-bc-cut-"] .whit', rs =>
            rs.map(r => ({
              title: r.querySelector('.w-row-t .w-lk').textContent,
              meta: r.querySelector('.w-row-m').textContent,
              st: (r.querySelector('.w-row-m .st') || { textContent: '' }).textContent,
              step: (r.querySelector('.wd-step') || { textContent: '' }).textContent,
              cutpast: (r.querySelector('.fd-cutpast') || { textContent: '' }).textContent,
              watchBtn: !!r.querySelector('.w-row-a button')
            }))
          );
          for (const w of wants) {
            const title = hitTitle(w.p);
            const h = hits.find(x => x.title === title);
            if (w.over) {
              check(where, `待ち受けの行：${w.p.id} は締切を過ぎたら、手順の期限のことも締切も出さない`, !h || (!h.st && !h.step && !h.cutpast && !h.meta.includes('締切') && !h.watchBtn), h || hits.map(x => x.title));
            } else if (!h) {
              check(where, `待ち受けの行：${w.p.id}（「${title}」）が条件に合う`, false, hits.map(x => x.title));
            } else if (w.next) {
              check(
                where,
                `待ち受けの行：${w.p.id} は期限（${w.next.date}）の前、何がいつまでかの札（制度のカードと同じことば）と締切`,
                flat(h.step) === flat(`${w.next.what}${forms.leftText(w.left)}・${md(w.next.date)}まで`) && !h.st && !h.cutpast && flat(h.meta).includes('締切') && h.watchBtn,
                h
              );
            } else if (w.passed) {
              check(
                where,
                `待ち受けの行：${w.p.id} は期限（${w.passed.date}）を過ぎたら「依頼済みの人だけ」と注意の文。何がいつまでかの札は出さない`,
                h.st === '依頼済みの人だけ' && !h.step && flat(h.cutpast) === flat(`${w.passed.what}は${md(w.passed.date)}で締め切られました。すでに依頼した人だけが申請できます。`) && flat(h.meta).includes('締切'),
                h
              );
            }
          }
          // 日付・時刻・「あと何日」は、途中で折り返さない（「12」と「月4日」、「17」と「時」に分かれない）
          const torn = await page.$$eval('#w-dl .w-nw, #w-stand .w-nw', es => es.filter(e => e.getClientRects().length > 1).map(e => e.textContent));
          check(where, '締切の札と待ち受けの行：日付・時刻・「あと何日」は途中で折り返さない', (await count('#w-dl .w-nw')) > 0 && torn.length === 0, torn);
          if (SHOTS) await page.locator('#w-stand').screenshot({ path: path.join(SHOTS, `watch-cutoff-hits-${day}-${size.name}-${scheme}.png`) });
          const m2 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }));
          check(where, '横にはみ出さない：待ち受けに合った行（時計を動かす）', m2.doc <= m2.win && m2.body <= m2.win, m2);
        } else skip(where, '待ち受けの行：制度の名前のことばの条件', '制度の名前から、2字以上のことばが取れない');
        check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    } else check('ウォッチ/時計', 'ウォッチの締切で時計を動かす確かめ（作った場合）：データから、作るもとの制度が見つかる', false, undefined);
  }

  /* ---------- 代わりの書体：書体のスタイルシートを空で答え（書体は1つも届かない）、320px と 1440px で、どの画面もはみ出しの見回りをもう一度 ---------- */
  // 書体が届く前の画面と、書体を読めない人の画面も、はみ出さず、ヘッダーが重ならない
  for (const width of [320, 1440]) {
    const where = `代わりの書体/${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ja-JP', faces: 'fallback' });
    const blocked = new Set();
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(BASE)) return route.continue();
      blocked.add(url);
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => {
      if (m.type() !== 'error' && m.type() !== 'warning') return;
      const url = m.location().url || '';
      if (!(m.type() === 'error' && blocked.has(url))) errors.push(`${m.type()}: ${m.text()} ${url}`);
    });
    page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
    const overlay = width < 1180;
    const dock = async open => {
      if ((await page.locator('#shell.dock-open').count()) === (open ? 1 : 0)) return;
      await page.click(open ? (width < 760 ? '.tabbar button' : '.hdr .btn-ai') : '.dock .icon-btn');
      await page.waitForSelector(open ? '#shell.dock-open' : '#shell:not(.dock-open)');
    };
    const go = async (hash, title) => {
      await page.evaluate(h => {
        window.location.hash = h;
      }, hash);
      await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
      await page.waitForFunction(t => document.title === t, title, { timeout: 8000 }).catch(() => undefined);
    };
    /** ページが横にはみ出さず、ヘッダーの部品がはみ出したり重なったりしない */
    const sweep = async label => {
      const r = await page.evaluate(() => {
        const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        const name = el => (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 12);
        const parts = [...document.querySelectorAll('.hdr .brand, .hdr .nav a, .hdr .hdr-act > *')].filter(vis).map(el => [el, el.getBoundingClientRect()]);
        const bad = [];
        for (let i = 0; i < parts.length; i++) {
          const [ea, a] = parts[i];
          if (a.left < -0.5 || a.right > innerWidth + 0.5) bad.push(`ヘッダーのはみ出し：${name(ea)}`);
          for (let j = i + 1; j < parts.length; j++) {
            const [eb, b] = parts[j];
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom && b.top < a.bottom) bad.push(`ヘッダーの重なり：${name(ea)}／${name(eb)}`);
          }
        }
        return { doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: innerWidth, bad };
      });
      check(where, `横にはみ出さず、ヘッダーが重ならない：${label}`, r.doc <= r.win && r.body <= r.win && r.bad.length === 0, r);
    };
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    if (overlay) await dock(false);
    for (const v of VIEWS) {
      await go(v, VIEW_TITLES[v]);
      await sweep(v);
    }
    for (const d of deepViews) {
      await go(`${d.view}/${d.id}`, `${d.name} ・ ${d.kind} ・ ${SITE}`);
      await sweep(`${d.kind}（${d.id}）`);
    }
    for (const v of ['home', 'flow', 'find']) {
      if (overlay) await dock(false);
      await go(v, VIEW_TITLES[v]);
      await dock(true);
      await sweep(`${v}（AIに聞くを開く）`);
    }
    await F.fallbackProof(page, where);
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  }

  /* ---------- 書体：データの読み込みが落ち着いてから読む（データと通信を取り合わない）。CSS は小さく、使う太さだけ ---------- */
  {
    const where = '書体はデータのあと';
    console.log(`\n== ${where} ==`);
    // 書体を取りに行く時期と CSS の大きさを確かめるので、共通の準備（scripts/lib/faces.cjs）は書体を入れない（初めて開いたときのまま）
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', faces: 'first-visit' });
    const log = [];
    let hold = true;
    let release;
    const gate = new Promise(r => (release = r));
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      const path = url.slice(BASE.length);
      if (/^data\//.test(path) || /fonts-[^/]*\.css$|\.woff2$/.test(path)) log.push({ path, at: Date.now(), held: hold });
      // 事業の一覧（数MB）を、しばらく届かないようにする
      if (path.startsWith('data/rs/index.json') && hold) await gate;
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(BASE + '#projects');
    await page.waitForSelector('#v-projects .pj-sk-wrap');
    await page.waitForTimeout(2500);
    const early = log.filter(x => /fonts-|\.woff2$/.test(x.path));
    check(where, '事業のデータを待っているあいだは、書体を取りに行かない', early.length === 0 && log.some(x => x.path.startsWith('data/rs/index.json')), early.map(x => x.path).slice(0, 5));
    hold = false;
    release();
    await page.waitForSelector('#v-projects .pj-list > li', { timeout: 20000 });
    // 書体を配らないビルド（VITE_YUKUE_FONTS=none）には、読む書体が無い（src/main.tsx）。読む時期と CSS の中身は見られない
    const served = F.served(BASE);
    if (served) await page.waitForFunction(() => document.fonts.size > 0, null, { timeout: 10000 }).catch(() => undefined);
    const fontsCss = log.find(x => /fonts-[^/]*\.css$/.test(x.path));
    const lastData = Math.max(...log.filter(x => x.path.startsWith('data/')).map(x => x.at));
    if (served) check(where, 'データが届いて落ち着いたら、書体を読む', !!fontsCss && fontsCss.at >= lastData, { fontsCss: fontsCss && fontsCss.path, after: fontsCss ? fontsCss.at - lastData : null });
    else skip(where, 'データが届いて落ち着いたら、書体を読む・書体の CSS の中身', '書体を配らないビルド（VITE_YUKUE_FONTS=none）なので、読む書体が無い');
    if (fontsCss) {
      const css = await (await fetch(BASE + fontsCss.path)).text();
      const faces = css.match(/@font-face\s*\{[^}]*\}/g) || [];
      const kinds = [...new Set(faces.map(f => `${(/font-family:\s*["']?([^;"'}]+)/.exec(f) || [])[1]} ${(/font-weight:\s*(\d+)/.exec(f) || [])[1]}`))].sort();
      check(where, '書体の CSS に、書体のファイルを埋めこまない（使う文字の範囲の分だけ、あとから取りに行く）', faces.length > 0 && !/url\(\s*["']?data:/.test(css), css.slice(0, 200));
      check(where, '書体の CSS は、使う書体と太さだけ', JSON.stringify(kinds) === JSON.stringify(['IBM Plex Mono 400', 'IBM Plex Sans JP 400', 'IBM Plex Sans JP 600', 'Zen Old Mincho 700']), kinds);
      const gz = require('zlib').gzipSync(Buffer.from(css)).length;
      check(where, '書体の CSS は、gzip で 64KB より小さい', gz < 64 * 1024, gz);
    }
    const shown = await page.evaluate(() => getComputedStyle(document.querySelector('#v-projects h1')).fontFamily);
    check(where, '画面の書体の指定はそのまま（書体が届くまでは代わりの書体）', /IBM Plex Sans JP|Zen Old Mincho/.test(shown), shown);
    await context.close();
  }

  /* ---------- スクリプトが届かないとき：index.html だけで、サイトの名前と、読み込み直すリンクを出す。安全の決まり（CSP と referrer） ---------- */
  {
    const where = 'スクリプトが届かない';
    console.log(`\n== ${where} ==`);
    // 書体は画面のスクリプトが読むので、スクリプトが届かない人には書体も届かない。共通の準備（scripts/lib/faces.cjs）は何もしない
    const context = await browser.newContext({ viewport: { width: 320, height: 700 }, locale: 'ja-JP', faces: 'first-visit' });
    let blockJs = true;
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (blockJs && /\/assets\/index-[^/]*\.js$/.test(url)) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(BASE + '#flow');
    const t0 = Date.now();
    const first = (await page.locator('#root').innerText()).trim();
    check(where, 'すぐに：サイトの名前と「読み込んでいます…」', first.startsWith(SITE_TITLE) && first.includes('読み込んでいます…') && !first.includes('読み込めていません'), first);
    // 遅い回線でスクリプトが届くまでの数秒は、読み込めないとは言わない（index.html：10秒）
    await page.waitForTimeout(5000);
    const mid = (await page.locator('#root').innerText()).trim();
    check(where, '5秒では、まだ「読み込んでいます…」（遅い回線を、読み込めないと言わない）', mid.includes('読み込んでいます…') && !mid.includes('読み込めていません'), mid);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.boot-late')).visibility === 'visible', null, { timeout: 15000 }).catch(() => undefined);
    const late = (await page.locator('#root').innerText()).trim();
    const link = await page.locator('.boot-late a').getAttribute('href');
    check(where, 'しばらくしても画面ができなければ：読み込めていないと伝え、読み込み直すリンク（置き場所から取り直す「?」）', late.includes('ページを読み込めていません。') && link === '?' && !late.includes('読み込んでいます…') && Date.now() - t0 >= 9000, { late, link, after: Date.now() - t0 });
    const look = await page.locator('.boot-late a').evaluate(a => ({ line: getComputedStyle(a).textDecorationLine, color: getComputedStyle(a).color, text: getComputedStyle(a.parentElement).color }));
    check(where, '読み込み直すリンクは、リンクと分かる形（下線と色）', look.line.includes('underline') && look.color !== look.text, look);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/boot-nojs-320-light.png` });
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth }));
    check(where, '320px でも、はみ出さない', m.doc <= m.win, m);
    // スクリプトが届くようになってから、リンクで読み込み直すと、画面が出る。キーボードでも押せて、アドレスは # より後もそのまま（public/reload.js）
    blockJs = false;
    await page.focus('.boot-late a');
    await page.keyboard.press('Enter');
    const back = await page.waitForSelector('section.view[data-view="flow"]', { timeout: 15000 }).then(() => true, () => false);
    // 画面ができると、お金の流れは、えらんでいる項目をアドレスに足す（#flow → #flow/項目。FlowView.tsx）。「?」で取り直したときは、# が消えてホームになる
    const backUrl = page.url();
    check(where, '読み込み直すリンクで、同じアドレス（# より後も）のまま画面が出る', back && (await page.locator('.boot').count()) === 0 && (backUrl === BASE + '#flow' || backUrl.startsWith(BASE + '#flow/')), backUrl);
    await context.close();

    // public/reload.js も届かないときは、リンクの「?」のとおりに置き場所から取り直す（# より後は消えるが、画面は出る）
    {
      const c4 = await browser.newContext({ viewport: { width: 390, height: 700 }, locale: 'ja-JP' });
      let block = true;
      await c4.route('**/*', route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (block && /\/assets\/index-[^/]*\.js$|\/reload\.js$/.test(url)) return route.abort();
        return route.continue();
      });
      const p4 = await c4.newPage();
      await p4.goto(BASE + '#flow');
      block = false;
      await p4.evaluate(() => document.querySelector('.boot-late a').click());
      const shown = await p4.waitForSelector('section.view[data-view="home"]', { timeout: 15000 }).then(() => true, () => false);
      check(where, '小さなファイルも届かないときは、「?」で置き場所から取り直して画面が出る', shown && new URL(p4.url()).search === '' && p4.url().startsWith(BASE), p4.url());
      await c4.close();
    }

    // スクリプトを止めたブラウザー：サイトの名前と、JavaScript を有効にしてほしい1行だけ（待っている・通信を確かめて、とは言わない）
    {
      const c5 = await browser.newContext({ viewport: { width: 320, height: 700 }, locale: 'ja-JP', javaScriptEnabled: false });
      await c5.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const p5 = await c5.newPage();
      await p5.goto(BASE + '#flow');
      await p5.waitForTimeout(1000);
      const text = (await p5.locator('body').innerText()).replace(/\s+/g, ' ').trim();
      check(where, 'スクリプトを止めたとき：サイトの名前と JavaScript の1行だけ（「読み込んでいます」「読み込めていません」を出さない）', text === `${SITE_TITLE} このページを表示するには、JavaScript を有効にしてください。`, text);
      if (SHOTS) await p5.screenshot({ path: `${SHOTS}/boot-noscript-320-light.png` });
      await c5.close();
    }

    // 画面の CSS も届かないときは、ブラウザーの色で出す（暗い色の設定なら暗く）
    const c3 = await browser.newContext({ viewport: { width: 390, height: 700 }, locale: 'ja-JP', colorScheme: 'dark' });
    await c3.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE) || /\/assets\/index-[^/]*\.(?:js|css)$/.test(url)) return route.abort();
      return route.continue();
    });
    const p3 = await c3.newPage();
    await p3.goto(BASE + '#home');
    const scheme = await p3.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    check(where, '暗い色の設定では、CSS が届かなくても暗い地で出す', scheme === 'dark', scheme);
    if (SHOTS) await p3.screenshot({ path: `${SHOTS}/boot-nocss-390-dark.png` });
    await c3.close();

    const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
    await c2.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    // 決まりに止められたもの（style の属性・スクリプト・つなぐ先）を数える
    await c2.addInitScript(() => {
      window.__cspHits = [];
      document.addEventListener('securitypolicyviolation', e => window.__cspHits.push(`${e.effectiveDirective} ${e.blockedURI}`));
    });
    const p2 = await c2.newPage();
    await p2.goto(BASE + '#home');
    await p2.waitForSelector('section.view[data-view="home"]');
    check(where, '画面ができたら、index.html の表示は残らない', (await p2.locator('.boot').count()) === 0, undefined);
    const meta = await p2.evaluate(() => ({
      csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? null,
      referrer: document.querySelector('meta[name="referrer"]')?.getAttribute('content') ?? null,
      cspFirst: document.head.querySelector('meta[http-equiv="Content-Security-Policy"]') === document.head.querySelectorAll('meta')[1]
    }));
    const rules = new Map((meta.csp || '').split(';').map(r => r.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]));
    check(where, '安全の決まり（CSP）：スクリプトはこのサイトからだけ、プラグインなし、<base> の書きかえなし', rules.get('script-src') === "'self'" && rules.get('object-src') === "'none'" && rules.get('base-uri') === "'none'" && /^'self'( https?:\/\/\S+)?$/.test(rules.get('connect-src') || '') && meta.cspFirst, meta);
    check(where, 'リンク先に、どのページから来たかを送らない（referrer）', meta.referrer === 'no-referrer', meta.referrer);
    // style の属性は許さない（画面の色や長さは要素の style に直接書くので、決まりにかからない）。どの画面でも止められるものがない
    check(where, '安全の決まり（CSP）：style の属性を許す決まりは書かない', !rules.has('style-src-attr') && !/'unsafe-inline'/.test(meta.csp || ''), meta.csp);
    const cspViews = ['home', 'flow', 'updates', 'find', 'watch', 'me', 'apply', 'connect', 'about', 'projects', 'search/' + encodeURIComponent('子育て')];
    for (const v of cspViews) {
      await p2.evaluate(h => {
        window.location.hash = h;
      }, v);
      await p2.waitForSelector(`section.view[data-view="${v.split('/')[0]}"]`);
      await p2.waitForTimeout(400);
    }
    // ホームの帯（色と長さを React の style で付ける）が、決まりの下でも出ている
    await p2.evaluate(() => {
      window.location.hash = 'home';
    });
    await p2.waitForSelector('#v-home .hm-seg');
    const seg = await p2.locator('#v-home .hm-seg').first().evaluate(a => ({ grow: getComputedStyle(a).flexGrow, bg: getComputedStyle(a).backgroundColor, w: a.getBoundingClientRect().width }));
    const hits = await p2.evaluate(() => window.__cspHits);
    check(where, `安全の決まりの下で、${cspViews.length}の画面に止められたものがない`, hits.length === 0, hits.slice(0, 5));
    check(where, '安全の決まりの下でも、ホームの帯の色と長さが付く', Number(seg.grow) > 0 && seg.bg !== 'rgba(0, 0, 0, 0)' && seg.w > 20, seg);
    await c2.close();
  }

  /* ---------- データが読めないとき ---------- */
  {
    const where = '読み込みの失敗';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    let fail = true;
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (fail && url.includes('/data/budget/')) return route.fulfill({ status: 503, body: 'busy' });
      if (fail && url.includes('/data/updates/')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"items": [' });
      if (url.includes('/data/programs/jgrants.json')) return route.fulfill({ status: 404, body: '' });
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(BASE + '#flow');
    await page.waitForSelector('.state[role="alert"]');
    const msg = await page.locator('.state').innerText();
    check(where, '読めなかったことと、どのデータかを、ふつうの名前で伝える（ファイルの名前と応答の番号は出さない）', msg.includes('データを読み込めませんでした') && msg.includes('予算の数字（読み込めませんでした）') && msg.includes('政策の動き（読み込めませんでした）') && !msg.includes('.json') && !msg.includes('503'), msg);
    check(where, '上のナビは出ている', (await page.locator('.hdr .nav a[aria-current="page"]').innerText()) === 'お金の流れ', undefined);
    fail = false;
    await page.click('.state button');
    await page.waitForSelector('section.view[data-view="flow"]');
    check(where, '「もう一度読み込む」で読み直せる', (await page.locator('svg.fl g.nd').count()) > 5, undefined);
    // 必須でないファイル（Jグランツ）が無くても、画面は出る
    await page.evaluate(() => {
      window.location.hash = 'find';
    });
    await page.waitForSelector('section.view[data-view="find"]');
    await page.click('#v-find .seg button:has-text("受付中の補助金（Jグランツ）")');
    check(
      where,
      'Jグランツが読めなくても、ほかは動く（ファイルが無くても「読み込めませんでした」と伝え、読み直せる。運営の言い方「まだ集めていません」は出さない）',
      (await page.locator('#v-find .fd-jg-state h2').innerText()) === 'Jグランツの補助金を読み込めませんでした' &&
        (await page.locator('#v-find .fd-jg-state button:has-text("もう一度読み込む")').count()) === 1 &&
        !(await page.locator('#v-find').innerText()).includes('まだ集めていません'),
      await page.locator('#v-find .fd-jg-state').innerText()
    );
    await page.evaluate(() => {
      window.location.hash = 'about';
    });
    await page.waitForSelector('section.view[data-view="about"]');
    const missText = await page.locator('#v-about').innerText();
    check(where, '読めなかったデータを「このサイトについて」に、ふつうの名前で出す（無いファイルも「読み込めませんでした」とし、読み直せる）', missText.includes('読み込めなかったデータ：受付中の補助金（読み込めませんでした）') && !missText.includes('jgrants.json') && !missText.includes('まだありません') && (await page.locator('#v-about .about-miss button').count()) === 1, missText.slice(0, 400));
    const jgCard = (await page.locator('#v-about .src-card').nth(1).innerText()).replace(/\s+/g, ' ');
    check(where, '受付中の補助金の札：数の代わりに、読み込めなかったと書く（0 とも「—」とも書かない）', jgCard.includes('読み込めませんでした') && !jgCard.includes('まだ集めていません') && !/—|\b0件/.test(jgCard), jgCard);
    await context.close();
  }

  /* ---------- 開いた画面が前の版で、もう無いファイルを読みに行くとき：2回続けて読めなければ、ページごと読み込み直す ---------- */
  {
    const where = '前の版の画面';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    let old = true;
    let dead = false;
    let stuck = false;
    let stuckNav = 0;
    const asked = [];
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (dead) {
        asked.push(url.slice(BASE.length));
        return route.abort('internetdisconnected');
      }
      if (stuck && route.request().isNavigationRequest()) {
        stuckNav++;
        return route.fulfill({ status: 204, body: '' });
      }
      if (old && url.includes('/data/budget/')) return route.fulfill({ status: 404, body: '' });
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(BASE + '#updates');
    await page.waitForSelector('.state[role="alert"]');
    // ページごと読み込み直すと、この印は消える
    await page.evaluate(() => (window.__same = true));
    const again = page.waitForResponse(r => r.url().includes('/data/budget/'));
    await page.click('.state button');
    await again;
    await page.waitForSelector('.state[role="alert"]');
    check(where, '1回めの「もう一度読み込む」は、データだけを読み直す', (await page.evaluate(() => window.__same === true)), undefined);
    await context.setOffline(true);
    await page.click('.state button');
    await page.waitForSelector('.state[role="alert"]');
    check(where, '電波が無いときは、ページごとは読み込み直さない（ブラウザーの知らせに変わらず、この画面のまま）', (await page.evaluate(() => window.__same === true)) && (await page.locator('.state').innerText()).includes('データを読み込めませんでした'), undefined);
    await context.setOffline(false);
    // つながっているように見えて（navigator.onLine は true）、何も答えないとき（電波が弱い・Wi-Fi の先へ出られない）も、同じ。続けて押しても
    dead = true;
    for (let i = 0; i < 2; i++) {
      asked.length = 0;
      await page.click('.state button');
      await page.waitForFunction(() => !document.querySelector('.state[role="alert"]'), null, { timeout: 5000 }).catch(() => undefined);
      await page.waitForSelector('.state[role="alert"]', { timeout: 20000 }).catch(() => undefined);
      const kept = await page.evaluate(() => ({ same: window.__same === true, onLine: navigator.onLine, at: location.href, text: (document.querySelector('.state') || {}).innerText || '', button: document.querySelectorAll('.state button').length }));
      check(where, `つながっているのに何も答えないとき（${i + 1}回め）は、ページごとは読み込み直さず、この画面とボタンを残して、データを読み直す`, kept.same && kept.onLine && kept.at === BASE + '#updates' && kept.text.includes('データを読み込めませんでした') && kept.button === 1 && asked.some(u => u.includes('data/budget/')), { ...kept, asked });
      if (!kept.button) break;
    }
    dead = false;
    // ブラウザーの知らせに変わってしまっていたら（上の確かめの失敗）、開き直して、1回めを押したところからつづける
    if (!(await page.locator('.state button').count())) {
      await page.goto(BASE + '#updates');
      await page.waitForSelector('.state[role="alert"]');
      await page.evaluate(() => (window.__same = true));
      const more = page.waitForResponse(r => r.url().includes('/data/budget/'));
      await page.click('.state button');
      await more;
      await page.waitForSelector('.state[role="alert"]');
    }
    // サイトは答えたのに、ページごとの読み込み直しが起きないとき（中身の無い答え 204 では、開いているページのまま）：「読み込んでいます」の
    // ままにせず、データを読み直して、ボタンをまた出す
    stuck = true;
    await page.click('.state button');
    await page.waitForFunction(() => !document.querySelector('.state[role="alert"]'), null, { timeout: 5000 }).catch(() => undefined);
    await page.waitForSelector('.state[role="alert"]', { timeout: 20000 }).catch(() => undefined);
    const held = await page.evaluate(() => ({ same: window.__same === true, button: document.querySelectorAll('.state button').length, text: (document.querySelector('.state') || {}).innerText || '' }));
    check(where, 'ページごとの読み込み直しが起きなくても、「読み込んでいます」のままにせず、ボタンをまた出す', stuckNav > 0 && held.same && held.button === 1 && held.text.includes('データを読み込めませんでした'), { stuckNav, ...held });
    stuck = false;
    old = false;
    if (held.button) await page.click('.state button');
    else await page.reload();
    await page.waitForSelector('section.view[data-view="updates"]');
    check(where, '2回続けて読めなかったあとの「もう一度読み込む」は、ページごと読み込み直し、同じ画面を出す', (await page.evaluate(() => window.__same === undefined && location.hash === '#updates')), undefined);
    await context.close();
  }

  /* ---------- データが届かないとき（サーバーが答えないまま）：時間を区切って、読み直せる形にする ---------- */
  {
    const where = 'データが届かない';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    let silent = true;
    let asked;
    const seen = new Promise(r => (asked = r));
    const hung = [];
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (silent && url.includes('/data/budget/')) {
        // 答えない（あとで片づける）
        hung.push(route);
        asked();
        return undefined;
      }
      return route.continue();
    });
    const page = await context.newPage();
    // 画面の時計だけを進める（実際に15秒待たない）
    await page.clock.install({ time: NOW_MS });
    await page.goto(BASE + '#home');
    await seen;
    await page.waitForSelector('.state[role="status"]');
    check(where, 'はじめは「読み込んでいます」の一言だけ', (await page.locator('.state').innerText()).trim() === 'データを読み込んでいます…', await page.locator('.state').innerText());
    await page.clock.fastForward('00:05');
    await page.waitForSelector('.state[role="status"] .wait-note', { timeout: 5000 });
    const note = await page.locator('.state .wait-note').innerText();
    check(where, '待つのが長くなったら、まだ待っていることを言葉で伝える', note.includes('まだ読み込んでいます'), note);
    await page.clock.fastForward('00:11');
    await page.waitForSelector('.state[role="alert"]', { timeout: 5000 });
    const msg = await page.locator('.state').innerText();
    check(where, '答えが無いままでも、時間を区切って「読み込めませんでした」に変わる（どのデータかを、ふつうの名前で）', msg.includes('データを読み込めませんでした') && msg.includes('予算の数字（読み込めませんでした）') && !JARGON.test(msg), msg);
    silent = false;
    for (const r of hung) await r.abort().catch(() => undefined);
    await page.click('.state button');
    await page.waitForSelector('section.view[data-view="home"]');
    check(where, '「もう一度読み込む」で読み直せる', (await page.locator('#v-home').count()) === 1, undefined);
    await context.close();
  }

  /*
   * ---------- データが届かない（必須でないファイル）：おくれて届く・答えない・失敗する ----------
   * 画面は必須のファイルで出し、あとから届いたものを入れる。届くまでは「読み込んでいます」、読めなければ「読み込めませんでした」と
   * 「もう一度読み込む」（そのファイルだけを読み直す）。届いても、打った文字・フォーカス・見ている所は動かさない。
   * 案件のファイルが届くまで・読めないあいだは、追っている案件を「いまのデータには見当たりません」とは言わない
   */
  const lateMatter = data.matters ? data.matters.items.find(m => m.id.startsWith('m:') && m.title) : null;
  const lateWatch = m => JSON.stringify({ matters: [{ id: m.id, cur: 0, title: m.title }], conds: [], deadlines: [], follow: [], seen: '2026-01-01T00:00:00.000Z' });
  if (lateMatter) {
    const where = 'データが届かない';
    const card = `[id="wm-${lateMatter.id}"]`;
    // 3秒おくれて届く案件のファイル
    for (const scheme of SCHEMES) {
      // 届く前と後で入力欄の位置をくらべる。初めて開いた人には、どちらのときも書体はまだ無いので、書体を空で答えてそろえる
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, faces: 'fallback' });
      await context.addInitScript(w => {
        if (!sessionStorage.getItem('yk-seeded')) {
          localStorage.setItem('yukue.watch', w);
          sessionStorage.setItem('yk-seeded', '1');
        }
      }, lateWatch(lateMatter));
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (url.includes('/data/matters.json')) await new Promise(r => setTimeout(r, 3000));
        return route.continue().catch(() => undefined);
      });
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      const t0 = Date.now();
      await page.goto(BASE + '#watch');
      await page.waitForSelector('section.view[data-view="watch"]');
      const shownMs = Date.now() - t0;
      const waitText = await page.locator(card).innerText();
      check(where, `案件のファイルが3秒おくれても、画面はそれを待たずに出る（${scheme}）`, shownMs < 2900 && (await page.locator(`${card}.wm-wait`).count()) === 1, shownMs);
      check(
        where,
        `届くまでは、追っている案件を「見当たりません」と言わず、ウォッチもやめさせない（${scheme}）`,
        waitText.includes('この案件の中身を読み込んでいます…') && !waitText.includes('見当たりません') && (await page.locator(`${card} button:has-text("ウォッチをやめる")`).count()) === 0,
        waitText
      );
      const digest = await page.locator('#w-digest').innerText();
      check(where, `届くまでは「変化はありません」とも言わず、「確認しました」も出さない（${scheme}）`, digest.includes('ウォッチの案件を読み込んでいます…') && !digest.includes('変化はありません') && (await page.locator('#w-digest button:has-text("確認しました")').count()) === 0, digest);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-matters-waiting-390-${scheme}.png`) });
      // 届く前に、待ち受けの欄に打って、そこにフォーカスを置いておく
      const inp = page.locator('#v-watch .w-side input').first();
      await inp.scrollIntoViewIfNeeded();
      await inp.fill('GXの補助金');
      const top0 = await inp.evaluate(el => el.getBoundingClientRect().top);
      // ここから、読み上げの欄に書かれた文を控える（届く前に控えはじめる）
      const waited = await page.locator(`${card}.wm-wait`).count();
      await spyLive(page);
      await page.waitForFunction(sel => !document.querySelector(sel + '.wm-wait'), card, { timeout: 10000 }).catch(() => undefined);
      const after = await page.locator(card).innerText();
      const top1 = await inp.evaluate(el => el.getBoundingClientRect().top);
      check(where, `届いたら、その案件のカードに入れかわる（段階の線つき）（${scheme}）`, (await page.locator(`${card} ol.life > li`).count()) === lateMatter.steps.length && !after.includes('見当たりません'), after.slice(0, 120));
      check(
        where,
        `届いても、打った文字・フォーカス・見ている所はそのまま（${scheme}）`,
        (await inp.inputValue()) === 'GXの補助金' && (await inp.evaluate(el => el === document.activeElement)) && Math.abs(top1 - top0) <= 2,
        { value: await inp.inputValue(), top0, top1 }
      );
      // 届くまでは言い切れなかった「前回からの変化」を、届いたところで1文だけ、お知らせの欄で言う（欄の行をどれも読み上げない）
      await page.waitForTimeout(300);
      const lateSaid = await liveLog(page);
      const lateRows = await page.locator('#w-digest .rows .row').count();
      check(
        where,
        `届いて、前回からの変化が言い切れるようになったら、お知らせの欄で1文だけ言う（${scheme}）`,
        waited === 1 && lateSaid.length === 1 && lateSaid[0].at === 'ykSay' && (lateRows ? new RegExp(`^前回.+に見たときから、${lateRows}件の変化があります$`).test(lateSaid[0].text) : lateSaid[0].text === '前回見たときから、変化はありません'),
        { waited, lateRows, lateSaid }
      );
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.watch') || 'null'));
      check(where, `届いても、ウォッチの中身（保存したもの）は変えない（${scheme}）`, !!saved && saved.matters.map(m => m.id).join() === lateMatter.id, saved);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-matters-landed-390-${scheme}.png`) });
      check(where, `コンソールにエラーや警告がない（${scheme}）`, errors.length === 0, errors.slice(0, 5));
      await F.fallbackProof(page, `${where}（${scheme}）`);
      await context.close();
    }

    // アドレスが、まだ届いていない案件を指している（#watch/案件）。何もしていなければ、届いたときに、その案件を見せる
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (url.includes('/data/matters.json')) await new Promise(r => setTimeout(r, 3000));
        return route.continue().catch(() => undefined);
      });
      const page = await context.newPage();
      await page.goto(BASE + '#watch/' + encodeURIComponent(lateMatter.id));
      await page.waitForSelector('section.view[data-view="watch"]');
      const box = await page.locator('#v-watch .wm-wait').first().innerText();
      check(where, '指している案件が届くまでは「この案件を読み込んでいます」', box.includes('この案件を読み込んでいます…') && !box.includes('見当たりません'), box);
      await page.waitForSelector(`[id="wa-${lateMatter.id}"]`, { timeout: 10000 }).catch(() => undefined);
      const inView = await page
        .locator(`[id="wa-${lateMatter.id}"]`)
        .evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.top < innerHeight && r.bottom > 0;
        })
        .catch(() => false);
      check(where, '届いたら、その案件の中身を出して見せる', inView && (await page.locator('#v-watch .wm-wait').count()) === 0, undefined);
      await context.close();
    }

    // 答えないままの案件のファイル：時間を区切って「読み込めませんでした」にし、そのファイルだけを読み直せる
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.addInitScript(w => {
        if (!sessionStorage.getItem('yk-seeded')) {
          localStorage.setItem('yukue.watch', w);
          sessionStorage.setItem('yk-seeded', '1');
        }
      }, lateWatch(lateMatter));
      let silent = true;
      const hung = [];
      await context.route('**/*', route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (silent && url.includes('/data/matters.json')) {
          hung.push(route);
          return undefined;
        }
        return route.continue();
      });
      const page = await context.newPage();
      await page.clock.install({ time: NOW_MS });
      await page.goto(BASE + '#watch');
      await page.clock.fastForward('00:02');
      await page.waitForSelector(`${card}.wm-wait`, { timeout: 5000 }).catch(() => undefined);
      check(where, '答えないあいだも画面は出て、案件は「読み込んでいます」', (await page.locator(card).innerText()).includes('この案件の中身を読み込んでいます…'), await page.locator('#v-watch').innerText().catch(() => ''));
      await page.clock.fastForward('00:16');
      await page.waitForFunction(sel => /読み込めませんでした/.test((document.querySelector(sel) || {}).textContent || ''), card, { timeout: 5000 }).catch(() => undefined);
      const failed = await page.locator(card).innerText();
      const note = page.locator('#w-digest .file-note');
      check(
        where,
        '答えないままなら、時間を区切って「読み込めませんでした」と書き、読み直せる（「見当たりません」とは言わない）',
        failed.includes('この案件の中身を読み込めませんでした。') && !failed.includes('見当たりません') && (await note.getAttribute('data-state')) === 'failed' && (await page.locator(`${card} button:has-text("もう一度読み込む")`).count()) === 1,
        failed
      );
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'late-matters-failed-1440-light.png') });
      silent = false;
      for (const r of hung) await r.abort().catch(() => undefined);
      await page.locator(`${card} button:has-text("もう一度読み込む")`).click();
      await page.waitForSelector(`${card} ol.life`, { timeout: 8000 }).catch(() => undefined);
      check(where, '「もう一度読み込む」で、その案件のカードが入り、フォーカスはそのカードに残る', (await page.locator(`${card} ol.life`).count()) === 1 && (await page.evaluate(id => (document.activeElement || {}).id === id, `wm-${lateMatter.id}`)), await page.evaluate(() => (document.activeElement || {}).id));
      await context.close();
    }
  } else skip('データが届かない', '案件のファイルがおくれて届くとき', 'データに、手で書いた案件（m:）が無い');

  // ホーム：締切と予定・動きのまとめ・補助金のファイルが失敗したら、黙って落とさず、そう書いて読み直せる
  {
    const where = 'データが届かない';
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    let fail = true;
    await context.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (fail && /\/data\/(calendar|briefing)\.json|\/data\/programs\/jgrants\.json/.test(url)) return route.fulfill({ status: 503, body: 'busy' });
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    await page.waitForSelector('.home-agenda .file-note[data-state="failed"]', { timeout: 5000 }).catch(() => undefined);
    const agenda = await page.locator('.home-agenda').innerText();
    const brief = await page.locator('.brief .file-note').innerText().catch(() => '');
    const grants = await page.locator('#homeGrantsH').locator('xpath=..').innerText();
    check(where, 'ホーム：締切と予定が読めなければ、そう書き（「ありません」とは言わない）、読み直せる', agenda.includes('締切と予定・受付中の補助金を読み込めませんでした。') && !agenda.includes('いまのところありません') && (await page.locator('.home-agenda .file-note button:has-text("もう一度読み込む")').count()) === 1 && !JARGON.test(agenda), agenda);
    check(where, 'ホーム：動きのまとめが読めなければ、そう書いて読み直せる', brief.includes('動きのまとめを読み込めませんでした。') && brief.includes('もう一度読み込む'), brief);
    check(where, 'ホーム：補助金の札も、読めなかったと書く（0 とも「—」とも書かない）', grants.includes('読み込めませんでした') && !/—|\b0件/.test(grants), grants);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'late-home-failed-1440-light.png'), fullPage: true });
    fail = false;
    await page.locator('.home-agenda .file-note button').click();
    await page.waitForFunction(() => !document.querySelector('.home-agenda .file-note'), null, { timeout: 8000 }).catch(() => undefined);
    check(where, '「もう一度読み込む」で、そのファイルだけを読み直して入れる（フォーカスは、その節に残る）', (await page.locator('.home-agenda .file-note').count()) === 0 && (await page.locator('.home-agenda .ag-row').count()) > 0 && (await page.evaluate(() => !!(document.activeElement && document.activeElement.closest('.home-agenda')))), await page.locator('.home-agenda').innerText());
    check(where, '読み直した補助金は、ホームの札にも入る', (await page.locator('#homeGrantsH').locator('xpath=..').locator('.fig-n').count()) === 1, undefined);
    await page.locator('.brief .file-note button').click();
    await page.waitForFunction(() => !document.querySelector('.brief .file-note'), null, { timeout: 8000 }).catch(() => undefined);
    check(where, '動きのまとめも、読み直して入る', (await page.locator('.brief .file-note').count()) === 0 && (await page.locator('.brief .brief-item').count()) > 0, undefined);
    await context.close();
  }

  // ウォッチの待ち受け：受付中の補助金（待ち受けに合うものの一部）が届くまで・読めないあいだは、節の頭にそのファイルの1行（読めなければ読み直せる）。
  // 合うものの数は言い切らず（「22+件」、さがすと同じ）、ほかのデータに合うものが無い条件も「まだ出ていません」とは言わない
  {
    const where = 'データが届かない';
    // ひらがな・かたかなと全角・半角をそろえる（lib/text.ts の foldText と同じ向き）
    const fold = s => String(s).normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
    const others = [...data.programs.map(p => p.name || ''), ...data.updates.items.map(u => u.title || '')].map(fold);
    // 受付中の補助金の題にだけあることば（制度・政策の動きの題には無い）。この条件に合うものは、受付中の補助金にしかない
    const wordOf = gs =>
      gs
        .map(g => String(g.title).replace(/^[「『]/, '').slice(0, 10))
        .find(w => w.length >= 6 && !others.some(t => t.includes(fold(w))));
    // そういうことばが無いデータでは、実際の補助金を写して受付中にしたもの（cases.cjs の openGrant。題は「確かめ用：」で始まるので、
    // 題のはじめの10字は、制度・政策の動きの題には無い）を、どの文脈でも、Jグランツのファイルに足して答える
    const onlyReal = cases.real(wordOf(listedGrants(data, today)));
    const onlyC = onlyReal ? null : cases.openGrant(data, today);
    const only = onlyReal || wordOf([onlyC.item]);
    cases.ran(where, '受付中の補助金にだけ合う待ち受け', onlyC ? onlyC.item : { id: only }, '受付中の補助金の題にだけあることばが、データに無い', onlyC && onlyC.from);
    const cond = (id, q, words) => ({ id, q, kind: ['補助金・助成金'], words, aud: [], theme: [], area: [] });
    check(where, '受付中の補助金にだけ合う待ち受け：そのことばがある（データに無ければ作る）', !!only, onlyC && onlyC.item.title);
    {
      const conds = [cond('yk-all', '補助金・助成金', []), ...(only ? [cond('yk-only', only, [only])] : [])];
      const watch = JSON.stringify({ matters: [], conds, deadlines: [], follow: [], seen: '2026-01-01T00:00:00.000Z' });
      for (const mode of ['waiting', 'failed']) {
        for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
          const label = `${mode === 'waiting' ? '届くまで' : '読めないとき'}・${size.width}px`;
          const context = await browser.newContext({ viewport: size, colorScheme: size.width === 390 ? 'light' : 'dark' });
          await context.addInitScript(w => {
            if (!sessionStorage.getItem('yk-seeded')) {
              localStorage.setItem('yukue.watch', w);
              sessionStorage.setItem('yk-seeded', '1');
            }
          }, watch);
          let release;
          const gate = new Promise(r => (release = r));
          let fail = mode === 'failed';
          await context.route('**/*', async route => {
            const url = route.request().url();
            if (!url.startsWith(BASE)) return route.abort();
            if (url.includes('/data/programs/jgrants.json')) {
              if (mode === 'waiting') await gate;
              else if (fail) return route.fulfill({ status: 503, body: 'busy' });
              if (onlyC) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(onlyC.files['programs/jgrants.json']) }).catch(() => undefined);
            }
            return route.continue().catch(() => undefined);
          });
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
          await page.goto(BASE + '#watch');
          await page.waitForSelector('section.view[data-view="watch"]');
          await page.waitForSelector(`#w-stand > .file-note[data-state="${mode}"]`, { timeout: 8000 }).catch(() => undefined);
          /** 待ち受けの札の、数の行と、合うものが無いときの行（読み上げだけの文は除く） */
          const cards = () =>
            page.evaluate(() => {
              const seen = el => {
                if (!el) return null;
                const c = el.cloneNode(true);
                for (const s of c.querySelectorAll('.sr')) s.remove();
                return c.textContent.replace(/\s+/g, ' ').trim();
              };
              const card = id => {
                const el = document.getElementById(id);
                return el ? { count: seen(el.querySelector('.w-row-m')), none: seen(el.querySelector('.ws-none')), sr: (el.querySelector('.w-row-m .sr') || {}).textContent || null } : null;
              };
              const note = document.querySelector('#w-stand > .file-note');
              return { all: card('ws-yk-all'), only: card('ws-yk-only'), note: note ? { state: note.dataset.state, text: note.textContent, retry: !!note.querySelector('button') } : null };
            });
          const late = await cards();
          check(
            where,
            `ウォッチの待ち受け（${label}）：節の頭に、受付中の補助金の1行（${mode === 'waiting' ? '読み込んでいます' : '読めなかったと書いて読み直せる'}）`,
            !!late.note && late.note.state === mode && late.note.text.includes(mode === 'waiting' ? '受付中の補助金を読み込んでいます…' : '受付中の補助金を読み込めませんでした。') && late.note.retry === (mode === 'failed'),
            late.note
          );
          const lateAll = late.all && late.all.count ? Number((late.all.count.match(/いま合うもの (\d+)\+件/) || [])[1]) : NaN;
          check(
            where,
            `ウォッチの待ち受け（${label}）：合うものの数は言い切らず「N+件」（わけは読み上げで言う）`,
            Number.isFinite(lateAll) && !!late.all.sr && late.all.sr.includes('受付中の補助金は'),
            late.all
          );
          if (only) {
            check(
              where,
              `ウォッチの待ち受け（${label}）：受付中の補助金にしか合わない条件を「まだ出ていません」と言わず、確かめた時刻も出さない`,
              !!late.only && !late.only.count && !!late.only.none && late.only.none.startsWith('読み込めたデータには、合うものはありません') && !late.only.none.includes('まだ出ていません') && late.only.none.includes(mode === 'waiting' ? '受付中の補助金は、読み込んでいます…' : '受付中の補助金は、読み込めませんでした') && !late.only.none.includes('最後に確かめた'),
              { only, card: late.only }
            );
          }
          if (SHOTS) {
            await page.locator('#w-stand').scrollIntoViewIfNeeded();
            await page.screenshot({ path: path.join(SHOTS, `late-watch-stand-${mode}-${size.width}.png`) });
          }
          // 届く（読み直す）と、節の頭の1行は消え、数は言い切る。受付中の補助金にだけ合う条件にも、合うものが出る
          if (mode === 'waiting') release();
          else {
            fail = false;
            await page.locator('#w-stand > .file-note button').click();
          }
          await page.waitForFunction(o => !document.querySelector('#w-stand > .file-note') && (!o || !!document.querySelector('#ws-yk-only .w-row-m')), !!only, { timeout: 8000 }).catch(() => undefined);
          const done = await cards();
          const doneAll = done.all && done.all.count ? Number((done.all.count.match(/いま合うもの (\d+)件/) || [])[1]) : NaN;
          check(
            where,
            `ウォッチの待ち受け（${label}）：${mode === 'waiting' ? '届いたら' : '「もう一度読み込む」で読めたら'}、数を言い切り（読めたものだけの数より多いか同じ）、受付中の補助金に合うものも出る`,
            !done.note && Number.isFinite(doneAll) && doneAll >= lateAll && (!only || (!!done.only && /^いま合うもの \d+件/.test(done.only.count || ''))) && !done.all.sr,
            { lateAll, done }
          );
          if (mode === 'failed') check(where, `ウォッチの待ち受け（${label}）：読み直したあとも、フォーカスは待ち受けの節に残る`, await page.evaluate(() => !!(document.activeElement && document.activeElement.closest('#w-stand'))), await page.evaluate(() => (document.activeElement || {}).id));
          check(where, `コンソールにエラーがない（ウォッチの待ち受け・${label}）`, errors.length === 0, errors.slice(0, 5));
          await context.close();
        }
      }
    }
  }

  // おくれて届いたファイルで、読んでいる所が動かない。上の帯・下のタブのリンクやさがす欄を押したあと（フォーカスはそこに残る）、
  // ホイールで下へ読み進めていても、届いたときに、読んでいる所を動かさない（フォーカスの残った所ではなく、読む位置を目印にする：App.tsx の holdPlace）
  {
    const where = 'データが届かない';
    const LATE = { matters: /\/data\/matters\.json/, all: /\/data\/(matters|calendar|briefing)\.json|\/data\/programs\/jgrants\.json/ };
    const holdWatch = lateMatter ? lateWatch(lateMatter) : null;
    const cases = [
      // ヘッダーの目の印でウォッチを開き、待ち受けの節まで読み進める（案件のファイルがおくれる）
      { name: 'ヘッダーのウォッチを押してから読み進める', late: 'matters', sel: '#v-watch .w-side', off: 150, prepare: async page => {
        await page.locator('.hdr a[href="#watch"]:visible').first().click();
        await page.waitForSelector('#v-watch');
      } },
      // ホームのさがす欄を押してから、下の札まで読み進める（4つともおくれる）
      { name: 'さがす欄を押してから読み進める', late: 'all', sel: '.home-figs', off: 200, prepare: async page => page.locator('.home-sx-inp').click() },
      // 下のタブ（狭い画面）か上のナビの「ホーム」を押してから、下の札まで読み進める
      { name: '「ホーム」を押してから読み進める', late: 'all', sel: '.home-figs', off: 200, prepare: async page => page.locator('a:visible', { hasText: /^ホーム$/ }).first().click() }
    ];
    for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      for (const c of cases) {
        // 書体は、この確かめが自分で止める（.woff2 を止める）。共通の準備（scripts/lib/faces.cjs）は何もしない
        const context = await browser.newContext({ viewport: size, faces: 'first-visit' });
        if (holdWatch) {
          await context.addInitScript(w => {
            if (!sessionStorage.getItem('yk-seeded')) {
              localStorage.setItem('yukue.watch', w);
              sessionStorage.setItem('yk-seeded', '1');
            }
          }, holdWatch);
        }
        // おくれるファイルは、読み進めるまで止めておき、それから届ける（届く時刻を、機械の速さに左右させない）。
        // 書体は、データが落ち着いてから読むので、届いた直後に入れかわって行の高さが変わる。ここでは書体を止めて、届いたファイルだけを見る
        let release;
        const gate = new Promise(r => (release = r));
        let waiting = 0;
        let landed = 0;
        await context.route('**/*', async route => {
          const url = route.request().url();
          if (!url.startsWith(BASE) || /\.woff2(\?|$)/.test(url)) return route.abort();
          if (LATE[c.late].test(url)) {
            waiting++;
            await gate;
            await route.continue().catch(() => undefined);
            landed++;
            return undefined;
          }
          return route.continue().catch(() => undefined);
        });
        const page = await context.newPage();
        await page.goto(BASE + '#home');
        await page.waitForSelector('section.view[data-view="home"]');
        await c.prepare(page);
        const focus0 = await page.evaluate(() => (document.activeElement && document.activeElement !== document.body ? document.activeElement.tagName : 'BODY'));
        const top = await page.locator(c.sel).evaluate(el => el.getBoundingClientRect().top);
        await page.mouse.move(Math.round(size.width / 2), 400);
        await page.mouse.wheel(0, Math.max(0, top - c.off));
        await page.waitForTimeout(400);
        const before = await page.locator(c.sel).evaluate(el => el.getBoundingClientRect().top);
        release();
        for (let i = 0; i < 100 && landed < waiting; i++) await page.waitForTimeout(50);
        await page.waitForTimeout(900);
        const after = await page.locator(c.sel).evaluate(el => el.getBoundingClientRect().top);
        check(
          where,
          `${c.name}：届いても、読んでいる所は動かない（${size.width}px。フォーカスは${focus0}に残ったまま）`,
          landed > 0 && landed === waiting && Math.abs(after - before) <= 6,
          { before: Math.round(before), after: Math.round(after), landed, waiting }
        );
        await context.close();
      }
    }

    // ページのいちばん上で、題と件数を見ているあいだ（ウォッチを開いたまま、スクロールしていない）は、届いても、ページを動かさない。
    // 広い画面のホームで、右の段（締切と予定）を読んでいるときに、左の段（動きのまとめ）だけが伸びても、右の段を動かさない
    const still = [
      // 上の帯（狭い画面では下のタブ）のウォッチを押して、そのまま上を見ている（案件のファイルがおくれる）
      { name: 'ウォッチを開いて、いちばん上を見ている', late: /\/data\/matters\.json/, sizes: [{ width: 390, height: 844 }, { width: 1440, height: 900 }], sel: '#v-watch h1', prepare: async page => {
        await page.locator('.tabbar a[href="#watch"]:visible, .hdr a[href="#watch"]:visible').first().click();
        await page.waitForSelector('#v-watch');
        await page.waitForTimeout(200);
      } },
      // 指やトラックパッドが少し触れただけ（題も件数も見えたまま）なら、いちばん上と同じ：届いても、ページを動かさない
      { name: 'ウォッチを開いて、ほんの少しだけ動かした（題は見えたまま）', y: 6, late: /\/data\/matters\.json/, sizes: [{ width: 390, height: 844 }, { width: 1440, height: 900 }], sel: '#v-watch h1', prepare: async page => {
        await page.locator('.tabbar a[href="#watch"]:visible, .hdr a[href="#watch"]:visible').first().click();
        await page.waitForSelector('#v-watch');
        await page.evaluate(() => window.scrollTo(0, 6));
        await page.waitForTimeout(200);
      } },
      // ホイールで締切と予定まで読み進める（ポインターは右の段の上。動きのまとめのファイルがおくれる）
      { name: '広い画面のホームで、右の段の締切と予定を読んでいる（ポインターは右の段）', late: /\/data\/briefing\.json/, sizes: [{ width: 1440, height: 900 }], sel: '#homeAgendaH', prepare: async page => {
        const r = await page.locator('#homeAgendaH').evaluate(el => {
          const b = el.getBoundingClientRect();
          return { x: b.left + b.width / 2, top: b.top };
        });
        await page.mouse.move(Math.round(r.x), 400);
        await page.mouse.wheel(0, Math.max(0, r.top - 120));
        await page.waitForTimeout(400);
      } },
      // キーボードやスクロールバーで締切と予定まで来た（ポインターを使っていない）。どちらの段を読んでいるか分からないので、動かさない
      { name: '広い画面のホームで、右の段の締切と予定を読んでいる（ポインターなし）', late: /\/data\/briefing\.json/, sizes: [{ width: 1440, height: 900 }], sel: '#homeAgendaH', prepare: async page => {
        await page.locator('#homeAgendaH').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120));
        await page.waitForTimeout(400);
      } }
    ];
    for (const c of still) {
      for (const size of c.sizes) {
        // 書体は、この確かめが自分で止める（.woff2 を止める）。共通の準備（scripts/lib/faces.cjs）は何もしない
        const context = await browser.newContext({ viewport: size, faces: 'first-visit' });
        if (holdWatch) {
          await context.addInitScript(w => {
            if (!sessionStorage.getItem('yk-seeded')) {
              localStorage.setItem('yukue.watch', w);
              sessionStorage.setItem('yk-seeded', '1');
            }
          }, holdWatch);
        }
        let release;
        const gate = new Promise(r => (release = r));
        let waiting = 0;
        let landed = 0;
        await context.route('**/*', async route => {
          const url = route.request().url();
          if (!url.startsWith(BASE) || /\.woff2(\?|$)/.test(url)) return route.abort();
          if (c.late.test(url)) {
            waiting++;
            await gate;
            await route.continue().catch(() => undefined);
            landed++;
            return undefined;
          }
          return route.continue().catch(() => undefined);
        });
        const page = await context.newPage();
        await page.goto(BASE + '#home');
        await page.waitForSelector('section.view[data-view="home"]');
        await c.prepare(page);
        const at = () => page.evaluate(sel => ({ y: Math.round(window.scrollY), top: Math.round(document.querySelector(sel).getBoundingClientRect().top) }), c.sel);
        const before = await at();
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-hold-still-${still.indexOf(c)}-${size.width}-before.png`) });
        release();
        for (let i = 0; i < 100 && landed < waiting; i++) await page.waitForTimeout(50);
        await page.waitForTimeout(900);
        const after = await at();
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-hold-still-${still.indexOf(c)}-${size.width}-after.png`) });
        const top = c.sel === '#v-watch h1';
        const y0 = c.y ?? 0;
        check(
          where,
          `${c.name}：届いても、${top ? 'ページは動かない（題と件数が見えたまま）' : '読んでいる見出しは動かない'}（${size.width}px）`,
          landed > 0 && landed === waiting && (top ? before.y === y0 && after.y === y0 && Math.abs(after.top - before.top) <= 1 : Math.abs(after.top - before.top) <= 6),
          { before, after, landed, waiting }
        );
        await context.close();
      }
    }
  }

  // 「AIに聞く」（かんたん応答）と「このサイトについて」も、ファイルの今を読んでから答える。
  // 案件・まとめ・受付中の補助金を待っているあいだは「読み込んでいます」、読めなければ「読み込めませんでした」と、答えの下に、そのファイルだけを読み直すボタン。
  // 0件・「変化はありません」・「まだウォッチしていません」・規則で作ったまとめ、とは言わない
  if (lateMatter) {
    const where = 'データが届かない';
    const LATE_FILES = /\/data\/(matters|briefing)\.json|\/data\/programs\/jgrants\.json/;
    /** 質問して、答え（文とボタン）を返す。動きを減らす設定なので、文は一度に出る */
    const askChat = async (page, q) => {
      const before = await page.locator('.dock .msg.ai').count();
      await page.fill('#q', q);
      await page.keyboard.press('Enter');
      await page.waitForFunction(k => {
        const ms = document.querySelectorAll('.dock .msg.ai');
        const last = ms[ms.length - 1];
        return ms.length > k && !!last && !last.querySelector('.thinking') && !!last.querySelector('.bub');
      }, before, { timeout: 15000 });
      await page.waitForTimeout(200);
      const last = page.locator('.dock .msg.ai').last();
      return { text: await last.locator('.bub').innerText(), buttons: await last.locator('.act').allInnerTexts() };
    };
    /** 「このサイトについて」の「動きのまとめ」の行：印と、たたんだ本文 */
    const briefRow = page =>
      page.evaluate(() => {
        const d = [...document.querySelectorAll('#about-rules .about-fd')].find(x => [...x.querySelector('summary').childNodes].some(n => n.nodeType === 3 && n.textContent.trim() === '動きのまとめ'));
        return d ? { marks: [...d.querySelectorAll('.about-mk')].map(m => m.textContent), body: d.querySelector('.about-fd-b').textContent, state: (d.querySelector('.file-note') || {}).dataset?.state ?? null } : null;
      });
    const watchQ = 'いま何をウォッチしている？';
    const matterQ = `「${lateMatter.title}」は、その後どうなった？`;
    const briefQ = 'きょうの動きをまとめて教えて';
    for (const mode of ['waiting', 'failed']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      await context.addInitScript(w => {
        if (!sessionStorage.getItem('yk-seeded')) {
          localStorage.setItem('yukue.watch', w);
          sessionStorage.setItem('yk-seeded', '1');
        }
      }, lateWatch(lateMatter));
      // waiting：止めておき、あとで届ける／failed：503 で答え、読み直しからはふつうに届ける
      let release;
      const gate = new Promise(r => (release = r));
      let fail = mode === 'failed';
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (LATE_FILES.test(url)) {
          if (mode === 'waiting') {
            await gate;
            return route.continue().catch(() => undefined);
          }
          if (fail) return route.fulfill({ status: 503, body: 'busy' });
        }
        return route.continue().catch(() => undefined);
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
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
      if (!(await page.locator('#shell.dock-open').count())) await page.click('.hdr .btn-ai');
      await page.waitForSelector('#shell.dock-open');
      const sum = await askChat(page, watchQ);
      check(
        where,
        `チャット「${watchQ}」：案件を0件と言わず、保存した題で並べ、「変化はありません」とは言わない（${mode}）`,
        sum.text.includes('いまウォッチしているのは、案件1件、') &&
          sum.text.includes(`・${lateMatter.title}（${mode === 'waiting' ? '中身を読み込んでいます…' : '中身を読み込めませんでした'}）`) &&
          !sum.text.includes('変化はありません') &&
          (mode === 'waiting' ? !sum.buttons.some(b => b.includes('もう一度読み込む')) : sum.buttons.includes('ウォッチの案件をもう一度読み込む')) &&
          !JARGON.test(sum.text),
        sum
      );
      const one = await askChat(page, matterQ);
      check(
        where,
        `チャット：ウォッチしている案件は、動き1件だけの代わりでは答えず、「まだウォッチしていません」とも言わない（${mode}）`,
        one.text.startsWith(`「${lateMatter.title}」の中身（ウォッチの案件）を${mode === 'waiting' ? '読み込んでいます…' : '読み込めませんでした'}`) && !one.text.includes('まだウォッチしていません') && !one.text.includes('段階です'),
        one
      );
      const brief = await askChat(page, briefQ);
      check(
        where,
        `チャット：まとめを聞かれたら、まとめのファイルが${mode === 'waiting' ? 'まだ届いていない' : '読めなかった'}と先に言う（${mode}）`,
        brief.text.startsWith(mode === 'waiting' ? '動きのまとめは、まだ読み込んでいるところです' : '動きのまとめを読み込めませんでした') && (mode === 'waiting' || brief.buttons.includes('動きのまとめをもう一度読み込む')),
        brief
      );
      const dl = await askChat(page, '締切が近いものは？');
      check(
        where,
        `チャット：受付中の補助金が${mode === 'waiting' ? 'まだ届いていない' : '読めなかった'}ときは、締切の近い補助金が無いとは言わない（${mode}）`,
        dl.text.includes(mode === 'waiting' ? '受付中の補助金（Jグランツ）は、まだ読み込んでいるところです。' : '受付中の補助金（Jグランツ）を読み込めませんでした。') && (mode === 'waiting' || dl.buttons.includes('受付中の補助金をもう一度読み込む')),
        dl
      );
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-chat-${mode}-1440-light.png`) });
      if (mode === 'waiting') {
        release();
      } else {
        // 答えの下のボタンで、案件のファイルだけを読み直す
        fail = false;
        await page.locator('.dock .act', { hasText: 'ウォッチの案件をもう一度読み込む' }).first().click();
      }
      await page.evaluate(() => (location.hash = '#watch'));
      await page.waitForSelector(`[id="wm-${lateMatter.id}"] ol.life`, { timeout: 10000 }).catch(() => undefined);
      const again = await askChat(page, watchQ);
      check(
        where,
        `チャット：${mode === 'waiting' ? '届いたら' : '答えの下の「もう一度読み込む」で読み直したら'}、ふだんどおり段階つきで答える`,
        again.text.includes(`・${lateMatter.title}（`) && !again.text.includes('読み込') && !again.buttons.some(b => b.includes('もう一度読み込む')),
        again
      );
      check(where, `コンソールにエラーがない（チャット・${mode}）`, errors.length === 0, errors.slice(0, 5));
      await context.close();
    }

    // 答えの下の「ウォッチの案件をもう一度読み込む」を押す：「AIに聞く」は閉じず（狭い画面でも）、
    // その答えの下に、読み直しの今を出す（読み込んでいます… → 読み込めました／読み込めませんでした）。読めたら、読み直しのボタンは消える。
    // 読み直しているあいだも、ボタンは同じ場所に置いたまま（押せないと伝えるだけ）。フォーカスは押したボタンに残り、また読めなければ、
    // そのまま押し直せる（広い画面ではキーボードで、狭い画面では押して確かめる）
    for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      for (const outcome of ['ok', 'again']) {
        const label = `${size.width}px・${outcome === 'ok' ? '読めた' : 'また読めない'}`;
        const context = await browser.newContext({ viewport: size, reducedMotion: 'reduce' });
        await context.addInitScript(w => {
          if (!sessionStorage.getItem('yk-seeded')) {
            localStorage.setItem('yukue.watch', w);
            sessionStorage.setItem('yk-seeded', '1');
          }
        }, lateWatch(lateMatter));
        let fail = true;
        let requests = 0;
        let gate = null;
        await context.route('**/*', async route => {
          const url = route.request().url();
          if (!url.startsWith(BASE)) return route.abort();
          if (url.includes('/data/matters.json')) {
            requests++;
            if (gate) await gate;
            if (fail) return route.fulfill({ status: 503, body: 'busy' });
          }
          return route.continue().catch(() => undefined);
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
        await page.goto(BASE + '#home');
        await page.waitForSelector('section.view[data-view="home"]');
        await page.waitForFunction(() => /ウォッチの案件を読み込めませんでした/.test(document.getElementById('main').textContent || ''), null, { timeout: 8000 }).catch(() => undefined);
        if (!(await page.locator('#q').isVisible().catch(() => false))) {
          await page.locator('.tabbar button:visible, .tabbar a:visible, .hdr .btn-ai:visible', { hasText: /AIに聞く/ }).first().click();
          await page.waitForSelector('#q', { state: 'visible' });
        }
        const first = await askChat(page, watchQ);
        const answer = page.locator('.dock .msg.ai').last();
        const button = answer.locator('.act', { hasText: 'ウォッチの案件をもう一度読み込む' });
        check(where, `チャットの読み直し（${label}）：答えの下に「ウォッチの案件をもう一度読み込む」がある`, (await button.count()) === 1, first);
        // 読み直しの答えを止めておき、読んでいるあいだの答えの下を見る
        let release;
        gate = new Promise(r => (release = r));
        if (outcome === 'ok') fail = false;
        const n0 = requests;
        const keys = size.width >= 1000;
        /**
         * 読み直しのボタンを押す（広い画面ではキーボードで）。busy は、押せないと伝えているあいだに押すとき：
         * Playwright は、押せないと伝えている要素（aria-disabled）を、押せるようになるまで待つので、待たずに押す
         */
        const press = async (busy = false) => {
          if (!keys) return button.click(busy ? { force: true } : {});
          if (!(await button.evaluate(el => el === document.activeElement))) await button.focus();
          return page.keyboard.press('Enter');
        };
        /** フォーカスしている要素（ボタンならその文字） */
        const focused = () =>
          page.evaluate(() => {
            const a = document.activeElement;
            if (!a || a === document.body) return { tag: 'BODY', text: '', dock: false };
            return { tag: a.tagName, text: a.tagName === 'BUTTON' ? (a.textContent || '').trim() : '', dock: !!a.closest('.dock') };
          });
        const RETRY_LABEL = 'ウォッチの案件をもう一度読み込む';
        await press();
        await page.waitForFunction(() => {
          const ms = document.querySelectorAll('.dock .msg.ai');
          const n = ms[ms.length - 1] && ms[ms.length - 1].querySelector('.ch-note[data-kind="file"]');
          return !!n && n.textContent === 'ウォッチの案件を読み込んでいます…';
        }, null, { timeout: 5000 }).catch(() => undefined);
        const during = {
          note: await answer.locator('.ch-note[data-kind="file"]').innerText().catch(() => ''),
          buttons: await answer.locator('.act').allInnerTexts(),
          off: await button.getAttribute('aria-disabled').catch(() => null),
          open: await page.locator('#q').isVisible(),
          focus: await focused()
        };
        check(
          where,
          `チャットの読み直し（${label}）：押しても「AIに聞く」を閉じず、答えの下に「読み込んでいます…」。ボタンは同じ場所に置いたまま、押せないと伝え、フォーカスはそのボタンに残る`,
          during.open && during.note === 'ウォッチの案件を読み込んでいます…' && during.buttons.join('|') === first.buttons.join('|') && during.off === 'true' && during.focus.text === RETRY_LABEL && during.focus.dock && requests === n0 + 1,
          { ...during, was: first.buttons, requests, n0 }
        );
        // 読み直しているあいだに、もう一度押しても、何も起きない（同じファイルを2回たのまない）
        await press(true);
        await page.waitForTimeout(150);
        check(where, `チャットの読み直し（${label}）：読み直しているあいだに押しても、もう一度はたのまない`, requests === n0 + 1 && (await page.locator('#q').isVisible()), { requests, n0 });
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-chat-retry-${size.width}-${outcome}-waiting.png`) });
        release();
        gate = null;
        const final = outcome === 'ok' ? 'ウォッチの案件を読み込めました。もう一度聞いてください。' : 'ウォッチの案件を読み込めませんでした。';
        await page.waitForFunction(t => {
          const ms = document.querySelectorAll('.dock .msg.ai');
          const n = ms[ms.length - 1] && ms[ms.length - 1].querySelector('.ch-note[data-kind="file"]');
          return !!n && n.textContent === t;
        }, final, { timeout: 8000 }).catch(() => undefined);
        const done = {
          note: await answer.locator('.ch-note[data-kind="file"]').innerText().catch(() => ''),
          buttons: await answer.locator('.act').allInnerTexts(),
          retries: await page.locator('.dock .act', { hasText: RETRY_LABEL }).count(),
          off: outcome === 'ok' ? null : await button.getAttribute('aria-disabled').catch(() => 'gone'),
          open: await page.locator('#q').isVisible(),
          focus: await focused()
        };
        check(
          where,
          `チャットの読み直し（${label}）：答えの下に「${final}」${outcome === 'ok' ? '、読み直しのボタンは消える（フォーカスは「AIに聞く」の中に残る）' : '、ボタンは同じ場所で、また押せる（フォーカスも、そのボタンのまま）'}（「AIに聞く」は開いたまま）`,
          done.open && done.focus.dock && done.note === final && (outcome === 'ok' ? done.retries === 0 : done.buttons.join('|') === first.buttons.join('|') && done.off === null && done.focus.text === RETRY_LABEL),
          { ...done, was: first.buttons }
        );
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `late-chat-retry-${size.width}-${outcome}-done.png`) });
        if (outcome === 'again') {
          // フォーカスを動かさずに、そのまま押し直せる。こんどは読める
          fail = false;
          await press();
          const ok = 'ウォッチの案件を読み込めました。もう一度聞いてください。';
          await page.waitForFunction(t => {
            const ms = document.querySelectorAll('.dock .msg.ai');
            const n = ms[ms.length - 1] && ms[ms.length - 1].querySelector('.ch-note[data-kind="file"]');
            return !!n && n.textContent === t;
          }, ok, { timeout: 8000 }).catch(() => undefined);
          const third = {
            note: await answer.locator('.ch-note[data-kind="file"]').innerText().catch(() => ''),
            retries: await page.locator('.dock .act', { hasText: RETRY_LABEL }).count(),
            open: await page.locator('#q').isVisible(),
            focus: await focused()
          };
          check(
            where,
            `チャットの読み直し（${label}）：また読めなかったあと、そのまま押し直せば読み直し、読めたらボタンは消える`,
            third.open && third.focus.dock && third.note === ok && third.retries === 0 && requests === n0 + 2,
            { ...third, requests, n0 }
          );
        }
        if (outcome === 'ok') {
          const again = await askChat(page, watchQ);
          check(where, `チャットの読み直し（${label}）：もう一度聞けば、案件の中身で答える`, again.text.includes(`・${lateMatter.title}（`) && !again.text.includes('読み込') && !again.buttons.some(b => b.includes('もう一度読み込む')), again);
        }
        check(where, `コンソールにエラーがない（チャットの読み直し・${label}）`, errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  } else skip('データが届かない', '「AIに聞く」と「このサイトについて」は、ファイルの今を読んでから答える', 'データに、手で書いた案件（m:）が無い');

  /*
   * ---------- 政策の動き：絞り込みと開いた動きはアドレスに。件数は絞り込みの行に。スマホの最初の画面に動きの題。1件を指すアドレスは「この動き」 ----------
   * アドレス（state/route.ts の updatesArg）：押してえらぶ条件は履歴に積み、打ったことばとカードの開け閉めは書きかえる。
   * 読み直し・「戻る」「進む」で、同じ条件・同じ開いた動き・同じ位置に戻る。
   * 件数：絞り込みの行の「35件」（数字が先。読み上げの欄ではない）。変わったら、打ち終わってから「お知らせ」の欄で1回だけ言う。
   * ことばの欄：日本語の変換中は、絞り込まない・アドレスを書かない・読み上げない（確定してから）。
   * 最初の画面（390×844・360×740、明暗）：絞り込みは1行（件数・条件の札・ボタン）にたたみ、1件目は上から300pxまで。
   *   390×844 は動きの題が2つ見え、360×740 は1つめの題と2つめの題の1行めが見える。
   * #updates/動き：その動きだけを「この動き」の節に開いて、フォーカスはその題。一覧は上から60件（うしろのほうまで描かない）。
   * 一覧の中の場所へは、節のリンクを押したときだけ。「戻る」で来た画面へ
   */
  {
    const where = '政策の動きのアドレスと件数';
    console.log(`\n== ${where} ==`);
    const n = x => x.toLocaleString('ja-JP');
    const norm = s => s.normalize('NFKC').toLowerCase();
    const hits = (list, q) => list.filter(u => norm(`${u.title}\n${u.summary}\n${u.ministry}`).includes(norm(q)));
    const laws = visible.filter(u => u.type === 'law');
    // ことば：法律の動きの府省の名前（法律だけの一覧で、1件以上に合う）
    const lawWord = (laws.find(u => u.ministry) || {}).ministry || '';
    const state = page =>
      page.evaluate(() => ({
        hash: decodeURIComponent(location.hash),
        raw: location.hash,
        len: history.length,
        cards: document.querySelectorAll('#v-updates .feed article.up').length,
        cnt: (document.querySelector('#v-updates .up-cnt') || {}).textContent || null,
        conds: [...document.querySelectorAll('#v-updates .up-conds button')].map(b => b.getAttribute('aria-label')),
        q: (document.getElementById('upQ') || {}).value,
        open: [...document.querySelectorAll('#v-updates .feed .up-body')].map(b => b.closest('article.up').id),
        pt: !!document.querySelector('#v-updates .up-pt'),
        y: Math.round(scrollY)
      }));
    const shown = page => page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]') && document.querySelector('#v-updates .feed article.up'));

    if (!laws.length || !lawWord) skip(where, '絞り込みとアドレス', '法律の動き（府省の名前つき）がデータに無い');
    else {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
      const page = await context.newPage();
      await page.goto(BASE + '#updates');
      await shown(page);
      if (await page.locator('#shell.dock-open').count()) {
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      }
      const s0 = await state(page);
      // 件数は、絞り込みの行（ボタン #upF と同じ行）に、数字を先に。読み上げの欄ではない
      const cntLine = await page.evaluate(LIVE => {
        const c = document.querySelector('#v-updates .up-cnt');
        const f = document.getElementById('upF');
        if (!c || !f) return null;
        const a = c.getBoundingClientRect();
        const b = f.getBoundingClientRect();
        return { sameRow: a.top < b.bottom && b.top < a.bottom, live: !!c.closest(LIVE) || !!c.querySelector(LIVE), first: c.firstElementChild && c.firstElementChild.tagName };
      }, LIVE);
      check(where, '件数は、絞り込みのボタンと同じ行に「N件」（数字が先。読み上げの欄ではない）', s0.cnt === `${n(visible.length)}件` && !!cntLine && cntLine.sameRow && !cntLine.live && cntLine.first === 'B', { cnt: s0.cnt, cntLine });
      check(where, '絞り込みの欄は、ボタン（aria-expanded="false"）でたたんだ形から', (await page.getAttribute('#upF', 'aria-expanded')) === 'false' && (await page.locator('#upFP').isHidden()), undefined);

      // 押してえらぶ条件：アドレスに書いて、履歴に積む
      await upOpen(page);
      check(where, '絞り込みのボタンで欄が開く（aria-expanded="true"・aria-controls の欄が見える）', (await page.getAttribute('#upF', 'aria-expanded')) === 'true' && (await page.getAttribute('#upF', 'aria-controls')) === 'upFP' && (await page.locator('#upFP').isVisible()), undefined);
      await page.click('#v-updates .chips[aria-label="種類"] button:has-text("法律")');
      await page.waitForFunction(() => location.hash === '#updates/type=law');
      const s1 = await state(page);
      check(where, '種類をえらぶと、アドレスは #updates/type=law で、履歴に1つ積む', s1.len === s0.len + 1 && s1.cnt === `${n(laws.length)}件` && JSON.stringify(s1.conds) === JSON.stringify(['種類「法律」の条件を外す']), { s0: s0.len, s1 });
      check(where, '条件を変えても、絞り込みの欄は開いたまま', (await page.getAttribute('#upF', 'aria-expanded')) === 'true', undefined);

      // 打ったことば：履歴は積まずに書きかえる。件数は、打ち終わってから1回だけ言う（種類をえらんだときの読み上げは、先に出し切る）
      if (pinned != null) await settleSay(page);
      await spyLive(page);
      await page.focus('#upQ');
      await page.keyboard.type(lawWord);
      const want = hits(laws, lawWord);
      await page.waitForFunction(w => decodeURIComponent(location.hash) === `#updates/type=law&q=${w}`, lawWord);
      if (pinned != null) {
        await settleSay(page);
        const said = (await liveLog(page)).filter(x => x.at === 'ykSay');
        check(where, '件数は、打ち終わってから「お知らせ」の欄で1回だけ「N件」と言う（打つたびには言わない）', JSON.stringify(said) === JSON.stringify([{ at: 'ykSay', text: `${n(want.length)}件` }]), said);
      }
      const s2 = await state(page);
      check(where, 'ことばを打つと、アドレスに書くが、履歴は積まない', s2.len === s1.len && s2.cnt === `${n(want.length)}件` && s2.conds.includes(`ことば「${lawWord}」の条件を外す`), s2);

      // カードを開く：アドレスに open=…（履歴は積まない）。少し下へ動いてから、読み直す
      const target = want[Math.min(2, want.length - 1)];
      const sel = `[id="up-${target.id}"]`;
      await page.click(`${sel} .up-h`);
      await page.waitForSelector(`${sel} .up-body`);
      const openHash = `#updates/type=law&q=${lawWord}&open=${target.id}`;
      const s3 = await state(page);
      check(where, 'カードを開くと、アドレスに開いた動き（open=）を書く。履歴は積まない', s3.hash === openHash && s3.len === s1.len, s3);
      await page.evaluate(sel => {
        const el = document.querySelector(sel);
        window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + scrollY - 120));
      }, sel);
      await page.waitForFunction(() => scrollY > 0).catch(() => undefined);
      // 位置は、スクロールが止まったときに履歴の項目へ書く（App.tsx の useScrollPlace）。時計を進めて書かせる
      if (pinned != null) await page.clock.runFor(1000);
      // 同じ位置：開いたカードが、画面の同じ高さに来る（読み直すと絞り込みの欄はたたんだ形から出るので、その分だけ scrollY は小さくなる。
      // スクロールの仕組みは、上に見えていた要素を同じ高さに戻す：lib/scrollMemory.ts）
      const topOf = sel => page.evaluate(sel => Math.round(document.querySelector(sel).getBoundingClientRect().top), sel);
      const yBefore = await page.evaluate(() => Math.round(scrollY));
      const topBefore = await topOf(sel);
      await page.reload();
      await page.waitForSelector(`${sel} .up-body`);
      await page.waitForFunction(([sel, top]) => Math.abs(document.querySelector(sel).getBoundingClientRect().top - top) <= 2, [sel, topBefore], { timeout: 8000 }).catch(() => undefined);
      const s4 = await state(page);
      const topAfter = await topOf(sel);
      check(
        where,
        '読み直すと、同じ条件（種類・ことば）・同じ開いた動き・同じ位置（開いたカードが画面の同じ高さ）',
        s4.hash === openHash && s4.q === lawWord && s4.cnt === s3.cnt && JSON.stringify(s4.conds) === JSON.stringify(s3.conds) && JSON.stringify(s4.open) === JSON.stringify([`up-${target.id}`]) && s4.y > 0 && Math.abs(topAfter - topBefore) <= 2,
        { s4, yBefore, topBefore, topAfter }
      );
      // 「戻る」：種類をえらぶ前（#updates）へ。「進む」：同じ条件・同じ開いた動き
      await page.goBack();
      await page.waitForFunction(() => location.hash === '#updates');
      await page.waitForFunction(() => !document.querySelector('#v-updates .feed .up-body'));
      const s5 = await state(page);
      check(where, '「戻る」で、種類をえらぶ前（条件なし・開いた動きなし）へ', s5.cnt === `${n(visible.length)}件` && s5.conds.length === 0 && s5.q === '' && s5.open.length === 0, s5);
      await page.goForward();
      await page.waitForFunction(h => decodeURIComponent(location.hash) === h, openHash);
      await page.waitForSelector(`${sel} .up-body`);
      const s6 = await state(page);
      check(where, '「進む」で、同じ条件と同じ開いた動き', s6.q === lawWord && JSON.stringify(s6.conds) === JSON.stringify(s3.conds) && JSON.stringify(s6.open) === JSON.stringify([`up-${target.id}`]), s6);
      // 条件の札で外す（えらんで外すので履歴に積む）。札は消えるので、フォーカスは絞り込みのボタンへ
      const len6 = s6.len;
      await page.click('#v-updates .up-conds button[aria-label^="種類"]');
      await page.waitForFunction(() => !location.hash.includes('type='));
      const s7 = await state(page);
      check(
        where,
        '条件の札を押すと、その条件だけを外す（履歴に積む）。フォーカスは絞り込みのボタンへ',
        !s7.hash.includes('type=') && s7.hash.includes(`q=${lawWord}`) && s7.len === len6 + 1 && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'upF',
        s7
      );
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: path.join(SHOTS, 'updates-conds-390-light.png') });
      }

      // 日本語の変換中は、絞り込まない・アドレスを書かない・読み上げない。確定したら、そのことばで絞る（履歴は積まない）。
      // 新しい文書で開く（同じ文書のままアドレスだけを #updates にすると、条件が変わったので件数を1回読み上げる。それは変換中のものではない）
      await page.goto('about:blank');
      await page.goto(BASE + '#updates');
      await shown(page);
      await upOpen(page);
      await spyLive(page);
      const cdp = await context.newCDPSession(page);
      await page.locator('#upQ').focus();
      const i0 = await state(page);
      const seen = [];
      for (const c of ['こ', 'こそ', 'こそだ', 'こそだて', '子育て']) {
        await cdp.send('Input.imeSetComposition', { text: c, selectionStart: c.length, selectionEnd: c.length });
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const x = await state(page);
        seen.push({ c, value: x.q, cards: x.cards, hash: x.raw, nr: await page.locator('#v-updates .nr').count() });
      }
      if (pinned != null) await settleSay(page);
      const quiet = pinned != null ? await liveLog(page) : [];
      check(
        where,
        'ことばの欄：日本語の変換中は、欄に字を出すだけで、絞り込まない・アドレスを書かない・0件と言わない',
        seen.every(x => x.value === x.c && x.cards === i0.cards && x.hash === '#updates' && x.nr === 0) && quiet.length === 0,
        { seen, quiet }
      );
      await cdp.send('Input.insertText', { text: '子育て' });
      await page.waitForFunction(() => location.hash !== '#updates');
      const i1 = await state(page);
      const kids = hits(visible, '子育て');
      check(where, 'ことばの欄：確定すると、そのことばで絞り、アドレスに書く（履歴は積まない）', i1.hash === '#updates/q=子育て' && i1.len === i0.len && i1.cards === Math.min(60, kids.length), { i1, kids: kids.length });
      await context.close();
    }

    // 見出しの上の行（集めた日時・出どころ）：語のまとまりの途中で折り返さない（「Jグ｜ランツ」「各府｜省」にならない）。
    // 語の文字の範囲が、画面の上で1行に収まっているかを見る（作り方によらない）
    const eyebrowSplit = page =>
      page.evaluate(() => {
        const p = document.querySelector('#v-updates .eyebrow');
        if (!p) return ['（見出しの上の行が無い）'];
        const text = p.textContent;
        const words = ['集めた日時', '各府省', '国会', 'Jグランツから', ...(text.match(/(?:\d{4}年)?\d+月\d+日（[日月火水木金土]）\d+:\d+|（[^）]+）/g) || [])];
        const nodes = [];
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
        const at = i => {
          for (const t of nodes) {
            if (i <= t.length) return [t, i];
            i -= t.length;
          }
          return null;
        };
        const torn = [];
        for (const w of words) {
          const i = text.indexOf(w);
          if (i < 0) {
            torn.push(`（${w} が無い）`);
            continue;
          }
          const r = document.createRange();
          r.setStart(...at(i));
          r.setEnd(...at(i + w.length));
          const tops = new Set([...r.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top)));
          if (tops.size > 1) torn.push(w);
        }
        return torn;
      });
    // 最初の画面：絞り込みは1行にたたみ、1件目は上から300pxまで（スマホの2つの大きさ・明暗）。
    // 390×844 は動きの題が2つとも下のタブより上に見える。360×740 は、1つめの題が全部、2つめの題は1行めまで見える
    // （実データの題は4行になることがあり、2つめを全部入れるにはカードの中身を削ることになるため）
    for (const [w, h, both] of [
      [390, 844, true],
      [360, 740, false]
    ]) {
      for (const scheme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, locale: 'ja-JP' });
        const page = await context.newPage();
        await page.goto(BASE + '#updates');
        await shown(page);
        await fontsSettled(page);
        const m = await page.evaluate(both => {
          const tab = document.querySelector('.tabbar');
          const floor = tab && getComputedStyle(tab).display !== 'none' ? tab.getBoundingClientRect().top : innerHeight;
          const cards = [...document.querySelectorAll('#v-updates .feed article.up')];
          const titles = cards.slice(0, 2).map(c => c.querySelector('.up-title'));
          // 2つめの題の1行めの下の端：題の上の端に、行の高さを足したもの
          const lineBottom = t => t.getBoundingClientRect().top + parseFloat(getComputedStyle(t).lineHeight);
          const bar = document.querySelector('#v-updates .up-bar');
          // 1行：絞り込みの行の中のもの（件数・ボタン）が、どれも同じ高さの帯に重なる
          const rs = bar ? [...bar.children].map(c => c.getBoundingClientRect()) : [];
          const oneRow = rs.length > 1 && Math.max(...rs.map(r => r.top)) < Math.min(...rs.map(r => r.bottom));
          const rt = titles.map(t => t.getBoundingClientRect());
          const two = titles.length === 2 && rt[0].top >= 0 && rt[0].bottom <= floor && (both ? rt[1].bottom <= floor : lineBottom(titles[1]) <= floor);
          return { firstTop: cards.length ? Math.round(cards[0].getBoundingClientRect().top) : null, two, titles: rt.map(r => [Math.round(r.top), Math.round(r.bottom)]), floor: Math.round(floor), oneRow, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        }, both);
        check(`${where}/${w}x${h}/${scheme}`, `最初の画面：絞り込みは1行、動きの題が${both ? '2つ' : '1つと、2つめの1行め'}まで見え、1件目は上から300pxまで、横にはみ出さない`, m.oneRow && m.two && m.firstTop !== null && m.firstTop <= 300 && m.wide <= 0, m);
        const torn = await eyebrowSplit(page);
        check(`${where}/${w}x${h}/${scheme}`, '見出しの上の行：集めた日時・出どころの名前は、語の途中で折り返さない', torn.length === 0, torn);
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS, `updates-first-${w}x${h}-${scheme}.png`) });
        }
        await context.close();
      }
    }
    // いちばん狭い幅（320）でも、見出しの上の行は語の途中で折り返さない
    {
      const context = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: 'ja-JP' });
      const page = await context.newPage();
      await page.goto(BASE + '#updates');
      await shown(page);
      await fontsSettled(page);
      const torn = await eyebrowSplit(page);
      check(`${where}/320x640`, '見出しの上の行：集めた日時・出どころの名前は、語の途中で折り返さない', torn.length === 0, torn);
      await context.close();
    }

    // 1件を見せる動き（components/reveal.ts）が止まった位置を見る。止まるのを待つ：スクロールの位置が、本物のコマで16コマ続けて
    // 変わらず、そのあいだ書体を取りに行っていない（書体の決まりの数も変わらない）まで（コマは document.timeline の時刻で数える。
    // 時計を差しかえた文脈の requestAnimationFrame は、重いと同じコマの中でまとめて呼ばれる）。1200コマ待っても止まらなければ、
    // 止まらなかったとして失敗に数える
    const REST_FRAMES = 16;
    const restOf = page =>
      page.evaluate(
        need =>
          new Promise(done => {
            let last = null;
            let same = 0;
            let at = null;
            let frames = 0;
            let calls = 0;
            const tick = () => {
              const t = document.timeline.currentTime;
              if (t !== at) {
                at = t;
                frames++;
                const now = `${scrollY}|${document.fonts.size}`;
                same = now === last && document.fonts.status !== 'loading' ? same + 1 : 0;
                last = now;
              }
              if (same >= need) return done({ ok: true, frames, y: Math.round(scrollY) });
              if (frames > 1200 || ++calls > 4800) return done({ ok: false, frames, y: Math.round(scrollY) });
              requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
        REST_FRAMES
      );
    // 止まる位置の決まり：見えている高さ（上の帯の下から、下のタブの上まで）から 24px 引いた高さより低い要素は、その高さの真ん中に。
    // 高い要素は、上の端を上の帯の 16px 下に。ページの端では、端で止まる。どれも 2px まで。off は決まりの位置からのずれ（+ は通り過ぎ）
    const restAt = (page, sel) =>
      page.evaluate(sel => {
        const el = document.querySelector(sel);
        if (!el) return { ok: false, missing: sel };
        const box = q => {
          const e = document.querySelector(q);
          const b = e && e.getBoundingClientRect();
          return b && b.height ? b : null;
        };
        const r = el.getBoundingClientRect();
        const hdr = box('.hdr');
        const tab = box('.tabbar');
        const top = hdr ? Math.max(0, hdr.bottom) : 0;
        const bottom = tab ? Math.min(innerHeight, tab.top) : innerHeight;
        const root = document.documentElement;
        const max = Math.max(0, root.scrollHeight - root.clientHeight);
        const tall = r.height > bottom - top - 24;
        const shift = tall ? r.top - (top + 16) : (r.top + r.bottom) / 2 - (top + bottom) / 2;
        const want = Math.min(Math.max(0, scrollY + shift), max);
        const off = scrollY - want;
        const seen = r.top >= top - 1 && (tall ? r.top < bottom : r.bottom <= bottom + 1);
        const n = x => Math.round(x * 10) / 10;
        return {
          ok: Math.abs(off) <= 2 && seen,
          tall,
          off: n(off),
          top: n(r.top),
          bottom: n(r.bottom),
          band: [n(top), n(bottom)],
          y: n(scrollY),
          max,
          edge: want <= 0 ? 'top' : want >= max ? 'end' : '',
          focus: document.activeElement === el
        };
      }, sel);
    // 書体のスタイルシートを、止めておいて、あとで通す（初めて開いた人が、書体が届く前にリンクを押した形をつくる。画面は、データの
    // 読み込みが落ち着いてから書体を読む：main.tsx）。faces 'first-visit' の文脈で使う。書体を配らないビルドでは何もしない
    const FONT_SHEET = /\/assets\/fonts-[^/]*\.css(\?|$)/;
    // 本物のコマを n コマ待つ（コマは document.timeline の時刻で数える。restOf と同じ。時計では待たない）
    const framesOf = (page, n) =>
      page.evaluate(
        need =>
          new Promise(done => {
            let at = null;
            let frames = 0;
            let calls = 0;
            const tick = () => {
              const t = document.timeline.currentTime;
              if (t !== at) {
                at = t;
                frames++;
              }
              if (frames >= need || ++calls > need * 4) return done(frames);
              requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
        n
      );
    const holdFonts = async (context, page) => {
      if (!F.served(BASE)) return { asked: async () => false, release: () => undefined };
      let open = false;
      let saw = false;
      const held = [];
      await context.route(
        u => FONT_SHEET.test(u.href),
        async route => {
          saw = true;
          if (!open) await new Promise(r => held.push(r));
          return route.continue().catch(() => undefined);
        }
      );
      return {
        // 画面が書体を読みに来たか（データの読み込みが落ち着くと読みに来る：main.tsx）。止めている経路そのもので知る。時計では待たず、
        // 本物のコマを数えて待つ：3000コマたっても来なければ false（そのときは「書体があとから届く形」を作れていないので、確かめは落ちる）
        asked: async () => {
          for (let i = 0; i < 60 && !saw; i++) await framesOf(page, 50);
          return saw;
        },
        release: () => {
          open = true;
          for (const r of held.splice(0)) r();
        }
      };
    };
    // リンクを押したあとの最初のスクロール（アドレスが open=… になってから）を覚える
    const armFirst = page =>
      page.evaluate(() => {
        window.__ykFirst = null;
        addEventListener('scroll', () => {
          if (window.__ykFirst === null && /open=/.test(location.hash)) window.__ykFirst = scrollY;
        }, { passive: true });
      });
    // 書体を止めたまま、リンクを押して一覧の中の場所へ。動きはじめたら書体を通し、届くのを待つ（動いている途中で、上の行が組み直る）
    const pressWithLateFonts = async (page, fonts, link, sel) => {
      const held = await fonts.asked();
      await restOf(page);
      await armFirst(page);
      await page.click(link);
      // リンクを押したあとの最初のスクロールを待つ（本物のコマで1200コマまで。動かないまま終わる形もあるので、待ち切っても先へ進む）
      for (let i = 0; i < 24 && !(await page.evaluate(() => window.__ykFirst !== null)); i++) await framesOf(page, 50);
      fonts.release();
      await page.waitForSelector(`${sel} .up-body`);
      if (held) await page.waitForFunction(() => document.fonts.size > 0);
      return held;
    };

    // #updates/動き：ほかの画面から、一覧のうしろのほうの動きを指して来る（うしろに60件ある動き。少なければ、いちばん下の動き）
    const far = visible.length > 60 ? visible[Math.max(60, visible.length - 61)] : null;
    if (!far) skip(where, '#updates/動き（一覧のうしろのほうの動き）', '動きが60件より少ない');
    else {
      // faces 'first-visit'：書体がリンクを押したあとに届く形で、止まる位置を見る（初めて開いた人。書体は holdFonts で止めておく）
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', faces: 'first-visit' });
      const page = await context.newPage();
      const fonts = await holdFonts(context, page);
      await page.goto(BASE + '#home');
      await page.waitForSelector('section.view[data-view="home"]');
      if (await page.locator('#shell.dock-open').count()) {
        await page.click('.dock .icon-btn');
        await page.waitForSelector('#shell:not(.dock-open)');
      }
      const len0 = await page.evaluate(() => history.length);
      const anchor = `[id="up-${far.id}"]`;
      await page.evaluate(id => (location.hash = 'updates/' + encodeURIComponent(id)), far.id);
      await page.waitForSelector(`#v-updates .up-pt${anchor} .up-body`);
      await page.waitForFunction(() => document.activeElement && document.activeElement.closest('.up-pt'), null, { timeout: 8000 }).catch(() => undefined);
      const r = await page.evaluate(sel => {
        const pt = document.querySelector('#v-updates .up-pt');
        const h = pt && document.getElementById(pt.getAttribute('aria-labelledby'));
        const a = document.activeElement;
        const cs = pt ? getComputedStyle(pt) : null;
        return {
          head: h ? h.textContent.trim() : null,
          inPt: pt ? pt.querySelectorAll('article.up').length : 0,
          open: pt ? pt.querySelectorAll('.up-body').length : 0,
          focus: a ? { h3: !!a.closest('h3'), up: !!a.closest('.up-pt'), cls: a.className, expanded: a.getAttribute('aria-expanded') } : null,
          feed: document.querySelectorAll('#v-updates .feed article.up').length,
          feedFirst: (document.querySelector('#v-updates .feed article.up') || {}).id || '',
          feedOpen: document.querySelectorAll('#v-updates .feed .up-body').length,
          ids: document.querySelectorAll(sel).length,
          mark: cs ? parseFloat(cs.borderLeftWidth) : 0,
          go: pt ? (pt.querySelector('.up-pt-go a') || {}).getAttribute?.('href') : null,
          top: pt ? Math.round(pt.getBoundingClientRect().top) : null
        };
      }, anchor);
      const goHref = '#updates/' + new URLSearchParams({ open: far.id }).toString();
      check(
        where,
        '#updates/動き：「この動き」の節に、その動きだけを開いて出す（太い線の印）。フォーカスは、その題のボタン',
        r.head === 'この動き' && r.inPt === 1 && r.open === 1 && r.ids === 1 && r.mark >= 3 && !!r.focus && r.focus.h3 && r.focus.up && r.focus.expanded === 'true',
        r
      );
      // 一覧の1件目は、画面の並べ方（新しい日付が先、同じ日は重要度の高い順、同じなら元の順。lib/updates.ts の sortUpdates）で決まる。
      // collect と reclassify は、保存する一覧をこの並び（collector の store.ts の byNewest。collect は AIによる整形のあとにも並べ直す）で書き、
      // CI の reclassify --check がそれを確かめるので、保存した順の先頭とも同じになる。ここで確かめるのは画面の並べ方なので、保存した順にはよらずに求める
      const first = visible.reduce((a, u) => (u.date > a.date || (u.date === a.date && u.importance > a.importance) ? u : a), visible[0]);
      check(where, '#updates/動き：一覧は上から60件（うしろのほうまで描かない）。一覧のカードは開かない', r.feed === 60 && r.feedFirst === `up-${first.id}` && r.feedOpen === 0, { ...r, first: first.id });
      check(where, '#updates/動き：一覧の中の場所へは、節のリンクで（条件の形 open=…）', r.go === goHref, { go: r.go, goHref });
      // 節のリンクで、一覧の中の場所へ（そこまで出して、そこまで動かす）。「戻る」で「この動き」、もう一度「戻る」で来た画面（ホーム）
      const late = await pressWithLateFonts(page, fonts, '#v-updates .up-pt-go a', `#v-updates .feed ${anchor}`);
      const at = visible.findIndex(u => u.id === far.id);
      // そこまで動かす：止まるのを待って、決まりの位置か（なめらかに動かしている途中で、足した行の書体が届いて上の行が縮んでも）
      const rest = await restOf(page);
      const j = await state(page);
      const seen = await restAt(page, `#v-updates .feed ${anchor}`);
      check(
        where,
        '#updates/動き：リンクを押すと、一覧の中のその動きを開いて、そこまで出し（60件ずつ。一覧の終わりまで）、そこまで動かして止まる（開いたカードは見えている高さの真ん中に。高ければ上の端を上の帯の 16px 下に。節は消える）',
        !j.pt && j.cards === Math.min(visible.length, Math.ceil((at + 1) / 60) * 60) && JSON.stringify(j.open) === JSON.stringify([`up-${far.id}`]) && rest.ok && seen.ok && (!F.served(BASE) || late),
        { ...j, lateFonts: late, rest, seen }
      );
      await page.goBack();
      await page.waitForSelector(`#v-updates .up-pt${anchor}`);
      await page.goBack();
      await page.waitForSelector('section.view[data-view="home"]');
      check(where, '#updates/動き：「戻る」で「この動き」、もう一度「戻る」で来た画面（ホーム）へ', (await page.evaluate(() => location.hash)) === '#home' && (await page.evaluate(() => history.length)) === len0 + 2, await page.evaluate(() => location.hash));
      // 「この動き」がある形で一覧のカードを押す：そのカードを開いて条件の形（open=…）に書きかえる（履歴は積まない）。押したカードは同じ高さに残る
      await page.goForward();
      await page.waitForSelector(`#v-updates .up-pt${anchor}`);
      if (SHOTS) {
        // 書体が届いてから撮る（この文脈では、書体はリンクを押したあとに届く）
        await page.evaluate(() => document.fonts.ready);
        await restOf(page);
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, 'updates-pointed-390-light.png') });
      }
      const other = visible[3];
      const card = `#v-updates .feed [id="up-${other.id}"]`;
      await page.locator(card).scrollIntoViewIfNeeded();
      const before = await page.evaluate(sel => ({ top: Math.round(document.querySelector(sel).getBoundingClientRect().top), len: history.length }), card);
      await page.click(`${card} .up-h`);
      await page.waitForSelector(`${card} .up-body`);
      const after = await page.evaluate(sel => ({ top: Math.round(document.querySelector(sel).getBoundingClientRect().top), len: history.length, hash: location.hash, pt: !!document.querySelector('#v-updates .up-pt') }), card);
      check(
        where,
        '「この動き」がある形で一覧のカードを押すと、そのカードを開き、アドレスは open=…（履歴は積まない）。節が消えても、押したカードは同じ高さ',
        after.hash === '#updates/' + new URLSearchParams({ open: other.id }).toString() && after.len === before.len && !after.pt && Math.abs(after.top - before.top) <= 1,
        { before, after }
      );
      await context.close();
    }

    // 「一覧の中で、この動きの場所を見る」で止まる位置：3つの大きさで、一覧のいちばん下の動き・うしろのほうの動き（うしろに60件ある）・
    // 上から60件の中の動き。動きを減らす設定でも1回。どれも、ホームから「この動き」の節へ来て、止まってからリンクを押す。
    // faces 'first-visit'：書体は、リンクを押して動きはじめてから届く（初めて開いた人が、すぐ押した形。holdFonts）
    {
      const where = '一覧の中の場所を見る（止まる位置）';
      console.log(`\n== ${where} ==`);
      const sizes = [
        { width: 320, height: 640 },
        { width: 390, height: 844 },
        { width: 1440, height: 900 }
      ];
      const picks = [
        ['いちばん下の動き', visible.length > 60 ? visible[visible.length - 1] : null],
        ['うしろのほうの動き', visible.length > 120 ? visible[visible.length - 61] : null],
        ['上から60件の中の動き', visible.length > 60 ? visible[40] : null]
      ];
      const runs = [];
      for (const size of sizes) for (const [name, u] of picks) if (u) runs.push({ size, name, u, reduce: false });
      const back = picks[1][1] || picks[0][1];
      if (back) runs.push({ size: sizes[0], name: picks[1][1] ? picks[1][0] : picks[0][0], u: back, reduce: true });
      if (!runs.length) skip(where, '止まる位置', '動きが60件より少ない');
      for (const c of runs) {
        const label = `${c.size.width}×${c.size.height}${c.reduce ? '・動きを減らす設定' : ''}`;
        const context = await browser.newContext({ viewport: c.size, locale: 'ja-JP', reducedMotion: c.reduce ? 'reduce' : 'no-preference', faces: 'first-visit' });
        const page = await context.newPage();
        const fonts = await holdFonts(context, page);
        await page.goto(BASE + '#home');
        await page.waitForSelector('section.view[data-view="home"]');
        if (await page.locator('#shell.dock-open').count()) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
        await page.evaluate(id => (location.hash = 'updates/' + encodeURIComponent(id)), c.u.id);
        await page.waitForSelector('#v-updates .up-pt .up-pt-go a');
        const sel = `#v-updates .feed [id="up-${c.u.id}"]`;
        const late = await pressWithLateFonts(page, fonts, '#v-updates .up-pt-go a', sel);
        const rest = await restOf(page);
        const r = await restAt(page, sel);
        check(where, `${label}：${c.name}は、リンクを押して止まったとき、決まりの位置（見えている高さの真ん中・高ければ上の端を上の帯の 16px 下・ページの端では端）。書体を配るビルドでは、書体は動きはじめてから届いている`, rest.ok && r.ok && (!F.served(BASE) || late), { id: c.u.id, lateFonts: late, rest, at: r });
        await context.close();
      }
    }

    // 読む人が、動いている途中でホイールを回したら、読む人が勝つ（そこで止め、カードの所へ戻さない）。390×844
    {
      const where = '一覧の中の場所を見る（途中で読む人が動かす）';
      console.log(`\n== ${where} ==`);
      const u = visible.length > 120 ? visible[visible.length - 61] : visible.length > 60 ? visible[visible.length - 1] : null;
      if (!u) skip(where, 'ホイールで止める', '動きが60件より少ない');
      else {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', reducedMotion: 'no-preference' });
        const page = await context.newPage();
        await page.goto(BASE + '#home');
        await page.waitForSelector('section.view[data-view="home"]');
        if (await page.locator('#shell.dock-open').count()) {
          await page.click('.dock .icon-btn');
          await page.waitForSelector('#shell:not(.dock-open)');
        }
        await page.evaluate(id => (location.hash = 'updates/' + encodeURIComponent(id)), u.id);
        await page.waitForSelector('#v-updates .up-pt .up-pt-go a');
        await restOf(page);
        const sel = `#v-updates .feed [id="up-${u.id}"]`;
        // リンクを押したあとの最初のスクロール（アドレスが open=… になってから）と、ホイールが来たときの位置とカードの位置を覚える
        await page.evaluate(sel => {
          window.__ykFirst = null;
          window.__ykWheel = null;
          addEventListener('scroll', () => {
            if (window.__ykFirst === null && /open=/.test(location.hash)) window.__ykFirst = scrollY;
          }, { passive: true });
          addEventListener('wheel', () => {
            if (window.__ykWheel !== null) return;
            const c = document.querySelector(sel);
            window.__ykWheel = { y: scrollY, below: !!c && c.getBoundingClientRect().top >= innerHeight };
          }, { capture: true, passive: true });
        }, sel);
        await page.click('#v-updates .up-pt-go a');
        await page.waitForFunction(() => window.__ykFirst !== null);
        await page.mouse.wheel(0, -400);
        const rest = await restOf(page);
        const w = await page.evaluate(() => window.__ykWheel);
        const r = await restAt(page, sel);
        check(
          where,
          'リンクを押して動いている途中に、ホイールを上へ回すと、そこで止まる（止まったあと、カードの所へ戻さない）',
          rest.ok && !!w && w.below && r.y <= w.y + 1 && r.top >= r.band[1],
          { id: u.id, wheel: w, rest, at: r }
        );
        await context.close();
      }
    }

    // 1件を見せる動きが止まる位置（政策の動き・「この動き」の節・制度・補助金・ウォッチの案件）。ホームからアドレスで来たときと、
    // アドレスを開いたとき。3つの大きさで、動きを減らす設定は大きさごとに入れかえる。見せるものは、その日のデータからえらぶ
    {
      const where = '1件を見せて止まる位置';
      console.log(`\n== ${where} ==`);
      const kinds = [];
      const deep = visible.length > 120 ? visible[visible.length - 61] : visible[visible.length - 1];
      if (deep) kinds.push({ name: '政策の動き（一覧の中。open=…）', addr: 'updates/' + new URLSearchParams({ open: deep.id }).toString(), sel: `#v-updates .feed [id="up-${deep.id}"]` });
      else skip(where, '政策の動き', '動きが無い');
      const lastUp = visible[visible.length - 1];
      if (lastUp) kinds.push({ name: '「この動き」の節', addr: 'updates/' + encodeURIComponent(lastUp.id), sel: `#v-updates .up-pt[id="up-${lastUp.id}"]` });
      const prog = data.programs[data.programs.length - 1];
      if (prog) kinds.push({ name: '制度（すべての制度の一覧の中）', addr: 'find/' + encodeURIComponent(prog.id), sel: `[id="prog-${prog.id}"]` });
      else skip(where, '制度', '制度が無い');
      // 補助金：その日に受付中のもの（受付の始まりと締切のあいだ。採択のあとの手続きは除く）。無ければ、実際の補助金を写して、
      // 受付中のものを1件つくる（scripts/lib/cases.cjs の openGrant と同じ形。確かめの文脈の中だけ）
      const ymd = s => String(s || '').slice(0, 10);
      const listed = data.jgrants.items.filter(g => !g.procedure && g.start && g.end && ymd(g.start) <= today && ymd(g.end) >= today);
      let grant = listed[listed.length - 1] || null;
      let grantFile = null;
      const src = grant ? null : data.jgrants.items.find(g => !g.procedure);
      if (src) {
        const shift = n => new Date(Date.parse(today + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
        const id = 'syn' + String(src.id).replace(/[^A-Za-z0-9]/g, '');
        grant = { ...JSON.parse(JSON.stringify(src)), id, title: '確かめ用：' + src.title, start: shift(-20), end: shift(30), url: `https://www.jgrants-portal.go.jp/subsidy/${id}` };
        delete grant.procedure;
        grantFile = { ...data.jgrants, items: [...data.jgrants.items, grant] };
      }
      if (grant) kinds.push({ name: '補助金（「この補助金」）', addr: 'find/' + encodeURIComponent(grant.id), sel: `[id="jg-${grant.id}"]`, file: grantFile });
      else skip(where, '補助金', 'Jグランツの補助金が無い');
      const matter = data.matters && data.matters.items.length ? data.matters.items[data.matters.items.length - 1] : null;
      // ウォッチの案件は、見せた要素にフォーカスも移す
      if (matter) kinds.push({ name: 'ウォッチの案件', addr: 'watch/' + encodeURIComponent(matter.id), sel: `[id="wa-${matter.id}"]`, focus: true });
      else skip(where, 'ウォッチの案件', '案件のファイルが無い');
      // ホームから：サイトの書体が、はじめから入っている（書体はもう届いている人。止まる位置の決まりだけを見る）。
      // アドレスを開いて：3つの大きさで、動きを減らす設定の入と切の両方。faces 'first-visit'：書体のスタイルシートを止めておき、画面が
      // 書体を読みに来て（データの読み込みが落ち着いた）、ページが止まってから通す（初めて開いた人には、書体は見せる動きのあとに届く）。
      // 届くと、どの行もカードも組み直る。見せる動きは、書体が届いて落ち着くまで追い、そのあいだのスクロールの固定の動きも許さない
      const plan = [
        { size: { width: 320, height: 640 }, from: true, reduce: false },
        { size: { width: 320, height: 640 }, from: false, reduce: false },
        { size: { width: 320, height: 640 }, from: false, reduce: true },
        { size: { width: 390, height: 844 }, from: true, reduce: true },
        { size: { width: 390, height: 844 }, from: false, reduce: false },
        { size: { width: 390, height: 844 }, from: false, reduce: true },
        { size: { width: 1440, height: 900 }, from: true, reduce: false },
        { size: { width: 1440, height: 900 }, from: false, reduce: false },
        { size: { width: 1440, height: 900 }, from: false, reduce: true }
      ];
      const contextFor = async (p, faces) => {
        const context = await browser.newContext({ viewport: p.size, locale: 'ja-JP', reducedMotion: p.reduce ? 'reduce' : 'no-preference', ...(faces ? { faces } : {}) });
        if (grantFile) await context.route('**/data/programs/jgrants.json', route => route.fulfill({ json: grantFile }));
        return context;
      };
      for (const p of plan) {
        const shared = p.from ? await contextFor(p) : null;
        const label = `${p.size.width}×${p.size.height}・${p.from ? 'ホームから' : 'アドレスを開いて（書体は止まってから届く）'}・${p.reduce ? '動きを減らす設定' : 'なめらか'}`;
        for (const k of kinds) {
          // 1件ごとに新しいタブ（同じタブの goto は、アドレスの # だけが変わると、読み込み直さない）。アドレスを開くときは、文脈も
          // 1件ごとに新しく（書体を止めるのは文脈ごとで、1回通すと、その文脈では止まらない）
          const context = shared || (await contextFor(p, 'first-visit'));
          const page = await context.newPage();
          let fonts = null;
          let early = null;
          let lateFonts = false;
          if (p.from) {
            await page.goto(BASE + '#home');
            await page.waitForSelector('section.view[data-view="home"]');
            if (await page.locator('#shell.dock-open').count()) {
              await page.click('.dock .icon-btn');
              await page.waitForSelector('#shell:not(.dock-open)');
            }
            await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
            await restOf(page);
            await page.evaluate(a => (location.hash = a), k.addr);
          } else {
            fonts = await holdFonts(context, page);
            await page.goto(BASE + '#' + k.addr);
          }
          await page.waitForSelector(k.sel);
          if (fonts) {
            // 画面が書体を読みに来るのを待ち、書体の無いまま止まってから通す。届いたら（書体の決まりが入ったら）、もう一度止まるのを待つ
            lateFonts = await fonts.asked();
            early = await restOf(page);
            fonts.release();
            if (lateFonts) await page.waitForFunction(() => document.fonts.size > 0);
          }
          const rest = await restOf(page);
          const r = await restAt(page, k.sel);
          check(
            where,
            `${label}：${k.name}は、止まったとき決まりの位置${k.focus ? '（フォーカスもそこに）' : ''}`,
            (!early || early.ok) && rest.ok && r.ok && (!k.focus || r.focus) && (!fonts || !F.served(BASE) || lateFonts),
            { addr: k.addr, ...(fonts ? { lateFonts, early } : {}), rest, at: r }
          );
          await page.close();
          if (!shared) await context.close();
        }
        if (shared) await shared.close();
      }
    }
  }

  /* ---------- 新しいタブで開くリンクは、どの画面でも、読み上げの名前でそう1回だけ伝える（390px） ---------- */
  {
    const where = '新しいタブのひと言/390';
    console.log(`\n== ${where} ==`);
    const HINT = '（新しいタブで開きます）';
    // 政策の動きは、資料と出典の付いた1件を開いた形で見る（開いた中の資料のリンクも数える）
    const withDocs = data.updates.items.find(u => !u.noise && (u.docs || []).some(d => /^https:\/\//.test(d.url || '')) && (u.links || []).some(l => /^https:\/\//.test(l.url || '')));
    const rsIndex = await getJson('rs/index.json').catch(() => null);
    const rsPayees = await getJson('rs/payees.json').catch(() => null);
    const pj = rsIndex && rsIndex.projects && rsIndex.projects[0];
    const py = rsPayees && rsPayees.items && rsPayees.items[0];
    // [画面の番地, 出そろったと分かる要素（無ければ、画面が出たことだけを待つ）]
    const stops = [
      ['home', '#v-home .fig-card a.fig-go'],
      withDocs ? [`updates/${encodeURIComponent(withDocs.id)}`, '#v-updates a.srcl'] : null,
      ['find', '#v-find a[target="_blank"]'],
      ['apply/jizoku-p', null],
      ['watch', null],
      ['flow', '#v-flow a[target="_blank"]'],
      ['projects', '#v-projects .pj-over .pj-figs'],
      pj ? [`project/${pj.id}`, '#v-project .pj-title'] : null,
      py ? [`payee/${py.id}`, '#v-payee .pj-title'] : null,
      ['search', '#v-search #sx-what'],
      ['about', '#v-about a[target="_blank"]'],
      ['me', null]
    ];
    if (!withDocs) skip(where, '開いた政策の動きの中の資料と出典のリンク', '資料と出典の付いた動きがデータに無い');
    if (!pj || !py) skip(where, '事業と支出先の画面のリンク', '事業・支出先のデータが読めない');
    let all = 0;
    const lacking = [];
    const doubled = [];
    for (const stop of stops.filter(Boolean)) {
      const [hash, ready] = stop;
      const view = hash.split('/')[0];
      // 画面ごとに新しい文書で開く（前の画面のリンクが残らないように）
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      await page.goto(BASE + '#' + hash);
      await page.waitForSelector(`section.view[data-view="${view}"]`);
      if (ready) await page.waitForSelector(ready, { state: 'attached', timeout: 15000 }).catch(() => undefined);
      await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'), null, { timeout: 15000 }).catch(() => undefined);
      // たたんだ所（details）も開いて、その中のリンクも見る（開けば読み上げで届くリンク）
      await page.evaluate(() => document.querySelectorAll('main details:not([open])').forEach(d => (d.open = true)));
      // 読み上げの名前は、ブラウザーの読み上げ用の木（アクセシビリティ・ツリー）から読む（見えない一言 .sr や aria-label を含めた、実際に聞こえる名前）
      const cdp = await context.newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('Accessibility.enable');
      const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
      const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'a[target="_blank"]' });
      let here = 0;
      for (const nodeId of nodeIds) {
        const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
        const ax = nodes.find(n => n.role && n.role.value === 'link') || nodes[0];
        // 読み上げに届かないリンク（閉じた答えの欄など、描かれていないもの）は数えない
        if (!ax || ax.ignored) continue;
        const name = ax.name ? String(ax.name.value) : '';
        const { attributes } = await cdp.send('DOM.getAttributes', { nodeId });
        const at = k => (attributes.indexOf(k) % 2 === 0 ? attributes[attributes.indexOf(k) + 1] : '');
        const href = at('href') || '';
        const times = name.split(HINT).length - 1;
        here++;
        if (times === 0) lacking.push({ view: hash, name: name.slice(0, 40), href: href.slice(0, 60) });
        if (times > 1) doubled.push({ view: hash, name: name.slice(0, 60) });
      }
      await cdp.detach();
      all += here;
      console.log(`  #${hash}：新しいタブで開くリンク ${here} 件`);
      await context.close();
    }
    check(where, `新しいタブで開くリンクは、どれも名前に「${HINT}」がある（${all} 件）`, all > 0 && lacking.length === 0, { lacking: lacking.length, first: lacking.slice(0, 5) });
    check(where, '「（新しいタブで開きます）」を2回言うリンクは無い', doubled.length === 0, doubled.slice(0, 5));
  }

  /* ---------- 印刷 ---------- */
  // 紙に刷るのは本文だけ。AIに聞く・下のタブ・ウォッチの浮いた知らせ・ヘッダーの操作は刷らず、どれもページごとに重ならない（固定・追従を残さない）。
  // 本文は紙の幅いっぱいに、暗い配色の画面からでも明るい色で刷り、カードや図はページの境で切らない。外へのリンクは、紙でも行き先の番地が読める。
  // 広い幅は AIに聞くを開いたまま（ふだんの初めの姿）、スマホの幅は開いて上に重ねた形から刷る
  {
    const projectId = data.rs && data.rs.projects && data.rs.projects[0] ? data.rs.projects[0].id : null;
    const printRoutes = ['home', 'flow', 'updates', 'projects', ...(projectId ? [`project/${projectId}`] : [])];
    if (!projectId) skip('印刷', '事業の詳細を刷る形', '事業のデータがない');
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      for (const scheme of SCHEMES) {
        const where = `印刷 ${width}/${scheme}`;
        console.log(`\n== ${where} ==`);
        const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, locale: 'ja-JP' });
        await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        for (const route of printRoutes) {
          const at = `${where} #${route}`;
          await page.goto('about:blank');
          await page.goto(BASE + '#' + route);
          await page.waitForSelector(route.startsWith('project/') ? '.pj-pgs' : `#main section.view[data-view="${route}"]`);
          await fontsSettled(page);
          if (width < 920 && !(await page.locator('#shell.dock-open').count())) {
            await page.click('.tabbar button');
            await page.waitForSelector('#shell.dock-open');
          }
          const dockOpen = (await page.locator('#shell.dock-open').count()) > 0;
          await page.emulateMedia({ media: 'print' });
          const m = await page.evaluate(() => {
            const shown = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
            const parts = ['.dock', '.scrim', '.tabbar', '.keep', '.keep-float', '.hdr-act', '.nav', '.tip'];
            const left = parts.filter(s => [...document.querySelectorAll(s)].some(shown));
            const pinned = [...document.querySelectorAll('body *')].filter(e => ['fixed', 'sticky'].includes(getComputedStyle(e).position) && shown(e)).map(e => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`);
            const main = document.getElementById('main').getBoundingClientRect();
            const root = document.documentElement;
            const body = getComputedStyle(document.body);
            const cards = [...document.querySelectorAll('#main .flow-box, #main .up, #main .pj-flow, #main .pj-pg, #main .pj-list > li, #main .home-money')].filter(shown);
            const split = cards.filter(e => !/avoid/.test(getComputedStyle(e).breakInside)).map(e => String(e.className).split(' ')[0]);
            const outLinks = [...document.querySelectorAll('#main a[target="_blank"][href^="http"]')].filter(shown);
            const noAddress = outLinks.filter(a => {
              if (a.textContent.includes(a.getAttribute('href'))) return false;
              const after = getComputedStyle(a, '::after');
              return after.display === 'none' || !after.content.includes(a.getAttribute('href'));
            }).map(a => a.textContent.trim().slice(0, 20));
            return {
              left,
              pinned: [...new Set(pinned)],
              mainWidth: Math.round(main.width),
              mainLeft: Math.round(main.left),
              pageWidth: root.clientWidth,
              bg: body.backgroundColor,
              ink: body.color,
              surface: getComputedStyle(root).getPropertyValue('--surface').trim(),
              cards: cards.length,
              split: [...new Set(split)],
              outLinks: outLinks.length,
              noAddress
            };
          });
          check(at, '印刷：AIに聞く・重ねた幕・下のタブ・ウォッチの知らせ・ヘッダーの操作は刷らない', m.left.length === 0, { left: m.left, dockOpen });
          check(at, '印刷：ページごとに重なる固定・追従の要素がない（ヘッダーもくり返さない）', m.pinned.length === 0, m.pinned);
          // 本文の左右に余白は残してよい。AIに聞くの欄の分を空けたまま刷らないこと
          check(at, '印刷：本文は紙の幅いっぱい（AIに聞くの欄を空けない）', m.mainWidth >= m.pageWidth - 2 && m.mainLeft <= 1, { main: m.mainWidth, left: m.mainLeft, page: m.pageWidth });
          check(at, '印刷：暗い配色の画面からでも、白地に濃い字で刷る', m.surface === '#fff' && m.bg === 'rgb(255, 255, 255)' && m.ink === 'rgb(16, 23, 42)', { surface: m.surface, bg: m.bg, ink: m.ink });
          check(at, '印刷：カードと図はページの境で切らない', m.cards > 0 && m.split.length === 0, { cards: m.cards, split: m.split });
          if (m.outLinks) check(at, '印刷：外へのリンクは、紙でも行き先の番地が読める', m.noAddress.length === 0, { outLinks: m.outLinks, noAddress: m.noAddress.slice(0, 5) });
          await page.emulateMedia({ media: null });
          // 実際の紙（A4）にも刷れて、1枚目から中身がある
          if (route === 'flow' || route.startsWith('project/')) {
            const pdf = await page.pdf({ format: 'A4' });
            const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
            check(at, '印刷：A4 に刷れる', pages >= 1, { pages, bytes: pdf.length });
          }
        }
        check(where, 'コンソールにエラーがない（印刷）', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
  }

  /* ---------- 色の意味・境界線と印の見やすさ・ハイコントラスト・指で押す範囲 ---------- */
  {
    const projectId = data.rs && data.rs.projects && data.rs.projects[0] ? data.rs.projects[0].id : null;
    if (!projectId) skip('色の意味', '支出先の色・会計の色', '事業のデータがない');
    // 分野の色：データの分野（budget.themes）ごとの CSS の変数
    const THEME_VARS = Object.values(data.budget.themes || {}).map(t => t.c).filter(Boolean);
    const paint = (page, sels) => page.evaluate(paintOf, { sels, vars: THEME_VARS });
    // 画面を開いて、書体がそろうまで待つ（制度をさがすは「例でためす」で、合う度合いの印を出す。設定がまだの人への案内が
    // 1行にたたんであれば（760px 未満）、開いてから押す）
    const openView = async (page, route) => {
      await page.goto('about:blank');
      await page.goto(BASE + '#' + route);
      await page.waitForSelector(route.startsWith('project/') ? '.pj-pgs' : `#main section.view[data-view="${route.split('/')[0]}"]`);
      await fontsSettled(page);
      if (route === 'find') {
        const folded = page.locator('#v-find .fd-invite-t[aria-expanded="false"]');
        if (await folded.count()) await folded.click();
        await page.locator('#v-find button:has-text("例でためす：子育て中の会社員")').first().click();
        await page.waitForSelector('#v-find .fd-card .fd-mk');
      }
    };
    const outside = list => list.map(x => `${x.el} ${x.fill || x.shadow}（分野の色との差 ${x.nearFill == null ? x.nearShadow : x.nearFill}） on ${x.back}`);
    // 分野の色と同じ・似た色：いちばん近い色味のある分野の色との差（CIEDE2000）が 10 より小さい
    const like = v => v != null && v < 10;

    // 1. 分野の色（データの分野ごとの色）は、分野の印だけに使う。制度の段階（必要なときに使える・これから対象になる）、支出先の色、
    //    特別会計の色は、色味のある分野の色（社会保障の青・防衛の黄など）のどれとも同じにせず、似た色にもしない（色の差 CIEDE2000 で 10 以上。
    //    同じ・似た色だと、分野の印と読める。灰色の「その他」「予算全体・税」は中立の色で、「そのほか」の支出先にも使う）。
    //    分野の印（ホームの帯・分野の札の点）は分野の色のまま
    for (const scheme of SCHEMES) {
      const where = `色の意味 1440/${scheme}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      await openView(page, 'home');
      const home = await paint(page, { seg: '#v-home .hm-seg' });
      check(where, 'ホームの使いみちの帯は、分野の色のまま', home.groups.seg.length >= 2 && home.groups.seg.every(x => home.field.includes(x.fill)), home.groups.seg.map(x => x.fill));
      await openView(page, 'updates');
      // 分野の札は、絞り込みの欄の中（ボタン #upF で開く）
      await upOpen(page);
      const up = await paint(page, { dot: '#v-updates .chips .chip .dot' });
      check(where, '政策の動きの分野の札の点は、分野の色のまま', up.groups.dot.length >= 2 && up.groups.dot.every(x => up.field.includes(x.fill)), up.groups.dot.map(x => x.fill));
      await openView(page, 'find');
      const fd = await paint(page, {
        marks: '#v-find .fd-mk.when, #v-find .fd-mk.later, #v-find .fd-bar i.when, #v-find .fd-bar i.later, #v-find .fd-tally .fd-tb i.when, #v-find .fd-tally .fd-tb i.later',
        stripes: '#v-find .fd-card.when, #v-find .fd-card.later'
      });
      const fdSame = [...fd.groups.marks.filter(x => like(x.nearFill)), ...fd.groups.stripes.filter(x => like(x.nearShadow))];
      check(where, '制度の段階（必要なときに使える・これから対象になる）の印と帯は、分野の色を使わず、似た色にもしない', fd.hued.length >= 2 && fd.groups.marks.length >= 2 && fdSame.length === 0, { n: fd.groups.marks.length + fd.groups.stripes.length, same: outside(fdSame) });
      if (projectId) {
        await openView(page, `project/${projectId}`);
        const pj = await paint(page, {
          payee: '#main .pj-pg-h > .pj-key:not(.none), #main .pj-pg .pj-bar i, #main .pj-fb-s i[style*="--pr"], #main .pj-flow-key .pj-key[style*="--pr"]',
          account: '#main .pj-key[style*="--acct-sp"]'
        });
        const pjSame = [...pj.groups.payee, ...pj.groups.account].filter(x => like(x.nearFill));
        check(where, '支出先の色と特別会計の色は、分野の色を使わず、似た色にもしない（事業の詳細）', pj.hued.length >= 2 && pj.groups.payee.length >= 2 && pjSame.length === 0, { n: pj.groups.payee.length + pj.groups.account.length, same: outside(pjSame) });
        await openView(page, 'projects');
        const pjs = await paint(page, { account: '#main .pj-bar i, #main .pj-key' });
        const pjsSame = pjs.groups.account.filter(x => like(x.nearFill));
        check(where, '一般会計・特別会計の色は、分野の色を使わず、似た色にもしない（事業と支出先）', pjs.hued.length >= 2 && pjs.groups.account.length >= 2 && pjsSame.length === 0, { n: pjs.groups.account.length, same: outside(pjsSame) });
      } else skip(where, '事業の画面の色', '事業と支出先のデータに、事業が無い');
      await context.close();
    }

    // 2. 境界線と印の見やすさ：入力欄・えらぶ札・切りかえの枠は、うしろとの差 3:1 以上。点・帯・柱・図の棒も、うしろとの差 3:1 以上
    //    （色そのもので。押した札の中の分野の点は、まわりの輪で）。明るい配色でも暗い配色でも。
    //    ヘッダーの虫めがねのボタン（.hdr-sx-to）は、ほかのヘッダーのアイコンと同じ枠のないボタンなので、入力欄の枠には数えない。
    //    事業の「使わなかったお金」（斜線の .pj-unspent）は、使ったお金の帯の残りの部分（帯の目盛りの地と同じ。数は、帯の下に字で出る）なので、印に数えない
    const CONTROLS = '#main button.chip, #main a.chip, #main .seg, #main .inp, #main .sel, #main .ta, #main .sx-box, #main .home-sx-box, .hdr-sx:not(.hdr-sx-to), .dock .composer, .dock .sugg button';
    const MARKS =
      '#main .dot, #main .hm-seg, #main .pj-key:not(.none):not(.pj-unlisted):not(.pj-unspent), #main .pj-bar i:not(.pj-unspent), #main .pj-fb-s i:not(.pj-unlisted):not(.pj-unspent), #main .pj-yr-b i:not(.pj-unspent), #main .wd-bar i, #main .sx-bar i, #main .fd-meter i, ' +
      '#main .fd-mk.high, #main .fd-mk.when, #main .fd-mk.later, #main .fd-bar i.high, #main .fd-bar i.when, #main .fd-bar i.later, #main .fd-tally .fd-tb i.high, #main .fd-tally .fd-tb i.when, #main .fd-tally .fd-tb i.later, #main svg rect.bar';
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      for (const scheme of SCHEMES) {
        const where = `境界線と印 ${width}/${scheme}`;
        console.log(`\n== ${where} ==`);
        const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, locale: 'ja-JP' });
        await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
        const page = await context.newPage();
        for (const route of ['home', 'flow', 'updates', 'watch', 'search/' + encodeURIComponent('子育て'), 'projects', ...(projectId ? [`project/${projectId}`] : []), 'me', 'find']) {
          const at = `${where} #${decodeURIComponent(route)}`;
          await openView(page, route);
          // 政策の動きの札と ことばの欄は、絞り込みの欄の中。開いて測る
          if (route === 'updates') await upOpen(page);
          const m = await paint(page, { controls: CONTROLS, marks: MARKS });
          const weakCtl = m.groups.controls.filter(x => Math.max(x.borderRatio, x.fillRatio) < 3);
          const weakMark = m.groups.marks.filter(x => Math.max(x.fillRatio, x.outlineRatio, x.shadowRatio) < 3);
          check(at, '入力欄・えらぶ札・切りかえの枠は、うしろとの差 3:1 以上', m.groups.controls.length > 0 && weakCtl.length === 0, { n: m.groups.controls.length, weak: [...new Set(weakCtl.map(x => `${x.el} 枠${x.borderRatio} 地${x.fillRatio} on ${x.back}`))].slice(0, 8) });
          // マイページとウォッチ（何も追っていないとき）には、印がない
          check(at, '点・帯・柱・図の棒は、うしろとの差 3:1 以上', (m.groups.marks.length > 0 || ['me', 'watch'].includes(route)) && weakMark.length === 0, { n: m.groups.marks.length, weak: [...new Set(weakMark.map(x => `${x.el} ${x.fill} on ${x.back} ${x.fillRatio}`))].slice(0, 8) });
        }
        // 押した札の中の分野の点（札の地が文字の色になる）：分野を1つずつ押して測る
        await openView(page, 'updates');
        await upOpen(page);
        const themeChips = page.locator('#v-updates .chips[aria-label="分野"] button.chip:has(.dot)');
        const weakPressed = [];
        const nThemes = await themeChips.count();
        for (let i = 0; i < nThemes; i++) {
          await themeChips.nth(i).click();
          await page.waitForSelector(`#v-updates .chips[aria-label="分野"] button.chip:nth-child(${i + 2})[aria-pressed="true"]`);
          const p = await paint(page, { dot: '#v-updates .chips button.chip[aria-pressed="true"] .dot' });
          for (const x of p.groups.dot) if (Math.max(x.fillRatio, x.shadowRatio) < 3) weakPressed.push(`${x.fill} on ${x.back} ${x.fillRatio}`);
        }
        check(`${where} #updates`, '押した分野の札の中の点は、札の地との差 3:1 以上（まわりの輪で）', nThemes >= 2 && weakPressed.length === 0, { n: nThemes, weak: weakPressed });
        await context.close();
      }
    }

    // 3. ハイコントラスト（色を強制する表示）：印（点・帯・柱・チャットの図の棒・段階の印）が消えない。押した札・選んだ切りかえ・いまの画面は、
    //    色のほかに、太い枠か下線でも分かる
    const FORCED_MARKS =
      '#main .dot, #main .hm-seg, #main .pj-key:not(.none):not(.pj-unlisted), #main .pj-bar i, #main .pj-fb-s i:not(.pj-unlisted), #main .pj-yr-b i, #main .wd-bar i, #main .sx-bar i, #main .fd-meter i, ' +
      '#main .fd-mk, #main .fd-bar i, #main .fd-tally .fd-tb i, .dock .hb-b';
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      for (const scheme of SCHEMES) {
        const where = `ハイコントラスト ${width}/${scheme}`;
        console.log(`\n== ${where} ==`);
        const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, forcedColors: 'active', locale: 'ja-JP' });
        await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        for (const route of ['home', 'updates', 'projects', ...(projectId ? [`project/${projectId}`] : []), 'find']) {
          const at = `${where} #${route}`;
          await openView(page, route);
          // 政策の動きの札（押した「すべて」を含む）は、絞り込みの欄の中。開いて測る
          if (route === 'updates') await upOpen(page);
          if (route === 'home' && width >= 920) {
            // チャットの図（広い幅では「AIに聞く」が開いている）
            await page.click('.dock .sugg button:has-text("国の借金の返済にいくら使っている？")');
            await page.waitForSelector('.dock .msg.ai .fig .hb-b');
          }
          const m = await paint(page, {
            marks: FORCED_MARKS,
            pressed: '#main .chip[aria-pressed="true"], #main .seg button[aria-pressed="true"]',
            current: '.nav a[aria-current="page"], .nav a[aria-current="true"], .tabbar [aria-current="page"], .tabbar [aria-current="true"], .hdr-link[aria-current="page"], .hdr-link[aria-current="true"]'
          });
          const lost = m.groups.marks.filter(x => !(x.fca === 'none' && x.outline >= 1 && x.outlineRatio >= 3));
          check(at, '印は、作った色のまま塗り、まわりを文字の色の線で囲む（消えない）', m.groups.marks.length > 0 && lost.length === 0, { n: m.groups.marks.length, lost: [...new Set(lost.map(x => `${x.el} fca=${x.fca} 線${x.outline}px ${x.outlineRatio} 地${x.fill}`))].slice(0, 8) });
          if (route === 'home' && width >= 920) check(at, 'チャットの図の棒も消えない', m.groups.marks.some(x => x.el.startsWith('span.hb-b')), m.groups.marks.map(x => x.el).filter(x => x.includes('hb-b')).length);
          const plain = m.groups.pressed.filter(x => !(x.border >= 2 || x.underline));
          if (m.groups.pressed.length) check(at, '押した札・選んだ切りかえは、太い枠か下線でも分かる', plain.length === 0, { n: m.groups.pressed.length, plain: plain.map(x => `${x.el} 枠${x.border}px`) });
          // ナビ（広い幅）か下のタブ（狭い幅）にある画面は、そこに印がある。事業と支出先は、ヘッダーのリンクに出ているときだけ
          const inNav = ['home', 'updates', 'find'].includes(route);
          if (inNav || m.groups.current.length) check(at, 'いまの画面（ナビ・下のタブ・ヘッダーのリンク）は、下線でも分かる', m.groups.current.length >= 1 && m.groups.current.every(x => x.underline), m.groups.current.map(x => `${x.el} 下線${x.underline}`));
          // ナビのリンクの下の線（ふだんは透明）は、色を強制する表示でも、いまの画面のリンクにだけ見える（地の色 Canvas と同じなら見えない）
          const navLines = await page.evaluate(() => {
            const probe = document.createElement('i');
            probe.style.color = 'Canvas';
            document.body.appendChild(probe);
            const canvas = getComputedStyle(probe).color;
            probe.remove();
            return [...document.querySelectorAll('.nav a')]
              .filter(a => a.getClientRects().length > 0)
              .map(a => {
                const cs = getComputedStyle(a);
                return { name: a.textContent.trim(), cur: ['page', 'true'].includes(a.getAttribute('aria-current')), line: parseFloat(cs.borderBottomWidth) > 0 && cs.borderBottomColor !== canvas };
              });
          });
          if (navLines.length) check(at, 'ナビの下の線は、いまの画面のリンクにだけ見える', navLines.filter(x => x.line).every(x => x.cur) && (!inNav || navLines.some(x => x.cur && x.line)), navLines.filter(x => x.line).map(x => `${x.name}${x.cur ? '（いま）' : ''}`));
          // その線は、ヘッダーの下の線に重ならない（重なると、ほかのリンクの Canvas の線がヘッダーの線を消し、ナビの下だけ境目が切れる）
          const navOver = await page.evaluate(() => {
            const hdr = document.querySelector('.hdr');
            if (!hdr) return [];
            const ruleTop = hdr.getBoundingClientRect().bottom - parseFloat(getComputedStyle(hdr).borderBottomWidth);
            return [...document.querySelectorAll('.nav a')]
              .filter(a => a.getClientRects().length > 0)
              .map(a => ({ name: a.textContent.trim(), over: +(a.getBoundingClientRect().bottom - ruleTop).toFixed(2) }))
              .filter(x => x.over > 0.01);
          });
          if (navLines.length) check(at, 'ナビのリンクは、ヘッダーの下の線に重ならない（線が途中で切れない）', navOver.length === 0, navOver);
        }
        check(where, 'コンソールにエラーがない（ハイコントラスト）', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }

    // 4. 指で押す範囲（430px 以下）：丸い札（ウォッチに足す札・待ち受けの例・さがすの種類の札も）と切りかえのボタンは、押せる範囲が高さ・幅とも 44px 以上。
    //    広げた範囲は、となりの札・上と下の行の札・ほかの押せるものにかからない。範囲の上の端・下の端を押しても、その札に届く
    const TOUCH = '#main button.chip, #main a.chip, #main .seg button';
    for (const width of [320, 390]) {
      const where = `指で押す範囲 ${width}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ja-JP', hasTouch: true });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      for (const route of ['updates', 'watch', 'search', 'search/' + encodeURIComponent('子育て'), 'flow']) {
        const at = `${where} #${decodeURIComponent(route)}`;
        await openView(page, route);
        // 政策の動きの札は、絞り込みの欄の中。開いて測る
        if (route === 'updates') await upOpen(page);
        const h = await page.evaluate(hitAreasOf, TOUCH);
        check(at, '札と切りかえの押せる範囲は高さ・幅とも 44px 以上で、ほかの押せるものにかからない', h.n > 0 && h.bad.length === 0, { n: h.n, minH: h.minH, bad: h.bad.slice(0, 8) });
        if (route === 'watch') {
          // 待ち受けの下書き：条件の札（高さ 28px の .wc）が並ぶ行
          await page.fill('#standInput', '子育て 補助金 東京都');
          await page.press('#standInput', 'Enter');
          await page.waitForSelector('#main .w-draft .chips button.chip.wc');
          const d = await page.evaluate(hitAreasOf, '#main .w-draft .chips button.chip.wc, #main .w-start-g .chips button.chip.wc');
          check(at, '下書きの条件の札・ウォッチに足す札・待ち受けの例も、押せる範囲は高さ・幅とも 44px 以上で、重ならない', d.n >= 3 && d.bad.length === 0, { n: d.n, minH: d.minH, bad: d.bad.slice(0, 8) });
        }
      }
      await context.close();
    }
  }

  /* ---------- 読み込み中、動きを減らす設定 ---------- */
  {
    const where = '読み込み中・動きを減らす';
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    let release;
    const gate = new Promise(r => (release = r));
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.includes('/data/')) await gate;
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(BASE);
    await page.waitForSelector('.state[role="status"]');
    check(where, '読み込み中の表示', (await page.locator('.state').innerText()).trim() === 'データを読み込んでいます…', undefined);
    release();
    await page.waitForSelector('section.view[data-view="home"]');
    // 「一度に出す」は、かかった時間ではなく、ページがしたことで見る（混んだ機械でも同じ結果になるように）：
    // 新しい答えの吹き出しが持った文字を、変わるたびにすべて書きとめ、途中までの文字が一度も出ず、出たのは最後の文字だけかを見る
    const before = await page.locator('.dock .msg.ai').count();
    await page.evaluate(n => {
      const seen = (window.__bubbleTexts = []);
      new MutationObserver(() => {
        const msgs = document.querySelectorAll('.dock .msg.ai');
        for (let i = n; i < msgs.length; i++) {
          const b = msgs[i].querySelector('.bub:not(.thinking)');
          const t = b ? b.textContent : '';
          if (t && seen[seen.length - 1] !== t) seen.push(t);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    }, before);
    await page.click('.dock .sugg button >> nth=1');
    await page.waitForSelector('.dock .msg.ai .act');
    const texts = await page.evaluate(() => window.__bubbleTexts);
    const final = await page.locator('.dock .msg.ai').last().locator('.bub:not(.thinking)').textContent();
    check(where, '動きを減らす設定では、答えを一度に出す', texts.length === 1 && texts[0] === final, { texts: texts.length, first: (texts[0] || '').slice(0, 30), final: (final || '').slice(0, 30) });
    const dur = await page.evaluate(() => getComputedStyle(document.querySelector('.fl .rib')).transitionDuration);
    check(where, '動きを減らす設定では、図の変化を待たせない', dur === '0s', dur);
    await context.close();
  }

  /* ---------- 行を取り除いたとき・「戻る」で来たとき・いま出しているアドレスへのリンクを押したときの、場所とフォーカス ---------- */
  // 幅（320・390・1440）ごとに、動きを減らす設定のあり・なし（ページを動かすので）。色は場所とフォーカスに関わらないので、配色は1つずつ交互に。
  // どれも「見えている高さ」は、上の帯の下から下のタブの上まで（components/viewFocus.ts の readingBand と同じ）
  {
    const flowItem = data.budget.use.flatMap(u => (u.drill ? u.drill.items : [])).find(d => d.cats && d.cats.length) || null;
    const watched = data.matters ? data.matters.items.filter(m => m.title && m.steps && m.steps.length).slice(0, 3) : [];
    for (const [width, height, scheme, motion] of [
      [320, 640, 'light', 'no-preference'],
      [320, 640, 'dark', 'reduce'],
      [390, 844, 'dark', 'no-preference'],
      [390, 844, 'light', 'reduce'],
      [1440, 900, 'light', 'no-preference'],
      [1440, 900, 'dark', 'reduce']
    ]) {
      const where = `場所とフォーカス ${width}/${scheme}/${motion === 'reduce' ? '動きを減らす' : '動きあり'}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, reducedMotion: motion, deviceScaleFactor: 1, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('console', m => {
        if ((m.type() === 'error' || m.type() === 'warning') && (m.location().url || BASE).startsWith(BASE)) errors.push(`${m.type()}: ${m.text()}`);
      });
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      // 押し方：動きのあるほうは指・マウス、動きを減らすほうはキーボード（フォーカスして Enter）。どちらも同じ所に置く
      const byKey = motion === 'reduce';
      const press = async loc => {
        if (byKey) {
          await loc.focus();
          await page.keyboard.press('Enter');
        } else await loc.click();
      };
      const open = async route => {
        await page.goto('about:blank');
        await page.goto(BASE + '#' + route);
        await page.waitForSelector(`section.view[data-view="${route.split('/')[0]}"]`);
        if (width < 1180 && (await page.locator('#shell.dock-open').count())) await page.click('.dock .icon-btn');
        await fontsSettled(page);
      };
      // ページが止まるまで（なめらかに動かしている途中なら、着くまで）：続けて8コマ、位置が変わらない
      const still = () => page.evaluate(() => new Promise(r => { let last = scrollY; let n = 0; const t = () => { if (scrollY === last) { if (++n >= 8) return r(); } else { n = 0; last = scrollY; } requestAnimationFrame(t); }; requestAnimationFrame(t); }));
      // 見えている高さと、要素の上の端・下の端（sel を省くと、フォーカスしている要素）
      const boxOf = sel =>
        page.evaluate(s => {
          const el = s ? document.querySelector(s) : document.activeElement;
          const hdr = document.querySelector('.hdr').getBoundingClientRect();
          const tab = document.querySelector('.tabbar');
          const tr = tab ? tab.getBoundingClientRect() : null;
          const band = { top: Math.round(hdr.height ? Math.max(0, hdr.bottom) : 0), bottom: Math.round(tr && tr.height ? Math.min(innerHeight, tr.top) : innerHeight) };
          if (!el) return { el: null, band, y: Math.round(scrollY) };
          const r = el.getBoundingClientRect();
          return {
            el: `${el.tagName}${el.id ? '#' + el.id : ''}.${String(el.className).slice(0, 24)}`,
            text: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30),
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            band,
            y: Math.round(scrollY),
            inBand: r.height > 0 && r.top >= band.top - 1 && r.top < band.bottom,
            end: Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1
          };
        }, sel || null);
      // 要素を、見えている高さの中ほど（frac）に置く
      const placeAt = async (sel, frac) => {
        await page.evaluate(
          ([s, f]) => {
            const el = document.querySelector(s);
            const hdr = document.querySelector('.hdr').getBoundingClientRect().bottom;
            const tab = document.querySelector('.tabbar');
            const bottom = tab && tab.getBoundingClientRect().height ? tab.getBoundingClientRect().top : innerHeight;
            window.scrollBy({ top: el.getBoundingClientRect().top - (hdr + (bottom - hdr) * f), behavior: 'instant' });
          },
          [sel, frac]
        );
        await still();
      };
      // 見えない「お知らせ」の欄（#ykSay）に書いた文を、ここから控える
      const spySay = () =>
        page.evaluate(() => {
          window.__sayLog = [];
          if (window.__sayObs) window.__sayObs.disconnect();
          const el = document.getElementById('ykSay');
          window.__sayObs = new MutationObserver(() => window.__sayLog.push(el.textContent.trim()));
          window.__sayObs.observe(el, { childList: true, characterData: true, subtree: true });
        });
      const said = () => page.evaluate(() => (window.__sayLog || []).filter(Boolean));
      const focusOn = sel => page.waitForFunction(s => !!document.activeElement && document.activeElement.matches(s), sel, { timeout: 5000 }).catch(() => undefined);
      // 読み上げの欄（#ykSay・aria-live・role="status" など）に書いた文を、どの欄のものか付けて、ここから控える（1つの欄の、続けての書きかえは1つ）
      const spyLive = () =>
        page.evaluate(() => {
          window.__liveLog = [];
          if (window.__liveObs) window.__liveObs.disconnect();
          const LIVE = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]';
          window.__liveObs = new MutationObserver(list => {
            const hit = new Set();
            for (const m of list) {
              const at = m.target instanceof Element ? m.target : m.target.parentElement;
              const region = at && at.closest(LIVE);
              if (region && (m.type === 'characterData' || m.addedNodes.length)) hit.add(region);
              for (const n of m.addedNodes) if (n instanceof Element) for (const r of [n, ...n.querySelectorAll('*')]) if (r.matches(LIVE) && r.textContent.trim()) hit.add(r);
            }
            for (const r of hit) window.__liveLog.push(`${r.id || r.className || r.tagName}: ${r.textContent.trim()}`);
          });
          window.__liveObs.observe(document.body, { childList: true, characterData: true, subtree: true });
        });
      const lived = () => page.evaluate(() => (window.__liveLog || []).filter(t => !/: $/.test(t)));
      // 取り除いたあと、残った所の入れ物（上の端から題の下の端までの高さ h）の上の端を置く高さ：前に見ていた高さ was（見えている高さの中に
      // 収まるなら、そのまま。上へ外れていたら上の帯の16px下。下へはみ出すなら、題の下の端が見えている高さの下の端に来る所）
      const keptAt = (was, h, band) => (was >= band.top && was + h <= band.bottom ? was : was < band.top ? band.top + 16 : Math.max(band.top + 16, band.bottom - h));
      // 要素（boxOf の形）が、置く高さ want にあるか。ページの端では、それより先へは動かせないので、端で止まって見えている所にあればよい
      // （ページのいちばん下なら want より下、いちばん上なら want より上）
      const keptOk = (box, want) => want != null && box.top != null && (Math.abs(box.top - want) <= 2 || (box.inBand && ((box.end && box.top > want) || (box.y === 0 && box.top < want))));

      // 1. ウォッチをやめる：ページを跳ばさず、フォーカスは、カードのあった所の近く（次のカードの題。最後のカードなら前のカードの題。
      //    1つも残らなければ「追っている案件」の見出し）。やめたことを、お知らせの欄で1回だけ言う
      if (watched.length === 3) {
        await open('home');
        await page.evaluate(([ms, seen]) => localStorage.setItem('yukue.watch', JSON.stringify({ matters: ms, conds: [], deadlines: [], follow: [], seen })), [watched.map(m => ({ id: m.id, cur: m.cur, title: m.title })), new Date(NOW_MS).toISOString()]);
        await open('watch');
        await page.waitForFunction(() => document.querySelectorAll('#v-watch .w-list > .wm').length === 3);
        const order = await page.locator('#v-watch .w-list > .wm').evaluateAll(cs => cs.map(c => c.id.slice(3)));
        const titleOf = id => watched.find(m => m.id === id).title;
        const saidRight = (list, id) => list.length === 1 && new RegExp(`^(［AI要約］)?「${titleOf(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}」のウォッチをやめました$`).test(list[0]);
        // 開いたカードの「ウォッチをやめる」を、見えている高さの6割の所に置いて押す
        const stopIn = async id => {
          const card = `[id="wm-${id}"]`;
          await page.locator(`${card} .wm-open`).click();
          await page.waitForSelector(`${card} button:has-text("ウォッチをやめる")`);
          await placeAt(`${card} .up-acts button.qbtn`, 0.6);
          return card;
        };

        // 1a. まん中のカード：次のカードの題へ。次のカードは、やめたカードの上の端があった所（上へ外れるなら、カードの上の端が上の帯の16px下）
        const [a, b, c] = order;
        const cardB = await stopIn(b);
        const wasB = await boxOf(cardB);
        await spySay();
        await press(page.locator(`${cardB} .up-acts button.qbtn`));
        await focusOn(`[id="wmt-${c}"]`);
        await still();
        const fa = await boxOf();
        const cBox = await boxOf(`[id="wm-${c}"]`);
        const cWant = cBox.top == null || fa.top == null ? null : keptAt(wasB.top, fa.bottom - cBox.top, wasB.band);
        check(where, 'ウォッチをやめる（まん中のカード）：フォーカスは次のカードの題で、見えている所', fa.el === `H3#wmt-${c}.wm-title` && fa.inBand, { fa, wasB });
        check(where, 'ウォッチをやめる（まん中のカード）：ページを跳ばさない（次のカードが、やめたカードのあった所に来る）', keptOk(cBox, cWant) && fa.y > 0, { wasB, cBox, fa, cWant });
        check(where, 'ウォッチをやめる（まん中のカード）：次のカードは、上の端から見えている（題の上の札とボタンが、上の帯に隠れない）', cBox.top != null && cBox.top >= cBox.band.top, { cBox, fa });
        const s1 = await said();
        check(where, 'ウォッチをやめる：「（案件の題）のウォッチをやめました」と1回だけ言う', saidRight(s1, b), s1);
        check(where, 'ウォッチをやめる：ほかの案件が残っているあいだは、「はじめに」を出さない', (await page.locator('#v-watch .w-start').count()) === 0 && (await page.locator('#v-watch .w-list > .wm').count()) === 2, undefined);

        // 1b. 最後のカード：前のカードの題へ（いまの高さのまま。見えている所の外なら、中へ）
        const cardC = await stopIn(c);
        const wasA = await boxOf(`[id="wm-${a}"]`);
        await spySay();
        await press(page.locator(`${cardC} .up-acts button.qbtn`));
        await focusOn(`[id="wmt-${a}"]`);
        await still();
        const fb = await boxOf();
        const aBox = await boxOf(`[id="wm-${a}"]`);
        check(where, 'ウォッチをやめる（最後のカード）：フォーカスは前のカードの題で、見えている所', fb.el === `H3#wmt-${a}.wm-title` && fb.inBand, { fb, wasA });
        check(where, 'ウォッチをやめる（最後のカード）：前のカードは、いまの高さのまま（上の端が見えている所の外だったら、その中へ）', keptOk(aBox, keptAt(wasA.top, fb.bottom - aBox.top, wasA.band)) && aBox.top >= aBox.band.top, { fb, aBox, wasA });
        const s2 = await said();
        check(where, 'ウォッチをやめる（最後のカード）：1回だけ言う', saidRight(s2, c), s2);

        // 1c. 残った1つ：「はじめに」がもどっても、ページを跳ばさない。フォーカスは「追っている案件」の見出し（いまの高さのまま）
        const cardA = await stopIn(a);
        const wasH = await boxOf('#w-mh');
        await spySay();
        await press(page.locator(`${cardA} .up-acts button.qbtn`));
        await focusOn('#w-mh');
        await still();
        const fc = await boxOf();
        check(where, 'ウォッチをやめる（残った1つ）：フォーカスは「追っている案件」の見出しで、見えている所', fc.el.startsWith('H2#w-mh') && fc.inBand, { fc, wasH });
        check(where, 'ウォッチをやめる（残った1つ）：上に「はじめに」がもどっても、見出しはいまの高さのまま（見えている所の外だったら、その中へ）', keptOk(fc, keptAt(wasH.top, wasH.bottom - wasH.top, wasH.band)) && (await page.locator('#v-watch .w-start').count()) === 1, { fc, wasH });
        const s3 = await said();
        check(where, 'ウォッチをやめる（残った1つ）：1回だけ言う', saidRight(s3, a), s3);

        // 1d. 前回からの変化があるとき：やめた案件の分だけ「前回からの変化」の数と行が減っても、読み上げは「…のウォッチをやめました」の1つだけ。
        //     「確認しました」を押すと、変化が無くなったことを1回だけ言う（欄の行をどれも読み上げない）
        await page.evaluate(ms => localStorage.setItem('yukue.watch', JSON.stringify({ matters: ms, conds: [], deadlines: [], follow: [], seen: '2020-01-01T00:00:00.000Z' })), watched.map(m => ({ id: m.id, cur: m.cur, title: m.title })));
        await open('watch');
        await page.waitForFunction(() => document.querySelectorAll('#v-watch .w-list > .wm').length === 3);
        const changes = () => page.evaluate(() => document.querySelectorAll('#w-digest .rows .row').length);
        const n0 = await changes();
        const first = (await page.locator('#v-watch .w-list > .wm').evaluateAll(cs => cs.map(x => x.id.slice(3))))[0];
        const card1 = await stopIn(first);
        await spyLive();
        await press(page.locator(`${card1} .up-acts button.qbtn`));
        await page.waitForFunction(() => document.querySelectorAll('#v-watch .w-list > .wm').length === 2);
        await still();
        await page.waitForTimeout(300);
        const n1 = await changes();
        const l1 = await lived();
        check(where, `変化があるときにウォッチをやめる：読み上げは「…のウォッチをやめました」の1つだけ（変化は ${n0} 件から ${n1} 件に減る）`, n0 > n1 && n1 > 0 && l1.length === 1 && l1[0].startsWith('ykSay: ') && saidRight([l1[0].slice(7)], first), { n0, n1, l1 });
        await spyLive();
        await press(page.locator('#w-digest .d-act button'));
        await page.waitForSelector('#w-digest .wg-calm');
        await still();
        await page.waitForTimeout(300);
        const l2 = await lived();
        check(where, '「確認しました」：変化が無くなったことを、1回だけ言う', l2.length === 1 && l2[0] === 'ykSay: 前回見たときから、変化はありません', l2);

        // 1e. いちばん上で離れて「戻る」で来たあと：来たときは動かさない（いちばん上のまま）が、同じ画面の中で押したもの（「前回からの変化」の行、
        //     「ウォッチに足す」）は、いつもどおり見せて、そのカードにフォーカスを移す
        await page.evaluate(ms => localStorage.setItem('yukue.watch', JSON.stringify({ matters: ms, conds: [], deadlines: [], follow: [], seen: '2020-01-01T00:00:00.000Z' })), watched.slice(0, 2).map(m => ({ id: m.id, cur: m.cur, title: m.title })));
        await open('watch');
        await page.waitForSelector('#w-digest .rows .row');
        const leaveAndBack = async () => {
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
          await still();
          await page.locator('.hdr a[href="#updates"]:visible, .tabbar a[href="#updates"]:visible').first().dispatchEvent('click');
          await page.waitForSelector('#v-updates');
          await still();
          await page.goBack();
          await page.waitForSelector('#v-watch .w-list > .wm');
          await still();
          await page.waitForTimeout(300);
          return page.evaluate(() => Math.round(scrollY));
        };
        const cardNow = async () => {
          await page.waitForFunction(() => !!document.activeElement && document.activeElement.matches('#v-watch .w-list > .wm'), null, { timeout: 5000 }).catch(() => undefined);
          await still();
          return boxOf();
        };
        const yRow = await leaveAndBack();
        await press(page.locator('#w-digest .rows .row').last());
        const byRow = await cardNow();
        check(where, 'いちばん上で離れて「戻る」で来たあと、「前回からの変化」の行を押すと、そのカードを見せてフォーカスを移す', yRow === 0 && !!byRow.el && byRow.el.startsWith('ARTICLE#wm-') && byRow.inBand, { yRow, byRow });
        const yAdd = await leaveAndBack();
        const chip = page.locator('#v-watch .w-more-list button.w-addm').first();
        const addId = (await chip.getAttribute('id')).slice(3);
        await press(chip);
        await page.waitForSelector(`[id="wm-${addId}"]`);
        const byAdd = await cardNow();
        check(where, 'いちばん上で離れて「戻る」で来たあと、「ウォッチに足す」を押すと、足したカードを見せてフォーカスを移す', yAdd === 0 && !!byAdd.el && byAdd.el.startsWith(`ARTICLE#wm-${addId}`) && byAdd.inBand, { yAdd, addId, byAdd });
      } else skip(where, 'ウォッチをやめたあとの場所とフォーカス', '案件のファイルに、題と段階のある案件が3つない');

      // 1f. 待ち受けと締切の「やめる」（×のボタン）：押したボタンのことばで、やめたことを1回だけ言う（「前回からの変化」の行がいっしょに減っても、
      //     そちらは言わない）。フォーカスは、待ち受けは書く欄、締切は節へ
      {
        const soon = data.jgrants.items.filter(g => g.title && g.end && g.end.slice(0, 10) > today).sort((x, y) => (x.end < y.end ? -1 : x.end > y.end ? 1 : 0))[0];
        const cond = { id: 'bc-say', q: '研究の補助金', kind: ['補助金・助成金'], words: ['研究'], aud: [], theme: [], area: [] };
        await open('home');
        await page.evaluate(w => localStorage.setItem('yukue.watch', JSON.stringify(w)), { matters: [], conds: [cond], deadlines: soon ? [{ key: 'jg:' + soon.id, title: soon.title, date: soon.end.slice(0, 10) }] : [], follow: [], seen: '2020-01-01T00:00:00.000Z' });
        await open('watch');
        for (const [what, box, focus] of [
          ['待ち受け', '#w-stand article.ws', '#standInput'],
          ['締切のウォッチ', '#w-dl .wd', '#w-dl']
        ]) {
          if (what === '締切のウォッチ' && !soon) {
            skip(where, '締切のウォッチをやめたときの読み上げ', 'きょうより後に締め切られる補助金が無い');
            continue;
          }
          await page.waitForSelector(`${box} button.w-x`);
          const btn = page.locator(`${box} button.w-x`).first();
          const label = await btn.getAttribute('aria-label');
          const rows = () => page.evaluate(() => document.querySelectorAll('#w-digest .rows .row').length);
          const r0 = await rows();
          await placeAt(`${box} button.w-x`, 0.5);
          await spyLive();
          await press(btn);
          await page.waitForFunction(b => !document.querySelector(b), box, { timeout: 5000 }).catch(() => undefined);
          await focusOn(focus);
          await still();
          await page.waitForTimeout(300);
          const spoken = await lived();
          const at = await boxOf();
          check(where, `${what}をやめる：押したボタンのことばで「…をやめました」と1回だけ言う（前回からの変化の行は ${r0} から ${await rows()} に）`, /をやめる$/.test(label) && spoken.length === 1 && spoken[0] === `ykSay: ${label.replace(/をやめる$/, 'をやめました')}`, { label, spoken });
          check(where, `${what}をやめる：フォーカスは、${what === '待ち受け' ? '待ち受けを書く欄' : '締切の節'}`, !!at.el && at.el.includes(focus), at);
        }
      }

      // 2. ホームの「きょうの動き」の行から政策の動きを開いて「戻る」：フォーカスは開いた行（見えている所）
      await open('home');
      if (await page.locator('#v-home .brief-item').count()) {
        const row = page.locator('#v-home .brief-item').first();
        await placeAt('#v-home .brief-item', 0.5);
        const rowAt = await boxOf('#v-home .brief-item');
        await press(row);
        await page.waitForFunction(() => location.hash.startsWith('#updates/'));
        await page.waitForSelector('#v-updates');
        await still();
        await page.goBack();
        await page.waitForSelector('#v-home .brief-item');
        await page.waitForFunction(() => document.activeElement === document.querySelector('#v-home .brief-item'), null, { timeout: 5000 }).catch(() => undefined);
        await still();
        const back = await boxOf();
        const first = await page.evaluate(() => document.activeElement === document.querySelector('#v-home .brief-item'));
        check(where, 'ホームの「きょうの動き」の行から開いて「戻る」：フォーカスは開いた行で、見えている所', first && back.inBand, { rowAt, back });
      } else skip(where, 'ホームの「きょうの動き」から戻ったときのフォーカス', 'ホームの「きょうの動き」に行が無い');

      // 3. 政策の動きでカードを開き、ウォッチして、上の帯でウォッチへ移ってから「戻る」：フォーカスは開いていたカード（の見出しか中身。見えている所）
      await open('updates');
      {
        const card = page.locator('#v-updates article[id^="up-"]').first();
        const cardId = await card.getAttribute('id');
        await placeAt(`[id="${cardId}"]`, 0.3);
        await press(card.locator('.up-h'));
        await page.waitForFunction(id => document.querySelector(`[id="${id}"] .up-h`).getAttribute('aria-expanded') === 'true', cardId);
        await still();
        const watchBtn = card.locator('button:has-text("ウォッチする")');
        if (await watchBtn.count()) {
          await press(watchBtn.first());
          await still();
        }
        await page.locator('.hdr a[href="#watch"]:visible, .tabbar a[href="#watch"]:visible').first().dispatchEvent('click');
        await page.waitForSelector('#v-watch');
        await still();
        await page.goBack();
        await page.waitForSelector(`[id="${cardId}"]`);
        await page.waitForFunction(id => { const a = document.activeElement; return !!a && !!a.closest(`[id="${id}"]`); }, cardId, { timeout: 5000 }).catch(() => undefined);
        await still();
        const back = await boxOf();
        const inCard = await page.evaluate(id => { const a = document.activeElement; return !!a && !!a.closest(`[id="${id}"]`); }, cardId);
        check(where, '政策の動きでカードを開いて、ウォッチへ移ってから「戻る」：フォーカスは開いていたカードの中で、見えている所', inCard && back.inBand, back);
      }

      // 4. お金の流れの1項目：リンクで来たら図を見せる。事業の一覧から事業を開いて「戻る」と、一覧の、開いた行の所（図へは動かさない）
      if (flowItem) {
        await open('home');
        await page.evaluate(h => { window.location.hash = h; }, 'flow/' + flowItem.id);
        await page.waitForSelector('#v-flow .detail a.pjc-row');
        await fontsSettled(page);
        await still();
        // 図が見えているとは、画面が動かさなくてよいとする形（lib/flowNav.ts の needsReveal）：図の上端が見えていて、図の大部分
        // （見えている高さの6割。図がそれより低ければ図の全部）が見えていて、えらんだ項目も見えている
        const fig = await page.evaluate(() => {
          const c = document.querySelector('#v-flow .flow-card').getBoundingClientRect();
          const r = document.querySelector('#v-flow .flow-card g.nd.sel').getBoundingClientRect();
          const top = document.querySelector('.hdr').getBoundingClientRect().bottom;
          const tab = document.querySelector('.tabbar');
          const bottom = tab && tab.getBoundingClientRect().height ? tab.getBoundingClientRect().top : innerHeight;
          const shown = Math.min(c.bottom, bottom) - c.top;
          const want = Math.min(c.bottom - c.top, (bottom - top) * 0.6);
          const seen = c.top >= top - 1 && c.top < bottom && shown + 0.5 >= want && r.top >= top - 1 && r.bottom <= bottom + 1;
          return { seen, card: [Math.round(c.top), Math.round(c.bottom)], sel: [Math.round(r.top), Math.round(r.bottom)], band: [Math.round(top), Math.round(bottom)], y: Math.round(scrollY) };
        });
        check(where, `お金の流れの1項目へリンクで来ると、図とえらんだ項目が見えている所（#flow/${flowItem.id}）`, fig.seen, fig);
        await placeAt('#v-flow .detail a.pjc-row', 0.5);
        const href = await page.locator('#v-flow .detail a.pjc-row').first().getAttribute('href');
        const left = await boxOf('#v-flow .detail a.pjc-row');
        await press(page.locator('#v-flow .detail a.pjc-row').first());
        await page.waitForSelector('#v-project .pj-title');
        await still();
        await page.goBack();
        await page.waitForSelector('#v-flow .detail a.pjc-row');
        await focusOn(`#v-flow a.pjc-row[href="${href}"]`);
        await still();
        const back = await boxOf();
        check(where, 'お金の流れの事業の一覧から事業を開いて「戻る」：フォーカスは開いた行で、見えている所', back.el && back.el.startsWith('A.pjc-row') && back.inBand && (await page.evaluate(h => document.activeElement.getAttribute('href') === h, href)), { left, back });
        check(where, 'お金の流れの事業の一覧から事業を開いて「戻る」：離れたときの位置のまま（図へは動かさない）', Math.abs(back.y - left.y) <= 24, { left, back });

        // 図の下の説明まで読んで、少し置いてから離れ、「戻る」を2回・「進む」を2回・読み込み直しを2回：どれも離れたときの位置のまま
        // （図は、入れ物の幅を測ってから描くので、描いた直後はまだ低い。図の高さの分だけ下へずれず、くり返しても、ずれが積もらない）
        {
          await placeAt('#v-flow .detail a.pjc-row', 0.7);
          await page.waitForTimeout(600);
          const yNow = () => page.evaluate(() => Math.round(scrollY));
          const leftAt = await yNow();
          const ys = [];
          const arrived = async how => {
            await page.waitForSelector('#v-flow .detail a.pjc-row');
            await fontsSettled(page);
            await still();
            await page.waitForTimeout(300);
            ys.push(`${how} ${await yNow()}`);
          };
          for (let i = 0; i < 2; i++) {
            await page.locator('.hdr a[href="#updates"]:visible, .tabbar a[href="#updates"]:visible').first().dispatchEvent('click');
            await page.waitForSelector('#v-updates');
            await still();
            await page.goBack();
            await arrived('戻る');
          }
          for (let i = 0; i < 2; i++) {
            await page.goBack();
            await page.waitForSelector('#v-home');
            await still();
            await page.goForward();
            await arrived('進む');
          }
          for (let i = 0; i < 2; i++) {
            await page.reload();
            await arrived('読み込み直し');
          }
          check(where, 'お金の流れの1項目を下まで読んでから、「戻る」「進む」・読み込み直しを2回ずつ：どれも離れたときの位置のまま', leftAt > 0 && ys.every(t => Math.abs(Number(t.split(' ')[1]) - leftAt) <= 1), { leftAt, ys });
        }

        // いちばん上まで読み返してからほかの画面へ行って「戻る」：いた所（いちばん上）のまま。図へは動かさない
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await still();
        await page.locator('.hdr a[href="#updates"]:visible, .tabbar a[href="#updates"]:visible').first().dispatchEvent('click');
        await page.waitForSelector('#v-updates');
        await still();
        await page.goBack();
        await page.waitForSelector('#v-flow .detail a.pjc-row');
        await still();
        await page.waitForTimeout(300);
        const top = await boxOf();
        check(where, 'お金の流れの1項目を、いちばん上まで読み返してから離れて「戻る」：いちばん上のまま（図へは動かさない）', top.y === 0 && page.url().endsWith(`#flow/${flowItem.id}`), top);
      } else skip(where, 'お金の流れの事業の一覧から戻ったときの場所', '事業の一覧のある内訳が無い');

      // 5. いま出しているアドレスそのものへのリンク（上の帯の「事業と支出先」）を、深くして下へ読んだ一覧で押す：その画面のいちばん上へ戻り、
      //    フォーカスは見出し。画面の名前は読み上げない。履歴の項目はそのまま（離れてから「戻る」と、同じ範囲で戻る）
      await open('projects');
      await page.waitForSelector('#v-projects .pj-list > li');
      {
        const CAP = '#v-projects .pj-res > .feed-more:not(#pjEarlier) .cap';
        for (let i = 0; i < 2; i++) {
          const before = await page.locator(CAP).innerText();
          await page.locator('#v-projects .pj-res > .feed-more:not(#pjEarlier) .btn').click();
          await page.waitForFunction(([s, b0]) => { const c0 = document.querySelector(s); return !!c0 && c0.textContent !== b0; }, [CAP, before]);
        }
        await placeAt('#v-projects .pj-list > li:nth-child(100)', 0.5);
        const was = { label: await page.locator(CAP).innerText(), y: await page.evaluate(() => Math.round(scrollY)), key: await page.evaluate(() => (history.state && history.state.ykPos) || null), len: await page.evaluate(() => history.length) };
        await spySay();
        const nav = page.locator('.hdr a[href="#projects"]:visible, .tabbar a[href="#projects"]:visible').first();
        await nav.focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => scrollY === 0, null, { timeout: 5000 }).catch(() => undefined);
        await focusOn('#v-projects h1');
        await still();
        const now = { f: await boxOf(), label: await page.locator(CAP).innerText(), key: await page.evaluate(() => (history.state && history.state.ykPos) || null), len: await page.evaluate(() => history.length), hash: await page.evaluate(() => location.hash) };
        check(where, 'いまのアドレスへのリンク（上の帯の「事業と支出先」）：いちばん上へ戻り、フォーカスは見出し', now.f.y === 0 && now.f.el.startsWith('H1') && now.f.inBand && was.y > 0, { was, now });
        check(where, 'いまのアドレスへのリンク：アドレスも履歴の項目もそのまま（一覧の範囲も）', !!was.key && now.key === was.key && now.len === was.len && now.hash === '#projects' && now.label === was.label, { was, now });
        check(where, 'いまのアドレスへのリンク：画面の名前は読み上げない', (await said()).length === 0, await said());
        await page.locator('.hdr a[href="#flow"]:visible, .tabbar a[href="#flow"]:visible').first().dispatchEvent('click');
        await page.waitForSelector('#v-flow');
        await page.goBack();
        await page.waitForSelector('#v-projects .pj-list > li');
        await page.waitForFunction(([s, w]) => { const c0 = document.querySelector(s); return !!c0 && c0.textContent === w; }, [CAP, was.label], { timeout: 10000 }).catch(() => undefined);
        const backLabel = await page.locator(CAP).innerText();
        check(where, 'いまのアドレスへのリンクを押したあと、離れてから「戻る」：同じ範囲で戻る', backLabel === was.label, { was: was.label, backLabel });
      }

      // 6. 1件や節を指すアドレスで開き、いちばん上まで読み返してから離れて「戻る」：いちばん上のまま。その1件・節を、もう一度見せには行かない
      {
        const q = s => s.replace(/["\\]/g, '\\$&');
        const upItem = visible[Math.min(60, visible.length - 1)];
        const prog = data.programs[Math.min(9, data.programs.length - 1)];
        const target = watched[watched.length - 1];
        for (const [name, route, sel, moves] of [
          target ? ['ウォッチの1件', 'watch/' + encodeURIComponent(target.id), `[id="wm-${q(target.id)}"]`, true] : null,
          // 広い画面では、「この動き」の節がはじめから見えているので、開いても動かない
          upItem ? ['政策の動きの1件', 'updates/' + encodeURIComponent(upItem.id), `[id="up-${q(upItem.id)}"]`, false] : null,
          prog ? ['制度をさがすの1件', 'find/' + encodeURIComponent(prog.id), `[id="prog-${q(prog.id)}"]`, true] : null,
          ['「このサイトについて」の節', 'about/about-rules', '#about-rules', true]
        ].filter(Boolean)) {
          await open('home');
          if (route.startsWith('watch/')) await page.evaluate(ms => localStorage.setItem('yukue.watch', JSON.stringify({ matters: ms, conds: [], deadlines: [], follow: [], seen: new Date().toISOString() })), watched.map(m => ({ id: m.id, cur: m.cur, title: m.title })));
          if (route.startsWith('watch/')) await open('home');
          await page.evaluate(r => { window.location.hash = r; }, route);
          await page.waitForSelector(sel);
          await still();
          await page.waitForTimeout(400);
          await still();
          const arr = await page.evaluate(() => Math.round(scrollY));
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
          await still();
          await page.evaluate(() => { window.location.hash = 'connect'; });
          await page.waitForSelector('#v-connect h1');
          await still();
          await page.goBack();
          await page.waitForSelector(sel);
          await still();
          await page.waitForTimeout(600);
          await still();
          const back = await boxOf();
          check(where, `${name}を開いて、いちばん上まで読み返してから離れて「戻る」：いちばん上のまま（もう一度見せには行かない）`, back.y === 0 && (!moves || arr > 0) && !!back.el && !back.el.startsWith('BODY') && back.inBand, { route, arr, back });
        }
      }

      // 7. 「このサイトについて」の節から、さがすへ行って「戻る」（さがすは、描いたとたんに自分の欄へフォーカスを置く）：位置は離れたときのまま。
      //    フォーカスは見えている所（動かずに離れたなら、その節）。たたんだ所の中のリンクは、フォーカスを受けないので選ばない。
      //    次の Tab で、ページがいちばん上へ跳ばない。節を指さずに開いて読み進めたとき（section が空）も、同じ
      for (const [section, by] of [['about-rules', 0], ['about-rules', 500], ['about-sources', 500], ['', 0], ['', 500]]) {
        await open('home');
        await page.evaluate(s => { window.location.hash = s ? 'about/' + s : 'about'; }, section);
        if (section) await focusOn('#' + section);
        else await page.waitForSelector('#about-rules');
        await still();
        if (!section) await placeAt('#about-rules', 0);
        if (by) await page.evaluate(d => window.scrollBy({ top: d, behavior: 'instant' }), by);
        await still();
        await page.waitForTimeout(600);
        const left = await page.evaluate(() => Math.round(scrollY));
        // 次の節の見出しの高さ：開いていた本文が「戻る」でたたまれると、同じ位置でも、読んでいた文とちがう所が見える
        const below = () => page.evaluate(() => Math.round(document.getElementById('about-limits').getBoundingClientRect().top));
        const limits = await below();
        await page.evaluate(() => { window.location.hash = 'search'; });
        await focusOn('#sxQ');
        await still();
        await page.goBack();
        await page.waitForSelector('#v-about h1');
        await page.waitForFunction(() => !!document.activeElement && document.activeElement !== document.body, null, { timeout: 5000 }).catch(() => undefined);
        await still();
        await page.waitForTimeout(300);
        const back = await boxOf();
        const limitsBack = await below();
        await page.keyboard.press('Tab');
        await still();
        const next = await boxOf();
        const tag = `「このサイトについて」（${section || '節を指さずに開いて、about-rules まで'}${by ? `。${by}px 読み進めた` : ''}）から、さがすへ行って「戻る」`;
        const toSection = !!section && !by;
        check(where, `${tag}：離れたときの位置で、フォーカスは${toSection ? 'その節' : '見えている所'}`, Math.abs(back.y - left) <= 1 && left > 0 && !!back.el && !back.el.startsWith('BODY') && back.inBand && (!toSection || back.el.includes('#' + section)), { left, back });
        check(where, `${tag}：離れたときと同じ文が、同じ高さに見える`, Math.abs(limitsBack - limits) <= 2, { limits, limitsBack });
        check(where, `${tag}：次の Tab で、ページがいちばん上へ跳ばない`, !!next.el && !next.el.startsWith('BODY') && next.inBand && Math.abs(next.y - left) < height, { left, back, next });
      }

      // 7-2. 節から節へ移り（about-rules → about-limits）、本文を1つたたみ、1つ開いて、読み進めてから離れる：「戻る」でも読み込み直しでも、
      //      開いている本文は離れたときのままで、同じ文が同じ高さに見える（はじめの節の本文がたたまれると、読んでいた文が上へ消える）
      for (const how of ['戻る', '読み込み直し']) {
        await open('home');
        await page.evaluate(() => { window.location.hash = 'about/about-rules'; });
        await focusOn('#about-rules');
        await still();
        await page.evaluate(() => { window.location.hash = 'about/about-limits'; });
        await focusOn('#about-limits');
        await still();
        await page.evaluate(() => {
          document.querySelectorAll('#about-rules .about-fd > summary')[1].click();
          document.querySelector('#about-credits .credit-docs > summary').click();
        });
        await still();
        await placeAt('#about-limits', 0);
        await page.evaluate(() => window.scrollBy({ top: 120, behavior: 'instant' }));
        await still();
        await page.waitForTimeout(600);
        const seen = () => page.evaluate(() => ({
          open: [...document.querySelectorAll('#v-about details')].flatMap((d, i) => (d.open ? [i] : [])),
          tops: ['about-rules', 'about-limits', 'about-privacy'].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top)),
          y: Math.round(scrollY)
        }));
        const was = await seen();
        if (how === '戻る') {
          await page.evaluate(() => { window.location.hash = 'updates'; });
          await page.waitForSelector('#v-updates h1');
          await still();
          await page.goBack();
        } else await page.reload();
        await page.waitForSelector('#v-about h1');
        await fontsSettled(page);
        await still();
        await page.waitForTimeout(600);
        const now = await seen();
        const folds = await page.evaluate(() => document.querySelectorAll('#about-rules .about-fd, #about-limits .about-fd').length);
        check(
          where,
          `「このサイトについて」の中で節から節へ移り、本文を1つたたみ、1つ開いてから${how === '戻る' ? '離れて「戻る」' : '読み込み直し'}：開いている本文は、離れたときのまま`,
          was.open.length >= folds - 1 && folds > 4 && JSON.stringify(now.open) === JSON.stringify(was.open),
          { was: was.open, now: now.open, folds }
        );
        check(where, `同じく${how}：同じ文が、同じ高さに見える`, was.y > 0 && now.tops.every((t, i) => Math.abs(t - was.tops[i]) <= 2), { was, now });
      }

      // 8. 「このサイトについて」を読んでいて、続けて3回読み込み直す：離れたときの位置のまま（書体が届いて高さが変わるたびに、
      //    ブラウザーが 1px 単位で直した位置を覚え直すと、読み込み直すたびにずれが積もる）
      for (const by of [0, 503]) {
        await open('home');
        await page.evaluate(() => { window.location.hash = 'about/about-rules'; });
        await focusOn('#about-rules');
        await still();
        if (by) await page.evaluate(d => window.scrollBy({ top: d, behavior: 'instant' }), by);
        await still();
        await page.waitForTimeout(600);
        const ys = [];
        for (let i = 0; i < 4; i++) {
          if (i) {
            await page.reload();
            await page.waitForSelector('#v-about h1');
            await fontsSettled(page);
            await still();
            await page.waitForTimeout(600);
          }
          ys.push(await page.evaluate(() => Math.round(scrollY)));
        }
        check(where, `「このサイトについて」の節（about-rules${by ? `。${by}px 読み進めた` : ''}）で、続けて3回読み込み直す：離れたときの位置のまま（ずれが積もらない）`, ys[0] > 0 && ys.every(y => Math.abs(y - ys[0]) <= 1), { ys });
      }

      check(where, 'コンソールにエラーがない（場所とフォーカス）', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  /* ---------- 「このサイトについて」の「出典と利用の条件」：見えている文は、項目ごとに合わせて3行まで（320・390px）。長い文は、たたんでおく ---------- */
  for (const [width, height, scheme] of [[320, 640, 'light'], [390, 844, 'dark']]) {
    const where = `出典と利用の条件 ${width}/${scheme}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 1, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    await page.goto(BASE + '#about');
    await page.waitForSelector('#about-credits dl > div');
    await fontsSettled(page);
    // 文の行数：文字を、いちばん近い、行の中に置かれていない入れ物（段落・欄・見出し）ごとにまとめ、文字の四角の高さが重ならないものを数える
    const texts = await page.evaluate(() => {
      const sec = document.getElementById('about-credits');
      const walk = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
      const groups = new Map();
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.data.trim()) continue;
        const fold = n.parentElement.closest('details:not([open])');
        if (fold && !(fold.querySelector(':scope > summary') || sec).contains(n)) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const rects = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1);
        if (!rects.length) continue;
        let box = n.parentElement;
        while (box !== sec && /^inline/.test(getComputedStyle(box).display)) box = box.parentElement;
        // 項目（見出しと中身の1組）の中の、リンクとボタンと見出しのほかの文
        const item = n.parentElement.closest('a, summary, dt') ? null : n.parentElement.closest('dl > div');
        const g = groups.get(box) || { text: '', rects: [], item: null };
        g.item = g.item || item;
        g.text += n.data;
        g.rects.push(...rects);
        groups.set(box, g);
      }
      const items = [...sec.querySelectorAll('dl > div')];
      return [...groups.values()].map(g => {
        let lines = 0;
        let end = -Infinity;
        for (const r of g.rects.sort((a, b) => a.top - b.top)) {
          if (r.top >= end - r.height / 2) lines++;
          end = Math.max(end, r.bottom);
        }
        return { lines, item: items.indexOf(g.item), text: g.text.trim().slice(0, 60) };
      });
    });
    const perItem = [...new Set(texts.map(t => t.item))].filter(i => i >= 0).map(i => ({ lines: texts.filter(t => t.item === i).reduce((n, t) => n + t.lines, 0), text: texts.filter(t => t.item === i).map(t => t.text).join(' / ') }));
    check(where, 'このサイトについて：「出典と利用の条件」の、見えている文は、どれも3行まで（1つの項目の中の文は、合わせて）', perItem.length >= 5 && texts.every(t => t.lines <= 3) && perItem.every(t => t.lines <= 3), { long: [...texts, ...perItem].filter(t => t.lines > 3), n: texts.length, items: perItem.map(t => t.lines) });
    await context.close();
  }

  await browser.close();
  F.report();
  cases.report();

  console.log('\n---- まとめ ----');
  for (const s of summary) {
    console.log(`${s.where}: コンソールのエラー・警告 ${s.errors} 件 ／ 止めた外へのリクエスト ${s.blockedExternal.join(', ') || 'なし'}`);
  }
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

// 確かめのあいだに日本時間の日付が変わって失敗したときだけ、はじめからやり直す（scripts/day-guard.cjs）
const day = dayGuard(__filename);
run()
  .then(() => {
    if (day.crossed(failures.length)) process.exitCode = day.rerun();
  })
  .catch(e => {
    console.error(e);
    process.exit(day.crossed(1) ? day.rerun() : 1);
  });

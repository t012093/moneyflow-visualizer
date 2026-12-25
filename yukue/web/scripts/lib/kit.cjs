/*
 * 画面の確かめ（scripts/browser-check.cjs と scripts/checks/）が、どの部分でも使うもの：
 *   ・確かめの場所（YUKUE_URL）・画面の名前・大きさと色
 *   ・確かめを数える check と、見られなかった確かめを言う skip（どの部分の確かめかは、inPart が覚える）
 *   ・読み上げの欄の見張り、政策の動きの絞り込みの欄、日付・金額・補助金の数え方など、2つより多い部分で使う決まり
 * 1つの部分だけで使うものは、その部分のファイル（scripts/checks/<部分>.cjs）に置く。
 */
const fs = require('fs');
/** 日付の書き方の決まり（docs/dates.md）を、このスクリプトの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const { foldText, holdsTerm, searchText } = require('../../../shared/words.ts');
const { SITE_NAME, SITE_TAG, SITE_TITLE: SITE } = require('./site.cjs');

const BASE = process.env.YUKUE_URL || 'http://127.0.0.1:4173/';
const SHOTS = process.env.YUKUE_SHOTS || '';
/**
 * 確かめの1件ずつを書き出すファイル（YUKUE_LABELS。無ければ書かない）。1行に1件：場所・確かめの名前・結果（ok・NG・見ない）・部分を、
 * タブで区切る。直す前と後で、同じ確かめをしているかをくらべるとき（sort して diff）に使う
 */
const LABELS = process.env.YUKUE_LABELS || '';
if (LABELS) fs.writeFileSync(LABELS, '');
const VIEWS = ['home', 'flow', 'projects', 'search', 'updates', 'find', 'watch', 'me', 'apply', 'connect', 'about'];
/** ページの題（lib/nav.ts の docTitle と同じ形）。SITE は、サイトの名前と札（shared/site.ts から：site.cjs） */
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

/** 数えた確かめと失敗。parts は、部分の名前 → { checks, failed, ms } */
const tally = { checks: 0, parts: new Map() };
const failures = [];
/** いま確かめている部分（inPart の外は「共通」：書体がそろっていたか、など） */
let part = '共通';
const partTally = name => {
  if (!tally.parts.has(name)) tally.parts.set(name, { checks: 0, failed: 0, ms: 0 });
  return tally.parts.get(name);
};
const writeLabel = (...cells) => LABELS && fs.appendFileSync(LABELS, cells.map(c => String(c).replace(/[\t\n]/g, ' ')).join('\t') + '\n');
function check(where, label, ok, detail) {
  tally.checks++;
  partTally(part).checks++;
  writeLabel(where, label, ok ? 'ok' : 'NG', part);
  if (!ok) {
    partTally(part).failed++;
    failures.push(`${part}　[${where}] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`);
    console.log(`  NG  ${label}`, detail !== undefined ? detail : '');
  }
}

/**
 * データが足りずに見られなかった確かめ（たとえば、データの日に締切の先にあるものが1件もない）。黙って飛ばさず、その場で言い、
 * まとめにも並べる（失敗には数えない。見られた確かめの数が減ったことが、出力から分かるように）
 */
const skipped = [];
function skip(where, label, why) {
  writeLabel(where, label, '見ない', part);
  skipped.push(`${part}　[${where}] ${label}（${why}）`);
  console.log(`  見ない  ${label}（${why}）`);
}

/** 部分 name として fn を行う（あいだの check・skip を、その部分に数える）。かかった時間も足す */
async function inPart(name, fn) {
  const before = part;
  const t0 = Date.now();
  part = name;
  try {
    return await fn();
  } finally {
    partTally(name).ms += Date.now() - t0;
    part = before;
  }
}

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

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
 * 新しく申し込む公募（新しい申請を受け付けていない窓口の印 procedure が無い）で、締切を過ぎていないもの（受付前のものも入る）。
 * 確かめの「いま」は、その日に閉まるどの補助金の、締切の時刻よりも前（lib/pin.cjs）なので、日付だけで見る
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
 * 止まった印（stop：国会の審議状況のことば「本院議了」）があれば、それ。印の無い前のファイルの国会の議案の案件（origin が bill）では、
 * いちばん新しい出来事の文の中のことば。人が定義した案件の出来事の文には、集めた発表の題も入るので、そこからは読まない（画面の lib/updates.ts の matterStop と同じ）
 */
const stopOf = m => {
  const byNewest = m.events.map((e, idx) => ({ e, idx })).sort((a, b) => (a.e.date < b.e.date ? 1 : a.e.date > b.e.date ? -1 : b.idx - a.idx));
  const label = (m.stop || '').trim();
  if (label) {
    const hit = byNewest.find(({ e }) => STOPPED.test(e.text || ''));
    return { label, idx: hit ? hit.idx : null };
  }
  if (m.origin !== 'bill') return null;
  const top = byNewest[0];
  const hit = top ? STOPPED.exec(top.e.text || '') : null;
  return hit ? { label: hit[0], idx: top.idx } : null;
};
/** 画面と同じ決まり：動いている（最後の段階の前で、審議が止まっていない）案件か */
const isMovingMatter = m => m.cur < m.steps.length - 1 && !stopOf(m);

const daysUntil = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);

const jst = iso => {
  const d = new Date(Date.parse(iso) + 9 * 3600 * 1000);
  const ymd = d.toISOString().slice(0, 10);
  return { ymd, date: ymd.replace(/-/g, '.'), dow: '日月火水木金土'[d.getUTCDay()], time: d.toISOString().slice(11, 16) };
};
const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
/** 収集の記録にある、行政事業レビューの取り込んだ数（held。無い古い記録は、取れた数を事業の数に） */
const heldOf = datasets => {
  const rs = datasets && datasets.sources.find(s => s.id === 'rs');
  if (!rs) return null;
  if (rs.held) return { projects: rs.held.projects ?? null, payees: rs.held.payees ?? null };
  return rs.ok ? { projects: rs.fetched, payees: null } : null;
};
/**
 * 収集の記録ごとの「いつまでに集めたか」の書き方（ホームの「出どころ」と「このサイトについて」の直近の収集。lib/about.ts の groupAsOf と同じ決まり）。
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
/** 書体がそろうのを待つ関数を入れる（browser-check.cjs が、準備のあとで1回だけ呼ぶ） */
const useFaces = settle => {
  settleFaces = settle;
};
async function fontsSettled(page) {
  await settleFaces(page);
}
/** 「このサイトについて」とホームで、見せる文に出さないことば（ふつうのことばがあるもの）と、ファイルの名前・応答の番号 */
const JARGON = /RSS|ＲＳＳ|API|CSV|IPアドレス|HTTP|\.json|応答が \d{3}/;

/** 画面の data/ のファイルを読む */
async function getJson(file) {
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

/** 画面のことばの欄と同じ当て方（shared/words.ts：全角と半角・カタカナとひらがななどをそろえ、ほかの書き方も見る）で、文 text に、ことば word があるか */
const holds = (text, word) => holdsTerm(searchText(text), foldText(word));

/** 制度の受付と、先に済ませる手順の期限（cutoffs）の決まり。today は確かめの「きょう」 */
const progRules = today => {
  const isOverP = p => p.status === 'closed' || (!!p.deadline && p.deadline < today);
  const cutsOf = p => (isOverP(p) ? [] : (p.cutoffs || []).map(c => c.date).sort());
  const isCutPastP = p => cutsOf(p).some(d => d < today);
  const actByP = p => cutsOf(p).find(d => d >= today) || p.deadline;
  const dueRank = p => (isOverP(p) ? 3 : isCutPastP(p) ? 2 : p.deadline ? 0 : 1);
  return { isOverP, cutsOf, isCutPastP, actByP, dueRank };
};

module.exports = {
  BASE, SHOTS, VIEWS, SITE, SITE_NAME, SITE_TAG, VIEW_TITLES, SIZES, SCHEMES, HOUR_MS, DAY_MS, JARGON,
  check, skip, inPart, tally, failures, skipped,
  LIVE, spyLive, liveLog, settleSay, upOpen, upFill,
  listedGrants, pickByTheme, STOPPED, stopOf, isMovingMatter, daysUntil, jst, todayJst, heldOf, groupAt, agoAt, holds, progRules,
  fontsSettled, useFaces, getJson
};

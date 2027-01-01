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
const { handDays } = require('./pin.cjs');

const BASE = process.env.YUKUE_URL || 'http://127.0.0.1:4173/';
const SHOTS = process.env.YUKUE_SHOTS || '';
/**
 * 確かめの1件ずつを書き出すファイル（YUKUE_LABELS。無ければ書かない）。1行に1件：場所・確かめの名前・結果（ok・NG・見ない）・部分を、
 * タブで区切る。直す前と後で、同じ確かめをしているかをくらべるとき（sort して diff）に使う
 */
const LABELS = process.env.YUKUE_LABELS || '';
if (LABELS) fs.writeFileSync(LABELS, '');
const VIEWS = ['home', 'flow', 'projects', 'search', 'updates', 'find', 'watch', 'me', 'apply', 'connect', 'about'];
/** ページの題（lib/nav.ts の docTitle と同じ形） */
const SITE = 'ゆくえ（仮称）';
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
 * 「政策の動き」には、2つのページがある（state/updatesPage.ts）。
 *   ふだんのページ … #updates と、行のある1件のアドレス（#updates/動き）。何が、いつから、いくらに変わるか（部分 changes が見る）
 *   動きの一覧 … UP_LIST（#updates/list）と、条件つきのアドレス（type=…&open=…）、ふだんのページに行の無い1件のアドレス（部分 updates が見る）
 * upAt は、一覧の中でその1件を開いたアドレス（どの動きも、いつも一覧に出る。all は、ふだん外す発表も並べるとき）。
 * listOnly は、1件だけのアドレスが、一覧の「この動き」に出る動きか：ふだんのページの行になりうるもの（中身を人が確かめて書いた動き・国会の法案・
 * 重要度60からの発表。lib/changes.ts）を除いた、残りの動き
 */
const UP_LIST = 'updates/list';
const upAt = (id, all = false) => 'updates/' + new URLSearchParams({ ...(all ? { all: '1' } : {}), open: id }).toString();
const listOnly = (data, u) =>
  !(u.changes && u.changes.length) && (u.importance || 0) < 60 && !/^gian:/.test(u.id) && !((data.matters && data.matters.items) || []).some(m => /^gian:/.test(m.id) && (m.updateIds || []).includes(u.id));
/** そのアドレス（# は付けない）の画面が出るのを待つための、要素のえらび方。「政策の動き」の2つのページは、画面の名前が同じなので、一覧は並びまで待つ */
const viewSel = hash => `section.view[data-view="${hash.split('/')[0]}"]${hash === UP_LIST ? ' .feed' : ''}`;

/**
 * 動きの一覧の絞り込みの欄（種類・分野の札、ことばの欄、「定例の発表も出す」）は、絞り込みのボタン #upF で開く（components/updates/ListPage.tsx）。
 * 閉じていれば開く（開いたかどうかは、その画面にいるあいだ覚えている。読み直す・ほかの画面から来ると、閉じた形から）
 */
async function upOpen(page) {
  const b = page.locator('#upF');
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
}
/** 動きの一覧の、ことばの欄に入れる（絞り込みの欄を開いてから） */
async function upFill(page, text) {
  await upOpen(page);
  await page.fill('#upQ', text);
}

/**
 * 「受付中の補助金」として並べ、数えるもの（画面の lib/jgrants.ts の isListedGrant、AIのサーバーの jgrantIsCall・jgrantNotClosed と同じ）：
 * 新しく申し込む公募（採択のあとの手続き・練習用の窓口の印 procedure が無い）で、締切を過ぎていないもの（受付前のものも入る）
 */
const listedGrants = (data, today) => data.jgrants.items.filter(g => !g.procedure && (!g.end || g.end >= today));

/** 画面と同じ決まり：その分野の、直近14日で重要度の高い動き（同じなら新しい順）。足りなければ前のものと、成立しなかった法案を足す */
function pickByTheme(items, theme, count, today, days = 14) {
  const pool = items.filter(u => !u.noise && u.theme === theme);
  const byWeight = (a, b) => b.importance - a.importance || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const age = u => Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(u.date + 'T00:00:00Z')) / 86400000);
  const fresh = u => age(u) <= days && !STOPPED.test((u.stage && u.stage.label) || '');
  const recent = pool.filter(fresh).sort(byWeight);
  if (recent.length >= count) return recent.slice(0, count);
  return [...recent, ...pool.filter(u => !fresh(u)).sort(byWeight)].slice(0, count);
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
/**
 * 国会の記録だけのことばを、画面で言うふだんのことばに（shared/dietWords.ts と同じ決まりを、こちらで別に書いたもの：ことばごとの表）。
 * plainWord は段階のことば・いまの状況（「未了」→「成立せず」）、plainSaid は出来事（「参議院で議決不要」→「参議院で、採決しないことに」）、
 * saidDone は出来事を文にしたもの（「参議院で否決されました」「参議院で、採決しないことになりました」）
 */
const PLAIN_WORD = new Map([
  ...['未了', '審議未了', '衆議院で審議未了', '参議院で審議未了', '本院議了', '衆議院議了', '参議院議了', '議決不要'].map(w => [w, '成立せず']),
  ['閉会中審査', '継続審議'],
  ['衆議院で閉会中審査', '衆議院で継続審議'],
  ['参議院で閉会中審査', '参議院で継続審議'],
  ['衆議院で議決不要', '衆議院で採決せず'],
  ['参議院で議決不要', '参議院で採決せず']
]);
const PLAIN_SAID = new Map(
  ['衆議院', '参議院'].flatMap(h => [
    [`${h}で議決不要`, `${h}で、採決しないことに`],
    [`${h}で審議未了`, `${h}で、話し合いが終わらないままに`],
    [`${h}で閉会中審査`, `${h}で、継続審議に`]
  ])
);
const plainWord = w => PLAIN_WORD.get(w) || w;
const plainSaid = t => PLAIN_SAID.get(t) || t;
const saidDone = t => (PLAIN_SAID.has(t) ? `${PLAIN_SAID.get(t)}なりました` : `${t}${/(?:提出|付託|可決|否決|修正|議決|公布)$/.test(t) ? 'されました' : 'となりました'}`);
/** 画面に出さない、国会の記録だけのことば（人が書いた説明の「採決しないこと（議決不要）」は、ことばの説明なのでよい） */
const DIET_WORDS = /(?:未了|本院議了|衆議院議了|参議院議了|(?<!採決しないこと（)議決不要|閉会中審査)/;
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
 * 収集の記録ごとの「最後に取れた日時」の書き方（ホームの「出どころ」と「このサイトについて」の直近の収集。lib/dates.ts の collectedText と同じ）。
 * 取れた情報源は確認した日時、取れなかった情報源は最後に取れた日時の、いちばん新しいもの。「12月3日 5:33（きょう）」
 */
const groupAt = (sources, today) => {
  let best = null;
  let bestMs = -Infinity;
  for (const s of sources) {
    const v = s.ok ? s.checkedAt || s.lastOk : s.lastOk;
    const ms = v ? Date.parse(v) : NaN;
    if (ms > bestMs) {
      best = v;
      bestMs = ms;
    }
  }
  return best ? agoAt(best, today) : null;
};
/** 集めた日時の書き方（lib/dates.ts の collectedText と同じ決まり。docs/dates.md）。「12月3日（木）5:33（きょう）」 */
const agoAt = (iso, today) => forms.collectedText(iso, today);
/**
 * 集めた日が、画面の日より1週間より前なら、その日の書き方と、何日前か（lib/stale.ts の staleOf と同じ決まり）。新しければ null。
 * 人が法律と法案だけを書き足した日は、案件の記録が動きの一覧より新しいので、「きょう」（いちばん新しい記録の日）から見ると一覧が古いことがある
 */
const staleAt = (iso, today) => {
  const { ymd } = jst(iso);
  const age = daysUntil(ymd, today);
  return age > 7 ? { day: forms.dayText(ymd, today), age } : null;
};
/**
 * いちばん新しい情報を集めた日時（lib/watch.ts の checkedAt と同じ決まり）：動き・補助金と、それよりあとの日に入った分（法律と法案の記録と、人が資料で確かめて
 * 書いた動き。人の記録は日だけが分かるので、その日のはじめ：「2027-01-02T00:00:00+09:00」）。
 * 案件の記録（matters.json）が、動きと同じ日のものなら数えない（同じ回の収集の、少しあとの時刻なので）
 */
const newestAt = data => {
  const from = jst(data.updates.generatedAt).ymd;
  const m = data.matters && data.matters.generatedAt;
  const day = Math.max(...handDays(data.updates));
  const hand = Number.isFinite(day) ? jst(new Date(day).toISOString()).ymd : '';
  return [data.updates.generatedAt, data.jgrants && data.jgrants.generatedAt, m && jst(m).ymd > from ? m : '', hand > from ? `${hand}T00:00:00+09:00` : '']
    .filter(Boolean)
    .sort((a, b) => Date.parse(a) - Date.parse(b))
    .pop();
};
/**
 * 動きを集めた日よりあとの分として入っているもの（yukue/shared/recorded.ts の laterRecords と同じ決まりを、こちらで別に書いたもの）：
 * 国会の法律と法案（案件の記録を読んだ日）と、人が書いた動き（動きの日付と、変わることを確かめた日）。いつまでの分かと、何が入っているか。無ければ null
 */
const laterOf = data => {
  const from = jst(data.updates.generatedAt).ymd;
  const bills = ((data.matters && data.matters.items) || []).filter(m => m.origin === 'bill');
  const billIds = new Set(bills.flatMap(m => [m.id, ...m.updateIds]));
  const billDay = bills.length ? jst(data.matters.generatedAt).ymd : '';
  const newer = data.updates.items
    .filter(u => u.sourceId === 'curated' || u.sourceId === 'shugiin')
    .map(u => {
      const bill = billIds.has(u.id);
      const own = u.sourceId === 'curated' ? [u.date, ...(u.changes || []).map(c => c.checked)] : [];
      return { bill, type: u.type, day: [...own, bill ? billDay : ''].sort().pop() };
    })
    .filter(x => x.day > from);
  if (!newer.length) return null;
  const rest = new Set(newer.filter(x => !x.bill).map(x => x.type));
  const known = [['law', '法律'], ['budget', '予算'], ['tax', '税'], ['system', '制度'], ['grant', '補助金']];
  const words = [...known.filter(([t]) => rest.has(t)).map(([, w]) => w), ...([...rest].some(t => !known.some(([k]) => k === t)) ? ['発表'] : [])];
  const law = newer.some(x => x.bill) ? '法律・法案' : '';
  return { ymd: newer.map(x => x.day).sort().pop(), what: words.length ? [law, `${words.join('・')}のおもな動き`].filter(Boolean).join('と、') : `${law}の動き` };
};
/**
 * 載せている情報が古いときに、帯が言う文（components/StaleLine.tsx と同じ決まり）。電話の幅（narrow）では短い形。古くなければ null。
 * page は画面の名前（checks/shared/pages.cjs の pagesOf）：「政策の動き」（ふだんのページ）は、法律と法案の記録がいつまでのものか。
 * 制度をさがす（どの表示でも）は、電話の幅では、はじめの文だけ
 */
const staleLineOf = (data, today, narrow, page = '') => {
  const bills = page === '政策の動き' && data.matters && staleAt(data.matters.generatedAt, today);
  if (bills && narrow) return `${bills.day}までの記録です。`;
  if (bills && jst(data.matters.generatedAt).ymd !== jst(data.updates.generatedAt).ymd) return `法律と法案の記録は、${bills.day}までのものです（${bills.age}日前）。そのあとの動きは、入っていません。`;
  const old = staleAt(data.updates.generatedAt, today);
  if (!old) return null;
  const later = laterOf(data);
  if (narrow && /^(?:制度をさがす|すべての制度|受付中の補助金)/.test(page)) return `${old.day}までの情報です。`;
  if (narrow) return `${old.day}までの情報です。そのあとの分は、${later ? 'おもな動きだけです' : '入っていません'}。`;
  const rest = later ? `そのあとの分は、${later.what}だけが入っています（${forms.dayText(later.ymd, today)}まで）。` : 'そのあとの動きや補助金は、入っていません。';
  return `載せている情報は、${old.day}までのものです（${old.age}日前）。${rest}`;
};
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
/** ページの高さと位置が落ち着くまで待つ（列の幅で形を決める図は、幅が変わってから数こま遅れて描き直す） */
const rested = page =>
  page.evaluate(
    () =>
      new Promise(done => {
        let last = '';
        let n = 0;
        const tick = () => {
          const now = `${scrollY}/${document.documentElement.scrollHeight}`;
          n = now === last ? n + 1 : 0;
          last = now;
          if (n >= 10) done();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })
  );
/** 「このサイトについて」とホームで、見せる文に出さないことば（ふつうのことばがあるもの）と、ファイルの名前・応答の番号 */
const JARGON = /RSS|ＲＳＳ|API|CSV|IPアドレス|HTTP|\.json|応答が \d{3}/;

/** 画面の data/ のファイルを読む */
async function getJson(file) {
  const res = await fetch(BASE + 'data/' + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

/** 画面のことばの欄と同じ読み方：全角・半角と、大文字・小文字を区別しない */
const norm = s => s.normalize('NFKC').toLowerCase();

/** 制度の受付と、先に済ませる手順の期限（cutoffs）の決まり。today は確かめの「きょう」 */
const progRules = today => {
  const isOverP = p => p.status === 'closed' || (!!p.deadline && p.deadline < today);
  const cutsOf = p => (isOverP(p) ? [] : (p.cutoffs || []).map(c => c.date).sort());
  const isCutPastP = p => cutsOf(p).some(d => d < today);
  const actByP = p => cutsOf(p).find(d => d >= today) || p.deadline;
  const dueRank = p => (isOverP(p) ? 3 : isCutPastP(p) ? 2 : p.deadline ? 0 : 1);
  return { isOverP, cutsOf, isCutPastP, actByP, dueRank };
};

/** 金額の書き方（lib/yen.ts の fmtYen と同じ決まりを、こちらで別に書いたもの）：1兆円から兆（10兆円まで小数2桁、から1桁）、1億円から億（100億円まで小数1桁）、1万円から万 */
const yenText = yen => {
  const at = (v, digits) => (Math.round(v * 10 ** digits) / 10 ** digits).toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (Math.round(yen / 1e8) >= 1e4) return `${at(yen / 1e12, yen >= 9.995e12 ? 1 : 2)}兆円`;
  if (Math.round(yen / 1e4) >= 1e4) return `${at(yen / 1e8, yen >= 99.95e8 ? 0 : 1)}億円`;
  return yen >= 9999.5 ? `${at(yen / 1e4, 0)}万円` : `${at(yen, 0)}円`;
};

module.exports = {
  BASE, SHOTS, VIEWS, SITE, VIEW_TITLES, SIZES, SCHEMES, HOUR_MS, DAY_MS, JARGON,
  check, skip, inPart, tally, failures, skipped,
  LIVE, spyLive, liveLog, settleSay, UP_LIST, upAt, listOnly, viewSel, upOpen, upFill,
  listedGrants, pickByTheme, STOPPED, stopOf, plainWord, plainSaid, saidDone, DIET_WORDS, isMovingMatter, daysUntil, jst, todayJst, heldOf, groupAt, agoAt, staleAt, newestAt, laterOf, staleLineOf, norm, progRules,
  fontsSettled, rested, useFaces, getJson, yenText
};

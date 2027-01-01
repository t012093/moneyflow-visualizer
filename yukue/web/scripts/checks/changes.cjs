/*
 * 部分「changes」：「政策の動き」のふだんのページ（#updates と、行のある1件のアドレス）。何が、いつから、いくらから、いくらに変わるか。
 * 全部の動きをさがす「動きの一覧」（#updates/list）は、部分「updates」が見る。
 *
 * 画面に出るはずのことは、画面のプログラム（lib/changes.ts）からではなく、データから、ここで別に組み立てる（wantOf）。
 * 見ている約束：
 *   ・国会の法案は、いちばん新しい国会の分が、1本も抜けず、1回ずつ、いまの段階に合う節に出る（成立した／政府の案／決まっていない）
 *   ・名前・だれに・いつから・いくらから・いくらに・開いた中の文は、データのとおり。案には「あと何日」「始まっています」を言わない
 *   ・どこでも同じ数：上のメニュー、節の見出し、「これから始まる、ほかの◯件を見る」などを全部開いたときの行
 *   ・決まったことは、「これから始まること」と「もう始まったこと」に分かれ、どの行も、データの日のとおりの側にある。はじめから出ているのは、広くかかわるもの
 *   ・同じ名前の行が無い（名前が重なるものは、国会に出た日か、議案の番号で見分けられる）
 *   ・日が変わったら、読み直さなくても「きょうから」になり、いちばん上の答えは、次に始まるものに変わる
 *   ・題に無いことば（「EVの重量税」「二重国籍」）でも、「さがす」と「動きの一覧」の絞り込みから、その行へ行ける
 */
const fs = require('fs');
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { BASE, SHOTS, DAY_MS, DIET_WORDS, check, skip, stopOf, daysUntil, jst, newestAt, fontsSettled } = require('../lib/kit.cjs');
const { STEP, COL, under, widths, PHONES } = require('../lib/steps.cjs');
const { isLaw, sessionOf } = require('./shared/bills.cjs');
const { measure, headOrder } = require('./shared/measure.cjs');

/** 見る大きさと色 */
const FRAMES = [
  [1440, 900, 'light'],
  [390, 844, 'dark']
];
/** 節の並び（id と、見出し） */
const SECTIONS = [['chg-done', '決まったこと'], ['chg-gov', '政府の案'], ['chg-yet', '決まっていないこと'], ['chg-say', '意見を出せること'], ['chg-day', 'そのほかの発表']];
/** 空白と改行、読み上げのための見えない空白を抜いた文字 */
const flat = s => (s || '').replace(/[\s\u200b]+/g, '');

/* ---------- データから：出るはずのこと ---------- */

/**
 * 「いつから」の列の字（docs/dates.md。上から：年・大きな字・その下・きょうから見て）を、データの start から。空白は抜いた形。
 * decided は、決まったこと（成立した法律）か。案には、きょうから見たことばを言わない。brief は、短い行か（きょうから見たことばは、2週間以内のものだけ）
 */
function startWant(c, today, decided, brief = false) {
  const s = c.start;
  if (!s) return '';
  if (brief) {
    const at = aheadOf(c, today) || (s.on === today ? today : null);
    return startWant(c, today, decided && !!at && !s.month && s.fy === undefined && !s.by && daysUntil(today, at) <= 14);
  }
  const dow = d => `（${forms.dowOf(d)}）`;
  const md = d => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`;
  const over = s.until && today > s.until;
  const say = t => (decided ? t : '');
  const count = (d, tail) => {
    const n = daysUntil(today, d);
    return n === 0 ? `きょう${tail}` : n === 1 ? `あした${tail}` : n > 99 ? '' : `あと${n}日`;
  };
  if (s.on) {
    const once = c.label === '決まった日' || !!s.and;
    const head = `${s.on.slice(0, 4)}年${md(s.on)}${dow(s.on)}`;
    if (once) {
      const second = s.and ? `と${s.and.slice(5, 7) === s.on.slice(5, 7) ? `${Number(s.and.slice(8, 10))}日` : md(s.and)}${dow(s.and)}` : '';
      const to = today <= s.on ? s.on : s.and && today <= s.and ? s.and : null;
      const left = to ? count(to, 'です') : '終わりました';
      return head + second + say(left && to && to !== s.on ? `${Number(to.slice(8, 10))}日は、${left}` : left);
    }
    return `${head}から${say(over ? '終わりました' : today >= s.on ? (today === s.on ? 'きょうから' : '始まっています') : count(s.on, 'から'))}`;
  }
  if (s.month) return `${s.month.slice(0, 4)}年${Number(s.month.slice(5))}月から${s.note || ''}${say(over ? '終わりました' : today.slice(0, 7) > s.month ? '始まっています' : '')}`;
  if (s.fy !== undefined) {
    const began = today >= `${s.fy}-04-01`;
    return `${s.fy}年度${s.note || (over ? '' : began && s.until ? `${Number(s.until.slice(5, 7))}月まで` : 'から')}${say(over ? '終わりました' : '')}`;
  }
  if (s.by) return today <= s.by ? `${s.by.slice(0, 4)}年${Number(s.by.slice(5, 7))}月までに始まります` : `${s.by.slice(0, 4)}年${Number(s.by.slice(5, 7))}月までに${say(over ? '終わりました' : '始まっています')}`;
  return `始まる日は${s.none}${s.note || ''}`;
}
/** これから始まる日（並べるときの日）。もう始まったもの・日の分からないものは null */
const aheadOf = (c, today) => {
  const s = c.start || {};
  const at = s.on ? (s.on > today || ((c.label === '決まった日' || s.and) && (s.and || s.on) >= today) ? (s.on >= today ? s.on : s.and) : null) : s.month ? `${s.month}-01` : s.fy !== undefined ? `${s.fy}-04-01` : s.by || null;
  return at && (at > today || (at === today && (c.label === '決まった日' || !!s.and || !!s.by))) ? at : null;
};

/** 前の国会の法律を、始まってからも載せておく日数（docs/derive.md） */
const BEGUN_DAYS = 366;
/** 始まった日（月・年度だけ決まっているものは、そのはじめの日。「◯月までに」は、その日）。日の無いものは '' */
const beganAt = c => {
  const s = c.start || {};
  return s.on || (s.month ? `${s.month}-01` : s.fy !== undefined ? `${s.fy}-04-01` : s.by || '');
};
/** もう始まったか（終わったものも）。年度だけ決まっているものは、その年度のうちは、もう始まったかが分からない */
function begunOf(c, today) {
  const s = (c && c.start) || {};
  if (s.until && s.until < today) return true;
  if (s.fy !== undefined) return today >= `${s.fy + 1}-04-01`;
  return !!beganAt(c || {}) && !aheadOf(c, today);
}
/** 前の国会の法律の、まだ載っているはずの中身：これから始まる・始まる日が決まっていない・始まって1年まで。その日だけのこと（投票日）は、済んだら載らない */
function stillOn(c, today) {
  const s = c.start;
  if (!s || (s.until && s.until < today)) return false;
  if (!begunOf(c, today)) return true;
  return !(c.label === '決まった日' || s.and) && daysUntil(beganAt(c), today) <= BEGUN_DAYS;
}
/** 短い行の、何が変わるか（1つの文）：「8%から1%に」「「…を払う」を「…を、別に払う」に」。まとまりの中の1行だけのものは、変わったあとだけ */
function sayWant(c) {
  if (c.group) return c.to;
  if (!c.from) return c.to + ({ 上乗せ: 'を上乗せ', 追加: 'を追加', これから: 'に', 国に求める: 'ことを、国に求める' }[c.label] || '');
  const words = x => /[うくぐすつぬぶむるいただ]$/.test(x);
  return /(?:から|まで)$|、/.test(c.from) || /、/.test(c.to) || words(c.from) || words(c.to) ? `「${c.from}」を「${c.to}」に` : `${c.from}から${/日$/.test(c.from) ? '、' : ''}${c.to}に`;
}
/** 議案の番号：「第221回国会・衆議院1号」 */
const billNo = id => id.replace(/^gian:([a-z]+)-(\d+)-(\d+)$/, (_, house, no, n) => `第${no}回国会・${{ kaku: '内閣', shu: '衆議院', san: '参議院' }[house]}${n}号`);

/**
 * 画面に出るはずのもの：行の名前（画面の id「up-…」の … のところ）ごとに、節（sec）と、データの中身と、名前（name。同じ名前のものが
 * あれば、見分けることばまで）。all は、いちばん新しい国会の法案の案件（1本ずつ）。first は、いちばん上の答えになる行
 */
function wantOf(data, today) {
  const byId = new Map(data.updates.items.map(u => [u.id, u]));
  const matters = data.matters || {};
  const bills = (matters.items || []).filter(m => m.origin === 'bill');
  const noOf = m => sessionOf(m, matters.sessions || []);
  const isStop = m => !isLaw(m) && !!stopOf(m);
  const newest = list => Math.max(0, ...list.map(noOf));
  // いちばん新しい国会：法案の・法律のできた・成立しなかった案のある
  const [last, lawNo, stopNo] = [newest(bills), newest(bills.filter(isLaw)), newest(bills.filter(isStop))];
  const rows = new Map();
  const late = [];
  const add = (sec, u, m, c, i, more = {}) => rows.set(i ? `${u.id}~${i + 1}` : u ? u.id : m.id, { sec, u, m, c, decided: sec === 'chg-done', ...more });
  const all = [];
  for (const m of bills) {
    const ups = [m.id, ...m.updateIds].map(id => byId.get(id)).filter(Boolean);
    const u = ups.find(x => x.changes && x.changes.length) || ups.find(x => x.sourceId === 'curated') || ups[0] || null;
    const law = isLaw(m);
    const stop = isStop(m);
    const cs = (u && u.changes) || [];
    // 前の国会の法律は、これから始まるものと、始まったばかりのものだけ。前の国会で止まった案は、出さない
    const kept = cs.map((c, i) => [c, i]).filter(([c]) => !law || noOf(m) === lawNo || stillOn(c, today));
    if (law ? noOf(m) !== lawNo && !kept.length : stop && noOf(m) !== stopNo) continue;
    const sec = law ? 'chg-done' : stop || !/^gian:kaku-/.test(m.id) ? 'chg-yet' : 'chg-gov';
    // 内閣の法律案も、始まる日が来たのに、記録がその前の日のままなら、もう決まったかどうかが分からない
    const due = sec === 'chg-gov' ? cs.map(c => aheadOf(c, '0000-00-00')).filter(Boolean).sort()[0] : null;
    if (due && due <= today && jst(matters.generatedAt).ymd < due) {
      late.push(u.id);
      continue;
    }
    if (noOf(m) === last) all.push({ m, u, sec, key: u ? u.id : m.id });
    // 1本の法律で変わることが2つあれば、行も2つ。止まった案は、1行だけ
    if (cs.length && !stop) kept.forEach(([c, i]) => add(sec, u, m, c, i, { line: !!c.group }));
    else add(sec, u, m, cs[0] || null, 0, { line: true, stop });
  }
  /**
   * 国会の議案の案件が無い案（予算・税制改正の大綱）。いちばん早い始まる日が来たのに、記録がその前の日のままの案は、出ない
   * （もう決まったかどうかが分からない）。期間の終わった案も、出ない。案件の無いもの（税制改正の大綱）は、その年度の終わりまで
   */
  const billUps = new Set(bills.flatMap(m => [m.id, ...m.updateIds]));
  for (const u of data.updates.items) {
    if (!u.changes || !u.changes.length || billUps.has(u.id)) continue;
    const first = u.changes.map(c => aheadOf(c, '0000-00-00')).filter(Boolean).sort()[0];
    const seen = [u.date, ...u.changes.map(c => c.checked)].filter(Boolean).sort().at(-1);
    const fy = d => Number(d.slice(0, 4)) - (d.slice(5) < '04-01' ? 1 : 0);
    const listed = (matters.items || []).some(m => m.updateIds.includes(u.id));
    if ((first && first <= today && seen < first) || (!listed && fy(u.date) < fy(today))) late.push(u.id);
    else u.changes.forEach((c, i) => !(c.start && c.start.until && c.start.until < today) && add('chg-gov', u, null, c, i));
  }
  // 1行だけの行の名前：同じ名前のものが2つ以上あれば、国会に出た日を添える。日が同じか、記録に無ければ、議案の番号を。1件ずつの行（line でないもの）は
  // 名前だけのまま。ただし、話し合い中の案どうしか、決まったこと・政府の案の行と同じ名前の、話し合い中の案には、同じように添える
  const plain = r => (r.c ? r.c.name : r.u ? r.u.title : r.m.title);
  const list = [...rows.values()];
  for (const r of list) {
    const same = list.filter(x => plain(x) === plain(r));
    const marked = x => x.line || (x.sec === 'chg-yet' && same.some(y => y !== x && !y.line));
    const days = same.filter(marked).map(x => ((x.m && x.m.events.find(e => e.text === '提出')) || {}).date || '');
    const byDay = days.every(Boolean) && new Set(days).size === days.length;
    r.name = !marked(r) || same.length < 2 ? plain(r) : `${plain(r)}（${byDay ? `${forms.dayText(r.m.events.find(e => e.text === '提出').date, today).replace(/（.）$/, '')}に出た案` : billNo(r.m.id)}）`;
  }
  // いちばん近い日に始まるもの。同じ日なら、広くかかわるもの
  const soon = ([, a], [, b]) => {
    const [x, y] = [aheadOf(a.c, today), aheadOf(b.c, today)];
    return x < y ? -1 : x > y ? 1 : b.u.importance - a.u.importance;
  };
  const lead = [...rows].filter(([, r]) => r.decided && !r.line && r.c && r.c.lead && aheadOf(r.c, today)).sort(soon)[0];
  return { rows, all, last, late, first: lead ? { key: lead[0], ...lead[1], at: aheadOf(lead[1].c, today) } : null };
}

/* ---------- 画面を開く・読む ---------- */

/**
 * 新しい文脈で、「政策の動き」を開く。files は、答えを差しかえるファイル（名前 → 中身）、matters は案件のファイル（matters.json）の届き方：
 * 'hold' は release() を呼ぶまで届かない、'missing' は 404、'broken' は読めない中身（release() のあとの読み直しから、ふつうに届く）
 */
async function openPage(R, where, [width, height, scheme], { hash = '#updates', files, matters, touch = false, at } = {}) {
  const context = await R.browser.newContext({ viewport: { width, height }, colorScheme: scheme, locale: 'ja-JP', reducedMotion: 'reduce', ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  let release = () => undefined;
  let free = false;
  const held = new Promise(r => (release = () => ((free = true), r())));
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    const file = files && Object.keys(files).find(f => url.includes(`/data/${f}`));
    if (file) return route.fulfill({ json: files[file] });
    if (matters && !free && url.includes('/data/matters.json')) {
      if (matters === 'missing') return route.fulfill({ status: 404, body: '' });
      if (matters === 'broken') return route.fulfill({ contentType: 'application/json', body: '{"items":[' });
      await held;
    }
    return route.continue().catch(() => undefined);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  if (at) await page.clock.install({ time: at });
  await page.goto(BASE + hash);
  await page.waitForSelector(hash.startsWith('#updates') ? '#v-updates .k-ans' : 'main h1');
  if (!matters) await page.waitForLoadState('networkidle');
  await fontsSettled(page);
  const done = async () => {
    // 案件のファイルを読めなくしたときは、ブラウザーがそのことをコンソールに出す
    check(where, 'コンソールにエラーや警告がない', errors.filter(e => !matters || !/404|Failed to load resource|matters\.json/.test(e)).length === 0, errors.slice(0, 5));
    release();
    await context.close();
  };
  return { context, page, release, done };
}

/** のこりを見るボタン（「これから始まる、ほかの◯件を見る」「決まらなかった◯本を見る」など）を、全部開く */
const openRests = page =>
  page.evaluate(async () => {
    for (const b of document.querySelectorAll('#v-updates .k-rest button[aria-expanded="false"]')) b.click();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
/** 行を、全部開く（「ほかの◯件」も） */
const openRows = async page => {
  await openRests(page);
  await page.evaluate(async () => {
    for (const b of document.querySelectorAll('#v-updates .chg-t[aria-expanded="false"]')) b.click();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
};

/** 決まったことの節の、どの法律を・どう並べているかの文：見出しの下（head）と、節の終わり（tail） */
const lawNotes = page =>
  page.evaluate(() => {
    const say = sel => [...document.querySelectorAll(`#chg-done ${sel}`)].map(e => e.textContent.replace(/[\s\u200b]+/g, '')).join('');
    const tail = document.querySelector('#chg-done .chg-tail');
    return { head: say('.k-side .k-note'), tail: say('.chg-tail'), last: !tail || !tail.nextElementSibling };
  });
/** その文で、言うはずのこと：1本の法律に行が2つ以上あれば、変わることごとに分けていること。いくつもの国会の法律が並べば、それより前の法律は載せていないこと */
function lawNoteWant(data, want) {
  const rows = [...want.rows.values()].filter(w => w.decided && w.m);
  const sessions = (data.matters || {}).sessions || [];
  return [
    rows.length > new Set(rows.map(w => w.m.id)).size && '1本の法律でも、変わることごとに分けています。',
    sessions.length > 0 && new Set(rows.map(w => sessionOf(w.m, sessions))).size > 1 && /前の(?:法律|国会でできた法律)は、載せていません。/
  ].filter(Boolean);
}
const saysAll = (text, list) => list.every(x => (typeof x === 'string' ? text.includes(x) : x.test(text)));

/** 画面のいま：帯の答え、上のメニュー、節ごとの見出し・数・行（開いた中の文も）。読み上げだけの字は、分けて返す */
const readPage = page =>
  page.evaluate(() => {
    const tight = s => (s || '').replace(/[\s\u200b]+/g, '');
    const seen = el => {
      if (!el) return null;
      const k = el.cloneNode(true);
      for (const x of k.querySelectorAll('.sr, .chg-pr, svg')) x.remove();
      return tight(k.textContent);
    };
    const v = document.querySelector('#v-updates');
    const num = s => Number((s || '').replace(/[^\d]/g, ''));
    const rowOf = li => {
      const line = li.matches('.chg-l');
      const face = li.querySelector('.chg-ft');
      const body = li.querySelector(':scope > .chg-d');
      return {
        key: li.id.slice(3),
        line,
        sec: li.closest('section[id]').id,
        name: seen(li.querySelector(line ? '.chg-ln' : '.chg-n :is(h3, h4)')),
        // 決まったことの、どちらの側の行か（小見出し。分かれていなければ ''）
        part: li.closest('.chg-pt') ? seen(li.closest('.chg-pt').querySelector('h3')) : '',
        // はじめから出ている行か（「ほかの◯件を見る」の中ではない）
        top: !li.closest('.chg-more'),
        who: line ? null : seen(li.querySelector('.chg-n .chg-w')),
        day: seen(li.querySelector('.chg-day')),
        now: seen(li.querySelector('.chg-day .chg-z')),
        from: face ? seen(face.querySelector('.chg-a')) : null,
        to: face ? seen(face.querySelector('.chg-b')) : null,
        label: face ? seen(face.querySelector('.chg-lb')) : null,
        note: line ? null : seen(li.querySelector('.chg-c > .chg-w')),
        // 1行だけの行：何が変わるか（と、どうなったか）
        what: line ? seen(li.querySelector('.chg-lr .chg-w')) : null,
        end: line ? seen(li.querySelector('.chg-lr .chg-w b')) : null,
        toggle: [...li.querySelectorAll('.chg-t')].map(b => ({ name: tight(b.textContent), open: b.getAttribute('aria-expanded'), for: b.getAttribute('aria-controls') })),
        open: !!body && !body.hidden && body.childElementCount > 0,
        body: body && !body.hidden ? tight(body.textContent) : '',
        links: body && !body.hidden ? [...body.querySelectorAll('.srcs a')].map(a => [seen(a), a.getAttribute('href')]) : [],
        track: body && !body.hidden ? [...body.querySelectorAll('.up-life > li')].map(x => [seen(x.querySelector('.tk-l')), seen(x.querySelector('.tk-d')), x.getAttribute('aria-current')]) : []
      };
    };
    return {
      answer: seen(v.querySelector('.k-ans')),
      support: [...v.querySelectorAll('.k-band .k-sup')].map(seen),
      button: seen(v.querySelector('.k-band-b button')),
      menu: [...v.querySelectorAll('.k-local :is(button,a)')].map(b => ({ name: tight([...b.childNodes].filter(x => !(x.nodeType === 1 && x.matches('.n,.k-local-s'))).map(x => x.textContent).join('')), n: b.querySelector('.n') ? num(b.querySelector('.n').textContent) : null, href: b.getAttribute('href') })),
      sections: [...v.querySelectorAll('section[id^="chg-"]')].map(s => ({ id: s.id, head: seen(s.querySelector('h2')), n: s.querySelector('.k-cnt') ? num(s.querySelector('.k-cnt').textContent) : null, note: seen(s.querySelector('.k-note')) })),
      rows: [...v.querySelectorAll('li[id^="up-"]')].map(rowOf),
      rests: [...v.querySelectorAll('.k-rest button')].map(b => ({ name: seen(b), n: num(b.textContent), open: b.getAttribute('aria-expanded'), id: b.getAttribute('aria-controls') }))
    };
  });

/** 上のメニューの下から、下のメニューの上まで（読む人に見えている高さ） */
const windowOf = page =>
  page.evaluate(() => {
    const bar = sel => {
      const e = document.querySelector(sel);
      return e && e.getClientRects().length && /^(?:sticky|fixed)$/.test(getComputedStyle(e).position) ? e.getBoundingClientRect() : null;
    };
    const hdr = bar('.hdr');
    const tab = bar('.tabbar');
    return { top: hdr ? hdr.bottom : 0, bottom: tab ? Math.min(innerHeight, tab.top) : innerHeight };
  });

/* ---------- 確かめ ---------- */

/** 帯・上のメニュー・行の開け閉め・のこりを見るボタン。ほかの画面へ行って戻っても、開いたままか */
async function walk(v) {
  const { where, data, today, size, go, noOverflow } = v;
  const page = await v.open();
  const want = wantOf(data, today);
  await go('updates');
  const p0 = await readPage(page);
  check(where, '政策の動き：節は、決まったこと・政府の案・決まっていないこと・意見を出せること・そのほかの発表の順', p0.sections.length > 0 && p0.sections.map(s => `${s.id} ${s.head}`).join('、') === SECTIONS.filter(([id]) => p0.sections.some(s => s.id === id)).map(s => s.join(' ')).join('、'), p0.sections);
  // 上のメニュー：節のあるものだけ。数は、節の見出しの数と同じ。終わりに「動きの一覧」
  const menuWant = [...p0.sections.map(s => [s.head, s.n]), ['動きの一覧', null]];
  check(where, '政策の動き：上のメニューは節の名前と数のとおりで、終わりに「動きの一覧」', JSON.stringify(p0.menu.map(m => [m.name, m.n])) === JSON.stringify(menuWant) && p0.menu.at(-1).href === '#updates/list', { menu: p0.menu, menuWant });
  // メニューを押すと、その節へ動いて、見出しが見え、フォーカスもそこへ
  for (const s of p0.sections.slice(1, 3)) {
    await page.locator('#v-updates .k-local button', { hasText: s.head }).click();
    await page.waitForFunction(id => document.activeElement && document.activeElement.id === `${id}-h`, s.id, { timeout: 4000 }).catch(() => undefined);
    await page.waitForFunction(id => { const y = document.getElementById(`${id}-h`).getBoundingClientRect().top; const was = window.__y; window.__y = y; return was === y; }, s.id, { polling: 120, timeout: 6000 }).catch(() => undefined);
    const win = await windowOf(page);
    const at = await page.evaluate(id => { const h = document.getElementById(`${id}-h`); return { top: h.getBoundingClientRect().top, bottom: h.getBoundingClientRect().bottom, focus: document.activeElement === h }; }, s.id);
    check(where, `政策の動き：上のメニューの「${s.head}」で、その見出しへ動く`, at.focus && at.top >= win.top - 1 && at.bottom <= win.top + (win.bottom - win.top) * 0.6, { at, win });
  }
  await page.evaluate(() => window.scrollTo(0, 0));

  // 帯の答えと、その行を見せるボタン
  if (want.first) {
    const row = `[id="up-${want.first.key}"]`;
    check(where, '政策の動き：帯の「くわしく見る」がある', p0.button === 'くわしく見る', p0.button);
    // はじめから開いている行を閉じてから押す：開いて、見出しへ動き、フォーカスもそこへ
    const state = () => page.locator(`${row} > .chg-r .chg-t`).getAttribute('aria-expanded');
    check(where, '政策の動き：答えの行は、はじめから開いている', (await state()) === 'true' && p0.rows.filter(r => r.open).length === 1, p0.rows.filter(r => r.open).map(r => r.key));
    await page.click(`${row} > .chg-r .chg-t`);
    check(where, '政策の動き：「とじる」で閉じる', (await state()) === 'false' && (await page.locator(`${row} > .chg-d`).isHidden()), await state());
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('#v-updates .k-band-b button');
    await page.waitForFunction(sel => document.activeElement && document.activeElement.matches('h3, h4') && !!document.activeElement.closest(sel), row, { timeout: 4000 }).catch(() => undefined);
    await page.waitForTimeout(700);
    const win = await windowOf(page);
    const at = await page.evaluate(sel => { const h = document.querySelector(`${sel} .chg-n :is(h3, h4)`); return { top: h.getBoundingClientRect().top, bottom: h.getBoundingClientRect().bottom, focus: document.activeElement === h }; }, row);
    check(where, '政策の動き：帯の「くわしく見る」で、答えの行が開き、その名前が見える所へ動いて、フォーカスもそこへ', (await state()) === 'true' && at.focus && at.top >= win.top - 1 && at.bottom <= win.bottom, { at, win, open: await state() });
  } else skip(where, '政策の動き：帯の「くわしく見る」', 'これから始まる、広くかかわる法律が、データに無い');

  // 行のどこを押しても、その場で開き、もう一度押すと閉じる
  const closed = p0.rows.find(r => !r.line && !r.open);
  if (closed) {
    const row = `[id="up-${closed.key}"]`;
    const open = () => page.locator(`${row} > .chg-r .chg-t`).getAttribute('aria-expanded');
    // 押せるのは「くわしく」で、その範囲が行の全体に広がっている（いちばん上にあるのは、日付や名前ではなくボタン）
    await page.click(`${row} .chg-day`, { force: true });
    const a = await open();
    const y0 = await page.evaluate(sel => document.querySelector(`${sel} > .chg-r`).getBoundingClientRect().top, row);
    await page.click(`${row} .chg-n :is(h3, h4)`, { force: true });
    const b = await open();
    const y1 = await page.evaluate(sel => document.querySelector(`${sel} > .chg-r`).getBoundingClientRect().top, row);
    check(where, '政策の動き：行の、日付の所を押すと開き、名前の所を押すと閉じる。押した行は動かない', a === 'true' && b === 'false' && Math.abs(y1 - y0) < 2, { a, b, y0, y1 });
    // もう一度開いて、ほかの画面へ行って戻る
    await page.click(`${row} .chg-t`);
    const rest = p0.rests.find(r => r.open === 'false');
    if (rest) await page.click(`#v-updates button[aria-controls="${rest.id}"]`);
    await go('home');
    await go('updates');
    const p1 = await readPage(page);
    check(where, '政策の動き：開いた行も、開いたのこりの行も、ほかの画面から戻ったとき、開いたまま', p1.rows.some(r => r.key === closed.key && r.open) && (!rest || p1.rests.some(r => r.id === rest.id && r.open === 'true')), { closed: closed.key, rests: p1.rests });
    if (rest) {
      // 閉じるボタンのことばと、押したボタンが動かないこと
      const b2 = page.locator(`#v-updates button[aria-controls="${rest.id}"]`);
      const ys = [];
      await b2.scrollIntoViewIfNeeded();
      ys.push(await b2.evaluate(e => e.getBoundingClientRect().top));
      const says = [flat(await b2.innerText())];
      await b2.click();
      ys.push(await b2.evaluate(e => e.getBoundingClientRect().top));
      says.push(flat(await b2.innerText()));
      check(where, '政策の動き：のこりを見るボタンは「…を見る」と「…をとじる」が入れかわり、押したボタンは動かない', /を見る$/.test(says[1]) && says[0] === says[1].replace(/見る$/, 'とじる') && Math.abs(ys[1] - ys[0]) < 2, { says, ys });
    }
    await page.reload();
    await page.waitForSelector('#v-updates .chg-rows');
    const p2 = await readPage(page);
    check(where, '政策の動き：読み込み直すと、はじめの形（答えの行だけが開いている）', p2.rows.filter(r => r.open).map(r => r.key).join() === (want.first ? want.first.key : '') && p2.rests.every((r, i) => r.open === p0.rests[i].open), p2.rows.filter(r => r.open).map(r => r.key));
  } else skip(where, '政策の動き：行の開け閉め', '閉じた行が無い');
  await openRows(page);
  await noOverflow('政策の動き（行を全部開いて）');
  // 終わりのボタンで、動きの一覧へ
  await page.click('#chg-day .k-rest a');
  await page.waitForSelector('#v-updates .feed');
  check(where, '政策の動き：「動きの一覧で、全部を見る」で、動きの一覧が開く', (await page.evaluate(() => location.hash)) === '#updates/list' && flat(await page.locator('#v-updates h1').innerText()) === '動きの一覧', await page.evaluate(() => location.hash));
  if (SHOTS && size) await v.shot('changes-list');
}

/** 出ているものが、データのとおりか：抜け・重なり・数・行のことば・開いた中の文とリンク */
async function facts(R) {
  const { data, today } = R;
  const where = '政策の動きの中身';
  console.log(`\n== ${where} ==`);
  const want = wantOf(data, today);
  const { page, done } = await openPage(R, where, [1440, 900, 'light']);
  const before = await readPage(page);
  const lawSay = lawNoteWant(data, want);
  const notes = await lawNotes(page);
  check(where, '決まったことの、どの法律を・どう分けているかは、広い画面では見出しの下で言う', saysAll(notes.head, lawSay) && !notes.tail, { notes, want: lawSay.map(String) });
  // のこりを見るボタンの数は、中にある数。名前は、どれもちがう
  await openRests(page);
  const { rows, sections } = await readPage(page);
  const billOf = r => (want.rows.get(r.key) || {}).m || null;
  const kinds = { 'chg-done': new Set(), 'chg-gov': new Set(), 'chg-yet': new Set() };
  for (const r of rows) if (kinds[r.sec]) kinds[r.sec].add(billOf(r) ? billOf(r).id : r.key);
  const inRest = await page.evaluate(() => [...document.querySelectorAll('#v-updates .chg-more')].map(d => ({ id: d.id, keys: [...d.querySelectorAll('li[id^="up-"]')].map(l => l.id.slice(3)), links: d.querySelectorAll('.chg-pl, .is-call > .chg').length })));
  const badRest = before.rests.map(b => {
    const d = inRest.find(x => x.id === b.id);
    const n = d.id === 'chg-rest-say' ? d.links : d.keys.length;
    return { id: d.id, says: b.n, n };
  }).filter(x => x.says !== x.n);
  check(where, `のこりを見るボタンの数は、中の数と同じで、名前はどれもちがう（${before.rests.length}か所）`, badRest.length === 0 && new Set(before.rests.map(b => b.name)).size === before.rests.length, { badRest, names: before.rests.map(b => b.name) });

  /* 抜け・重なり */
  const bySec = Object.fromEntries(SECTIONS.map(([id]) => [id, rows.filter(r => r.sec === id)]));
  const missed = want.all.filter(b => rows.filter(r => r.key === b.key).length !== 1 || !bySec[b.sec].some(r => r.key === b.key)).map(b => `${b.m.id} ${b.key} → ${b.sec}`);
  if (want.all.length) check(where, `第${want.last}回国会の法案${want.all.length}本は、1本も抜けず、1回ずつ、段階に合う節に出る`, missed.length === 0, missed);
  else skip(where, '国会の法案は、1本も抜けず、1回ずつ出る', '国会の議案の案件が、データに無い');
  const extra = rows.filter(r => r.sec !== 'chg-day' && !want.rows.has(r.key)).map(r => `${r.sec} ${r.key}`);
  const lost = [...want.rows].filter(([k, w]) => !bySec[w.sec].some(r => r.key === k)).map(([k, w]) => `${w.sec} ${k}`);
  check(where, `決まったこと・政府の案・決まっていないことの行は、データの「変わること」と法案のとおり（${want.rows.size}行）`, extra.length === 0 && lost.length === 0, { extra, lost, late: want.late });
  const nWant = { 'chg-done': kinds['chg-done'].size, 'chg-gov': bySec['chg-gov'].length, 'chg-yet': kinds['chg-yet'].size };
  const nBad = sections.filter(s => s.id in nWant && s.n !== nWant[s.id]).map(s => [s.id, s.n, nWant[s.id]]);
  check(where, '節の見出しの数は、出ている本数・件数と同じ', nBad.length === 0, nBad);

  /* 行のことば */
  const bad = [];
  for (const r of rows) {
    const w = want.rows.get(r.key);
    // 中身をまだ書いていないものは、題（AIが書いた題には、うしろに札が付く）
    if (w && !w.c && !r.name.startsWith(flat(w.name))) bad.push(`${r.key} 題：「${r.name}」 ← 「${w.name}」`);
    if (!w || !w.c) continue;
    const { c } = w;
    const say = (k, got, exp) => flat(got) !== flat(exp) && bad.push(`${r.key} ${k}：「${got}」 ← 「${flat(exp)}」`);
    if (r.line) {
      say('名前', r.name, w.name);
      const what = w.decided ? sayWant(c) : c.to;
      if (w.stop ? !r.what.startsWith(flat(what)) : r.what !== flat(what)) bad.push(`${r.key} 何が変わる：「${r.what}」 ← 「${what}」`);
      if (w.decided) say('いつから', r.day || '', startWant(c, today, true, true));
      if (w.stop && !r.end) bad.push(`${r.key} どうなったかが無い`);
      continue;
    }
    say('名前', r.name, w.name);
    say('だれに', r.who, c.who);
    if (w.sec === 'chg-yet') {
      if (!/話し合/.test(r.day || '')) bad.push(`${r.key} いま：「${r.day}」`);
    } else say('いつから', r.day, startWant(c, today, w.decided));
    say('いくらに', r.to, c.to);
    if (c.from) say('いくらから', (r.from || '').replace(/^(?:いま|前は)/, ''), c.from);
    else say('札', r.label, c.label || '新しく');
    if (c.from && r.label) bad.push(`${r.key} 変わる前の額があるのに、札「${r.label}」`);
  }
  check(where, '行の名前・だれに・いつから・いくらから・いくらに・札は、データのとおり', bad.length === 0, bad.slice(0, 8));
  const again = rows.map(r => r.name).filter((n, i, a) => a.indexOf(n) !== i);
  check(where, `同じ名前の行が無い（${rows.length}行）`, rows.length > 0 && again.length === 0, again);
  // 題だけの案は、節ごとに1つの見出しの下に。何をする案かが、どこで読めるかを言う
  const bare = ['chg-gov', 'chg-yet'].map(id => [id, [...want.rows.values()].some(w => w.sec === id && !w.c && !w.stop) ? 1 : 0]);
  const heads = await page.evaluate(ids => ids.map(id => [id, [...document.querySelectorAll(`#${id} .chg-g`)].filter(g => /^題だけを載せている案/.test(g.textContent.replace(/[\s\u200b]+/g, '')) && /公式のページで読めます。/.test(g.textContent.replace(/[\s\u200b]+/g, ''))).length]), bare.map(b => b[0]));
  check(where, '題だけの案は、節ごとに1つの見出しの下にまとめ、何をする案かがどこで読めるかを言う', JSON.stringify(heads) === JSON.stringify(bare), { heads, bare });
  // 決まらなかった案：何をする案かを書いたものが先。題だけのものは、そのあとに、見出しを分けて
  const ends = await page.evaluate(() => [...document.querySelectorAll('#chg-rest-stop .chg-g')].map(g => ({ head: g.querySelector('h3').textContent.replace(/[\s\u200b]+/g, ''), says: /公式のページで読めます。/.test(g.textContent.replace(/[\s\u200b]+/g, '')), keys: [...g.querySelectorAll('li[id^="up-"]')].map(l => l.id.slice(3)) })));
  const stops = [...want.rows].filter(([, w]) => w.stop);
  const told = stops.filter(([, w]) => w.c).length;
  if (stops.length) {
    const split = told > 0 && told < stops.length;
    const right = ends.length === (split ? 2 : 1) && ends[0].keys.length === (split ? told : stops.length) && (!split || (/題だけを載せているもの$/.test(ends[1].head) && ends[1].says && ends[1].keys.length === stops.length - told && ends[0].keys.every(k => want.rows.get(k).c) && ends[1].keys.every(k => !want.rows.get(k).c)));
    check(where, `決まらなかった案（${stops.length}本）は、中身を書いたもの（${told}本）が先。題だけのものは、そのあとに見出しを分けて`, right, ends);
  }
  const early = rows.filter(r => r.now && r.sec !== 'chg-done' && !/の記録$/.test(r.now)).map(r => `${r.key} ${r.now}`);
  check(where, 'まだ決まっていない案には、「あと何日」「始まっています」を言わない', early.length === 0, early);
  // 法律にならなかった案のことばは、ふだんのことば（国会の用語のままにしない）
  const jargon = rows.filter(r => DIET_WORDS.test(`${r.what || ''}${r.day || ''}`)).map(r => `${r.key} ${r.what || r.day}`);
  check(where, '国会の用語（未了・議決不要・閉会中審査など）のままの行が無い', jargon.length === 0, jargon);

  /* 決まったことの2つの分け：どの行も、データの日のとおりの側にある。「これから」は近い順（日の分からないものは、そのあと）、「もう始まった」は新しい順 */
  const laws = bySec['chg-done'].filter(r => want.rows.get(r.key) && want.rows.get(r.key).c).map(r => ({ ...r, c: want.rows.get(r.key).c, weight: want.rows.get(r.key).u.importance }));
  const sides = [
    ['これから始まること', laws.filter(r => !begunOf(r.c, today)), c => aheadOf(c, today) || '9999'],
    ['もう始まったこと', laws.filter(r => begunOf(r.c, today)), beganAt]
  ].filter(([, list]) => list.length > 0);
  const both = sides.length > 1;
  const astray = sides.flatMap(([head, list]) => list.filter(r => r.part !== (both ? head : '')).map(r => `${r.key}：「${r.part}」 ← 「${both ? head : ''}」`));
  check(where, `決まったことは、どの行も、始まったかどうかのとおりに分かれる（${sides.map(([head, list]) => `${head} ${list.length}`).join('、')}）`, laws.length > 0 && astray.length === 0, astray.slice(0, 8));
  for (const [head, list, at] of sides) {
    const later = head.startsWith('もう');
    const tier = w => [80, 70, 60, 0].findIndex(t => w >= t);
    // はじめから出ている行と、たたんだ中の行は、それぞれで順に並ぶ。まとまり（公務員などの給与）の中も
    const lines = list.filter(r => !r.top);
    const runs = [list.filter(r => r.top && !r.c.group), lines.filter(r => !r.c.group), ...[...new Set(list.map(r => r.c.group).filter(Boolean))].map(g => list.filter(r => r.c.group === g))];
    const wrong = runs.flatMap(run => run.filter((r, i) => i && (later ? at(r.c) > at(run[i - 1].c) : at(r.c) < at(run[i - 1].c))).map(r => `${r.key} ${at(r.c)}`));
    check(where, `「${head}」は、${later ? '新しく始まった順' : '始まる日が近い順（日の分からないものは、そのあと）'}`, wrong.length === 0, wrong.slice(0, 8));
    // はじめから出ている行より広くかかわる行が、たたんだ中にあるのは、同じ日の行が、もう半分出ているときだけ
    const top = runs[0];
    const worst = Math.max(...top.map(r => tier(r.weight)));
    const hidden = lines.filter(r => !r.c.group && tier(r.weight) < worst && top.filter(x => at(x.c) === at(r.c)).length < Math.ceil(top.length / 2));
    check(where, `「${head}」で、はじめから出ているのは、広くかかわるもの（${top.length}件。たたんだ中に、${lines.length}件）`, top.length > 0 && hidden.length === 0, { top: top.map(r => `${r.name} ${r.weight}`), hidden: hidden.slice(0, 6).map(r => `${r.name} ${r.weight}`) });
  }
  // 題だけの法律は、始まったかどうかが分からないので、どちらの側でもなく、別の見出しの下に
  const untold = bySec['chg-done'].filter(r => want.rows.get(r.key) && !want.rows.get(r.key).c);
  if (untold.length) check(where, `題だけの法律（${untold.length}本）は、始まる・始まったのどちらにも入れない`, untold.every(r => !r.part), untold.filter(r => r.part).map(r => `${r.key} ${r.part}`));

  /* 帯の答え */
  if (want.first) {
    const { c, at } = want.first;
    // 1年以内に来る月なら、年を言わない（年と日は、すぐ下の文にある）
    const near = (Number(at.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(at.slice(5, 7)) - Number(today.slice(5, 7)) < 12;
    const text = c.from && c.start.on && near ? c.lead.replace(`${Number(at.slice(0, 4))}年${Number(at.slice(5, 7))}月`, `${Number(at.slice(5, 7))}月`) : c.lead;
    check(where, '帯の答えは、これからいちばん近く始まる、広くかかわる法律の1文', before.answer === flat(text), { got: before.answer, want: flat(text), key: want.first.key });
    if (c.start.on) check(where, '帯の答えの下に、いつから（曜日まで）がある', before.support.join('').includes(flat(forms.dayText(c.start.on, today))), before.support);
  } else check(where, '帯の答えは、できた法律の数か、載せている動きの数', /^(?:載せている法律は、\d+本です。|載せている動きは、[\d,]+件です。)$/.test(before.answer), before.answer);
  if (want.all.length) {
    const laws = want.all.filter(b => b.sec === 'chg-done').length;
    const line = before.support.find(s => /国会で/.test(s)) || '';
    const session = (data.matters.sessions || []).find(s => s.no === want.last);
    if (session) check(where, `帯で、いちばん新しい国会でできた法律の数（${laws}本）を言う`, laws ? line.includes(`${laws}本の法律ができました`) : /できた法律はありません/.test(line), line);
    else skip(where, '帯で、いちばん新しい国会でできた法律の数を言う', '国会の会期が、データに無い');
  }

  /* 開いた中 */
  await openRows(page);
  const opened = (await readPage(page)).rows;
  const shut = opened.filter(r => !r.open || r.toggle.length !== 1 || r.toggle[0].open !== 'true' || r.toggle[0].for !== `upb-${r.key}`).map(r => r.key);
  check(where, `どの行も「くわしく」で開き、中身がある（${opened.length}行）`, opened.length > 0 && shut.length === 0, shut);
  const lacks = [];
  for (const r of opened) {
    const w = want.rows.get(r.key);
    if (!w || !w.c) continue;
    const { c, u, m } = w;
    const qa = c.qa || u.qa;
    // 「だれに」は、行に出ている文と同じなら、開いた中でくり返さない
    const parts = [qa && qa.what, qa && qa.when, ...(c.more || []).flatMap(f => (f.list ? f.list.map(x => x.name) : [f.v]))].filter(Boolean);
    for (const t of parts) if (!r.body.includes(flat(t))) lacks.push(`${r.key}「${t.slice(0, 30)}」`);
    const urls = r.links.map(l => l[1]);
    for (const l of u.links) if (/^https:/.test(l.url) && !urls.includes(l.url)) lacks.push(`${r.key} リンク ${l.name}`);
    if (new Set(r.links.map(l => l[0])).size !== r.links.length) lacks.push(`${r.key} 同じ名前のリンク：${r.links.map(l => l[0]).join('、')}`);
    if (m && !r.track.length) lacks.push(`${r.key} 段階の線が無い`);
    if (r.track.filter(x => x[2] === 'step').length > 1) lacks.push(`${r.key} いまの段階が2つ`);
    if (w.stop && !/審議|話し合い|否決|採決|決まり|決まらな|閉じ/.test(r.track.map(x => x.join('')).join(''))) lacks.push(`${r.key} 段階の線に、どうなったかが無い：${JSON.stringify(r.track)}`);
    if (w.stop && /何が変わる/.test(r.body)) lacks.push(`${r.key} 法律にならなかった案なのに「何が変わる」`);
  }
  check(where, '開いた中に、何が変わる・いつから・そのほかの項目・公式のページ・段階の線が、データのとおりにある', lacks.length === 0, lacks.slice(0, 8));

  /* 読み上げの名前：いくつもの行を同時に開けるので、どのボタンにも、行の名前まで入っている */
  const names = await page.evaluate(() => {
    const name = b => (b.getAttribute('aria-label') || b.textContent).replace(/[\s\u200b]+/g, '');
    return [...document.querySelectorAll('#v-updates button')].filter(b => b.getClientRects().length).map(name);
  });
  const twins = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
  check(where, `行を全部開いても、同じ名前のボタンが2つ無い（${names.length}個）`, names.length > 0 && twins.length === 0, twins.slice(0, 6));
  await done();
}

/** 1件を指すアドレス：たたんだ中の行も、開いて見せる。国会の議案のIDでも、その法案の行。「戻る」で来た画面へ */
async function address(R) {
  const { data, today } = R;
  const want = wantOf(data, today);
  const keys = [...want.rows];
  const stops = keys.filter(([, w]) => w.stop);
  const picks = [
    ['決まったことの、まとまりの中の法律', (keys.filter(([, w]) => w.decided && w.line).at(-1) || [])[0]],
    ['政府の案の、うしろのほうの行', (keys.filter(([k, w]) => w.sec === 'chg-gov' && !/~/.test(k)).at(-1) || [])[0]],
    ['法律にならなかった案', (stops.at(-1) || [])[0]],
    ['国会の議案のID', stops[0] && stops[0][1].m.id !== stops[0][0] ? stops[0][1].m.id : null, stops[0] && stops[0][0]]
  ];
  for (const frame of FRAMES) {
    const where = `政策の動きの1件のアドレス/${frame[0]}/${frame[2]}`;
    console.log(`\n== ${where} ==`);
    const { page, done } = await openPage(R, where, frame, { hash: '#home' }).catch(() => ({}));
    if (!page) {
      check(where, 'ホームから始められる', false);
      continue;
    }
    for (const [name, id, key = id] of picks) {
      if (!id) {
        skip(where, `${name}を指す`, 'データに無い');
        continue;
      }
      // ホームから、アドレスで
      await page.evaluate(() => (location.hash = 'home'));
      await page.waitForSelector('section.view[data-view="home"]');
      await page.evaluate(i => (location.hash = 'updates/' + encodeURIComponent(i)), id);
      const row = `[id="up-${key}"]`;
      await page.waitForSelector(`${row} > .chg-d > *`, { timeout: 8000 }).catch(() => undefined);
      await page.waitForTimeout(500);
      const win = await windowOf(page);
      const at = await page.evaluate(sel => {
        const li = document.querySelector(sel);
        if (!li) return null;
        const b = li.querySelector('.chg-r, .chg-lr').getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, open: li.querySelector('.chg-t').getAttribute('aria-expanded'), hash: decodeURIComponent(location.hash), h1: document.querySelector('#v-updates h1').textContent, lines: document.querySelectorAll('main .nh-line').length };
      }, row);
      check(where, `${name}（#updates/${id}）：「政策の動き」のその行が、開いて見える所に出る`, !!at && at.open === 'true' && at.h1 === '政策の動き' && at.lines === 0 && at.top >= win.top - 1 && at.top <= win.top + (win.bottom - win.top) * 0.7 && at.hash === `#updates/${id}`, { at, win });
      await page.goBack();
      await page.waitForSelector('section.view[data-view="home"]', { timeout: 5000 }).catch(() => undefined);
      check(where, `${name}：「戻る」で、来た画面へ`, (await page.locator('section.view[data-view="home"]').count()) === 1, await page.evaluate(() => location.hash));
    }
    await done();
  }
}

/**
 * 電話の最初の画面（docs/design.md）：390×844 では、最初の行の名前の全部まで。小さい 360×740 では、いちばん上の節の見出し（ことばと数）まで
 * （帯だけで、画面の半分より大きい。制度をさがすと同じ決まり）。記録が古くなって、帯に、いつまでの記録かの文が出たあとでも
 */
async function firstScreen(R) {
  for (const [w, h] of [[390, 844], [360, 740]]) {
    for (const [name, days] of [['データの日', 0], ['10日あと', 10]]) {
      const where = `政策の動きの最初の画面/${w}x${h}/${name}`;
      console.log(`\n== ${where} ==`);
      const { page, done } = await openPage(R, where, [w, h, days ? 'dark' : 'light'], days ? { at: new Date(Date.parse(newestAt(R.data)) + days * DAY_MS) } : {});
      const win = await windowOf(page);
      const at = await page.evaluate(() => {
        const box = sel => {
          const e = document.querySelector(sel);
          return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().bottom) : null;
        };
        const stale = document.querySelector('#v-updates .k-stale');
        return { name: box('#v-updates .chg .chg-n :is(h3, h4)'), head: box('#v-updates .k-sec h2'), n: box('#v-updates .k-sec .k-cnt'), stale: stale && stale.innerText, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      if (days) check(where, '帯に、いつまでの記録かの文が、1つある', !!at.stale && /までの/.test(at.stale), at.stale);
      check(where, `${h > 800 ? '最初の行の名前の全部' : 'いちばん上の節の見出し（ことばと数）'}が、下のメニューより上に見える。横にはみ出さない`, (h > 800 ? at.name : Math.max(at.head, at.n)) <= win.bottom && at.wide <= 0, { at, win });
      if (!days) {
        const told = lawNoteWant(R.data, wantOf(R.data, R.today));
        const notes = await lawNotes(page);
        check(where, '決まったことの、どの法律を・どう分けているかは、電話では節の終わりで言う（見出しの下は、1文まで）', (notes.head.match(/。/g) || []).length <= 1 && saysAll(notes.tail, told) && notes.last, { notes, told: told.map(String) });
      }
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `changes-first-${w}x${h}-${days}.png`) });
      }
      await done();
    }
  }
}

/** 行を全部開いた形で、320〜1920px：はみ出さず、字が切れず、日付と数が途中で折れず、重ならず、15px以上。指で使う幅では、押すところが44px以上 */
async function fit(R) {
  /** 押すところを1つずつ見る幅（形の変わるところ。時間がかかるので、すべての幅では見ない） */
  const FINGER = new Set([320, 390, COL.rows, under(COL.side)]);
  for (const touch of [false, true]) {
    const list = widths(...PHONES, 430, under(STEP.words), under(COL.rows), COL.rows, 768, under(COL.side), ...(touch ? [] : [COL.side, STEP.dock, under(COL.amount), COL.amount, 1366, under(COL.widest), COL.widest, 1920]));
    const where = `政策の動きの幅${touch ? '（指）' : ''}`;
    console.log(`\n== ${where} ==`);
    const { page, done } = await openPage(R, where, [list[0], 844, touch ? 'dark' : 'light'], { touch });
    await openRows(page);
    for (const width of list) {
      await page.setViewportSize({ width, height: 900 });
      await fontsSettled(page);
      const m = await measure(page, '#v-updates');
      const heads = headOrder(m.heads);
      const r = await page.evaluate(touch => {
        const root = document.querySelector('#v-updates');
        const win = document.documentElement.clientWidth;
        const vis = el => el.getClientRects().length > 0 && !el.closest('.sr, .chg-pr') && getComputedStyle(el).visibility === 'visible';
        const small = new Set();
        const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = tw.nextNode(); n; n = tw.nextNode()) if (n.data.trim() && vis(n.parentElement) && parseFloat(getComputedStyle(n.parentElement).fontSize) < 15) small.add(n.data.trim().slice(0, 20));
        // 押すところ：実際に押せる高さ（::after で広げた分も、上に重なったものも）。まんなかから上下に21pxずつで当たれば44px。
        // 節のはじめの行のように、上が短く下が長いものは、続けて当たる長さを1pxずつ
        const low = [];
        if (touch)
          for (const el of root.querySelectorAll('button, a[href]')) {
            if (!vis(el)) continue;
            el.scrollIntoView({ block: 'center', behavior: 'instant' });
            const b = el.getClientRects()[0];
            const x = Math.min(win - 2, b.left + Math.min(b.width / 2, 60));
            const mid = (b.top + b.bottom) / 2;
            const hit = y => {
              const h = document.elementFromPoint(x, y);
              return !!h && (h === el || el.contains(h) || h.closest('button, a[href]') === el);
            };
            if (hit(mid) && hit(mid - 21) && hit(mid + 21)) continue;
            let h = 0;
            for (let y = mid; y > mid - 44 && hit(y); y--) h++;
            for (let y = mid + 1; y < mid + 44 && hit(y); y++) h++;
            if (h < 43) low.push(`${el.textContent.trim().slice(0, 24)} ${h}`);
          }
        return { small: [...small], low: low.slice(0, 6), n: low.length };
      }, touch && FINGER.has(width));
      check(
        where,
        `${width}px：行を全部開いて、はみ出さず、字が切れず、数が折れず、重ならず、見出しが段をとばさず、字は15px以上${touch && FINGER.has(width) ? '、押すところは44px以上' : ''}`,
        m.wide <= 0 && !m.cut.length && !m.torn.length && !m.over.length && !heads.length && !r.small.length && !r.n,
        { wide: m.wide, cut: m.cut.slice(0, 3), torn: m.torn.slice(0, 3), over: m.over.slice(0, 3), heads: heads.slice(0, 2), ...r }
      );
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `changes-fit-${width}${touch ? '-touch' : ''}.png`), fullPage: true });
      }
    }
    await done();
  }
}

/** 案件のファイル（matters.json）が遅い・無い・読めない：そう言い、分からないことを言わない。届けば、はじめから届いたときと同じ中身になる */
async function files(R) {
  /** 待っているあいだは、この部品のことばで。読めなかったときは、どの画面でも同じ文（FileNote.tsx） */
  const NOTE = { hold: '法律と法案の記録を読み込んでいます', missing: '法案と予算の案件を読み込めませんでした', broken: '法案と予算の案件を読み込めませんでした' };
  const mainText = page => page.evaluate(() => document.querySelector('#v-updates').innerText.replace(/[\s\u200b]+/g, ''));
  for (const frame of FRAMES) {
    const usual = await openPage(R, `政策の動きと案件のファイル/ふつう/${frame[0]}`, frame);
    const whole = await mainText(usual.page);
    await usual.done();
    for (const [how, name] of [['hold', '届くまえ'], ['missing', '置かれていない'], ['broken', '読めない中身']]) {
      const where = `政策の動きと案件のファイル/${name}/${frame[0]}/${frame[2]}`;
      console.log(`\n== ${where} ==`);
      const s = await openPage(R, where, frame, { matters: how });
      const { page } = s;
      const note = page.locator('#v-updates > .k-strip .file-note');
      await page.waitForSelector(`#v-updates > .k-strip .file-note[data-state="${how === 'hold' ? 'waiting' : 'failed'}"]`, { timeout: 15000 }).catch(() => undefined);
      const says = flat((await note.allInnerTexts()).join(''));
      check(where, '帯の下の1行で、法律と法案の記録がまだ無いことを言う', says.startsWith(NOTE[how]) && (how === 'hold' || says.includes('もう一度読み込む')), says);
      const p = await readPage(page);
      check(where, 'そのあいだも、題（h1）と帯の答えがあり、国会のことは言わない', !!p.answer && !p.support.some(t => /国会で/.test(t)), { answer: p.answer, support: p.support });
      const counted = p.sections.filter(x => x.n !== null && x.id !== 'chg-say').map(x => [x.id, x.n, new Set(p.rows.filter(r => r.sec === x.id).map(r => r.key.replace(/~\d+$/, ''))).size]);
      check(where, '出ている節の数は、0ではない', p.sections.length > 0 && counted.every(c => c[1] > 0), counted);
      s.release();
      if (how !== 'hold') await note.locator('button').click();
      await page.waitForFunction(() => !document.querySelector('#v-updates > .k-strip .file-note'), null, { timeout: 10000 }).catch(() => undefined);
      await page.waitForFunction(w => document.querySelector('#v-updates').innerText.replace(/[\s\u200b]+/g, '') === w, whole, { timeout: 5000 }).catch(() => undefined);
      const now = await mainText(page);
      const from = [...now].findIndex((ch, i) => ch !== whole[i]);
      check(where, `${how === 'hold' ? '届いたら' : '「もう一度読み込む」で読めたら'}、1行は消えて、はじめから届いたときと同じ中身になる`, now === whole, { now: now.slice(Math.max(0, from - 20), from + 60), whole: whole.slice(Math.max(0, from - 20), from + 60) });
      await s.done();
    }
  }
}

/** 開いたままのタブで、いちばん上の答えの法律が始まる日になる（時計を動かして）：「あしたから」→「きょうから」。答えは、次に始まるものに変わる */
async function midnight(R) {
  const { data, today } = R;
  const where = '政策の動き/法律が始まる日になる';
  console.log(`\n== ${where} ==`);
  const first = wantOf(data, today).first;
  if (!first || !first.c.start.on) return skip(where, '始まる日になる', 'これから、決まった日に始まる、広くかかわる法律が、データに無い');
  const D1 = first.c.start.on;
  const D = new Date(Date.parse(`${D1}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const at = hms => new Date(Date.parse(`${hms.startsWith('23') ? D : D1}T${hms}+09:00`));
  const { page, done } = await openPage(R, where, [1440, 900, 'light'], { at: at('23:59:00') });
  const row = `[id="up-${first.key}"]`;
  const now = () => page.locator(`${row} .chg-day .chg-z`).first().innerText();
  const p0 = await readPage(page);
  check(where, '前の日：「あしたから」。いちばん上の答えは、その法律', flat(await now()) === 'あしたから' && p0.answer === flat(first.c.from && first.c.start.on ? first.c.lead.replace(`${Number(D1.slice(0, 4))}年${Number(D1.slice(5, 7))}月`, `${Number(D1.slice(5, 7))}月`) : first.c.lead), { now: await now(), answer: p0.answer });
  await page.clock.pauseAt(at('23:59:50'));
  await page.clock.fastForward('00:15');
  // 時計を止めたままでは、描き直しを待てない（openRests の requestAnimationFrame も、止まった時計のもの）
  await page.clock.resume();
  await page.waitForTimeout(300);
  await openRests(page);
  const p1 = await readPage(page);
  const mine = p1.rows.find(r => r.key === first.key);
  const next = wantOf(data, D1).first;
  check(where, '0時を過ぎると、読み込み直さなくても「きょうから」。変わる前の額は「前は」', !!mine && mine.now === 'きょうから' && (!first.c.from || /^前は/.test(mine.from)), mine);
  check(where, 'いちばん上の答えは、次に始まるものに（無ければ、できた法律の数に）', p1.answer !== p0.answer && (next ? next.key !== first.key : /本です。$/.test(p1.answer)), { was: p0.answer, now: p1.answer, next: next && next.key });
  check(where, '読んでいた行は、開いたまま', !!mine && mine.open, mine && mine.open);
  await done();
}

/**
 * まだ決まっていない案の、始まる日が近いとき（データの案を1つ、10日あとから始まる形にして）：「あと何日」「始まっています」を言わない。
 * その日が来たのに、記録が前の日のままなら、もう決まったかどうかが分からないので、案の節に出さない
 */
async function drafts(R) {
  const { data, today } = R;
  const where = '政策の動き/案の始まる日が近いとき';
  console.log(`\n== ${where} ==`);
  const pick = [...wantOf(data, today).rows.values()].find(w => w.sec === 'chg-gov' && !w.m && w.c && w.c.start.on);
  if (!pick) return skip(where, '「あと何日」を言わない', '決まった日から始まる、国会の議案でない案が、データに無い');
  const D = new Date(Date.parse(`${today}T00:00:00Z`) + 10 * DAY_MS).toISOString().slice(0, 10);
  const near = u => (u.id === pick.u.id ? { ...u, changes: u.changes.map(c => (c === pick.c ? { ...c, start: { ...c.start, on: D } } : c)) } : u);
  const made = { ...data, updates: { ...data.updates, items: data.updates.items.map(near) } };
  for (const [name, day] of [['10日まえ', today], ['その日', D]]) {
    const { page, done } = await openPage(R, where, [1440, 900, 'light'], { files: { 'updates/latest.json': made.updates }, at: new Date(`${day}T15:00:00+09:00`) });
    await openRests(page);
    const rows = (await readPage(page)).rows.filter(r => r.sec === 'chg-gov');
    const want = [...wantOf(made, day).rows].filter(([, w]) => w.sec === 'chg-gov');
    const bad = want.filter(([k, w]) => !rows.some(r => r.key === k && (!w.c || r.line || r.day === flat(startWant(w.c, day, false))))).map(([k]) => `${k} ${(rows.find(r => r.key === k) || {}).day}`);
    check(where, `${name}：案のいつからは、日付だけ（「あと何日」「始まっています」を言わない）`, bad.length === 0 && rows.every(r => !r.now), { bad, now: rows.filter(r => r.now).map(r => `${r.key} ${r.now}`) });
    check(where, `${name}：${day === D ? 'その案は、もう出さない' : 'その案がある'}`, rows.some(r => r.key.replace(/~\d+$/, '') === pick.u.id) === (day !== D), rows.map(r => r.key));
    await done();
  }
}

/** 中身をまだ書いていない法律と案（次の国会が始まったときなど）：題だけの行で、1本も抜けずに出る。開くと、集めた記録がある */
async function unwritten(R) {
  const { data, today } = R;
  const label = '中身を書いていない法案';
  const back = cases.collectedBills(data);
  if (!back) return skip('政策の動き', label, '集めたままの法案の動きが、収集の覚え書き（state/gian.json）に無い');
  console.log(`\n${label}：どの法案も、集めたままの動きにもどして見る（${back.from}）`);
  const want = wantOf({ ...data, updates: back.updates }, today);
  for (const frame of FRAMES) {
    const where = `政策の動き/${label}/${frame[0]}/${frame[2]}`;
    console.log(`\n== ${where} ==`);
    const { page, done } = await openPage(R, where, frame, { files: back.files });
    await openRests(page);
    const p = await readPage(page);
    const missed = want.all.filter(b => p.rows.filter(r => r.key === b.key && r.sec === b.sec).length !== 1).map(b => b.m.id);
    check(where, `法案${want.all.length}本が、1本も抜けず、1回ずつ、段階に合う節に出る`, want.all.length > 0 && missed.length === 0, missed);
    const laws = want.all.filter(b => b.sec === 'chg-done').length;
    check(where, '帯の答えは、できた法律の数。「くわしく見る」は出さない', p.answer === (laws ? `載せている法律は、${laws}本です。` : p.answer) && !p.button, { answer: p.answer, button: p.button });
    const names = want.all.filter(b => b.u).filter(b => !(p.rows.find(r => r.key === b.key) || { name: '' }).name.startsWith(flat(b.u.title))).map(b => b.key);
    check(where, '行の名前は、集めた動きの題のまま', names.length === 0, names.slice(0, 4));
    // 1本ずつ開く：止まった案と、成立した法律
    for (const b of [want.all.find(x => x.sec === 'chg-done'), want.all.find(x => x.sec === 'chg-yet')].filter(Boolean)) {
      await page.click(`[id="up-${b.key}"] .chg-t`);
      const r = (await readPage(page)).rows.find(x => x.key === b.key);
      check(where, `開くと、段階の線と公式のページがある（${b.sec === 'chg-done' ? '成立した法律' : '法律になっていない案'}）`, r.open && r.track.length > 1 && r.links.length > 0, r);
    }
    const m = await measure(page, '#v-updates');
    check(where, '横にはみ出さず、字が切れず、重ならない', m.wide <= 0 && !m.cut.length && !m.over.length, { wide: m.wide, cut: m.cut.slice(0, 3), over: m.over.slice(0, 3) });
    await done();
  }
}

/** AIが書いた題：おもな発表・意見募集・日ごとの発表のどこでも、題のとなりに「AI要約」の札。発表元の題には付かない */
async function marks(R) {
  const { data, today, visible } = R;
  const T = { main: 'AIが書いた題・おもな発表', call: 'AIが書いた題・意見募集', day: 'AIが書いた題・日ごと' };
  const newest = visible.map(u => u.date).filter(d => d <= today).sort().at(-1) || today;
  const base = { sourceId: 'syn', firstSeen: `${newest}T00:00:00.000Z`, date: newest, type: 'system', theme: 'social', ministry: '確認省', enriched: 'ai', summary: 'AIが書いた要約の文。', originalTitle: '確認のための正式な名前' };
  const due = new Date(Date.parse(`${today}T00:00:00Z`) + 20 * 86400000).toISOString().slice(0, 10);
  const syn = [
    { ...base, id: 'syn:c-main', title: T.main, importance: 99, qa: { what: 'AIが書いた答え1です。', who: 'AIが書いた答え2です。', when: 'AIが書いた答え3です。' }, links: [{ name: '発表', url: 'https://www.example.go.jp/c-main' }] },
    { ...base, id: 'syn:c-call', title: T.call, importance: 20, stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 1, label: '意見募集' }, deadline: due, links: [{ name: '募集', url: 'https://www.example.go.jp/c-call' }] },
    { ...base, id: 'syn:c-day', title: T.day, importance: 20, links: [{ name: '発表', url: 'https://www.example.go.jp/c-day' }] }
  ];
  const files = { 'updates/latest.json': { ...data.updates, items: [...syn, ...data.updates.items] } };
  for (const frame of FRAMES) {
    const where = `政策の動きのAIの札（ふだんのページ）/${frame[0]}/${frame[2]}`;
    console.log(`\n== ${where} ==`);
    const { page, done } = await openPage(R, where, frame, { files });
    await openRests(page);
    await page.evaluate(() => document.querySelectorAll('#chg-day .is-days .chg-t[aria-expanded="false"]').forEach(b => b.click()));
    await page.waitForTimeout(100);
    const r = await page.evaluate(T => {
      const tight = s => (s || '').replace(/[\s\u200b]+/g, '');
      const main = document.querySelector('[id="up-syn:c-main"]');
      const link = t => [...document.querySelectorAll('#v-updates .chg-pl')].find(a => tight(a.textContent).includes(tight(t)));
      const tagsOf = e => (e ? [...e.querySelectorAll('.up-ai')].map(x => x.textContent) : null);
      const helps = e => (e ? e.closest('.chg-pls').previousElementSibling : null);
      const call = link(T.call);
      const day = link(T.day);
      return {
        main: main && { tags: tagsOf(main.querySelector('.chg-ln')), link: !!main.querySelector('.chg-ln a.up-ai'), toggle: tight(main.querySelector('.chg-t').textContent) },
        call: call && { tags: tagsOf(call), help: !!helps(call) && helps(call).matches('.ai-help') },
        day: day && { tags: tagsOf(day), help: !!helps(day) && helps(day).matches('.ai-help') },
        all: document.querySelectorAll('#v-updates .up-ai').length
      };
    }, T);
    check(where, 'おもな発表：題のあとに札（押すと札の説明へ）。「くわしく」の読み上げの名前にも、札のことば', !!r.main && r.main.tags.join() === 'AI要約' && r.main.link && r.main.toggle === flat(`くわしく：［AI要約］${T.main}`), r.main);
    check(where, '意見募集・日ごとの発表：題のリンクの中に札。並びの前に、札の説明が1回', !!r.call && !!r.day && r.call.tags.join() === 'AI要約' && r.day.tags.join() === 'AI要約' && r.call.help && r.day.help, { call: r.call, day: r.day });
    const others = data.updates.items.filter(u => u.enriched === 'ai').length;
    if (!others) check(where, '発表元の題と、人が書いた名前には、札が付かない', r.all === 3, r.all);
    await done();
  }
}

/** 開いた中の「ウォッチする」「AIに聞く」「お金の流れで見る」 */
async function acts(R) {
  const { data, today } = R;
  const want = wantOf(data, today);
  const able = [...want.rows].filter(([, w]) => w.u && w.u.qa);
  const pick = able.find(([, w]) => w.decided && !w.line) || able[0];
  // 「AIに聞く」は、変わることが1つの動きなら題で、2つ以上の動き（消費税の法律・予算案）なら、その行の名前で聞く。2つめからの行で見る（はじめの行の名前で聞いていないことも分かる）
  const sole = able.find(([, w]) => w.u.enriched !== 'ai' && (w.u.changes || []).length === 1);
  const later = able.find(([k, w]) => w.u.enriched !== 'ai' && /~\d+$/.test(k) && w.c);
  for (const frame of FRAMES) {
    const where = `政策の動きの行のボタン/${frame[0]}/${frame[2]}`;
    console.log(`\n== ${where} ==`);
    if (!pick) {
      skip(where, 'ウォッチする・AIに聞く・お金の流れで見る', '中身の書かれた行が、データに無い');
      continue;
    }
    const [key, { u, m, c }] = pick;
    const { page, done } = await openPage(R, where, frame, { hash: '#updates/' + encodeURIComponent(u.id) });
    if (await page.locator('#shell.dock-open').count()) await page.click('.dock .icon-btn');
    const box = `[id="upb-${key}"]`;
    await page.waitForSelector(`${box} .up-acts`);
    const name = flat(c ? c.name : u.title);
    const watch = page.locator(`${box} .up-acts button`).filter({ hasText: /ウォッチ/ }).first();
    check(where, '「ウォッチする」の読み上げの名前に、行の名前がある', flat(await watch.innerText()).startsWith('ウォッチする') && flat(await watch.textContent()).includes(name), await watch.textContent());
    await watch.click();
    await page.waitForFunction(sel => [...document.querySelectorAll(`${sel} .up-acts button`)].some(b => b.getAttribute('aria-pressed') === 'true'), box, { timeout: 4000 }).catch(() => undefined);
    check(where, '押すと「ウォッチ中」に', flat(await watch.innerText()).startsWith('ウォッチ中'), await watch.innerText());
    const id = m ? m.id : u.id;
    await page.evaluate(() => (location.hash = 'watch'));
    await page.waitForSelector('section.view[data-view="watch"]');
    const listed = await page.waitForSelector(`[id="wm-${id}"]`, { timeout: 5000 }).then(() => true).catch(() => false);
    check(where, 'ウォッチの画面に、その案件がある', listed, id);
    await page.evaluate(i => (location.hash = 'updates/' + encodeURIComponent(i)), u.id);
    await page.waitForSelector(`${box} .up-acts`);
    check(where, '戻ると「ウォッチ中」のまま', flat(await watch.innerText()).startsWith('ウォッチ中'), await watch.innerText());
    for (const [label, x, by] of [
      ['変わることが1つの動きは、題で聞き、その中身で答える', sole, w => w.u.title],
      ['変わることが2つ以上の動きは、その行の名前で聞き、その行の中身だけで答える', later, w => w.c.name]
    ]) {
      if (!x) {
        skip(where, `「AIに聞く」：${label}`, 'データに無い');
        continue;
      }
      const [k, w] = x;
      if (await page.locator('#shell.dock-open').count()) await page.click('.dock .icon-btn');
      await page.evaluate(i => (location.hash = 'updates/' + encodeURIComponent(i)), k);
      const ask = page.locator(`[id="upb-${k}"] .up-acts button`, { hasText: 'AIに聞く' });
      await ask.waitFor({ timeout: 8000 }).catch(() => undefined);
      const n = await page.locator('.dock .msg.user').count();
      await ask.click();
      await page.waitForFunction(i => document.querySelectorAll('.dock .msg.user').length > i && document.querySelector('.dock .msgs').getAttribute('aria-busy') === 'false', n, { timeout: 15000 }).catch(() => undefined);
      const asked = flat(await page.locator('.dock .msg.user').last().innerText());
      const said = flat(await page.locator('.dock .msg.ai').last().innerText());
      const others = (w.u.changes || []).filter(c => c !== w.c).map(c => flat(c.name));
      check(where, `「AIに聞く」：${label}（${k}）`, asked.endsWith(flat(`質問：「${by(w)}」をわかりやすく説明して`)) && said.includes(flat(((w.c && w.c.qa) || w.u.qa).what).slice(0, 12)) && !others.some(o => said.includes(`「${o}」は、`)), { asked: asked.slice(0, 80), said: said.slice(0, 160) });
    }
    await done();
  }
}

/** 動きの一覧の行に出ている字（題・要約・発表元）と、変わること1つの字（名前・ほかの呼び方・開いた中の文） */
const rowSays = u => flat([u.title, u.summary, u.ministry].join(' '));
const changeSays = c =>
  flat([c.name, ...(c.aka || []), c.who, c.from, c.to, c.note, c.group, ...Object.values(c.qa || {}), ...(c.more || []).flatMap(f => [f.k, f.v, ...(f.list || []).flatMap(x => [x.name, x.v])])].filter(Boolean).join(' '));

/**
 * 中身のことばで見つかる：題・要約に無い、ふだんの呼び方（データの aka）で。「さがす」では、政策の動きの先頭が、その行。押すと「政策の動き」の、その行が開く。
 * 「動きの一覧」のことばの欄では、その動きが残り、題の下に、どの変わることに当たったかを言う。変わることが2つ以上ある動きは、
 * 開いた中に、変わることの全部が名前で並び、押すと、その行へ
 */
async function words(R) {
  const { data, today } = R;
  const want = wantOf(data, today);
  const shown = data.updates.items.filter(u => !u.noise);
  const all = shown.flatMap(u => (u.changes || []).map((c, i) => ({ u, c, i, key: i ? `${u.id}~${i + 1}` : u.id, one: u.changes.length === 1 })));
  // どの動きの行の字にも、ほかの動きの中身にも無いことばだけを使う（先頭と、残る行が、1つに決まる）
  const own = x => (x.c.aka || []).find(w => !shown.some(u => rowSays(u).includes(flat(w)) || (u !== x.u && (u.changes || []).some(c => changeSays(c).includes(flat(w))))));
  const onPage = x => want.rows.has(x.key);
  const picks = [
    ['2つめからの変わること', all.find(x => x.i > 0 && onPage(x) && own(x))],
    ['成立しなかった案', all.find(x => x.one && onPage(x) && want.rows.get(x.key).stop && own(x))],
    ['まとまりの中の1行', all.find(x => x.one && onPage(x) && want.rows.get(x.key).line && !want.rows.get(x.key).stop && own(x))]
  ];
  for (const frame of FRAMES) {
    const where = `政策の動きの、中身のことば/${frame[0]}/${frame[2]}`;
    console.log(`\n== ${where} ==`);
    const { page, done } = await openPage(R, where, frame, { touch: frame[0] < 1024 });
    for (const [name, x] of picks) {
      if (!x) {
        skip(where, `${name}を、ふだんの呼び方でさがす`, 'データに無い');
        continue;
      }
      const w = own(x);
      const enc = encodeURIComponent(w);
      const row = `[id="up-${x.key}"]`;
      await page.evaluate(h => (location.hash = h), 'search/' + enc);
      const first = page.locator('#v-search .sx-g:has(#sx-g-updates) .sx-row').first();
      await first.waitFor({ timeout: 15000 }).catch(() => undefined);
      const got = (await first.count()) ? await first.evaluate(li => ({ href: li.querySelector('a.k-go').getAttribute('href'), all: li.innerText })) : null;
      check(where, `${name}：「さがす」で「${w}」をさがすと、政策の動きの先頭に、その行（${x.key}）が、当たった所と一緒に出る`, !!got && got.href === '#updates/' + encodeURIComponent(x.key) && flat(got.all).includes(flat(x.i ? x.c.name : x.u.title)) && flat(got.all).includes(flat(w)), got);
      if (!got) continue;
      await first.locator('a.k-go').click();
      await page.waitForSelector(`${row} > .chg-d > *`, { timeout: 8000 }).catch(() => undefined);
      await page.waitForTimeout(400);
      const win = await windowOf(page);
      const at = await page.evaluate(sel => {
        const li = document.querySelector(sel);
        if (!li) return null;
        const b = li.querySelector('.chg-r, .chg-lr').getBoundingClientRect();
        return { top: Math.round(b.top), open: li.querySelector('.chg-t').getAttribute('aria-expanded'), h1: document.querySelector('#v-updates h1').textContent };
      }, row);
      check(where, `${name}：押すと、「政策の動き」の、その行が開いて見える所に出る`, !!at && at.open === 'true' && at.h1 === '政策の動き' && at.top >= win.top - 1 && at.top <= win.bottom, { at, win });
      // 動きの一覧の、ことばの欄
      await page.evaluate(h => (location.hash = h), 'updates/q=' + enc);
      await page.waitForFunction(id => [...document.querySelectorAll('#v-updates .feed article.up')].map(a => a.id).join() === id, `up-${x.u.id}`, { timeout: 8000 }).catch(() => undefined);
      const list = await page.locator('#v-updates .feed article.up').evaluateAll(as => as.map(a => ({ id: a.id.slice(3), in: (a.querySelector('.up-in') || {}).innerText || '' })));
      check(
        where,
        `${name}：動きの一覧を「${w}」で絞ると、その動きだけが残り、題の下に「${want.rows.get(x.key).stop ? '案の中身' : '変わること'}：「${x.c.name}」」`,
        list.length === 1 && list[0].id === x.u.id && flat(list[0].in) === flat(`${want.rows.get(x.key).stop ? '案の中身' : '変わること'}：「${x.c.name}」`),
        list
      );
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(where, `${name}：絞った一覧が、横にはみ出さない`, over <= 0, over);
      if (!x.i || !list.length) continue;
      // 開いた中：変わることの全部が、名前で並ぶ
      await page.locator('#v-updates .feed article.up button.up-h').first().click();
      const items = page.locator('#v-updates .feed article.up .up-chg > li');
      await items.first().waitFor({ timeout: 5000 }).catch(() => undefined);
      const lis = await items.evaluateAll(as => as.map(li => ({ name: (li.querySelector('.lnk, b') || {}).textContent, href: (li.querySelector('.lnk') || { getAttribute: () => null }).getAttribute('href'), h: li.querySelector('.lnk') ? Math.round(li.querySelector('.lnk').getBoundingClientRect().height) : null, say: (li.querySelector('span') || {}).textContent })));
      check(
        where,
        `${name}：開いた中に、変わること${x.u.changes.length}つが、名前と、いくらから・いくらにで並び、行のあるものは、その行へのリンク`,
        lis.length === x.u.changes.length &&
          lis.every((li, i) => {
            const c = x.u.changes[i];
            const k = i ? `${x.u.id}~${i + 1}` : x.u.id;
            return flat(li.name) === flat(c.name) && flat(li.say).includes(flat(c.to)) && (!c.from || flat(li.say).includes(flat(c.from).replace(/から$/, ''))) && li.href === (want.rows.has(k) ? '#updates/' + encodeURIComponent(k) : null);
          }),
        lis
      );
      if (frame[0] < 1024) check(where, `${name}：電話では、名前のリンクが指で押せる高さ（44px から）`, lis.every(li => li.h === null || li.h >= 43.5), lis.map(li => li.h));
      await items.nth(x.i).locator('.lnk').click();
      await page.waitForSelector(`${row} > .chg-d > *`, { timeout: 8000 }).catch(() => undefined);
      check(where, `${name}：その名前を押すと、「政策の動き」の、その行が開く`, (await page.locator(`${row} .chg-t[aria-expanded="true"]`).count()) === 1, await page.evaluate(() => decodeURIComponent(location.hash)));
    }
    await done();
  }
}

module.exports = { walk, facts, address, firstScreen, fit, files, midnight, drafts, unwritten, marks, acts, words };

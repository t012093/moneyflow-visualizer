/*
 * 段階・公募の状態・AIの札：どの画面も同じ形とことば（実データ）
 * それぞれの画面の部分（watch.stages・search.stages・updates.stages と、止まった法案の watch.stopped・home.stopped・updates.stopped）が使う。
 *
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
 *   ・進んだ日の読み上げの全文（進んだ日のいちばん多い案件）：見えている日付のうしろに「、「国会に提出」の段階に進んだ日（6月3日（水））の内容を見る」
 *   ・進めている段階のある案件（令和9年度予算など）：ウォッチの段階の線・ウォッチに足す候補の行・さがすの行・政策の動きの行と開いた中の段階の線・
 *     かんたん応答の答えで、同じことばと形（政策の動きの行も、着いた段階の先は進めているところの点）
 *   ・段階の無い発表（#watch/mof:68fcbcfd2d73）：段階の線も「次の節目」も出さず、発表であることと、その日の1行。政策の動きの行にも段階の印を出さない
 *   ・行の大きさの段階の印：段階の数だけの点（いまの段階は、段階の線と同じ形の点）と、いまの段階のことば。ことばの札は、公募の状態の札と同じ形
 *   ・「その後は？」は、どの案件でも、開いた中身のはじめの同じ所（1440px。320〜390px は、ウォッチの段階の線のところで）
 *   ・AIの札：行のほかのことば（段階・種類・分野・発表元）と形がちがう（細いふちの丸い札は、AIの札だけ）
 */
const cases = require('../../lib/cases.cjs');
const { BASE, check, skip, stopOf, fontsSettled } = require('../../lib/kit.cjs');
/** 見る大きさと色（段階の形） */
const STAGE_FRAMES = [
  [1440, 'light'],
  [390, 'dark']
];
/** 見る大きさと色（審議が止まった法案） */
const STOP_FRAMES = [
  [320, 'light'],
  [320, 'dark'],
  [1440, 'light'],
  [1440, 'dark']
];

/** 案件ごとの、データから組み直した段階（want）と、見る案件・動き。データに無いものは作る。えらぶのは1回だけ */
let facts = null;
function stageFacts(R) {
  if (facts) return facts;
  const { data, today } = R;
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
  /** 案件と同じ段階にある、案件の動き（ups）と、そのうちのいちばん新しいもの（top） */
  const newestOf = going => {
  const m = staged.find(x => x.id === going.id) || goingC.item;
  const ups = [m.id, ...(m.updateIds || [])].map(id => upById.get(id)).filter(u => u && !u.noise && u.stage && u.stage.index === going.at && u.stage.steps.join() === m.steps.join());
  const top = ups.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
    return { ups, top };
  };
  /** 止まったことを記録した出来事のある、審議が止まった法案（撤回・廃案は、出来事の無いものがあるので除く） */
  const recordedStops = staged.filter(m => {
    const s = stopOf(m);
    return s && s.idx != null && !/撤回|廃案/.test(s.label);
  });
  // 止まった印（stop）のあるものを先に（画面が印のことばで言うことを見るため）
  const stopped = recordedStops.find(m => (m.stop || '').trim()) || recordedStops[0];
  const sw = stopped ? want.find(w => w.id === stopped.id) : null;
  return (facts = {
    upById, staged, want, stageOf, dotsOf, newestOf, going, goingC, goingW, BARE0, BARE, bare, bareC, recordedStops, stopped, sw
  });
}

/** 作った場合で見ることを、同じ場所とことばでは1回だけ言う（いくつかの部分が、同じ案件・同じ動きを見る） */
const told = new Set();
const ranOnce = (where, label, ...rest) => {
  if (told.has(where + label)) return;
  told.add(where + label);
  cases.ran(where, label, ...rest);
};

/**
 * 実データの、その大きさ・色の新しい文脈とページ（まだ何も開いていない）。案件のデータが無ければ、そう言って null。
 * 作った場合で見るあいだは、ページが入れかわる（useCase）ので、onPage で受けとる。終わりは done()
 */
async function openStages(R, [width, scheme]) {
  const { browser, NOW_MS } = R;
  const { want } = stageFacts(R);
  const where = `段階と札の形/${width}/${scheme}`;
  console.log(`\n== ${where} ==`);
  if (!want.length) {
    skip(where, '実データのどの案件も、段階の線がデータの読み方とそろう', '案件のデータ（matters.json）が無い');
    return null;
  }
  let follow = () => undefined;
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
   * ウォッチした（watch が無ければ、何もウォッチしていない）画面（view。言わなければウォッチ）を開き、確かめのあいだ page をそのページにする。返す関数でもどす
   */
  const useCase = async (files, watch, view = 'watch') => {
    const c = await cases.open(browser, BASE, { files, options: { viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' } });
    listen(c.page);
    if (watch)
      await c.context.addInitScript(([matters, seen]) => {
        if (!localStorage.getItem('yukue.watch')) localStorage.setItem('yukue.watch', JSON.stringify({ matters, conds: [], deadlines: [], follow: [], seen }));
      }, [watch.map(m => ({ id: m.id, cur: m.cur, title: m.title })), new Date(NOW_MS).toISOString()]);
    await c.page.goto(BASE + '#' + view);
    await c.page.waitForSelector(`section.view[data-view="${view}"]`);
    page = c.page;
    follow(page);
    await closeDock();
    if (watch && view === 'watch') {
      await page.waitForSelector(`li[id="wm-${watch[0].id}"] ol.life`, { timeout: 15000 }).catch(() => undefined);
      await fontsSettled(page);
    }
    return async () => {
      await c.context.close();
      page = mainPage;
      follow(page);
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
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { where, page, onPage: fn => (follow = fn), useCase, closeDock, markOf, done };
}

/**
 * 止まった法案にだけ、候補の印（top）を付けた案件のファイルで、新しい文脈とページ（まだ何も開いていない）。file.dropStop を true に
 * すると、止まった印（stop）を抜いて渡す（印の無い前のファイル）。終わりは done()
 */
async function openStopped(R, where, [width, scheme]) {
  const { browser } = R;
  const { stopped } = stageFacts(R);
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
  const file = { dropStop: false };
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (!stopped || !url.endsWith('/data/matters.json')) return route.continue();
    const res = await route.fetch();
    const j = await res.json();
    j.items = j.items.map(x => {
      const { top, stop, ...rest } = x;
      const kept = file.dropStop || stop === undefined ? rest : { ...rest, stop };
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
  /** #watch/<id> の、まだウォッチしていない案件の行（開いた形） */
  const openPreview = async id => {
    await page.goto(BASE + '#watch/' + encodeURIComponent(id));
    await page.waitForSelector(`li[id="wa-${id}"] ol.life`, { timeout: 15000 });
    await closeDock();
    await fontsSettled(page);
    return `li[id="wa-${id}"]`;
  };
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { page, file, closeDock, wide, openPreview, done };
}

module.exports = { STAGE_FRAMES, STOP_FRAMES, stageFacts, ranOnce, openStages, openStopped };

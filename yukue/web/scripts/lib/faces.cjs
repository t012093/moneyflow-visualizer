/*
 * 画面の確かめ（scripts/browser-check*.cjs）を、いつも「サイトの書体が入った状態」で測るための、共通の準備。
 *
 * 画面は、書体（Zen Kaku Gothic New・Outfit）を、最初の画面が出てデータの読み込みが落ち着いてから
 * 0.5秒あとに読みはじめる（src/main.tsx・App.tsx の onReady、src/data/load.ts の QUIET_MS）。書体は、文字の範囲ごとの
 * 小さなファイルで、届いたものから順に入り、そのたびに字の幅と行の高さが変わる。何もしないで測ると、測った値が
 * 「代わりの書体」「書体が半分届いたところ」「サイトの書体」のどれになるかが、機械の速さしだいになる。
 *
 * そこで、測る状態を1つに決める。サイトの書体が入った状態（標準）：
 *   1. ビルドの書体のスタイルシート（assets/fonts-*.css）を、確かめのはじめに1回だけ見つける（discover。ブラウザーの中で読む。
 *      *.localhost の画面は Node からは引けないため）
 *   2. 画面のページ（そのビルドの index だけ。about:blank や、ほかのページには入れない）に、文書のはじめからそのスタイルシートを入れる
 *      （init script）。画面があとで自分で読みに行くときは、同じ href の link があるので、もう1つは足さない（Vite の preload の決まり）。
 *      開発サーバーの部品だけのページには、ビルドの同じスタイルシートを、そのページと同じ場所から渡す（prepare の pages。
 *      書体を取りに行っているあいだに文脈やブラウザーを閉じたら、その書体は黙って捨てる。届く速さで結果が変わらないように）
 *   3. 測る前に、毎回そろえる（settle）：レイアウトを確定させて（足りない書体の読み込みが始まる）、document.fonts.ready を待つ。
 *      status が 'loaded' のままになるまでくり返す。書体が届いたあとは、画面がそれに合わせて描き直す（ResizeObserver・
 *      document.fonts.ready を待つ部品）まで、届いたときから2コマと2つの仕事を待つ（測る前にもう済んでいれば、待たない）。
 *      Playwright の測る呼び出し（evaluate・$eval・$$eval・evaluateAll・boundingBox・screenshot）が、測る前に自分で呼ぶ
 *      （ここで1回だけ差しかえる）。あとから足した確かめも、書きかえずにこの状態で測る
 *   4. 見張り（guard）：画面が出た文書ごとに1回、サイトの書体が使われていることを確かめる
 *      （スタイルシートが読めた・書体がある・status が 'loaded'・読み込み中も失敗もない・本文の書体の面が1つ以上読めている・
 *      見えている文字の書体がそろっている（document.fonts.check））。そろっていなければ失敗に数える。そろっていた文書は、
 *      確かめの件数には入れず、その数を終わりの行（report）で言う（測る呼び出しが、文書が描かれたあとに来るかどうかは
 *      機械の速さしだいで、数えると、同じ確かめでも回ごとに件数が変わるため。終わりに、測った文書が1つ以上あったことを1件に数える）。
 *      そのあとも、測る前にそろっていなければ失敗に数える。
 *      準備した場所（bases・pages）に無い画面を、サイトの書体の文脈で開いたら、文書ごとに1回、失敗に数える（黙って代わりの書体で測らない）
 * 書体を入れないビルド（VITE_YUKUE_FONTS=none）では、スタイルシートが無いことをはじめに1回言い、代わりの書体のまま測る
 * （見張りは「書体が1つも無い」を確かめる）。
 *
 * ブロックごとに、ほかの状態をえらべる（browser.newContext の faces。えらんだブロックには、なぜかを1行で書く）：
 *   'site'（既定）……… 上のとおり
 *   'first-visit' …… 何もしない（初めて開いたときのまま）。書体の読み込みそのもの（取りに行く時期・CSS の大きさ）を確かめるブロック、
 *                      自分で書体を止めるブロック、書体がもともと届かないページ（画面のスクリプトが届かない・部品だけのページの読み込み中）用。
 *                      測るなら、そのブロックが自分で書体を止めて、決まった状態にする
 *   'fallback' ……… 書体のスタイルシートを空の CSS で答える（書体は1つも届かない）。代わりの書体で測る確かめ
 *                      （各画面のはみ出しの見回りをもう一度・データが届く前と後で位置をくらべる読み込みのブロック・
 *                      データを待っているあいだの画面。画面は、データが落ち着くまで書体を読まない）用。
 *                      fallbackProof(page, where) で、書体が届いていないことを確かめる
 * Playwright は、呼ぶスクリプトが require したものを、そのまま使う（ここでは require しない。依存は増やさない）。
 */

/** 状態の名前 */
const MODES = ['site', 'first-visit', 'fallback'];
/**
 * そろうのを待つ上限（ミリ秒）。書体が届かないまま止まって、確かめが終わらない、ということがないように。
 * 合否を時間では決めない（ここまで来たら、そろわなかったとして失敗に数える）
 */
const SETTLE_LIMIT_MS = 30000;

const noQuery = u => String(u).replace(/[?#].*$/, '');
const withSlash = u => (u.endsWith('/') ? u : u + '/');
const nameOf = u => noQuery(u).replace(/^.*\//, '');

/**
 * ビルドの書体のスタイルシートを見つける。スクリプトを止めた文脈で index.html だけを開き、
 * 画面のスクリプトがあとで読むスタイルシート（Vite が import のために書く "./fonts-….css"）のうち、@font-face のあるものを返す。
 * index.html が自分で読むスタイルシートに @font-face があれば、それは linked（どのページにも、はじめからある）
 */
async function discover(newContext, base) {
  const context = await newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    const res = await page.goto(base);
    if (!res || !res.ok()) throw new Error(`書体のスタイルシートをさがせません：${base} が答えません（${res ? res.status() : '応答なし'}）`);
    return await page.evaluate(async () => {
      const text = async u => {
        const r = await fetch(u);
        if (!r.ok) throw new Error(`${u}: ${r.status}`);
        return r.text();
      };
      const faced = async u => /@font-face/.test(await text(u));
      const linked = [];
      for (const l of document.querySelectorAll('link[rel="stylesheet"][href]')) if (await faced(l.href)) linked.push(l.href);
      const scripts = [...document.querySelectorAll('script[type="module"][src], link[rel="modulepreload"][href]')].map(e => e.src || e.href);
      const found = new Set();
      for (const src of scripts) {
        const js = await text(src);
        // Vite は、import のあとで読むファイルを、スクリプトの場所からの相対で書く（ページからの相対のこともあるので、両方を見る）
        for (const m of js.matchAll(/["'`]([^"'`\s]+?\.css)["'`]/g)) for (const from of [src, document.baseURI]) found.add(new URL(m[1], from).href);
      }
      const sheets = [];
      for (const u of found) if (!linked.includes(u) && (await faced(u).catch(() => false))) sheets.push(u);
      return { linked, sheets };
    });
  } finally {
    await context.close();
  }
}

/**
 * 画面のページに、文書のはじめから書体を入れる（init script。ページの中で動く）。
 * 画面のページかどうかは、場所（origin と path）で決める。ほかのページ（about:blank など）には何もしない
 */
function inject(entries) {
  const here = location.origin + location.pathname;
  const hit = entries.find(e => (e.base ? here === e.base || here === e.base + 'index.html' : here === e.page));
  if (!hit) return;
  const st = { id: Math.random().toString(36).slice(2), sheets: hit.sheets.length + hit.linked, links: [], done: 0, calm: 0, calming: null, checked: false };
  // 時計を差しかえる確かめ（clock.install）でも、そろえるときは本物のコマを待つ（この init script は、時計の差しかえより先に動く）
  st.raf = window.requestAnimationFrame.bind(window);
  Object.defineProperty(window, '__ykFaces', { value: st, enumerable: false });
  // 書体が届いたら、画面がそれに合わせて描き直すまで待つ。ResizeObserver は次のコマのレイアウトのあとに知らせ、
  // そこで次のコマに測り直しを頼む部品もある（お金の流れの図：components/flow/useColumn.ts）。React の描き直しは、そのあとの仕事（MessageChannel）。
  // そこで、2コマ待ってから、仕事を2つ待つ（1つ目は、そのコマで頼まれた描き直しより先に並ぶので、2つ目で追い越されないようにする）。
  // 届いたときから数えはじめるので、測る前にもう済んでいれば、そろえるときには待たない（calm は、待ち終えた届いた回数）
  const hop = () =>
    new Promise(r => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => r();
      ch.port2.postMessage(0);
    });
  st.calmDown = () =>
    st.calming ||
    (st.calming = (async () => {
      while (st.calm !== st.done) {
        const upTo = st.done;
        for (let i = 0; i < 2; i++) await new Promise(r => st.raf(() => r()));
        for (let i = 0; i < 2; i++) await hop();
        st.calm = upTo;
      }
      st.calming = null;
    })());
  document.fonts.addEventListener('loadingdone', () => {
    st.done++;
    st.calmDown();
  });
  if (!hit.sheets.length) return;
  const add = () => {
    if (!document.head) return false;
    for (const href of hit.sheets) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = href;
      l.setAttribute('blocking', 'render');
      l.setAttribute('data-yk-faces', '');
      st.links.push(new Promise(r => {
        l.addEventListener('load', () => r('loaded'));
        l.addEventListener('error', () => r('error'));
      }));
      document.head.appendChild(l);
    }
    return true;
  };
  if (!add()) {
    const mo = new MutationObserver(() => {
      if (add()) mo.disconnect();
    });
    mo.observe(document, { childList: true, subtree: true });
  }
}

/** 測る前にそろえる（ページの中で動く）。そろったあとの様子を返す（見張りに使う） */
async function settleInPage() {
  const st = window.__ykFaces;
  const links = st ? await Promise.all(st.links) : [];
  let rounds = 0;
  let waited = 0;
  while (rounds < 50) {
    rounds++;
    // レイアウトを確定させる。足りない書体（まだ出していない文字の範囲）の読み込みは、ここで始まる
    void document.documentElement.offsetHeight;
    if (document.fonts.status !== 'loaded') {
      await document.fonts.ready;
      continue;
    }
    // 書体が届いたあと、画面がまだ描き直していなければ、描き直すまで待つ（inject の calmDown）。待ったら、もう一度はじめから
    if (!st || st.calm === st.done) break;
    waited++;
    await st.calmDown();
  }
  const app = !!st;
  const rendered = !!document.querySelector('#root > :not(.boot)');
  const faces = [...document.fonts];
  const unq = s => s.trim().replace(/^["']|["']$/g, '');
  const ui = document.body ? unq(getComputedStyle(document.body).fontFamily.split(',')[0] || '') : '';
  const out = {
    app,
    id: st ? st.id : null,
    hash: location.hash,
    sheets: st ? st.sheets : 0,
    links,
    rendered,
    size: document.fonts.size,
    status: document.fonts.status,
    loading: faces.filter(f => f.status === 'loading').length,
    error: faces.filter(f => f.status === 'error').map(f => `${unq(f.family)} ${f.weight} ${f.unicodeRange.slice(0, 24)}`).slice(0, 3),
    ui,
    uiLoaded: faces.filter(f => unq(f.family) === ui && f.status === 'loaded').length,
    rounds,
    waited,
    full: false,
    uncovered: []
  };
  // 画面が出ているのに準備の印が無い（bases・pages に無い場所から開いた画面。書体は入らない）：文書ごとに1回だけ知らせる
  if (!st && rendered && !window.__ykFacesUnlisted) {
    Object.defineProperty(window, '__ykFacesUnlisted', { value: true, enumerable: false });
    out.full = true;
    out.at = location.origin === 'null' ? location.href.slice(0, 80) : location.origin + location.pathname;
  }
  // 画面が出た文書では、1回だけ、見えている文字の書体がそろっているかも見る。文字ごとに、その文字に使う書体（家族と太さ）で
  // document.fonts.check を呼び、false なら、その文字の範囲を受けもつ書体のうち、読めたものが1つでもあるかを見る
  // （check は、範囲が重なる書体（たとえば「−」は latin-ext と日本語の範囲の両方にある）のすべてが読めていないと false になる。
  // 画面は、先に見つかった1つで描くので、もう一方は読まないことがある）
  if (st && rendered && !st.checked) {
    st.checked = true;
    out.full = true;
    if (st.sheets) {
      const span = r => {
        const [a, b] = r.trim().replace(/^U\+/i, '').split('-');
        if (b) return [parseInt(a, 16), parseInt(b, 16)];
        return [parseInt(a.replace(/\?/g, '0'), 16), parseInt(a.replace(/\?/g, 'F'), 16)];
      };
      const byFamily = new Map();
      for (const f of faces) {
        const k = unq(f.family);
        if (!byFamily.has(k)) byFamily.set(k, []);
        byFamily.get(k).push({ f, w: parseInt(f.weight, 10) || 400, ranges: f.unicodeRange.split(',').map(span) });
      }
      // CSS の決まりで、その太さに使う書体の太さをえらぶ（無い太さは近いもの）
      const pick = (list, want) => {
        const ws = [...new Set(list.map(x => x.w))];
        const up = ws.filter(x => x >= want).sort((a, b) => a - b);
        const down = ws.filter(x => x < want).sort((a, b) => b - a);
        if (want > 500) return up[0] ?? down[0];
        if (want < 400) return ws.filter(x => x <= want).sort((a, b) => b - a)[0] ?? ws.filter(x => x > want).sort((a, b) => a - b)[0];
        return up.filter(x => x <= 500)[0] ?? down[0] ?? up[0];
      };
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n = 0;
      while (w.nextNode() && n < 200 && out.uncovered.length < 5) {
        const t = w.currentNode;
        const s = t.textContent.trim();
        const el = t.parentElement;
        if (!s || !el || el.closest('option,script,style,noscript,template') || !el.checkVisibility()) continue;
        n++;
        const cs = getComputedStyle(el);
        const family = cs.fontFamily.split(',').map(unq).find(x => byFamily.has(x));
        if (!family) continue;
        const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} "${family}"`;
        const list = byFamily.get(family);
        const weight = pick(list, parseInt(cs.fontWeight, 10) || 400);
        const missing = [...new Set(s)].filter(ch => {
          if (/\s/.test(ch)) return false;
          try {
            if (document.fonts.check(font, ch)) return false;
          } catch {
            return false;
          }
          const cp = ch.codePointAt(0);
          const cover = list.filter(x => x.w === weight && x.ranges.some(([a, b]) => cp >= a && cp <= b));
          return cover.length > 0 && !cover.some(x => x.f.status === 'loaded');
        });
        if (missing.length) out.uncovered.push(`${el.tagName.toLowerCase()}「${s.slice(0, 12)}」${font}：${missing.slice(0, 6).join('')}`);
      }
      out.sampled = n;
    }
  }
  return out;
}

/**
 * 準備する。ブラウザーを起動したすぐあとに1回呼ぶ。
 *   bases：画面のビルドの場所（'http://…/'。複数のビルドを確かめるときは全部）
 *   pages：画面のビルドではないが、画面の部品を出すページ（開発サーバー）。{ url, from }（from は、書体のスタイルシートを借りる
 *          画面のビルドの場所。bases にも入れる）
 *   check：確かめを数える関数（check(where, label, ok, detail)）
 *   skip：見られなかった確かめを言う関数（skip(where, label, why)。無ければ、ここで覚えて report で並べる）
 * 返すもの：settle(page)・served(base)・fallbackProof(page, where)・report()
 */
async function prepare(browser, { bases = [], pages = [], check, skip } = {}) {
  if (typeof check !== 'function') throw new Error('faces.prepare：check を渡してください');
  const plain = browser.newContext.bind(browser);
  const stats = { documents: 0, bare: 0, settled: 0, waited: 0, ms: 0, contexts: { site: 0, 'first-visit': 0, fallback: 0 }, answered: 0, dropped: 0 };
  const skipped = [];
  let saidNone = false;
  const say = (where, label, why) => {
    if (skip) return skip(where, label, why);
    skipped.push(`[${where}] ${label}（${why}）`);
    console.log(`  見ない  ${label}（${why}）`);
  };

  const entries = [];
  for (const base of [...new Set(bases.filter(Boolean).map(withSlash))]) {
    const d = await discover(plain, base);
    entries.push({ base, sheets: d.sheets, linked: d.linked.length });
    if (d.linked.length) console.log(`書体：${base} は、index.html が書体のスタイルシートを自分で読む（${d.linked.map(nameOf).join('・')}）`);
    if (d.sheets.length) console.log(`書体：${base} の書体のスタイルシート ${d.sheets.map(nameOf).join('・')} を、画面のページに文書のはじめから入れて、サイトの書体で測ります`);
    else if (!d.linked.length) console.log(`！！ 書体：${base} には書体のスタイルシートがありません（VITE_YUKUE_FONTS=none のビルド）。代わりの書体のまま測ります`);
  }
  const allSheets = new Set(entries.flatMap(e => e.sheets.map(noQuery)));
  const isSheet = url => allSheets.has(noQuery(url));
  // 画面のビルドではないページ（開発サーバーの部品だけのページ）には、from のビルドの書体のスタイルシートを、そのページと同じ場所
  // （origin + '/__yk-faces/'）から渡す。中身は from のビルドから取って答える（開発サーバーが node_modules の外の書体を出せるか、
  // ほかの場所からの書体を許すか（CORS）に左右されない。読む人と同じ、ビルドの書体）
  const proxies = [];
  for (const p of pages) {
    const from = entries.find(e => e.base === withSlash(p.from || ''));
    if (!from) throw new Error(`faces.prepare：pages の from（${p.from}）を bases にも入れてください`);
    const prefix = new URL(p.url).origin + '/__yk-faces/';
    const dirs = [...new Set(from.sheets.map(s => noQuery(s).replace(/[^/]*$/, '')))];
    if (dirs.length > 1) throw new Error(`faces.prepare：書体のスタイルシートが2つ以上の場所にあります（${dirs.join('・')}）`);
    if (dirs.length && !proxies.some(x => x.prefix === prefix)) proxies.push({ prefix, dir: dirs[0] });
    entries.push({ page: noQuery(p.url), sheets: from.sheets.map(s => prefix + nameOf(s)), linked: 0 });
    if (dirs.length) console.log(`書体：${noQuery(p.url)} は画面の部品だけのページなので、${from.base} の書体のスタイルシートを、文書のはじめから入れます`);
  }
  const isProxied = url => proxies.some(x => url.startsWith(x.prefix));
  /** 代わりの書体で確かめるときに、空で答えるスタイルシート（画面のビルドのページだけ） */
  const sheetsOf = url => {
    const here = noQuery(url);
    const e = entries.find(x => x.base && (here === x.base || here === x.base + 'index.html'));
    return e ? e.sheets : [];
  };

  /* Playwright の型（測る呼び出しを差しかえる先）は、いま作ったページからとる */
  const probe = await plain();
  const probePage = await probe.newPage();
  const P = {
    Context: Object.getPrototypeOf(probe),
    Page: Object.getPrototypeOf(probePage),
    Frame: Object.getPrototypeOf(probePage.mainFrame()),
    Locator: Object.getPrototypeOf(probePage.locator('html'))
  };
  await probe.close();
  if (P.Frame.__ykFaces) throw new Error('faces.prepare は1回だけ呼んでください');
  const origEvaluate = P.Frame.evaluate;
  const origRoute = P.Context.route;

  /* 文脈ごとの状態 */
  const modeOf = new WeakMap();
  const answeredIn = new WeakMap();
  const wrapped = new WeakMap();
  // 閉じはじめた文脈（ブラウザーを閉じはじめたら、どの文脈も）。閉じる前に印をつける（閉じる呼び出しを、ここで差しかえる）
  const closing = new WeakSet();
  let ending = false;
  const closeBrowser = browser.close.bind(browser);
  browser.close = (...args) => {
    ending = true;
    return closeBrowser(...args);
  };
  browser.newContext = async (options = {}) => {
    const { faces: mode = 'site', ...rest } = options || {};
    if (!MODES.includes(mode)) throw new Error(`faces は ${MODES.join('・')} のどれか（${mode}）`);
    const context = await plain(rest);
    modeOf.set(context, mode);
    stats.contexts[mode]++;
    const close = context.close.bind(context);
    context.close = (...args) => {
      closing.add(context);
      return close(...args);
    };
    if (mode === 'site') {
      await context.addInitScript(inject, entries);
      for (const x of proxies)
        await origRoute.call(context, u => u.href.startsWith(x.prefix), async route => {
          try {
            const response = await route.fetch({ url: x.dir + noQuery(route.request().url()).slice(x.prefix.length) });
            return await route.fulfill({ response });
          } catch (e) {
            // 書体を取りに行っているあいだに文脈を閉じたなら、その書体はもう要らない（黙って終える）。ほかの失敗は、そのまま投げる
            if (!closing.has(context) && !ending) throw e;
            stats.dropped++;
            return undefined;
          }
        });
    }
    if (mode === 'fallback' && allSheets.size) {
      answeredIn.set(context, 0);
      await origRoute.call(context, u => isSheet(u.href), route => {
        answeredIn.set(context, answeredIn.get(context) + 1);
        stats.answered++;
        return route.fulfill({ status: 200, contentType: 'text/css', body: '/* 書体を空で答える（scripts/lib/faces.cjs） */' });
      });
    }
    return context;
  };

  const isSite = page => !!page && !page.isClosed() && modeOf.get(page.context()) === 'site';

  /** 見張り：画面が出た文書ごとに1回数え、そのあとは、そろっていなかったときだけ失敗に数える */
  const judge = (page, r) => {
    if (r && !r.app && r.rendered && r.full) {
      // サイトの書体の文脈で、準備した場所ではない画面を開いた。黙って代わりの書体で測ることになるので、失敗に数える
      const vp = page.viewportSize();
      check(
        `書体 ${vp ? vp.width + 'px ' : ''}${r.hash || '#'}`,
        `サイトの書体の文脈で開いた画面は、準備した場所のもの（${r.at} は faces.prepare の bases（部品だけのページは pages）に入っていない：そこに入れるか、このブロックの faces をえらぶ）`,
        false,
        r.at
      );
      return;
    }
    if (!r || !r.app || !r.rendered) return;
    const none = r.sheets === 0;
    const ok = none
      ? r.size === 0
      : r.links.every(x => x === 'loaded') && r.size > 0 && r.status === 'loaded' && r.loading === 0 && r.error.length === 0 && r.uiLoaded > 0 && r.uncovered.length === 0;
    if (r.full) stats[none ? 'bare' : 'documents']++;
    // そろっていた文書は数えるだけ（確かめの件数には入れない。ファイルのはじめの 4. のとおり）
    if (ok) return;
    const vp = page.viewportSize();
    check(
      `書体 ${vp ? vp.width + 'px ' : ''}${r.hash || '#'}`,
      none ? '書体のスタイルシートが無いビルド：書体は1つも無く、代わりの書体で測っている' : '測る前に、サイトの書体がそろっている（スタイルシートが読めた・本文の書体が入った・見えている文字の書体がそろった・読み込み中も失敗もない）',
      ok,
      ok ? undefined : { size: r.size, status: r.status, links: r.links, loading: r.loading, error: r.error, ui: r.ui, uiLoaded: r.uiLoaded, uncovered: r.uncovered }
    );
  };

  /** 測る前にそろえる。サイトの書体の文脈のページだけ（ほかの文脈では何もしない） */
  async function settle(page) {
    if (!isSite(page)) return null;
    for (let i = 0; i < 3; i++) {
      let timer;
      const limit = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('limit'), { limit: true })), SETTLE_LIMIT_MS);
        timer.unref();
      });
      const t0 = Date.now();
      try {
        const r = await Promise.race([origEvaluate.call(page.mainFrame(), settleInPage), limit]);
        stats.ms += Date.now() - t0;
        stats.settled++;
        stats.waited += r.waited;
        judge(page, r);
        return r;
      } catch (e) {
        if (e && e.limit) {
          const vp = page.viewportSize();
          check(`書体 ${vp ? vp.width + 'px' : ''}`, `測る前に、サイトの書体がそろう（${SETTLE_LIMIT_MS / 1000}秒たってもそろわない）`, false, page.url());
          return null;
        }
        // ページが移っている途中なら、移った先でそろえ直す。閉じたページは、そのまま（測る呼び出しが自分で失敗を言う）
        if (page.isClosed() || !/Execution context was destroyed|navigation|Cannot find context/i.test(String(e && e.message))) return null;
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }

  /* 測る呼び出しを、1回だけ差しかえる：サイトの書体の文脈のページなら、測る前にそろえる */
  const measure = (proto, name, pageOf) => {
    const orig = proto[name];
    proto[name] = async function (...args) {
      const page = pageOf(this);
      if (isSite(page)) await settle(page);
      return orig.apply(this, args);
    };
  };
  for (const name of ['evaluate', '$eval', '$$eval']) measure(P.Frame, name, f => f.page());
  for (const name of ['evaluate', 'boundingBox', 'screenshot']) measure(P.Locator, name, l => l.page());
  measure(P.Page, 'screenshot', p => p);
  P.Frame.__ykFaces = true;

  /*
   * 確かめが足した通り道（route('**\/*', … continue) や、ほかの場所を止める abort など）が、ここで足した通り道より先に
   * 書体を受けとってしまわないように、その通り道では、次のものだけを、ここで足した通り道へ回す（route.fallback）：
   *   代わりの書体の文脈：書体のスタイルシート（空で答える）。サイトの書体の文脈：部品だけのページに渡す書体（/__yk-faces/）
   */
  const skipFor = { fallback: isSheet, site: proxies.length ? isProxied : null };
  const pass = (mode, handler) => {
    if (typeof handler !== 'function' || !skipFor[mode]) return handler;
    if (!wrapped.has(handler)) wrapped.set(handler, {});
    const w = wrapped.get(handler);
    if (!w[mode]) w[mode] = (route, request) => (skipFor[mode](request.url()) ? route.fallback() : handler(route, request));
    return w[mode];
  };
  for (const [proto, ctxOf] of [[P.Context, c => c], [P.Page, p => p.context()]]) {
    const route = proto.route;
    const unroute = proto.unroute;
    proto.route = function (url, handler, options) {
      return route.call(this, url, pass(modeOf.get(ctxOf(this)), handler), options);
    };
    proto.unroute = function (url, handler) {
      const w = handler && wrapped.get(handler);
      const mode = modeOf.get(ctxOf(this));
      return unroute.call(this, url, w && w[mode] ? w[mode] : handler);
    };
  }

  return {
    settle,
    /** そのビルドが書体を配っているか（書体のスタイルシートがあるか。VITE_YUKUE_FONTS=none のビルドでは false） */
    served(base) {
      const e = entries.find(x => x.base === withSlash(String(base)));
      if (!e) throw new Error(`faces.served：${base} は bases に入っていません`);
      return e.sheets.length + e.linked > 0;
    },
    /**
     * 代わりの書体の文脈で、書体が1つも届いていないことを確かめる。画面が自分で読むのと同じスタイルシートを、ここでも読み
     * （読み終わるまで待つ。時間では待たない）、空で答えたこと・書体が1つも無いことを見る
     */
    async fallbackProof(page, where) {
      const context = page.context();
      if (modeOf.get(context) !== 'fallback') throw new Error(`fallbackProof は faces: 'fallback' の文脈で呼んでください（${where}）`);
      const sheets = sheetsOf(page.url()) || [];
      const r = await page.evaluate(async sheets => {
        const res = [];
        for (const href of sheets) {
          const l = document.createElement('link');
          l.rel = 'stylesheet';
          l.href = href;
          res.push(await new Promise(ok => {
            l.addEventListener('load', () => ok('loaded'));
            l.addEventListener('error', () => ok('error'));
            document.head.appendChild(l);
          }));
        }
        void document.documentElement.offsetHeight;
        await document.fonts.ready;
        return { res, size: document.fonts.size, status: document.fonts.status, family: getComputedStyle(document.body).fontFamily.split(',')[0] };
      }, sheets);
      const answered = answeredIn.get(context) || 0;
      if (!sheets.length && !saidNone) {
        saidNone = true;
        say(where, '代わりの書体：書体のスタイルシートを空で答えたこと（どの代わりの書体の確かめでも）', '書体のスタイルシートが無いビルドなので、空で答えるものが無い。書体が1つも無いことだけを見る');
      }
      check(where, '代わりの書体：書体のスタイルシートを空で答え、書体は1つも届いていない', r.size === 0 && (!sheets.length || answered > 0), { ...r, answered });
    },
    /** 終わりに1回：どの状態で何回測ったか（と、見られなかった確かめ）。サイトの書体の文脈を開いたなら、測った文書が1つ以上あったか */
    report() {
      const c = stats.contexts;
      if (c.site) check('書体', `サイトの書体の文脈で開いた画面を、書体をそろえて測った（測った文書 ${stats.documents + stats.bare}）`, stats.documents + stats.bare > 0, stats);
      console.log(
        `書体：サイトの書体で測った文書 ${stats.documents}${stats.bare ? `・書体の無いビルドで（代わりの書体で）測った文書 ${stats.bare}` : ''}（測る前にそろえた回数 ${stats.settled}・あわせて ${(stats.ms / 1000).toFixed(1)} 秒、書体が届いたあと描き直しを待った回数 ${stats.waited}）／` +
          ` 文脈 サイトの書体 ${c.site}・代わりの書体 ${c.fallback}（スタイルシートを空で答えた回数 ${stats.answered}）・初めて開いたときのまま ${c['first-visit']}` +
          (stats.dropped ? `／ 部品だけのページで、取りに行っているあいだに文脈を閉じて捨てた書体 ${stats.dropped}` : '')
      );
      if (skipped.length) {
        console.log(`！！ 書体について見られなかった確かめ ${skipped.length} 件（失敗には数えない）：`);
        for (const s of skipped) console.log('  - ' + s);
      }
    }
  };
}

module.exports = { prepare, MODES };

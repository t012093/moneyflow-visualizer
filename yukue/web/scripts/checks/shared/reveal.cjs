/*
 * 1件を見せる動き（components/reveal.ts）が止まる位置。updates.pointed・updates.place・updates.wheel と、updates.reveal・find.reveal・
 * watch.reveal が使う。
 */
const { BASE, check } = require('../../lib/kit.cjs');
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
const holdFonts = async (F, context, page) => {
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

// 1件を見せる動きが止まる位置（政策の動き・「この動き」の節・制度・補助金・ウォッチの案件）。ホームからアドレスで来たときと、
// アドレスを開いたとき。3つの大きさで、動きを減らす設定は大きさごとに入れかえる。見せるものは、その日のデータからえらぶ
// kinds は、画面の部分がそれぞれ渡す（updates.reveal・find.reveal・watch.reveal）：name、addr（アドレス）、sel（見せる要素）、focus（見せた
// 要素にフォーカスも移すか）。grantFile は、受付中の補助金を作ったときの、そのファイルの中身
async function revealStops(R, where, kinds, grantFile = null) {
  const { browser, F } = R;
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
        fonts = await holdFonts(F, context, page);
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

module.exports = { restOf, restAt, framesOf, holdFonts, pressWithLateFonts, revealStops };

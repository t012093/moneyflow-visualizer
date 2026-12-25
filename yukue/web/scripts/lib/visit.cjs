/*
 * 1つの大きさ・色（1440/light など）で、1つの部分を見るあいだの、画面と道具。scripts/checks/<部分>.cjs の walk… が、v として受けとる。
 *
 * v には、データときょうの日付（browser-check.cjs の R：data・today・visible・deepViews など）も入っている。
 *
 * どの walk も、はじめに v.open() を呼ぶ：何も保存していない新しい文脈でホームを開く（ほかの部分が残したものに頼らない）。設定や
 * ウォッチがある所から始める部分は、保存しておくものを渡す（v.open({ 'yukue.profile': SAVED.biz }) など）。
 * 作った場合で見る確かめ（v.caseOf）のある walk は、ページが入れかわるので、v.onPage で受けとる：
 *   let page = await v.open();
 *   v.onPage(p => (page = p));
 * 終わりの「コンソールにエラーや警告がない」と、文脈を閉じるのは、browser-check.cjs が v.close() でする。
 */
const fs = require('fs');
const path = require('path');
const cases = require('./cases.cjs');
const { STEP } = require('./steps.cjs');
const { BASE, SHOTS, check } = require('./kit.cjs');

/**
 * 「例でためす」の2つの例を押したときと同じ設定（src/lib/profile.ts の PRESETS）。保存した設定（yukue.profile）として渡すと、
 * 例を押さずに、その設定がある所から始められる（書いていない項目は、画面が空として読む）
 */
const SAVED = {
  person: { kind: 'person', pref: '東京都', kids: ['school'], work: 'emp', koyo: 'yes', income: 'b' },
  biz: { kind: 'biz', pref: '大阪府', bform: 'sole', staff: '3', years: '2', industry: 'shop', aims: ['sales', 'wage'] }
};

function visit(R, size, scheme) {
  const { browser } = R;
  const where = `${size.name}/${scheme}`;
  const blocked = new Set();
  let context = null;
  // 作った場合で確かめるあいだは、そのページになる（caseOf）。ほかのときは、この文脈のページ
  let page = null;
  let mainPage = null;
  let follow = () => undefined;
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

  /**
   * この大きさ・色の、新しい文脈を作ってホームを開き、起動のあとに届くファイルを待つ。saved は、はじめから保存しておくもの
   * （localStorage の名前 → 中身）。「AIに聞く」は、はじめは閉じている。返すのはページ。もう一度呼ぶと、前の文脈を閉じて、
   * 新しくはじめる
   */
  const open = async (saved = {}) => {
    if (context) await context.close();
    const kept = Object.entries(saved).map(([name, v]) => ({ name, value: typeof v === 'string' ? v : JSON.stringify(v) }));
    context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      colorScheme: scheme,
      deviceScaleFactor: 1,
      locale: 'ja-JP',
      permissions: ['clipboard-read', 'clipboard-write'],
      ...(kept.length ? { storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: kept }] } } : {})
    });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(BASE)) return route.continue();
      blocked.add(url);
      return route.abort();
    });
    page = mainPage = await context.newPage();
    follow(page);
    listen(page);
    await page.goto(BASE + '#home');
    await page.waitForSelector('section.view[data-view="home"]');
    // 起動のあとに読むファイル（案件・補助金・収集の記録など）と書体が、みな届いてから始める（どの部分も、同じ所から始まるように）
    await page.waitForLoadState('networkidle');
    await closeDock();
    return page;
  };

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
  const isOverlay = size.width < STEP.dock;
  const openDock = async () => {
    if (await page.locator('#shell.dock-open').count()) return;
    if (size.width < STEP.words) await page.click('.tabbar button');
    else await page.click('.hdr .btn-ai');
    await page.waitForSelector('#shell.dock-open');
  };
  const closeDock = async () => {
    if (!(await page.locator('#shell.dock-open').count())) return;
    await page.click('.dock .icon-btn');
    await page.waitForSelector('#shell:not(.dock-open)');
  };
  /** ヘッダーの「ウォッチ」の右の、変化の数（電話の幅では、メニューの外に置いたほうの「ウォッチ」）。数が出ていなければ 0、2つ見えていれば -1 */
  const headerCount = async () => {
    const n = page.locator('.hdr a[href="#watch"] .nav-n:visible');
    const shown = await n.count();
    return shown === 0 ? 0 : shown > 1 ? -1 : parseInt(await n.textContent(), 10);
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
    follow(page);
    if (isOverlay) await closeDock();
    if (prep) await prep();
    return {
      ...b,
      done: async () => {
        await c.context.close();
        page = mainPage;
        follow(page);
      }
    };
  };

  /** 終わり：コンソールの確かめをして、文脈を閉じる。返すのは、まとめに書くこと */
  const close = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    if (context) await context.close();
    return { where, errors: errors.length, blockedExternal: [...new Set(blockedErrors.map(u => new URL(u).host))] };
  };

  return {
    ...R, where, size, scheme, isOverlay, open, close, onPage: fn => (follow = fn),
    shot, go, noOverflow, text, count, hashNow, lifeLine, openUp, openDock, closeDock, headerCount, caseOf
  };
}

/**
 * ウォッチを最後に見たのが iso だったことにして、ウォッチのアドレスにする（このあと読み込み直すと、そのあとの動きが「前回からの動き」に出る）。
 * いま足したばかりのものを、まだ見せていなかったことにするので、見せたものの控え（shown）も外す（控えそのものは watch.news で確かめる）。
 * more は、いっしょに書きかえる欄
 */
const lookedAt = (page, iso, more = {}) =>
  page.evaluate(
    ([seen, more]) => {
      const w = { ...JSON.parse(localStorage.getItem('yukue.watch')), ...more, seen };
      for (const x of [...w.matters, ...w.conds, ...w.deadlines]) delete x.shown;
      localStorage.setItem('yukue.watch', JSON.stringify(w));
      window.location.hash = 'watch';
    },
    [iso, more]
  );

module.exports = { visit, SAVED, lookedAt };

/*
 * 設定・申請の記録・ウォッチを保存した人の画面（制度をさがす・マイページ・申請の準備の3つを、つづけて使う人）。
 * find.acts・find.facts・find.sizes・me.undo・me.states・apply.order が使う。
 */
const { BASE, check, progRules } = require('../../lib/kit.cjs');

/** 申請の記録（src/lib/apply.ts の AppRecord）の、空のもの */
const RECORD = { step: 0, checks: {}, q1: '', q2: '', draft: {}, done: '' };

/** フォーカスがそこへ来るまで待つ（来たら true）。押したボタンが消える操作では、画面は、描いたあとの次の描画でフォーカスを移す */
const focusIs = (page, sel) => page.waitForFunction(s => !!document.activeElement && document.activeElement.matches(s), sel, { timeout: 5000 }).then(() => true).catch(() => false);

/**
 * もとに戻せないことの前の確かめ（src/components/Sure.tsx）で、「する」のほうを押す。
 * 出してすぐの押しは受けない（つづけて押した人のため）ので、読むあいだの時間をおく
 */
const sureYes = async (page, view = '#main') => {
  await page.waitForTimeout(700);
  await page.locator(`${view} .k-sure button.btn:not(.btn-ghost)`).first().click();
};

/** マイページの「すべて消す」（word を渡せば「ウォッチをすべて消す」）を押して、確かめのあとに消す */
const wipeAll = async (page, word = 'すべて消す') => {
  await page.locator(`#me-keep .me-wipe button:text-is("${word}")`).click();
  await sureYes(page, '#me-keep');
};

/** 保存したものがある、新しい文脈とページ。終わりは done()（コンソールの確かめをして、文脈を閉じる）。files は、差しかえるデータ（名前 → 中身） */
async function openSaved(R, where, { width, height = 900, scheme = 'light', saved = {}, files = {}, reducedMotion = 'reduce', phone = false }) {
  const { browser } = R;
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: scheme,
    locale: 'ja-JP',
    reducedMotion,
    // 指で操作する端末（(pointer:coarse)）として
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: Object.entries(saved).map(([name, v]) => ({ name, value: JSON.stringify(v) })) }] }
  });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    const file = Object.keys(files).find(f => url.includes(`/data/${f}`));
    return file ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(files[file]) }) : route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  /** そのアドレスを開く（同じページの中で）。画面が出て、起動のあとのファイルが届くまで待つ */
  const go = async hash => {
    await page.evaluate(h => (location.hash = h), hash);
    await page.waitForSelector(`section.view[data-view="${hash.split('/')[0]}"]`);
    await page.waitForLoadState('networkidle');
  };
  await page.goto(BASE + '#me');
  await page.waitForSelector('section.view[data-view="me"]');
  await page.waitForLoadState('networkidle');
  const apps = () => page.evaluate(() => JSON.parse(localStorage.getItem('yukue.apps') || '{}') || {});
  const focusOn = sel => focusIs(page, sel);
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { page, go, apps, focusOn, done };
}

/**
 * 記録のある人：準備を始めた制度・提出した制度・準備の途中で受付が終わった制度（どれもデータから。無ければ undefined）と、その記録。
 * 提出した日は、きのう
 */
function people(data, today) {
  const { isOverP } = progRules(today);
  const can = data.programs.filter(p => p.apply && p.apply.needs.length > 1);
  const open = can.filter(p => !isOverP(p));
  const begun = open[0];
  const sent = open.find(p => p !== begun);
  const late = data.programs.find(p => p.apply && isOverP(p));
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  const apps = {};
  if (begun) apps[begun.id] = { ...RECORD, step: 1, checks: { [begun.apply.needs[0].id]: true } };
  if (sent) apps[sent.id] = { ...RECORD, step: 3, done: yesterday };
  if (late) apps[late.id] = { ...RECORD };
  return { begun, sent, late, apps, yesterday };
}

/** 数え方（9つまでは「つ」、10からは「個」）：src/lib/prep.ts の tsu */
const tsu = n => (n < 10 ? `${n}つ` : `${n}個`);
/** 見出しの下の数（「4つあります」「4つのうち2つ」「4つとも、すみました」） */
const headCount = (done, all) => (done >= all ? (all > 1 ? `${tsu(all)}とも、すみました` : 'すみました') : done ? `${tsu(all)}のうち${tsu(done)}` : `${tsu(all)}あります`);
/** 短い名前（行・ボタン・メニューのことば） */
const shortOf = p => (p.short && p.short.name) || p.name;

module.exports = { focusIs, sureYes, wipeAll, RECORD, openSaved, people, tsu, headCount, shortOf };

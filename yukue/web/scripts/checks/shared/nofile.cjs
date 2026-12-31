/*
 * 案件のファイル（matters.json）が無いとき・こわれているとき・中身が0件のとき。watch.noFile・about.noFile が使う。
 *
 * 無い（404）・ページが返る・こわれている：見に来た人には、どれも「読み込めませんでした」と「もう一度読み込む」（data/load.ts）。
 * 動きから案件を作らない（作ると、ファイルにある案件を「見当たりません」と言ってしまう）。アドレスが指す案件にも「ここにはありません」と言わない。
 * 中身が0件（読めたが空）のときだけ、段階の付いた動きから案件を組み立てる
 */
const cases = require('../../lib/cases.cjs');
const { BASE, check } = require('../../lib/kit.cjs');
/** 案件のファイルの答え方：名前と、答え */
const REPLIES = [
  ['無い（404）', { status: 404, body: '' }],
  ['HTMLが返る', { status: 200, contentType: 'text/html', body: '<!doctype html><html><body>見つかりません</body></html>' }],
  ['こわれている', { status: 200, contentType: 'application/json', body: '{"items": [' }],
  ['中身が0件', { status: 200, contentType: 'application/json', body: '{"items": []}' }]
];

/**
 * 案件のファイルにその答えを返すようにして、ウォッチを開く。file.broken を false にすると、ほんとうのファイルを返す。
 * file.extra には、作った場合に足したデータのファイル（data/ からの道 → 中身。cases.cjs）を入れる。終わりは done()
 */
async function openNoFile(R, [label, reply]) {
  const { browser } = R;
  const where = `案件のファイルが${label}`;
  const empty = label === '中身が0件';
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  const file = { broken: true, extra: {} };
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (file.broken && url.includes('/data/matters.json')) return route.fulfill(reply);
    const name = cases.fileOf(BASE, url);
    if (name && Object.prototype.hasOwnProperty.call(file.extra, name)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(file.extra[name]) });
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
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { where, label, empty, page, file, done };
}

module.exports = { REPLIES, openNoFile };

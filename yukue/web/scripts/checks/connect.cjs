/*
 * 部分「connect」：AIとつなぐ。
 */
const fs = require('fs');
const path = require('path');
const { check } = require('../lib/kit.cjs');
/** AIとつなぐ：道具の一覧・アプリごとの手順・コマンドのコピー・リンク */
async function walk(v) {
  const { where, go, noOverflow, text, count } = v;
  const page = await v.open();
  await go('connect');
  // 道具の一覧は、サーバーの道具の定義から書き出したもの（yukue/server/connector-tools.json）と同じ
  const connectorTools = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../server/connector-tools.json'), 'utf8')).tools.map(t => t.name);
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
}

module.exports = { walk };

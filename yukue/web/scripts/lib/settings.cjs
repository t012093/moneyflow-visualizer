/**
 * 「あなたの設定」（src/components/ProfileForm.tsx）を、画面の上で操作する。どの確かめも、設定はこれで変える。
 * 欄は、マイページと制度をさがすの「設定を変える」（data-open="settings"）で開く。立場がまだのときは、はじめから開いている。
 */

/** 設定の欄を開く（開いていれば、そのまま） */
async function openSettings(page) {
  const form = page.locator('#main .k-fields');
  if (!(await form.isVisible())) await page.locator('#main [data-open="settings"]:visible').first().click();
  await form.waitFor({ state: 'visible' });
  return form;
}

/**
 * 項目の値を変える。field は kind・pref・bform など（要素は #pf-<field>）。
 * えらぶ札は、値（data-v）で押す：'' は、えらんであるものを外す。いくつでもえらべる項目（kids・aims）は、value を並びで渡す。
 */
async function setField(page, field, value) {
  await openSettings(page);
  const ctl = page.locator(`#pf-${field}`);
  await ctl.waitFor({ state: 'visible' });
  const tag = await ctl.evaluate(el => el.tagName);
  if (tag === 'SELECT') return void (await ctl.selectOption(value));
  if (tag === 'INPUT') return void (await ctl.fill(String(value)));
  const want = new Set(Array.isArray(value) ? value : value ? [value] : []);
  // 1つ押すごとに描き直されるので、押す札を1つずつさがす
  for (let i = 0; i < 20; i++) {
    const wrong = await ctl.evaluate((el, list) => [...el.querySelectorAll('button[data-v]')].map(b => [b.dataset.v, b.getAttribute('aria-pressed') === 'true']).find(([v, on]) => on !== list.includes(v))?.[0] ?? null, [...want]);
    if (wrong === null) return;
    await ctl.locator(`button[data-v="${wrong}"]`).click();
  }
  throw new Error(`設定の ${field} を ${JSON.stringify(value)} にできません`);
}

/** 項目のいまの値（いくつでもえらべる項目は、並び） */
async function readField(page, field) {
  return page.locator(`#pf-${field}`).evaluate(el => {
    if (el.matches('select,input')) return el.value;
    const on = [...el.querySelectorAll('button[aria-pressed="true"]')].map(b => b.dataset.v);
    return ['pf-kids', 'pf-aims'].includes(el.id) ? on : (on[0] ?? '');
  });
}

module.exports = { openSettings, setField, readField };

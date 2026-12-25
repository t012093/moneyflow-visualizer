/*
 * 開いたままのタブで、日本時間の日付が変わる（時計を動かして）。home.midnight・updates.midnight・watch.midnight が使う。
 *
 * 23時59分に開き、0時を過ぎると、読み込み直さなくても「きょうまで」は終わった状態に、「あと1日」は「きょうまで」に変わる
 * （0時のタイマーで。見えていないあいだにタイマーが遅れても、タブが見えるようになったとき・窓にフォーカスが来たときに）。
 * 読む人の場所（スクロール）・フォーカス・打った文字・開いたカードは、そのまま
 */
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../../date-forms.cjs');
const { BASE, DAY_MS, check, groupAt } = require('../../lib/kit.cjs');
/** 0時をまたぐ3つの道 */
const HOWS = ['timer', 'visible', 'focus'];

/** 前の日（D。確かめの「きょう」）と次の日（D1）、その日の時計で書く日付、足す動き（syn）と動きのまとめ（brief） */
function midnightFacts(R) {
  const { data, today } = R;
  const D = today;
  const D1 = new Date(Date.parse(D + 'T00:00:00Z') + DAY_MS).toISOString().slice(0, 10);
  // 日付は、0時のあと（D1）と前（D）の時計で書く（docs/dates.md の dayText）
  const dl = ymd => forms.dayText(ymd, D1);
  const dl0 = ymd => forms.dayText(ymd, D);
  const jstAt = (ymd, hms) => new Date(Date.parse(`${ymd}T${hms}+09:00`));
  // 人が書いた動きにする（締切と予定に、件数の上限なしで並ぶ）
  const base = { sourceId: 'syn', firstSeen: `${D}T00:00:00.000Z`, date: D, theme: 'industry', links: [{ name: '発表', url: 'https://www.example.go.jp/syn' }], ministry: '経済産業省', importance: 95, enriched: 'curated', summary: '' };
  const syn = [
    { ...base, id: 'syn:due-today', type: 'system', title: '日付テスト：きょうが締切の意見募集', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, deadline: D },
    { ...base, id: 'syn:due-tomorrow', type: 'grant', title: '日付テスト：あすが締切の公募', stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' }, deadline: D1 }
  ].map(u => ({ ...u, links: [{ name: '発表', url: `https://www.example.go.jp/${u.id}` }] })); // 公式のページは、動きごとに別（同じページの動きは、ホームの「新しい動き」では1つに数える）
  const brief = { date: D, generatedAt: `${D}T00:00:00.000Z`, method: 'rules', items: syn.map(u => ({ id: u.id, text: '' })) };
  const freshWant = day => [['政策の動き・補助金', data.run]].filter(x => x[1]).map(([label, rec]) => `${label} ${groupAt(rec.sources, day)}`);
  return { D, D1, dl, dl0, jstAt, base, syn, brief, freshWant };
}

/** 時計を23時59分にした、新しい文脈とページ（まだ何も開いていない）。終わりは done()（コンソールの確かめをして、文脈を閉じる） */
async function openMidnight(R, how) {
  const { browser } = R;
  const facts = midnightFacts(R);
  const { D, D1, jstAt, syn, brief } = facts;
  const where = `日付が変わる/${how === 'timer' ? '0時のタイマー' : how === 'visible' ? 'タブがまた見えたとき' : '窓にフォーカスが来たとき'}`;
  console.log(`\n== ${where} ==`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (url.endsWith('/data/updates/latest.json')) {
      const res = await route.fetch();
      const j = await res.json();
      j.items = [...syn, ...j.items];
      return route.fulfill({ response: res, json: j });
    }
    if (url.endsWith('/data/briefing.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(brief) });
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => {
    if ((m.type() === 'error' || m.type() === 'warning') && !(m.location().url || '').startsWith('https://fonts.')) errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  await page.clock.install({ time: jstAt(D, '23:59:00') });
  const inner = async sel => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
  /**
   * 0時をまたぐ（how の道で）。「まだ前の日のまま」という確かめの前提は、呼ぶほうが見る（before：0時の前。waiting：タイマーが
   * 動かないまま0時を過ぎたとき）
   */
  const cross = async (before = async () => undefined, waiting = async () => undefined) => {
    // ここから時計を止めて、0時の前で確かめ、それから0時をまたぐ
    await page.clock.pauseAt(jstAt(D, '23:59:50'));
    await before();
    if (how === 'timer') {
      // 0時のタイマー（0時を少し過ぎたところ）
      await page.clock.fastForward('00:15');
    } else {
      // 見えていないあいだに、タイマーが動かないまま0時を過ぎた（タイマーは遅れる）。時刻だけ進める
      await page.clock.setSystemTime(jstAt(D1, '00:40:00'));
      await page.waitForTimeout(200);
      await waiting();
      if (how === 'visible') await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      else await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    }
    await page.waitForTimeout(200);
  };
  const done = async () => {
    check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
    await context.close();
  };
  return { ...facts, where, page, inner, cross, done };
}

module.exports = { HOWS, midnightFacts, openMidnight };

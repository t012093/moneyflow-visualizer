/*
 * 部分「find」：制度をさがす（すべての制度・あなたに合う制度・受付中の補助金（Jグランツ））。
 */
const path = require('path');
/** 日付の書き方の決まり（docs/dates.md）を、確かめの側で別に書いたもの */
const forms = require('../date-forms.cjs');
const cases = require('../lib/cases.cjs');
const { setField } = require('../lib/settings.cjs');
const { COL, MORE_WIDTHS, widths } = require('../lib/steps.cjs');
const { SAVED } = require('../lib/visit.cjs');
const { SHOTS, SIZES, DAY_MS, check, skip, LIVE, spyLive, liveLog, settleSay, listedGrants, norm, progRules } = require('../lib/kit.cjs');
const { openCalls } = require('./shared/calls.cjs');
const { openNoGrants } = require('./shared/late.cjs');
const { openMade } = require('./shared/made.cjs');
const { FIT, ALL, dueWords, groupRules, openAllRows, readRows, sectionCounts } = require('./shared/programs.cjs');
const { FRAMES, openNotHere } = require('./shared/nothere.cjs');
const { focusIs, openSaved, people, shortOf } = require('./shared/records.cjs');
const { revealStops } = require('./shared/reveal.cjs');
/** 要素の id（React の useId は「:r1:」の形もある）を、セレクターで使える形に */
const CSS_ID = id => id.replace(/[^\w-]/g, c => `\\${c}`);
/**
 * 制度をさがす：設定がないとき → 例（会社員）→ 例（事業主）→ 設定を足すと分かること → 従業員の数を変える → 受付中の補助金
 */
async function walk(v) {
  const { where, size, data, today, pinned, go, noOverflow, text, count, shot, caseOf } = v;
  let page = await v.open();
  v.onPage(p => (page = p));
  const total = data.programs.length;
  const progOf = id => data.programs.find(p => p.id === id);
  const { isOverP, isCutPastP } = progRules(today);
  const { fitOf, allOf, inOrder } = groupRules(today);
  const answer = () => text('#v-find .k-band .k-ans');
  const numIn = s => parseInt((s.replace(/,/g, '').match(/\d+(?=件)/) || [])[0], 10);
  const sum = o => Object.values(o).reduce((a, n) => a + n, 0);
  const mode = name => page.locator(`#v-find .fd-modes button[aria-pressed]:has-text("${name}")`);
  /** 行がある節だけを、決まった順に並べ、見出しの数と行の数が合うか */
  const agree = (counts, rows, ids) => JSON.stringify(Object.keys(counts)) === JSON.stringify(ids.filter(g => rows.some(r => r.group === g))) && Object.entries(counts).every(([g, n]) => rows.filter(r => r.group === g).length === n);

  /* ---- 設定がないとき：すべての制度 ---- */
  await go('find');
  check(where, '設定がないとき：帯の数は、載せている制度の数', (await answer()).startsWith('載せている制度は、') && numIn(await answer()) === total, await answer());
  const firstCounts = await sectionCounts(page);
  await openAllRows(page);
  let rows = await readRows(page);
  check(where, 'すべての制度', rows.length === total && new Set(rows.map(r => r.id)).size === total && rows.every(r => r.name === progOf(r.id).name), rows.length);
  check(where, 'すべての制度：節の見出しの数は、残りを開く前から行の数と同じで、足すと制度の数になる', agree(firstCounts, rows, Object.keys(ALL)) && sum(firstCounts) === total, firstCounts);
  check(where, 'すべての制度：受付のようす（締切がある・通年・依頼済みの人だけ・終わった）で分け、組の中は締切の近い順', rows.every(r => r.group === allOf(progOf(r.id))) && inOrder(rows, data.programs), rows.map(r => `${r.group}:${r.id}`));
  check(where, '設定がないときは「あなたに合う制度」を出さない', (await mode('合う制度').count()) === 0 && (await count('#v-find .fd-modes button')) === 2, undefined);
  check(where, '設定がないときは、段階の印を出さない', (await count('#v-find .fd-lv')) === 0, undefined);
  await page.click('#v-find .fd-aud button:has-text("NPO・団体")');
  await openAllRows(page);
  rows = await readRows(page);
  const npo = data.programs.filter(p => p.aud.includes('npo')).map(p => p.id);
  check(where, '立場で絞る', JSON.stringify(rows.map(r => r.id).sort()) === JSON.stringify([...npo].sort()) && sum(await sectionCounts(page)) === npo.length, rows.map(r => r.id));
  check(where, '立場で絞ると、いまの件数を読み上げる', (await text('#v-find .k-band [role="status"]')) === `NPO・団体の制度は、${npo.length}件。`, await text('#v-find .k-band [role="status"]'));
  await page.click('#v-find .fd-aud button:has-text("すべて")');
  check(where, '制度をさがす：「サンプル」「見本」と書かない', !/サンプル|見本/.test(await text('#v-find')), undefined);

  /* ---- 例でためす：子育て中の会社員 ---- */
  const tries = await page.locator('#v-find .fd-try button').evaluateAll(bs => bs.map(b => ({ name: b.textContent, seen: b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().bottom <= innerHeight })));
  check(where, '設定がないときの案内（例でためす）は、たたまずに、最初の画面に見えている', tries.length === 2 && tries.every(t => t.seen && t.name.startsWith('例でためす：')), tries);
  await page.click('#v-find .fd-try button:has-text("子育て中の会社員")');
  await page.waitForSelector('#v-find .fd-modes button[aria-pressed="true"]:has-text("合う制度")');
  await page.waitForFunction(() => document.activeElement && document.activeElement.matches('[data-open="settings"]'), null, { timeout: 3000 }).catch(() => undefined);
  check(where, '例でためす：押したボタンが消えても、フォーカスは「設定を変える」へ', (await focusIs(page, '#v-find .k-band [data-open="settings"]')) && (await page.evaluate(() => document.activeElement.textContent)) === '設定を変える', await page.evaluate(() => document.activeElement.outerHTML.slice(0, 120)));

  /** 設定とくらべた一覧の決まり。読んだ行を返す */
  const fits = async who => {
    // 帯と節の数は、残りを開く前に読む（はじめに見える数が、開いたあとの行の数と合うか）
    const said = await answer();
    const support = await page.locator('#v-find .k-band .k-sup.is-s').textContent();
    const counts = await sectionCounts(page);
    await openAllRows(page);
    const list = await readRows(page);
    check(where, `${who}：どの制度も、どれか1つの節にだけある（節の数の合計は、くらべた制度の数）`, sum(counts) === total && list.length === total && new Set(list.map(r => r.id)).size === total, counts);
    check(where, `${who}：節の見出しの数は、その節の行の数と同じ`, agree(counts, list, Object.keys(FIT)), counts);
    const titles = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#v-find .k-sec[id^="fd-"]')].map(s => [s.id.slice(3), s.querySelector('h2').textContent])));
    check(where, `${who}：節の名前と順（することで分ける）`, Object.keys(counts).every(g => titles[g] === FIT[g]), titles);
    check(where, `${who}：どの行にも判定の段階がことばで付き、段階と受付のようすで決まる節に入る`, list.every(r => r.lv && r.group === fitOf(progOf(r.id), r.lv)), list.filter(r => r.group !== fitOf(progOf(r.id), r.lv)));
    check(where, `${who}：節の中の並べ方（段階 → 締切の近い順 → データの順）`, inOrder(list, data.programs), list.map(r => `${r.group}/${r.lv}:${r.id}`));
    // 帯の答え：いちばん上の節の数（受付中のものが無いときは、次の節の数。大きな0は言わない）
    const lead = ['now', 'cond', 'when'].find(g => counts[g]);
    const LEAD = { now: /^いま申請できそうな制度は、/, cond: /^条件を確かめれば使える制度は、/, when: /使える制度は、|対象になる制度は、|の制度は、/ };
    check(where, `${who}：帯の答えの数は、いちばん上の節の行の数`, lead ? LEAD[lead].test(said) && numIn(said) === list.filter(r => r.group === lead).length && Object.keys(counts)[0] === lead : !/\d+件/.test(said), { said, counts });
    const others = [...support.matchAll(/ほかに(\d+)件/g)].map(m => Number(m[1]));
    const next = lead === 'now' ? counts.cond || counts.when : lead === 'cond' ? counts.when : undefined;
    check(where, `${who}：帯の「ほかにN件」は、次の節の数（広い幅のことばも、短いことばも）`, next ? others.length === 2 && others.every(n => n === next) : others.length === 0, { others, next });
    check(where, `${who}：帯の「Nの制度とくらべました」は、くらべた制度の数`, support.replace(/\s/g, '').includes(`この設定で、${total}の制度とくらべました。`), support);
    return list;
  };
  /** 設定で見られる条件が1つも合わず、答えていない項目も無い制度（確かめの側で、データの条件から別に決める） */
  const misfits = (list, ps) =>
    list
      .filter(r => r.lv !== 'no' && !isOverP(progOf(r.id)) && !progOf(r.id).whenNote)
      .filter(r => {
        const mine = (progOf(r.id).rules || []).filter(x => x.anyOf && x.anyOf.length && x.field in ps);
        return mine.length > 0 && mine.every(x => ![].concat(ps[x.field]).some(v => x.anyOf.includes(v)) && x.otherwise === 'maybe');
      })
      .map(r => r.id);
  const audOf = r => progOf(r.id).aud;
  const highOf = list => list.filter(r => r.lv === 'high');
  const noSec = await page.evaluate(() => ({ t: document.querySelector('#fd-no button').textContent, open: document.querySelector('#fd-no button').getAttribute('aria-expanded'), rows: document.querySelectorAll('#fd-no .fd-row').length, n: document.querySelector('#fd-no .k-cnt').textContent }));
  const person = await fits('例（会社員）');
  const off = misfits(person, { kids: ['school'], work: 'emp', koyo: 'yes', income: 'b' });
  const offRows = person.filter(r => r.lv === 'misfit');
  check(where, '例（会社員）：設定で見られる条件が1つも合わない制度は、「いまの設定では、合わない見込み」と理由を行に出し、「条件を確かめれば使える」に入れない', off.includes('kyushokusha') && JSON.stringify(offRows.map(r => r.id).sort()) === JSON.stringify([...off].sort()) && offRows.every(r => r.group === 'when'), { off, offRows });
  const offWhy = await page.locator('#v-find #fd-when .fd-row:has(.fd-why)').evaluateAll(ls => ls.map(li => ({ id: li.id.slice(5), why: li.querySelector('.fd-why').textContent })));
  check(where, '例（会社員）：その理由は、データの条件の文', offWhy.length === off.length && offWhy.every(x => progOf(x.id).rules.some(r => r.no === x.why)), offWhy);
  const CITY = 'この一覧に、市区町村が独自に行う手当や助成は入っていません。お住まいの市区町村のページで確かめてください。';
  const cityText = async () => (await page.locator('#v-find .fd-end').allTextContents()).filter(t => t === CITY).length;
  check(where, '例（会社員）：一覧の終わりに、市区町村だけの制度は載せていないことを書く', (await cityText()) === 1, await page.locator('#v-find .fd-end').allTextContents());
  const personNo = person.filter(r => r.group === 'no').length;
  check(where, '例（会社員）：対象外は折りたたむ', personNo >= 1 && noSec.open === 'false' && noSec.rows === 0 && noSec.t.startsWith(`${personNo}件を見る`) && noSec.n === `${personNo}件`, noSec);
  check(where, '例（会社員）：あなたに合う制度が上に並ぶ', person[0].group === 'now' && person[0].lv === 'high', person.slice(0, 4));
  check(where, '目安であることを、一覧の終わりに1回だけ', (await page.locator('#v-find .fd-end').allInnerTexts()).filter(t => t.includes('対象かどうかは、担当の窓口が決めます。')).length === 1, await page.locator('#v-find .fd-end').allInnerTexts());
  check(where, '例（会社員）：対象の可能性が高いのは、個人・子育て世帯向けの制度だけ', highOf(person).length >= 1 && highOf(person).every(r => audOf(r).some(a => a === 'person' || a === 'family')), highOf(person).map(r => r.id));
  const facts = async () => page.locator('#v-find .fd-facts b').allInnerTexts();
  check(where, '設定の要約', (await facts()).join(' ・ ') === '東京都 ・ 個人 ・ 子ども：小・中学生 ・ 会社員・公務員', await facts());
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('yukue.profile')));
  check(where, '設定はこのブラウザーに保存する（yukue.profile）', saved && saved.kind === 'person' && saved.pref === '東京都', saved);

  /* ---- 行の左（いつまで）・金額・右のボタン ---- */
  const rowFaults = list =>
    list.flatMap(r => {
      const p = progOf(r.id);
      const bad = [];
      if (r.when !== dueWords(p, today)) bad.push(`いつまで：${r.when} ≠ ${dueWords(p, today)}`);
      if (r.amt !== ((p.short && p.short.amt) || p.amt)) bad.push(`金額：${r.amt}`);
      const want = isOverP(p) ? '次の回を待つ' : !p.apply ? '公式ページを開く' : isCutPastP(p) ? '申請の準備をする（依頼済みの人）' : r.lv === 'high' || !r.lv ? '申請の準備をする' : '条件を確かめる';
      if (!r.act.startsWith(`${want}：${(p.short && p.short.name) || p.name}`)) bad.push(`ボタン：${r.act} ≠ ${want}`);
      const watch = !!p.deadline && p.deadline >= today && p.status !== 'closed';
      if (r.act.includes('ウォッチする') !== watch) bad.push(`ウォッチ：${r.act}`);
      return bad.map(b => `${r.id}　${b}`);
    });
  check(where, '行：いつまで（99日までは「あとN日」、その先は日付、終わったものは「受付終了」）・金額・右のボタンのことばが、データのとおり', rowFaults(person).length === 0, rowFaults(person).slice(0, 5));

  /* ---- くわしく：1回押すと、元の文がみな読める ---- */
  const cp = progOf(person[0].id);
  const card = `[id="prog-${cp.id}"]`;
  const moreB = page.locator(`${card} .k-more-b`);
  // ボタンのことば（読み上げだけの、行の名前を除く）
  const wordOf = b => b.evaluate(el => el.firstChild.textContent);
  await moreB.click();
  check(where, 'くわしく：押したボタンが「とじる」になり、開いたことと、どの制度のものかを伝える', (await moreB.getAttribute('aria-expanded')) === 'true' && (await wordOf(moreB)) === 'とじる' && (await moreB.textContent()).includes(cp.name) && (await page.locator(`#${CSS_ID(await moreB.getAttribute('aria-controls'))}`).isVisible()), await moreB.textContent());
  await noOverflow('find（くわしくを開く）');
  await shot('find-card');
  await moreB.click();
  check(where, 'くわしく：もう一度押すと閉じる', (await moreB.getAttribute('aria-expanded')) === 'false' && (await count(`${card} .fd-dl`)) === 0 && (await wordOf(moreB)) === 'くわしく', undefined);
  /** どの制度の「くわしく」も開いて、データの文が欠けずにあるかを見る */
  const detailFaults = async (list, fields) => {
    await page.evaluate(() => document.querySelectorAll('#v-find .fd-row .k-more-b[aria-expanded="false"]').forEach(b => b.click()));
    await page.waitForFunction(n => document.querySelectorAll('#v-find .fd-row .fd-dl').length === n, list.length);
    const got = await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll('#v-find .fd-row[id^="prog-"]')].map(li => [
          li.id.slice(5),
          {
            dl: Object.fromEntries([...li.querySelectorAll('.fd-dl > div')].map(d => [d.querySelector('dt').textContent, { text: d.querySelector('dd').textContent, li: d.querySelectorAll('li').length }])),
            links: [...li.querySelectorAll('.fd-srcs a')].map(a => ({ href: a.getAttribute('href'), target: a.target }))
          }
        ])
      )
    );
    const bad = list.flatMap(r => {
      const p = progOf(r.id);
      const { dl, links } = got[r.id];
      const has = (term, s) => !s || (dl[term] && dl[term].text.includes(s));
      const urls = [...new Set([...(p.sources || []), p.link].map(l => l.url).filter(u => u.startsWith('https://')))];
      const why = ['合っている点', '合わない点', '条件', '設定に入れると、はっきりすること'].map(t => (dl[t] ? dl[t].text : '')).join('\n');
      const mine = (p.rules || []).filter(x => fields.includes(x.field));
      const forMe = r.lv !== 'no' || !/が対象$/.test((dl['合わない点'] || { text: '' }).text);
      return [
        [has('対象', p.who), '対象'],
        // 名前についての説明と、ほかの呼び方（どちらも無い制度には、項目を出さない）
        [!!dl['名前について'] === !!(p.nameNote || (p.aka || []).length) && [p.nameNote, ...(p.aka || [])].every(x => has('名前について', x)), '名前について'],
        [has('金額', p.amt) && has('金額', p.amtNote), '金額'],
        [has('担当', p.by), '担当'],
        [has('種類と分野', `${p.kind}（分野：${(data.budget.themes[p.theme] || data.budget.themes.other).name}）`), '種類と分野'],
        [(p.criteria || []).every(c => has('公式ページに書かれている条件', c)), '公式ページに書かれている条件'],
        // 提出先の説明は、受付中の回だけに
        [p.apply ? has('申請のしかた', p.apply.where) && (!p.apply.whereNote || has('申請のしかた', p.apply.whereNote) !== isOverP(p)) : has('申請のしかた', '公式ページで確かめてください'), '申請のしかた'],
        [has('公式ページ', `公式ページで確かめた日：${forms.dayText(p.checkedAt, today)}`), '確かめた日'],
        [JSON.stringify(links.map(l => l.href)) === JSON.stringify(urls) && links.every(l => l.target === '_blank'), '公式ページ（新しいタブ）'],
        // 自分で確かめること：データにある文だけ（この人に関係のないものは、出さない）
        [!(dl['自分で確かめること'] || { li: 0 }).li || dl['自分で確かめること'].li <= new Set(p.confirm).size, '自分で確かめること'],
        // 判定の理由：この立場の設定で見る条件は、どれも、合う・合わない・設定で答える、のどれかの文がある（3つまでに切らない）
        [!forMe || mine.every(x => [x.yes, x.no, x.ask].some(s => s && why.includes(s))), '判定の理由']
      ]
        .filter(([ok]) => !ok)
        .map(([, w]) => `${r.id}　${w}`);
    });
    await page.evaluate(() => document.querySelectorAll('#v-find .fd-row .k-more-b[aria-expanded="true"]').forEach(b => b.click()));
    return bad;
  };
  const PERSON_FIELDS = ['kids', 'work', 'koyo', 'income'];
  const BIZ_FIELDS = ['bform', 'industry', 'staff', 'years', 'aims'];
  const personBad = await detailFaults(person, PERSON_FIELDS);
  check(where, 'くわしく（例：会社員）：どの制度も、対象・金額・担当・理由・条件・申請のしかた・公式ページ・確かめた日が、データの文のとおり', personBad.length === 0, personBad.slice(0, 6));
  await noOverflow('find（あなたに合う制度）');
  await shot('find-match');

  /* ---- 設定を消して、もう1つの例（同じ案内のボタンから。設定の無い、新しい文脈で） ---- */
  page = await v.open();
  await go('find');
  await page.click('#v-find .fd-try button:has-text("創業2年の個人事業主")');
  await page.waitForSelector('#v-find .fd-modes button[aria-pressed="true"]:has-text("合う制度")');
  // 設定を足すと、分かること：設定がまだの項目を、この画面の設定の欄のその項目で答える
  await setField(page, 'staff', '');
  await setField(page, 'aims', []);
  await page.click('#fd-settings button:has-text("設定をとじる")');
  check(where, '設定をとじると、欄が消え、フォーカスは帯の「設定を変える」へ', (await count('#fd-settings')) === 0 && (await focusIs(page, '#v-find .k-band [data-open="settings"]')), undefined);
  const asks = await page.locator('#fd-asks .k-row').evaluateAll(ls => ls.map(li => ({ name: li.querySelector('h3').textContent, field: li.querySelector('h3').id.replace('fd-ask-', ''), said: li.querySelector('button').textContent })));
  check(where, '設定を足すと、分かること：まだ答えていない項目だけが、1つずつ並ぶ', asks.some(a => a.field === 'staff') && asks.some(a => a.field === 'aims') && asks.every(a => /^(industry|years|staff|aims)$/.test(a.field)) && new Set(asks.map(a => a.field)).size === asks.length && asks.every(a => a.said === `設定で答える：${a.name}`), asks);
  for (const a of asks) {
    await page.click(`#fd-asks .k-row:has(#fd-ask-${a.field}) button`);
    await page.waitForFunction(f => document.activeElement && !!document.activeElement.closest(`#pf-${f}`), a.field, { timeout: 3000 }).catch(() => undefined);
    check(where, `設定で答える：押すと、この画面の設定の欄が開き、その項目（${a.field}）にフォーカスを移す`, (await focusIs(page, `#fd-settings #pf-${a.field}, #fd-settings #pf-${a.field} *`)) && (await page.evaluate(() => location.hash.startsWith('#find'))), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 160)));
  }
  await setField(page, 'aims', SAVED.biz.aims);
  await setField(page, 'staff', '3');
  check(where, '答えた項目は、「設定を足すと、分かること」から消える', !(await page.locator('#fd-asks h3').evaluateAll(hs => hs.map(h => h.id))).some(id => /staff|aims/.test(id)), undefined);
  // 開いた設定の欄の数は、下の節の数と同じ
  const nums = await page.locator('#fd-settings .k-nums > li').evaluateAll(ls => ls.map(l => parseInt(l.textContent.match(/(\d+)件/)[1], 10)));
  const under = Object.values(await sectionCounts(page));
  check(where, '設定の欄の「くらべた結果」の数は、下の節の数と同じ', nums.length > 0 && JSON.stringify(nums) === JSON.stringify(under), { nums, under });
  await page.click('#fd-settings button:has-text("設定をとじる")');
  const biz = await fits('例（事業主）');
  check(where, '例（事業主）：一覧が入れ替わる', audOf(biz[0]).includes('biz') && JSON.stringify(biz.map(r => r.id)) !== JSON.stringify(person.map(r => r.id)), biz.slice(0, 4).map(r => r.id));
  check(where, '例（事業主）：対象の可能性が高いのは、事業者向けの制度だけ', highOf(biz).length >= 1 && highOf(biz).every(r => audOf(r).includes('biz')), highOf(biz).map(r => r.id));
  check(where, '行（事業主）：いつまで・金額・右のボタンのことばが、データのとおり', rowFaults(biz).length === 0, rowFaults(biz).slice(0, 5));
  const bizBad = await detailFaults(biz, BIZ_FIELDS);
  check(where, 'くわしく（例：事業主）：どの制度も、対象・金額・担当・理由・条件・申請のしかた・公式ページ・確かめた日が、データの文のとおり', bizBad.length === 0, bizBad.slice(0, 6));
  for (const x of biz.filter(r => isOverP(progOf(r.id)))) {
    check(
      where,
      `受付が終わった制度（${x.id}）：「受付終了」か「締切を過ぎました」と書き、申請の準備・締切のウォッチを出さない`,
      /^(受付終了|締切を過ぎました)/.test(x.when) && !/申請の準備|ウォッチする/.test(x.act) && !(await text(`[id="prog-${x.id}"]`)).includes('受付中'),
      x
    );
  }
  check(where, '事業者の一覧には、市区町村の手当や助成のことを書かない', (await cityText()) === 0, undefined);
  await noOverflow('find（事業者）');
  await shot('find-biz');
  // 項目を変えると、判定が変わる（従業員の数に上限のある制度が、対象外に回る）
  const staffCap = data.programs.filter(p => highOf(biz).some(r => r.id === p.id) && (p.rules || []).some(r => r.field === 'staff' && typeof r.max === 'number' && r.max < 30 && (r.otherwise || 'no') === 'no'));
  await setField(page, 'staff', '30');
  const after = highOf(await readRows(page)).map(r => r.id);
  check(where, '従業員を30名にすると、従業員の数に上限のある制度は「対象の可能性が高い」から外れる', staffCap.length >= 1 && staffCap.every(p => !after.includes(p.id)) && after.length < highOf(biz).length, { before: highOf(biz).map(r => r.id), after });
  await setField(page, 'staff', '3');
  await page.click('#fd-settings button:has-text("設定をとじる")');

  /* ---- 受付中の補助金（Jグランツ） ---- */
  await mode('受付中の補助金').click();
  // 同じ公募の、人が確かめた制度（制度のデータが、その補助金のページを書いていて、締切が同じ日。画面の lib/callProgram.ts の grantProgram）の、
  // 締切より前の手順の期限を過ぎた補助金も、Jグランツの締切までは一覧と数に入れる（ホーム・さがす・このサイトについて・AIのサーバーと同じ数）。
  // その行の「いつまで」と文は、制度の行と同じ（締切までの日数と、締め切られたことの文。components/CutLine.tsx の CutPast）で、制度のくわしい内容へのリンクがある
  const JG_PAGE_ID = /^https:\/\/(?:(?:www\.)?jgrants-portal\.go\.jp\/subsidy|api\.jgrants-portal\.go\.jp\/exp\/v\d+\/public\/subsidies\/id)\/([A-Za-z0-9]+)(?:[/?#]|$)/;
  const jgPageIdsOf = p => {
    const own = (JG_PAGE_ID.exec((p.link && p.link.url) || '') || [])[1];
    return own ? [own] : [...new Set((p.sources || []).map(x => (JG_PAGE_ID.exec(x.url || '') || [])[1]).filter(Boolean))];
  };
  const jgHeldProgOf = (g, programs = data.programs) =>
    programs.find(p => p.status !== 'closed' && !!g.end && p.deadline === g.end && p.deadline >= today && jgPageIdsOf(p).includes(g.id) && (p.cutoffs || []).some(c => c.date < today)) || null;
  const open = listedGrants(data, today);
  const jgHeld = open.filter(g => jgHeldProgOf(g));
  // 一覧の行（アドレスで指した「この補助金」の行は数えない）
  const LISTED = '#fd-grants .k-rows > .fd-jg';
  if (!open.length) {
    // 1件も集まっていないのか、集めたが受付中のものがないのかを分けて言う
    const none = await text('#v-find .fd-jg-none');
    check(where, 'Jグランツ：受付中のものが無いとき、帯で大きな0を言わない', (await answer()) === '受付中の補助金は、いまはありません。', await answer());
    const want = data.jgrants.items.length ? `補助金${data.jgrants.items.length.toLocaleString('ja-JP')}件のうち、いま受付中のものはありません` : '補助金は、0件でした';
    check(where, 'Jグランツ：受付中のものが無いときの表示', none.includes(want) && (await count('#v-find .fd-jg-none a.srcl[href="https://www.jgrants-portal.go.jp/"]')) === 1, none);
  } else {
    check(where, 'Jグランツ：60件まで出す', (await count(LISTED)) === Math.min(60, open.length), { got: await count(LISTED), open: open.length });
    const counted = () => text('#fd-grants .k-cnt[role="status"]');
    const band = `受付中の補助金は、${open.length.toLocaleString('ja-JP')}件。`;
    check(where, 'Jグランツ：件数（帯の答えも、一覧の見出しの数も、同じ）', (await counted()) === `${open.length.toLocaleString('ja-JP')}件` && (await answer()) === band, { count: await counted(), band: await answer() });
    const links = await page.locator(`${LISTED} .k-act a`).evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'Jグランツ：リンクは https だけ', links.length > 0 && links.every(h => h.startsWith('https://')), links.slice(0, 2));
    const grantOf = g => {
      const n = g.end ? forms.daysBetween(today, g.end) : null;
      const day = g.end ? forms.dayText(g.end, today) : '';
      const soon = !!g.start && g.start > today;
      return {
        when: soon ? `受付前${forms.dayText(g.start, today)}から` : !g.end ? '受付中締切の記載なし' : n > 99 ? `${day}まで` : `${n === 0 ? 'きょう' : n === 1 ? 'あした' : `あと${n}日`}${day}まで`,
        amt: g.maxAmount ? /^上限[\d,.]+(億|万)?([\d,]+万?)?円$/ : /^上限額の記載なし$/
      };
    };
    const seen = await page.locator(LISTED).evaluateAll(ls => ls.map(li => ({ id: li.id.slice(3), name: li.querySelector('h3').textContent, when: li.querySelector('.k-when').textContent, amt: li.querySelector('.k-amt').textContent })));
    const odd = seen.filter(x => {
      const g = open.find(y => y.id === x.id);
      return !g || x.name !== g.title || (!jgHeldProgOf(g) && x.when !== grantOf(g).when) || !grantOf(g).amt.test(x.amt);
    });
    check(where, 'Jグランツ：題・いつまで・上限額が、集めたデータのとおり（締切の近い順）', odd.length === 0 && seen.every((x, k) => !k || (open.find(g => g.id === seen[k - 1].id).end || '9') <= (open.find(g => g.id === x.id).end || '9')), odd.slice(0, 3));
    // 地域：札（すべて・全国と設定の都道府県・その都道府県だけ・全国だけ）と、都道府県をえらぶ欄
    const pref = SAVED.biz.pref;
    const pills = await page.locator('#v-find .fd-area [aria-label="地域"] button').evaluateAll(bs => bs.map(b => ({ v: b.dataset.v, name: b.textContent, on: b.getAttribute('aria-pressed') })));
    check(where, 'Jグランツ：地域の札（設定の都道府県と全国を、いっしょに見る札と、その都道府県だけの札がある）', JSON.stringify(pills.map(b => b.name)) === JSON.stringify(['すべての地域', `全国と${pref}`, `${pref}だけ`, '全国だけ']) && pills.filter(b => b.on === 'true').length === 1 && pills[0].on === 'true', pills);
    const parts = g => (g.area || '').split(/[/／、,，]/).flatMap(s => s.trim().split('・')).map(s => s.replace(/など.*$/, ''));
    const inAreas = want => open.filter(g => parts(g).some(a => want.includes(a))).length;
    for (const [name, want] of [[`全国と${pref}`, [pref, '全国']], [`${pref}だけ`, [pref]], ['全国だけ', ['全国']]]) {
      await page.click(`#v-find .fd-area .chips button:has-text("${name}")`);
      const n = inAreas(want);
      check(where, `Jグランツ：地域の札「${name}」で絞る（見出しの数も、行の数も）`, (await count(LISTED)) === Math.min(60, n) && (await counted()) === `${n.toLocaleString('ja-JP')}件` && (await answer()) === band, { got: await count(LISTED), n, counted: await counted() });
    }
    await page.click('#v-find .fd-area .chips button:has-text("すべての地域")');
    const areas = await page.locator('#jgArea option').allInnerTexts();
    check(where, 'Jグランツ：都道府県の欄は、47の都道府県のすべて（補助金の無い県も）', areas.length === 48 && areas[0] === 'えらばない' && areas[1] === '北海道' && areas[47] === '沖縄県' && (await page.locator('label[for="jgArea"]').textContent()) === '都道府県', areas.slice(0, 5));
    // えらぶと、全国の補助金も出る（どの県でも使えるので）。「〈県〉だけ」と、行き来できる
    const pressedArea = () => page.locator('#v-find .fd-area [aria-label="地域"] button[aria-pressed="true"]').allInnerTexts();
    for (const area of ['福岡県', '佐賀県']) {
      await page.selectOption('#jgArea', area);
      const both = [await pressedArea(), await count(LISTED), await counted()];
      await page.click(`#v-find .fd-area .chips button:has-text("${area}だけ")`);
      const only = [await pressedArea(), await count(LISTED), await counted(), await page.inputValue('#jgArea')];
      const [b, o] = [inAreas([area, '全国']), inAreas([area])];
      check(where, `Jグランツ：都道府県の欄で「${area}」をえらぶと「全国と${area}」（${b}件）、「${area}だけ」は${o}件`, JSON.stringify([both, only]) === JSON.stringify([[[`全国と${area}`], Math.min(60, b), `${b}件`], [[`${area}だけ`], Math.min(60, o), `${o}件`, area]]), { both, only, b, o });
    }
    await page.selectOption('#jgArea', '');
    // 規模：設定の従業員の数で、申し込めないものを外す。はじめは絞らない
    const staff = Number(SAVED.biz.staff);
    const sizeOk = g => [...(g.employees || '').matchAll(/([\d,]+)名(以下|以上)/g)].every(([, k, w]) => (w === '以下' ? staff <= Number(k.replace(/,/g, '')) : staff >= Number(k.replace(/,/g, ''))));
    const sizeChip = page.locator('#v-find .fd-area button[data-v="size"]');
    const fitN = open.filter(sizeOk).length;
    const sized = [await sizeChip.textContent(), await sizeChip.getAttribute('aria-pressed')];
    await sizeChip.click();
    sized.push(await sizeChip.getAttribute('aria-pressed'), await counted());
    check(where, `Jグランツ：規模の札は、設定の従業員の数で申し込めるもの（${fitN}件）だけにする`, JSON.stringify(sized) === JSON.stringify([`従業員${staff}人で申し込めるもの`, 'false', 'true', `${fitN}件`]) && fitN < open.length === open.some(g => !sizeOk(g)), { sized, fitN, all: open.length });
    await sizeChip.click();
    const word = open[0].title.replace(/[【】「」（）()\[\]［］]/g, ' ').split(/\s+/).filter(w => w.length >= 3)[0] || open[0].title.slice(0, 3);
    await page.fill('#jgQ', word);
    const hit = open.filter(g => norm(`${g.title}\n${g.area}`).includes(norm(word))).length;
    check(where, `Jグランツ：キーワード「${word}」で絞る`, (await count(LISTED)) === Math.min(60, hit), { got: await count(LISTED), hit });
    if (pinned != null) await spyLive(page);
    await page.fill('#jgQ', 'このことばはどこにもないはず');
    // 0件の知らせは、どの画面とも同じ形：何をさがしたかを言い、条件を外すボタンを出す
    check(where, 'Jグランツ：合うものがないとき、何をさがしたかを言う', (await text('#v-find .nr .nr-text')) === '「このことばはどこにもないはず」に合う受付中の補助金は、ありません。', await text('#v-find .nr'));
    // 読み上げの欄にはしない。0件になったときに1回だけ「お知らせ」の欄で言い、0件のまま打ち足しても、どの読み上げの欄の文も変わらない
    // （件数の欄は「0件」のまま）
    if (pinned != null) {
      const nrLive = await page.locator('#v-find .nr').evaluate((el, live) => !!el.closest(live) || !!el.querySelector(live), LIVE);
      await settleSay(page);
      const first = await liveLog(page);
      const nrSaid = first.filter(x => x.at === 'ykSay');
      check(where, 'Jグランツ：0件は読み上げの欄ではなく、0件になったときに1回だけ「お知らせ」の欄で言う', !nrLive && JSON.stringify(nrSaid) === JSON.stringify([{ at: 'ykSay', text: '「このことばはどこにもないはず」に合う受付中の補助金は、ありません。' }]), { nrLive, first });
      await page.focus('#jgQ');
      await page.keyboard.press('End');
      await page.keyboard.type('zzzzzz');
      await page.waitForFunction(() => /zzzzzz」/.test(document.querySelector('#v-find .nr .nr-text').textContent));
      await settleSay(page);
      const typing = (await liveLog(page)).slice(first.length);
      check(where, 'Jグランツ：0件のまま打ち足しても、読み上げの欄の文は変わらない', typing.length === 0, typing);
    }
    await page.click('#v-find .nr .nr-clear:has-text("条件を外す")');
    await page.waitForSelector('#v-find .nr', { state: 'detached' });
    check(where, 'Jグランツ：「条件を外す」で一覧に戻り、フォーカスはことばの欄へ', (await page.inputValue('#jgQ')) === '' && (await count(LISTED)) === Math.min(60, open.length) && (await focusIs(page, '#jgQ')), await count(LISTED));
    await page.fill('#jgQ', '');
    if (open.length > 60) {
      await page.click('#v-find .fd-more button');
      check(where, 'Jグランツ：もっと見る', (await count(LISTED)) === Math.min(120, open.length), await count(LISTED));
      const left = await page.locator('#v-find .fd-more').allInnerTexts();
      check(where, 'Jグランツ：何件のうち何件を出しているかを言う', open.length > 120 ? left.length === 1 && left[0].includes(`${open.length.toLocaleString('ja-JP')}件のうち、120件を表示しています`) : left.length === 0, left);
    } else skip(where, 'Jグランツ：もっと見る', `受付中の補助金が60件より多くない（${open.length}件）`);
    await noOverflow('find（Jグランツ）');
    await shot('find-jgrants');
  }
  // データの日に、そういう補助金が無ければ、作った補助金と制度で見る（Jグランツの一覧を開いた、作った場合の文脈で）
  const heldC = await caseOf(
    'Jグランツ：同じ公募の制度の手順の期限を過ぎたものは、一覧と数に入れたまま、いつまでと文が制度の行と同じ',
    jgHeld[0],
    () => cases.heldGrant(data, today),
    `${today} に、制度の手順の期限を過ぎた補助金が、データに無い`,
    '#find',
    () => mode('受付中の補助金').click()
  );
  for (const g of heldC.files ? [heldC.item] : jgHeld) {
    const p = jgHeldProgOf(g, heldC.files ? heldC.files['programs/curated.json'] : data.programs);
    if (!p) {
      check(where, `Jグランツ：同じ公募の制度の手順の期限を過ぎた補助金（${g.id}）に、結ぶ制度がある`, false, g.id);
      continue;
    }
    const cut = [...p.cutoffs].filter(c => c.date < today).sort((a, b) => (a.date < b.date ? -1 : 1)).pop();
    // 文と一覧の日（「12月16日（水）」：docs/dates.md）
    const mdOf = ymd => forms.dayText(ymd, today);
    const flatOf = t => (t || '').replace(/\s+/g, '');
    // その補助金の題で絞る（締切の近い順の最初の60件に入るとは限らないので）。絞ったあとの画面にだけあるもの（そのカード）を待つ
    await page.fill('#jgQ', g.title);
    const sel = `${LISTED}[id="jg-${g.id}"]`;
    await page.waitForSelector(sel, { timeout: 5000 }).catch(() => undefined);
    const jc = (await count(sel))
      ? {
          when: flatOf(await page.locator(`${sel} .k-when`).textContent()),
          past: (await count(`${sel} .fd-cutpast`)) ? flatOf(await text(`${sel} .fd-cutpast`)) : '',
          link: await count(`${sel} a.lnk[href="#find/${encodeURIComponent(p.id)}"]`)
        }
      : null;
    const n = forms.daysBetween(today, g.end);
    // 締切の日と、同じ公募の制度の文にある時刻
    const until = `${mdOf(g.end)}${forms.timeOf(p.statusText)}まで`;
    check(
      where,
      `Jグランツ：同じ公募の制度（${p.id}）の手順の期限を過ぎた補助金（${g.id}）は、一覧と数に入れたまま、いつまでと文が制度の行と同じで、制度のくわしい内容へのリンクがある`,
      !!jc &&
        jc.when === flatOf(n > 99 ? until : `${n === 0 ? 'きょう' : n === 1 ? 'あした' : `あと${n}日`}${until}`) &&
        jc.past === flatOf(`${cut.what}は${mdOf(cut.date)}で締め切られました。すでに依頼した人だけが申請できます。`) &&
        jc.link === 1,
      jc
    );
    // そのリンクで、制度の行（くわしくが開いている）が見え、行の文も同じ
    if (jc && jc.link) {
      await page.click(`${sel} a.lnk[href="#find/${encodeURIComponent(p.id)}"]`);
      const row = `[id="prog-${p.id}"]`;
      await page.waitForSelector(`${row} .fd-dl`, { timeout: 5000 }).catch(() => undefined);
      check(where, `Jグランツ：制度のくわしい内容へのリンク（${p.id}）は、その制度の行を開いて見せ、手順の期限の文も同じ`, (await count(`${row} .fd-dl`)) === 1 && flatOf(await text(`${row} .fd-cutpast`)) === jc.past, await count(row));
      await mode('受付中の補助金').click();
    }
    await page.fill('#jgQ', '');
  }
  await heldC.done();
  await mode('すべての制度').click();
  check(where, 'すべての制度にもどると、設定とくらべた段階も、行に付いたまま', (await count('#v-find .fd-row .fd-lv')) === (await count('#v-find .fd-row')) && (await count('#v-find .fd-row')) > 0, undefined);
}

/** 作ったデータ（checks/shared/made.cjs）で：Jグランツの補助金 */
async function made(R) {
  for (const size of SIZES) {
    const { where, page, day, go, noOverflow, done } = await openMade(R, size);
    // Jグランツ
    await go('find');
    await page.click('#v-find .fd-modes button:has-text("受付中の補助金")');
    const ROWS = '#fd-grants .k-rows > .fd-jg';
    // 行の文（つづけて：いつまで・題・地域と規模・金額）
    const cards = await page.locator(ROWS).evaluateAll(ls => ls.map(li => ({ when: li.querySelector('.k-when').textContent, name: li.querySelector('h3').textContent, sub: li.querySelector('.k-sub').textContent, amt: li.querySelector('.k-amt').textContent })));
    check(where, 'Jグランツ：受付が終わったものと、こわれた項目は出さない', cards.length === 4 && (await page.locator('#fd-grants .k-cnt').innerText()) === '4件', cards.length);
    check(where, 'Jグランツ：締切の近い順（締切のないものは最後）', cards[0].name === '地域がたくさんある補助金' && cards[3].name.includes('LLLL'), cards.map(c => c.name.slice(0, 30)));
    check(where, 'Jグランツ：万円と、きょうまで', cards[0].amt === '上限200万円' && cards[0].when === `きょう${forms.dayText(day(0), day(0))}まで` && cards[0].sub.includes('北海道、青森県、岩手県、宮城県、秋田県、山形県、福島県、茨城県、ほか5地域') && cards[0].sub.includes('20名以下'), cards[0]);
    check(where, 'Jグランツ：億円と、あとN日', cards[1].amt === '上限250億円' && cards[1].when === `あと40日${forms.dayText(day(40), day(0))}まで`, cards[1]);
    check(where, 'Jグランツ：これから受付（始まる日と、締切の日）', cards[2].when === `受付前${forms.dayText(day(5), day(0))}から` && cards[2].sub.includes(`締切：${forms.dayText(day(400), day(0))}`) && cards[2].amt === '上限1億2,346万円', cards[2]);
    check(where, 'Jグランツ：上限額や締切が分からないとき', cards[3].amt === '上限額の記載なし' && cards[3].when === '受付中締切の記載なし', { when: cards[3].when, amt: cards[3].amt });
    const jHrefs = await page.locator(`${ROWS} a`).evaluateAll(as => as.map(a => a.getAttribute('href')));
    check(where, 'Jグランツ：https でないリンクは出さない', JSON.stringify(jHrefs) === JSON.stringify(['https://www.jgrants-portal.go.jp/subsidy/j1', 'https://www.jgrants-portal.go.jp/subsidy/j5']), jHrefs);
    const opts = await page.locator('#jgArea option').allInnerTexts();
    check(where, 'Jグランツ：地域の選択肢', opts[0] === 'えらばない' && opts.includes('宮城県') && !opts.includes('全国') && opts.length === 48 && (await page.locator('#v-find .fd-area button[data-v="全国"]').count()) === 1, opts);
    await page.selectOption('#jgArea', '宮城県');
    await page.click('#v-find .fd-area .chips button:has-text("宮城県だけ")');
    check(where, 'Jグランツ：並んだ地域の1つでも絞れる', (await page.locator(ROWS).count()) === 1, undefined);
    await page.selectOption('#jgArea', '');
    await noOverflow('find（Jグランツ、長い文字列）');
    await page.screenshot({ path: SHOTS ? path.join(SHOTS, `synthetic-jgrants-${size.name}.png`) : undefined, fullPage: true });
    await done();
  }
}

/** 公募・意見募集とAIが書いた動きを足したデータ（checks/shared/calls.cjs）で：読み上げの名前 */
async function calls(R) {
  for (const size of SIZES) {
    const { tour, done } = await openCalls(R, size);
    await tour('find', '#v-find .fd-row');
    await done();
  }
}

/** アドレスの1件が、いまのデータに無いとき（checks/shared/nothere.cjs）：無い制度・補助金と、受付を終えた補助金 */
async function notHere(R) {
  const { today } = R;
  for (const [width, scheme] of FRAMES) {
    const { where, page, yesterday, ended, endedC, arrive, fromHome, count, once, sayOf, done } = await openNotHere(R, [width, scheme]);
    await fromHome();
    const title = 'この制度・補助金は、いまの一覧にありません。';
    const r = await arrive('find/zz-もう無い補助金', 'find');
    check(where, '制度をさがす：無いものを指すと、一覧の上に1行', r.lines === 1 && r.line.startsWith(title) && r.line.includes('受付中の補助金の一覧は、集めるたびに入れかわります。') && !r.line.includes('終わりました'), r);
    check(where, '制度をさがす：行き先は制度をさがすとサイト内をさがす', JSON.stringify(r.ways) === JSON.stringify([['#find', '「制度をさがす」へ'], ['#search', 'サイト内をさがす']]), r.ways);
    check(where, '制度をさがす：制度の一覧は、いつもどおり下に出る', (await count('#v-find .k-sec .fd-row')) > 0, undefined);
    check(where, '制度をさがす：アドレスは書きかえず、1回だけ読み上げる', r.hash === '#find/zz-もう無い補助金' && once(r.said, sayOf(title, '受付中の補助金の一覧は、集めるたびに入れかわります。')), r);
    cases.ran(where, '制度をさがす：受付を終えた補助金は、集めた記録の締切の日を言う', ended, '受付中の補助金が、データに無い', endedC && endedC.from);
    {
      const r2 = await arrive('find/' + encodeURIComponent(ended.id), 'find');
      // 日付は、文と一覧の日の形（「12月16日（水）」：docs/dates.md）
      const endedSaid = `この補助金は、もう一覧に並べていません。受付は${forms.dayText(yesterday, today)}で終わりました。`;
      check(where, '制度をさがす：受付を終えた補助金は、集めた記録の締切の日（きのう）を言う', r2.line.replace(/\s+/g, '').startsWith(endedSaid) && r2.lines === 1, r2.line);
      check(where, '制度をさがす：受付を終えた補助金の行は出さない', (await page.locator(`#v-find [id="jg-${ended.id}"], #v-find #fd-here`).count()) === 0, undefined);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `nothere-find-ended-${width}-${scheme}.png`) });
    }
    await done();
  }
}

/** 受付中の補助金（Jグランツ）のファイルが読めないとき */
async function failed(R) {
  const where = '読み込みの失敗';
  console.log(`\n== ${where}（受付中の補助金のファイルが無い） ==`);
  const { context, page } = await openNoGrants(R, 'find');
  // 必須でないファイル（Jグランツ）が無くても、画面は出る
  await page.click('#v-find .fd-modes button:has-text("受付中の補助金")');
  check(
    where,
    'Jグランツが読めなくても、ほかは動く（ファイルが無くても「読み込めませんでした」と伝え、読み直せる。運営の言い方「まだ集めていません」は出さない）',
    (await page.locator('#v-find .fd-jg-state h2').innerText()) === 'Jグランツの補助金を読み込めませんでした' &&
      (await page.locator('#v-find .fd-jg-state button:has-text("もう一度読み込む")').count()) === 1 &&
      !(await page.locator('#v-find').innerText()).includes('まだ集めていません'),
    await page.locator('#v-find .fd-jg-state').innerText()
  );
  await context.close();
}

/** 1件を見せる動きが止まる位置（checks/shared/reveal.cjs）：制度と、受付中の補助金 */
async function reveal(R) {
  const { data, today } = R;
  const where = '1件を見せて止まる位置';
  console.log(`\n== ${where} ==`);
  const kinds = [];
  const prog = data.programs[data.programs.length - 1];
  if (prog) kinds.push({ name: '制度（すべての制度の一覧の中）', addr: 'find/' + encodeURIComponent(prog.id), sel: `[id="prog-${prog.id}"]` });
  else skip(where, '制度', '制度が無い');
  // 補助金：その日に受付中のもの（受付の始まりと締切のあいだ。採択のあとの手続きは除く）。無ければ、実際の補助金を写して、
  // 受付中のものを1件つくる（scripts/lib/cases.cjs の openGrant と同じ形。確かめの文脈の中だけ）
  const ymd = s => String(s || '').slice(0, 10);
  const listed = data.jgrants.items.filter(g => !g.procedure && g.start && g.end && ymd(g.start) <= today && ymd(g.end) >= today);
  let grant = listed[listed.length - 1] || null;
  let grantFile = null;
  const src = grant ? null : data.jgrants.items.find(g => !g.procedure);
  if (src) {
    const shift = n => new Date(Date.parse(today + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
    const id = 'syn' + String(src.id).replace(/[^A-Za-z0-9]/g, '');
    grant = { ...JSON.parse(JSON.stringify(src)), id, title: '確かめ用：' + src.title, start: shift(-20), end: shift(30), url: `https://www.jgrants-portal.go.jp/subsidy/${id}` };
    delete grant.procedure;
    grantFile = { ...data.jgrants, items: [...data.jgrants.items, grant] };
  }
  if (grant) kinds.push({ name: '補助金（「この補助金」）', addr: 'find/' + encodeURIComponent(grant.id), sel: `[id="jg-${grant.id}"]` });
  else skip(where, '補助金', 'Jグランツの補助金が無い');
  await revealStops(R, where, kinds, grantFile);
}

/**
 * 行の右のボタン：ことばは、申請の準備のようす（まだ・準備している・提出した・準備の途中で受付が終わった）で決まり、押すと、その制度が開く。
 * 制度をさがすの2つの一覧とマイページで、同じ制度には同じボタン
 */
async function acts(R) {
  const { data, today } = R;
  const { isOverP, isCutPastP } = progRules(today);
  for (const [width, scheme] of [[1440, 'light'], [390, 'dark']]) {
    const where = `行のボタン/${width}`;
    console.log(`\n== ${where} ==`);
    const who = people(data, today);
    const { page, go, apps, focusOn, done } = await openSaved(R, where, { width, scheme, saved: { 'yukue.profile': SAVED.person, 'yukue.apps': who.apps } });
    const wordOf = (p, lv, chosen) => {
      const rec = who.apps[p.id];
      if (rec && (rec.done || isOverP(p))) return '記録を見る';
      if (isOverP(p)) return '次の回を待つ';
      if (!p.apply) return '公式ページを開く';
      if (rec) return '準備を続ける';
      if (isCutPastP(p)) return '申請の準備をする（依頼済みの人）';
      return !chosen && lv && lv !== 'high' ? '条件を確かめる' : '申請の準備をする';
    };
    await go('find');
    // 一覧を切りかえると、下がぜんぶ入れかわる。フォーカスは押したボタンに残るので、帯の答えを読み上げる
    await page.evaluate(() => {
      const el = document.querySelector('#v-find .k-band [role="status"]');
      new MutationObserver(() => window.__said.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
    });
    for (const list of ['すべての制度', '受付中の補助金', '合う制度']) {
      await page.evaluate(() => (window.__said = []));
      await page.click(`#v-find .fd-modes button:has-text("${list}")`);
      const r = await page.evaluate(() => ({ answer: document.querySelector('#v-find .k-band .k-ans').textContent, said: window.__said, on: document.activeElement.getAttribute('aria-pressed') }));
      check(where, `「${list}」に切りかえると、帯の答えを、そのまま1回だけ読み上げる`, r.said.length === 1 && r.said[0] === r.answer && /。$/.test(r.answer) && r.on === 'true', r);
    }
    for (const list of ['すべての制度', '合う制度']) {
      await page.click(`#v-find .fd-modes button:has-text("${list}")`);
      await openAllRows(page);
      const rows = await readRows(page);
      const bad = rows.filter(r => !r.act.startsWith(`${wordOf(data.programs.find(p => p.id === r.id), r.lv)}：`));
      check(where, `${list}：どの行のボタンも、申請の準備のようすに合うことば`, rows.length === data.programs.length && bad.length === 0, bad.slice(0, 4).map(r => `${r.id}　${r.act}`));
    }
    const kinds = [['準備を続ける', who.begun], ['記録を見る', who.sent], ['記録を見る', who.late]];
    for (const [word, p] of kinds) {
      if (!p) {
        skip(where, `「${word}」のボタン`, '合う制度がデータに無い');
        continue;
      }
      const btn = `[id="prog-${p.id}"] button[data-act]`;
      await page.click(btn);
      await page.waitForSelector('#ap-name');
      check(where, `制度をさがすの「${word}」（${p.id}）で、その制度の準備が開く`, (await page.locator('#ap-name').innerText()) === p.name && (await page.evaluate(() => decodeURIComponent(location.hash))).startsWith(`#apply/${p.id}`), await page.locator('#ap-name').innerText());
      await page.goBack();
      await page.waitForSelector(btn);
      check(where, `「戻る」で制度をさがすにもどると、一覧は開いたまま、フォーカスは押したボタンへ（${p.id}）`, await focusOn(btn), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 120)));
    }
    // 開いて戻っただけでは、記録は変わらない
    check(where, '記録を見て戻っただけでは、申請の記録は変わらない', JSON.stringify(await apps()) === JSON.stringify(who.apps), await apps());
    await go('me');
    for (const [word, p] of kinds.filter(([, p]) => p)) {
      const row = `#v-me [data-app="${p.id}"]`;
      check(where, `マイページの行のボタンも、同じことば（${word}：${p.id}）`, (await page.locator(`${row} button[data-act]`).textContent()) === `${word}：${shortOf(p)}`, await page.locator(`${row} .k-act`).textContent());
      await page.click(`${row} button[data-act]`);
      await page.waitForSelector('#ap-name');
      check(where, `マイページの「${word}」（${p.id}）で、その制度の準備が開く`, (await page.locator('#ap-name').innerText()) === p.name, await page.locator('#ap-name').innerText());
      await go('me');
    }
    // 1件を指すアドレスで来ると、その制度の行が開いて見え、フォーカスはその行の中（読みはじめの所）
    if (who.begun) {
      const row = `[id="prog-${who.begun.id}"]`;
      await page.evaluate(h => (location.hash = h), `find/${encodeURIComponent(who.begun.id)}`);
      await page.waitForSelector(`${row} .fd-dl`);
      const inRow = await page.waitForFunction(s => !!document.activeElement && !!document.activeElement.closest(s), row, { timeout: 5000 }).then(() => true).catch(() => false);
      const top = await page.locator(row).evaluate(e => ({ top: e.getBoundingClientRect().top, band: document.querySelector('.hdr').getBoundingClientRect().bottom, h: innerHeight }));
      check(where, `アドレスで指された制度（${who.begun.id}）は、くわしくが開いて見え、フォーカスはその行の中`, inRow && top.top >= top.band - 1 && top.top < top.h / 2, top);
    }
    // 次の回を待つ：押すとウォッチの待ち受けに入り、もう一度押すと外れる
    const wait = data.programs.find(p => isOverP(p) && !who.apps[p.id]);
    if (wait) {
      await go('find');
      const b = page.locator(`[id="prog-${wait.id}"] .k-act button`).first();
      const conds = () => page.evaluate(() => ((JSON.parse(localStorage.getItem('yukue.watch') || '{}') || {}).conds || []).length);
      const n0 = await conds();
      await b.click();
      const on = { n: await conds(), pressed: await b.getAttribute('aria-pressed'), t: await b.textContent() };
      await b.click();
      check(where, `受付が終わった制度（${wait.id}）の「次の回を待つ」で、ウォッチの待ち受けに入り、もう一度押すと外れる`, on.n === n0 + 1 && on.pressed === 'true' && on.t === `待ち受け中：${shortOf(wait)}` && (await conds()) === n0 && (await b.getAttribute('aria-pressed')) === 'false', on);
    } else skip(where, '「次の回を待つ」', '受付が終わった制度がデータに無い');
    await done();
  }
}

/**
 * 載せたものだけを言う：制度をさがす・マイページ・申請の準備に出る金額・日付・制度の名前が、どれもデータのファイル（と、保存した記録）にある。
 * 画面が作った数や、前の見本の日付・名前が残っていないか
 */
async function facts(R) {
  const { data, today } = R;
  const where = '載せたものだけ';
  console.log(`\n== ${where} ==`);
  const who = people(data, today);
  const flat = s => String(s).normalize('NFKC').replace(/\s+/g, '');
  /** 文の中の日（YYYY-MM-DD。年の無い日は、月と日だけ）と金額（「5万円」。上限・最大などの前のことばは取らない） */
  const DAY = /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/g;
  const YEN = /[\d,.]+(?:兆|億|万|千)?(?:[\d,]+万?)?円/g;
  const daysIn = s => [...flat(s).matchAll(DAY)].map(m => `${m[1] || ''}/${Number(m[2])}/${Number(m[3])}`);
  const yenIn = s => [...flat(s).matchAll(YEN)].map(m => m[0].replace(/,/g, ''));
  const strings = [];
  const walkIn = x => {
    if (typeof x === 'string') strings.push(x);
    else if (Array.isArray(x)) x.forEach(walkIn);
    else if (x && typeof x === 'object') Object.values(x).forEach(walkIn);
  };
  walkIn(data.programs);
  const DAYS = new Set();
  const YENS = new Set();
  const addDay = ymd => {
    const [y, m, d] = ymd.split('-').map(Number);
    for (const k of [`${y}/${m}/${d}`, `/${m}/${d}`]) DAYS.add(k);
  };
  for (const s of strings) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) addDay(s);
    for (const d of daysIn(s)) DAYS.add(d).add(d.replace(/^\d+/, ''));
    for (const y of yenIn(s)) YENS.add(y);
  }
  for (const g of data.jgrants.items) for (const x of [g.start, g.end]) if (x) addDay(x.slice(0, 10));
  for (const g of data.jgrants.items) for (const s of [g.title, g.area, g.employees]) if (s) (daysIn(s).forEach(d => DAYS.add(d).add(d.replace(/^\d+/, ''))), yenIn(s).forEach(y => YENS.add(y)));
  addDay(forms.jstOf(data.jgrants.generatedAt).ymd);
  for (const x of [today, who.yesterday]) addDay(x);
  // 補助金の上限額：円の数を、画面と同じ決まり（1万円から先は万円・億円）で
  const man = yen => {
    if (yen < 1e4) return `${yen}円`;
    const n = yen / 1e4 >= 100 ? Math.round(yen / 1e4) : Math.round(yen / 1e3) / 10;
    return n < 1e4 ? `${n}万円` : `${Math.floor(n / 1e4)}億${n % 1e4 ? `${n % 1e4}万` : ''}円`;
  };
  for (const g of data.jgrants.items) if (g.maxAmount) YENS.add(man(g.maxAmount));
  // 設定の項目のことば（世帯の年収の目安「370万〜910万円」）は、データではなく、えらぶ札
  const NAMES = new Set([...data.programs.flatMap(p => [p.name, shortOf(p)]), ...data.jgrants.items.map(g => g.title)]);
  const { page, go, done } = await openSaved(R, where, { width: 1440, saved: { 'yukue.profile': SAVED.person, 'yukue.apps': who.apps, 'yukue.watch': { deadlines: data.programs.filter(p => p.deadline && p.deadline >= today).map(p => ({ key: `p:${p.id}` })) } } });
  /** いまの画面の、開けるものをみな開いてから、文と行の名前を読む */
  const look = async name => {
    await page.evaluate(() => document.querySelectorAll('main .k-more-b[aria-expanded="false"], main .k-fold-t[aria-expanded="false"]').forEach(b => b.click()));
    await page.waitForFunction(() => !document.querySelector('main .k-more-b[aria-expanded="false"], main .k-fold-t[aria-expanded="false"]'));
    const t = await page.evaluate(() => {
      const main = document.getElementById('main').cloneNode(true);
      main.querySelectorAll('#pf-income, .fd-facts, .k-dl2, textarea, select, .foot').forEach(el => el.remove());
      // 要素の切れ目で、となりの数がつながらないように
      main.querySelectorAll('p, li, dd, dt, h1, h2, h3, div, span.nb, b, button').forEach(el => el.append(' '));
      return { text: main.textContent, names: [...document.querySelectorAll('main .fd-row h3, main [data-app] h3, main #ap-name')].map(h => h.textContent) };
    });
    // 数と単位のあいだに要素の切れ目がある所（大きな数）は、日付と金額には無い
    const text = t.text.replace(/ +/g, ' ');
    const days = [...new Set(text.split(' ').flatMap(daysIn))].filter(d => !DAYS.has(d));
    const yens = [...new Set(text.split(' ').flatMap(yenIn))].filter(y => !YENS.has(y));
    const names = t.names.filter(n => !NAMES.has(n) && n !== 'いまの一覧に無い制度の記録');
    check(where, `${name}：日付は、どれもデータか記録にある日`, days.length === 0, days);
    check(where, `${name}：金額は、どれもデータにある金額`, yens.length === 0, yens);
    check(where, `${name}：行の名前は、どれもデータの名前`, names.length === 0, names);
    check(where, `${name}：見本の文が残っていない`, !/見本|サンプル|はじめの例にもどす/.test(text), (text.match(/.{0,20}(見本|サンプル|はじめの例にもどす).{0,20}/) || [])[0]);
  };
  await go('find');
  for (const m of ['合う制度', 'すべての制度', '受付中の補助金']) {
    await page.click(`#v-find .fd-modes button:has-text("${m}")`);
    if (m !== '受付中の補助金') await openAllRows(page);
    await look(`制度をさがす（${m}）`);
  }
  await go('me');
  await look('マイページ');
  for (const p of data.programs.filter(x => x.apply)) {
    await go(`apply/${encodeURIComponent(p.id)}`);
    await page.waitForFunction(n => document.getElementById('ap-name').textContent === n, p.name);
    await look(`申請の準備（${p.id}）`);
  }
  await done();
}

/** 3つの画面（制度をさがす・マイページ・申請の準備）の大きさ：どの幅でもはみ出さない・切れない。電話では、最初の画面に1行目が入り、指で押せる */
async function sizes(R) {
  const { data, today } = R;
  const who = people(data, today);
  const saved = { 'yukue.profile': SAVED.person, 'yukue.apps': who.apps };
  const id = (who.begun || data.programs.find(p => p.apply)).id;
  const VIEWS = [
    ['制度をさがす（合う制度）', 'find', '合う制度', '#fd-now .fd-row, #fd-cond .fd-row, #fd-when .fd-row'],
    ['制度をさがす（すべて）', 'find', 'すべての制度', '#v-find .fd-row'],
    ['制度をさがす（補助金）', 'find', '受付中の補助金', '#v-find .fd-jg'],
    ['マイページ', 'me', '', '#me-apps .k-row'],
    ['申請の準備', `apply/${id}`, '', '#ap-check .k-ck li, #ap-needs .k-ck li']
  ];
  const { page, go, done } = await openSaved(R, '大きさ', { width: 1440, saved });
  for (const [name, hash, mode, first] of VIEWS) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await go(hash);
    if (mode) await page.click(`#v-find .fd-modes button:has-text("${mode}")`);
    await page.evaluate(() => document.querySelectorAll('main .k-more-b[aria-expanded="false"]').forEach((b, i) => i < 3 && b.click()));
    const bad = [];
    const small = [];
    for (const w of widths(...MORE_WIDTHS, 360, 390, 1280, COL.widest, 1920)) {
      await page.setViewportSize({ width: w, height: 900 });
      const r = await page.evaluate(() => {
        const out = { doc: document.documentElement.scrollWidth - innerWidth, cut: [], small: [] };
        const main = document.getElementById('main').getBoundingClientRect();
        // 横に送る列（帯のメニュー・立場と地域の札）は、列の中で送って見る。ここでは見ない
        for (const el of document.querySelectorAll('main .view *')) {
          if (!el.childNodes.length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
          const b = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          if (!b.width || st.visibility === 'hidden' || el.closest('.sr, option, .k-local, .fd-aud, .fd-area .chips, .ap-hl-b')) continue;
          const what = `${el.tagName.toLowerCase()}.${el.className} ${el.textContent.trim().slice(0, 20)}`;
          if (b.right > main.right + 1 || b.left < main.left - 1 || (st.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1)) out.cut.push(what);
          if (parseFloat(st.fontSize) < 15 && !el.closest('.ai-tag')) out.small.push(`${st.fontSize} ${what}`);
        }
        return out;
      });
      if (r.doc > 0 || r.cut.length) bad.push({ w, doc: r.doc, cut: r.cut.slice(0, 3) });
      if (r.small.length) small.push({ w, small: r.small.slice(0, 3) });
    }
    check('大きさ', `${name}：どの幅でも、横にはみ出さず、文字が欠けない`, bad.length === 0, bad.slice(0, 4));
    check('大きさ', `${name}：どの幅でも、15px より小さい字が無い`, small.length === 0, small.slice(0, 4));
  }
  await done();
  // 電話（390×844、指で操作する）：最初の画面に、いちばん上の行の名前が（長い名前なら、そのはじめの行が）入る。指で押すものは、高さ44px
  const ph = await openSaved(R, '大きさ', { width: 390, height: 844, saved, phone: true });
  for (const [name, hash, mode, first] of VIEWS) {
    const { page } = ph;
    await ph.go(hash);
    if (mode) await page.click(`#v-find .fd-modes button:has-text("${mode}")`);
    await page.evaluate(() => scrollTo(0, 0));
    const f = await page.evaluate(sel => {
      const row = document.querySelector(sel);
      const named = row && (row.querySelector('h3, label') || row);
      const range = document.createRange();
      if (named) range.selectNodeContents(named);
      const line = named && [...range.getClientRects()].find(r => r.width > 8);
      const tab = document.querySelector('.tabbar').getBoundingClientRect();
      return { bottom: line && Math.round(line.bottom), whole: named && Math.round(named.getBoundingClientRect().bottom), fold: Math.round(tab.top) };
    }, first);
    check('大きさ', `${name}：電話の最初の画面に、いちばん上の行の名前が（長ければ、はじめの行が）見えている`, !!f.bottom && f.bottom <= f.fold, f);
    await page.evaluate(() => document.querySelectorAll('main .k-more-b[aria-expanded="false"]').forEach((b, i) => i < 3 && b.click()));
    const low = await page.evaluate(() =>
      [...document.querySelectorAll('main .view :is(button, a[href], select, input:not([type="checkbox"], [type="file"]))')]
        .filter(el => el.getClientRects().length && !el.closest('.sr'))
        .map(el => {
          const b = el.getBoundingClientRect();
          // 疑似要素で広げた押せる範囲も数える：上下 22px の所を押したときに、その要素に当たるか
          el.scrollIntoView({ block: 'center' });
          const r = el.getClientRects()[0];
          const x = r.left + Math.min(r.width / 2, 40);
          const y = r.top + r.height / 2;
          const hits = d => {
            const at = document.elementFromPoint(x, y + d);
            return !!at && (el.contains(at) || at === el);
          };
          return { t: `${el.className} ${el.textContent.trim().slice(0, 16)}`, h: Math.round(b.height), ok: r.height >= 43.5 || (hits(-20) && hits(20)) };
        })
        .filter(x => !x.ok)
    );
    check('大きさ', `${name}：電話では、押すものの高さが 44px ある`, low.length === 0, { n: low.length, low: low.slice(0, 6) });
  }
  await ph.done();
}

/**
 * どのアドレスが、どの一覧を見せるか：#find は、読む人が最後にえらんだ一覧、#find/制度 は、その制度がある一覧。
 * 「戻る」なら、離れたときの位置から。メニューで来たら、上から（見出しにフォーカス）。1件を指すアドレスで、ほかの一覧を押したら、
 * アドレスから1件が外れ（履歴に積む）、ページもフォーカスも動かない
 */
async function lists(R) {
  const { data } = R;
  const prog = data.programs[data.programs.length - 1];
  for (const [width, phone] of [[390, true], [1440, false]]) {
    const where = `制度をさがす：アドレスと一覧/${width}`;
    console.log(`\n== ${where} ==`);
    const { page, go, done } = await openSaved(R, where, { width, height: phone ? 844 : 900, phone, saved: { 'yukue.profile': SAVED.biz } });
    /** ページが止まってからの、いまのようす */
    const now = async () => {
      // 前に数えた分を消してから数える（残っていると、押してすぐの、動きだす前のようすを読む）
      await page.evaluate(() => {
        window.ykSame = 0;
        window.ykLast = null;
      });
      await page.waitForFunction(() => {
        const w = window;
        w.ykSame = w.ykLast === scrollY ? (w.ykSame || 0) + 1 : 0;
        w.ykLast = scrollY;
        return w.ykSame > 20;
      });
      return page.evaluate(() => {
        const at = document.activeElement;
        const on = document.querySelector('#v-find .fd-modes button[aria-pressed="true"]');
        const top = [...document.querySelectorAll('#v-find .fd-row')].find(r => r.getBoundingClientRect().bottom > 120);
        return { hash: decodeURIComponent(location.hash), y: Math.round(scrollY), mode: on ? on.textContent.replace(/\s+/g, '') : '', top: top ? top.id : '', focus: at ? at.id || at.tagName : '', focusText: at ? at.textContent.replace(/\s+/g, '').slice(0, 30) : '', n: history.length };
      });
    };
    const mode = name => page.locator('#v-find .fd-modes button', { hasText: name });
    const menu = view => page.locator(`:is(.hdr, .tabbar) a[href="#${view}"]:visible`).first();
    const FIT_MODE = '合う制度';
    const same = (a, b) => a.mode === b.mode && a.top === b.top && Math.abs(a.y - b.y) <= 2;

    // 合う制度の一覧の途中 → ホーム → その制度 → 2回もどる
    await go('find');
    await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }));
    const left = await now();
    check(where, '確かめの前：合う制度の一覧の途中にいる', left.mode.includes(FIT_MODE) && left.y > 500 && !!left.top, left);
    // 位置の目印（上に見えている行を指す、リンクの行き先か id）は、止まってから0.4秒で履歴の項目に書かれる
    await page.waitForFunction(() => history.state && history.state.ykAt && Math.abs(history.state.ykAt.y - scrollY) <= 1, null, { timeout: 4000 }).catch(() => undefined);
    /** 目印と、それがいま指している所の字。渡さなければ、いまの履歴の項目に書いてある目印 */
    const pointed = mark =>
      page.evaluate(m => {
        const at = m || (history.state && history.state.ykAt && history.state.ykAt.mark) || '';
        const el = at && document.querySelector('#main').querySelector(at);
        return { mark: at, text: el ? el.textContent.replace(/\s+/g, '').slice(0, 40) : '' };
      }, mark);
    const sign = await pointed();
    await go('home');
    await go('find/' + encodeURIComponent(prog.id));
    const item = await now();
    check(where, '#find/制度：すべての制度の一覧で、その制度が見える', item.mode.includes('すべての制度') && item.y > 0, item);
    await page.goBack();
    await page.waitForSelector('section.view[data-view="home"]');
    await page.goBack();
    await page.waitForSelector('#v-find');
    const back = await now();
    check(where, '2回もどると、離れたときの一覧の、離れたときの所', back.hash === '#find' && same(back, left), { left, back });
    await page.reload();
    await page.waitForSelector('#v-find .fd-row');
    await page.waitForLoadState('networkidle');
    const again = await now();
    check(where, '読み込み直しても、同じ一覧の同じ所', same(again, left), { left, again });
    // 部品が自分で付けた通し番号の id（React の useId）を目印にすると、読み込み直したあとは、ほかの行を指すか、無くなる
    const kept = sign.mark ? await pointed(sign.mark) : null;
    check(where, '離れるときに覚えた位置の目印は、読み込み直したあとも、同じ行を指す', !!sign.text && kept.text === sign.text, { sign, kept });

    // 制度を指したまま、メニューの「制度をさがす」
    await go('find/' + encodeURIComponent(prog.id));
    await now();
    await menu('find').click();
    const byMenu = await now();
    check(where, '#find/制度 で、メニューの「制度をさがす」：自分の一覧の、いちばん上から。フォーカスは見出し', byMenu.hash === '#find' && byMenu.mode.includes(FIT_MODE) && byMenu.y === 0 && byMenu.focus === 'H1', byMenu);
    await page.goBack();
    const toItem = await now();
    check(where, 'そこで「戻る」と、その制度', toItem.hash === '#find/' + prog.id && toItem.mode.includes('すべての制度') && Math.abs(toItem.y - item.y) <= 200 && toItem.y > 0, { item, toItem });

    // 制度を指したまま、ほかの一覧を押す
    await mode('受付中の補助金').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy({ top: 40, behavior: 'instant' }));
    const before = await now();
    // Playwright の click は、押す前にページを数px動かすことがあるので、ページの中で押す
    await mode('受付中の補助金').evaluate(b => {
      b.focus({ preventScroll: true });
      b.click();
    });
    const press = await now();
    check(where, '#find/制度 で「受付中の補助金」を押す：アドレスから制度が外れ、ページもフォーカスも動かない', press.hash === '#find' && press.mode.includes('受付中の補助金') && press.focusText === '受付中の補助金' && Math.abs(press.y - before.y) <= 1 && press.n >= before.n, { before, press });
    await page.goBack();
    const undo = await now();
    check(where, 'そこで「戻る」と、その制度', undo.hash === '#find/' + prog.id && undo.mode.includes('すべての制度'), undo);
    await page.goForward();
    const redo = await now();
    check(where, '「進む」と、えらんだ一覧', redo.hash === '#find' && redo.mode.includes('受付中の補助金'), redo);

    // 前に指した1件は、指していないアドレスには残らない：見出しから始まり、Tab でうしろへ飛ばない
    await go('find/' + encodeURIComponent(prog.id));
    await now();
    await menu('home').click();
    await page.waitForSelector('section.view[data-view="home"]');
    await menu('find').click();
    await page.waitForSelector('#v-find');
    const fresh = await now();
    await page.keyboard.press('Tab');
    const tab = await now();
    check(where, '1件を開いたあと、メニューで来ると、見出しから始まる（Tab で、前の1件の所へ飛ばない）', fresh.y === 0 && fresh.focus === 'H1' && tab.y < 300, { fresh, tab });
    await done();
  }
}

module.exports = { walk, made, calls, notHere, failed, reveal, lists, acts, facts, sizes };

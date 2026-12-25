/*
 * 部分「about」：このサイトについて。
 *
 * 約束：画面の数（情報源・載せているもの・掲載中の数・集めた日時）は、どれもデータのファイルを数えたもの。集められなかったものは、
 * わけをふつうのことばで言い、発表元のページへ行ける。データに書いてある利用の条件と出典は、みなページにある。収集の記録が遅い・無い・
 * こわれているときは、そう言い、分からない数を言わない。
 */
const fs = require('fs');
const path = require('path');
const cases = require('../lib/cases.cjs');
const { STEP, COL, under, widths } = require('../lib/steps.cjs');
const {
  BASE, SHOTS, SITE_NAME, VIEW_TITLES, SIZES, SCHEMES, JARGON, check, skip, daysUntil, jst, heldOf, groupAt, agoAt, listedGrants, fontsSettled, getJson
} = require('../lib/kit.cjs');
const forms = require('../date-forms.cjs');
const { contrast } = require('../lib/pixels.cjs');
const { SET, openBuilt } = require('./shared/built.cjs');
const { lateMatterOf, openNoGrants, openLate } = require('./shared/late.cjs');
const { openMade } = require('./shared/made.cjs');
const { REPLIES, openNoFile } = require('./shared/nofile.cjs');

const WEB = path.join(__dirname, '../..');
const SECTIONS = ['about-sources', 'about-credits', 'about-rules', 'about-limits', 'about-privacy', 'about-apply'];
/** 取り方の呼び名（この順に数を言う） */
const HOW = { rss: '新着の配信', api: 'データの窓口', html: 'ページの巡回', file: 'ファイルの取り込み' };
/** 2つの収集の記録の名前（ホームとこのページで同じ） */
const UPDATES = '政策の動き・補助金';
const DATASETS = '事業・データの目録';
const RECORD_FILES = { updates: 'data/runs/latest.json', datasets: 'data/runs/datasets.json' };
const LOG = '#about-log';

const num = n => n.toLocaleString('ja-JP');
const flat = s => s.replace(/\s+/g, ' ').trim();
/** 空白のちがい（文節の切れ目・折り返さない空き）を見ないでくらべる */
const bare = s => s.replace(/\s+/g, '');
const isManual = s => s.refresh === 'manual';
const failedOf = sources => sources.filter(s => !s.ok && !isManual(s));
/** 同じ id は1つに数える */
const uniq = sources => [...new Map([...sources].reverse().map(s => [s.id, s])).values()];
const kindsOf = sources =>
  Object.keys(HOW)
    .map(k => [k, sources.filter(s => s.kind === k).length])
    .filter(([, n]) => n)
    .map(([k, n]) => `${HOW[k]} ${n}`)
    .join('・');
/** 人が読むページか（新着の配信のファイルや、機械が読む窓口ではない https） */
const human = h => h.startsWith('https://') && !/\.(rss|rdf|xml|atom)$|\/api\//.test(h);

/** 記録1つの行の文（ホームの「数字と情報の出どころ」と同じ） */
function lineOf(rec, today) {
  if (!rec || !rec.sources.length) return '収集の記録は、まだありません';
  const at = groupAt(rec.sources, today);
  const bad = failedOf(rec.sources).length;
  return at ? `${at} ・ ${rec.sources.length}の情報源${bad ? `（${bad}つは取れませんでした）` : ''}` : `${rec.sources.length}の情報源から、まだ取れていません`;
}

/** 画面に描かれている文（読み上げだけの文は除く）と、いまの形 */
const readPage = page =>
  page.evaluate(() => {
    const seen = el => {
      if (!el) return null;
      const c = el.cloneNode(true);
      for (const x of c.querySelectorAll('.sr')) x.remove();
      return c.textContent.replace(/\s+/g, ' ').trim();
    };
    const v = document.getElementById('v-about');
    const sec = document.getElementById('about-sources');
    const top = sec.querySelector('.k-rows');
    return {
      band: { ans: seen(v.querySelector('.k-band .k-ans')), n: seen(v.querySelector('.k-band .k-ans .n')) || '' },
      count: seen(sec.querySelector('.k-side .k-cnt')) || '',
      note: seen(sec.querySelector('.k-side .k-note')) || '',
      when: [...sec.querySelectorAll('.ab-when > div')].map(d => ({ k: seen(d.querySelector('dt')), v: seen(d.querySelector('dd')), state: d.dataset.state || null, failing: d.dataset.failing === 'true', again: !!d.querySelector('button') })),
      subjects: [...top.children].map(li => ({
        name: seen(li.querySelector('h3, h4')),
        n: seen(li.querySelector('.k-days')) || '',
        text: seen(li),
        state: [...li.querySelectorAll('.k-state')].map(seen),
        again: li.querySelectorAll('.k-state button').length,
        failing: !!(li.matches('[data-failing]') || li.querySelector('[data-failing]')),
        links: [...li.querySelectorAll('a')].map(a => a.getAttribute('href'))
      })),
      miss: [...sec.querySelectorAll('.ab-miss')].map(seen),
      log: sec.querySelector('#about-log > summary') ? seen(sec.querySelector('#about-log > summary')) : null
    };
  });

/** 「情報源ごとの記録」の行（読み上げだけの文は除く） */
const readLog = page =>
  page.locator(`${LOG} tbody tr`).evaluateAll(trs =>
    trs.map(tr => {
      const c = tr.cloneNode(true);
      for (const x of c.querySelectorAll('.sr')) x.remove();
      const cell = label => c.querySelector(`td[data-label="${label}"] > div`);
      const flat = s => s.replace(/\s+/g, ' ').trim();
      const subs = el => [...el.querySelectorAll('.ab-sub')].map(s => flat(s.textContent));
      const main = el => {
        const x = el.cloneNode(true);
        for (const s of x.querySelectorAll('.ab-sub')) s.remove();
        return flat(x.textContent);
      };
      return {
        state: tr.dataset.state,
        name: flat(c.querySelector('th').textContent),
        link: (tr.querySelector('th a') || { getAttribute: () => null }).getAttribute('href'),
        how: main(cell('取り方')),
        result: main(cell('結果')),
        why: subs(cell('結果')),
        listed: main(cell('掲載中')),
        more: subs(cell('掲載中')),
        got: main(cell('直近の確認')),
        checked: subs(cell('直近の確認')).join(' '),
        text: flat([...c.children].map(x => x.textContent).join(' '))
      };
    })
  );

/** 数がそろうまで（「読み込んでいます」が無くなるまで）待つ */
const settled = page =>
  page.waitForFunction(() => !/読み込んでいます/.test((document.getElementById('about-sources') || { textContent: '読み込んでいます' }).textContent), null, { timeout: 8000 }).catch(() => undefined);
const openLog = async page => {
  if (!(await page.locator(LOG).evaluate(d => d.open))) await page.click(`${LOG} > summary`);
};

/**
 * 「情報源ごとの記録」の表を、描かれた行で測る（表が開いていること）。
 * stacked：1つずつ縦に並べた形か。narrow：本文の幅が、形の変わる幅（COL.rows）より狭いか。
 * dates：「…に確認」が2行以上に描かれた行（表の形で見る）。pieces：ことばのまとまり（日付・時刻・「に確認」・「取得 …件」・「新着 …件」）の
 * 途中で折り返したもの。past：字が、その欄か行の外に 0.5px より多く出ている所
 */
const tableLines = page =>
  page.evaluate(rows => {
    const t = document.querySelector('#about-log .ab-tbl');
    const main = [...document.querySelectorAll('body *')].find(e => getComputedStyle(e).containerName === 'main');
    const linesOf = range => {
      const tops = [];
      for (const q of range.getClientRects()) if (q.width > 0 && !tops.some(y => Math.abs(y - q.top) < 3)) tops.push(q.top);
      return tops.length;
    };
    const whole = el => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return linesOf(r);
    };
    const out = { stacked: getComputedStyle(t.querySelector('thead')).position === 'absolute', narrow: main.clientWidth < rows, main: main.clientWidth, rows: 0, dated: 0, counted: 0, dates: [], pieces: [], past: [], cols: [] };
    for (const tr of t.querySelectorAll('tbody tr')) {
      out.rows++;
      const name = tr.querySelector('th').innerText.trim();
      const cell = tr.querySelector('td[data-label="直近の確認"]');
      const date = cell.querySelector('.ab-sub');
      if (date) {
        out.dated++;
        if (whole(date) > 1) out.dates.push(`${name}：${date.textContent}`);
        for (const p of date.querySelectorAll('.ab-pc')) if (whole(p) > 1) out.pieces.push(`${name}：「${p.textContent}」`);
      }
      // 件数のまとまり：もとの文の中の場所を、描かれた行で
      const broken = (el, re) => {
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const nodes = [];
        let all = '';
        while (w.nextNode()) {
          nodes.push([w.currentNode, all.length]);
          all += w.currentNode.data;
        }
        const at = i => {
          const [n, from] = nodes.filter(([, f]) => f <= i).pop();
          return [n, i - from];
        };
        const found = [...all.matchAll(re)];
        for (const m of found) {
          const r = document.createRange();
          r.setStart(...at(m.index));
          const [n, o] = at(m.index + m[0].length - 1);
          r.setEnd(n, o + 1);
          if (linesOf(r) > 1) out.pieces.push(`${name}：「${m[0]}」`);
        }
        return found.length;
      };
      out.counted += broken(cell, /(?:取得|新着)\s[\d,]+件/g);
      // 結果の欄の日付（最後に集められた日・取り込んだ日）も、日と曜日のあいだや、日の途中で折らない
      broken(tr.querySelector('td[data-label="結果"]'), /\d+月\d+日（.）|\d+:\d\d/g);
      const row = tr.getBoundingClientRect();
      for (const td of tr.children) {
        const box = td.getBoundingClientRect();
        const walk = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (n.parentElement.closest('.sr') || !n.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) {
            const over = Math.max(r.right - box.right, r.right - row.right, box.left - r.left, row.left - r.left);
            if (over > 0.5) out.past.push(`${name}：「${n.textContent.trim()}」が ${Math.round(over * 10) / 10}px`);
          }
        }
      }
    }
    if (!out.stacked) out.cols = [...t.querySelectorAll('thead th')].map(th => Math.round(th.getBoundingClientRect().width));
    return out;
  }, COL.rows);

/** 表の形・まとまり・はみ出し（どの幅でも同じ約束） */
function checkTable(where, m) {
  const shape = m.narrow ? '1つずつ縦に並べた形' : '表の形';
  check(where, `情報源ごとの記録は、${shape}`, m.stacked === m.narrow, { stacked: m.stacked, main: m.main });
  check(where, `${shape}の「結果」と「直近の確認」：日付・時刻・「に確認」・件数のまとまりの途中で折り返さない`, m.rows > 0 && m.dated > 0 && m.counted > 0 && m.pieces.length === 0, { rows: m.rows, dated: m.dated, counted: m.counted, pieces: m.pieces.slice(0, 4), cols: m.cols });
  check(where, '情報源ごとの記録：どの行の字も、欄と行の中に収まる', m.past.length === 0, m.past.slice(0, 4));
}

/** 定例の発表しか届いていない情報源（収集のまとめの注意と同じ決まり：直近14日の項目が1件以上あり、どれも定例の発表） */
function routineIdsOf(run, items) {
  const runDay = jst(run.startedAt).ymd;
  const inWindow = {};
  for (const u of items) if (u.sourceId !== 'curated' && daysUntil(u.date, runDay) <= 13) (inWindow[u.sourceId] = inWindow[u.sourceId] || []).push(u);
  return run.sources.filter(s => s.ok && !isManual(s) && s.routine !== true && (inWindow[s.id] || []).length > 0 && inWindow[s.id].every(u => u.noise)).map(s => s.id);
}

/** 表の1行ずつを、記録（s）と、載せている数（shown・routine）とくらべる。合わないものの一覧 */
function wrongRows(rows, sources, { listed, routine, routineIds, grants, today }) {
  const wrong = [];
  sources.forEach((s, i) => {
    const r = rows[i];
    const say = (what, want) => wrong.push(`${s.id}: ${what}「${want}」→ ${r ? r.text : '行が無い'}`);
    if (!r) return say('行', s.name);
    const name = s.id === 'jgrants' ? 'Jグランツ（補助金の一覧）' : s.name;
    if (r.name !== name) say('名前', name);
    if (r.how !== HOW[s.kind]) say('取り方', HOW[s.kind]);
    const state = isManual(s) ? 'manual' : s.ok ? (routineIds.includes(s.id) ? 'routine' : 'ok') : s.failures > 1 ? 'failing' : 'failed';
    if (r.state !== state) say('印', state);
    const last = s.lastOk || (s.ok ? s.checkedAt : null);
    const result = isManual(s) ? `手で更新${last ? ` ・ 最後に取り込んだのは ${agoAt(last, today)}` : ''}` : state === 'routine' ? '定例の発表だけ' : s.ok ? '集められました' : '集められませんでした';
    if (r.result !== result) say('結果', result);
    if (state === 'failed' || state === 'failing') {
      // わけ（ふつうのことばの1文）と、2回以上なら回数、最後に集められた日
      if (!r.why[0] || /回つづけて|最後に/.test(r.why[0]) || /[A-Za-z]|\d{3}/.test(r.why[0])) say('わけ', 'ふつうのことばの1文');
      if (s.failures > 1 ? !r.why.includes(`${num(s.failures)}回つづけて失敗`) : r.why.some(w => w.includes('つづけて'))) say('回数', String(s.failures));
      if (s.lastOk ? !r.why.includes(`最後に集められたのは ${agoAt(s.lastOk, today)}`) : r.why.some(w => w.startsWith('最後に'))) say('最後に集められた日', s.lastOk || '（言わない）');
    }
    const n = listed(s);
    if (r.listed !== (n == null ? '―' : `${num(n)}件`)) say('掲載中', n);
    const more = [routine(s) && `ほかに、定例の発表 ${num(routine(s))}件`, s.id === 'jgrants' && grants != null && `ほかに、受付中の補助金 ${num(grants)}件`].filter(Boolean);
    if (r.more.join() !== more.join()) say('掲載中のほか', more.join());
    const got = !s.ok ? '―' : s.unchanged ? '変化なし' : `取得 ${num(s.fetched)}件 ・ 新着 ${num(s.added)}件`;
    if (r.got !== got) say('件数', got);
    // 確認の日時は、集めた日時と同じ形（日・曜日・時刻と古さ：docs/dates.md）
    if (bare(r.checked) !== (s.checkedAt ? bare(`${agoAt(s.checkedAt, today)}に確認`) : '')) say('確認の日時', s.checkedAt);
  });
  if (rows.length !== sources.length) wrong.push(`行の数 ${rows.length}／記録 ${sources.length}`);
  return wrong;
}

/** このサイトについて：節と、たたんだ文・情報源ごとの記録・数と日時（ファイルのとおり。ホームと同じ文）・節へのリンク */
async function walk(v) {
  const { where, data, today, F, visible, noise, go, noOverflow, text, count, hashNow, caseOf } = v;
  let page = await v.open();
  v.onPage(p => (page = p));
  // ホームの「数字と情報の出どころ」（下で、同じ数と日時かをくらべる）
  await page.waitForFunction(() => !/読み込んでいます/.test((document.querySelector('.home-fresh .hf-list') || { textContent: '読み込んでいます' }).textContent), null, { timeout: 8000 }).catch(() => undefined);
  const homeLines = (await page.locator('.home-fresh .hf-list li').evaluateAll(ls => ls.map(l => [l.querySelector('b').textContent, l.querySelector('span').textContent]))).map(([k, t]) => [flat(k), flat(t)]);
  await go('about');
  // 大きなデータの収集の記録は、あとから読む。読み終わるまで待つ
  await settled(page);
  const aboutText = await text('#v-about');
  check(where, 'このサイトについて：数字の出どころ', bare(aboutText).includes('数字と情報の出どころ') && !aboutText.includes('サンプル'), undefined);
  const allText = await page.evaluate(() => document.getElementById('v-about').textContent);
  check(where, 'このサイトについて：ファイルの名前・応答の番号・英語の略語を出さない（たたんだ文も）', !JARGON.test(allText), (allText.match(new RegExp(JARGON.source, 'g')) || []).slice(0, 5));
  const secIds = await page.locator('#v-about .k-sec').evaluateAll(ss => ss.map(s => s.id));
  const menu = await page.locator('#v-about .k-band .k-local a').evaluateAll(as => as.map(a => a.getAttribute('href')));
  check(where, 'このサイトについて：節と、節へのリンク', JSON.stringify(secIds) === JSON.stringify(SECTIONS) && JSON.stringify(menu) === JSON.stringify(secIds.map(id => '#about/' + id)), { secIds, menu });
  // 長い文は一行の見出しの下にたたみ、1回押せば読める
  const folds = await page.locator('#v-about details.fold-row').evaluateAll(ds => ds.map(d => ({ open: d.open, head: d.querySelector('.fold-h').textContent.trim(), h: Math.round(d.querySelector('summary').getBoundingClientRect().height) })));
  check(where, 'このサイトについて：できないこと・プライバシー・申請のわけは、一行の見出しの下にたたむ', folds.length >= 10 && folds.every(f => !f.open && f.head.length > 0 && f.head.length <= 32 && f.h >= 44), folds.filter(f => f.open || !f.head || f.head.length > 32 || f.h < 44));
  // 規則で作るもの、AIが作るもの：1つ1行で、だれが作るか（規則・AI・人）を行のはじめに。「AIに聞く」は、いまの答え方
  {
    const rules = await page.locator('#about-rules details.fold-row').evaluateAll(ds => ds.map(d => ({ head: d.querySelector('.fold-h').textContent.trim(), by: [...d.querySelector('.fold-m').childNodes].filter(n => n.nodeType === 3).map(n => n.data).join('').trim() })));
    const chatRow = rules.find(r => r.head === '「AIに聞く」の答え');
    check(where, 'このサイトについて：規則とAIは、1つ1行で、だれが作るかの印つき', rules.length >= 6 && rules.every(r => r.by && r.by.split('と').every(m => ['規則', 'AI', '人'].includes(m))) && !!chatRow && chatRow.by === '規則', rules);
    const brief = rules.find(r => r.head === '動きのまとめ');
    const method = data.briefing && data.briefing.method;
    check(where, 'このサイトについて：動きのまとめの作り方は、まとめのファイルに書いてあるとおり', !!brief && (!data.briefing || brief.by === (method === 'ai' ? '規則とAI' : method === 'curated' ? '人' : '規則')), { brief, method });
    // 段階は、題か説明に段階を言うことばがあるときと、閣議で決めた案件にだけ付ける（collector/src/classify.ts）。分からないときに付けないことを、ここでも言う
    const stageFold = page.locator('#about-rules details.fold-row', { has: page.locator('.fold-h', { hasText: '種類・分野・段階・重要度' }) });
    await stageFold.locator('summary').click();
    const stageBody = (await stageFold.locator('.fold-b').innerText()).trim();
    check(where, 'このサイトについて：段階は、分からないときは付けないと書いている', bare(stageBody).includes('分からないときは付けません'), stageBody);
    await stageFold.locator('summary').click();
  }
  const firstLimit = page.locator('#about-limits details.fold-row').first();
  await firstLimit.locator('summary').click();
  check(where, 'このサイトについて：見出しを1回押すと、本文が出る', await firstLimit.locator('.fold-b').isVisible(), undefined);
  await firstLimit.locator('summary').click();
  const budgetFold = page.locator('#about-credits details.ab-more', { has: page.locator('summary', { hasText: '使った資料' }) });
  if (await budgetFold.count()) {
    await budgetFold.locator('summary').click();
    const bf = await budgetFold.innerText();
    const docLinks = await budgetFold.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    const papers = data.budget.sources || [];
    check(where, 'このサイトについて：予算の数字の注と、使った資料（人が読むページへ）', bare(bf).includes(bare(data.budget.fy.dataNote)) && docLinks.length === papers.length && docLinks.every(human) && !JARGON.test(bf), docLinks.filter(h => !human(h)));
    check(where, 'このサイトについて：使った資料は、予算のファイルの出典のとおり（数・順）', bf.includes(`使った資料（${papers.length}）`) && papers.every((s, i) => docLinks[i] === s.url || docLinks[i] === `${new URL(s.url).origin}/`), docLinks.slice(0, 5));
    await budgetFold.locator('summary').click();
  } else skip(where, 'このサイトについて：予算の数字の注と、使った資料', '「使った資料」の欄が無い');
  // 国の公式のサイトと取り違えられないように、帯で言う（集め先の決まり：docs/data-terms.md の「共催・後援・監修などをしていると誤解させない」）
  const bandText = await text('#v-about .k-band');
  check(where, 'このサイトについて：国や府省の公式のサイトではないと、はじめに言う', bare(bandText).includes('国や府省の公式のサイトではありません'), bandText);
  // 運営する人と連絡先は、入れたビルドだけ（operator）。入れていないビルドでは、その行ごと出さない
  check(where, 'このサイトについて：運営と連絡先を入れていないビルドでは、その行を出さない', (await count('#v-about .ab-op')) === 0 && !bandText.includes('運営'), bandText);
  // 政策の動きの集め先は、どのサイトの決まりで使い、どう加工しているかを、たたんだ中に
  const siteFold = page.locator('#about-credits details.ab-more', { has: page.locator('summary', { hasText: /（\d+のサイト）/ }) });
  check(where, 'このサイトについて：政策の動きの集め先の、使う条件の欄がある（たたんである）', (await siteFold.count()) === 1 && !(await siteFold.first().evaluate(d => d.open)), await siteFold.count());
  if (await siteFold.count()) {
    await siteFold.locator('summary').click();
    const sites = await siteFold.locator('.ab-sites a').evaluateAll(as => {
      const box = document.querySelector('#about-credits').getBoundingClientRect();
      return as.map(a => {
        const b = a.getBoundingClientRect();
        return { name: a.childNodes[0].textContent, href: a.getAttribute('href'), in: b.left >= box.left - 1 && b.right <= box.right + 1, h: Math.round(b.height) };
      });
    });
    const said = Number(((await siteFold.locator('summary').innerText()).match(/（(\d+)のサイト）/) || [])[1]);
    check(
      where,
      'このサイトについて：集め先のサイトごとに、利用の条件のページへのリンク（見出しの数と同じ・https・欄からはみ出さない）',
      sites.length > 5 && sites.length === said && new Set(sites.map(x => x.href)).size === sites.length && sites.every(x => x.href.startsWith('https://') && x.in && x.h <= 60),
      { said, n: sites.length, bad: sites.filter(x => !x.href.startsWith('https://') || !x.in || x.h > 60) }
    );
    const siteText = bare(await siteFold.innerText());
    check(where, 'このサイトについて：集めた発表を加工していることを書く', siteText.includes(`${SITE_NAME}では、`) && siteText.includes('加工しています') && !JARGON.test(siteText), siteText.slice(0, 160));
    await noOverflow('about（使う条件を開く）');
    await siteFold.locator('summary').click();
  }
  /** 「出典と利用の条件」の、1つの項目（名前がその文だけのもの） */
  const creditOf = name => page.locator('#about-credits dl > div', { has: page.locator('dt', { hasText: new RegExp(`^${name}$`) }) });
  const dietText = bare(await creditOf('国会の議案').innerText().catch(() => ''));
  check(where, 'このサイトについて：国会の議案は、どこから集め、何を読み取って加工しているかを書く', dietText.includes('衆議院ホームページから集めています') && dietText.includes('説明の文は、このサイトで書いています'), dietText);
  // 受付中の補助金：集め先はいつも出し、使う条件と加工は、政策の動きと同じく、たたんだ中に
  const grantCredit = creditOf('受付中の補助金');
  const grantFold = grantCredit.locator('details.ab-more');
  check(
    where,
    'このサイトについて：受付中の補助金の集め先を書く。使う条件と加工の欄は、たたんである',
    bare(await grantCredit.innerText().catch(() => '')).includes('Jグランツ（補助金の一覧）から集めています') && (await grantFold.count()) === 1 && !(await grantFold.first().evaluate(d => d.open)),
    await grantFold.count()
  );
  if (await grantFold.count()) {
    await grantFold.locator('summary').click();
    const grantText = bare(await grantFold.innerText());
    check(where, 'このサイトについて：受付中の補助金も、使う条件と、何を取り込んで加工しているかを書く', grantText.includes('Jグランツのサイトで確かめてください') && grantText.includes('補助金の名前・上限額・締切などを取り込み') && !JARGON.test(grantText), grantText.slice(0, 160));
    await noOverflow('about（補助金の使う条件を開く）');
    await grantFold.locator('summary').click();
  }
  const seen = await readPage(page);
  if (data.run && data.run.sources.length) {
    // 情報源ごとの記録は、たたんである。開いてから読む
    check(where, 'このサイトについて：情報源ごとの記録は、たたんでおく', (await page.locator(`${LOG} table`).isVisible()) === false, undefined);
    const dsSources = data.datasets ? data.datasets.sources : [];
    const all = [...data.run.sources, ...dsSources];
    const sources = uniq(all);
    const ng = failedOf(sources);
    await openLog(page);
    const rows = await readLog(page);
    // 掲載中の数は、政策の動きの一覧・さがすと同じ数え方（定例の発表を除く）。定例の発表は「ほかに、定例の発表 N件」と分けて言う
    const shownN = {};
    const routineN = {};
    for (const u of data.updates.items) (u.noise ? routineN : shownN)[u.sourceId] = ((u.noise ? routineN : shownN)[u.sourceId] || 0) + 1;
    const fromUpdates = s => data.run.sources.includes(s);
    const routineIds = routineIdsOf(data.run, data.updates.items);
    const grants = listedGrants(data, today).length;
    const wrong = wrongRows(rows, all, {
      listed: s => (fromUpdates(s) ? shownN[s.id] || 0 : s.held ? s.held.projects ?? s.held.datasets ?? null : s.ok ? s.fetched : null),
      routine: s => (fromUpdates(s) ? routineN[s.id] || 0 : 0),
      routineIds, grants, today
    });
    check(where, 'このサイトについて：情報源ごとの記録の、どの行も、収集の記録のとおり（名前・取り方・結果とわけ・掲載中の件数・取れた件数・確認の日時）', wrong.length === 0, wrong.slice(0, 5));
    const marks = { fail: await count(`${LOG} .st.fail`), manual: rows.filter(r => r.state === 'manual').length, routine: rows.filter(r => r.state === 'routine').length };
    check(where, 'このサイトについて：失敗した収集元の印（手で取り込むものは「手で更新」、定例の発表しか届いていないものは「定例の発表だけ」）', marks.fail === ng.length && marks.manual === all.filter(isManual).length && marks.routine === routineIds.length, { marks, ng: ng.map(s => s.id), routineIds });
    // 集められなかったものは、発表元のページへ行ける
    check(where, 'このサイトについて：集められなかった情報源からも、発表元のページへ行ける', ng.every(s => human(rows[all.indexOf(s)].link || '')), ng.map(s => [s.id, rows[all.indexOf(s)].link]));
    // データに、定例の発表しか届いていない情報源が無ければ、作った情報源で見る（情報源ごとの記録を開いた、作った場合の文脈で）
    const routineC = await caseOf(
      'このサイトについて：定例の発表しか届いていない情報源の行',
      routineIds.length ? { id: routineIds.join('・') } : null,
      () => cases.routineSource(data, iso => jst(iso).ymd),
      'データに、直近14日の項目がどれも定例の発表の情報源が無い',
      '#about',
      async () => {
        await settled(page);
        await openLog(page);
      }
    );
    {
      const run = routineC.files ? routineC.files['runs/latest.json'] : data.run;
      const ids = routineC.files ? routineIdsOf(run, routineC.files['updates/latest.json'].items) : routineIds;
      const made = routineC.files ? await readLog(page) : rows;
      const got = ids.map(id => made[run.sources.findIndex(s => s.id === id)] || { text: '' });
      check(where, 'このサイトについて：定例の発表しか届いていない情報源の行は「定例の発表だけ」（「集められました」と書かない）', got.length > 0 && got.every(r => r.text.includes('定例の発表だけ') && r.text.includes('直近14日の発表は、どれも会見・人事などの定例のものです') && !r.text.includes('集められました')), got.map(r => r.text));
      // まとめの一言：その数を言い、「どれも集められています」とは言わない
      const say = (await readPage(page)).when[0].v;
      check(where, 'このサイトについて：まとめの一言は、定例の発表しか届いていない情報源を「どれも集められています」に数えない', say.includes(`${ids.length}つは、定例の発表しか届いていません`) && !say.includes('どれも集められています'), say);
    }
    await routineC.done();
    // 表のリンクは、人が読むページ（配信のファイルや機械が読む窓口ではなく）
    const tblLinks = rows.map(r => r.link).filter(Boolean);
    check(where, 'このサイトについて：情報源のリンクは、人が読むページへ', tblLinks.length > 0 && tblLinks.every(human), tblLinks.filter(h => !human(h)));
    checkTable(where, await tableLines(page));

    // 帯・節の見出し・節の注・たたんだ表の見出しの、情報源の数と取り方の数
    const n = String(num(sources.length));
    check(where, 'このサイトについて：情報源の数は、どこでも収集の記録の数（帯・節・表の見出し）', seen.band.n === n && seen.band.ans === `${n}の情報源から、国のお金と政策の動きを集めています。` && seen.count === `${n}の情報源` && seen.log === `情報源ごとの記録を見る（${n}）`, { n, band: seen.band, count: seen.count, log: seen.log });
    check(where, 'このサイトについて：取り方ごとの数は、収集の記録のとおり', seen.note === kindsOf(sources), { note: seen.note, want: kindsOf(sources) });
    const lines = [[UPDATES, data.run], [DATASETS, data.datasets]].map(([k, rec]) => [k, lineOf(rec, today)]);
    const got = seen.when.filter(w => w.k.endsWith('の収集')).map(w => [w.k.replace(/の収集$/, ''), w.v]);
    check(where, 'このサイトについて：直近の収集（記録ごとの日時と情報源の数）', JSON.stringify(got) === JSON.stringify(lines), { got, lines });
    check(where, 'このサイトについて：ホームの「数字と情報の出どころ」と同じ数と日時', JSON.stringify(homeLines) === JSON.stringify(lines), { homeLines, lines });
    // まとめの一言：集められなかった数と名前、わけのある所。無ければ「どれも集められています」
    const say = seen.when[0];
    const wantSay = ng.length
      ? `${num(ng.length)}件${ng.length <= 3 ? `（${ng.map(s => s.name).join('、')}）` : ''}。わけと、発表元のページは、下の表にあります。${routineIds.length ? `ほかに${routineIds.length}つは、定例の発表しか届いていません。` : ''}`
      : routineIds.length ? `${routineIds.length}つは、定例の発表しか届いていません（下の表）。` : 'どれも集められています。';
    check(where, 'このサイトについて：集められなかった情報源の数と名前を言い、わけのある所を言う', say.k === '集められなかった情報源' && say.v === wantSay && say.failing === ng.length > 0, { say, wantSay });
    // 帯のボタンで、その表が開き、そこへ行く
    await page.evaluate(sel => (document.querySelector(sel).open = false), LOG);
    await page.locator('#v-about .k-band button', { hasText: '情報源の記録を見る' }).click();
    check(where, 'このサイトについて：帯の「情報源の記録を見る」で、表が開き、フォーカスもそこへ', await page.evaluate(sel => document.querySelector(sel).open && document.activeElement === document.querySelector(`${sel} > summary`), LOG), undefined);

    // 載せているもの6つ：数は、どれもファイルを数えたもの
    const upd = seen.subjects[0] || {};
    const subj = name => seen.subjects.find(s => s.name === name) || { n: '', text: '', links: [], state: [] };
    const held = heldOf(data.datasets);
    const cat = dsSources.find(s => s.id === 'catalog');
    const papers = (data.budget.sources || []).length;
    const wants = {
      政策の動き: `${num(visible.length)}件`,
      受付中の補助金: `${num(grants)}件`,
      事業と支出先: held && held.projects != null ? `${num(held.projects)}事業` : '',
      国のデータの目録: cat && (cat.held || cat.ok) ? `${num(cat.held ? cat.held.datasets : cat.fetched)}件` : '',
      お金の流れ: `${papers}の資料`,
      制度の一覧: `${num(data.programs.length)}の制度`
    };
    const gotN = Object.fromEntries(seen.subjects.map(s => [s.name, s.n]));
    check(where, 'このサイトについて：載せているもの6つの数は、どれもデータのファイルのとおり', JSON.stringify(gotN) === JSON.stringify(wants), { gotN, wants });
    const updN = data.run.sources.filter(s => s.id !== 'jgrants').length;
    check(
      where,
      'このサイトについて：掲載中の動きは、読み込んだ一覧から、一覧・さがすと同じ数え方で数え、定例の発表は分けて言う',
      upd.name === '政策の動き' &&
        (noise ? upd.text.includes(`ほかに${num(noise)}件の定例の発表（人事・入札・会見など）は、ふだんは出しません`) : !upd.text.includes('定例の発表')) &&
        upd.text.includes(`新しく加わった動き ${num(data.run.totals.added)}件`) &&
        upd.text.includes(`府省・官邸・国会など${num(updN)}の情報源の`) &&
        upd.text.includes(`最後に集めたのは ${groupAt(data.run.sources.filter(s => s.id !== 'jgrants'), today)}`),
      upd.text
    );
    // 事業と支出先：手で取り込むもの（refresh: manual）は、失敗と書かず、最後に取り込んだ日を出す
    const realRs = dsSources.find(x => x.id === 'rs');
    if (realRs) {
      const rs = subj('事業と支出先');
      check(where, 'このサイトについて：支出先（法人）の数も、収集の記録の取り込んだ数', held.payees == null || rs.text.includes(`支出先（法人）は ${num(held.payees)}`), rs.text);
      if (isManual(realRs)) check(where, 'このサイトについて：手で取り込むものは「手で更新」と最後に取り込んだ日（失敗とは書かない）', rs.text.includes(`手で更新 ・ 最後に取り込んだのは ${agoAt(realRs.lastOk || realRs.checkedAt, today)}`) && !rs.text.includes('失敗') && !rs.failing, rs.text);
    } else skip(where, 'このサイトについて：支出先（法人）の数も、収集の記録の取り込んだ数', '収集の記録（datasets.json）に、事業と支出先（rs）が無い');
    const checkedDay = data.programs.map(p => p.checkedAt || '').sort().pop();
    check(where, 'このサイトについて：制度を確かめた日は、制度のファイルのいちばん新しい日', !checkedDay || subj('制度の一覧').text.includes(`${forms.dayText(checkedDay, today)}までに確認`), { checkedDay, text: subj('制度の一覧').text });
    const failingUpd = failedOf(data.run.sources.filter(s => s.id !== 'jgrants')).length;
    check(where, 'このサイトについて：政策の動きに、集められなかった情報源があれば、そこでも数を言う', failingUpd ? upd.failing && upd.state.join() === `${failingUpd}つの情報源は、集められませんでした。` : !upd.failing && upd.state.length === 0, { failingUpd, state: upd.state });
    await noOverflow('about（記録を開く）');
  } else {
    check(where, 'このサイトについて：収集の記録がないときの表示', seen.when.some(w => /収集の記録は、まだありません|収集の記録を読み込めませんでした/.test(w.v)), seen.when);
  }
  check(where, 'このサイトについて：提出は本人が行う（ログインの約束はしない）', bare(allText).includes('提出は本人が行う') && bare(allText).includes('登録もログインもいりません') && !allText.includes('ログインすると'), undefined);
  // 書体を配らないビルド（VITE_YUKUE_FONTS=none）は、書体の使う条件の代わりに、配っていないと書く（components/about/Credits.tsx の FONTS_SERVED）
  if (!F.served(BASE)) check(where, 'このサイトについて：書体を配らないビルドでは、配っていないと書く（書体の使う条件は出さない）', bare(allText).includes('書体のファイルは配っていません') && !allText.includes('SIL Open Font License'), undefined);
  const creditUrls = await page.locator('#about-credits .ab-url').evaluateAll(us => us.map(u => ({ href: u.querySelector('a').getAttribute('href'), lines: u.querySelector('a').getClientRects().length })));
  check(where, 'このサイトについて：出典の URL は、折り返さないリンク', creditUrls.length >= 2 && creditUrls.every(c => c.href.startsWith('https://') && c.lines === 1), creditUrls);
  const aboutLinks = await page.locator('#v-about a[target="_blank"]').evaluateAll(as => as.map(a => a.href));
  const outside = aboutLinks.filter(h => !h.startsWith(BASE));
  check(where, 'このサイトについて：外へのリンクは https だけ、新しいタブで', outside.length > 5 && outside.every(h => h.startsWith('https://')), outside.filter(h => !h.startsWith('https://')));
  // 節へ直接来る（#about/about-apply）：その節の見出しへ動き、見出しにフォーカスを移し、たたんだ「わけ」を開く
  await go('flow');
  await page.evaluate(() => {
    window.location.hash = 'about/about-apply';
  });
  await page.waitForSelector('section.view[data-view="about"]');
  /** 見出しにフォーカスが来て、動きが止まる（続く5つのコマで同じ所）まで待つ */
  const arrive = () =>
    page
      .waitForFunction(
        () => {
          const w = window;
          const y = scrollY;
          w.__still = w.__stillY === y ? (w.__still || 0) + 1 : 0;
          w.__stillY = y;
          return w.__still >= 5 && !!document.activeElement.closest('#about-apply h2');
        },
        null,
        { timeout: 8000, polling: 'raf' }
      )
      .catch(() => undefined);
  const lawPlace = () =>
    page.evaluate(() => ({
      focus: document.activeElement.id,
      top: Math.round(document.getElementById('about-apply').getBoundingClientRect().top),
      head: Math.round(document.getElementById('about-apply-h').getBoundingClientRect().top),
      hdr: Math.round(document.querySelector('.hdr').getBoundingClientRect().bottom),
      atEnd: Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1,
      win: innerHeight,
      open: [...document.querySelectorAll('#about-apply details[data-deep]')].map(d => d.open)
    }));
  await arrive();
  const lawAt = await lawPlace();
  // 節の頭が、上のナビの下に来る（ページの終わりまで動いたときは、見出しが画面の上の半分に見えていればよい）。見出しは、ナビに隠れない
  const placed = p => p.focus === 'about-apply-h' && p.head >= p.hdr && (p.top <= p.hdr + 30 || (p.atEnd && p.head < p.win / 2));
  check(where, '#about/about-apply：申請の節へ動き、見出しにフォーカスを移す', placed(lawAt), lawAt);
  check(where, '#about/about-apply：たたんだ「提出は本人が行う」のわけを開く', lawAt.open.length === 1 && lawAt.open[0] && bare(await page.locator('#about-apply .fold-b').innerText()).includes('行政書士法'), lawAt.open);
  check(where, '#about/about-apply：ページの題は「このサイトについて」', (await page.title()) === VIEW_TITLES.about, await page.title());
  // アドレスがもう指している節を、メニューでもう一度押す：# は変わらないが、その節へ動いてフォーカスを移す
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.activeElement && document.activeElement.blur && document.activeElement.blur();
  });
  await page.click('#v-about .k-band a[href="#about/about-apply"]');
  await arrive();
  const again = await lawPlace();
  check(where, 'メニューで、いまの節をもう一度押しても、その節へ動く', (await hashNow()) === '#about/about-apply' && placed(again), again);
  // どの行も開いて、はみ出さない
  await page.locator('#v-about details').evaluateAll(ds => ds.forEach(d => (d.open = true)));
  await noOverflow('about（どの行も開いて）');
}

/**
 * 出典と利用の条件：データのファイルに書いてある出典（source の name・url・license）と、配っている書体・文節の表の著作権の表示と条件が、
 * みなページにある。文節の表（BudouX）の条件の全文は、押すと開き、リポジトリのファイルのまま。
 * 集める時刻（「毎日2回（…）」）は、収集を動かす設定のとおり
 */
async function credits(R) {
  const { browser, F } = R;
  const where = 'このサイトについて（出典と条件）';
  console.log(`\n== ${where} ==`);
  const files = [...Object.values(JSON.parse(fs.readFileSync(path.join(WEB, 'src/data/files.json'), 'utf8'))), ...JSON.parse(fs.readFileSync(path.join(WEB, 'src/data/lazy-files.json'), 'utf8')).files];
  const found = [];
  for (const f of files) {
    const j = await getJson(f).catch(() => null);
    if (j && j.source && j.source.license) found.push({ f, ...j.source });
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' });
  await context.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(BASE)) return route.abort();
    if (!url.endsWith('.txt')) return route.continue();
    // 文だけのファイルは、サイトを置く所（GitHub Pages・vite preview）と同じ種類で答える（手元の簡単なサーバーは、種類を付けないことがある）
    const res = await route.fetch();
    return route.fulfill({ response: res, headers: { ...res.headers(), 'content-type': 'text/plain; charset=utf-8' } });
  });
  const page = await context.newPage();
  // #about/about-credits で来ると、節の中のたたんだ文（使う条件・著作権の表示）が、みな開いている
  await page.goto(BASE + '#about/about-credits');
  await page.waitForFunction(() => [...document.querySelectorAll('#about-credits details[data-deep]')].length > 0 && [...document.querySelectorAll('#about-credits details[data-deep]')].every(d => d.open), null, { timeout: 8000 }).catch(() => undefined);
  const seen = await page.locator('#about-credits').innerText();
  const text = bare(seen.replace(/（新しいタブで開きます）/g, ''));
  check(where, '節へのリンクで来ると、使う条件と著作権の表示が、開いて見えている', await page.locator('#about-credits details').evaluateAll(ds => ds.length >= 4 && ds.every(d => d.open)), undefined);
  const lost = found.filter(s => !text.includes(bare(`出典：${s.name}（${s.url}）`)) || !text.includes(bare(`使う条件：${s.license}`)));
  check(where, 'データのファイルに書いてある出典（名前・住所・使う条件）が、みなページにある', found.length >= 2 && lost.length === 0, { found: found.map(s => s.f), lost });
  if (F.served(BASE)) {
    const pkg = JSON.parse(fs.readFileSync(path.join(WEB, 'package.json'), 'utf8')).dependencies;
    const fonts = Object.keys(pkg).filter(k => k.startsWith('@fontsource'));
    const bad = fonts.filter(k => {
      // 配っている書体の LICENSE の1行目（「Copyright 2022 The Zen Project Authors (https://…)」）
      const first = fs.readFileSync(path.join(WEB, 'node_modules', k, 'LICENSE'), 'utf8').split('\n')[0];
      const holder = /^(Copyright \d{4}.*?Authors)/.exec(first);
      return !holder || !text.includes(bare(holder[1]));
    });
    check(where, '配っている書体の、著作権の表示と使う条件が、みなページにある', fonts.length > 0 && bad.length === 0 && text.includes(bare('SIL Open Font License 1.1')), { fonts, bad });
  }
  // 文節の表：著作権の表示と、条件の全文
  const own = fs.readFileSync(path.join(WEB, 'src/lib/phrase/LICENSE-budoux.txt'), 'utf8');
  check(where, '文の折り返しに使う表（BudouX）の、名前・著作権の表示・条件の名前がページにある', text.includes('BudouX') && text.includes(bare('Copyright 2021 Google LLC')) && text.includes(bare('Apache License 2.0')), undefined);
  const link = page.locator('#about-credits a', { hasText: '使う条件の全文' });
  const [tab] = await Promise.all([context.waitForEvent('page'), link.click()]);
  await tab.waitForFunction(() => /\S/.test((document.body || { innerText: '' }).innerText), null, { timeout: 8000 }).catch(() => undefined);
  const body = await tab.evaluate(() => (document.body || { innerText: '' }).innerText);
  check(where, 'BudouX の「使う条件の全文」を押すと、新しいタブに、条件の全文が開く（リポジトリのファイルのまま）', body.includes('Apache License') && bare(body) === bare(own), body.slice(0, 200));
  await tab.close();
  // 集める時刻は、収集を動かす設定（GitHub の定時実行。UTC）を、日本時間にしたもの
  const flow = path.join(WEB, '../../.github/workflows/yukue-collect.yml');
  if (fs.existsSync(flow)) {
    const times = [...fs.readFileSync(flow, 'utf8').matchAll(/^\s*- cron: '(\d+) (\d+) \* \* \*'/gm)].map(m => (((+m[2] + 9) % 24) * 60 + +m[1])).sort((a, b) => a - b).map(t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    const limits = bare(await page.evaluate(() => document.getElementById('about-limits').textContent));
    check(where, '動きを集める回数と時刻は、収集を動かす設定のとおり', times.length > 0 && limits.includes(`毎日${times.length}回（${times.join('と')}）`), { times });
  } else skip(where, '動きを集める回数と時刻は、収集を動かす設定のとおり', '収集を動かす設定のファイルが、この場所に無い');
  await context.close();

  // 見えている文は、どの項目も短い（使う条件や加工などのくわしいことは、たたんである）：項目ごとに合わせて、390px で3行まで、320px で4行まで
  for (const [width, most] of [[390, 3], [320, 4]]) {
    const phone = await browser.newContext({ viewport: { width, height: 844 }, locale: 'ja-JP' });
    await phone.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const at = await phone.newPage();
    await at.goto(BASE + '#about');
    await at.waitForSelector('#about-credits dl > div');
    await fontsSettled(at);
    // 項目の見えている文（名前・リンク・たたんだ所の見出しのほか）の行の数：文字の四角の高さが重ならないものを数える
    const items = await at.locator('#about-credits dl > div').evaluateAll(ds =>
      ds.map(d => {
        const rects = [];
        const walker = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.data.trim() || n.parentElement.closest('dt, a, summary, .sr, details:not([open])')) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          rects.push(...[...r.getClientRects()].filter(x => x.width > 1 && x.height > 1));
        }
        let lines = 0;
        let end = -Infinity;
        for (const r of rects.sort((a, b) => a.top - b.top)) {
          if (r.top >= end - r.height / 2) lines++;
          end = Math.max(end, r.bottom);
        }
        return { name: d.querySelector('dt').textContent.trim(), lines };
      })
    );
    check(where, `どの項目も、見えている文は${most}行まで（くわしいことは、たたんである。幅 ${width}px）`, items.length >= 5 && items.every(i => i.lines > 0 && i.lines <= most), items);
    await phone.close();
  }
}

/*
 * ---------- このサイトについて：情報源ごとの記録を、表の形と、1つずつ縦に並べた形の、どの幅でも ----------
 * どの幅でも、日付・時刻・「に確認」・「取得 …件」・「新着 …件」の途中では折り返さず、どの字も欄と行の外に出ない（0.5px まで）
 */
async function sources(R) {
  const { browser, data } = R;
  if (!(data.run && data.run.sources.length)) {
    skip('このサイトについて（情報源ごとの記録）', '情報源ごとの記録：「直近の確認」の行の形', 'データに、情報源ごとの記録が無い');
  } else {
    const shapes = new Set();
    for (const width of widths(320, 390, under(COL.rows), COL.rows, COL.side, STEP.dock, 1440, 1920)) {
      for (const scheme of SCHEMES) {
        const where = `このサイトについて（情報源ごとの記録）/${width}/${scheme}`;
        console.log(`\n== ${where} ==`);
        const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, deviceScaleFactor: 1, locale: 'ja-JP' });
        await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(String(e)));
        await page.goto(BASE + '#about/about-sources');
        await page.waitForSelector(`${LOG} > summary`);
        await settled(page);
        await fontsSettled(page);
        await openLog(page);
        await page.waitForSelector(`${LOG} tbody tr`);
        await fontsSettled(page);
        const m = await tableLines(page);
        shapes.add(m.stacked);
        checkTable(where, m);
        const o = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
        check(where, '横にはみ出さない', o.doc <= o.win, o);
        if (SHOTS && [320, 390, 1440].includes(width)) await page.locator(LOG).screenshot({ path: path.join(SHOTS, `about-sources-${width}-${scheme}.png`) });
        check(where, 'コンソールにエラーがない', errors.length === 0, errors.slice(0, 5));
        await context.close();
      }
    }
    check('このサイトについて（情報源ごとの記録）', '見た幅に、表の形と、縦に並べた形の、どちらもある', shapes.size === 2, [...shapes]);
  }
}

/** 作ったデータ（checks/shared/made.cjs）で：情報源の数と、情報源ごとの記録 */
async function made(R) {
  const { today } = R;
  for (const size of SIZES) {
    const { where, page, go, noOverflow, synRun, synDatasets, done } = await openMade(R, size);
    // このサイトについて（情報源ごとの記録は、たたんだ表を開いて読む）
    await go('about');
    await settled(page);
    await openLog(page);
    const rows = await readLog(page);
    const all = [...synRun.sources, ...synDatasets.sources];
    // 掲載中は、一覧・さがすと同じく定例の発表を除いた数（読めた8件のうち、人事異動の1件を除いた7件）。定例の発表は分けて言う。
    // 事業の行は、直近の収集が失敗していても、載せている数（held）
    const wrong = wrongRows(rows, all, { listed: s => (s.id === 'syn' ? 7 : s.id === 'rs' ? 1234 : 0), routine: s => (s.id === 'syn' ? 1 : 0), routineIds: [], grants: 4, today });
    check(where, '収集元：どの行も、記録のとおり（続けて失敗した回数、最後に集められた日時、変化なし、桁区切り、掲載中の数）', wrong.length === 0, wrong.slice(0, 5));
    check(where, '収集元：行の数と、失敗の印', rows.length === 6 && (await page.locator(`${LOG} .st.fail`).count()) === 3, rows.length);
    const why = id => rows[all.findIndex(s => s.id === id)].why[0];
    check(where, '収集元：集められなかったわけを、ふつうのことばで言う（応答の番号・英語のエラー・住所は出さない）', why('ng') === '相手のサイトが、応えられない状態でした' && why('once') === '時間までに、返事がありませんでした' && why('rs') === '相手のサイトが、応えられない状態でした' && rows.every(r => !/HTTP|503|500|eeee|時間切れ/.test(r.text)), rows.filter(r => r.why.length).map(r => r.why));
    const about = await page.evaluate(() => document.getElementById('v-about').textContent);
    check(where, '収集元：取り方の呼び名は、ふつうのことば', Object.values(HOW).every(h => about.includes(h)) && !JARGON.test(about), (about.match(new RegExp(JARGON.source, 'g')) || []).slice(0, 5));
    const seen = await readPage(page);
    check(
      where,
      '収集元：まとめの数（情報源の数と取り方、集められなかった数と名前、記録ごとの直近の収集は日本時間）',
      seen.band.n === '6' && seen.count === '6の情報源' && seen.note === '新着の配信 2・データの窓口 1・ページの巡回 2・ファイルの取り込み 1' &&
        seen.when[0].v === '3件（失敗した収集元、1回だけ失敗した収集元、事業のファイル）。わけと、発表元のページは、下の表にあります。' &&
        seen.when[1].v === `${groupAt(synRun.sources, today)} ・ 5の情報源（2つは取れませんでした）` &&
        seen.when[2].v === `${groupAt(synDatasets.sources, today)} ・ 1の情報源（1つは取れませんでした）` &&
        !about.includes('1,244'),
      { band: seen.band, note: seen.note, when: seen.when }
    );
    const [upd, , rs] = seen.subjects;
    check(where, '収集元：政策の動き（掲載中は読み込んだ一覧から。定例の発表は分けて言う）', upd.n === '7件' && upd.text.includes('ほかに1件の定例の発表（人事・入札・会見など）は、ふだんは出しません') && upd.text.includes('新しく加わった動き 5件') && upd.failing && upd.state.join() === '2つの情報源は、集められませんでした。', upd);
    // 直近の収集が失敗しても、いま載せている事業の数は出す（収集の記録の held から。数MBの事業のファイルは読まない）
    check(where, '収集元：事業の収集が失敗しても、載せている事業と支出先の数（held）は出し、失敗と書く', rs.n === '1,234事業' && rs.text.includes('支出先（法人）は 5,678') && rs.text.includes('直近の収集は失敗') && rs.text.includes('前に取り込んだものを載せています') && rs.failing, rs);
    const links = rows.map(r => r.link).filter(Boolean);
    check(where, '収集元：https のページだけリンクにする（配信のファイルは、そのサイトのトップへ。Jグランツは人が見るページへ）', JSON.stringify(links) === JSON.stringify(['https://example.go.jp/', 'https://www.jgrants-portal.go.jp/', 'https://rssystem.go.jp/download-csv']), links);
    checkTable(where, await tableLines(page));
    await noOverflow('about（長い理由）');
    await done();
  }
}

/**
 * 収集の記録が、遅い・無い・こわれている・中身が無いとき。2つの記録（政策の動きと補助金、大きなデータ）を1つずつと、両方。
 * 分からない数を言わず（帯の数も）、どちらの記録がどうなったかを言い、読み直せば、ふつうの形になる
 */
async function records(R) {
  const { browser, data, today } = R;
  if (!(data.run && data.datasets)) return skip('収集の記録が読めないとき', 'このサイトについて：収集の記録の状態', 'データに、収集の記録が2つそろっていない');
  const REPLY = {
    遅い: null,
    '無い（404）': { status: 404, body: '' },
    こわれている: { status: 200, contentType: 'application/json', body: '{"sources": [' },
    HTMLが返る: { status: 200, contentType: 'text/html', body: '<!doctype html><html><body>見つかりません</body></html>' },
    情報源が無い: { status: 200, contentType: 'application/json', body: '{"sources": []}' }
  };
  const whole = uniq([...data.run.sources, ...data.datasets.sources]).length;
  for (const which of [['updates'], ['datasets'], ['updates', 'datasets']]) {
    for (const [how, reply] of Object.entries(REPLY)) {
      const names = which.map(w => (w === 'updates' ? UPDATES : DATASETS)).join('と');
      const where = `収集の記録（${names}）が${how}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP', reducedMotion: 'reduce' });
      let bad = true;
      let release;
      const gate = new Promise(r => (release = r));
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(BASE)) return route.abort();
        if (bad && which.some(w => url.includes(RECORD_FILES[w]))) {
          if (reply) return route.fulfill(reply);
          await gate;
        }
        return route.continue().catch(() => undefined);
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
      await page.goto(BASE + '#about');
      await page.waitForSelector('#about-sources .ab-when');
      const late = !reply;
      const lost = k => which.includes(k);
      const wantState = late ? ['loading'] : how === '情報源が無い' ? ['ready'] : how.startsWith('無い') ? ['absent', 'failed'] : ['failed'];
      await page
        .waitForFunction(([states, idx]) => { const ds = [...document.querySelectorAll('#about-sources .ab-when > div[data-state]')]; return ds.length === 2 && ds.every((d, i) => (idx.includes(i) ? states.includes(d.dataset.state) : d.dataset.state === 'ready')); }, [wantState, which.map(w => (w === 'updates' ? 0 : 1))], { timeout: 8000 })
        .catch(() => undefined);
      const seen = await readPage(page);
      const groups = seen.when.filter(w => w.state);
      const lines = { updates: lineOf(data.run, today), datasets: lineOf(data.datasets, today) };
      const say = how === '遅い' ? /^読み込んでいます$/ : how === '情報源が無い' ? /^収集の記録は、まだありません$/ : how.startsWith('無い') ? /^収集の記録(を読み込めませんでした|は、まだありません)(もう一度読み込む)$/ : /^収集の記録を読み込めませんでした(もう一度読み込む)$/;
      const ok = ['updates', 'datasets'].every((k, i) => (lost(k) ? say.test(groups[i].v) : groups[i].v === lines[k]));
      check(where, 'どちらの記録がどうなったかを、ことばで言い、読めた記録は、ふつうに日時と数を言う', groups.length === 2 && ok, groups.map(g => g.v));
      const known = which.length === 2 ? 0 : uniq((lost('updates') ? data.datasets : data.run).sources).length;
      // 帯は、全体の数が分からないあいだ、数を言わない（読めた分だけの数を、全部の数のように言わない）
      const empty = how === '情報源が無い';
      check(where, '帯は、情報源の数を、分かるときだけ言う', empty && known ? seen.band.n === String(known) : seen.band.n === '' && seen.band.ans === '国のお金と政策の動きを、府省などの資料から集めています。', seen.band);
      check(where, '節の数は、読めた記録の分だけで、そう断る。どちらも読めなければ、数を出さない', seen.count === (known ? `${known}の情報源` : '') && (empty || late || !known || seen.note.endsWith('（読めなかった記録の分は、入っていません）')), { count: seen.count, note: seen.note });
      const summary = seen.when.find(w => w.k === '集められなかった情報源');
      check(where, '読めていない記録があるのに「どれも集められています」と言い切らない', !known ? !summary : empty || !/^どれも集められています/.test(summary.v), summary);
      const [upd, , rs, cat] = seen.subjects;
      check(where, '載せている動きの数は、収集の記録が無くても、読み込んだ一覧から', upd.n === `${num(R.visible.length)}件`, upd.n);
      const held = heldOf(data.datasets);
      const noN = late ? '数を読み込んでいます…' : empty ? '数は、収集の記録にありません。' : null;
      const figure = s => s.n === '' && s.state.length > 0 && (noN ? s.state[0] === noN : /^(数を読み込めませんでした。もう一度読み込む|まだ集めていません。)$/.test(s.state[0]));
      check(where, '事業・目録の数は、記録が読めなければ、数の代わりにそう言う（0 と言わない）', lost('datasets') ? figure(rs) && figure(cat) : rs.n === `${num(held.projects)}事業`, { rs: [rs.n, rs.state], cat: [cat.n, cat.state] });
      check(where, 'ファイルの名前や英語の略語を出さない', !JARGON.test(await page.evaluate(() => document.getElementById('v-about').textContent)), undefined);
      // 届いたら・読み直したら、ふつうの形に
      if (!empty) {
        bad = false;
        if (late) release();
        else
          for (let i = 0; i < which.length; i++) {
            const b = page.locator('#about-sources .ab-when button', { hasText: 'もう一度読み込む' }).first();
            const n = await page.locator('#about-sources .ab-when button').count();
            await b.click();
            await page.waitForFunction(k => document.querySelectorAll('#about-sources .ab-when button').length < k, n, { timeout: 8000 }).catch(() => undefined);
          }
        await page.waitForFunction(n => (document.querySelector('#v-about .k-band .k-ans .n') || { textContent: '' }).textContent === n, num(whole), { timeout: 8000 }).catch(() => undefined);
        const after = await readPage(page);
        check(where, late ? '届くと、ふつうの形になる' : '「もう一度読み込む」で、ふつうの形になる', after.band.n === num(whole) && after.when.filter(w => w.state).every((w, i) => w.v === lines[i ? 'datasets' : 'updates']), { band: after.band, when: after.when.map(w => w.v) });
      }
      check(where, 'ページのエラーがない', errors.length === 0, errors);
      await context.close();
    }
  }
}

/** 案件のファイルが無いとき・こわれているとき・中身が0件のとき（checks/shared/nofile.cjs）：読めなかったデータの知らせ */
async function noFile(R) {
  for (const reply of REPLIES) {
    const { where, empty, page, file, done } = await openNoFile(R, reply);
    if (!empty) {
      // 「このサイトについて」でも、ふつうの名前で伝え、そのファイルだけを読み直せる（ページを開き直して、読めない状態から見る。
      // アドレスの # のあとだけを変える goto は、同じページのままなので、いったん空のページへ）
      await page.goto('about:blank');
      await page.goto(BASE + '#about');
    } else
      await page.evaluate(() => {
        window.location.hash = 'about';
      });
    await page.waitForSelector('section.view[data-view="about"]');
    if (!empty) await page.waitForSelector('#v-about .ab-miss button');
    const about = await page.evaluate(() => document.getElementById('v-about').textContent);
    if (!empty) {
      const miss = page.locator('#v-about .ab-miss');
      const say = flat(await miss.innerText());
      check(where, '読めないときは（ファイルが無いときも）「このサイトについて」で、ふつうの名前で伝え、そのファイルだけを読み直せる', say.startsWith('読み込めなかったデータ：法案と予算の案件（読み込めませんでした）。') && !about.includes('matters.json') && !say.includes('まだありません') && (await miss.locator('button:has-text("もう一度読み込む")').count()) === 1 && (await miss.locator('button:has-text("ページを読み込み直す")').count()) === 0, say);
      file.broken = false;
      await miss.locator('button').click();
      await page.waitForFunction(() => !document.querySelector('#v-about .ab-miss'), null, { timeout: 8000 }).catch(() => undefined);
      check(where, '「このサイトについて」で読み直して読めたら、知らせは消える', (await miss.count()) === 0, undefined);
    } else check(where, '中身が0件のときは、知らせずに動きから組み立てる', !about.includes('法案と予算の案件（') && !about.includes('matters.json'), undefined);
    await done();
  }
}

/** 受付中の補助金（Jグランツ）のファイルが読めないとき：読めなかったデータの知らせと、その行 */
async function failed(R) {
  const where = '読み込みの失敗';
  console.log(`\n== ${where}（受付中の補助金のファイルが無い） ==`);
  const { context, page } = await openNoGrants(R, 'about');
  await page.waitForSelector('#v-about .ab-miss button', { timeout: 8000 }).catch(() => undefined);
  const about = await page.evaluate(() => document.getElementById('v-about').textContent);
  const say = flat(await page.locator('#v-about .ab-miss').innerText());
  check(where, '読めなかったデータを「このサイトについて」に、ふつうの名前で出す（無いファイルも「読み込めませんでした」とし、読み直せる）', say.startsWith('読み込めなかったデータ：受付中の補助金（読み込めませんでした）。') && !about.includes('jgrants.json') && !say.includes('まだありません') && (await page.locator('#v-about .ab-miss button').count()) === 1, say);
  const jg = (await readPage(page)).subjects[1];
  check(where, '受付中の補助金の行：数の代わりに、読み込めなかったと書く（0 とも「—」とも書かない）', jg.name === '受付中の補助金' && jg.n === '' && jg.state.join() === '数を読み込めませんでした。' && !/—|まだ集めていません|\b0件/.test(jg.text), jg);
  await context.close();
}

/** まとめのファイルが、おくれて届く・読めないとき（checks/shared/late.cjs）：「このサイトについて」も、ファイルの今を読んでから答える */
async function late(R) {
  const { data } = R;
  const lateMatter = lateMatterOf(data);
  const where = 'データが届かない';
  /** 「このサイトについて」の「動きのまとめ」の行：だれが作るかと、たたんだ本文 */
  const briefRow = page =>
    page.evaluate(() => {
      const d = [...document.querySelectorAll('#about-rules details.fold-row')].find(x => x.querySelector('.fold-h').textContent.trim() === '動きのまとめ');
      return d ? { by: d.querySelector('.fold-m').textContent, body: d.querySelector('.fold-b').textContent, state: (d.querySelector('.file-note') || {}).dataset?.state ?? null } : null;
    });
  for (const mode of ['waiting', 'failed']) {
    const { context, page, errors } = await openLate(R, mode, lateMatter);
    await page.goto(BASE + '#about/about-rules');
    await page.waitForSelector('section.view[data-view="about"]');
    if (mode === 'failed') await page.waitForSelector('#about-rules .file-note[data-state="failed"]', { timeout: 8000 }).catch(() => undefined);
    const row = await briefRow(page);
    check(
      where,
      `このサイトについて：まとめのファイルが${mode === 'waiting' ? '届くまで' : '読めなければ'}、「動きのまとめ」に作り方の印を付けず、${mode === 'waiting' ? '読み込んでいます' : '読めなかったと書いて読み直せる'}`,
      !!row && row.by === '' && row.state === mode && (mode === 'waiting' ? row.body.includes('動きのまとめを読み込んでいます…') : row.body.includes('動きのまとめを読み込めませんでした。') && row.body.includes('もう一度読み込む')) && !row.body.includes('規則で選んでいます'),
      row
    );
    check(where, `コンソールにエラーがない（このサイトについて・${mode}）`, errors.length === 0, errors.slice(0, 5));
    await context.close();
  }
}

/**
 * 運営する人と連絡先を入れてビルドした画面（公開する人だけが入れる）：帯の支える文の下に、名前と、連絡先のページへのリンク。
 * 帯の地の上で読めて、せまい幅では指で押せる高さがあり、はみ出さない。入れていないビルドで何も出さないことは、walk で見る
 */
async function operator(R) {
  const { browser } = R;
  for (const size of [{ name: '320', width: 320, height: 700 }, ...SIZES]) {
    for (const scheme of SCHEMES) {
      const where = `運営を入れたビルド/${size.name}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const { context, page, errors } = await openBuilt(browser, { viewport: { width: size.width, height: size.height }, colorScheme: scheme });
      await page.goto(BASE + '#about');
      await page.waitForSelector('#v-about .ab-op a');
      const seen = await page.evaluate(() => {
        const line = document.querySelector('#v-about .k-band .ab-op');
        const link = line.querySelector('a');
        const band = document.querySelector('#v-about .k-band');
        const box = link.getBoundingClientRect();
        const rgb = c => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        return {
          name: line.querySelector('span').textContent,
          link: { text: link.querySelector('span').textContent, href: link.getAttribute('href'), target: link.target, rel: link.rel, h: Math.round(box.height) },
          color: rgb(getComputedStyle(link).color),
          ground: rgb(getComputedStyle(band).backgroundColor),
          before: line.previousElementSibling && line.previousElementSibling.textContent,
          over: document.documentElement.scrollWidth - window.innerWidth,
          in: box.left >= 0 && box.right <= window.innerWidth
        };
      });
      check(where, 'このサイトについて：運営する人の名前と、連絡先のページへのリンク（新しいタブ）を、帯の支える文の下に', seen.name === `運営：${SET.VITE_YUKUE_OPERATOR}` && seen.link.text === '運営への連絡・まちがいの知らせ' && seen.link.href === SET.VITE_YUKUE_CONTACT_URL && seen.link.target === '_blank' && seen.link.rel === 'noopener' && !!seen.before, seen);
      check(where, 'このサイトについて：連絡先のリンクは、帯の地の上で読める（4.5 : 1 から）', contrast(seen.color, seen.ground) >= 4.5, seen);
      check(where, 'このサイトについて：運営と連絡先の行は、はみ出さない。せまい幅では、リンクの高さが 44px から', seen.over <= 0 && seen.in && (size.width >= 1024 || seen.link.h >= 44), seen);
      check(where, 'コンソールにエラーや警告がない', errors.length === 0, errors.slice(0, 5));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/about-operator-${size.name}-${scheme}.png` });
      await context.close();
    }
  }
}

module.exports = { walk, credits, sources, made, records, noFile, failed, late, operator };

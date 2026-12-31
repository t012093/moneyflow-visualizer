/*
 * お金の流れの確かめ（checks/flow.cjs と scripts/browser-check-flow.cjs）が使う、2つの道具。
 *   factsOf(budget)  … 予算のファイルから、画面に出るはずのことばと数を作る（画面の関数は使わず、決まりを別に書いたもの）
 *   page*(page) など … 画面から、項目・金額・線の数を読む。線は、描いた線そのもの（path の d の「M」1つが1本）を、項目の印（data-of）ごとに数える
 */
const forms = require('../../date-forms.cjs');

const comma = n => n.toLocaleString('ja-JP');
const strip = s => s.replace(/[\s\u200b]+/g, '');

/** 予算のファイルから、画面に出るはずのもの */
function factsOf(budget) {
  const { fy } = budget;
  const sourceById = new Map(budget.sources.map(s => [s.id, s]));
  const okuOf = x => (x.exact ? x.exact.oku : (x.v ?? x.total) * 1e4);
  const totalOku = okuOf(fy);
  /** 金額：公表の正確な金額（億円）を億円に四捨五入。1兆円からは、兆円の小数1桁 */
  const official = x => {
    const r = Math.round(okuOf(x));
    return r >= 1e4 ? `${(Math.round(r / 1000) / 10).toFixed(1)}兆円` : `${comma(r)}億円`;
  };
  /** 1人あたり：1万円からは「約31.9万円」、それより少ないときは100円の単位で「約400円」 */
  const perHead = x => {
    const yen = (okuOf(x) * 1e8) / fy.pop;
    return yen >= 1e4 ? `約${(Math.round(yen / 1e3) / 10).toFixed(1)}万円` : `約${comma(Math.round(yen / 100) * 100)}円`;
  };
  /** 予算1万円のうち：10円からは円の単位、それより少ないときは小数1桁まで */
  const perMan = x => {
    const y = (okuOf(x) / totalOku) * 1e4;
    return `${comma(y >= 10 ? Math.round(y) : Math.round(y * 10) / 10)}円`;
  };
  const inUnit = { cho: official, pc: perHead, man: perMan };
  const pct = (a, b) => `${((a / b) * 100).toFixed(1)}%`;
  /** 国の予算の中の割合（0.05% より小さいものは「0.1%未満」） */
  const shareOfAll = x => ((okuOf(x) / totalOku) * 100 < 0.05 ? '0.1%未満' : pct(okuOf(x), totalOku));
  const shareInUse = (x, u) => pct(okuOf(x), okuOf(u));
  /** 前年度の当初予算からの増減：千円の整数で引き、億円に四捨五入（推移の丸めた数からは出さない）。table は表の形、words は文の形 */
  const changeOf = x => {
    const e = x.exact;
    if (!e || e.okuPrev == null) return null;
    const sen = Math.round(e.oku * 1e5) - Math.round(e.okuPrev * 1e5);
    if (sen === 0) return { table: '増減なし', words: '前年度の当初予算と同じ額です。', sen };
    const sign = sen > 0 ? '+' : '−';
    const oku = Math.round(Math.abs(sen) / 1e5);
    const cho = Math.floor(oku / 1e4);
    const rest = oku % 1e4;
    const amount = !oku ? '1億円未満' : cho ? `${comma(cho)}兆${rest ? `${comma(rest)}億` : ''}円` : `${comma(rest)}億円`;
    const r = (Math.abs(sen) / Math.round(e.okuPrev * 1e5)) * 100;
    const rate = r < 0.05 ? '0.1%未満' : `${sign}${r.toFixed(1)}%`;
    return { table: `${sign}${amount}（${rate}）`, words: `前年度の当初予算から${amount}の${sen > 0 ? '増' : '減'}（${rate}）です。`, amount: sign + amount, sen };
  };
  const partsOf = u => (u.drill ? u.drill.items : []);
  const catsOf = i => [...new Set((i.cats || []).filter(Boolean))];
  /** どの内訳も同じ主要経費の使いみち（防衛）。事業の一覧は、使いみちのページに1回だけ */
  const sameCats = u => {
    const keys = partsOf(u).map(i => [...catsOf(i)].sort().join('|'));
    return keys.length > 1 && keys[0] !== '' && keys.every(k => k === keys[0]);
  };
  const items = [
    ...budget.src.map(x => ({ id: x.id, kind: 'src', x })),
    ...budget.use.flatMap(u => [{ id: u.id, kind: 'use', x: u }, ...partsOf(u).map(i => ({ id: i.id, kind: 'item', x: i, use: u }))])
  ];
  /** ページに出るはずの、事業の一覧の形：list（一覧）・to-use（使いみちのページへの案内）・none */
  const projectsKind = it => {
    if (it.kind === 'use') return sameCats(it.x) ? 'list' : 'none';
    if (it.kind !== 'item' || !catsOf(it.x).length) return 'none';
    return sameCats(it.use) ? 'to-use' : 'list';
  };
  /** 使いみちの、線1本の金額（億円）：10兆円からは1兆円、それより小さいものは1,000億円 */
  const partUnit = x => (okuOf(x) >= 1e5 ? 1e4 : 1e3);
  const unitWord = oku => (oku >= 1e4 ? '1兆円' : '1,000億円');
  const largest = u => partsOf(u).reduce((a, b) => (okuOf(b) > okuOf(a) ? b : a));
  const yearFull = i => forms.fyFull(fy.years[i]);
  const fyShort = i => forms.fyLabel(fy.years[i]);
  return { budget, fy, sourceById, okuOf, totalOku, official, perHead, perMan, inUnit, shareOfAll, shareInUse, changeOf, partsOf, catsOf, sameCats, items, projectsKind, partUnit, unitWord, largest, yearFull, fyShort };
}

/**
 * 描かれた線の数の確かめ。got は [{ id, lines, dashed }]（順は問わない）、want は [{ id, oku }]、unit は線1本の金額（億円）。
 *   ・線1本に満たない項目は、点線1本
 *   ・ほかの項目は実線で、金額を線1本で割った数の、切り捨てか切り上げ（四捨五入した数と1本までしかちがわない）
 *   ・実線の合計は、全体を四捨五入した数から、束の中の点線の分を除いたもの（1本ずつ四捨五入すると、足した数が全体と合わないので、余りの大きい順に配る）
 */
function lineProblems(got, want, unit, totalOku = want.reduce((s, w) => s + w.oku, 0)) {
  const out = [];
  let solid = 0;
  let dots = 0;
  for (const w of want) {
    const g = got.find(x => x.id === w.id);
    const v = w.oku / unit;
    if (!g) {
      out.push(`${w.id}：線がない`);
      continue;
    }
    if (v < 1) {
      dots++;
      if (g.lines !== 0 || g.dashed !== 1) out.push(`${w.id}（${v.toFixed(2)}本ぶん）：実線${g.lines}・点線${g.dashed}（点線1本のはず）`);
      continue;
    }
    solid += g.lines;
    if (g.dashed || g.lines < Math.floor(v) || g.lines > Math.ceil(v)) out.push(`${w.id}（${v.toFixed(2)}本ぶん）：実線${g.lines}・点線${g.dashed}`);
  }
  const all = Math.round(totalOku / unit);
  if (solid > all || solid < all - dots) out.push(`合わせて ${solid}本（全体は ${all}本、点線の項目 ${dots}）`);
  if (got.length !== want.length) out.push(`項目 ${got.length}（データは ${want.length}）`);
  return out;
}

/** ページの頭：見出し、正式な名前、大きな金額、文、金額の見かた、いまいる場所 */
const headOf = page =>
  page.evaluate(() => {
    const t = sel => (document.querySelector(`#v-flow ${sel}`)?.textContent ?? '').replace(/[\s\u200b]+/g, '');
    const h1s = [...document.querySelectorAll('h1')].filter(h => h.getClientRects().length);
    const small = h1s[0]?.querySelector('small')?.textContent ?? '';
    return {
      hash: decodeURIComponent(location.hash),
      h1s: h1s.length,
      name: (h1s[0]?.textContent ?? '').replace(small, '').replace(/[\s\u200b]+/g, ''),
      term: small.replace(/[\s\u200b]+/g, ''),
      big: t('.mn-big'),
      facts: t('.mn-facts'),
      cap: t('.mn-cap'),
      unit: [...document.querySelectorAll('#v-flow .mn-units [aria-pressed="true"]')].map(b => b.dataset.v).join(),
      up: [...document.querySelectorAll('#v-flow nav[aria-label="いまいる場所"] a')].map(a => [a.getAttribute('href'), a.textContent.replace(/\s+/g, '')]),
      here: t('nav[aria-label="いまいる場所"] [aria-current="page"]')
    };
  });

/** 線の束1つ（el の中の、見えている線）の数。lead（行の上の端までの線）は、同じ線のつづきなので数えない */
const COUNT = `(el => {
  let lines = 0, dashed = 0;
  for (const p of el.querySelectorAll('path[class^="k"]')) {
    if (p.closest('.fl-lead') || !p.getClientRects().length) continue;
    const n = (p.getAttribute('d').match(/M/g) || []).length;
    if (p.classList.contains('ds')) dashed += n; else lines += n;
  }
  return { lines, dashed };
})`;
/** 線を、項目ごとに数える。sel は、項目の印（data-of）を持つ要素 */
const linesOf = (page, sel) =>
  page.evaluate(([sel, COUNT]) => {
    const count = eval(COUNT);
    return [...document.querySelectorAll(sel)].map(el => ({ id: el.dataset.of, ...count(el) })).filter(x => x.lines + x.dashed > 0);
  }, [sel, COUNT]);

/** 幹の行：内訳の名前・金額・行き先・線の数 */
const trunkOf = page =>
  page.evaluate(COUNT => {
    const count = eval(COUNT);
    const flat = el => (el?.textContent ?? '').replace(/[\s\u200b]+/g, '');
    return [...document.querySelectorAll('#v-flow .fl-trunk .fl-row[data-of]')].map(r => ({
      id: r.dataset.of,
      name: flat(r.querySelector('h3')),
      amount: flat(r.querySelector('.fl-amt')),
      href: r.querySelector('h3 a')?.getAttribute('href') ?? null,
      here: flat(r.querySelector('.fl-here')),
      desc: flat(r.querySelector('.fl-text > div > p:last-child')),
      on: !!r.querySelector('.fl-bend .is-on'),
      ...count(r)
    }));
  }, COUNT);

/** 川：財源と使いみちの、名前・金額・行き先と、池の合計 */
const riverOf = page =>
  page.evaluate(() => {
    const flat = el => (el?.textContent ?? '').replace(/[\s\u200b]+/g, '');
    const src = [...document.querySelectorAll('#v-flow .fl-river :is(.fl-src,.fl-srclist) li')].map(li => ({ name: flat(li.querySelector('b')), amount: flat(li.querySelector('.fl-src-n')) }));
    const use = [...document.querySelectorAll('#v-flow .fl-river a.fl-use')].map(a => ({ href: a.getAttribute('href'), name: flat(a.querySelector('b')), amount: flat(a.querySelector('.fl-amt')), note: flat(a.querySelector('em')), current: a.getAttribute('aria-current') }));
    const total = document.querySelector('#v-flow .fl-river .fl-total');
    const note = total?.querySelector('.fl-total-note');
    return { src, use, total: flat(total).replace(flat(note), ''), note: flat(note) };
  });

/** 表の行（まとまりの見出しの行は除く） */
const tableOf = page =>
  page.evaluate(() => {
    const flat = el => (el?.textContent ?? '').replace(/[\s\u200b]+/g, '');
    // 増減の、目に見える文（読み上げだけの「増」「減」は sr に）
    const seen = el => {
      const c = el.cloneNode(true);
      for (const s of c.querySelectorAll('.sr')) s.remove();
      return flat(c);
    };
    const heads = [...document.querySelectorAll('#v-flow .mn-tbl thead th')].map(seen);
    const table = document.querySelector('#v-flow .mn-tbl');
    const rows = [...document.querySelectorAll('#v-flow .mn-tbl tbody tr:not(.mn-grp)')].map(tr => {
      const a = tr.querySelector('th > a');
      const dc = tr.querySelector('td.mn-dc');
      const bar = tr.querySelector('.mn-bar');
      return {
        href: a?.getAttribute('href') ?? null,
        name: flat(tr.querySelector('th > a, th > b')),
        sum: tr.classList.contains('is-sum'),
        amount: flat(tr.querySelector('td.mn-v')),
        change: dc ? seen(dc) : null,
        sr: flat(dc?.querySelector('.sr')),
        cells: Object.fromEntries([...tr.querySelectorAll('td[data-l]')].map(td => [td.dataset.l, seen(td)])),
        refs: [...tr.querySelectorAll('.mn-refs a')].map(x => [x.getAttribute('href'), x.getAttribute('target'), x.textContent]),
        bar: bar ? bar.getBoundingClientRect().width / table.getBoundingClientRect().width : null
      };
    });
    return { heads, rows, display: getComputedStyle(document.querySelector('#v-flow .mn-tbl tbody tr:not(.mn-grp)')).display, groups: [...document.querySelectorAll('#v-flow .mn-tbl .mn-grp')].map(flat) };
  });

/** 年ごとの図：年ごとに、書いてある数字（shown。上が予算の全体、下がこの項目）と、読み上げの文 */
const yearsOf = page =>
  page.evaluate(() => {
    const own = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    const num = el => (el ? { shown: !el.classList.contains('sr') && el.getBoundingClientRect().width > 1, n: own(el), at: el.getBoundingClientRect().toJSON(), px: parseFloat(getComputedStyle(el).fontSize) } : null);
    return [...document.querySelectorAll('#fl-years .fl-years ol > li')].map(li => ({ said: li.textContent.replace(/\s+/g, ''), outer: num(li.querySelector('.fl-yv')), inner: num(li.querySelector('.fl-yo')), year: li.querySelector('.fl-yn')?.textContent ?? null }));
  });

/**
 * 年ごとの図の、描いてある線の数：年ごとに、その年の幅の4割の所を通る横の線を数える。
 * 予算の全体と重ねた図では、軸（--axis）の上が「そのほか」（rest）、下がこの項目（own）。1つだけの図は、すべて own。高さが同じ所の線は1本に数える
 */
const drawnYears = page =>
  page.evaluate(() => {
    const box = document.querySelector('#fl-years .fl-years');
    if (!box) return [];
    const n = box.querySelectorAll('ol > li').length;
    const wide = box.querySelector('svg').viewBox.baseVal.width / n;
    const axis = box.classList.contains('is-two') ? parseFloat(getComputedStyle(box).getPropertyValue('--axis')) : -Infinity;
    const pieces = [];
    for (const path of box.querySelectorAll('svg path')) {
      let x = 0;
      let y = 0;
      for (const [, cmd, args] of path.getAttribute('d').matchAll(/([MCHVL])([^MCHVL]*)/g)) {
        const v = (args.match(/-?\d*\.?\d+/g) || []).map(Number);
        if (cmd === 'H') pieces.push({ from: Math.min(x, v[0]), to: Math.max(x, (x = v[0])), y });
        else if (cmd === 'V') y = v[0];
        else [x, y] = v.slice(-2);
      }
    }
    return Array.from({ length: n }, (_, i) => {
      const at = (i + 0.4) * wide;
      const ys = [...new Set(pieces.filter(p => p.from <= at && p.to >= at).map(p => p.y))];
      return { own: ys.filter(v => v > axis).length, rest: ys.filter(v => v <= axis).length };
    });
  });

/** 年ごとの図の線の数は、どの年も、その年の金額（兆円）を線1本の金額（億円）で割った数と、1本もちがわない（0から数える。伸びを大きく見せない）。ちがう年を返す */
const drawnProblems = (got, values, whole, unit) => {
  const off = (lines, cho) => Math.abs(lines - (cho * 1e4) / unit) >= 1;
  if (got.length !== values.length) return [`年の数 ${got.length}（データは ${values.length}）`];
  return got.map((g, i) => ({ i, ...g, v: values[i], w: whole ? whole[i] : null })).filter(g => off(g.own, g.v) || (whole ? off(g.rest, Math.max(0, g.w - g.v)) : g.rest > 0));
};

module.exports = { factsOf, lineProblems, headOf, linesOf, trunkOf, riverOf, tableOf, yearsOf, drawnYears, drawnProblems, strip };

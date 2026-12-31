/*
 * 部分「print」：印刷。どの画面も、AIに聞くを開いた広い窓からも、電話からも、明るい配色からも暗い配色からも、同じように読める紙になるか。
 */
const { STEP } = require('../lib/steps.cjs');
const { SCHEMES, check } = require('../lib/kit.cjs');
const { inkOf } = require('../lib/pdf.cjs');
const { wordsOf, groundOf, weakWords } = require('../lib/ink.cjs');
const { pagesOf, openAs, toPage, openDock } = require('./shared/pages.cjs');

/** A4 の、余白（styles.css の @page の 12mm）を除いた幅と高さ（px） */
const PAPER = { width: Math.floor(((210 - 24) / 25.4) * 96), height: Math.floor(((297 - 24) / 25.4) * 96) };

/**
 * 紙の形を、画面の中に作るための用意（addInitScript に渡す）。刷るとき、ページの JavaScript が知らされるのは beforeprint だけで、紙の幅への並べなおしは
 * 知らされない。同じにするため、__paper を立てているあいだは、大きさの変わりの知らせ（ResizeObserver・resize・matchMedia の change）を止める
 */
function holdStill() {
  const RO = window.ResizeObserver;
  window.ResizeObserver = class extends RO {
    constructor(fn) {
      super((...a) => (window.__paper ? undefined : fn(...a)));
    }
  };
  window.addEventListener('resize', e => window.__paper && e.stopImmediatePropagation(), true);
  const add = MediaQueryList.prototype.addEventListener;
  MediaQueryList.prototype.addEventListener = function (type, fn, o) {
    return add.call(this, type, e => (window.__paper ? undefined : fn.call(this, e)), o);
  };
}

/** 1つずつちがう色を、字を持つ要素（字の色）と、図の線（線の色）に付ける（page.evaluate に渡す）。見出し・行・図ごとに、中の色の一覧も返す */
function dye() {
  let n = 0;
  const next = () => {
    n++;
    return [(n & 63) * 4 + 1, ((n >> 6) & 63) * 4 + 2, ((n >> 12) & 63) * 4 + 3].join();
  };
  // 切り取って見えなくした見出し（読み上げだけのもの）。紙で読めないので、色は付けない
  const clipped = e => !!e.closest('.sr') || [e, e.parentElement, e.closest('thead,h1,h2,h3')].some(x => x && getComputedStyle(x).clipPath === 'inset(50%)');
  const shown = e => e.getClientRects().length > 0 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const undo = [];
  const set = (el, prop, v) => {
    undo.push([el, prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
    el.style.setProperty(prop, v, 'important');
  };
  const order = [];
  const colorOf = new Map();
  for (const el of document.body.querySelectorAll('*')) {
    if (!shown(el) || clipped(el) || el.matches('option')) continue;
    const svg = el instanceof SVGElement;
    const own = [...el.childNodes].some(x => x.nodeType === 3 && x.textContent.trim());
    if (svg ? !el.closest('svg.ic,.brand') && el.matches('path,line,circle') && getComputedStyle(el).stroke !== 'none' : own) {
      const c = next();
      set(el, svg ? 'stroke' : '-webkit-text-fill-color', `rgb(${c})`);
      if (!svg) set(el, 'color', `rgb(${c})`);
      colorOf.set(el, c);
      order.push(c);
    }
  }
  window.__undye = () => undo.reverse().forEach(([el, p, v, pr]) => (v ? el.style.setProperty(p, v, pr) : el.style.removeProperty(p)));
  const inside = el => [el, ...el.querySelectorAll('*')].map(e => colorOf.get(e)).filter(Boolean);
  const say = el => el.textContent.trim().replace(/\s+/g, ' ').slice(0, 24);
  const kind = el => `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') || '').split(' ')[0]}`;
  const rowsIn = '.k-row, tr, .k-dl > div, .life, .hm-pr, .hm-gr li, .hm-ag li, .hm-pl li, .fl-row, .fl-split-rows li, .f2-col, .f2-turn li, .mn-rows li, .mn-fan li, .pj-fb, .pj-yr, .pj-ct li, .cats-list li, .k-ck li';
  const rows = [...document.querySelectorAll('main :is(li,tr,dl > div,.life,figure)')].filter(e => shown(e) && (e.matches(rowsIn) || !e.querySelector('li,tr,article'))).map(e => ({ name: `${kind(e)}「${say(e)}」`, ink: [e, ...e.querySelectorAll('*')].filter(x => !(x instanceof SVGElement)).map(x => colorOf.get(x)).filter(Boolean) })).filter(r => r.ink.length);
  // 行のうしろを、上から下まで流れつづける線（使いみちへ曲がる線・池のふち・法案の段・締切の列）は、紙より長いので、次の紙へつづいてよい
  const drawings = [...document.querySelectorAll('main svg:not(.ic)')].filter(e => shown(e) && !e.matches('.fl-bend') && !e.closest('.fl-pond,.f2-n,.f2-fall')).map(e => ({ name: kind(e), ink: inside(e) })).filter(d => d.ink.length > 1);
  const heads = [...document.querySelectorAll('main :is(h1,h2,h3)')].filter(e => shown(e) && inside(e).length).map(e => {
    const mine = inside(e);
    return { name: `${kind(e)}「${say(e)}」`, ink: mine, after: order.slice(order.indexOf(mine.at(-1)) + 1, order.indexOf(mine.at(-1)) + 4) };
  });
  // 画面では、えらぶボタンの名前が代わりになる見出しは、狭い幅でかくしてある。紙にはボタンが無いので、見出しが要る
  const unnamed = [...document.querySelectorAll('main :is(h1,h2,h3)')].filter(e => shown(e) && clipped(e) && !e.closest('.sr')).map(e => `${kind(e)}「${say(e)}」`);
  return { rows, drawings, heads, unnamed, words: [...colorOf].filter(([e]) => !(e instanceof SVGElement)).map(([, c]) => c) };
}

/** 紙の形にした画面で（page.evaluate に渡す）：刷らないもの・留めたもの・番地の無いリンク */
function onPaper() {
  const shown = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.sr');
  const kind = e => `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') || '').split(' ')[0]}`;
  const all = [...document.body.querySelectorAll('*')].filter(shown);
  const extra = all.filter(e => e.matches('.dock,.scrim,.tabbar,.keep,.keep-float,.hdr-act,.nav,.tip,.skip,.foot-go,button.lnk,input:not([type="checkbox"]):not([type="radio"]),select,textarea')).map(kind);
  // ボタンの形（ふちか塗り）をした、サイトの中で押すもの。えらんである札は、条件のことばとして残してよい
  const buttons = all.filter(e => e.matches('button,a:not([target="_blank"])') && e.getAttribute('aria-pressed') !== 'true' && !e.getAttribute('aria-current')).filter(e => {
    const cs = getComputedStyle(e);
    const bg = cs.backgroundColor;
    return parseFloat(cs.borderTopWidth) > 0 || !(bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent' || bg === 'rgb(255, 255, 255)');
  }).map(e => `${kind(e)}「${e.textContent.trim().slice(0, 14)}」`);
  const pinned = all.filter(e => ['fixed', 'sticky'].includes(getComputedStyle(e).position)).map(kind);
  // 番地：リンクのうしろに刷るか、同じ番地が、ほかのところに刷ってある
  const links = all.filter(e => e.matches('main a[href^="http"], .foot a[href^="http"]'));
  const tagged = a => {
    const cs = getComputedStyle(a, '::after');
    return cs.display !== 'none' && cs.content.includes(a.getAttribute('href')) && cs.position === 'static' && cs.visibility !== 'hidden' && parseFloat(cs.fontSize) >= 10;
  };
  const printed = new Set(links.filter(a => tagged(a) || a.textContent.includes(a.getAttribute('href'))).map(a => a.href));
  const noAddress = links.filter(a => !printed.has(a.href)).map(a => `${kind(a)}「${a.textContent.trim().slice(0, 20)}」`);
  const main = document.querySelector('main').getBoundingClientRect();
  return { extra: [...new Set(extra)], buttons: [...new Set(buttons)], pinned: [...new Set(pinned)], links: links.length, noAddress: [...new Set(noAddress)], main: [main.left, main.right], bg: getComputedStyle(document.body).backgroundColor, scheme: getComputedStyle(document.documentElement).colorScheme };
}

/** 紙の形にした画面で（page.evaluate に渡す）：たたんだ説明（Fold の中身と details）の数と、そのうち、紙に中身が出ないもの */
function closedOnPaper() {
  const say = e => e.textContent.trim().replace(/\s+/g, ' ').slice(0, 30);
  const folds = [...document.querySelectorAll('main .k-fold-b')];
  const details = [...document.querySelectorAll('main details:not([open])')];
  const tall = d => d.getBoundingClientRect().height - d.querySelector('summary').getBoundingClientRect().height;
  // 中にまた閉じたものがあるときは、外側の1つだけを言う。中身の無いもの（0字）は数えない
  const closed = [...folds.filter(f => !f.checkVisibility()), ...details.filter(d => tall(d) <= 5)].filter(e => e.textContent.trim());
  return { all: folds.length + details.length, closed: closed.map(say) };
}

/** 紙の形にした画面で（page.evaluate に渡す）：行の数を決めて「…」で切った文と、つづきを開くボタンのことば（紙では押せない） */
function cutOnPaper() {
  const all = [...document.querySelectorAll('main *')].filter(e => e.checkVisibility());
  const cut = all.filter(e => getComputedStyle(e).webkitLineClamp !== 'none' && e.scrollHeight > e.clientHeight + 2);
  const more = all.filter(e => e.matches('button') && /^(?:続きを読む|名前をすべて見る)/.test(e.textContent));
  return [...cut, ...more].map(e => e.textContent.trim().slice(0, 30));
}

/** 字の1行の、字のある所だけの四角（行のあきを除く）が、2px より多く重なる組。前後に足した字（番地）は、場所を1行ずつ読めないので見ない */
function piled(words) {
  const boxes = words.filter(w => !/::(?:before|after|placeholder)$/.test(w.el)).map(w => {
    const mid = (w.box[1] + w.box[3]) / 2;
    return { ...w, w: w.t, l: w.box[0], r: w.box[2], t: mid - w.size * 0.42, b: mid + w.size * 0.42 };
  }).sort((a, b) => a.t - b.t);
  const out = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length && boxes[j].t < boxes[i].b; j++) {
      const [a, b] = [boxes[i], boxes[j]];
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (a.w === b.w && a.el === b.el) continue; // 行の数を決めて切った文の、かくれた行
      if (w > 2 && h > 2) out.push(`「${a.w}」と「${b.w}」（${a.el}）`);
    }
  }
  return [...new Set(out)];
}

/** すべての画面を、A4 に刷る */
async function paper(R) {
  const queue = [{ width: 1440, height: 900 }, { width: 390, height: 844 }].flatMap(size => SCHEMES.flatMap(scheme => ['used', 'new'].map(who => ({ size, scheme, who }))));
  await Promise.all([0, 1].map(async () => {
    while (queue.length) {
      const { size, scheme, who } = queue.shift();
      const name = `印刷 ${size.width}/${scheme}`;
      const { context, page, errors } = await openAs(R, who, { viewport: size, colorScheme: scheme, hasTouch: size.width < STEP.words });
      await context.addInitScript(holdStill);
      for (const p of pagesOf(R).filter(x => x.who === who)) {
        const at = `${name} ${p.name}`;
        try {
          await toPage(page, p);
          // 広い窓では、AIに聞くを開いたまま刷る人がいる。電話では、開いて上に重ねた形から
          await openDock(page);
          // 紙の枚と切れ目（配色では変わらないので、明るい方で）
          if (scheme === 'light') await onSheets(page, at);
          await onForm(page, at, size);
        } catch (e) {
          check(at, '途中で止まらずに、終わりまで確かめる', false, String((e && e.stack) || e).slice(0, 400));
        }
      }
      check(name + (who === 'new' ? '（はじめて）' : ''), 'コンソールにエラーがない（印刷）', errors.length === 0, errors.slice(0, 3));
      await context.close();
    }
  }));
}

/** 刷った紙を読む：中身のある1枚目、行と図と見出しの切れ目 */
async function onSheets(page, at) {
  // 刷る前に、図が紙の幅の形に描きなおされる（useColumn）。色を付けるのは、そのあと
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => new Promise(r => {
    window.dispatchEvent(new Event('beforeprint'));
    requestAnimationFrame(() => requestAnimationFrame(r));
  }));
  // 紙の幅で出ない所（広い窓だけの図）に色を付けないように、窓を紙の幅にしてから。ページのプログラムには知らせない（holdStill）
  const size = page.viewportSize();
  await page.evaluate(() => (window.__paper = true));
  await page.setViewportSize(PAPER);
  const { rows, drawings, heads, unnamed, words } = await page.evaluate(dye);
  const sheets = inkOf(await page.pdf({ format: 'A4', preferCSSPageSize: false, margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' } }));
  await page.evaluate(() => window.__undye());
  await page.setViewportSize(size);
  await page.evaluate(() => (window.__paper = false));
  await page.emulateMedia({ media: null });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  const where = ink => [...new Set(ink.flatMap(c => sheets.flatMap((s, i) => (s.text.has(c) || s.line.has(c) ? [i] : []))))].sort((a, b) => a - b);
  const mine = new Set(words);
  const full = sheets.map(s => [...s.text].filter(c => mine.has(c)).length);
  check(at, '印刷：A4 に刷れて、1枚目から中身があり、白いままの紙が出ない', sheets.length >= 1 && full.every(n => n > 0), { pages: sheets.length, words: full });
  const gone = words.filter(c => !sheets.some(s => s.text.has(c))).length;
  check(at, '印刷：本文の字は、どれかの紙に出ている', words.length > 3 && gone <= words.length * 0.02, { words: words.length, gone });
  // 紙1枚より長い行は、紙のいちばん上から始めて、つづきを次の紙へ送るほかない
  const above = r => {
    const [first] = where(r.ink);
    return words.slice(0, words.indexOf(r.ink[0])).some(c => sheets[first].text.has(c));
  };
  const cut = rows.filter(r => where(r.ink).length > 1 && above(r)).map(r => `${r.name} ${where(r.ink).map(i => i + 1).join('と')}枚目`);
  check(at, '印刷：行・表の行は、紙の境目で切れない', cut.length === 0, { rows: rows.length, n: cut.length, cut: cut.slice(0, 6) });
  const torn = drawings.filter(d => where(d.ink).length > 1).map(d => `${d.name} ${where(d.ink).map(i => i + 1).join('と')}枚目`);
  check(at, '印刷：図は、紙の境目で切れない', torn.length === 0, { drawings: drawings.length, torn });
  const alone = heads.filter(h => {
    const next = where(h.after);
    return next.length && !next.includes(where(h.ink).at(-1));
  }).map(h => h.name);
  check(at, '印刷：まとまりの名前（見出し）が、紙でも読める', unnamed.length === 0, unnamed);
  check(at, '印刷：見出しだけが、紙の下に残らない', alone.length === 0, { heads: heads.length, alone });
}

/** 紙の幅・紙の形にした画面で：白地に濃い字、重なり、はみ出し、刷らないもの、番地 */
async function onForm(page, at, size) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeprint'));
    window.__paper = true;
  });
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: PAPER.width, height: PAPER.height });
  try {
    const m = await page.evaluate(onPaper);
    check(at, '印刷：メニュー・AIに聞く・下のメニュー・保存の知らせ・入力の欄は刷らない', m.extra.length === 0, m.extra);
    check(at, '印刷：サイトの中のボタンは刷らない', m.buttons.length === 0, m.buttons.slice(0, 6));
    const view = await page.evaluate(() => document.querySelector('section.view').dataset.view);
    if (/^(?:projects?|payee)$/.test(view)) {
      const cut = await page.evaluate(cutOnPaper);
      check(at, '印刷：長い名前・目的・概要は、途中で切らずに、終わりまで刷る', cut.length === 0, cut);
    }
    if (/^(?:about|connect|apply)$/.test(view)) {
      const shut = await page.evaluate(closedOnPaper);
      check(at, '印刷：申請の準備・このサイトについて・AIとつなぐの、たたんだ説明は、開いて刷る', shut.all > 0 && shut.closed.length === 0, shut);
    }
    check(at, '印刷：紙ごとにくり返す、留めた要素がない', m.pinned.length === 0, m.pinned);
    check(at, '印刷：本文は、紙の幅いっぱい（AIに聞くの欄を空けない）', m.main[0] <= 1 && m.main[1] >= PAPER.width - 2, m.main);
    if (m.links) check(at, '印刷：外へのリンクは、紙でも行き先の番地が読める（同じ番地は、紙の中に1度あればよい）', m.noAddress.length === 0, { links: m.links, noAddress: m.noAddress.slice(0, 6) });
    const words = await wordsOf(page);
    const over = piled(words);
    check(at, '印刷：字と字が重ならない', over.length === 0, { n: over.length, over: over.slice(0, 5) });
    const out = words.filter(w => w.box[2] > PAPER.width + 1 || w.box[0] < -w.size / 2).map(w => `${w.el}「${w.t.slice(0, 16)}」${Math.round(w.box[2])}`);
    // はじめのかぎ括弧は、字の左の端がそろうように、半字だけ余白へ出してある
    check(at, '印刷：字が、紙の外にはみ出さない', out.length === 0, [...new Set(out)].slice(0, 6));
    const tall = Math.min(14000, await page.evaluate(() => document.documentElement.scrollHeight));
    await page.setViewportSize({ width: PAPER.width, height: tall });
    const weak = weakWords(await wordsOf(page), await groundOf(page));
    check(at, '印刷：白い紙に、濃い字（暗い配色の画面からでも）', m.bg === 'rgb(255, 255, 255)' && weak.length === 0, { bg: m.bg, weak: weak.slice(0, 5) });
  } finally {
    await page.setViewportSize(size);
    await page.emulateMedia({ media: null });
    await page.evaluate(() => {
      window.__paper = false;
      window.dispatchEvent(new Event('afterprint'));
    });
  }
}

module.exports = { paper };

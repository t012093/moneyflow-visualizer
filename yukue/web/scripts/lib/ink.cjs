/*
 * 画面にある字を、1行ずつ、大きさ・太さ・色・場所で集め（wordsOf）、そのうしろの地の色を、字を透明にして撮った絵から読んで（groundOf）、
 * 読める濃さかを測る（weakWords）。さわった・フォーカスした形は、ブラウザーの仕組み（CDP）で、押せるものすべてに一度に付ける（asIf）。
 *
 * 絵は、窓をページの高さまでのばして撮る（上のメニュー・下のメニューが、本文に重ならないように）。
 */
const { readPng, contrast, over, coloursIn } = require('./pixels.cjs');

/** 押せるもの */
const PRESS = 'a[href],button,summary,select,textarea,input:not([type="hidden"]),[role="button"],label:has(input)';
/** 1枚に撮る高さの上限（とても長い一覧は、はじめの所を見る。同じ形の行のくり返しなので） */
const TALLEST = 14000;

/** 窓を、ページの高さまでのばす。戻す関数を返す */
async function stretch(page) {
  const was = page.viewportSize();
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  const height = Math.min(TALLEST, Math.max(tall, was.height));
  await page.setViewportSize({ width: was.width, height });
  await page.evaluate(() => window.scrollTo(0, 0));
  // 窓が伸びて見えてきた所の読み込みが終わり、高さが決まるまで待つ
  await page.waitForFunction(() => {
    const h = document.documentElement.scrollHeight;
    // 開いた所へ、おくれて動く画面がある（設定を開いたとき）。いちばん上に止まってから
    if (window.scrollY) {
      window.scrollTo(0, 0);
      window.__tallN = 0;
      return false;
    }
    const same = window.__tall === h ? (window.__tallN || 0) + 1 : 0;
    window.__tall = h;
    window.__tallN = same;
    return same >= 5 && !document.querySelector('.file-note[data-state="waiting"]');
  });
  return () => page.setViewportSize(was);
}

/**
 * 見えている字（文字の節の1行ずつ・前後に足した字・欄の中の字と、うすい例）。読み上げだけの字と、重なって見えない字は入れない。
 * { t 字, size, weight, family, color [r,g,b,a]（要素の透け opacity も掛けた）, box [左,上,右,下], el 要素の形, press 押せるものの中なら、その番号（1から。外は0）, off 押せないか }
 */
const wordsOf = page =>
  page.evaluate(PRESS => {
    const out = [];
    // 「rgb(14, 42, 71)」と、混ぜた色の「color(srgb 0.93 0.69 0.65)」
    const parse = c => {
      const m = /^(rgba?|color)\((?:srgb )?([^)]+)\)/.exec(c || '');
      const p = m ? m[2].split(/[\s,/]+/).filter(Boolean).map(Number) : [0, 0, 0, 0];
      const k = m && m[1] === 'color' ? 255 : 1;
      return [p[0] * k, p[1] * k, p[2] * k, p[3] === undefined ? 1 : p[3]];
    };
    // 囲む箱に切られて見えない所を除いた四角（行の数を決めて切った文の、3行目より後など）
    const cuts = new Map();
    const cutOf = el => {
      if (!cuts.has(el)) {
        const list = [];
        for (let e = el; e && e !== document.body && e.nodeType === 1; e = e.parentElement) if (!(e instanceof SVGElement) && getComputedStyle(e).overflow !== 'visible') list.push(e);
        cuts.set(el, list);
      }
      return cuts.get(el);
    };
    const within = (el, r) => {
      const b = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      for (const e of cutOf(el)) {
        const c = e.getBoundingClientRect();
        b.left = Math.max(b.left, c.left);
        b.top = Math.max(b.top, c.top);
        b.right = Math.min(b.right, c.right);
        b.bottom = Math.min(b.bottom, c.bottom);
      }
      return { ...b, width: b.right - b.left, height: b.bottom - b.top };
    };
    // 窓に留めたもの（狭い画面で全面に開いた「AIに聞く」・下のメニュー）の下になって、見えていない字は数えない。
    // 字のある所より下の層のもの（「AIに聞く」のうしろの幕）は、字をかくさない
    const lids = [...document.querySelectorAll('.dock,.scrim,.tabbar,.keep-float,[role="dialog"]')].filter(e => e.getClientRects().length && getComputedStyle(e).position === 'fixed');
    const layer = e => Number(getComputedStyle(e).zIndex) || 0;
    const lidOf = el => {
      const own = Math.max(-1, ...lids.filter(e => e.contains(el)).map(layer));
      const over = lids.filter(e => !e.contains(el) && layer(e) > own).map(e => e.getBoundingClientRect());
      return r => over.some(o => r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top);
    };
    const memo = new Map();
    const about = el => {
      if (memo.has(el)) return memo.get(el);
      let opacity = 1;
      let seen = true;
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
        const cs = getComputedStyle(e);
        opacity *= parseFloat(cs.opacity);
        if (cs.clipPath !== 'none' && e.getBoundingClientRect().width <= 2) seen = false;
        if (cs.display === 'none' || (e === el && !el.checkVisibility()) || (e === el && cs.visibility === 'hidden')) seen = false;
      }
      const r = { opacity, seen: seen && opacity > 0.02 };
      memo.set(el, r);
      return r;
    };
    const kind = el => `${el.tagName.toLowerCase()}${String(el.getAttribute('class') || '').split(/\s+/).filter(Boolean).map(c => '.' + c).join('')}`;
    const add = (el, pseudo, t, rects, scale = 1) => {
      const a = about(el);
      if (!a.seen) return;
      const lid = lidOf(el);
      const cs = getComputedStyle(el, pseudo);
      const svg = el instanceof SVGElement;
      const c = parse(svg ? cs.fill : cs.color);
      const press = el.closest(PRESS);
      for (const full of rects) {
        const r = within(el, full);
        if (r.width < 1 || r.height < full.height / 2) continue;
        if (lid(r)) continue;
        out.push({
          t: t.trim().slice(0, 40), size: Math.round(parseFloat(cs.fontSize) * scale * 10) / 10, weight: Number(cs.fontWeight), family: cs.fontFamily,
          color: [c[0], c[1], c[2], c[3] * a.opacity], box: [r.left + scrollX, r.top + scrollY, r.right + scrollX, r.bottom + scrollY],
          el: (el.parentElement ? kind(el.parentElement) + ' > ' : '') + kind(el) + (pseudo || ''), press: press ? 1 + [...document.querySelectorAll(PRESS)].indexOf(press) : 0, off: !!press && (press.disabled === true || press.getAttribute('aria-disabled') === 'true')
        });
      }
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.textContent.trim() || el.closest('script,style,noscript,option,textarea')) continue;
      range.selectNodeContents(n);
      const m = el instanceof SVGElement && el.getScreenCTM ? el.getScreenCTM() : null;
      add(el, null, n.textContent, range.getClientRects(), m ? Math.hypot(m.a, m.b) : 1);
    }
    for (const el of document.body.querySelectorAll('*')) {
      if (!el.getClientRects().length) continue;
      for (const p of ['::before', '::after']) {
        const c = getComputedStyle(el, p).content;
        const t = c && c.startsWith('"') ? c.slice(1, -1) : '';
        if (t.trim()) add(el, p, t, [el.getBoundingClientRect()]);
      }
      if (el.matches('input:not([type="checkbox"]):not([type="radio"]),textarea,select')) {
        const b = el.getBoundingClientRect();
        if (el.value) add(el, null, el.value, [b]);
        else if (el.placeholder) add(el, '::placeholder', el.placeholder, [b]);
      }
    }
    return out;
  }, PRESS);

/** 字と、フォーカスの枠を透明にして撮った絵（窓に見えている所のすべて）。撮ったら、もどす */
async function groundOf(page) {
  await page.evaluate(() => {
    const s = new CSSStyleSheet();
    s.replaceSync('*,*::before,*::after,*::placeholder{-webkit-text-fill-color:transparent!important;text-decoration-color:transparent!important;caret-color:transparent!important;outline-color:transparent!important}svg text,svg tspan{fill-opacity:0!important}');
    window.__noInk = s;
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
  });
  const img = readPng(await page.screenshot({ animations: 'disabled' }));
  await page.evaluate(() => (document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== window.__noInk)));
  return img;
}

/** とても大きい字は 3 倍、ほかは 4.5 倍 */
const needOf = w => (w.size >= 40 ? 3 : 4.5);

/**
 * 地との濃さの差が足りない字。字の1行の四角（上と下の、字の無いあきを除く）の点のうち、足りない点が 6% をこえるもの
 * （うしろを通る細い線が少しかかるだけの字は、読める。四角の広くが足りないときと、太い線の上にあるときに言う）
 */
function weakWords(words, img) {
  const bad = [];
  for (const w of words) {
    const [l, t, r, b] = w.box;
    if (t >= img.h || l >= img.w || b <= 0 || r <= 0) continue;
    const h = b - t;
    const trim = Math.max(0, (h - w.size) / 2);
    const cols = coloursIn(img, [l, t + trim, r, b - trim]);
    const all = cols.reduce((n, c) => n + c[1], 0);
    if (!all) continue;
    let low = 0;
    let worst = 99;
    for (const [c, n] of cols) {
      const k = contrast(over(w.color, c), c);
      if (k < needOf(w)) {
        low += n;
        if (n / all > 0.01) worst = Math.min(worst, k);
      }
    }
    if (low / all > 0.06) bad.push({ t: w.t, el: w.el, size: w.size, color: over(w.color, cols[0][0]).join(','), ground: cols[0][0].join(','), ratio: Math.round(Math.min(worst, contrast(over(w.color, cols[0][0]), cols[0][0])) * 100) / 100, off: w.off || undefined });
  }
  return bad;
}

/** 押せるものすべてと、それを囲むものを、states の形（['hover']・['focus','focus-visible'] など）にする。もどす関数を返す */
async function asIf(page, states, sel = PRESS) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const around = states.includes('hover') ? `:is(${sel}),:has(:is(${sel}))` : sel;
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: around });
  await Promise.all(nodeIds.map(nodeId => cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states })));
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity), null, { timeout: 15000 });
  return () => cdp.detach();
}

/**
 * フォーカスの枠：押せるもののフォーカスしたとき（asIf で focus-visible にしておく）の枠の、色と地との差が 3 倍に足りないもの。
 * 枠が無いものは none: true と、sel の中の番号 at（囲む箱に付けているかは、呼ぶ側で見る）。img は、枠の無い絵（groundOf）
 */
async function weakRings(page, img, sel = PRESS) {
  const rings = await page.evaluate(PRESS => {
    const seen = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert],[aria-hidden="true"]') && !el.disabled;
    return [...document.querySelectorAll(PRESS)].map((el, at) => ({ el, at })).filter(x => seen(x.el) && !x.el.matches('label')).map(({ el, at }) => {
      const of = [null, '::after', '::before'].map(p => getComputedStyle(el, p)).filter(cs => cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2);
      const cs = of[0];
      const name = `${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/).join('.')}：${(el.getAttribute('aria-label') || el.textContent).trim().slice(0, 14)}`;
      if (!cs) return { name, at, none: true };
      const n = (/(?:rgba?|color)\((?:srgb )?([^)]+)\)/.exec(cs.outlineColor) || ['', '0 0 0 0'])[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return { name, color: n.slice(0, 3), w: parseFloat(cs.outlineWidth), off: parseFloat(cs.outlineOffset), boxes: [...el.getClientRects()].map(r => [r.left + scrollX, r.top + scrollY, r.right + scrollX, r.bottom + scrollY]) };
    });
  }, sel);
  const bad = [];
  for (const r of rings) {
    if (r.none) {
      bad.push({ name: r.name, at: r.at, none: true, why: '枠が無い' });
      continue;
    }
    // 行をまたぐリンクは、1行目の枠で（枠は行ごとの箱を囲む）
    const [l, t, rt, b] = r.boxes[0];
    if (b > img.h || r.boxes.length > 1) continue;
    const o = r.off + r.w / 2;
    const sides = [[l - o, t - o, rt + o, t - o + 1], [l - o, b + o - 1, rt + o, b + o], [l - o, t - o, l - o + 1, b + o], [rt + o - 1, t - o, rt + o, b + o]];
    let low = 0;
    let all = 0;
    for (const s of sides) for (const [c, n] of coloursIn(img, s)) {
      all += n;
      if (contrast(r.color, c) < 3) low += n;
    }
    if (all && low / all > 0.35) bad.push({ name: r.name, why: `枠の${Math.round((low / all) * 100)}%が、地と 3 倍ちがわない`, color: r.color.join(',') });
  }
  return { n: rings.length, bad };
}

module.exports = { weakRings, PRESS, stretch, wordsOf, groundOf, weakWords, asIf };

/*
 * いまの画面を1回で測る：横のはみ出し、切れた字、途中で折れた数、重なった字、見出しの順。どの画面も、どの幅でも同じ約束なので、
 * load.everyPage（どの画面も、開いたときの形で）と changes.fit（「政策の動き」の、行を全部開いた形で）が使う。
 */
/**
 * いまの画面を1回で測る（root の中の、目に見える字。閉じた所・読み上げだけの字・絵の中の字でない飾りは見ない）：
 *   wide 横にずれる長さ、cut 窓の外へ出た字・箱に切られた字、torn 途中で折れた数（「12」と「月4日」など）、over 重なった字、heads 見出しの順
 */
const measure = (page, rootSel) =>
  page.evaluate(rootSel => {
    const WORD = /\d{1,2}月\d{1,2}日|\d{1,2}時(?:\d{1,2}分)?|あと[\d,]+日|[\d,.]+(?:万|億|兆)?(?:円|件)/g;
    const win = document.documentElement.clientWidth;
    const root = document.querySelector(rootSel);
    const out = { wide: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - win, cut: [], torn: [], over: [], heads: [] };
    if (!root) return { ...out, gone: true };
    // 要素ごとの見え方（親から受けつぐ）：見えるか、どの箱で切られるか、横に送れる箱の中か、浮いた箱（position が fixed・sticky）の中か
    const info = new Map();
    const of = el => {
      if (!el || el === document.documentElement) return { vis: true, clip: null, scroll: false, layer: null };
      const known = info.get(el);
      if (known) return known;
      const up = of(el.parentElement);
      const s = getComputedStyle(el);
      const sr = el.classList.contains('sr');
      const x = s.overflowX;
      const me = {
        // 閉じた <details> の中は、場所は測れても描かれない（checkVisibility が知っている）
        vis: up.vis && !sr && el.checkVisibility() && s.visibility === 'visible' && Number(s.opacity) > 0.02 && s.clipPath === 'none',
        font: parseFloat(s.fontSize),
        tate: s.writingMode !== 'horizontal-tb',
        clip: x === 'hidden' || x === 'clip' ? el : up.clip,
        scroll: up.scroll || x === 'auto' || x === 'scroll',
        layer: s.position === 'fixed' || s.position === 'sticky' ? el : up.layer,
        block: s.display === 'inline' || s.display === 'contents' ? up.block || el : el
      };
      info.set(el, me);
      return me;
    };
    const say = n => n.data.replace(/\s+/g, ' ').trim().slice(0, 24);
    const lines = [];
    const blocks = new Map();
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      if (!n.data.trim()) continue;
      const i = of(n.parentElement);
      if (!i.vis) continue;
      range.selectNodeContents(n);
      const rects = [...range.getClientRects()].filter(r => r.width > 0.5 && r.height > 0.5);
      if (!rects.length) continue;
      const box = i.clip ? i.clip.getBoundingClientRect() : null;
      for (const r of rects) {
        if (!i.scroll && (r.right > win + 1 || r.left < -1)) out.cut.push({ t: say(n), why: '窓の外', at: [Math.round(r.left), Math.round(r.right)] });
        // たてに切られるのは、行の途中でだけ数える（行の切れ目でたたんだ長い文は、「…」や「続きを読む」がある）
        else if (box && !i.scroll && (r.right > box.right + 1.5 || r.left < box.left - 1.5 || (r.top + r.height * 0.3 < box.bottom && r.bottom - r.height * 0.3 > box.bottom))) out.cut.push({ t: say(n), why: '箱に切られた', at: [r.left, r.right, box.left, box.right, r.top - box.top, r.bottom - box.bottom].map(Math.round), in: i.clip.className && i.clip.className.baseVal === undefined ? i.clip.className : i.clip.tagName });
        // 行の箱は字より高い。字そのものの高さ（数とローマ字は大文字の高さ、ほかは1字の9割）にして、行の箱のまん中に置く。縦書きでは、横はばを
        const em = i.font * (/[^\x00-\xff−〜]/.test(n.data) ? 0.88 : 0.72);
        const x = i.tate ? [(r.left + r.right) / 2 - em / 2, (r.left + r.right) / 2 + em / 2] : [r.left, r.right];
        const y = i.tate ? [r.top, r.bottom] : [(r.top + r.bottom) / 2 - em / 2, (r.top + r.bottom) / 2 + em / 2];
        // たたんだ文の、箱の下にかくれた行は、見えない
        if (box && (y[1] > box.bottom + 2 || y[0] < box.top - 2)) continue;
        if (!i.scroll) lines.push({ n, r: { left: x[0], right: x[1], top: y[0], bottom: y[1] }, layer: i.layer });
      }
      if (/\d/.test(n.data)) blocks.set(i.block, true);
    }
    // 途中で折れた数・日付：かたまりの字を1つずつ見る
    for (const b of blocks.keys()) {
      const cs = [];
      const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!of(n.parentElement).vis || of(n.parentElement).block !== b) continue;
        for (let k = 0; k < n.length; k++) cs.push([n, k]);
      }
      const text = cs.map(([n, k]) => n.data[k]).join('');
      if (getComputedStyle(b).writingMode !== 'horizontal-tb') continue;
      for (const m of text.matchAll(WORD)) {
        const boxes = cs.slice(m.index, m.index + m[0].length).flatMap(([n, k]) => {
          range.setStart(n, k);
          range.setEnd(n, k + 1);
          const r = [...range.getClientRects()].find(x => x.width > 0);
          return r ? [r] : [];
        });
        if (boxes.length > 1 && Math.max(...boxes.map(r => r.top)) > Math.min(...boxes.map(r => r.bottom)) - 2) out.torn.push(text.slice(Math.max(0, m.index - 6), m.index + m[0].length + 4));
      }
    }
    // 重なった字：ちがう文の行どうしが、たても横も重なる。浮いた箱（上と下のメニューなど）は、下を流れる字の上に来るので、同じ箱の中だけで見る
    lines.sort((a, b) => a.r.top - b.r.top);
    for (let i = 0; i < lines.length; i++) {
      const a = lines[i];
      for (let j = i + 1; j < lines.length && lines[j].r.top < a.r.bottom - 2; j++) {
        const b = lines[j];
        if (a.n === b.n || a.layer !== b.layer) continue;
        const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const y = Math.min(a.r.bottom, b.r.bottom) - b.r.top;
        if (x > 2 && y > 2) out.over.push([say(a.n), say(b.n), Math.round(x), Math.round(y)]);
      }
    }
    for (const h of document.querySelectorAll('main h1, main h2, main h3, main h4, main h5, main h6, .foot h1, .foot h2, .foot h3, .foot h4')) if (h.getClientRects().length && getComputedStyle(h).visibility === 'visible' && !h.closest('[aria-hidden="true"]')) out.heads.push({ l: Number(h.tagName[1]), t: h.textContent.trim().slice(0, 24) });
    return out;
  }, rootSel);

/** 見出しの順のまちがい：h1 が1つでない、段をとばす（h2 の次に h4） */
const headOrder = heads => {
  const bad = heads.flatMap((h, i) => (i && h.l > heads[i - 1].l + 1 ? [`h${heads[i - 1].l}「${heads[i - 1].t}」→ h${h.l}「${h.t}」`] : []));
  const ones = heads.filter(h => h.l === 1).length;
  return [...(ones === 1 ? [] : [`h1 が ${ones} 個`]), ...(heads.length && heads[0].l !== 1 ? [`はじめが h${heads[0].l}「${heads[0].t}」`] : []), ...bad];
};

module.exports = { measure, headOrder };

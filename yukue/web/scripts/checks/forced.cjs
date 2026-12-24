/*
 * 部分「forced」：色の意味（分野の色）、境界線と印の見やすさ、ハイコントラスト（forced-colors）、指で押す範囲。
 */
const { STEP } = require('../lib/steps.cjs');
const { BASE, SCHEMES, check, skip, upOpen, fontsSettled } = require('../lib/kit.cjs');
/**
 * 色を測る（page.evaluate に渡す）。sels：名前 → セレクター。見えている要素ごとに、塗り（SVG は fill）・枠・外の線（outline）・影（box-shadow。
 * 内側の輪やカードの上の線も）の色と、うしろの色（祖先の背景を、不透明なものまで重ねた色）との差（WCAG のコントラスト比）を返す。
 * vars：分野の色の CSS の変数の名前（データの budget.themes の c）。field：それを、いまの配色で rgb にしたもの。
 * hued：そのうち、色味のあるもの（灰色の「その他」「予算全体・税」は、ほかの所でも使う中立の色なので除く。分野のほかの意味に、
 * 色味のある分野の色を使っていないかを見る）。要素ごとの nearFill・nearShadow：塗り・影の色と、いちばん近い hued の色との差（CIEDE2000。
 * 0 は同じ色、10 より小さいと、ならべたときに同じ色の仲間に見える）。hued が無い・その色が無いときは null
 */
function paintOf({ sels, vars }) {
  const parse = c => {
    const m = /rgba?\(([^)]+)\)/.exec(c || '');
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]];
  };
  const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = c => {
    const f = v => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => {
    const x = lum(a);
    const y = lum(b);
    return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100;
  };
  const rgb = c => (c ? `rgb(${c.slice(0, 3).map(Math.round).join(', ')})` : null);
  const behind = el => {
    const layers = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 1) break;
      }
    }
    let bg = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    return bg;
  };
  const shown = e => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const name = e => `${e.tagName.toLowerCase()}${String(e.getAttribute('class') || '').split(/\s+/).filter(Boolean).map(c => '.' + c).join('')}`;
  const probe = document.createElement('i');
  document.body.appendChild(probe);
  const field = vars.map(k => {
    probe.style.background = `var(${k})`;
    return getComputedStyle(probe).backgroundColor;
  });
  probe.remove();
  // 色味：いちばん強い成分と弱い成分の差が 40 より小さいものは灰色
  const hued = field.filter(c => {
    const p = parse(c);
    return !!p && Math.max(p[0], p[1], p[2]) - Math.min(p[0], p[1], p[2]) >= 40;
  });
  // 色の差（CIEDE2000）。sRGB → XYZ（D65）→ Lab
  const lab = c => {
    const f = v => ((v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    const [r, g, b] = [f(c[0]), f(c[1]), f(c[2])];
    const t = v => (v > 216 / 24389 ? Math.cbrt(v) : (24389 / 27 * v + 16) / 116);
    const x = t((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = t(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = t((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const de00 = (c1, c2) => {
    const [L1, a1, b1] = lab(c1);
    const [L2, a2, b2] = lab(c2);
    const rad = Math.PI / 180;
    const cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
    const g = 0.5 * (1 - Math.sqrt(cb ** 7 / (cb ** 7 + 25 ** 7)));
    const [p1, p2] = [(1 + g) * a1, (1 + g) * a2];
    const [C1, C2] = [Math.hypot(p1, b1), Math.hypot(p2, b2)];
    const hOf = (b, a) => (Math.atan2(b, a) / rad + 360) % 360;
    const [h1, h2] = [hOf(b1, p1), hOf(b2, p2)];
    let dh = C1 * C2 === 0 ? 0 : h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
    const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad);
    const Lm = (L1 + L2) / 2;
    const Cm = (C1 + C2) / 2;
    const hm = C1 * C2 === 0 ? h1 + h2 : Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
    const T = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
    const sL = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2);
    const sC = 1 + 0.045 * Cm;
    const sH = 1 + 0.015 * Cm * T;
    const rT = -Math.sin(2 * 30 * Math.exp(-(((hm - 275) / 25) ** 2)) * rad) * 2 * Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7));
    const [l, c, h] = [(L2 - L1) / sL, (C2 - C1) / sC, dH / sH];
    return Math.sqrt(l * l + c * c + h * h + rT * c * h);
  };
  const huedRgb = hued.map(parse);
  const nearField = c => (c && huedRgb.length ? Math.round(Math.min(...huedRgb.map(f => de00(c, f))) * 10) / 10 : null);
  const groups = {};
  for (const [g, sel] of Object.entries(sels)) {
    groups[g] = [...document.querySelectorAll(sel)].filter(shown).map(e => {
      const cs = getComputedStyle(e);
      const svg = e instanceof SVGElement;
      const back = behind(svg ? e.ownerSVGElement.parentElement : e.parentElement);
      const fill = parse(svg ? cs.fill : cs.backgroundColor);
      if (fill && svg) fill[3] *= parseFloat(cs.fillOpacity) * parseFloat(cs.opacity);
      const bw = parseFloat(cs.borderTopWidth) || 0;
      const bc = parse(cs.borderTopColor);
      const ow = cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) || 0;
      const oc = parse(cs.outlineColor);
      const sh = cs.boxShadow && cs.boxShadow !== 'none' ? parse(cs.boxShadow) : null;
      const vs = c => (c && c[3] > 0 ? ratio(over(c, back), back) : 1);
      return {
        el: name(e),
        fill: fill && fill[3] > 0 ? rgb(fill) : null,
        fillRatio: vs(fill),
        nearFill: fill && fill[3] > 0 ? nearField(fill) : null,
        border: bw,
        borderRatio: bw > 0 ? vs(bc) : 1,
        outline: ow,
        outlineRatio: ow > 0 ? vs(oc) : 1,
        shadow: sh && sh[3] > 0 ? rgb(sh) : null,
        shadowRatio: vs(sh),
        nearShadow: sh && sh[3] > 0 ? nearField(sh) : null,
        fca: cs.forcedColorAdjust,
        underline: /underline/.test(cs.textDecorationLine),
        back: rgb(back)
      };
    });
  }
  return { field, hued, groups };
}

/**
 * 指で押す範囲（page.evaluate に渡す）。sel の要素ごとに、押せる範囲（枠の箱と、position:absolute の ::after の箱を合わせたもの）を測り、
 * 1つずつ画面のまん中に出して、その範囲の上の端・下の端（1px 内側）と、要素のまん中を押したとき、その要素に届くかを見る（はみ出しが切られて
 * いる・ほかのものが上にかぶさるときは届かない）。高さか幅が 44px に足りないもの、届かない所、ほかの押せるもの（a・button・input など）の範囲と重なるものを返す
 */
function hitAreasOf(sel) {
  const ANY = 'a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"]';
  const vis = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert],[aria-hidden="true"]');
  // 押せる範囲（文書の座標）
  const areaOf = el => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const a = getComputedStyle(el, '::after');
    const box = { l: r.left, r: r.right, t: r.top, b: r.bottom };
    if (a.content && a.content !== 'none' && a.position === 'absolute') {
      const pl = r.left + parseFloat(cs.borderLeftWidth);
      const pr = r.right - parseFloat(cs.borderRightWidth);
      const pt = r.top + parseFloat(cs.borderTopWidth);
      const pb = r.bottom - parseFloat(cs.borderBottomWidth);
      box.l = Math.min(box.l, pl + parseFloat(a.left));
      box.r = Math.max(box.r, pr - parseFloat(a.right));
      box.t = Math.min(box.t, pt + parseFloat(a.top));
      box.b = Math.max(box.b, pb - parseFloat(a.bottom));
    }
    return { l: box.l + scrollX, r: box.r + scrollX, t: box.t + scrollY, b: box.b + scrollY };
  };
  const nameOf = el => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 16);
  const els = [...document.querySelectorAll(sel)].filter(vis).filter(el => !el.disabled);
  // ほかの押せるもの：本文の中だけ（固定のヘッダー・下のタブは、文書の座標が読み進めた位置で変わるので、比べない）
  const others = [...document.querySelectorAll('#main :is(' + ANY + ')')].filter(vis).filter(el => !els.includes(el) && !els.some(e => e.contains(el) || el.contains(e)));
  const areas = new Map([...els, ...others].map(el => [el, areaOf(el)]));
  const bad = [];
  let minH = Infinity;
  for (const el of els) {
    const a = areas.get(el);
    const h = Math.round((a.b - a.t) * 10) / 10;
    const w = Math.round((a.r - a.l) * 10) / 10;
    minH = Math.min(minH, h);
    if (h < 43.5) bad.push(`低い：${nameOf(el)} ${h}px`);
    if (w < 43.5) bad.push(`狭い：${nameOf(el)} ${w}px`);
    for (const [o, b] of areas) {
      if (o === el || (els.includes(o) && els.indexOf(o) < els.indexOf(el))) continue;
      if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) bad.push(`重なり：${nameOf(el)}／${nameOf(o)}`);
    }
  }
  // 押して届くか（1つずつ画面のまん中に出して）
  const own = (hit, el) => !!hit && (hit === el || el.contains(hit));
  for (const el of els) {
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const a = areaOf(el);
    const r = el.getBoundingClientRect();
    const x = (r.left + r.right) / 2;
    const pts = [
      ['上の端', a.t - scrollY + 1],
      ['まん中', (r.top + r.bottom) / 2],
      ['下の端', a.b - scrollY - 1]
    ];
    for (const [k, y] of pts) if (!own(document.elementFromPoint(x, y), el)) bad.push(`届かない（${k}）：${nameOf(el)}`);
  }
  return { n: els.length, minH: els.length ? minH : null, bad: [...new Set(bad)] };
}

/* ---------- 色の意味・境界線と印の見やすさ・ハイコントラスト・指で押す範囲 ---------- */
async function colours(R) {
  const { browser, data } = R;
  const projectId = data.rs && data.rs.projects && data.rs.projects[0] ? data.rs.projects[0].id : null;
  if (!projectId) skip('色の意味', '支出先の色・会計の色', '事業のデータがない');
  // 分野の色：データの分野（budget.themes）ごとの CSS の変数
  const THEME_VARS = Object.values(data.budget.themes || {}).map(t => t.c).filter(Boolean);
  const paint = (page, sels) => page.evaluate(paintOf, { sels, vars: THEME_VARS });
  // 画面を開いて、書体がそろうまで待つ（制度をさがすは「例でためす」で、合う度合いの印を出す。設定がまだの人への案内が
  // 1行にたたんであれば（760px 未満）、開いてから押す）
  const openView = async (page, route) => {
    await page.goto('about:blank');
    await page.goto(BASE + '#' + route);
    await page.waitForSelector(route.startsWith('project/') ? '.pj-pgs' : `#main section.view[data-view="${route.split('/')[0]}"]`);
    await fontsSettled(page);
    // 事業の一覧の印は、画面のあとに届く事業のファイルから描く。届く前に測らないように待つ
    if (route === 'projects') await page.waitForSelector('#main .pj-bar i', { timeout: 15000 }).catch(() => undefined);
    if (route === 'find') {
      const folded = page.locator('#v-find .fd-invite-t[aria-expanded="false"]');
      if (await folded.count()) await folded.click();
      await page.locator('#v-find button:has-text("例でためす：子育て中の会社員")').first().click();
      await page.waitForSelector('#v-find .fd-card .fd-mk');
    }
  };
  const outside = list => list.map(x => `${x.el} ${x.fill || x.shadow}（分野の色との差 ${x.nearFill == null ? x.nearShadow : x.nearFill}） on ${x.back}`);
  // 分野の色と同じ・似た色：いちばん近い色味のある分野の色との差（CIEDE2000）が 10 より小さい
  const like = v => v != null && v < 10;

  // 1. 分野の色（データの分野ごとの色）は、分野の印だけに使う。制度の段階（必要なときに使える・これから対象になる）、支出先の色、
  //    特別会計の色は、色味のある分野の色（社会保障の青・防衛の黄など）のどれとも同じにせず、似た色にもしない（色の差 CIEDE2000 で 10 以上。
  //    同じ・似た色だと、分野の印と読める。灰色の「その他」「予算全体・税」は中立の色で、「そのほか」の支出先にも使う）。
  //    分野の印（ホームの帯・分野の札の点）は分野の色のまま
  for (const scheme of SCHEMES) {
    const where = `色の意味 1440/${scheme}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, locale: 'ja-JP' });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    await openView(page, 'home');
    const home = await paint(page, { seg: '#v-home .hm-seg' });
    check(where, 'ホームの使いみちの帯は、分野の色のまま', home.groups.seg.length >= 2 && home.groups.seg.every(x => home.field.includes(x.fill)), home.groups.seg.map(x => x.fill));
    await openView(page, 'updates');
    // 分野の札は、絞り込みの欄の中（ボタン #upF で開く）
    await upOpen(page);
    const up = await paint(page, { dot: '#v-updates .chips .chip .dot' });
    check(where, '政策の動きの分野の札の点は、分野の色のまま', up.groups.dot.length >= 2 && up.groups.dot.every(x => up.field.includes(x.fill)), up.groups.dot.map(x => x.fill));
    await openView(page, 'find');
    const fd = await paint(page, {
      marks: '#v-find .fd-mk.when, #v-find .fd-mk.later, #v-find .fd-bar i.when, #v-find .fd-bar i.later, #v-find .fd-tally .fd-tb i.when, #v-find .fd-tally .fd-tb i.later',
      stripes: '#v-find .fd-card.when, #v-find .fd-card.later'
    });
    const fdSame = [...fd.groups.marks.filter(x => like(x.nearFill)), ...fd.groups.stripes.filter(x => like(x.nearShadow))];
    check(where, '制度の段階（必要なときに使える・これから対象になる）の印と帯は、分野の色を使わず、似た色にもしない', fd.hued.length >= 2 && fd.groups.marks.length >= 2 && fdSame.length === 0, { n: fd.groups.marks.length + fd.groups.stripes.length, same: outside(fdSame) });
    if (projectId) {
      await openView(page, `project/${projectId}`);
      const pj = await paint(page, {
        payee: '#main .pj-pg-h > .pj-key:not(.none), #main .pj-pg .pj-bar i, #main .pj-fb-s i[style*="--pr"], #main .pj-flow-key .pj-key[style*="--pr"]',
        account: '#main .pj-key[style*="--acct-sp"]'
      });
      const pjSame = [...pj.groups.payee, ...pj.groups.account].filter(x => like(x.nearFill));
      check(where, '支出先の色と特別会計の色は、分野の色を使わず、似た色にもしない（事業の詳細）', pj.hued.length >= 2 && pj.groups.payee.length >= 2 && pjSame.length === 0, { n: pj.groups.payee.length + pj.groups.account.length, same: outside(pjSame) });
      await openView(page, 'projects');
      const pjs = await paint(page, { account: '#main .pj-bar i, #main .pj-key' });
      const pjsSame = pjs.groups.account.filter(x => like(x.nearFill));
      check(where, '一般会計・特別会計の色は、分野の色を使わず、似た色にもしない（事業と支出先）', pjs.hued.length >= 2 && pjs.groups.account.length >= 2 && pjsSame.length === 0, { n: pjs.groups.account.length, same: outside(pjsSame) });
    } else skip(where, '事業の画面の色', '事業と支出先のデータに、事業が無い');
    await context.close();
  }

  // 2. 境界線と印の見やすさ：入力欄・えらぶ札・切りかえの枠は、うしろとの差 3:1 以上。点・帯・柱・図の棒も、うしろとの差 3:1 以上
  //    （色そのもので。押した札の中の分野の点は、まわりの輪で）。明るい配色でも暗い配色でも。
  //    ヘッダーの虫めがねのボタン（.hdr-sx-to）は、ほかのヘッダーのアイコンと同じ枠のないボタンなので、入力欄の枠には数えない。
  //    事業の「使わなかったお金」（斜線の .pj-unspent）は、使ったお金の帯の残りの部分（帯の目盛りの地と同じ。数は、帯の下に字で出る）なので、印に数えない
  const CONTROLS = '#main button.chip, #main a.chip, #main .seg, #main .inp, #main .sel, #main .ta, #main .sx-box, #main .home-sx-box, .hdr-sx:not(.hdr-sx-to), .dock .composer, .dock .sugg button';
  const MARKS =
    '#main .dot, #main .hm-seg, #main .pj-key:not(.none):not(.pj-unlisted):not(.pj-unspent), #main .pj-bar i:not(.pj-unspent), #main .pj-fb-s i:not(.pj-unlisted):not(.pj-unspent), #main .pj-yr-b i:not(.pj-unspent), #main .wd-bar i, #main .sx-bar i, #main .fd-meter i, ' +
    '#main .fd-mk.high, #main .fd-mk.when, #main .fd-mk.later, #main .fd-bar i.high, #main .fd-bar i.when, #main .fd-bar i.later, #main .fd-tally .fd-tb i.high, #main .fd-tally .fd-tb i.when, #main .fd-tally .fd-tb i.later, #main svg rect.bar';
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const scheme of SCHEMES) {
      const where = `境界線と印 ${width}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      for (const route of ['home', 'flow', 'updates', 'watch', 'search/' + encodeURIComponent('子育て'), 'projects', ...(projectId ? [`project/${projectId}`] : []), 'me', 'find']) {
        const at = `${where} #${decodeURIComponent(route)}`;
        await openView(page, route);
        // 政策の動きの札と ことばの欄は、絞り込みの欄の中。開いて測る
        if (route === 'updates') await upOpen(page);
        const m = await paint(page, { controls: CONTROLS, marks: MARKS });
        const weakCtl = m.groups.controls.filter(x => Math.max(x.borderRatio, x.fillRatio) < 3);
        const weakMark = m.groups.marks.filter(x => Math.max(x.fillRatio, x.outlineRatio, x.shadowRatio) < 3);
        check(at, '入力欄・えらぶ札・切りかえの枠は、うしろとの差 3:1 以上', m.groups.controls.length > 0 && weakCtl.length === 0, { n: m.groups.controls.length, weak: [...new Set(weakCtl.map(x => `${x.el} 枠${x.borderRatio} 地${x.fillRatio} on ${x.back}`))].slice(0, 8) });
        // マイページとウォッチ（何も追っていないとき）には、印がない
        check(at, '点・帯・柱・図の棒は、うしろとの差 3:1 以上', (m.groups.marks.length > 0 || ['me', 'watch'].includes(route)) && weakMark.length === 0, { n: m.groups.marks.length, weak: [...new Set(weakMark.map(x => `${x.el} ${x.fill} on ${x.back} ${x.fillRatio}`))].slice(0, 8) });
      }
      // 押した札の中の分野の点（札の地が文字の色になる）：分野を1つずつ押して測る
      await openView(page, 'updates');
      await upOpen(page);
      const themeChips = page.locator('#v-updates .chips[aria-label="分野"] button.chip:has(.dot)');
      const weakPressed = [];
      const nThemes = await themeChips.count();
      for (let i = 0; i < nThemes; i++) {
        await themeChips.nth(i).click();
        await page.waitForSelector(`#v-updates .chips[aria-label="分野"] button.chip:nth-child(${i + 2})[aria-pressed="true"]`);
        const p = await paint(page, { dot: '#v-updates .chips button.chip[aria-pressed="true"] .dot' });
        for (const x of p.groups.dot) if (Math.max(x.fillRatio, x.shadowRatio) < 3) weakPressed.push(`${x.fill} on ${x.back} ${x.fillRatio}`);
      }
      check(`${where} #updates`, '押した分野の札の中の点は、札の地との差 3:1 以上（まわりの輪で）', nThemes >= 2 && weakPressed.length === 0, { n: nThemes, weak: weakPressed });
      await context.close();
    }
  }

  // 3. ハイコントラスト（色を強制する表示）：印（点・帯・柱・チャットの図の棒・段階の印）が消えない。押した札・選んだ切りかえ・いまの画面は、
  //    色のほかに、太い枠か下線でも分かる
  const FORCED_MARKS =
    '#main .dot, #main .hm-seg, #main .pj-key:not(.none):not(.pj-unlisted), #main .pj-bar i, #main .pj-fb-s i:not(.pj-unlisted), #main .pj-yr-b i, #main .wd-bar i, #main .sx-bar i, #main .fd-meter i, ' +
    '#main .fd-mk, #main .fd-bar i, #main .fd-tally .fd-tb i, .dock .hb-b';
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const scheme of SCHEMES) {
      const where = `ハイコントラスト ${width}/${scheme}`;
      console.log(`\n== ${where} ==`);
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, forcedColors: 'active', locale: 'ja-JP' });
      await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      for (const route of ['home', 'updates', 'projects', ...(projectId ? [`project/${projectId}`] : []), 'find']) {
        const at = `${where} #${route}`;
        await openView(page, route);
        // 政策の動きの札（押した「すべて」を含む）は、絞り込みの欄の中。開いて測る
        if (route === 'updates') await upOpen(page);
        if (route === 'home' && width >= STEP.words) {
          // チャットの図（広い幅では「AIに聞く」が開いている）
          await page.click('.dock .sugg button:has-text("国の借金の返済にいくら使っている？")');
          await page.waitForSelector('.dock .msg.ai .fig .hb-b');
        }
        const m = await paint(page, {
          marks: FORCED_MARKS,
          pressed: '#main .chip[aria-pressed="true"], #main .seg button[aria-pressed="true"]',
          current: '.nav a[aria-current="page"], .nav a[aria-current="true"], .tabbar [aria-current="page"], .tabbar [aria-current="true"], .hdr-link[aria-current="page"], .hdr-link[aria-current="true"]'
        });
        const lost = m.groups.marks.filter(x => !(x.fca === 'none' && x.outline >= 1 && x.outlineRatio >= 3));
        check(at, '印は、作った色のまま塗り、まわりを文字の色の線で囲む（消えない）', m.groups.marks.length > 0 && lost.length === 0, { n: m.groups.marks.length, lost: [...new Set(lost.map(x => `${x.el} fca=${x.fca} 線${x.outline}px ${x.outlineRatio} 地${x.fill}`))].slice(0, 8) });
        if (route === 'home' && width >= STEP.words) check(at, 'チャットの図の棒も消えない', m.groups.marks.some(x => x.el.startsWith('span.hb-b')), m.groups.marks.map(x => x.el).filter(x => x.includes('hb-b')).length);
        const plain = m.groups.pressed.filter(x => !(x.border >= 2 || x.underline));
        if (m.groups.pressed.length) check(at, '押した札・選んだ切りかえは、太い枠か下線でも分かる', plain.length === 0, { n: m.groups.pressed.length, plain: plain.map(x => `${x.el} 枠${x.border}px`) });
        // ナビ（広い幅）か下のタブ（狭い幅）にある画面は、そこに印がある。事業と支出先は、ヘッダーのリンクに出ているときだけ
        const inNav = ['home', 'updates', 'find'].includes(route);
        if (inNav || m.groups.current.length) check(at, 'いまの画面（ナビ・下のタブ・ヘッダーのリンク）は、下線でも分かる', m.groups.current.length >= 1 && m.groups.current.every(x => x.underline), m.groups.current.map(x => `${x.el} 下線${x.underline}`));
        // ナビのリンクの下の線（ふだんは透明）は、色を強制する表示でも、いまの画面のリンクにだけ見える（地の色 Canvas と同じなら見えない）
        const navLines = await page.evaluate(() => {
          const probe = document.createElement('i');
          probe.style.color = 'Canvas';
          document.body.appendChild(probe);
          const canvas = getComputedStyle(probe).color;
          probe.remove();
          return [...document.querySelectorAll('.nav a')]
            .filter(a => a.getClientRects().length > 0)
            .map(a => {
              const cs = getComputedStyle(a);
              return { name: a.textContent.trim(), cur: ['page', 'true'].includes(a.getAttribute('aria-current')), line: parseFloat(cs.borderBottomWidth) > 0 && cs.borderBottomColor !== canvas };
            });
        });
        if (navLines.length) check(at, 'ナビの下の線は、いまの画面のリンクにだけ見える', navLines.filter(x => x.line).every(x => x.cur) && (!inNav || navLines.some(x => x.cur && x.line)), navLines.filter(x => x.line).map(x => `${x.name}${x.cur ? '（いま）' : ''}`));
        // その線は、ヘッダーの下の線に重ならない（重なると、ほかのリンクの Canvas の線がヘッダーの線を消し、ナビの下だけ境目が切れる）
        const navOver = await page.evaluate(() => {
          const hdr = document.querySelector('.hdr');
          if (!hdr) return [];
          const ruleTop = hdr.getBoundingClientRect().bottom - parseFloat(getComputedStyle(hdr).borderBottomWidth);
          return [...document.querySelectorAll('.nav a')]
            .filter(a => a.getClientRects().length > 0)
            .map(a => ({ name: a.textContent.trim(), over: +(a.getBoundingClientRect().bottom - ruleTop).toFixed(2) }))
            .filter(x => x.over > 0.01);
        });
        if (navLines.length) check(at, 'ナビのリンクは、ヘッダーの下の線に重ならない（線が途中で切れない）', navOver.length === 0, navOver);
      }
      check(where, 'コンソールにエラーがない（ハイコントラスト）', errors.length === 0, errors.slice(0, 5));
      await context.close();
    }
  }

  // 4. 指で押す範囲（430px 以下）：丸い札（ウォッチに足す札・待ち受けの例・さがすの種類の札も）と切りかえのボタンは、押せる範囲が高さ・幅とも 44px 以上。
  //    広げた範囲は、となりの札・上と下の行の札・ほかの押せるものにかからない。範囲の上の端・下の端を押しても、その札に届く
  const TOUCH = '#main button.chip, #main a.chip, #main .seg button';
  for (const width of [320, 390]) {
    const where = `指で押す範囲 ${width}`;
    console.log(`\n== ${where} ==`);
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ja-JP', hasTouch: true });
    await context.route('**/*', route => (route.request().url().startsWith(BASE) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const route of ['updates', 'watch', 'search', 'search/' + encodeURIComponent('子育て'), 'flow']) {
      const at = `${where} #${decodeURIComponent(route)}`;
      await openView(page, route);
      // 政策の動きの札は、絞り込みの欄の中。開いて測る
      if (route === 'updates') await upOpen(page);
      const h = await page.evaluate(hitAreasOf, TOUCH);
      check(at, '札と切りかえの押せる範囲は高さ・幅とも 44px 以上で、ほかの押せるものにかからない', h.n > 0 && h.bad.length === 0, { n: h.n, minH: h.minH, bad: h.bad.slice(0, 8) });
      if (route === 'watch') {
        // 待ち受けの下書き：条件の札（高さ 28px の .wc）が並ぶ行
        await page.fill('#standInput', '子育て 補助金 東京都');
        await page.press('#standInput', 'Enter');
        await page.waitForSelector('#main .w-draft .chips button.chip.wc');
        const d = await page.evaluate(hitAreasOf, '#main .w-draft .chips button.chip.wc, #main .w-start-g .chips button.chip.wc');
        check(at, '下書きの条件の札・ウォッチに足す札・待ち受けの例も、押せる範囲は高さ・幅とも 44px 以上で、重ならない', d.n >= 3 && d.bad.length === 0, { n: d.n, minH: d.minH, bad: d.bad.slice(0, 8) });
      }
    }
    await context.close();
  }
}

module.exports = { colours };

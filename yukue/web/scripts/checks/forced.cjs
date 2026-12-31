/*
 * 部分「forced」：字と地の濃さ（ふだん・さわったとき・フォーカスしたとき）、字の大きさ、色の意味、えらんだもの・印の見え方、
 * ハイコントラスト（forced-colors）、押せる範囲。どれも、すべての画面（checks/shared/pages.cjs の pagesOf）で、たたんだ中身も開いて見る。
 */
const { STEP } = require('../lib/steps.cjs');
const { SCHEMES, check } = require('../lib/kit.cjs');
const { contrast, over, coloursIn } = require('../lib/pixels.cjs');
const { PRESS, stretch, wordsOf, groundOf, weakWords, weakRings, asIf } = require('../lib/ink.cjs');
const { pagesOf, openAs, toPage, openFolds } = require('./shared/pages.cjs');

/** 同じ形の要素の、同じわけのものは1つに（一覧の行が、みな並ばないように） */
const once = (list, key) => [...new Map(list.map(x => [key(x), x])).values()];

/**
 * runs（窓の大きさ・色など）ごとに、すべての画面をまわって see(page, p, at, run) を呼ぶ。2つずつ並べて開く（待つだけの時間を重ねる）。
 * 1つの画面で止まっても（待っていたものが出ない、など）、失敗に数えて、次の画面へ進む
 */
async function everyPage(R, title, runs, optionsOf, see, fold = true) {
  const queue = runs.flatMap(run => ['used', 'new'].map(who => ({ run, who })));
  await Promise.all(
    [0, 1].map(async () => {
      while (queue.length) {
        const { run, who } = queue.shift();
        const { context, page, errors } = await openAs(R, who, optionsOf(run));
        for (const p of pagesOf(R).filter(x => x.who === who)) {
          const at = `${title} ${run.name} ${p.name}`;
          try {
            await toPage(page, p);
            if (fold) await openFolds(page);
            await see(page, p, at, run);
          } catch (e) {
            check(at, '途中で止まらずに、終わりまで確かめる', false, String((e && e.stack) || e).slice(0, 400));
          }
        }
        check(`${title} ${run.name}${who === 'new' ? '（はじめて）' : ''}`, 'ページとコンソールのエラーがない', errors.length === 0, errors.slice(0, 3));
        await context.close();
      }
    })
  );
}

const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const tones = size => SCHEMES.map(scheme => ({ ...size, scheme, name: `${size.width}/${scheme}` }));
const screen = run => ({ viewport: { width: run.width, height: run.height }, colorScheme: run.scheme, ...(run.touch || run.width < STEP.words ? { hasTouch: true } : {}) });

/* ---------- 字と地の濃さ・字の大きさ・フォーカスの枠 ---------- */

/**
 * 15px より小さくてよい字（docs/design.md の「文字」）：上のメニューの変化の数と、下のメニューの名前。[セレクター, その大きさ, 幅の上限]
 * 押すものの、名前の字は 16px から（中の小さな単位・前年度との差は 15px でよいので、押すものごとに、いちばん大きい字で見る）
 */
const SMALL_OK = [
  { el: /\.nav-n(?:$|[ .>])/, size: 14, under: STEP.tall },
  { el: /nav\.tabbar >/, size: 14, under: STEP.words },
  { el: /nav\.tabbar >/, size: 13, under: STEP.brandName }
];

/** 法案の図の、段の線の上に並べた名前（せまい所に2行で入れる。押すと下に開く文は、17px から）。15px のままでよい */
const DRAWN = /\.f2-(?:two|one|at|up|tcy)/;

function tooSmall(words, width) {
  const top = new Map();
  for (const w of words) if (w.press) top.set(w.press, Math.max(top.get(w.press) || 0, w.size));
  return once(
    words.filter(w => w.size < 14.95 || (w.press && top.get(w.press) < 15.95 && !DRAWN.test(w.el))).filter(w => !SMALL_OK.some(s => s.el.test(w.el) && w.size >= s.size && width < s.under)),
    w => w.el + w.size
  ).map(w => `${w.el} ${w.size}px「${w.t}」`);
}

/** 押せないボタンの形も見る：どの画面にも押せないボタンがいつもあるとは限らないので、形ごとに1つを、押せない形にする */
const SOME_OFF = ['main .btn:not(.btn-ghost)', 'main .btn-ghost', 'main button.chip'];

/**
 * 字は、どの画面のどの字も、うしろの地（帯・池・図の線も）から読める濃さ。押せるものにさわったとき（囲む行も）・フォーカスしたとき・押せないときも。
 * 色の変わりが終わってから測る。フォーカスの枠は、地と 3 倍以上ちがう。字は 15px から（電話で押すものは 16px から）
 */
async function words(R) {
  await everyPage(R, '字の濃さ', [...tones(WIDE), ...tones(PHONE)], screen, async (page, p, at, run) => {
    const back = await stretch(page);
    const all = await wordsOf(page);
    const weak = async (list, ground) => once(weakWords(list || (await wordsOf(page)), ground || (await groundOf(page))), w => w.el + w.color + w.ground);
    const plain = await weak(all);
    check(at, '字は、地から読める濃さ（4.5倍。とても大きい字は3倍）', all.length > 20 && plain.length === 0, { n: all.length, weak: plain.slice(0, 6) });
    const small = tooSmall(all, run.width);
    check(at, '字は 15px より小さくしない。押すものの名前は 16px から', small.length === 0, small.slice(0, 8));
    if (run.width >= STEP.words) {
      // 押せない形
      const off = await page.evaluate(sels => {
        const list = sels.map(s => [...document.querySelectorAll(s)].find(e => e.getClientRects().length && 'disabled' in e && !e.disabled)).filter(Boolean);
        for (const e of list) e.disabled = true;
        window.__off = list;
        return list.length;
      }, SOME_OFF);
      const dim = (await weak()).filter(w => w.off);
      check(at, '押せないボタンのことばも、読める濃さ', dim.length === 0, { n: off, weak: dim.slice(0, 6) });
      await page.evaluate(() => window.__off.forEach(e => (e.disabled = false)));
      const leave = await asIf(page, ['hover']);
      const hot = await weak();
      check(at, '押せるものにさわっているあいだも、字は読める濃さ', hot.length === 0, hot.slice(0, 6));
      await leave();
      // 「本文へ」は、フォーカスしたときだけ左上に重なって出る。みな一度にフォーカスした形では、ほかの字を隠すので、別に見る
      const press = `:is(${PRESS}):not(.skip)`;
      const blur = await asIf(page, ['focus', 'focus-visible'], press);
      const ground = await groundOf(page);
      const lit = await weak(null, ground);
      check(at, 'フォーカスしているあいだも、字は読める濃さ', lit.length === 0, lit.slice(0, 6));
      const rings = await weakRings(page, ground, press);
      await blur();
      // 枠を、囲む箱に付けるもの（さがす欄・「AIに聞く」の欄）：ほんとうにフォーカスして、囲む箱の形が変わるか
      const none = rings.bad.filter(b => b.none);
      const lost = none.length ? await page.evaluate(ringless, { ats: none.map(b => b.at), press }) : [];
      const bad = once([...rings.bad.filter(b => !b.none), ...lost], b => b.name + b.why);
      check(at, 'フォーカスの枠があり、地と 3 倍以上ちがう', rings.n > 5 && bad.length === 0, { n: rings.n, bad: bad.slice(0, 6) });
    }
    await back();
  });
  // 「本文へ」：Tab で最初に出たとき
  for (const scheme of SCHEMES) {
    const { context, page } = await openAs(R, 'new', { viewport: WIDE, colorScheme: scheme });
    await toPage(page, pagesOf(R)[0]);
    await page.keyboard.press('Tab');
    const skip = (await wordsOf(page)).filter(w => w.t === '本文へ');
    const weak = weakWords(skip, await groundOf(page));
    check(`字の濃さ 1440/${scheme}`, 'Tab で出る「本文へ」も、読める濃さ', skip.length === 1 && weak.length === 0, { skip, weak });
    await context.close();
  }
}

/** フォーカスしたとき、自分にも、囲む箱（3つ上まで）にも、枠も線も増えないもの（page.evaluate に渡す。ats は press の中の番号） */
function ringless({ ats, press }) {
  const look = el => {
    const out = [];
    for (let e = el, i = 0; e && i < 4; e = e.parentElement, i++) {
      const cs = getComputedStyle(e);
      out.push(cs.outlineStyle === 'none' ? '' : cs.outlineWidth + cs.outlineColor, cs.boxShadow, cs.borderBottomWidth, cs.borderBottomColor);
      // 箱の上に重ねて描く枠（ホームの聞く欄。::after に付ける）
      const over = getComputedStyle(e, '::after');
      if (over.content !== 'none' && over.outlineStyle !== 'none') out.push(over.outlineWidth + over.outlineColor);
    }
    return out.join('|');
  };
  const bad = [];
  for (const el of ats.map(i => document.querySelectorAll(press)[i])) {
    document.activeElement.blur();
    const before = look(el);
    el.focus();
    if (look(el) === before) bad.push({ name: `${el.tagName.toLowerCase()}.${el.className}`, why: 'フォーカスしても、形が変わらない' });
  }
  document.activeElement.blur();
  return bad;
}

/* ---------- 色の意味 ---------- */

/** 測る線の、空いている分の色・行の区切りの色（docs/design.md の「色」）。字でも印でもないので、うすくてよい */
const QUIET = ['--track', '--rule', '--rule-2', '--rule-3', '--hover', '--ground', '--deep', '--field', '--veil'];
/**
 * 線の束のいちばんうすい色。束は、濃さではなく、太さ（線の数）と場所と、そばの名前・金額で分かる（字は words が、線と数の合いは flow が見る）ので、
 * 束のうすい線の1本ずつは、3倍でなくてよい（お金の流れの関連する動きの束は、CSS の線で描いている：.mn-col）。池へ落ちる流れと池のふちの波（.fl-pour・.fl-edge）、帯の下の線（.k-rim）は、飾り
 */
const PALE = ['--k4', '--k5', '--r4', '--r5'];

/**
 * 字でない印と、朱の字・印を集める（page.evaluate に渡す）。
 *   marks：線・棒・点・ふち（色、場所、線の図か）。red：朱のもの（まわりのことばと、えらんだもの（is-on）の中か）
 */
function paintsOf({ quiet, pale }) {
  const parse = c => {
    const m = /(rgba?|color)\((?:srgb )?([^)]+)\)/.exec(c || '');
    const p = m ? m[2].split(/[\s,/]+/).filter(Boolean).map(Number) : [0, 0, 0, 0];
    const k = m && m[1] === 'color' ? 255 : 1;
    return [p[0] * k, p[1] * k, p[2] * k, p[3] === undefined ? 1 : p[3]];
  };
  const probe = document.createElement('i');
  document.body.append(probe);
  const valueOf = v => {
    probe.style.color = `var(${v})`;
    return parse(getComputedStyle(probe).color).slice(0, 3).join();
  };
  const [Q, P] = [new Set(quiet.map(valueOf)), new Set(pale.map(valueOf))];
  probe.remove();
  const isRed = c => c[3] > 0.05 && c[0] - c[2] > 70 && c[0] - c[1] > 40;
  const kind = el => `${el.tagName.toLowerCase()}${String(el.getAttribute('class') || '').split(/\s+/).filter(Boolean).map(c => '.' + c).join('')}`;
  const shown = el => el.checkVisibility() && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('.sr') && !clipped(el);
  // 読み上げのためだけに、1px に切ってあるもの
  const clipped = el => {
    for (let e = el; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).clipPath.startsWith('inset(50%')) return true;
    return false;
  };
  // その要素の、うしろの地：塗ってある、いちばん近い入れ物の色
  const under = el => {
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (!(e instanceof SVGElement) && c[3] > 0.95) return c.slice(0, 3);
    }
    return parse(getComputedStyle(document.body).backgroundColor).slice(0, 3);
  };
  // 狭い画面で全面に開いた「AIに聞く」や、下のメニューの下になって、見えていないものは見ない（それより下の層のもの：「AIに聞く」のうしろの幕は、かくさない）
  const lids = [...document.querySelectorAll('.dock,.scrim,.tabbar,.keep-float')].filter(e => e.getClientRects().length && getComputedStyle(e).position === 'fixed');
  const layer = e => Number(getComputedStyle(e).zIndex) || 0;
  const covered = (el, r) => lids.some(e => !e.contains(el) && layer(e) > Math.max(-1, ...lids.filter(x => x.contains(el)).map(layer)) && ((o => r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top)(e.getBoundingClientRect())));
  const marks = [];
  window.__marks = [];
  window.__covered = covered;
  const red = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!shown(el)) continue;
    const svg = el instanceof SVGElement;
    if (svg && !['path', 'circle', 'rect', 'line', 'ellipse', 'polyline', 'polygon', 'text'].includes(el.tagName)) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    const r = el.getBoundingClientRect();
    const box = [r.left + scrollX, r.top + scrollY, r.right + scrollX, r.bottom + scrollY];
    if (covered(el, r)) continue;
    for (const ps of svg ? [null] : [null, '::before', '::after']) {
      const cs = getComputedStyle(el, ps);
      if (ps && (cs.content === 'none' || cs.content === 'normal' || cs.display === 'none')) continue;
      const lone = !ps && !el.textContent.trim() && !el.querySelector('svg,img,input');
      const w = side => parseFloat(cs[`border${side}Width`]) || 0;
      const boxed = w('Top') && w('Left') && w('Bottom') && w('Right');
      const use = svg
        ? { fill: cs.fill === 'none' ? '' : cs.fill, stroke: cs.stroke === 'none' ? '' : cs.stroke }
        : { 字: own || (ps && !/^"[\s\u200b]*"$/.test(cs.content) && cs.content.startsWith('"')) ? cs.color : '', 地: cs.backgroundColor, 上の線: w('Top') ? cs.borderTopColor : '', 下の線: w('Bottom') ? cs.borderBottomColor : '', 左の線: w('Left') ? cs.borderLeftColor : '' };
      for (const [part, value] of Object.entries(use)) {
        const c = parse(value);
        if (!value || c[3] <= 0.05) continue;
        if (isRed(c)) {
          // まわりのことば：その行・節目・列（is-soon などの付いた、いちばん近いまとまり）。図の線は、図の要素の印
          const near = el.closest('li,p,h3,h4,button,a,figure,section') || el;
          red.push({ el: `${el.parentElement ? kind(el.parentElement) + ' > ' : ''}${kind(el)}${ps || ''} ${part}`, near: near.textContent.replace(/[\s\u200b]+/g, '').slice(0, 120), row: (el.closest('li.k-row,li.fl-pond-row,.f2-col') || near).textContent.replace(/[\s\u200b]+/g, '').slice(0, 200), on: !!el.closest('.is-on,[aria-pressed="true"],[aria-current],.f2-story,.fl-yo'), svg, brand: !!el.closest('.brand,.brand-mark'), bad: !!el.closest('.state,.file-note,.keep,.keep-float,.keep-stale,.nh-line,[role="alert"]') });
        }
        const key = c.slice(0, 3).join();
        const isMark = svg || part === '地' ? svg || lone || (ps && /^""$/.test(cs.content)) : (lone || ps || boxed) && part !== '字';
        if (!isMark || part === '字' || Q.has(key) || ((svg || el.closest('.mn-col')) && P.has(key)) || el.closest('.k-rim,.brand,.fl-pour,.fl-edge')) continue;
        window.__marks.push(el);
        marks.push({ el: `${el.parentElement ? kind(el.parentElement) + ' > ' : ''}${kind(el)}${ps || ''} ${part}`, color: [c[0], c[1], c[2], c[3] * parseFloat(cs.opacity) * (svg ? parseFloat(part === 'fill' ? cs.fillOpacity : cs.strokeOpacity) : 1)], box, svg, ps: !!ps, ground: svg ? under(el) : null });
      }
    }
  }
  return { marks, red };
}

/** 朱でよいわけ。もうすぐ：14日以内の「あとN日」・きょう・あした。いま動いた：新しい・前回から・動きました（そう言うことばだけ。同じ行の数や段階のことばは、墨のまま）。えらんだ流れ：ホームとお金の流れの、えらんだ使いみち・法案と、その中身（.f2-story）・その分（.fl-yo） */
function whyRed(x, view) {
  const text = x.row + ' ' + x.near;
  const left = [...text.matchAll(/あと(\d+)日/g)].map(m => Number(m[1]));
  if (x.brand) return '名前の印';
  if (/きょう|あした/.test(text) || left.some(n => n <= 14)) return 'もうすぐ';
  if (/前回から|動きました|新/.test(x.near)) return 'いま動いた';
  if ((view === 'home' || view === 'flow') && (x.on || x.svg)) return 'えらんだ流れ';
  return null;
}

/**
 * えらんであるもの（aria-pressed・aria-current・aria-selected）が、となりのえらんでいないものと、色のほかでもちがうか（太さ・下線・線・字）。
 * page.evaluate に渡す。返すのは、色だけがちがうもの・何もちがわないもの
 */
function onlyColour(forced) {
  const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const ON = '[aria-pressed="true"],[aria-selected="true"],[aria-current]:not([aria-current="false"])';
  const parts = el => [el, ...el.querySelectorAll('*')].filter(e => !e.closest('.sr') && !(e instanceof SVGElement));
  const look = el =>
    parts(el).map(e => {
      const cs = getComputedStyle(e);
      const line = cs.textDecorationLine.includes('underline') ? cs.textDecorationThickness : '0';
      const inset = forced ? '' : cs.boxShadow === 'none' ? '' : 'inset';
      return [cs.fontWeight, line, cs.borderTopWidth, cs.borderBottomWidth, inset].join('/');
    });
  const bad = [];
  let n = 0;
  for (const el of document.querySelectorAll(ON)) {
    if (!shown(el)) continue;
    n++;
    // 「ウォッチ中」のように、ことばで言うもの
    if (el.matches('.tog') && /中$/.test(el.textContent.trim())) continue;
    const name = `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') || '')} ${el.textContent.trim().slice(0, 14)}`;
    const mine = look(el);
    // くらべる相手：同じ並びの、えらんでいないもの。無ければ（1つだけの付ける・外す）、「中」「確かめた」の字で分かる
    let group = el.parentElement;
    let other = null;
    for (let i = 0; i < 3 && group && !other; i++, group = group.parentElement) other = [...group.querySelectorAll(el.tagName)].find(e => e !== el && !e.contains(el) && !el.contains(e) && !e.matches(ON) && e.className === el.className && shown(e));
    if (!other) {
      const heavy = mine.some(m => /^(?:700|[4-9]00)\//.test(m)) || mine.some(m => !/\/0\/0px\/0px\/$/.test(m));
      if (!heavy) bad.push(`${name}（形が、ふつうの字のまま）`);
      continue;
    }
    if (look(other)[0] === mine[0] && JSON.stringify(look(other).slice(0, 6)) === JSON.stringify(mine.slice(0, 6)) && mine.length === look(other).length) bad.push(`${name}（となりと、色だけがちがう）`);
  }
  return { n, bad: [...new Set(bad)] };
}

/** その印のすぐ外の色（いちばん多いもの）。字を透明にした絵から */
function aroundOf(img, [l, t, r, b]) {
  const o = 3;
  const seen = new Map();
  for (const s of [[l, t - o, r, t - 1], [l, b + 1, r, b + o], [l - o, t, l - 1, b], [r + 1, t, r + o, b]]) for (const [c, n] of coloursIn(img, s)) seen.set(c.join(), (seen.get(c.join()) || 0) + n);
  const top = [...seen].sort((a, b) => b[1] - a[1])[0];
  return top ? top[0].split(',').map(Number) : null;
}

/** 朱は、もうすぐ・いま動いた・えらんだ流れにだけ。えらんだものは、色のほかでも分かる。意味のある線と印・欄と札のふちは、地と 3 倍以上ちがう */
async function colours(R) {
  let n = 0;
  await everyPage(R, '色の意味', [...tones(WIDE), ...tones(PHONE)], screen, async (page, p, at) => {
    const back = await stretch(page);
    const got = await page.evaluate(paintsOf, { quiet: QUIET, pale: PALE });
    const wrong = got.red.filter(x => x.bad || !whyRed(x, p.view));
    check(at, '朱は、もうすぐ・いま動いた・えらんだ流れにだけ使う', wrong.length === 0, once(wrong, x => x.el).slice(0, 5).map(x => `${x.el}「${x.near.slice(0, 40)}」`));
    const chosen = await page.evaluate(onlyColour, false);
    check(at, 'えらんであるものは、色のほかに、太さか線でも分かる', chosen.n > 0 && chosen.bad.length === 0, chosen);
    n += got.marks.length;
    const img = await groundOf(page);
    const weak = [];
    for (const m of got.marks) {
      const [l, t, r, b] = m.box;
      if (b > img.h - 4 || r - l < 1 || b - t < 1) continue;
      // 図の線は、束のとなりの線とではなく、うしろの地とくらべる。ほかは、すぐ外の色と
      const ground = m.ground || aroundOf(img, m.box);
      if (!ground) continue;
      const ratio = contrast(over(m.color, ground), ground);
      if (ratio > 1.02 && ratio < 3) weak.push({ el: m.el, color: over(m.color, ground).join(), ground: ground.join(), ratio: Math.round(ratio * 100) / 100 });
    }
    check(at, '意味のある線・印と、欄・札のふちは、地と 3 倍以上ちがう', weak.length === 0, { n: got.marks.length, weak: once(weak, w => w.el).slice(0, 8) });
    await back();
  });
  check('色の意味', '線・印を、ほんとうに集めて測っている', n > 1000, { n });
}

/** 読めない・保存できないことは、朱で言わない（太い藍のことばで言う） */
async function notRed(R) {
  const where = '色の意味 読めない・保存できないとき';
  for (const scheme of SCHEMES) {
    const FAIL = /\/data\/(?!budget\/|updates\/latest\.json|programs\/curated\.json)/;
    const { context, page } = await openAs(R, 'used', { viewport: WIDE, colorScheme: scheme }, async r => (FAIL.test(r.request().url()) ? (await r.fulfill({ status: 503, body: 'busy' }), true) : false));
    // 保存がいっぱい：書きこむと失敗する
    await context.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('いっぱい', 'QuotaExceededError');
      };
    });
    const seen = [];
    const said = new Set();
    for (const p of pagesOf(R).filter(x => x.who === 'used' && !x.ask)) {
      await toPage(page, { ...p, ready: undefined });
      if (p.view === 'watch') {
        await page.locator('#w-follow button.chip').first().click();
        await page.waitForSelector('.keep');
      }
      const got = await page.evaluate(paintsOf, { quiet: QUIET, pale: PALE });
      seen.push(...got.red.filter(x => x.bad).map(x => `${p.name}：${x.el}`));
      for (const t of await page.locator('.file-note[data-state="failed"], .state.lf, .keep').allInnerTexts()) said.add(t.slice(0, 20));
    }
    check(`${where}/${scheme}`, '読み込めなかったこと・保存できていないことは、朱で言わない', said.size > 2 && seen.length === 0, { said: said.size, seen: seen.slice(0, 5) });
    await context.close();
  }
}

/* ---------- ハイコントラスト（色を強制する表示） ---------- */

/** いまの Canvas の色と、図の線・塗りの色（page.evaluate に渡す） */
function forcedMarks() {
  const parse = c => ((/(?:rgba?|color)\((?:srgb )?([^)]+)\)/.exec(c || '') || [])[1] || '0 0 0 0').split(/[\s,/]+/).filter(Boolean).map(Number);
  const probe = document.createElement('i');
  document.body.append(probe);
  probe.style.color = 'Canvas';
  const canvas = parse(getComputedStyle(probe).color).slice(0, 3);
  probe.remove();
  const kind = el => `${el.tagName.toLowerCase()}${String(el.getAttribute('class') || '').split(/\s+/).filter(Boolean).map(c => '.' + c).join('')}`;
  const lines = [];
  for (const el of document.querySelectorAll('svg :is(path,circle,rect,line,ellipse,polyline,polygon)')) {
    const svg = el.ownerSVGElement;
    if (!el.getClientRects().length || el.closest('.k-rim,defs,clipPath') || getComputedStyle(el).visibility === 'hidden') continue;
    const cs = getComputedStyle(el);
    if (cs.stroke !== 'none') lines.push({ el: `${kind(svg)} ${kind(el)} stroke`, color: parse(cs.stroke).slice(0, 3) });
  }
  return { canvas, lines };
}

/**
 * 塗りだけで描いたもの（棒・点・印）が、色を強制する表示でも見えるか。ふつうの表示で印だったもの（paintsOf の marks）の番号を控えておき、
 * 同じ要素が、色を強制した絵の中で、1色のまま（何も描かれていない）になっていないかを見る
 */
function lostMarks(normal, img) {
  const bad = [];
  for (const m of normal) {
    if (m.svg) continue;
    const [l, t, r, b] = m.box;
    if (b > img.h - 4 || r > img.w || l < 0 || r - l < 1 || b - t < 1) continue;
    const cols = coloursIn(img, [l - 2, t - 2, r + 2, b + 2]);
    if (cols.length < 2) bad.push(m.el);
  }
  return [...new Set(bad)];
}

/**
 * 字の下の地が、ほかの字をかくしている所（page.evaluate に渡す）。この表示では、ブラウザーが、段落ごと・行ごとに、字の下へ地の色を塗ってから
 * 字を描く。大きな数字のある行は地も高いので、あとから描く段落の地が、先に描いた上の行の字にかぶさる（forced-color-adjust:none の字には塗らない）。
 * 地が、字の芯（字の大きさの 84%。数字と英字だけなら 70%）にかかっている所を返す
 */
function plates() {
  const clip = new Map();
  /** その要素の字が、見える範囲（はみ出しをかくす親の中） */
  const seen = el => {
    if (!el || el === document.body) return [-Infinity, -Infinity, Infinity, Infinity];
    if (!clip.has(el)) {
      const up = seen(el.parentElement), cs = getComputedStyle(el), r = el.getBoundingClientRect();
      const cut = cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || cs.clipPath !== 'none';
      clip.set(el, cut ? [Math.max(up[0], r.left), Math.max(up[1], r.top), Math.min(up[2], r.right), Math.min(up[3], r.bottom)] : up);
    }
    return clip.get(el);
  };
  const flows = new Map();
  const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!n.data.trim() || el.closest('.sr,svg') || !el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true })) continue;
    let flow = el;
    while (getComputedStyle(flow).display === 'inline') flow = flow.parentElement;
    const cs = getComputedStyle(el), size = parseFloat(cs.fontSize), plate = cs.forcedColorAdjust === 'auto', [l, t, r, b] = seen(el);
    const range = document.createRange();
    range.selectNodeContents(n);
    const runs = [...range.getClientRects()].filter(q => q.width > 1 && q.height > 1 && (q.left + q.right) / 2 > l && (q.left + q.right) / 2 < r && (q.top + q.bottom) / 2 > t && (q.top + q.bottom) / 2 < b);
    if (!runs.length) continue;
    if (!flows.has(flow)) flows.set(flow, { runs: [], lines: [] });
    const f = flows.get(flow);
    for (const q of runs) {
      f.runs.push({ box: q, half: size * (/^[\x20-\x7e]+$/.test(n.data.trim()) ? 0.35 : 0.42), text: n.data.trim().slice(0, 12) });
      if (!plate) continue;
      const line = f.lines.find(x => Math.min(x.b, q.bottom) - Math.max(x.t, q.top) > Math.min(x.b - x.t, q.height) / 2);
      if (line) Object.assign(line, { l: Math.min(line.l, q.left), r: Math.max(line.r, q.right), t: Math.min(line.t, q.top), b: Math.max(line.b, q.bottom) });
      else f.lines.push({ l: q.left, r: q.right, t: q.top, b: q.bottom, text: n.data.trim().slice(0, 12) });
    }
  }
  const list = [...flows.values()], bad = [];
  list.forEach((f, i) => {
    for (const line of f.lines) for (let j = 0; j < i; j++) for (const { box, half, text } of list[j].runs) {
      if (box.top > line.b || box.bottom < line.t) continue;
      const mid = (box.top + box.bottom) / 2;
      if (Math.min(line.r, box.right) - Math.max(line.l, box.left) > 2 && Math.min(line.b, mid + half) - Math.max(line.t, mid - half) > 1.5) bad.push(`「${line.text}」の行が「${text}」に`);
    }
  });
  return { n: list.length, bad: [...new Set(bad)] };
}

/** 色を強制する表示（Windows のコントラストテーマなど）で、印・線・えらんだ形・フォーカスの枠が、どの画面でも消えない */
async function forced(R) {
  let n = 0;
  await everyPage(R, 'ハイコントラスト', [...tones(WIDE), ...tones(PHONE)], screen, async (page, p, at) => {
    const back = await stretch(page);
    const { marks } = await page.evaluate(paintsOf, { quiet: QUIET.filter(q => q !== '--field'), pale: [] });
    n += marks.length;
    await page.emulateMedia({ forcedColors: 'active' });
    try {
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      // ふちが付いて行が増えることがあるので、窓の高さも、もう一度合わせる
      await stretch(page);
      const img = await groundOf(page);
      // 枠が太くなって、場所が少し動くことがあるので、場所はこの表示で測りなおす
      const boxes = await page.evaluate(() => window.__marks.map(e => (r => (window.__covered(e, r) ? null : [r.left + scrollX, r.top + scrollY, r.right + scrollX, r.bottom + scrollY]))(e.getBoundingClientRect())));
      const lost = lostMarks(marks.map((m, i) => ({ ...m, box: boxes[i] })).filter(m => m.box), img);
      check(at, '印・棒・線・札のふちは消えない（塗りだけで描いたものも）', lost.length === 0, { n: marks.length, lost: lost.slice(0, 8) });
      const { canvas, lines } = await page.evaluate(forcedMarks);
      const faint = once(lines.filter(x => contrast(x.color, canvas) < 3), x => x.el);
      check(at, '図の線と印は、地（Canvas）と 3 倍以上ちがう', lines.length > 3 && faint.length === 0, { n: lines.length, faint: faint.slice(0, 6).map(x => `${x.el} ${x.color.join()} on ${canvas.join()}`) });
      const chosen = await page.evaluate(onlyColour, true);
      check(at, 'えらんであるもの・いまの画面は、太い枠か下線か太さでも分かる', chosen.n > 0 && chosen.bad.length === 0, chosen);
      const under = await page.evaluate(plates);
      check(at, '字の下にブラウザーが塗る地が、ほかの字をかくさない（大きな数字の行と、その上の行）', under.n > 10 && under.bad.length === 0, { n: under.n, bad: under.bad.slice(0, 6) });
      const all = await wordsOf(page);
      // この表示では、字も地も、ブラウザーが決めた色になる（字を透明にもできない）。字の1行の四角の、いちばん多い色が地
      const weak = once(all.filter(w => w.box[3] < img.h && w.box[2] <= img.w).map(w => ({ ...w, ground: (coloursIn(img, w.box)[0] || [[]])[0] })).filter(w => w.ground.length && contrast(w.color, w.ground) < 4.5), w => w.el).map(w => `${w.el}「${w.t}」${w.color.join()} on ${w.ground.join()}`);
      check(at, '字は、地から読める濃さ', all.length > 20 && weak.length === 0, weak.slice(0, 6));
      const press = `:is(${PRESS}):not(.skip)`;
      const blur = await asIf(page, ['focus', 'focus-visible'], press);
      const rings = await weakRings(page, img, press);
      await blur();
      const none = rings.bad.filter(b => b.none);
      const plain = none.length ? await page.evaluate(ringless, { ats: none.map(b => b.at), press }) : [];
      check(at, 'フォーカスの枠は消えない', rings.n > 5 && plain.length === 0 && rings.bad.every(b => b.none), { n: rings.n, plain: plain.slice(0, 5), weak: rings.bad.filter(b => !b.none).slice(0, 5) });
      // いまの画面の下線は、いまの画面のことばにだけ。メニューのことばは、上の帯の下の線に重ならない
      const nav = await page.evaluate(() => {
        const floor = document.querySelector('.hdr').getBoundingClientRect().bottom;
        return [...document.querySelectorAll('.nav a, .hdr-link, .tabbar :is(a,button)')].filter(a => a.getClientRects().length && a.textContent.trim()).map(a => ({ name: a.textContent.trim(), cur: a.matches('[aria-current]:not([aria-current="false"])'), line: getComputedStyle(a).textDecorationLine.includes('underline'), over: !!a.closest('.hdr') && a.getBoundingClientRect().bottom > floor + 0.01 }));
      });
      check(at, 'メニューの下線は、いまの画面のことばにだけ付き、上の帯の下の線に重ならない', nav.length > 2 && nav.every(x => x.line === x.cur && !x.over), nav.filter(x => x.line !== x.cur || x.over));
    } finally {
      await page.emulateMedia({ forcedColors: null });
      await back();
    }
  });
  check('ハイコントラスト', '線・印を、ほんとうに集めて測っている', n > 1000, { n });
}

/* ---------- 押せる範囲 ---------- */

/**
 * 押せる大きさ（page.evaluate に渡す）：押せるものを1つずつ画面のまん中に出し、まん中から上下左右へ、そのものに届くところまでを測る
 * （::after で広げた範囲も、切られた所・ほかのものがかぶさる所も、押したとおりに出る）。need より低い・狭いものを返す。
 * 文の中のリンクは数えない。表の中の出典の番号（.mn-refs）は、幅 24px でよい
 */
function pressSizes({ PRESS, need }) {
  const shown = el => el.checkVisibility() && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.disabled && !el.closest('[inert],[aria-hidden="true"]') && !el.matches('.skip') && !(el.matches('input') && el.closest('label')) && !(el.matches('a,button') && el.closest('.sr'));
  // 文の中：折り返せる形（inline）で、同じ段落に、リンクの外の字がある
  const inWords = el => {
    if (!/^inline$/.test(getComputedStyle(el).display)) return false;
    let box = el.parentElement;
    while (box && /^inline/.test(getComputedStyle(box).display)) box = box.parentElement;
    const rest = box.cloneNode(true);
    for (const x of rest.querySelectorAll('a,button,.sr')) x.remove();
    return rest.textContent.replace(/[\s\u200b、。・（）]/g, '').length > 1;
  };
  const own = (el, x, y) => {
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === el || el.contains(hit) || (el.matches('label') && hit.closest('label') === el));
  };
  const bad = [];
  let n = 0;
  for (const el of document.querySelectorAll(PRESS)) {
    if (!shown(el) || inWords(el)) continue;
    n++;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    // 行をまたぐリンクは、いちばん広い行で
    const r = [...el.getClientRects()].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const [cx, cy] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    const name = `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') || '')}「${(el.getAttribute('aria-label') || el.textContent).trim().replace(/\s+/g, ' ').slice(0, 14)}」`;
    if (!own(el, cx, cy)) {
      bad.push(`${name} まん中を押しても届かない`);
      continue;
    }
    // 0.5px きざみで need まで
    const stop = [];
    const reach = (dx, dy) => {
      let k = 0;
      while (k < need && own(el, cx + dx * (k + 0.5), cy + dy * (k + 0.5))) k += 0.5;
      const hit = document.elementFromPoint(cx + dx * (k + 0.5), cy + dy * (k + 0.5));
      if (k < need && hit && !hit.contains(el)) stop.push(`${hit.tagName.toLowerCase()}.${hit.getAttribute('class') || ''}`);
      return k;
    };
    // 2行に分かれた名前は、どちらの行を押しても届く
    const lines = [...el.getClientRects()].filter(x => x.width > 1).reduce((s, x) => s + x.height, 0);
    const h = Math.max(reach(0, -1) + reach(0, 1), el.getClientRects().length > 1 ? lines : 0);
    const w = reach(-1, 0) + reach(1, 0);
    const wide = el.closest('.mn-refs') ? 24 : need;
    if (h < need - 0.6) bad.push(`${name} 高さ ${h}px（${stop.join('・')}）`);
    if (w < wide - 0.6) bad.push(`${name} 幅 ${w}px（${stop.join('・')}）`);
  }
  return { n, bad: [...new Set(bad)] };
}

/**
 * 押せる形（ボタン・下線の字・札）に見えるのに、それ自身は押せるものでない字で、まん中を押しても何も動かないもの。page.evaluate に渡す。
 * 行の全体が押せる形（.is-go）の「ウォッチする」のように、飾りの字が、下に広げたボタンの上に重なると、押しても何も起きない
 */
function deadWords(PRESS) {
  const bad = [];
  let n = 0;
  for (const el of document.querySelectorAll('main :is(.tog,.btn,.lnk,.chip,.srcl,.is-go .k-act>*,.is-go .ic)')) {
    if (el.closest(PRESS) || el.querySelector(PRESS) || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    n++;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    // 狭い画面で全面に開いた「AIに聞く」の下
    if (hit && hit.closest('.dock')) continue;
    if (!hit || !hit.closest(PRESS)) bad.push(`${el.tagName.toLowerCase()}.${el.getAttribute('class') || ''}「${el.textContent.trim().slice(0, 14)}」の上に ${hit ? `${hit.tagName.toLowerCase()}.${hit.getAttribute('class') || ''}` : '何も無い'}`);
  }
  return { n, bad: [...new Set(bad)] };
}

/** 見えなくなった字：はみ出しをかくす箱の、右か左の端で切れている字。題を2行までにする箱（「…」が付く）は、下で切るので当たらない。page.evaluate に渡す */
function cutWords() {
  const bad = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n = 0;
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const el = t.parentElement;
    if (!t.nodeValue.trim() || el.closest('.sr,svg,option,script') || !el.checkVisibility({ visibilityProperty: true })) continue;
    n++;
    const range = document.createRange();
    range.selectNodeContents(t);
    for (let box = el; box && box !== document.body; box = box.parentElement) {
      const cs = getComputedStyle(box);
      if (cs.clipPath !== 'none') break;
      if (!/hidden|clip/.test(cs.overflowX) || cs.textOverflow === 'ellipsis') continue;
      const b = box.getBoundingClientRect();
      const out = Math.max(0, ...[...range.getClientRects()].filter(r => r.width && r.top < b.bottom && r.bottom > b.top).map(r => Math.max(r.right - b.right, b.left - r.left)));
      if (out > 2) bad.push(`${box.tagName.toLowerCase()}.${String(box.className)}「${t.nodeValue.trim().slice(0, 20)}」${Math.round(out)}px`);
    }
  }
  return { n, bad: [...new Set(bad)] };
}

/** 押せるものは、電話の幅では 44px 四方から。マウスで使う広い画面でも 24px 四方から（docs/design.md） */
async function press(R) {
  const phones = [{ width: 320, height: 700 }, PHONE].map(s => ({ ...s, touch: true, scheme: 'light', name: `${s.width}px`, need: 44 }));
  const see = async (page, p, at, run) => {
    const cut = await page.evaluate(cutWords);
    check(at, '字が、箱の端で切れて見えなくならない', cut.n > 20 && cut.bad.length === 0, cut.bad.slice(0, 8));
    const got = await page.evaluate(pressSizes, { PRESS, need: run.need });
    check(at, `押せるものは、押せる範囲が高さ・幅とも ${run.need}px 以上で、ほかのものがかぶさらない`, got.n > 5 && got.bad.length === 0, { n: got.n, bad: got.bad.length, first: got.bad.slice(0, 10) });
    const dead = await page.evaluate(deadWords, PRESS);
    if (/ウォッチ（はじめて）/.test(at)) check(at, '見るものがある：行の全体が押せる形の「ウォッチする」', dead.n > 0, dead);
    check(at, '押せる形に見える字は、まん中を押すと、押せるものに届く', dead.bad.length === 0, dead.bad.slice(0, 8));
  };
  await everyPage(R, '押せる範囲', [...phones, { ...WIDE, scheme: 'light', name: '1440px', need: 24 }], screen, see);
  // 待ち受けの下書き（ことばを入れると出る、条件の札）も
  for (const run of phones) {
    const { context, page } = await openAs(R, 'new', screen(run));
    await toPage(page, pagesOf(R).find(p => p.view === 'watch'));
    await page.fill('#standInput', '子育て 補助金 東京都');
    await page.press('#standInput', 'Enter');
    await page.waitForSelector('#main .w-draft .chips button');
    await see(page, null, `押せる範囲 ${run.name} 待ち受けの下書き`, run);
    await context.close();
  }
}

module.exports = { words, colours, notRed, forced, press };

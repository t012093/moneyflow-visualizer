/*
 * 読み上げの名前：ボタンからボタンへ移って聞く人・声で押す人が、ボタンどうし（押すと開く <summary> も）を聞き分けられるか。
 * across.names が、どの画面でも使う。ほかの部分からも、開いた画面に sameNames を使える
 */
const { check } = require('../../lib/kit.cjs');

/**
 * 同じ名前でもよいボタン：どれを押しても同じことをするもの。
 * 上のメニューと本文の「AIに聞く」、帯と一覧から同じ申請へ行く「準備を続ける：…」、設定の欄の上と下の「設定をとじる」、画面の中で何度も出ることばの説明（.pj-term）
 */
const SAME_DEED = /^(?:AIに聞く|設定をとじる|準備を続ける：.+)$/;

/** 押すもの：ボタンと、たたんだ中身を開く <summary>（Chromium では DisclosureTriangle） */
const PRESSED = new Set(['button', 'DisclosureTriangle']);

/**
 * いまの画面の読み上げの木（Chromium）に、まとまりの名前も、名前も、説明も同じボタンが2つ以上ないか。見えていないもの（折りたたまれた中身・ほかの幅だけの絵）は木に無い。
 * where は確かめの場所、hash は画面の番地（label のことば）
 */
async function sameNames(page, where, hash) {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const groups = new Map();
  const flat = v => ((v && v.value) || '').replace(/\s+/g, '');
  // えらぶ札は、まとまり（role=group）の名前もいっしょに読まれる：「立場、個人」と「だれのための制度か、個人」は、聞き分けられる
  const byId = new Map(nodes.map(x => [x.nodeId, x]));
  const groupOf = x => {
    for (let p = byId.get(x.parentId); p; p = byId.get(p.parentId)) if (!p.ignored && p.role && p.role.value === 'group' && flat(p.name)) return `${flat(p.name)}、`;
    return '';
  };
  const buttons = nodes.filter(x => !x.ignored && x.role && PRESSED.has(x.role.value) && !SAME_DEED.test(flat(x.name)));
  for (const x of buttons) {
    const key = `${groupOf(x)}${flat(x.name)}｜${flat(x.description)}`;
    groups.set(key, [...(groups.get(key) || []), x.backendDOMNodeId]);
  }
  const twice = [];
  for (const [key, ids] of groups) {
    if (ids.length < 2) continue;
    // ことばの説明（.pj-term）は、同じことばなら、どこで開いても同じ説明
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: ids[0] });
    const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function(){return !!this.closest(".pj-term")}' });
    if (!result.value) twice.push(`${ids.length}つ：「${key.replace(/｜$/, '')}」`);
  }
  await cdp.detach();
  check(where, `読み上げの名前（Chromium）：#${hash} に、行き先のちがう同じ名前のボタンがない`, twice.length === 0, { buttons: buttons.length, twice });
}

module.exports = { sameNames };

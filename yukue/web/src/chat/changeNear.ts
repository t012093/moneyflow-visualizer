/**
 * ほかの規則では答えられなかった質問（「国旗を燃やすと罪になる？」「遺言はハンコなしでいい？」）に、いちばん近い「変わること」
 * （data/updates/curated.json の changes。「政策の動き」のページの行）。
 *
 * 呼び方（aka）のことばが、ぜんぶ質問にある（chat/changeSaid.ts）とは限らないので、質問の中身のことばが、行の名前・呼び方・説明のどこに出てくるかで、くらべる：
 *   ・名前と呼び方にあることばは、説明にだけあることばより重く。多くの行に出てくることば（「会社」「個人」）は軽く
 *   ・質問の中身のことばのうち、行に書いてあるものの割合（covered）も見る。「詐欺の件数は？」の「件数」が行に無ければ、その行は答えではない
 * 答えになるとは限らないので、使う側（chat/local.ts の nearList）は「「国旗」のことは、次の動きの説明にあります」とだけ言う
 */
import type { Change, UpdateItem } from '../types.ts';
import { changeTexts, normalizeText } from '../lib/updates.ts';
import { askingOnly, isBudgetTotal, partsOf, type ChangeRef } from './changeSaid.ts';

export interface NearChange extends ChangeRef {
  score: number;
  /** 名前か呼び方にあった、質問のことば（しぼれるものだけ） */
  named: string[];
  /** 質問のことばが、その行の主題（名前か呼び方の、はじめのことば：「切手の値段」の「切手」）か。「パソコンで作る遺言書」は、パソコンのことではない */
  subject: boolean;
  /** 質問の中身のことばのうち、その行に書いてあるものの割合（0〜1） */
  covered: number;
  /** その行に無いのは、動きのことば（「破ったら」の「破」）だけか */
  deedsOnly: boolean;
}

interface Row extends ChangeRef {
  names: string;
  text: string;
  /** 名前と呼び方の、はじめのことば（「国旗を壊したり、汚したりすること」の「国旗」） */
  heads: ReadonlySet<string>;
}
/** くらべる形に（カタカナは、ひらがなに：「ハンコ」と「はんこ」） */
const fold = (s: string): string => normalizeText(s).replace(/[ァ-ヶ]/g, x => String.fromCharCode(x.charCodeAt(0) - 0x60));
const memo = new WeakMap<readonly UpdateItem[], Row[]>();
function rowsOf(updates: readonly UpdateItem[]): Row[] {
  const hit = memo.get(updates);
  if (hit) return hit;
  const rows = updates.flatMap(u =>
    (u.changes ?? []).flatMap((c: Change, i): Row[] => {
      if (isBudgetTotal(c)) return [];
      const names = [c.name, ...(c.aka ?? [])];
      // 1つのことだけを変える動きなら、その動きの説明も
      const own = (u.changes?.length ?? 0) < 2 ? [u.summary, u.originalTitle ?? '', u.qa?.what ?? '', u.qa?.who ?? ''] : [];
      const heads = names.filter(n => !/^[^の・、]+で/.test(n)).flatMap(n => partsOf(n).slice(0, 1).map(h => h.split('を')[0]!));
      return [{ u, i, names: fold(names.join('\n')), text: fold([...names, ...changeTexts(c), u.title, ...own].join('\n')), heads: new Set(heads.map(fold)) }];
    })
  );
  memo.set(updates, rows);
  return rows;
}

/** 質問の中身のことば。deed は、動きのことば（「燃やす」の「燃」） */
interface Word {
  say: string;
  deed: boolean;
}
/** 漢字・カタカナ・英数字の続き（「省エネ」「住宅ローン」も、1つのことば） */
const RUN = /[\p{Script=Han}\p{Script=Katakana}々〆ーa-z0-9.%]+/gu;
const HAN1 = /^\p{Script=Han}$/u;
/** ことばのすぐあとの助詞（「妻が」）。ほかのかななら、送りがな（「燃やす」） */
const ENDS = /^(?:[はがをのにもでとへ、。,?？!！]|から|まで|より|や(?!す|し|せ)|$)/;
/** どの質問にも出てくる、動きのことば。行をえらぶ手がかりにならない */
const ANY_DEED = /^[使出入行見聞知教変始決成上下増減続止終要受取持作言思合付引払貰得有無来会]$/u;

export function contentWords(question: string): Word[] {
  // 「お米」「お店」の「お」は除く
  const q = normalizeText(question).replace(/\s+/g, '　').replace(/(?<![ぁ-ゖ])お(?=\p{Script=Han})/gu, '　');
  const out = new Map<string, Word>();
  for (const m of q.matchAll(RUN)) {
    const say = m[0];
    if (/^[0-9.%]+$/.test(say) || askingOnly(say)) continue;
    const deed = HAN1.test(say) && !ENDS.test(q.slice(m.index + say.length));
    if ([...say].length < 2 && !HAN1.test(say)) continue;
    if (deed && ANY_DEED.test(say)) continue;
    out.set(say, { say, deed });
  }
  return [...out.values()];
}

/** 1字のことばは、ほかの漢字とつながっていないところだけ（「米」は、「米国」ではない） */
const has = (text: string, w: string): boolean => (HAN1.test(w) ? new RegExp(`(?<!\\p{Script=Han})${w}(?!\\p{Script=Han})`, 'u').test(text) : text.includes(w));
/** 字の種類の切れ目で分ける（「防犯カメラ」→「防犯」「カメラ」。「省エネ」のような1字は、分けない） */
const split = (w: string): string[] => {
  const bits = w.match(/[\p{Script=Han}々〆]+|[\p{Script=Katakana}ー]+|[a-z0-9.%]+/gu) ?? [];
  return bits.length > 1 && bits.every(b => [...b].length > 1) ? bits : [];
};

/** light：それだけでは、どの動きのことか決まらないことば（「対策」「会社」）か */
export function changesNear(question: string, updates: readonly UpdateItem[], light: (w: string) => boolean): NearChange[] {
  const rows = rowsOf(updates);
  const known = (w: string): boolean => rows.some(r => has(r.text, fold(w)));
  const words = contentWords(question).flatMap(w => (w.deed || known(w.say) ? [w] : split(w.say).length ? split(w.say).map(say => ({ say, deed: false })) : [w]));
  const weights = words.map(w => (w.deed || light(w.say) ? 0.5 : 1));
  const all = weights.reduce((a, b) => a + b, 0);
  if (!all) return [];
  const where = words.map(w => {
    const f = fold(w.say);
    const named = new Set(rows.filter(r => has(r.names, f)));
    const told = new Set(rows.filter(r => !named.has(r) && has(r.text, f)));
    return { f, named, told, rare: Math.log((rows.length + 1) / (named.size + told.size / 2 + 0.5)) };
  });
  return rows
    .flatMap((r): NearChange[] => {
      let score = 0;
      let covered = 0;
      let subject = false;
      let deedsOnly = true;
      const named: string[] = [];
      words.forEach((w, k) => {
        const at = where[k]!;
        const plain = weights[k]! < 1;
        if (!at.named.has(r) && !at.told.has(r)) {
          deedsOnly &&= words[k]!.deed;
          return;
        }
        score += at.rare * weights[k]! * (at.named.has(r) ? 1 : 0.45);
        covered += weights[k]! * (at.named.has(r) || plain ? 1 : 0.5);
        if (plain || !at.named.has(r)) return;
        named.push(w.say);
        if (at.f.length > 1 && r.heads.has(at.f)) subject = true;
      });
      return named.length ? [{ u: r.u, i: r.i, score, named, subject, covered: covered / all, deedsOnly }] : [];
    })
    .sort((a, b) => b.score - a.score || b.u.importance - a.u.importance);
}

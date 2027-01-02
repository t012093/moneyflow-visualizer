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
  /** 名前か呼び方にあった、それだけではしぼれないことば（「役所」「支援」）の数 */
  light: number;
  /** 説明にだけあったものも入れた、しぼれることばの数 */
  hits: number;
  /** その行に書いてあった、質問のことばの数（軽いことばと、動きのことばも） */
  met: number;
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
/** 「3,000円」の区切りは、除く（「3000円取られる？」） */
const plain = (s: string): string => normalizeText(s).replace(/(?<=[0-9]),(?=[0-9]{3})/g, '');
/** くらべる形に（カタカナは、ひらがなに：「ハンコ」と「はんこ」） */
const fold = (s: string): string => plain(s).replace(/[ァ-ヶ]/g, x => String.fromCharCode(x.charCodeAt(0) - 0x60));

/**
 * 同じものを指す、ふだんのことば（「印鑑」と「はんこ」、「はがき」と「手紙」）。どれか1つが行に書いてあれば、書いてあるとみなす。
 * かなのまじることば（「はがき」「ひとりで子育て」）は、漢字やカタカナの続きとして拾えないので、ここにあるものを、質問からも拾う
 */
const SAME: readonly (readonly string[])[] = [
  ['はんこ', '印鑑', '判子', '押印'],
  ['手書き', '手書', '自筆', '自分で書く'],
  ['手紙', 'はがき', '葉書', '切手'],
  ['田舎', 'いなか', '過疎地'],
  ['医者', '医師', 'お医者さん'],
  ['病院', '医療機関'],
  ['市役所', '区役所', '町役場', '村役場', '役場', '役所'],
  ['お年寄り', '年寄り', '高齢者', '老人'],
  ['ひとり親', 'シングルマザー', 'シングルファザー', '母子家庭', '父子家庭', 'ひとりで子育て', '一人で子育て', 'ひとりで育てて', '一人で育てて'],
  ['出産', '赤ちゃんを産む', '子どもを産む', '子供を産む', '産むとき', 'お産'],
  ['妊婦', '妊娠中', '妊娠'],
  ['検査', '健診', '検診'],
  ['注射', '予防接種', 'ワクチン'],
  ['子ども', '子供', '未成年', '18歳未満'],
  ['ごみ', '廃棄物'],
  ['地銀', '地方銀行', '地方の銀行', '地域の銀行', '信用金庫', '信金'],
  ['仮想通貨', '暗号資産', 'ビットコイン'],
  ['スマホ', 'スマートフォン', '携帯', '携帯電話'],
  ['運転手', 'ドライバー'],
  ['うそ', '嘘', '偽', 'デマ', 'フェイク'],
  ['美容院', '美容室'],
  ['酒', 'ビール', '飲酒', '酒酔い'],
  ['自動車', 'マイカー', '車'],
  ['豚熱', '豚コレラ'],
  ['自衛官', '自衛隊員', '自衛隊'],
  ['自治体', '市町村', '市区町村'],
  ['本人確認', '身分証', '身分証明書'],
  ['学生', '大学生'],
  ['音楽', '曲', 'BGM'],
  ['罰', '罪', '刑', '罰金', '犯罪'],
  ['空き家', '空家'],
  ['外国', '海外'],
  ['学校', '校舎'],
  ['建て替え', '建てかえ', '建替え', '作り直し'],
  ['陥没', '穴があく', '穴があい'],
  ['医師', '病院の先生'],
  ['再審', '裁判のやり直し', '裁判をやり直']
];
const SAME_AS = new Map<string, string[]>();
for (const g of SAME) for (const w of g) SAME_AS.set(fold(w), [...(SAME_AS.get(fold(w)) ?? []), ...g.map(fold)]);
const sameAs = (w: string): readonly string[] => SAME_AS.get(w) ?? [w];
/** かなのまじることばで、質問から拾うもの。長いものから */
const SPOKEN = [...new Set(SAME.flat().filter(w => /[ぁ-ゖ]/.test(w)).map(fold))].sort((a, b) => b.length - a.length);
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
const RUN = /[0-9.]+[万億兆]?円|[\p{Script=Han}\p{Script=Katakana}々〆ーa-z0-9.%]+/gu;
const HAN1 = /^\p{Script=Han}$/u;
/** ことばのすぐあとの助詞（「妻が」「遺言って何？」）。ほかのかななら、送りがな（「燃やす」「買って」） */
const ENDS = /^(?:[はがをのにもでとへ、。,?？!！]|から|まで|より|だけ|など|しか|って(?=何|なに|どう|どん|どこ|いつ|誰|だれ|[、?？]|$)|や(?!す|し|せ)|$)/;
/** どの質問にも出てくる、動きやようすのことば。行をえらぶ手がかりにならない */
const ANY_DEED = /^[使出入行見聞知教変始決成上下増減続止終要受取持作言思合付引払貰得有無来会起厳緩重軽安高新早遅長短多少強弱広狭]$/u;
/** 1字でも、何のことかが決まることば */
const SOLID1 = /^[妻夫豚牛肉米苗種薬酒船島曲]$/u;

export function contentWords(question: string): Word[] {
  // 「お米」「お店」の「お」は除く
  let q = plain(question).replace(/\s+/g, '　');
  // 打った順に返す（見せるときも、その順）
  const out = new Map<string, Word & { at: number }>();
  for (const w of SPOKEN) {
    const at = fold(q).indexOf(w);
    if (at < 0) continue;
    const say = q.slice(at, at + w.length);
    out.set(say, { say, deed: false, at });
    q = `${q.slice(0, at)}${'　'.repeat(w.length)}${q.slice(at + w.length)}`;
  }
  q = q.replace(/(?<![ぁ-ゖ])お(?=\p{Script=Han})/gu, '　');
  for (const m of q.matchAll(RUN)) {
    const say = m[0];
    if (/^[0-9.%]+$/.test(say) || (askingOnly(say) && !/^[0-9].*円$/.test(say))) continue;
    const deed = HAN1.test(say) && !ENDS.test(q.slice(m.index + say.length));
    if ([...say].length < 2 && !HAN1.test(say)) continue;
    if (deed && ANY_DEED.test(say)) continue;
    out.set(say, { say, deed, at: m.index });
  }
  return [...out.values()].sort((a, b) => a.at - b.at).map(({ say, deed }) => ({ say, deed }));
}

/** 1字のことばは、ほかの漢字とつながっていないところだけ（「米」は、「米国」ではない） */
const hasOne = (text: string, w: string): boolean => (HAN1.test(w) ? new RegExp(`(?<!\\p{Script=Han})${w}(?!\\p{Script=Han})`, 'u').test(text) : text.includes(w));
const has = (text: string, w: string): boolean => sameAs(w).some(s => hasOne(text, s));
/** 字の種類の切れ目で分ける（「防犯カメラ」→「防犯」「カメラ」。「省エネ」のような1字は、分けない） */
const split = (w: string): string[] => {
  const bits = w.match(/[\p{Script=Han}々〆]+|[\p{Script=Katakana}ー]+|[a-z0-9.%]+/gu) ?? [];
  return bits.length > 1 && bits.every(b => [...b].length > 1) ? bits : [];
};

/** light：それだけでは、どの動きのことか決まらないことば（「対策」「会社」）か */
export function changesNear(question: string, updates: readonly UpdateItem[], light: (w: string) => boolean): NearChange[] {
  const rows = rowsOf(updates);
  const known = (w: string): boolean => rows.some(r => has(r.text, fold(w)));
  // どの行にも無い長いことばは、字の種類の切れ目か、終わりの1字の前で分ける（「復興税」→「復興」、「仕事中」→「仕事」）
  const bits = (w: string): string[] => {
    const cut = w.slice(0, -1);
    return split(w).length ? split(w) : /^\p{Script=Han}{3,}$/u.test(w) && known(cut) ? [cut] : [w];
  };
  const words = contentWords(question).flatMap(w => (w.deed || known(w.say) ? [w] : bits(w.say).map(say => ({ say, deed: false }))));
  const weights = words.map(w => (w.deed || (light(w.say) && !SOLID1.test(w.say) && !w.say.endsWith('円')) ? 0.5 : 1));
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
      let hits = 0;
      let met = 0;
      let weakNamed = 0;
      let subject = false;
      let deedsOnly = true;
      const named: string[] = [];
      words.forEach((w, k) => {
        const at = where[k]!;
        const weak = weights[k]! < 1;
        if (!at.named.has(r) && !at.told.has(r)) {
          deedsOnly &&= words[k]!.deed;
          return;
        }
        score += at.rare * weights[k]! * (at.named.has(r) ? 1 : 0.45);
        covered += weights[k]! * (at.named.has(r) || weak ? 1 : 0.5);
        met++;
        if (!weak) hits++;
        else if (!words[k]!.deed && at.named.has(r)) weakNamed++;
        if (weak || !at.named.has(r)) return;
        named.push(w.say);
        if (at.f.length > 1 && sameAs(at.f).some(s => r.heads.has(s))) subject = true;
      });
      return named.length ? [{ u: r.u, i: r.i, score, named, light: weakNamed, hits, met, subject, covered: covered / all, deedsOnly }] : [];
    })
    .sort((a, b) => b.score - a.score || b.u.importance - a.u.importance);
}

/**
 * 見せるときのことば：質問に打ったままの字で、送りがなまで（「手書」→「手書き」、「身寄」→「身寄り」、「rsウイルス」→「RSウイルス」）。
 * 「の」でつながっていれば、ひとつながりに（「裁判」「やり直し」→「裁判のやり直し」）。文の中の動き（「手伝ってくれる」の「手伝」）は、ほかにことばがあれば、見せない
 */
export function typedWords(question: string, words: readonly string[]): string[] {
  const typed = question.normalize('NFKC');
  const low = plainLow(typed);
  if (low.length !== typed.length) return [...words];
  const spans = words.flatMap((w): { from: number; to: number; noun: boolean }[] => {
    const from = low.indexOf(w);
    if (from < 0) return [];
    const after = low.slice(from + w.length);
    const tail = /[\p{Script=Han}]$/u.test(w) ? (/^[きりしみいけれえちぎびげ]{1,2}(?=[のはがをにもでとへや、。,?？!！すしさせ]|から|まで|$)/.exec(after)?.[0] ?? '') : '';
    return [{ from, to: from + w.length + tail.length, noun: tail !== '' || ENDS.test(after) || !/^[ぁ-ん]/.test(after) || !/[\p{Script=Han}]$/u.test(w) }];
  });
  const nouns = spans.some(s => s.noun) ? spans.filter(s => s.noun) : spans;
  const out: { from: number; to: number }[] = [];
  for (const s of nouns.sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && s.from <= last.to + 1 && /^の?$/.test(typed.slice(last.to, s.from))) last.to = Math.max(last.to, s.to);
    else out.push({ from: s.from, to: s.to });
  }
  return out.length ? out.map(s => typed.slice(s.from, s.to)) : [...words];
}
const plainLow = (s: string): string => s.toLowerCase();

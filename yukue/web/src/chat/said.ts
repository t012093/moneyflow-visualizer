/**
 * かんたん応答の、開いている制度の説明から、聞かれたことばのある文を引く（児童手当を開いて「上の子が大学生でも数えてもらえる？」→
 * 「…確認書：大学生年代など、…上の子の生計費を負担している場合。」）。
 *
 * 続きの質問の答えは、その制度について載せていることを決まった形で並べるだけなので、そろえる書類の説明や、申請のしかたの中にあることは、
 * そこにあると分からない。聞かれたことばが、その文に、そのまま（下の WRITTEN の書き方で）出てくるときだけ引く。推測はしない
 */
import type { Program } from '../types.ts';

/** ふだんの言い方と、制度の説明での書き方 */
const WRITTEN: readonly (readonly [RegExp, string])[] = [
  [/(?:g\s*biz|gビズ|ジービズ)(?:\s*(?:id|アイディー))?/gi, 'GビズID'],
  [/security\s*action|セキュリティ・?アクション/gi, 'SECURITY ACTION'],
  [/(?:IT(?:導入)?)?支援(?:事業者|業者)|ITベンダー/gi, 'IT導入支援事業者'],
  [/引っ?越(?:し|す|せ)|住所(?:が|も)?変(?:わ|更)/g, '転入'],
  [/(?<!健康)保険証/g, '健康保険証']
];

/** 手がかりにしないことば：どの制度の説明にも出てくるもの、だれのことかだけを言うもの（対象になるかは、条件の並びで答える）、聞き方のことば */
const GENERAL = new RegExp(
  `^(?:${[
    '通年|申請|電子申請|支給申請|対象|対象外|対象者|必要|上限|下限|書類|必要書類|支援|発行|翌日|条件|要件|受付|期限|締切|支給|受給|提出|提出先|様式|支払|理由|加入|原則|期間|手続|窓口|公募|確認|費用|計画|状態|申込|計算|制度|金額|方法|公式|内容|説明|時期|利用|使用|購入|場合|一定|月額|最初|最後|今年|来年|去年|年度|今回|前回|全部|全額|一部|可能|変更|追加|結果|審査|通知|連絡|相談',
    '補助金?|助成金?|給付金?|支援金|手当|補助率|補助事業|交付申請|事業|仕事|収入|所得|年収|予定|予算|税金|財源|法律|国|市|県',
    '設定|登録|検索|情報|交付|状況|活動|負担|ホームページ|ページ|サイト|インターネット|オンライン',
    '本人|自分|家族|世帯|子供|会社|会社員|従業員|社員|法人|個人|個人事業主|事業者|事業主|自営業|大企業|中小企業|小規模|小規模事業者|団体|任意団体|日本|国内|地域|施設|業種|大学|高校|学校|医療|介護|年金|保険'
  ].join('|')})$|^[0-9]`
);

/** 国のできごと・予算・法律のことと、ほかの話を聞くことば（「所得税の動きは？」「児童手当の予算は？」）。開いている制度の説明は、答えにならない */
const ELSEWHERE_RE = /動き|予算|支出|決算|内訳|法律|法案|改正案|審議|国会|閣議|税率|ニュース|の数は|になりたい|死んだ|亡くな/;
/** だれでも持つ書類など、多くの制度で出すもの。それだけを言う質問（「マイナンバーカードを作りたい」）は、開いている制度のことではない */
const PAPERS_RE = /^(?:マイナンバーカード|マイナンバー|住民票|運転免許証?|健康保険証?|パスポート|印鑑|戸籍)$/;
/** 事情や、頼み方を言うことば。制度の説明に無くても、話題は変わらない（「離婚協議中で別居しています」「支援事業者の探し方」） */
const AROUND_RE = /^(?:離婚|協議中?|離婚協議中?|里帰|別々|以内|以上|以下|途中|自分達?|私達|名義|番号|具体的?|一番|大丈夫|本当|結局|正直|普通|実際|直接|先生|相手|旦那|主人|夫婦|両親|息子|長男|長女|次男|次女|店|お店|古|新品)$/;

/** 制度の説明の文：そろえるもの（名前と説明）・申請のしかた（どちらも、受付が終わった回のものは引かない）・確かめること（confirm：この設定の人に、いま出すもの）・条件・金額の説明 */
export const statementsOf = (p: Program, confirm: readonly string[] = p.confirm ?? [], over = false, papers = true): string[] => [
  ...(over || !papers ? [] : (p.apply?.needs ?? []).map(n => (n.note ? `${n.name}：${n.note}` : n.name))),
  ...confirm,
  ...(p.criteria ?? []),
  ...(p.amtNote ? [p.amtNote] : []),
  ...(over ? [] : (p.apply?.whereNote.match(/[^。]+。/g) ?? []))
];

/** 文 t に、ことば w が出てくるか。カタカナと英字は、長い語の一部（「クレジット」の「レジ」）を数えない。漢字も、語の途中（「収支内訳書」の「内訳」）は数えず、2字のことばは、うしろに続くもの（「情報処理」の「情報」）も数えない */
function holds(t: string, w: string): boolean {
  const side = (c: string): string => (/[\p{Script=Katakana}ー]/u.test(c) ? '[\\p{Script=Katakana}ー]' : /[A-Za-z]/.test(c) ? '[A-Za-z]' : '[\\p{Script=Han}々]');
  const after = /[\p{Script=Han}々]$/u.test(w) && [...w].length > 2 ? '(?!)' : side(w.at(-1)!);
  return new RegExp(`(?<!${side(w[0]!)})${w}(?!${after})`, 'u').test(t.replaceAll('最低生活費', '生活費'));
}
/** そのことばのある文。「確かめること」の行で、文がかっこの中にあれば（「…か（レジやパソコンなどの機器は、…入っていません。…）」）、その中の文だけ */
function lineOf(t: string, w: string): string | null {
  if (!holds(t, w)) return null;
  const inner = /（([^（）]*。[^（）]*)）/.exec(t)?.[1];
  return (inner && holds(inner, w) ? inner : t).replace(/。?$/, '。');
}

export interface Said {
  /** 引いた文にあることば（多くて2つ） */
  words: string[];
  /** そのことばのある文（多くて3つ） */
  lines: string[];
}

/** 質問の中の、話題になることば（漢字・カタカナ・英字の続き）。制度の説明での書き方に直してある */
const wordsIn = (q: string): string[] => [
  ...new Set(WRITTEN.reduce((s, [re, w]) => s.replace(re, w), q.normalize('NFKC')).match(/SECURITY ACTION|[\p{Script=Han}々\p{Script=Katakana}ーA-Za-z0-9]{2,}/gu))
];

/** 質問のことばがある文。長いことばから見る。答え（answer）に、もうある文は引かない。least は、手がかりにすることばの短さ（字数）。1つも無ければ null */
export function saidIn(q: string, statements: readonly string[], answer = '', least = 2): Said | null {
  const words = wordsIn(q)
    .filter(w => [...w].length >= least && !GENERAL.test(w))
    .sort((a, b) => b.length - a.length);
  const out: Said = { words: [], lines: [] };
  for (const w of words) {
    const lines = statements.flatMap(t => lineOf(t, w) ?? []).filter(t => !answer.includes(t.replace(/。$/, '')) && !out.lines.includes(t));
    if (!lines.length || out.words.length === 2 || out.lines.length === 3) continue;
    out.words.push(w);
    out.lines.push(...lines.slice(0, 3 - out.lines.length));
  }
  return out.lines.length ? out : null;
}

/**
 * 何のことを聞いているか読み取れない質問が、開いている制度（name はその名前と呼び名）の説明にあることだけを言っているか（「振込先を子ども名義の口座にしたい」）。
 * 説明に無いことばがあれば、ほかの話（「住民票の移動は？」「公務員の給料は上がった？」）。制度の名前だけ・だれでも持つ書類だけでも、手がかりにしない
 */
export function onlySaid(q: string, statements: readonly string[], name: string): boolean {
  if (ELSEWHERE_RE.test(q)) return false;
  const words = wordsIn(q).filter(w => !GENERAL.test(w) && !AROUND_RE.test(w));
  const held = words.filter(w => statements.some(t => holds(t, w)));
  return held.length === words.length && held.some(w => !PAPERS_RE.test(w) && !name.includes(w));
}

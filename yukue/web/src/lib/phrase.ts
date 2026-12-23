/**
 * 日本語の文を、文節の切れ目で分ける。見出し・制度の名前・帯の1文を、ことばの途中で折り返さないため
 * （画面では components/Kit.tsx の Ja が、切れ目に折れ目 <wbr> を置く）。
 * Chrome には同じことをする CSS（word-break: auto-phrase）があるが、iPhone の Safari と Firefox には無い。
 * どのブラウザーでも同じ所で折れるように、CSS には頼らず、ここで切れ目を決める。
 *
 * 切れ目は、BudouX（Google の小さな分かち書き。Apache License 2.0）が見つけたものに、役所の文に多い形の決まりを足したもの：
 *   ・数と単位、日付（「12月25日（金）」「令和8年度」）は切らない
 *   ・行のはじめに来てはいけない字（、。」）ー っ など）の前と、行の終わりに来てはいけない字（「（ など）のあとでは切らない
 *   ・よく出ることばの途中（KEEP）と、短いかっこ書きの中では切らない
 *   ・補助金の題の、長い漢字の並びは、ことばの切れ目（TITLE_HEAD）でも折れるようにする（phrases の title）
 */
import model from './phrase/model.json' with { type: 'json' };

/** BudouX の日本語の表：となり合う字の並び（UW：1字、BW：2字、TW：3字。番号は切れ目からの位置）ごとの点 */
const TABLE = new Map(Object.entries(model).map(([k, group]) => [k, new Map(Object.entries(group))] as const));
/** 表の点の合計。足した点の2倍がこれをこえる所が、切れ目 */
const TOTAL = [...TABLE.values()].reduce((sum, group) => [...group.values()].reduce((a, b) => a + b, sum), 0);

/** BudouX の切れ目（文字の位置）。字は UTF-16 の1単位ずつ見る（日本語の表には、2単位の字は無い） */
function boundaries(s: string): number[] {
  const score = (k: string, from: number, to: number): number => (from < 0 || to > s.length ? 0 : (TABLE.get(k)?.get(s.slice(from, to)) ?? 0));
  const out: number[] = [];
  for (let i = 1; i < s.length; i++) {
    let n = 0;
    for (let k = 1; k <= 6; k++) n += score(`UW${k}`, i - 4 + k, i - 3 + k);
    for (let k = 1; k <= 3; k++) n += score(`BW${k}`, i - 3 + k, i - 1 + k);
    for (let k = 1; k <= 4; k++) n += score(`TW${k}`, i - 4 + k, i - 1 + k);
    if (n * 2 > TOTAL) out.push(i);
  }
  return out;
}

/** 切れ目さがしがまちがえやすい、途中で切らないことば */
const KEEP = [
  '次の回', '計画届', '以上', '以下', '以内', '以降', '以外', '年度末', '事務局', '住民票', '登記簿', '申請書', '決算書', '見積書', '市町村',
  '中小企業', '小規模事業者', '個人事業主', '事業者用', '代表事業者', '確定申告書', '青色申告決算書', '収支内訳書', '納税証明書', '運転免許証', '履歴事項全部証明書',
  '現在事項全部証明書', '交付申請', '電子申請', '都道府県', '市区町村', '高校生年代', '最低賃金', '事業場内', '補助対象', '健康保険', '雇用保険', '自己負担', '福祉事務所',
  '社会福祉協議会', 'ハローワーク', '全日制', 'こども家庭庁', '翌月分', '事業活動', '生産活動', '日本民間公益活動連携機構', '出生後休業支援給付金', '1人につき',
  '希望どおり', '学生かどうか', '休業支援', '受動喫煙', '次世代自動車', '電気自動車', '燃料電池自動車', 'ふるさと納税', '電波遮へい対策', '全体最適化', '当初予算', '補正予算',
  '病気やけがで', 'ものづくり', '決まって', '集めて', '聞いて'
];

/** 数と単位・日付・年度は、ひとまとまり */
const NUM = '[0-9０-９][0-9０-９,，.．]*';
const WHOLE = new RegExp(
  [
    `(?:令和|平成|昭和)?${NUM}(?:（${NUM}）)?年(?:度)?(?:${NUM}月)?(?:${NUM}日)?(?:（[日月火水木金土]）)?`,
    `${NUM}月${NUM}日(?:（[日月火水木金土]）)?`,
    `(?:約|第|あと|およそ|ほか)?${NUM}(?:兆|億|万|千|百)*(?:円|人|件|年|か月|カ月|ヶ月|週間|日間|日|時間|時|分の${NUM}|分|％|%|歳|社|つ|本|回|月|割|倍|号|条|項|段階|種類|棟|台|校|戸|か所|ページ)?`,
    'その[0-9０-９]+'
  ].join('|'),
  'g'
);

/** 行のはじめに来てはいけない字 */
const NO_START = /^[、。，．」』）〕】》・ー〜～％%ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ！？!?)\]}]/;
/** 行の終わりに来てはいけない字 */
const NO_END = /[「『（〔【《([{]$/;
/** 字と字のあいだで折らない、英数字と記号の並び */
const ASCII_END = /[\x21-\x7e]$/;
const ASCII_START = /^[\x21-\x7e]/;

/** 助詞などのあとの、はっきりした切れ目（BudouX が見落としやすい、漢字の続く文のため） */
const AFTER = new RegExp(
  [
    '(?:(?<![こそあど])の|(?<!ひ)と|(?<!ど)も|[にはがへ]|(?<=[ぁ-ん])[でて]|(?<=[一-龥])で|から|まで|より|など|する|した|った|れた|[うくすむぶぐ]|る|(?<![0-9一二三四五六七八九])つ|[しなたまよき]い)(?=[一-龥々ァ-ヴA-Za-z0-9])',
    'を(?=[^、。）」])',
    '(?<=[一-龥々ァ-ー0-9])(?:が(?=[あ-こさ-のは-もやゆよ])|は(?=[ぁ-ん])|に(?=な|いく)|で(?=くら))',
    '[うるいただ](?=こと|もの|とき|ため)'
  ].join('|'),
  'g'
);

/** 補助金の題で、長い漢字の並びを折ってよい所（このことばの前） */
const TITLE_HEAD = /(?<=[一-龥々ァ-ヴーA-Za-z0-9等]{2})(?=補助金|助成金|奨励金|支援金|交付金|事業(?!者|主|所|化|承継)|支援|促進|推進|導入|整備|対策|(?<!研究)開発|(?<!共同)研究|構築|強化|改善|改修|活用|普及)/g;

/** 切ってはいけない所か（前の文 a と、あとの文 b のあいだ） */
function joined(a: string, b: string): boolean {
  if (NO_START.test(b) || NO_END.test(a)) return true;
  if (/\s$/.test(a) || /^\s/.test(b)) return true;
  if (ASCII_END.test(a) && ASCII_START.test(b)) return true;
  // 「お」「ご」は、次の語の頭（「お問い合わせ」「ご本人」）
  if (/[おご]$/.test(a)) return true;
  // 数字と、そのあとの単位（「、」「。」とかっこの前は、上の決まりで決まる）
  if (/[0-9０-９一二三四五六七八九十百千約第]$/.test(a) && !/^[（「『【]/.test(b)) return true;
  return (
    (/さが$/.test(a) && /^[さしすせそっ]/.test(b)) ||
    (/も$/.test(a) && /^ど[すりるっ]/.test(b)) ||
    (/ぐ$/.test(a) && /^あい/.test(b)) ||
    (/と$/.test(a) && /^して/.test(b)) ||
    (/あて$/.test(a) && /^はま/.test(b)) ||
    (/か$/.test(a) && /^(?:どうか|月)/.test(b)) ||
    (/もの$/.test(a) && /^づくり/.test(b)) ||
    (/[右左]は$/.test(a) && /^し/.test(b))
  );
}

function split(text: string, title: boolean): string[] {
  const at = new Set<number>(boundaries(text));
  for (const m of text.matchAll(AFTER)) at.add(m.index + m[0].length);
  if (title) {
    for (const m of text.matchAll(TITLE_HEAD)) at.add(m.index);
    // ならべた名前の「・」のあと（「育児休業給付金・出生後休業支援給付金」）
    for (const m of text.matchAll(/・(?=.)/g)) at.add(m.index + 1);
    // かっこの前後
    for (const m of text.matchAll(/(?<=[^\s（【「『〔［])(?=[（【「『［])|(?<=[】）」』］])(?=[^\s、。）】」』］をにはがのとでへもや・／])/g)) at.add(m.index);
  }
  // 「、」「。」のあと
  for (const m of text.matchAll(/[、。](?=.)/g)) at.add(m.index + 1);
  const drop = (from: number, to: number): void => {
    for (let i = from + 1; i < to; i++) at.delete(i);
  };
  for (const m of text.matchAll(WHOLE)) if (m[0]) drop(m.index, m.index + m[0].length);
  // 短いかっこ書き（「（その一）」「（大企業）」）の中では折らない
  for (const m of text.matchAll(/（[^（）]{1,6}）/g)) drop(m.index, m.index + m[0].length);
  for (const w of KEEP) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) drop(i, i + w.length);
  const cuts = [...at].filter(p => p > 0 && p < text.length && !joined(text.slice(0, p), text.slice(p))).sort((x, y) => x - y);
  const out: string[] = [];
  let from = 0;
  for (const p of cuts) {
    out.push(text.slice(from, p));
    from = p;
  }
  out.push(text.slice(from));
  return out;
}

const cache = new Map<string, string[]>();
/** 覚えておく文の数（同じ題は、一覧を描き直すたびに出てくる） */
const CACHE_MAX = 4000;

/** 文を文節で分ける。つなげると、もとの文にもどる。title は、補助金の題のように漢字の長い並びがある文 */
export function phrases(text: string, title = false): string[] {
  if (!text) return [];
  const key = title ? `t${text}` : `s${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // ひらがな・漢字・カタカナが無い文（アドレス・型番など）は、分けない
  const out = /[ぁ-んァ-ヶ一-龥]/.test(text) ? split(text, title) : [text];
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, out);
  return out;
}

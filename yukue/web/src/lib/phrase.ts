/**
 * 日本語の文を、文節の切れ目で分ける。見出し・制度の名前・帯の1文を、ことばの途中で折り返さないため
 * （画面では components/Kit.tsx の Ja が、切れ目に折れ目 <wbr> を置く）。
 * Chrome には同じことをする CSS（word-break: auto-phrase）があるが、iPhone の Safari と Firefox には無い。
 * どのブラウザーでも同じ所で折れるように、CSS には頼らず、ここで切れ目を決める。
 *
 * 切れ目は、BudouX（Google の小さな分かち書き。Apache License 2.0）が見つけたものに、役所の文に多い形の決まりを足したもの：
 *   ・数と単位、日付（「12月25日（金）」「令和8年度」）は切らない
 *   ・行のはじめに来てはいけない字（、。」）ー っ など）の前と、行の終わりに来てはいけない字（「（ など）のあとでは切らない
 *   ・よく出ることばの途中（KEEP）と、かっこ書き（中が12字までのものと、議案の番号「（第221回国会・衆議院14号）」）の中では切らない
 *   ・「に関する」「によって」「における」のように、前の「に」とひとつのことばになるものは、分けない（joined）
 *   ・補助金の題の、長い漢字の並びは、ことばの切れ目（TITLE_HEAD）でも折れるようにする（phrases の title）
 *   ・それでも長いまとまり（LONG。電話の1行や、細い列に入らない）は、記号・ことばの切れ目・漢字の並びの切れやすい所で、もう一段分ける（fit）
 *
 * まとまりの中でも、ブラウザーは記号や空きのところで折る。閉じるかっこのあとの助詞や、副題をとじる「～」が
 * 行のはじめに残らないように、離さない所（tie）も決める。まとまりが列の幅より長いときだけ折る所は folds
 */
import model from './phrase/model.json' with { type: 'json' };
import { SUFFIX, WORDS } from './phrase/words.ts';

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
  '社会福祉協議会', '障がい', 'ハローワーク', '全日制', 'こども家庭庁', '翌月分', '事業活動', '生産活動', '日本民間公益活動連携機構', '出生後休業支援給付金', '1人につき',
  '希望どおり', '学生かどうか', '休業支援', '受動喫煙', '次世代自動車', '電気自動車', '燃料電池自動車', 'ふるさと納税', '電波遮へい対策', '全体最適化', '当初予算', '補正予算',
  '病気やけがで', 'ものづくり', '決まって', '集めて', '聞いて', '受け取', 'その他', 'パブリック・コメント', '消費生活', '労働者災害補償保険法', '公正取引委員会',
  'どおり', '両立支援', '点線', '半日', '集められませんでした', '下書き', '切り詰め', 'エネルギー', '行政事業レビュー', '見える化', '社会課題', 'このサイト', 'とどめ',
  '日本維新の会', '小売・飲食',
  // 決まった法律の中身によく出ることば（切れ目さがしが「しく｜み」「選挙｜運動」「も｜どれない」と切る）
  'しくみ', 'もどれな', 'たどれ', 'のがさ', 'うその', 'けがや', '）や', '税関での', '選挙運動', '航空自衛隊', '航空会社', '結婚相手', '軽自動車', '特別児童扶養手当', '気候変動', '後見',
  '中東', '毎年度', '証拠調べ', '日分'
];

/** 数と単位・日付・年度は、ひとまとまり。短い範囲（「45〜75％」「約370万〜約770万円」）も */
const NUM = '[0-9０-９][0-9０-９,，.．]*';
const WHOLE = new RegExp(
  [
    `(?:令和|平成|昭和)?${NUM}(?:（${NUM}）)?年(?:度)?(?:${NUM}月)?(?:${NUM}日)?(?:（[日月火水木金土]）)?`,
    `${NUM}月${NUM}日(?:（[日月火水木金土]）)?`,
    `(?:約|第|あと|およそ|ほか)?(?:${NUM}[兆億万千百]?[〜～]約?)?${NUM}[兆億万千百]*(?:円|人|件|年|か月|カ月|ヶ月|週間|日間|日|時間|時|分の${NUM}|分|％|%|歳|社|つ|本|回|月|割|倍|号|条|項|段階|種類|棟|台|校|戸|か所|ページ)?(?:後|前|以内|以上|以下|未満)?`,
    'その[0-9０-９]+'
  ].join('|'),
  'g'
);

/** 行のはじめに来てはいけない字 */
const NO_START = /^[、。，．」』）〕】》〉＞・：；ー〜～％%ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ！？!?)\]}]/;
/** 行の終わりに来てはいけない字 */
const NO_END = /[「『（〔【《〈＜([{]$/;
/** 字と字のあいだで折らない、英数字と記号の並び */
const ASCII_END = /[\x21-\x7e]$/;
const ASCII_START = /^[\x21-\x7e]/;

/** 助詞などのあとの、はっきりした切れ目（BudouX が見落としやすい、漢字の続く文のため） */
const AFTER = new RegExp(
  [
    '(?:(?<![こそあど])の|(?<!ひ)と|(?<!ど)も|[にはがへ]|(?<=[ぁ-ん])[でて]|(?<=[一-龥])で|から|まで|より|など|する|した|った|れた|[うくすむぶぐ]|る|(?<![0-9一二三四五六七八九])つ|[しなたまよき]い)(?=[一-龥々ァ-ヴA-Za-z0-9])',
    'を(?=[^、。）」])',
    '(?<=[一-龥々ァ-ー0-9])(?:が(?=[あ-こさ-のは-もやゆよ])|は(?=[ぁ-ん])|に(?=な|いく)|で(?=くら))',
    '[うるいただ](?=こと|もの|とき|ため)',
    '(?:だけ|どおり)(?=[一-龥])',
    '行政事業レビュー(?=見える化)'
  ].join('|'),
  'g'
);

/** 補助金の題で、長い漢字の並びを折ってよい所（このことばの前） */
const TITLE_HEAD = /(?<=[一-龥々ァ-ヴーA-Za-z0-9等]{2})(?=補助金|助成金|奨励金|支援金|交付金|事業(?!者|主|所|化|承継)|支援|促進|推進|導入|整備|対策|(?<!研究)開発|(?<!共同)研究|構築|強化|改善|改修|活用|普及)/g;

/** 範囲の「～」か（「12月4日（金）～12月10日」「20～80％」）：前もうしろも、数や日付 */
const isRange = (before: string, after: string): boolean => /[0-9０-９日月年度円人回件時分歳倍割条％%）)]$/.test(before) && /^(?:[0-9０-９令平昭同約翌]|（[日月火水木金土]）)/.test(after);

/** 副題をひらく「～」が、まだとじていないか */
const inWave = (text: string): boolean => [...text.matchAll(/[～〜]/g)].filter(m => !isRange(text.slice(0, m.index), text.slice(m.index + 1))).length % 2 === 1;

/** 「～」のところで切ってはいけないか。副題をひらく「～」は、前で切ってよく、うしろでは切らない。とじる「～」と範囲の「～」は、その逆 */
function waveJoined(a: string, b: string): boolean {
  if (/^[～〜]/.test(b)) return isRange(a, b.slice(1)) || inWave(a) || !/^.[^\s、。，．」』）】〕》～〜]/.test(b);
  const before = a.slice(0, -1);
  return !isRange(before, b) && !inWave(before);
}

/** 切ってはいけない所か（前の文 a と、あとの文 b のあいだ） */
function joined(a: string, b: string): boolean {
  if (/^[～〜]/.test(b) || /[～〜]$/.test(a)) {
    if (waveJoined(a, b)) return true;
  }
  if ((NO_START.test(b) && !/^[～〜]/.test(b)) || NO_END.test(a.trimEnd())) return true;
  if (/^\s/.test(b)) return true;
  if (/\s$/.test(a)) return false;
  if (ASCII_END.test(a) && ASCII_START.test(b)) return true;
  // 「お」「ご」は、次の語の頭（「お問い合わせ」「ご本人」）
  if (/[おご]$/.test(a)) return true;
  // 元号と、そのあとの年（「令和８年度」のように、数字が全角でも）
  if (/(?:令和|平成|昭和)$/.test(a) && /^[0-9０-９元一二三四五六七八九十]/.test(b)) return true;
  // 数字と、そのあとの単位（「、」「。」とかっこの前は、上の決まりで決まる）
  if (/[0-9０-９一二三四五六七八九十百千約第]$/.test(a) && !/^[（「『【]/.test(b)) return true;
  return (
    (/さが$/.test(a) && /^[さしすせそっ]/.test(b)) ||
    (/も$/.test(a) && /^ど[すりるっ]/.test(b)) ||
    (/ぐ$/.test(a) && /^あい/.test(b)) ||
    (/と$/.test(a) && /^(?:して|する|した)/.test(b)) ||
    // 「に関する」「について」「における」「によって」「に係る」は、「に」と離すと読みにくい
    (/に$/.test(a) && /^(?:関[しす]|つい[てた]|おけ|おい[てた]|よ[るっり]|対[しす]|係[るり]|伴[いう]|基づ|向け[たて])/.test(b)) ||
    (/^どおり/.test(b) && /[^、。\s]$/.test(a)) ||
    (/あて$/.test(a) && /^はま/.test(b)) ||
    (/か$/.test(a) && /^(?:どうか|月)/.test(b)) ||
    (/もの$/.test(a) && /^づくり/.test(b)) ||
    (/[右左]は$/.test(a) && /^し/.test(b))
  );
}

/**
 * 中で切らないかっこ書きの長さ（中の字の数）。「（人材育成支援コース）」のように、同じ名前の制度を見分けることばが、2つに分かれないように。
 * 同じ題の法案を見分ける議案の番号（shared/billNo.ts）は、これより長くても
 */
const PAREN = /（(?:[^（）]{1,12}|第\d{1,3}回国会・[^（）]{3,6}号)）|【[^【】]{1,12}】|\([^()]{1,12}\)/g;
/** そのうち、どんなに細い列でも切らないもの（「（その一）」「（大企業）」） */
const PAREN_SHORT = /（[^（）]{1,6}）|【[^【】]{1,6}】|\([^()]{1,6}\)/g;

/** ひとまとまりの中（数と単位、日付、かっこ書き、よく出ることば）の位置。ここでは切らない */
function held(text: string, paren = PAREN): Set<number> {
  const no = new Set<number>();
  const hold = (from: number, to: number): void => {
    for (let i = from + 1; i < to; i++) no.add(i);
  };
  for (const m of text.matchAll(WHOLE)) hold(m.index, m.index + m[0].length);
  for (const m of text.matchAll(paren)) hold(m.index, m.index + m[0].length);
  for (const w of KEEP) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) hold(i, i + w.length);
  // 折り返さない空き（「データの窓口 2」の、ことばと数のあいだ）の前後
  for (const m of text.matchAll(/\u00a0/g)) hold(m.index - 1, m.index + 2);
  // ならべた数（「受付中 2件・通年 5件」「いま申請できそう 2件、…」）の、ことばと数のあいだ
  for (const m of text.matchAll(/(?<=[^\s、。]) (?=[\d,]+件(?:[・、。）]| ・|です|$))/g)) hold(m.index - 1, m.index + 2);
  // ことばをつなぐハイフン（「J－クレジット」）の前後
  for (const m of text.matchAll(/[－‐‑]/g)) hold(m.index - 1, m.index + 2);
  return no;
}

/** 字の数にした幅（英数字と半角の記号は、約半分） */
function wide(s: string): number {
  let n = 0;
  for (const c of s) n += c <= '\x7e' ? 0.55 : 1;
  return n;
}

/** これより長いまとまりは、電話の1行や細い列に入らないで、ことばの途中で折れることがある */
const LONG = 11;
/** 細い列（ホームの補助金の列は、162px に10字）に入る長さ。これ以上のまとまりは、列が細いときに折る所を持つ（folds） */
const LONG_NARROW = 10;
/** 「に」と離さない、うしろのことば。長さをくらべるときは、数えない（「GX戦略地域制度における」は「GX戦略地域制度に」の長さ） */
const TAIL = /(?<=に)(?:関する|関して|つい[てた]|おけ|おい[てた]|よっ[てた]|よ[るり]|対し[てた]?|対する|係[るり]|伴[いう]|基づ[きくい]|向け[たて])[^一-龥]*$/;

/** 長いまとまりを分ける所。前にあるものほど、よい切れ目 */
const WEAK: readonly RegExp[] = [
  // かっこの前、助詞の続かないかっこのあと、副題の「～」の前、範囲の「～」のあと
  /(?<=[^\s（【「『〔［《＜(])(?=[（【「『〔［《＜(])|(?<=[）】」』〕］》＞)])(?=[^\s、。）】」』〕］》＞)ぁ-ん・])|(?=[～〜])|(?<=[～〜])/g,
  // 区切りの記号と、ならべることばのあと
  /(?<=[・：:／/_,，×＋]|及び|並びに|又は|若しくは|および|または|もしくは)/g,
  // 年度・回・日付のあと、会や機関の名前のあと、「第○回」と、役所の文によく出ることばの前
  /(?<=[0-9０-９]年度|[0-9０-９][回次号期]|審議会|委員会|分科会|部会|協議会|調査会|検討会|懇談会|審査会|機構|法人|会社|大臣(?!政務官)|補正|当初|(?<=[一-龥ァ-ヴー]{2})等)(?=[一-龥々ァ-ヴA-Za-z第])|(?<=[一-龥々ァ-ヴー]{2})(?=第[0-9０-９]|補助金|助成金|奨励金|支援金|交付金|給付金|事業(?!者|主|所|化|承継)|支援|促進|推進|導入|整備|対策|(?<!研究)開発|(?<!共同)研究|構築|強化|改善|改修|活用|普及|制度|計画|基準|認定|試験|検討|実施|管理|設備|施設|申請|届出|報告|調査|講習|研修|訓練|表彰|会議|会合|審査|技術|システム|プロジェクト|センター|ネットワーク|ガイドライン|プラットフォーム|サービス|ワーキンググループ|サミット|メッセージ|アワード|解決)/g,
  // 長いカタカナのことばと、そのあとの漢字のことばのあいだ（「インキュベーション｜施設」）
  /(?<=[ァ-ヴー]{6})(?=[一-龥々]{2})/g,
  // 字の種類が変わる所
  /(?<=[一-龥々])(?=[ァ-ヴA-Za-z])|(?<=[ァ-ヴーA-Za-z])(?=[一-龥々])|(?<=[ぁ-ん])(?=[一-龥々ァ-ヴA-Za-z])/g
];

/** まとまり p を分ける位置。無ければ 0。upTo は、WEAK の何番めまでを使うか（言わなければ、ぜんぶと、漢字の並びの途中も） */
function weakest(p: string, paren: RegExp, upTo?: number): number {
  const no = held(p, paren);
  const half = wide(p) / 2;
  const off = (i: number): number => Math.abs(wide(p.slice(0, i)) - half);
  // かたほうが1字だけになる所や、行のはじめ・終わりに来てはいけない字の所では、分けない
  const fits = (i: number): boolean => !no.has(i) && wide(p.slice(0, i)) >= 2 && wide(p.slice(i)) >= 2 && !joined(p.slice(0, i), p.slice(i));
  // 同じよさの所がいくつもあれば、まん中に近い所
  for (const re of WEAK.slice(0, upTo)) {
    const at = [...p.matchAll(re)].map(m => m.index).filter(fits);
    if (at.length) return at.reduce((best, i) => (off(i) < off(best) ? i : best));
  }
  return upTo ? 0 : kanjiCut(p, fits, off);
}

/** 漢字だけの長い並びを分ける位置（前もうしろも、知っていることばになる所）。無ければ 0 */
function kanjiCut(p: string, fits: (i: number) => boolean, off: (i: number) => number): number {
  let [best, top] = [0, 0];
  for (const m of p.matchAll(/[一-龥々]{4,}/g)) {
    const [from, to] = [m.index, m.index + m[0].length];
    for (let i = from + 2; i <= to - 2; i++) {
      if (WORDS.has(p.slice(i - 1, i + 1)) || SUFFIX.has(p.charAt(i)) || !fits(i)) continue;
      const after = WORDS.has(p.slice(i, i + 2));
      const before = WORDS.has(p.slice(i - 2, i)) || (SUFFIX.has(p.charAt(i - 1)) && WORDS.has(p.slice(i - 3, i - 1)));
      const n = (after ? 2 : 0) + (before ? 2 : 0) - off(i) / 20;
      if ((after || before) && n > top) [best, top] = [i, n];
    }
  }
  return best;
}

/** 長いまとまりを、もう一段分ける */
function fit(p: string, paren: RegExp): string[] {
  if (wide(p) <= LONG_NARROW) return [p];
  // 少しだけ長いものは、かっこ・記号・「及び」などの所だけで（ほかは、列が細いときに folds で折る）
  const i = weakest(p, paren, wide(p.replace(TAIL, '')) <= LONG ? 2 : undefined);
  return i ? [...fit(p.slice(0, i), paren), ...fit(p.slice(i), paren)] : [p];
}

function split(text: string, title: boolean, paren = PAREN): string[] {
  const at = new Set<number>(boundaries(text));
  for (const m of text.matchAll(AFTER)) at.add(m.index + m[0].length);
  if (title) {
    for (const m of text.matchAll(TITLE_HEAD)) at.add(m.index);
    // ならべた名前の「・」のあと（「育児休業給付金・出生後休業支援給付金」）
    for (const m of text.matchAll(/・(?=.)/g)) at.add(m.index + 1);
    // かっこの前後
    for (const m of text.matchAll(/(?<=[^\s（【「『〔［])(?=[（【「『［])|(?<=[】）」』］])(?=[^\s、。）】」』］をにはがのとでへもや・／])/g)) at.add(m.index);
  }
  // 「、」「。」と空きのあと
  for (const m of text.matchAll(/[、。\s](?=.)/g)) at.add(m.index + 1);
  const no = held(text, paren);
  const cuts = [...at].filter(p => p > 0 && p < text.length && !no.has(p) && !joined(text.slice(0, p), text.slice(p))).sort((x, y) => x - y);
  return [...cuts, text.length].flatMap((p, i) => fit(text.slice(cuts[i - 1] ?? 0, p), paren));
}

/** 記号のとなりで、ブラウザーが自分で折る所（「パブリック・｜コメント」「（b-2：｜人材育成）」「（1980年～｜1993年）」と、副題をひらく「～」のあと） */
const SIGN = /(?<=[・･：％%～〜）)])(?=[^\s、。，．」』）】〕］》＞・ー〜～％%)])|(?<=[^\s（【「『〔［《＜(])(?=[（(])/g;

/** 切ってはいけない所（held・joined）なのに、ブラウザーが記号で折ってしまう所で分ける。割合（「3.5%以上」）は、数の前で。tie が離さない所は、数えない */
function atSign(p: string): string[] {
  const [no, end] = [held(p), tie(p)];
  const at = [...p.matchAll(SIGN)].map(m => m.index).find(i => i > 0 && i < end && (no.has(i) || joined(p.slice(0, i), p.slice(i))));
  const i = at && (/(?<=.)[0-9０-９.．]+[%％]$/.exec(p.slice(0, at))?.index ?? at);
  return i ? [p.slice(0, i), p.slice(i)] : [p];
}

/**
 * かっこ書きのまとまり（「（出生時両立支援コースほか）」）が、置いた列（ホームの補助金の列など）より長いときにだけ、折ってよい所で分けた並び。
 * 10字以上のまとまり（「GX戦略地域制度における」）と、途中に記号のあることば（「（パブリック・コメント）の」）も。ほかは、分けずに1つのまま。
 * つなげると、もとのまとまりにもどる。分けたものが、まだ長いときは、もう一度分けられる（画面では、箱の中の箱）
 */
export function folds(p: string): string[] {
  for (const m of p.matchAll(PAREN)) {
    const parts = m[0].length > 8 ? split(p, true, PAREN_SHORT).flatMap(afterClose) : [];
    if (parts.length > 1) return parts;
  }
  // 「このサイトについて」：大きな字の見出しで、「このサイト」だけなら入るとき
  const about = /^(.{5,})(について.{0,2})$/.exec(p);
  if (wide(p) < LONG_NARROW) return about?.[1] && about[2] ? [about[1], about[2]] : atSign(p);
  const closed = afterClose(p);
  if (closed.length > 1) return closed;
  // 長めのまとまりは、よい切れ目で。「に」と離さないことばがうしろにあるものは、どの切れ目でも
  const i = weakest(p, PAREN_SHORT, wide(p) <= LONG && !TAIL.test(p) ? 4 : undefined);
  return i ? [p.slice(0, i), p.slice(i)] : atSign(p);
}

/** 「（パブリックコメント）について」：とじるかっこのあとで折れないと、列に入らないとき、ことばの途中で折れる */
function afterClose(p: string): string[] {
  const [, a, b] = /^(.*[）】」』])([^）】」』、。]{3,}。?)$/.exec(p) ?? [];
  return a && b && wide(p) > SHORT ? [a, b] : [p];
}

/** 中で折らない、短いまとまり（字の数）。これより長いものまで折らないと、細い列からはみ出す */
const SHORT = 9;

/** 曜日のある日付（「2027年1月13日（水）」）。かっこの前で折れると、曜日だけが次の行に残る */
const DAY = /(?:(?:(?:令和|平成)?[0-9０-９元]+年)?[0-9０-９]+月)?[0-9０-９]+日（[日月火水木金土]）/;
/** 日付のあるまとまりを、中で折らない長さ（字の数） */
const DAY_ROOM = 13;

/**
 * まとまりの中で、どこからうしろを離さないか（その位置）。どこで折れてもよければ、終わりの位置。
 * ブラウザーは、文節の切れ目でなくても、記号や空きのところで折る：
 *   ・記号のある短いまとまり（「「GX」の」「（原本）など。」「開催～」）は、ぜんぶ離さない
 *   ・長いまとまりは、終わりの、とじるかっこ・「～」と、その前後の字だけ（「）」「の」や「に関する」だけの行を作らない）
 *   ・ならべたことばの区切り（「厚生労働省 ・ 」）は、前のことばから（行が「・」で始まらない）
 *   ・日付は、曜日まで（「2027年1月13日（水）です。」）
 *   ・長い英語をつなぐ「-」（「ASIA-EUROPE」）のあとでは、折ってよい
 */
export function tie(p: string): number {
  if (/^[A-Za-z]{4,}-[A-Za-z]{4,}\s*$/.test(p)) return p.length;
  if (!/[^ぁ-んァ-ヶー一-龥々0-9０-９A-Za-z、。]/.test(p.replace(/^[「『（【〔［《＜(]+/, ''))) return p.length;
  if (wide(p) <= SHORT) return 0;
  const end = /.{1,2}(?:[）」』】〕］》＞)～〜][ぁ-ん、。）」』】]*(?:(?<=に)[関対係伴基向][ぁ-ん]*)?|\s[・／]\s*)$/.exec(p)?.index ?? p.length;
  const day = DAY.exec(p)?.index ?? end;
  // 副題をひらく「～」のすぐあとの日付は、「～」から
  if (day < end && wide(p.slice(day)) <= DAY_ROOM) return /^[～〜]$/.test(p.slice(0, day)) ? 0 : day;
  // 「政令(案)」に関する」：ひらくかっこの前でも折れるので、その前の2字から
  return /[（「『【〔［(]/.test(p.charAt(end)) ? Math.max(0, end - 2) : end;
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

/** まとまりの中の、ひとつづきの字。word があれば、はじめの word 字が、途中で折らないことば（日付など）で、残りは、それから離さない助詞 */
export interface Bit {
  text: string;
  word?: number;
}

/**
 * 文節で分けた並び（phrases と同じ）を、途中で折らないことば（whole に合うもの。日付・金額・短いかっこ書き）のところで、さらに分けたもの。
 * ことばのうしろの助詞は離さない（「（7日前）に」「2兆円が」。離すと、行が「に」や「が」で始まる）
 */
export function heldPhrases(text: string, whole: RegExp): Bit[][] {
  const cuts = new Set<number>();
  let n = 0;
  for (const p of phrases(text)) cuts.add((n += p.length));
  const words = [...text.matchAll(whole)].map(m => {
    const [from, to] = [m.index, m.index + m[0].length];
    let next = to;
    while (next < text.length && !cuts.has(next)) next++;
    const rest = text.slice(to, next);
    // うしろがひらがなだけのまとまりなら、その終わりまで。漢字が続くときは、助詞の1字だけ
    const after = /^[ぁ-ん]{1,4}(?=[、。・]*$)/.exec(rest)?.[0] ?? /^(?:を|[にはがのとでへも](?![ぁ-ん]))/.exec(rest)?.[0] ?? '';
    return { from, to, end: to + (after.length < 2 || wide(m[0] + after) <= DAY_ROOM ? after.length : 0) };
  });
  for (const w of words) cuts.add(w.from).add(w.end);
  const at = [...cuts]
    .filter(p => p > 0 && p < text.length && !words.some(w => p > w.from && p < w.end) && !joined(text.slice(0, p), text.slice(p)))
    .sort((a, b) => a - b);
  return [...at, text.length].map((end, i) => {
    const out: Bit[] = [];
    let from = at[i - 1] ?? 0;
    for (const w of words) {
      if (w.from < from || w.end > end) continue;
      if (w.from > from) out.push({ text: text.slice(from, w.from) });
      out.push({ text: text.slice(w.from, w.end), word: w.to - w.from });
      from = w.end;
    }
    if (from < end) out.push({ text: text.slice(from, end) });
    return out;
  });
}

/**
 * ことばでさがすときの決まり：文字のそろえ方と、同じことばとして当てる、ほかの書き方。
 * 画面（web の「さがす」・一覧・「AIに聞く」）と、AIの道具（server）が、同じものを使う。どれも純粋な関数。
 *
 *   ・打ったことばは、いつもそのままでさがす。SAME にあるほかの書き方は、それに足して見る（打ったことばで見つかるものは、減らない）
 *   ・ほかの書き方で当たったものがあれば、画面も道具も、その書き方を言う（「「厚労省」は「厚生労働省」でもさがしました。」：waysSaid）
 */

/** 名前に残る前の字体・別の字体と、いまの字体（1組が2字）。会社・学校・人の名前は、どちらの字で打っても見つかるように */
const OLD_KANJI =
  '會会 國国 廣広 澤沢 龍竜 冨富 嶋島 嶌島 舘館 榮栄 眞真 濱浜 濵浜 鐵鉄 藝芸 峯峰 櫻桜 醫医 條条 禰祢 齋斎 齊斉 萬万 學学 邊辺 邉辺 渕淵 彌弥 應応 傳伝 檜桧 德徳 壽寿 礦鉱 籠篭 瀧滝 頸頚 與与 栁柳 埜野 薗園 佛仏 槇槙 淺浅 寶宝 凛凜 圓円 髙高 﨑崎 嵜崎 藪薮 籔薮 關関 惠恵 豐豊 實実 壤壌 瀨瀬 靜静 縣県 驛駅 圍囲 價価 區区 鰺鯵'.split(
    ' '
  );
const NEW_KANJI: ReadonlyMap<string, string> = new Map(OLD_KANJI.map(p => [p.charAt(0), p.charAt(1)]));
const OLD_RE = new RegExp(`[${[...NEW_KANJI.keys()].join('')}]`, 'g');

/** カタカナ（ァ〜ヶ）を、ひらがなにする。小さい「ヶ」「ヵ」は「け」「か」に（「鎌ヶ谷」と「鎌ケ谷」は同じ） */
const toHiragana = (s: string): string => s.replace(/[ァ-ヶ]/g, ch => (ch === 'ヶ' ? 'け' : ch === 'ヵ' ? 'か' : String.fromCharCode(ch.charCodeAt(0) - 0x60)));

/** 1字ずつそろえる：全角・半角（NFKC）、大文字・小文字、カタカナ・ひらがな、前の字体といまの字体。空白はそのまま */
export const foldChars = (s: string): string => toHiragana(s.normalize('NFKC').toLowerCase()).replace(OLD_RE, ch => NEW_KANJI.get(ch) ?? ch);

/** くらべる形にそろえる（foldChars）。空白の並びは1つの空白にし、前後の空白は取る */
export const foldText = (s: string): string => foldChars(s).replace(/\s+/g, ' ').trim();

/* ---------- ほかの書き方 ---------- */

/**
 * 同じことばの、ほかの書き方と言い方。1行が1つのことば。
 *   「A B C」　：どれで打っても、どれも見る
 *   「a b > C」：左で打ったら、右も見る（右で打っても、左は見ない。左が短くて、ほかの語の途中にも出てくるもの：「理研」と「管理研修」）
 * 打ったことばの一部でもよい（「障がい者雇用」→「障害者雇用」）。
 * 入れるのは、だれが読んでも同じものを指すことばだけ。似た意味のことば（補助金と助成金、改修とリフォーム）は入れない
 */
export const SAME: readonly string[] = [
  // 漢字とかな
  '障害 障がい 障碍',
  'こども 子ども 子供',
  'ひきこもり 引きこもり 引き籠もり',
  '一人親 1人親 > ひとり親',
  '一人暮らし ひとり暮らし 独り暮らし 1人暮らし',
  '空き家 空家',
  'まちづくり 街づくり 町づくり',
  'がん 癌',
  'うつ病 鬱病',
  '麻しん 麻疹',
  '風しん 風疹',
  '拉致 ら致',
  '破綻 破たん',
  'ウイルス ウィルス',
  '寄附 寄付',
  '附属 付属',
  // 送りがな
  '手続 手続き',
  '取組 取組み 取り組み',
  '問合せ 問合わせ 問い合せ 問い合わせ',
  '申込 申込み 申し込み',
  '受付 受付け 受け付け',
  '締切 締切り 締め切り 〆切',
  '受入 受入れ 受け入れ',
  '引上げ 引き上げ',
  '引下げ 引き下げ',
  '支払 支払い',
  '払戻 払戻し 払い戻し',
  '取扱 取扱い 取り扱い',
  '取消 取消し 取り消し',
  '貸付 貸付け 貸し付け',
  '貸出 貸出し 貸し出し',
  '借入 借入れ 借り入れ',
  '届出 届け出',
  '見積 見積り 見積もり',
  '積立 積立て 積み立て',
  '売上 売上げ 売り上げ',
  '買取 買取り 買い取り',
  '買物 買い物',
  '受取 受取り 受け取り',
  '振込 振込み 振り込み',
  '立入 立入り 立ち入り',
  '下請 下請け',
  '建替 建替え 建て替え',
  '切替 切替え 切り替え',
  '組合せ 組合わせ 組み合わせ',
  '雇入れ 雇い入れ',
  '埋立 埋立て 埋め立て',
  '繰越 繰越し 繰り越し',
  '差押 差押え 差し押さえ',
  '割引 割引き 割り引き',
  '引越 引越し 引っ越し',
  '手当 手当て',
  '作付 作付け',
  // 会社などの種類
  '株式会社 （株）',
  '有限会社 （有）',
  '一般社団法人 （一社）',
  '一般財団法人 （一財）',
  '公益社団法人 （公社）',
  '公益財団法人 （公財）',
  '独立行政法人 （独）',
  '国立研究開発法人 （国研）',
  // 略した言い方
  '省エネ 省エネルギー',
  '再エネ 再生可能エネルギー',
  '知財 知的財産',
  'AI 人工知能',
  'EV 電気自動車',
  'DX デジタルトランスフォーメーション デジタル・トランスフォーメーション',
  'GX グリーントランスフォーメーション グリーン・トランスフォーメーション',
  'BCP 事業継続計画',
  'スマホ スマートフォン',
  'ドローン 無人航空機',
  '二酸化炭素 CO2',
  'PCB ポリ塩化ビフェニル',
  'PFAS > 有機フッ素化合物',
  'アスベスト 石綿',
  'DV 配偶者暴力 配偶者からの暴力',
  'マイナンバー 個人番号',
  'マイナカード > マイナンバーカード 個人番号カード',
  'ケアマネジャー ケアマネージャー ケアマネ 介護支援専門員',
  'ハローワーク 公共職業安定所',
  '職安 > ハローワーク 公共職業安定所',
  '特措法 特別措置法',
  '国保 > 国民健康保険',
  '高専 > 高等専門学校',
  '特養 > 特別養護老人ホーム',
  'サ高住 > サービス付き高齢者向け住宅',
  '児相 > 児童相談所',
  '育休 > 育児休業',
  '最賃 > 最低賃金',
  '雇調金 > 雇用調整助成金',
  '科研費 > 科学研究費',
  '自賠責 > 自動車損害賠償',
  '原発 > 原子力発電',
  '母子手帳 > 母子健康手帳',
  'iDeCo 個人型確定拠出年金',
  'NPO法人 NPO > 特定非営利活動法人',
  // ふだんの言い方と、国の資料での名前
  '防衛費 > 防衛関係費',
  '国防費 軍事費 > 防衛費 防衛関係費',
  '社会保障費 > 社会保障関係費',
  '公共事業費 > 公共事業関係費',
  '文教費 > 文教及び科学振興費',
  'ガソリン税 > 揮発油税',
  '保育園 > 保育所',
  '学童保育 学童 > 放課後児童',
  '農地バンク > 農地中間管理機構',
  '民泊 > 住宅宿泊事業',
  'フードロス > 食品ロス',
  'お年寄り > 高齢者',
  '骨太の方針 骨太方針 > 経済財政運営と改革の基本方針',
  '入管法 > 出入国管理及び難民認定法',
  '独禁法 > 独占禁止法',
  '公選法 > 公職選挙法',
  '労基法 > 労働基準法',
  '道交法 > 道路交通法',
  // 府省・委員会・庁
  '厚労省 厚生労働省',
  '文科省 文部科学省',
  '国交省 国土交通省',
  '農水省 農林水産省',
  '経産省 経済産業省',
  '公取委 公正取引委員会',
  '個情委 個人情報保護委員会',
  'エネ庁 資源エネルギー庁',
  '入管庁 出入国在留管理庁',
  '中企庁 中小企業庁',
  '海保 > 海上保安庁',
  '陸自 > 陸上自衛隊',
  '海自 > 海上自衛隊',
  '空自 > 航空自衛隊',
  // 国の機関・公的な法人
  '日銀 > 日本銀行',
  '日赤 > 日本赤十字社',
  '協会けんぽ > 全国健康保険協会',
  '法テラス > 日本司法支援センター',
  '日本公庫 > 日本政策金融公庫',
  '中小機構 > 中小企業基盤整備機構',
  '都市機構 UR都市機構 UR > 都市再生機構',
  '鉄道・運輸機構 JRTT 鉄道建設・運輸施設整備支援機構',
  '日本政府観光局 JNTO 国際観光振興機構',
  'ジェトロ JETRO 日本貿易振興機構',
  '産総研 > 産業技術総合研究所',
  '理研 > 理化学研究所',
  '農研機構 > 農業・食品産業技術総合研究機構',
  '原子力機構 JAEA > 日本原子力研究開発機構',
  '防災科研 > 防災科学技術研究所',
  '国環研 > 国立環境研究所',
  '土研 > 土木研究所',
  '学振 JSPS > 日本学術振興会',
  'NEDO 新エネルギー・産業技術総合開発機構',
  'JOGMEC エネルギー・金属鉱物資源機構',
  'JAXA 宇宙航空研究開発機構',
  'JICA 国際協力機構',
  'JST 科学技術振興機構',
  'AMED 日本医療研究開発機構',
  'IPA 情報処理推進機構',
  'NICT 情報通信研究機構',
  'NIMS 物質・材料研究機構',
  'JAMSTEC 海洋研究開発機構',
  'QST 量子科学技術研究開発機構',
  'NITE 製品評価技術基盤機構',
  'PMDA 医薬品医療機器総合機構',
  'JASSO 日本学生支援機構',
  'JEED 高齢・障害・求職者雇用支援機構',
  'JSC 日本スポーツ振興センター',
  'ALIC 農畜産業振興機構',
  'ERCA 環境再生保全機構',
  'NEXI 日本貿易保険',
  'JBIC 国際協力銀行',
  'NHK 日本放送協会',
  // 国際機関と取り決め
  '国連 > 国際連合',
  'WHO 世界保健機関',
  'IAEA 国際原子力機関',
  'WFP 世界食糧計画',
  'FAO 国連食糧農業機関',
  'UNICEF ユニセフ 国連児童基金',
  'UNESCO ユネスコ 国連教育科学文化機関',
  'UNDP 国連開発計画',
  'UNHCR > 難民高等弁務官',
  'OECD 経済協力開発機構',
  'ILO 国際労働機関',
  'IMF 国際通貨基金',
  'WTO 世界貿易機関',
  'NATO 北大西洋条約機構',
  'ASEAN 東南アジア諸国連合',
  'EU 欧州連合',
  'ODA 政府開発援助',
  'EPA 経済連携協定',
  'FTA 自由貿易協定',
  'TPP 環太平洋パートナーシップ',
  // 会社・大学（支出先の名前は、登記の名前）
  'JR東日本 > 東日本旅客鉄道',
  'JR東海 > 東海旅客鉄道',
  'JR西日本 > 西日本旅客鉄道',
  'JR北海道 > 北海道旅客鉄道',
  'JR四国 > 四国旅客鉄道',
  'JR九州 > 九州旅客鉄道',
  'JR貨物 > 日本貨物鉄道',
  'NEXCO東日本 > 東日本高速道路',
  'NEXCO中日本 > 中日本高速道路',
  'NEXCO西日本 > 西日本高速道路',
  'NEC > 日本電気株式会社',
  '日本IBM > 日本アイ・ビー・エム',
  'ANA 全日空 > 全日本空輸',
  'JAL > 日本航空株式会社',
  '東電 > 東京電力',
  '関電 > 関西電力',
  '九電 > 九州電力',
  'ガス > 瓦斯',
  '東大 > 東京大学',
  '京大 > 京都大学',
  '阪大 > 大阪大学',
  '名大 > 名古屋大学',
  '九大 > 九州大学',
  '北大 > 北海道大学',
  '早大 > 早稲田大学',
  '慶大 > 慶応義塾'
];

interface Same {
  /** 打ったことばの中にさがす書き方（そろえた形。長い順：「手続きの」を「手続」＋「きの」と読まない） */
  from: readonly string[];
  /** 足して見る書き方（人に見せる形と、そろえた形） */
  to: readonly { as: string; fold: string }[];
}

const forms = (s: string): { as: string; fold: string }[] => s.split(' ').map(as => ({ as, fold: foldChars(as) }));

const GROUPS: readonly Same[] = SAME.map(line => {
  const [left = '', right] = line.split(' > ');
  const said = forms(left);
  return { from: said.map(f => f.fold).sort((a, b) => b.length - a.length), to: right ? forms(right) : said };
});

/** 右に書いた、正式な名前。その中の一部の字は、ほかのことばの略とは読まない（「東京大学」の「京大」） */
const FULL: readonly string[] = GROUPS.flatMap((g, i) => (SAME[i]?.includes(' > ') ? g.to.map(t => t.fold) : []));

const isLatin = (ch: string | undefined): boolean => ch !== undefined && ch >= 'a' && ch <= 'z';
const isDigit = (ch: string | undefined): boolean => ch !== undefined && ch >= '0' && ch <= '9';
/** となりあう2字が、どちらも英字か、どちらも数字か（そこは、語の切れ目ではない） */
const runsOn = (a: string | undefined, b: string | undefined): boolean => (isLatin(a) && isLatin(b)) || (isDigit(a) && isDigit(b));

/** そろえた文 text の at にある書き方 form が、英字か数字の続きの途中か（「EVENT」の「EV」、「FAIR」の「AI」） */
const midWord = (text: string, at: number, form: string): boolean => runsOn(text[at - 1], form[0]) || runsOn(form[form.length - 1], text[at + form.length]);

/** そろえた文 text の中の、書き方 form のはじめの場所（英字・数字の続きの途中は数えない）。無ければ -1 */
function placeOf(text: string, form: string): number {
  let at = text.indexOf(form);
  while (at >= 0 && midWord(text, at, form)) at = text.indexOf(form, at + 1);
  return at;
}

/** ことばの中の、ほかの書き方のあるところ */
interface Spot {
  at: number;
  end: number;
  to: Same['to'];
}

type Range = Pick<Spot, 'at' | 'end'>;
const overlaps = (a: Range, b: Range): boolean => a.at < b.end && b.at < a.end;
const covers = (a: Range, b: Range): boolean => a.at <= b.at && b.end <= a.end;

/** そろえたことば text の中の、ほかの書き方のあるところ（組ごとに、はじめの1か所）。重なるところは、長いほうを取る。前から順に返す */
function spotsIn(text: string): Spot[] {
  const full = FULL.flatMap(name => {
    const at = text.indexOf(name);
    return at < 0 ? [] : [{ at, end: at + name.length }];
  });
  const found = GROUPS.flatMap((g): Spot[] => {
    for (const form of g.from) {
      const at = placeOf(text, form);
      if (at >= 0) return [{ at, end: at + form.length, to: g.to.filter(t => t.fold !== form) }];
    }
    return [];
  }).sort((a, b) => b.end - b.at - (a.end - a.at));
  const kept: Spot[] = [];
  for (const s of found) if (!full.some(f => overlaps(f, s) && !covers(s, f)) && !kept.some(k => overlaps(k, s))) kept.push(s);
  return kept.sort((a, b) => a.at - b.at);
}

/** 読みかえた1か所：打ったことばの中の書き方と、足して見る書き方（「障がい」と「障害」） */
export interface Swap {
  said: string;
  as: string;
}

/** 打ったことばの、ほかの書き方1つ */
export interface Way {
  /** 人に見せる形（「障がい者スポーツ」なら「障害者スポーツ」） */
  text: string;
  /** くらべる形（foldText） */
  fold: string;
  swaps: readonly Swap[];
}

/** 1つのことばに足して見る書き方の数の上限（いくつもの組が重なったとき） */
const MAX_WAYS = 12;

const memo = new Map<string, readonly Way[]>();
const MEMO_MAX = 2000;

/**
 * ことば1つ（空白で区切った1語。打ったままでも、そろえた形でもよい）の、ほかの書き方。無ければ空。
 * 打ったことばを含む書き方と、ほかの書き方を含む書き方は入れない（短いほうでさがせば、もう当たっている：「手続」に「手続き」は足さない）
 */
export function waysOf(word: string): readonly Way[] {
  const known = memo.get(word);
  if (known) return known;
  const plain = word.normalize('NFKC');
  const text = foldChars(plain);
  let all: { text: string; swaps: Swap[] }[] = [{ text: plain, swaps: [] }];
  // そろえると字の数が変わることば（ごくまれな字）は、場所が合わないので読みかえない
  const spots = text.length === plain.length ? spotsIn(text) : [];
  // うしろから入れかえる（前の場所がずれない）
  for (const s of spots.reverse()) {
    const said = plain.slice(s.at, s.end);
    const swap = (w: (typeof all)[number], as: string): (typeof all)[number] => ({ text: w.text.slice(0, s.at) + as + w.text.slice(s.end), swaps: [{ said, as }, ...w.swaps] });
    all = all.flatMap(w => [w, ...s.to.map(t => swap(w, t.as))]).slice(0, MAX_WAYS + 1);
  }
  const own = foldText(word);
  const ways = all
    .slice(1)
    .map((w): Way => ({ ...w, fold: foldText(w.text) }))
    .filter(w => !w.fold.includes(own));
  const out = ways.filter((w, i) => !ways.some((o, k) => k !== i && w.fold.includes(o.fold) && (w.fold !== o.fold || k < i)));
  if (memo.size >= MEMO_MAX) memo.clear();
  memo.set(word, out);
  return out;
}

/** そろえた文 text に、ほかの書き方 way が入っているか */
export const hasWay = (text: string, way: Pick<Way, 'fold'>): boolean => placeOf(text, way.fold) >= 0;

/** そろえた文 text の at にある、ほかの書き方の終わり。英字・数字の続きの途中なら -1（当たりとしない） */
export const wayEnd = (text: string, at: number, way: Pick<Way, 'fold'>): number => (midWord(text, at, way.fold) ? -1 : at + way.fold.length);

/** そろえた文 text に、そろえたことば term が、打ったままか、ほかの書き方で入っているか */
export const holdsTerm = (text: string, term: string): boolean => text.includes(term) || waysOf(term).some(w => hasWay(text, w));

/**
 * 足して見た書き方 ways を、人に言う文（「「厚労省」は「厚生労働省」、「障がい」は「障害」でもさがしました。」）。無ければ ''。
 * typed は打ったことばの全部：言う順は打った順に、引くことばは打ったままの字で（全角の「（株）」は全角のまま）
 */
export function waysSaid(typed: string, ways: readonly Pick<Way, 'swaps'>[]): string {
  const said = new Map<string, Set<string>>();
  for (const { said: from, as } of ways.flatMap(w => w.swaps)) {
    const to = said.get(from) ?? new Set();
    said.set(from, to.add(as));
  }
  const plain = typed.normalize('NFKC');
  // 半角の濁点（「ﾄﾞ」）のように、そろえると字の数が変わるものがあれば、場所が合わないので、そろえた字で
  const own = (from: string, at: number): string => (at >= 0 && plain.length === typed.length ? typed.slice(at, at + from.length) : from);
  const rows = [...said].map(([from, to]) => ({ from, to, at: plain.indexOf(from) })).sort((a, b) => a.at - b.at);
  return rows.length ? `${rows.map(r => `「${own(r.from, r.at)}」は${[...r.to].map(t => `「${t}」`).join('')}`).join('、')}でもさがしました。` : '';
}

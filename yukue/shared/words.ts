/**
 * ことばでさがすときの決まり：文字のそろえ方と、同じことばとして当てる、ほかの書き方。
 * 画面（web の「さがす」・一覧・「AIに聞く」）と、AIの道具（server）が、同じものを使う。どれも純粋な関数。
 *
 *   ・打ったことばは、いつもそのままでさがす。SAME にあるほかの書き方は、それに足して見る（打ったことばで見つかるものは、減らない）
 *   ・ほかの書き方で当たったものがあれば、画面も道具も、その書き方を言う（「「厚労省」は「厚生労働省」でもさがしました。」：waysSaid）
 *   ・関係のない語の途中に、たまたま同じ字が入っているだけの所は、当たりに数えない（「京都」の「東京都」、「EV」の「event」：strayAt）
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

const isLower = (ch: string | undefined): boolean => ch !== undefined && /^[a-zａ-ｚ]/.test(ch);
const isUpper = (ch: string | undefined): boolean => ch !== undefined && /^[A-ZＡ-Ｚ]/.test(ch);
/**
 * もとの字（そろえる前）の before と after のあいだが、英字の続きの中の、語の切れ目か：小文字のあとの大文字（「OpenAI」の「n|A」）と、
 * 略語のあとの、大文字ではじまる語（「DXSaaS」の「X|Sa」。next は after のつぎの字）
 */
export const isCaseEdge = (before: string | undefined, after: string | undefined, next: string | undefined): boolean =>
  isUpper(after) && (isLower(before) || (isUpper(before) && isLower(next)));
const CASED = /[a-zａ-ｚ][A-ZＡ-Ｚ]|[A-ZＡ-Ｚ]{2}[a-zａ-ｚ]/;

/**
 * さがされる側の文を、くらべる形にそろえる（foldText）。大文字で語の切れ目を示した英語の名前（「OpenAI」）があれば、
 * 切れ目を空けた形（「open ai」）を、改行のあとに足す（そろえると大文字と小文字のちがいが消え、切れ目が分からなくなるので）
 */
export function searchText(s: string): string {
  const plain = foldText(s);
  if (!CASED.test(s)) return plain;
  let split = '';
  for (let i = 0; i < s.length; i++) split += (isCaseEdge(s[i - 1], s[i], s[i + 1]) ? ' ' : '') + s.charAt(i);
  return `${plain}\n${foldText(split)}`;
}

/**
 * 補助金の「従業員数」の記録のうち、さがす欄に入れるもの（「300名以下」）。「従業員数の制約なし」は条件ではないので入れない
 * （入れると、「従業員」「制約」でさがしたときに、ほとんどの補助金が当たる）
 */
export const staffLimit = (employees: string | null | undefined): string => (/(?:制約|制限)なし/.test(employees ?? '') ? '' : (employees ?? ''));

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
  '一人親 1人親 シングルマザー シングルファザー > ひとり親',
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
  '取引 取り引き',
  '取扱 取扱い 取り扱い',
  '取締 取締り 取締まり 取り締まり',
  '取決め 取り決め',
  '取調べ 取り調べ',
  '取消 取消し 取り消し',
  '貸付 貸付け 貸し付け',
  '貸出 貸出し 貸し出し',
  '借入 借入れ 借り入れ',
  '届出 届け出',
  '見積 見積り 見積もり',
  '積立 積立て 積み立て',
  '売上 売上げ 売り上げ',
  '買取 買取り 買い取り',
  '買入 買入れ 買い入れ',
  '売払 売払い 売り払い',
  '買物 買い物',
  '受取 受取り 受け取り',
  '振込 振込み 振り込み',
  '引取 引取り 引き取り',
  '引渡 引渡し 引き渡し',
  '引継 引継ぎ 引き継ぎ',
  '割当 割当て 割り当て',
  '申出 申し出',
  '申立 申立て 申し立て',
  '申入れ 申し入れ',
  '申合せ 申し合わせ',
  '持込 持込み 持ち込み',
  '持出 持出し 持ち出し',
  '借上げ 借り上げ',
  '打上げ 打ち上げ',
  '繰上 繰上げ 繰り上げ',
  '組替え 組み替え',
  '差止 差止め 差し止め',
  '据置 据置き 据え置き',
  '立替 立替え 立て替え',
  '立替払 立替払い 立て替え払い',
  '未払 未払い',
  '仕入 仕入れ',
  '手引 手引き',
  '読取 読取り 読み取り',
  '乗合 乗り合い',
  '立入 立入り 立ち入り',
  '下請 下請け',
  '建替 建替え 建て替え',
  '切替 切替え 切り替え',
  '組合せ 組合わせ 組み合わせ',
  '雇入れ 雇い入れ',
  '雇止め 雇い止め',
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
  'PC > パソコン',
  // 終わりの「ー」を書かない、技術の文書の書き方（短いほうで打てば、長いほうも、いつも見つかる）
  'コンピューター > コンピュータ',
  'サーバー > サーバ',
  'ユーザー > ユーザ',
  'ブラウザー > ブラウザ',
  'プロバイダー > プロバイダ',
  'プリンター > プリンタ',
  'スキャナー > スキャナ',
  'センサー > センサ',
  'レーダー > レーダ',
  'レーザー > レーザ',
  'カウンター > カウンタ',
  'エレベーター > エレベータ',
  'エスカレーター > エスカレータ',
  'ボイラー > ボイラ',
  'コンプレッサー > コンプレッサ',
  'インバーター > インバータ',
  'シミュレーター > シミュレータ',
  'ペースメーカー > ペースメーカ',
  'コーディネーター > コーディネータ',
  'テクノロジー > テクノロジ',
  'ライブラリー > ライブラリ',
  // 新聞などの「…ティー」と、国の資料の「…ティ」
  'セキュリティー > セキュリティ',
  'コミュニティー > コミュニティ',
  'モビリティー > モビリティ',
  'スマートシティー > スマートシティ',
  'ダイバーシティー > ダイバーシティ',
  'サステナビリティー > サステナビリティ',
  'アクセシビリティー > アクセシビリティ',
  '二酸化炭素 CO2',
  'PCB ポリ塩化ビフェニル',
  'PFAS > 有機フッ素化合物',
  'アスベスト 石綿',
  '熊 > クマ',
  'マネーロンダリング マネー・ローンダリング マネーローンダリング マネロン',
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
  // 内閣府の「フュージョンエネルギー・イノベーション戦略（核融合戦略）」
  '核融合 フュージョンエネルギー',
  // 法律の略称（e-Gov 法令検索が、略称として載せているもの）
  '入管法 > 出入国管理及び難民認定法',
  '独禁法 独占禁止法 私的独占の禁止及び公正取引の確保に関する法律',
  '取適法 中小受託取引適正化法 製造委託等に係る中小受託事業者に対する代金の支払の遅延等の防止に関する法律',
  '景表法 景品表示法 不当景品類及び不当表示防止法',
  '特定商取引法 > 特定商取引に関する法律',
  '公選法 > 公職選挙法',
  '警職法 > 警察官職務執行法',
  '道交法 > 道路交通法',
  '自賠法 > 自動車損害賠償保障法',
  '刑訴法 > 刑事訴訟法',
  '民訴法 > 民事訴訟法',
  '風営法 風適法 風俗営業等の規制及び業務の適正化等に関する法律',
  'ストーカー規制法 > ストーカー行為等の規制等に関する法律',
  '児童虐待防止法 > 児童虐待の防止等に関する法律',
  '労基法 > 労働基準法',
  '労組法 > 労働組合法',
  '安衛法 労安衛法 労働安全衛生法',
  '最賃法 > 最低賃金法',
  '労災法 労災保険法 労働者災害補償保険法',
  '労働者派遣法 > 労働者派遣事業の適正な運営の確保及び派遣労働者の保護等に関する法律',
  '育児・介護休業法 > 育児休業、介護休業等育児又は家族介護を行う労働者の福祉に関する法律',
  '男女雇用機会均等法 > 雇用の分野における男女の均等な機会及び待遇の確保等に関する法律',
  '障害者雇用促進法 > 障害者の雇用の促進等に関する法律',
  '高年齢者雇用安定法 > 高年齢者等の雇用の安定等に関する法律',
  '能開法 > 職業能力開発促進法',
  '障害者総合支援法 > 障害者の日常生活及び社会生活を総合的に支援するための法律',
  'バリアフリー法 > 高齢者、障害者等の移動等の円滑化の促進に関する法律',
  '健保法 > 健康保険法',
  '国保法 > 国民健康保険法',
  '感染症法 > 感染症の予防及び感染症の患者に対する医療に関する法律',
  '薬機法 医薬品医療機器等法 医薬品、医療機器等の品質、有効性及び安全性の確保等に関する法律',
  '食品ロス削減推進法 > 食品ロスの削減の推進に関する法律',
  '外為法 > 外国為替及び外国貿易法',
  '金商法 > 金融商品取引法',
  '個人情報保護法 > 個人情報の保護に関する法律',
  'マイナンバー法 番号法 行政手続における特定の個人を識別するための番号の利用等に関する法律',
  '住基法 > 住民基本台帳法',
  '公文書管理法 > 公文書等の管理に関する法律',
  '国公法 > 国家公務員法',
  '地公法 > 地方公務員法',
  '災対法 > 災害対策基本法',
  '建基法 > 建築基準法',
  '区分所有法 > 建物の区分所有等に関する法律',
  '空家特措法 > 空家等対策の推進に関する特別措置法',
  '廃掃法 廃棄物処理法 廃棄物の処理及び清掃に関する法律',
  '温対法 > 地球温暖化対策の推進に関する法律',
  '省エネ法 > エネルギーの使用の合理化及び非化石エネルギーへの転換等に関する法律',
  '再エネ特措法 再エネ特別措置法 再生可能エネルギー特措法 再生可能エネルギー特別措置法 再生可能エネルギー電気の利用の促進に関する特別措置法',
  '外来生物法 > 特定外来生物による生態系等に係る被害の防止に関する法律',
  // 制度の、ふだんの呼び方（「AIに聞く」の chat/life.ts の CALLED と同じ組）
  '失業保険 失業手当 > 失業給付 基本手当',
  '高校無償化 高校の無償化 高校授業料無償化 高校授業料の無償化 高校の授業料無償化 高校の授業料の無償化 > 高等学校等就学支援金',
  '大学無償化 大学の無償化 大学授業料無償化 大学授業料の無償化 大学の授業料無償化 大学の授業料の無償化 高等教育無償化 高等教育の無償化 > 高等教育の修学支援',
  '出産一時金 > 出産育児一時金',
  '母子手当 父子手当 母子家庭手当 父子家庭手当 > 児童扶養手当',
  '子ども手当 こども手当 子供手当 > 児童手当',
  '育休手当 育児休業手当 育休中の手当 育児休業中の手当 > 育児休業給付 育児休業等給付',
  '高額医療費 > 高額療養費',
  '高校就学支援金 高校の就学支援金 > 高等学校等就学支援金',
  '住宅確保給付金 > 住居確保給付金',
  '出生時育児休業給付金 出生時育児休業給付 > 育児休業等給付',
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

/* ---------- 関係のない語の途中 ---------- */

/**
 * 短いことばが、たまたま途中に入っている、関係のない語。1行が「さがすことば > それを含む、関係のない語」。
 * その語の中に当たっただけの所は、当たりに数えない（「京都」とさがして、「東京都」のものを出さない）。
 *   「|」のあとは、上の語を含むけれど、当たりに数える語（「都市」は「京都市」では数えず、「東京都市計画」では数える）。長いほうの語で決める
 * 入れるのは、だれが見ても関係のない語だけ。意味のつながる語（「電池」の「蓄電池」、「税」の「国税」、「学校」の「大学校」）は、当たりのまま。
 * 右の語は、関係のない語だと分かる所まで書けばよい（「理事」の「理事業」は、管理事業・処理事業・整理事業など）。
 * 数えたい所まで外さないように書く：カタカナとひらがなは同じ字としてくらべるので、助詞の続いた形も当たる（「シカナ」と書くと、「シカなど」も外れる）
 */
export const STRAY: readonly string[] = [
  // 都道府県
  '京都 > 東京都',
  '広島 > 北広島市',
  '長野 > 河内長野 長野原',
  '大分 > 大分類 増大分 拡大分',
  '三重 > 三重水素',
  // 市と区（ほかの市の名前の、終わりのほう）
  '津市 > 大津市 唐津市 焼津市 宮津市 海津市 沼津市 木更津市 君津市 富津市 魚津市 摂津市 中津市 草津市 江津市',
  '大津市 > 泉大津市',
  '広島市 > 東広島市 北広島市',
  '大阪市 > 東大阪市',
  '松山市 > 東松山市',
  '村山市 > 東村山市 武蔵村山市',
  '久留米市 > 東久留米市',
  '大和市 > 東大和市',
  '長野市 > 河内長野市',
  '狭山市 > 大阪狭山市',
  '関市 > 下関市 一関市',
  '光市 > 日光市 和光市',
  '八幡市 > 近江八幡市',
  '加茂市 > 美濃加茂市',
  '郡山市 > 大和郡山市',
  '太田市 > 常陸太田市',
  '大野市 > 豊後大野市',
  '佐野市 > 泉佐野市',
  '旭市 > 尾張旭市',
  '田原市 > 小田原市 大田原市',
  '田辺市 > 京田辺市',
  '港区 > 空港区 漁港区',
  // 国
  // 「タイン」などは、「向けたインフラ」「合わせたイベント」のように、「た」のあとに「イ」ではじまる語が続く形
  'タイ > スタイル タイム タイプ タイル タイトル タイミング タイアップ ネクタイ イタイイタイ タイピング データイ タイン タイノベーシ タイノベータ タイベント タイメージ タイラスト タイノシシ タイチゴ したい 知りたい | タイプロ',
  'インド > インドネシア インドア マインド ウインド ブラインド カインド ファインド',
  'イラン > サーベイランス アイランド ハイランド',
  // 大学・機関・団体の、短い呼び名
  '京大 > 東京大 中京大 帝京大 北京大',
  '東大 > 東大阪 東大和 東大寺 関東大 広東大',
  '北大 > 東北大 北大西洋 北大東',
  '理研 > 理研究 理研修',
  '学振 > 学振興',
  '土研 > 風土研',
  '東電 > 関東電 日東電 大東電',
  '関電 > 北関電 大関電',
  '職安 > 就職安定',
  '国保 > 全国保',
  '国連 > 全国連',
  '生保 > 生保全 生保護 生保険 生保健',
  '生協 > 生協会 生協議 生協力 生協定',
  '社協 > 会社協 公社協 神社協',
  // 漢字2字と3字
  '議会 > 協議会 審議会 評議会 会議会',
  '議員 > 協議員 審議員 評議員',
  '議事 > 会議事務',
  '国会 > 全国会 国会議 国会議事務 国会議決定 国会合 国会談 国会計 | 国会議員 国会議事 国会議案 国会議席 国会議論 国会議決',
  '国政 > 全国政 国政府 国政策',
  '国家 > 全国家庭 全国家計 全国家畜',
  '国土 > 全国土地 全国土木 全国土壌 全国土砂',
  '国道 > 全国道',
  '国税 > 全国税',
  '国産 > 全国産 中国産 韓国産 米国産 民国産 共和国産 外国産 各国産',
  '国体 > 全国体',
  '本社 > 日本社会',
  '本人 > 日本人',
  '日本人 > 日本人材 日本人事 日本人類 日本人間',
  '日本海 > 日本海洋 日本海事 日本海水 日本海難 日本海運 日本海員 日本海溝 日本海軍 日本海外 | 日本海水温',
  '社会 > 株式会社会 有限会社会 合同会社会',
  '人工 > 法人工',
  '人事 > 法人事 個人事 日本人事',
  '人流 > 法人流',
  '民生 > 民生活 | 民生活用',
  '学生 > 学生物',
  '化学 > 文化学 強化学',
  '大地 > 大地震',
  '文化財 > 文化財団',
  '理事 > 理事業 理事務 理事項',
  '行政 > 銀行政',
  '保育 > 確保育成',
  '防衛 > 予防衛生',
  '都市 > 京都市 都市町村 | 東京都市',
  '市政 > 都市政策',
  '土地 > 国土地理 国土地図 凍土地帯',
  '地区 > 地区画',
  '地形 > 産地形 街地形 団地形 宅地形',
  '用地 > 応用地質 用地域 用地上局',
  '立地 > 埋立地',
  '産地 > 産地域',
  '基地 > 基地局',
  '援助 > 支援助 支援助成',
  '通信 > 交通信',
  '物資 > 物資源 物資産',
  '物流 > 物流通',
  '出力 > 輸出力',
  '信用 > 通信用 送信用 受信用 配信用',
  '取締 > 取締役',
  '引取 > 取引取',
  '買入 > 購買入 売買入',
  '持出 > 維持出',
  '活用 > 生活用',
  '長寿 > 長寿命',
  '再開 > 再開発',
  '空気 > 航空気',
  '原発 > 原発性',
  '水銀 > 水銀行',
  '下水 > 地下水',
  '航空機 > 航空機関 | 航空機関連 航空機関係',
  // ほかの会社の名前の、終わりのほう
  '日本航空 > 中日本航空',
  '日本銀行 > 南日本銀行',
  // 漢字1字
  '米 > 久留米 久米 登米 米田 米沢 米子 米原 米代川',
  '家 > 国家 専門家 家畜 実業家 起業家 企業家 作家 画家 資産家 | 全国家庭 全国家計 全国家族',
  '車 > 電車 列車 歯車 風車 水車 車いす 車椅子',
  '酒 > 酒田 酒井 酒寄',
  '茶 > お茶の水 御茶ノ水 標茶 茶臼',
  '光 > 観光 日光 栄光',
  '核 > 結核 中核',
  '塩 > 塩原 塩竈 塩釜 塩竃 塩尻 塩谷 塩野 天塩 塩沢 塩見',
  '熊 > 熊本 熊谷 熊野 熊取 熊田 大熊 赤熊 熊沢 熊倉 熊建 熊平',
  '鹿 > 鹿児島 鹿島 鹿沼 鹿屋 鹿角 鹿部 鹿追 鹿足 鹿内 鹿本 鈴鹿 男鹿 牡鹿 山鹿 大鹿 鳴鹿',
  '馬 > 群馬 対馬 相馬 練馬 但馬 有馬 白馬 馬淵川 馬祖 馬込',
  '犬 > 犬山 犬飼',
  '猪 > 猪名川 猪苗代 猪原 猪俣 猪谷 猪口',
  // 英字（つづりの途中は、表に書かなくても数えない：strayAt。ここには、途中でも意味のつながる語があるものだけ。大文字だけの名前は、語の切れ目が字から分からない）
  'EV > eVTOL | PHEV HEV BEV FCEV',
  'DX > KDX | JAPANDX DXTRL DXHUB',
  'TV > TVE | CATV YTV',
  'ICU > Agriculture | NICU PICU',
  // かな
  'がん > がんばる がんばろ がんばろう がんばり がんばれ がんばっ スローガン ガンマ線 レールガン モルガン ミシガン ガンカモ ホクガン ウガンダ アフガン オルガン ガンダム',
  'うつ > うつくし うつわ うつのみや うつる うつす うつり ウツエ',
  'まち > リウマチ こまち',
  'みち > みちのく',
  'コメ > コメント コメディ',
  'パン > ジャパン パンフレ パンデミ スパン',
  'ガス > ガストロノ ラスベガス',
  'バス > ロバスト バスター バスケット キャンバス バスキュ エアバス | バスターミナル',
  'ダム > ノートルダム ロッテルダム アムステルダム アダムス ランダム マダム',
  'テロ > ステロイド ステロール プテロ ヘテロ アテローム テロワール',
  'ノロ > テクノロ のロー のロボ のロケ のロシ のログ のロジ のロス のロゴ のロビ のロン のロッ',
  'ヘリ > ヘリウム ヘリテ ヘリカル',
  'ネット > プラネット マグネット キャビネット ガーネット',
  'ペット > トヨペット カーペット ペットボトル トランペット',
  'センサ > センサス',
  'サーバ > サーバイオ',
  'パート > パートナー エキスパート アパート デパート',
  'ローン > ドローン クローン ローンダリング',
  'リース > リリース フリース',
  'スキー > ウイスキー ウィスキー リスキー スキーム アスキー',
  'インフル > インフルエンサー',
  'ネコ > エネコ セネコ ゼネコ キネコ かねこ',
  'イヌ > アイヌ コイヌマ',
  'クマ > くまもと くま川 メイクマン あぶくま タクマ クマヒラ テクマ スクマ ークマ ックマ ンクマ',
  'シカ > しかし しかない しかなく しかけ イシカワ エシカル シカゴ バシカメ',
  'サル > コンサル バーサル サルモネラ',
  'アジ > アジア アジェンダ アジャ',
  'エビ > エビデン エビス',
  'カニ > メカニ アフリカに スリランカに らかに やかに ずかに ほかに なかに いかに'
];

const isLatin = (ch: string | undefined): boolean => ch !== undefined && ch >= 'a' && ch <= 'z';
const isDigit = (ch: string | undefined): boolean => ch !== undefined && ch >= '0' && ch <= '9';

/** 表の1行を、そろえた形で。long は、長い順 */
interface Row {
  word: string;
  long: readonly { fold: string; stray: boolean }[];
}
const ROWS: readonly Row[] = STRAY.map(line => {
  const [word = '', rest = ''] = line.split(' > ');
  const [bad = '', good = ''] = rest.split(' | ');
  const of = (list: string, stray: boolean): Row['long'][number][] => list.split(' ').filter(Boolean).map(w => ({ fold: foldChars(w), stray }));
  return { word: foldChars(word), long: [...of(bad, true), ...of(good, false)].sort((a, b) => b.fold.length - a.fold.length) };
});

/** 見る語：当たった場所から shift 字ずれた所に fold があれば、関係のない語の途中（stray）か、それでも数える語 */
interface Guard {
  fold: string;
  shift: number;
  stray: boolean;
}

/** ことばごとの、当たりを確かめる決まり */
interface Checks {
  /** 表の語が入っている所ごとに、見る語（長い順） */
  guards: readonly (readonly Guard[])[];
  /** はじめの英字が3字まで：語のはじめでだけ当てる（「ANA」は「kanagawa」に当てない）。4字からは、どこでも（「soft」は「Microsoft」に当てる） */
  head: boolean;
  /** 終わりの英字が2字まで：語の終わりでだけ当てる（「EV」は「event」に当てない。「SDG」は「SDGs」に当てる） */
  tail: boolean;
}

/** 一度調べたことばを覚えておく数の上限（ここの2つの表で） */
const MEMO_MAX = 2000;
const checksMemo = new Map<string, Checks>();

function checksOf(term: string): Checks {
  const known = checksMemo.get(term);
  if (known) return known;
  const guards: Guard[][] = [];
  for (const { word, long } of ROWS) {
    for (let at = term.indexOf(word); at >= 0; at = term.indexOf(word, at + 1)) {
      const near: Guard[] = [];
      let own = false;
      for (const { fold, stray } of long) {
        for (let o = fold.indexOf(word); o >= 0; o = fold.indexOf(word, o + 1)) {
          const shift = at - o;
          // ことばの字と食いちがう語は、当たった所にあるはずがない
          if ([...fold].some((ch, i) => (term[shift + i] ?? ch) !== ch)) continue;
          if (shift >= 0 && shift + fold.length <= term.length) own = true;
          else near.push({ fold, shift, stray });
        }
      }
      // ことばそのものが、その語を含む（「東京都庁」の「東京都」）：打った人が書いたとおりの語なので、確かめない
      if (!own && near.length) guards.push(near);
    }
  }
  const first = /^[a-z]*/.exec(term)?.[0].length ?? 0;
  const last = /[a-z]*$/.exec(term)?.[0].length ?? 0;
  const checks: Checks = { guards, head: first >= 1 && first <= 3, tail: last >= 1 && last <= 2 };
  if (checksMemo.size >= MEMO_MAX) checksMemo.clear();
  checksMemo.set(term, checks);
  return checks;
}

/** 文の中の、はじめと終わりの場所 */
export interface Span {
  from: number;
  to: number;
}

/**
 * そろえた文 text の at にあることば term（そろえた形）が、関係のない語の途中に、たまたま入っているだけなら、その語のある所。当たりなら null。
 * 英字は、短いことばだけ、つづりの途中を見る（Checks）。edge は、英字の続きの中でも語の切れ目になる所（もとの字で大文字が始まる所。isCaseEdge）
 */
export function strayAt(text: string, at: number, term: string, edge?: (i: number) => boolean): Span | null {
  const { guards, head, tail } = checksOf(term);
  let kin = false;
  for (const near of guards) {
    const hit = near.find(g => at + g.shift >= 0 && text.startsWith(g.fold, at + g.shift));
    if (hit?.stray) return { from: at + hit.shift, to: at + hit.shift + hit.fold.length };
    if (hit) kin = true;
  }
  if (kin || (!head && !tail)) return null;
  let from = at;
  let to = at + term.length;
  if (head) while (isLatin(text[from - 1]) && !edge?.(from)) from--;
  // 複数の「s」は、つづりの続きに数えない（「EVs」）
  if (tail && !(text[to] === 's' && !isLatin(text[to + 1]))) while (isLatin(text[to]) && !edge?.(to)) to++;
  return from < at || to > at + term.length ? { from, to } : null;
}

/** そろえた文 text の中で、ことば term に当たる所のはじめ（from から先。関係のない語の途中は数えない）。無ければ -1 */
export function placeOfTerm(text: string, term: string, from = 0): number {
  let at = text.indexOf(term, from);
  while (at >= 0 && strayAt(text, at, term)) at = text.indexOf(term, at + 1);
  return at;
}

/** そろえた文 text に、ことば term が、打ったままの形で入っているか（関係のない語の途中は数えない） */
export const hasWord = (text: string, term: string): boolean => placeOfTerm(text, term) >= 0;

/* ---------- ほかの書き方をさがす ---------- */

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

/** となりあう2字が、どちらも英字か、どちらも数字か（そこは、語の切れ目ではない） */
const runsOn = (a: string | undefined, b: string | undefined): boolean => (isLatin(a) && isLatin(b)) || (isDigit(a) && isDigit(b));

/** そろえた文 text の at にある書き方 form が、英字か数字の続きの途中か（「EVENT」の「EV」、「FAIR」の「AI」） */
const midWord = (text: string, at: number, form: string, edge?: (i: number) => boolean): boolean =>
  (runsOn(text[at - 1], form[0]) && !edge?.(at)) || (runsOn(form[form.length - 1], text[at + form.length]) && !edge?.(at + form.length));

/** そろえた文 text の中の、書き方 form のはじめの場所（英字・数字の続きの途中と、関係のない語の途中は数えない）。無ければ -1 */
function placeOf(text: string, form: string): number {
  let at = text.indexOf(form);
  while (at >= 0 && (midWord(text, at, form) || strayAt(text, at, form))) at = text.indexOf(form, at + 1);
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

/** そろえた文 text の at にある、ほかの書き方の終わり。英字・数字の続きの途中か、関係のない語の途中なら -1（当たりとしない） */
export const wayEnd = (text: string, at: number, way: Pick<Way, 'fold'>, edge?: (i: number) => boolean): number =>
  midWord(text, at, way.fold, edge) || strayAt(text, at, way.fold, edge) ? -1 : at + way.fold.length;

/** そろえた文 text に、そろえたことば term が、打ったままか、ほかの書き方で入っているか */
export const holdsTerm = (text: string, term: string): boolean => hasWord(text, term) || waysOf(term).some(w => hasWay(text, w));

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

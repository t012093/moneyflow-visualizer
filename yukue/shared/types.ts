/**
 * ゆくえ：収集システム（collector）と画面（web）が共有するデータの型。
 * yukue/data 以下の JSON は、すべてここの型に従う。
 *
 * Node の型除去（--experimental-strip-types 相当）でそのまま読めるよう、
 * 型と interface だけを置く（enum や namespace は使わない）。
 */

/** 分野。図・一覧・チャットで同じ色を使う。'whole' は予算全体・税。 */
export type ThemeId = 'social' | 'debt' | 'local' | 'defense' | 'infra' | 'edu' | 'industry' | 'other' | 'whole';

export interface Theme {
  name: string;
  /** CSS のカスタムプロパティ名（例：--t1） */
  c: string;
}

/* ---------- 政策の動き ---------- */

/** 動きの種類。'news' は、どれにも当てはまらない発表。 */
export type UpdateType = 'law' | 'budget' | 'tax' | 'system' | 'grant' | 'news';

export interface SourceLink {
  name: string;
  url: string;
}

/** いまの段階。steps[index] が現在地。label は画面に出す言い方。 */
export interface Stage {
  steps: string[];
  index: number;
  label: string;
}

export interface UpdateItem {
  /** 安定したID。収集元ごとに `${sourceId}:${key}` */
  id: string;
  /** 出来事の日付（日本時間、YYYY-MM-DD） */
  date: string;
  type: UpdateType;
  theme: ThemeId;
  /** 画面に出す題 */
  title: string;
  /** 発表元の題（title を書き直したとき） */
  originalTitle?: string;
  /** 1〜2文の要約 */
  summary: string;
  /** 担当・発表元 */
  ministry: string;
  /** 金額（「6,519億円」のような表示用の文字列） */
  amount?: string;
  stage?: Stage;
  /** 締切（補助金・意見募集。YYYY-MM-DD） */
  deadline?: string;
  /** 何が変わる／だれに関係／いつから。人かAIが書いたときだけ入る */
  qa?: { what: string; who: string; when: string };
  /** 変わることを、1つずつ（いくらから、いくらに）。人が書いたときだけ入る（data/updates/curated.json） */
  changes?: Change[];
  /** 一次情報 */
  links: SourceLink[];
  /** 収集元のID（collector/src/sources/registry.ts） */
  sourceId: string;
  /** 最初に見つけた日時（ISO 8601） */
  firstSeen: string;
  /** 重要度 0〜100。「きょうの動き」と並び順に使う */
  importance: number;
  /** 人事・入札・会見など。既定の一覧からは外す */
  noise?: boolean;
  /** だれが整えたか：人（curated）／AI（ai）／規則（rules） */
  enriched: 'curated' | 'ai' | 'rules';
  /**
   * AIによる整形を試して、AIの文を使わなかった日時（ISO 8601）。AIの文に、日がたつと正しくなくなる言い方があったか、
   * です・ますで書かれていなかったとき（enriched は rules のまま）。入っていれば、この日時から3日のあいだ（collector の ENRICH_RETRY_DAYS）、
   * AIによる整形をやり直さない。題か段階が変われば外す（国会の議案は、日付が変わったときも外す）
   */
  enrichChecked?: string;
  /** 発表ページに付いていた資料（PDF・Excel など）。多いときは先頭から12件 */
  docs?: DocLink[];
  /** docs を確かめた日時（ISO 8601）。資料がなかったときも入る（取り直さないため） */
  docsChecked?: string;
  /** AIが資料から作ったポイント。どの資料の何ページの、どの文にもとづくかを必ず持つ */
  points?: DocPoint[];
  /** points を作ろうとした日時（ISO 8601）。作れなかったときも入る（やり直さないため） */
  pointsChecked?: string;
  /**
   * 閣議案件だけ：首相官邸の閣議案件のページで、その案件が載っていた欄の見出し（「一般案件」「国会提出案件」「法律案」「政令」
   * 「公布（法律）」「人事」「配布」など、ページに書かれているまま）。閣議での扱いと段階は、これと mark から決める。
   * 欄を保存する前に集めた項目で、ページを読み直せなかったものには入らない
   */
  section?: string;
  /** 閣議案件だけ：案件名のあとの印（（決定）（了解）（報告））。印のない案件（配布の欄の資料など）には入らない */
  mark?: '決定' | '了解' | '報告';
}

/**
 * いつから。on・month・fy・by・none の、どれか1つだけを書く（and・until・note は、それに添える）。
 * 「あと何日」「始まっています」は書かない（画面が、きょうの日付から出す）
 */
export interface ChangeStart {
  /** 始まる日（YYYY-MM-DD） */
  on?: string;
  /** on のほかに、もう1つある日（統一地方選の、2つ目の投票日） */
  and?: string;
  /** 始まる月（YYYY-MM） */
  month?: string;
  /** 始まる年度（2027 なら、2027年4月から） */
  fy?: number;
  /** この日までに始まる（YYYY-MM-DD。法律が「公布の日から6か月以内」のように決めているときの、いちばん遅い日） */
  by?: string;
  /** 日付が無いとき：これから決まる（未定）か、資料に書かれていない（記載なし） */
  none?: '未定' | '記載なし';
  /** 終わる日（YYYY-MM-DD）。期間が決まっているものだけ */
  until?: string;
  /** 日付に添える、短いことば（「別の法律で決めます」） */
  note?: string;
}

/** 開いたときに読む1項目。k は見出し（「たとえば」「守らないと」）。文（v）か、名前と額の並び（list）のどちらかを書く */
export interface ChangeFact {
  k: string;
  v?: string;
  list?: { name: string; v: string }[];
}

/**
 * 変わること1つ。法律・政府の案・議員の案で、何が、いくらから、いくらになるか。
 * 人が、法律の本文や府省の資料で確かめて書く（data/updates/curated.json。書き方は docs/derive.md）
 */
export interface Change {
  /** 何のことか。ふだんのことばで（「飲食料品の消費税」） */
  name: string;
  /**
   * ほかの呼び方（「議員定数」「EVの重量税」）。画面には並べない。「さがす」・「AIに聞く」・AIのサーバーが、聞かれたことばを当てるのに使う。
   * 中身がちがうものの名前は書かない（旧姓を使える場面を広げる案に「夫婦別姓」と書かない）
   */
  aka?: string[];
  /** 関係する人を、短く（「食料品を買う、すべての人。」） */
  who?: string;
  start?: ChangeStart;
  /** 変わる前（「8%」）。新しくつくるものには、書かない */
  from?: string;
  /** 変わったあと（「1%」）。数でないものは、短い句で（「防ぐ方法をすぐに伝えることを、警察官の義務に」） */
  to: string;
  /** to の上に付ける札。書かなければ「新しく」（from があるときは、札を付けない） */
  label?: string;
  /** to の下に添える1行（「酒と外食は、10%のままです」） */
  note?: string;
  /** この変更の、何が変わる／だれに関係／いつから。動き（UpdateItem）の変更が1つだけなら書かない（動きの qa を使う） */
  qa?: { what: string; who?: string; when: string };
  /** 3つの答えのあとに並べるもの */
  more?: ChangeFact[];
  /** 1行だけで並べるときの、まとまりの見出し（「公務員などの給与」）。書かなければ、1件ずつの行で出す */
  group?: string;
  /** ページのいちばん上に出す文（「食料品の消費税は、2027年4月から1%です。」）。暮らしに広くかかわるものだけに書く */
  lead?: string;
  /** 公式の本文や資料で確かめた日（YYYY-MM-DD） */
  checked: string;
}

/** 資料の種類。画面の印と、読み方の切り替えに使う */
export type DocKind = 'pdf' | 'sheet' | 'csv' | 'zip' | 'doc' | 'slide' | 'other';

export interface DocLink {
  title: string;
  url: string;
  kind: DocKind;
}

export interface DocPoint {
  /** ポイントの文（1〜2文） */
  text: string;
  /** docs の何番目の資料か（0始まり） */
  doc: number;
  /** ページ（1始まり）。ページのない資料は null */
  page: number | null;
  /** 根拠にした元の文（資料からそのまま抜き出したもの） */
  quote: string;
}

export interface UpdatesFile {
  generatedAt: string;
  items: UpdateItem[];
}

export interface Briefing {
  date: string;
  generatedAt: string;
  method: 'curated' | 'ai' | 'rules';
  items: { id: string; text: string }[];
}

export interface CalendarEntry {
  /** 並べ替え用（YYYY-MM-DD。日付が決まっていないものは月末など） */
  date: string;
  /** 表示用（「12.14 月」「12月下旬」） */
  when: string;
  title: string;
  note: string;
  /** 関連する動きのID */
  updateId?: string;
}

/* ---------- 予算（お金の流れ） ---------- */

/**
 * 正確な金額（億円）：今年度の当初予算と、前年度の当初予算。前年度からの増減は、この2つの差だけで出す
 * （v や推移は兆円に丸めた値なので、2つの差は公表の増減とずれることがある）。
 * 資料の単位のまま億円に直した値で、千円単位の表からとった行は小数第5位まで、百万円単位の表からとった行は小数第2位まで持つ。
 * oku を億円に四捨五入し、それを兆円の小数第2位に四捨五入すると、その項目の v になる（読み込みで確かめる）。
 * 資料の表・行と、資料の「比較増△減」の欄との照合は yukue/docs/budget-sources.md
 */
export interface ExactAmount {
  /** 今年度の当初予算（億円） */
  oku: number;
  /** 前年度の当初予算（億円）。資料の前年度の欄のうち「当初」の値（補正後の値ではない） */
  okuPrev: number;
  /** 2つの金額をとった資料（BudgetFile.sources の id） */
  src: string;
  /** 資料の中の場所（ページ、表、行、単位） */
  where: string;
}

export interface FlowSource {
  id: string;
  name: string;
  short?: string;
  /** 兆円 */
  v: number;
  tax?: boolean;
  alias?: string[];
  trend?: number[];
  desc: string;
  /** 使いみちが法律で決まっている財源だけ：その決まりを言う文と、出典（BudgetFile.sources の id） */
  rule?: { text: string; src: string };
  /** 正確な金額と前年度の当初予算 */
  exact?: ExactAmount;
}

export interface DrillItem {
  id: string;
  name: string;
  v: number;
  desc: string;
  /** 行政事業レビューの「主要経費」の名前。この内訳に入る事業をさがすのに使う */
  cats?: string[];
  /** 出典（BudgetFile.sources の id） */
  src?: string;
  /** 正確な金額と前年度の当初予算。資料に前年度の金額がない内訳にはない（増減を出さない） */
  exact?: ExactAmount;
}

/** 予算の数字の出典 */
export interface BudgetSource {
  id: string;
  name: string;
  url: string;
  /** 資料の中の場所（「3ページ 主要経費別内訳」など） */
  where?: string;
}

export interface FlowUse {
  id: string;
  name: string;
  short?: string;
  long: string;
  v: number;
  theme: ThemeId;
  desc: string;
  trend?: number[];
  drill?: { items: DrillItem[] };
  /** 出典（BudgetFile.sources の id） */
  src?: string;
  /** 正確な金額と前年度の当初予算。いくつかの主要経費をまとめた分野（産業・エネルギー、その他）は、その行の合計 */
  exact?: ExactAmount;
}

export interface BudgetFile {
  fy: {
    label: string;
    west: string;
    kind: string;
    total: number;
    pop: number;
    popNote: string;
    years: number[];
    trend: number[];
    poolDesc: string;
    lifeNote: string;
    /** lifeNote（予算のいま）の出典（sources の id）。書いてあることごとに、その資料を並べる */
    lifeSrc?: string[];
    capRoot: string;
    capDrill: string;
    srcShort: string;
    srcDrill: string;
    srcChip: string;
    dataNote: string;
    /** 一般会計の総額の正確な金額と前年度の当初予算 */
    exact?: ExactAmount;
  };
  themes: Record<ThemeId, Theme>;
  src: FlowSource[];
  use: FlowUse[];
  life: { k: string; d: string; s: '' | 'done' | 'now' }[];
  tiles: { label: string; value: string; unit: string; delta: string; series: number[] }[];
  /** 数字の出典。use[].src と drill.items[].src がここを指す */
  sources?: BudgetSource[];
}

/* ---------- 制度 ---------- */

export type Audience = 'family' | 'person' | 'biz' | 'npo' | 'local';

export interface ProgramApply {
  where: string;
  whereNote: string;
  url: string;
  urlName?: string;
  needs: { id: string; name: string; note: string }[];
  draft: null | {
    q1: string;
    q1ph: string;
    q2: string;
    q2ph: string;
    parts: { id: string; name: string }[];
  };
}

/** 締切より前に済ませる手順の期限（Program.cutoffs） */
export interface ProgramCutoff {
  /** 期限（YYYY-MM-DD）。この日まで受け付ける。締切（deadline）より後にはならない */
  date: string;
  /** 何をするか。公式ページの言い方で、短く（「事業支援計画書（様式4）の発行依頼」）。画面では「〜 あと1日」「〜は12月4日で締め切られました」と使う */
  what: string;
}

/** 人が整えた制度。設定に合うかどうかは、rules を web 側（src/lib/match.ts）が読んで決める。出典は yukue/docs/programs-sources.md */
export interface Program {
  id: string;
  name: string;
  /**
   * この制度の、ほかの呼び方（前の名前、ふだんの呼び方、略した名前）。さがすときと、AIに聞くの答えで、この制度のことだと読んでよいものだけ。
   * 似た名前の、ちがう制度は入れない（nameNote に書く）
   */
  aka?: string[];
  /** 名前についての説明の1文：前の名前、よく使われる呼び方、似た名前のちがう制度。公式ページで確かめたことだけ */
  nameNote?: string;
  kind: string;
  aud: Audience[];
  theme: ThemeId;
  amt: string;
  amtNote: string;
  who: string;
  /** どんなときに使う制度か。ふだんのことばで、「〜とき」で終わる（「仕事以外の病気やけがで、仕事を休んだとき」）。だれが使えるかは who と criteria に */
  scene?: string;
  /** 一覧の行に出す短い言い方。無ければ、元の文（name・amt・who・statusText）をそのまま出す */
  short?: ProgramShort;
  by: string;
  /**
   * 受付の状態。open：受付中／soon：これから（受付の前、または日程の発表待ち）／always：通年／
   * closed：この年度（この回）の受付は終わった（次の受付は未発表）。くわしい言い方は statusText
   */
  status: 'open' | 'soon' | 'always' | 'closed';
  statusText: string;
  link: SourceLink;
  apply?: ProgramApply;
  /** 公式ページに書かれている対象の条件（そのままに近い言い方で、箇条書き） */
  criteria?: string[];
  /** 設定と見くらべるための条件。すべて合えば「対象の可能性が高い」 */
  rules?: ProgramRule[];
  /** 設定では分からないので、本人がたしかめること（「加入していた期間が足りているか」） */
  confirm?: string[];
  /** 条件に合う人でも、使えるのは特定のときだけの制度（高額療養費など）。そのときの説明 */
  whenNote?: string;
  /** 締切（YYYY-MM-DD）。通年の制度にはない */
  deadline?: string;
  /**
   * 締切より前に済ませないと申請できなくなる手順と、その期限（商工会・商工会議所への書類の発行依頼など）。
   * 公式ページに日付が書かれているものだけ。読めないものが1つでもあれば、その制度は出さない（手順の期限を落として見せないため）
   */
  cutoffs?: ProgramCutoff[];
  /** 金額や条件のもとにした公式ページ */
  sources?: SourceLink[];
  /** 公式ページで中身を確かめた日（YYYY-MM-DD） */
  checkedAt?: string;
  /** ホームの「使える制度をさがす」に出すとき：どの組か（g）と、組の中の順（o。小さいほど先）。組は web/src/lib/homePrograms.ts */
  home?: ProgramHome;
}

export interface ProgramHome {
  g: 'life' | 'work' | 'biz';
  o: number;
}

/**
 * 制度の、一覧の行（制度をさがす・マイページ・ウォッチ・ホーム）に出す短い言い方。1、2行で読めるように、元の文から選んで短くしたもの。
 * 元の文に無いことは書かない（数は元の文にあるものだけ：web/src/lib/programs.real.test.ts が確かめる）。使えるかどうかを分ける条件は落とさない。
 * くわしい所（行の「くわしく」・申請の準備）とチャットの答えは、いつも元の文を使う
 */
export interface ProgramShort {
  /** 名前（「持続化補助金（一般型）」） */
  name?: string;
  /** 金額（「年45万7,200円まで」） */
  amt?: string;
  /** だれのためのものか（「高校などに通う生徒。金額は、私立の場合の上限」） */
  who?: string;
  /** 締切の日が無い制度の、いつ：ひとこと（「通年」「春と秋」）と、その説明（「生まれて15日以内」） */
  when?: string;
  whenText?: string;
}

/**
 * 設定（マイページ）の1項目と見くらべる条件。公式の要件を、設定で見られる範囲に簡単にしたもの。
 * field と値の名前は、画面の設定項目（yukue/web/src/content.ts の KIDS・KOYO・WORK・INCOME・BFORM・AIMS・INDUSTRY・OFORM）に合わせる。
 */
export interface ProgramRule {
  field: 'kids' | 'koyo' | 'work' | 'income' | 'bform' | 'staff' | 'years' | 'aims' | 'industry' | 'oform';
  /** 設定の値がこのどれかなら合う（kids・aims は、どれか1つでも入っていれば合う） */
  anyOf?: string[];
  /** 数の下限（staff：従業員が1人以上なら min: 1）。max と両方あれば、その間に入っていれば合う */
  min?: number;
  /** 数の上限（staff：従業員の数、years：創業からの年数） */
  max?: number;
  /** 合ったときの理由（「高校生年代までの子どもがいる」） */
  yes: string;
  /** 合わなかったときの理由（「高校生年代までの子どもを育てている世帯が対象」） */
  no: string;
  /** 設定が未入力のときに、たしかめること（「子どもの年齢」） */
  ask: string;
  /** 合わなかったときの扱い。既定は「対象外の見込み」。later は「あとで対象になる」 */
  otherwise?: 'no' | 'later' | 'maybe';
}

/**
 * Jグランツの公開APIから取った補助金。取った時点で受付中だったもの。
 * あとで締切を過ぎたものも、次に取り直すまでは残る。受付中かどうかは、読む側が start と end を今日の日付とくらべて決める。
 */
export interface JGrant {
  id: string;
  title: string;
  /** 対象地域（「全国」「東京都」など） */
  area: string;
  /** 補助上限額（円）。不明なら null */
  maxAmount: number | null;
  /** 受付開始・終了（日本時間、YYYY-MM-DD） */
  start: string | null;
  end: string | null;
  /** 対象の従業員規模（APIの表記のまま） */
  employees: string | null;
  url: string;
  /**
   * 新しく申し込めない窓口：採択のあとの手続き（交付申請・実績報告・各種の報告や届・請求）、公募の終わった補助金（あとの手続きのために
   * 窓口だけが開いている）、練習用。題の言葉と、説明文を読んで確かめた表から、収集システムが付ける（collector/src/sources/jgrants.ts）。
   * ないときは公募として扱ってよい
   */
  procedure?: boolean;
}

export interface JGrantsFile {
  generatedAt: string;
  items: JGrant[];
}

/* ---------- 収集の記録 ---------- */

export interface SourceStatus {
  id: string;
  name: string;
  /** 取り方：rss / api / html / file（CSVなどの一括ダウンロード） */
  kind: 'rss' | 'api' | 'html' | 'file';
  url: string;
  ok: boolean;
  /** 取得した件数／新しく加わった件数 */
  fetched: number;
  added: number;
  /** 前回から中身が変わっていなかったので、読み込みを省いた（このとき fetched は0） */
  unchanged?: boolean;
  /** 失敗したときの理由 */
  error?: string;
  ms: number;
  /** この情報源を最後に確かめた日時（一部の情報源だけを実行した回は、ほかの情報源は前の記録のまま残る） */
  checkedAt?: string;
  /** 続けて失敗している回数（成功すると0に戻る） */
  failures?: number;
  /** 最後に成功した日時 */
  lastOk?: string;
  /**
   * manual：人が手で取り込むデータ（毎週の自動実行では取りに行かない）。
   * 記録には成功した取り込みだけが残るので、ok は前回の取り込みの結果、lastOk が最後に取り込んだ日時になる
   */
  refresh?: 'manual';
  /**
   * 定例の発表だけを届けると登録した情報源（大臣会見のフィードなど。収集システムの登録の routine）。
   * 定例の発表しか届いていなくても、そのとおりなので、収集のまとめの注意にも、画面の「定例の発表だけ」にもしない
   */
  routine?: true;
  /**
   * 最後に取り込みに成功したあと、手元にある件数（runs/datasets.json だけ）。
   * 行政事業レビューは事業（projects）と支出先の法人（payees）、データの目録はデータセット（datasets）。
   * 取り込みに失敗した回も、前の数のまま残る
   */
  held?: { projects?: number; payees?: number; datasets?: number };
}

export interface RunReport {
  startedAt: string;
  finishedAt: string;
  sources: SourceStatus[];
  totals: { fetched: number; added: number; items: number };
}

/* ---------- 案件（時間をかけて進むもの。ウォッチの単位） ---------- */

export interface MatterEvent {
  /** YYYY-MM-DD。日が分からないときは YYYY-MM */
  date: string;
  /** steps の何番目の段階で起きたか */
  at: number;
  text: string;
  /** もとになった動きのID */
  updateId?: string;
  links?: SourceLink[];
}

/** まだ決まっていないこと。発表にもとづくものだけを持つ */
export interface OpenPoint {
  /** 何が決まっていないか（「規模（総額）」） */
  q: string;
  /** 段階の線の上に出す短い名前（「規模」） */
  s: string;
  /** steps の何番目の段階で決まる見込みか */
  at: number;
  /** said：発表で「未定」とされている ／ silent：発表に書かれていない */
  basis: 'said' | 'silent';
  /** 発表の中の元の言葉 */
  quote?: string;
  /** 分かる時期の目安 */
  due?: string;
  /** だれが書いたか */
  by: 'curated' | 'ai';
}

export interface MatterNext {
  /** steps の何番目の段階か */
  at: number;
  /** 時期（「日程は未公表」「例年は12月下旬」） */
  when: string;
  /**
   * これより先には起きない日（2026-12-31）：目安の時期（「例年は12月下旬」）なら、その時期の終わり。時期が分からなければ、属する年度の終わりなど。
   * 過ぎたら、これからの予定としては出さない。人が書いた案件には必ず書く
   */
  until?: string;
  /** 段階の線の上に出す短い言い方 */
  s?: string;
  /** 何が起きるか（「政府案の閣議決定」） */
  what: string;
  note?: string;
}

export interface Matter {
  /** 国会の議案は動きと同じID（gian:...）。人が定義したものは m:... */
  id: string;
  title: string;
  type: Exclude<UpdateType, 'news'>;
  theme: ThemeId;
  steps: string[];
  /** 着いた段階（steps の何番目か）。まだ着いていない段階へ向けた出来事は、その段階（cur より先）に置く */
  cur: number;
  /** 審議が止まった法案の、公式の審議状況のことば（「本院議了」「撤回」）。収集システムが議案の一覧の審議状況から付ける。動いている案件には無い */
  stop?: string;
  amount?: string;
  summary?: string;
  qa?: { what: string; who: string; when: string };
  /** 古い順 */
  events: MatterEvent[];
  open?: OpenPoint[];
  next?: MatterNext;
  links: SourceLink[];
  /** この案件に関係する動きのID（新しい順） */
  updateIds: string[];
  /** bill：国会の議案から自動で組み立てた ／ curated：人が定義し、動きを自動でひも付けた */
  origin: 'bill' | 'curated';
  /** いま動いている案件として、ウォッチの候補に出す */
  top?: boolean;
  /** いちばん新しい出来事の日付（YYYY-MM-DD） */
  updatedAt: string;
}

/** 国会の会期。人が、衆議院の「国会会期一覧」から写す（data/matters/curated.json の sessions） */
export interface DietSession {
  /** 国会の回次（222）。法案の案件のID（gian:kaku-222-1）の、まん中の番号と同じ */
  no: number;
  /** 国会の種類（一覧の書き方のまま）。画面と答えでは、ふだんのことば（「通常国会」「臨時国会」「特別国会」）で言う */
  kind?: '常会' | '臨時会' | '特別会';
  /** 召集の日（YYYY-MM-DD） */
  from: string;
  /** 会期の終わりの日（YYYY-MM-DD）。開いているあいだに延長されたら、書き直す */
  to: string;
}

export interface MattersFile {
  /** 国会の議案の記録を読んだ日時。案件を組み立て直しただけでは、進めない（法律と法案の記録が、いつまでのものかとして画面に出す） */
  generatedAt: string;
  /** 国会の会期。新しいものから */
  sessions?: DietSession[];
  items: Matter[];
}

/* ---------- 行政事業レビュー（事業ごとの予算・執行・支出先） ---------- */

/** 一覧と検索のための軽い索引。金額は円 */
export interface RsProjectLite {
  /** 予算事業ID（6桁） */
  id: string;
  /** 事業名 */
  n: string;
  /** 府省庁（RsIndexFile.ministries の id） */
  m: string;
  /** 主要経費（複数あるときは先頭のもの） */
  c: string;
  /** 今年度の当初予算（一般会計と特別会計の合計） */
  b: number;
  /** うち一般会計 */
  g: number;
  /** 前年度の執行額 */
  e: number | null;
  /** 前年度の執行率（％） */
  r: number | null;
  /** 翌年度の要求額 */
  q: number | null;
}

export interface RsMinistry {
  id: string;
  name: string;
  projects: number;
  /** 今年度の当初予算（円）：一般会計／特別会計 */
  general: number;
  special: number;
  /** 前年度の執行額（円） */
  exec: number;
}

export interface RsCategory {
  /** 主要経費の名前（財務省の区分） */
  name: string;
  /** 一般会計・当初予算の合計（円）。事業が複数の主要経費にまたがるときは、先頭の区分に入れている */
  budget: number;
  projects: number;
  /** 府省庁ごとの内訳（上位6つ。id → 円） */
  by: Record<string, number>;
}

export interface RsIndexFile {
  generatedAt: string;
  /** レビューシートの事業年度 */
  sheetYear: number;
  /** 元のファイルの更新日（YYYY-MM-DD） */
  asOf: string | null;
  source: { name: string; url: string; license: string };
  /** detail/NNN.json の1ファイルあたりの件数。事業 i（projects の並び）は detail/floor(i/shardSize) にある */
  shardSize: number;
  totals: { projects: number; general: number; special: number; exec: number };
  ministries: RsMinistry[];
  categories: RsCategory[];
  projects: RsProjectLite[];
}

/** [年度, 当初, 補正, 前年度から繰越し, 予備費等, 歳出予算現額, 執行額, 執行率, 翌年度要求額]（金額は円、合計は一般会計＋特別会計） */
export type RsYear = [number, number, number, number, number, number | null, number | null, number | null, number | null];

export interface RsPayee {
  name: string;
  /** 法人番号（13桁）。ないときは null */
  corp: string | null;
  /** 支出額（円） */
  amount: number;
  /** 契約の件数 */
  n: number;
  /** いちばん大きい契約の方式（「一般競争契約（最低価格）」など） */
  method: string | null;
  /** いちばん大きい契約の概要 */
  what: string | null;
  /** 事業の中での役割 */
  role: string | null;
  /** 担当の府省庁から直接支出されたか（false は、その先の支出） */
  direct: boolean;
}

export interface RsProject {
  id: string;
  name: string;
  ministry: string;
  bureau: string | null;
  /** 主要経費（先頭が主） */
  cats: string[];
  /** 事業区分（「前年度事業」「新規開始事業」など） */
  kind: string | null;
  start: number | null;
  end: number | null;
  /** 事業の目的・概要（長いものは途中まで） */
  purpose: string;
  overview: string;
  /** 府省庁の事業紹介ページ */
  url: string | null;
  /** 実施方法（直接実施・補助・負担・交付・分担金・拠出金・その他） */
  methods: string[];
  accounts: string[];
  years: RsYear[];
  /** 支出先（支出額の大きい順に上位10。1つの法人番号に名前がいくつも書かれていれば、名前ごとに分け、全部残すので、10より多いことがある） */
  payees: RsPayee[];
  /** 記載の数（payees に無い分も） */
  payeeCount: number;
  /** 公式のレビューシート */
  sheet: string | null;
}

export interface RsDetailFile {
  items: RsProject[];
}

/** 法人番号ごとに、支出先としての合計をまとめたもの（検索用） */
export interface RsCorp {
  /** 法人番号 */
  id: string;
  n: string;
  /** 記載された支出額の合計（円）。事業の中の支出の段階が重なると、二重に数えていることがある */
  a: number;
  /** シートに載った回数（事業の中のまとまりごと、名前ごとに1回） */
  k: number;
  /** 支出額の大きい事業（予算事業ID、最大5件） */
  p: string[];
}

export interface RsPayeesFile {
  generatedAt: string;
  items: RsCorp[];
}

/* ---------- 国のデータの目録（e-Govデータポータル） ---------- */

export interface CatalogItem {
  /** データセットのID（https://data.e-gov.go.jp/data/dataset/{id}） */
  id: string;
  /** 題 */
  t: string;
  /** 機関（CatalogFile.orgs の id） */
  o: string;
  /** ファイルの形式（PDF・XLSX・CSV など。重複なし） */
  f: string[];
  /** 更新日（YYYY-MM-DD） */
  m: string;
  /** ファイルの数 */
  n: number;
}

export interface CatalogFile {
  generatedAt: string;
  source: { name: string; url: string; license: string };
  total: number;
  orgs: { id: string; name: string; count: number }[];
  items: CatalogItem[];
}

import type { JGrant, UpdateItem } from '../../../shared/types.ts';
import type { HttpState, PoliteClient } from '../http.ts';

/** 法案の経過の出来事（提出、各院での議決、公布など）。at は、法案の段階の並び（steps）の何番目で起きたか */
export interface BillEvent {
  /** YYYY-MM-DD */
  date: string;
  at: number;
  /** 「衆議院で可決」「公布（法律第87号）」など */
  text: string;
}

/** 議案ごとの記録（yukue/data/state/gian.json の1件）。 */
export interface BillState {
  /**
   * 前回の審議状況。変わったときに経過ページを取りに行く。成立した法案は、変わらなくても、公布と成立させた議決を記録するまで（45日まで）
   * 読み直しつづける（sources/shugiin.ts の followUpBills）。経過を記録した法案の経過のページに、日付が1つも無かったときは、前の審議状況のまま残す
   * （記録した経過も残し、次の回にもう一度読む。日付の無いページを DATELESS_RETRY_DAYS 日見つづけたら、記録した経過を残したまま一覧の審議状況を記録し、
   * 項目は記録した経過から出し直す：billProgressFromEvents）
   */
  status: string;
  /** 経過のページのURL */
  url?: string;
  /** 経過のページから読んだ出来事（古い順）。案件（matters.json）を組み立てるのに使う */
  events?: BillEvent[];
  /**
   * 一覧の審議状況が「成立」になったのを、収集システムが初めて見た日（日本時間、YYYY-MM-DD）。経過を読み直しつづける日数を、ここから数える
   * （followUpBills）。経過のページに日付が無いので、記録せずに読み直していたあいだに「成立」になったときも、それを初めて見た日。
   * この欄を持つ前に「成立」と記録した法案には無い（そのときは、記録したいちばん新しい出来事の日から数える）
   */
  passedSeen?: string;
  /**
   * 人が書いた動き（updates/curated.json）が法案そのものを書いたもの（最初のリンクがこの法案の経過のページ：store.ts の billPageOf）なので、
   * 一覧（latest.json）には出さない法案そのものの項目。2つ目以降のリンクで触れているだけの動きでは、法案を陰にしない（ほかの法案と同じに
   * 一覧に並び、この項目は消す。陰から出た法案は、collect が保管用ファイルにも書く）。
   * 経過が変わらない回でも、人が書いた動きの写しをこれと比べ（段階を合わせ、人が書いた段階が前のままなら文もこれにし、先に進んでいれば合わせない：
   * store.ts の liveHand）、案件をこれから組み立てる。collect と rebuild は、これも前回の分として重ねる
   */
  item?: UpdateItem;
}

/** Jグランツの窓口1つの、公式の説明から読んだこと（yukue/data/state/grants.json の windows の1件）。どの欄も無ければ、書いてあることは特に無かった */
export interface GrantWindow {
  /** 説明を最後に読んだ日（日本時間、YYYY-MM-DD）。まだ1度も読めていなければ無い */
  read?: string;
  /** 読んだときの、一覧の締切（YYYY-MM-DD）。一覧のほうが変わったら、読み直す */
  end?: string;
  /** 新しい申請の受付は終わった・採択された人だけの窓口だ、と言う文 */
  over?: string;
  /** 一覧の日付より早い、申請の締切と、その文 */
  due?: { date: string; time?: string; quote: string };
  /** 最後に取りに行って、取れなかった・説明を読み取れなかった日（読めたら消える）。前に読んだことは残す */
  tried?: string;
}

/** Jグランツの1件ずつの記録を読んだ記録（yukue/data/state/grants.json） */
export interface GrantsRead {
  /** 相手に断られた（429・403・5xx・robots.txt）日時。しばらくは、1件ずつの記録を取りに行かない */
  refusedAt?: string;
  /** JグランツのID → 読んだこと。一覧から消えた窓口の分は消す */
  windows: Record<string, GrantWindow>;
}

/** 実行をまたいで持ち越す状態（yukue/data/state）。 */
export interface CollectorState {
  http: HttpState;
  /** 処理ずみの目印（閣議の回、Jグランツの補助金など）→ 最初に見た日時 */
  seen: Record<string, string>;
  /** 議案ごとの前回の審議状況と、経過の出来事 */
  gian: Record<string, BillState>;
  /** Jグランツの公式の説明から読んだこと（無ければ、まだ何も読んでいない） */
  grants?: GrantsRead;
}

export interface Ctx {
  http: PoliteClient;
  now: Date;
  state: CollectorState;
  log: (msg: string) => void;
  /**
   * 人が書いた動きが指している、議案の経過ページのURL。
   * まだ出来事を記録していない法案なら、審議状況が変わっていなくても1回だけ経過を読む（案件を実際の経過から組み立てるため）
   */
  wantBills?: Set<string>;
}

export interface SourceResult {
  items: UpdateItem[];
  /** 相手から受け取った件数（重複や対象外を除く前） */
  fetched: number;
  /** 前回から中身が変わっていなかった（304、または同じ内容）ので、読み込みを省いた */
  unchanged?: boolean;
  grants?: JGrant[];
}

export interface Source {
  id: string;
  name: string;
  kind: 'rss' | 'api' | 'html';
  url: string;
  run(ctx: Ctx): Promise<SourceResult>;
}

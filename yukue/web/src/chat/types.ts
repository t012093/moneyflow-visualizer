/**
 * 「AIに聞く」の答え手（provider）の約束ごと。
 * 答え手は2つ：手元の規則で答える「かんたん応答」（chat/local.ts）と、サーバーのAIが答えるもの（chat/remote.ts）。
 * どちらを使うかは App.tsx で決める（ビルドのときにサーバーの場所 VITE_YUKUE_API があれば、サーバーのAI）。
 */
import type { ChatAction, ChatTurn } from '../../../shared/chat.ts';
import type { ViewId } from '../content.ts';
import type { OptionalKey } from '../data/load.ts';
import type { Model } from '../data/model.ts';
import type { Condition, WatchState } from '../lib/watch.ts';
import type { UiState } from '../state/store.ts';
import type { SourceLink, ThemeId } from '../types.ts';

/**
 * 画面を動かす操作。関数ではなく値で表すので、サーバーから返すこともできる（サーバーの ChatAction と同じ形）。
 * 実行するのは chat/actions.ts の runViewAction。行き先のアドレスは、#flow/項目、#updates/動き、#watch/案件、
 * #project/予算事業ID、#payee/法人番号、#search/ことば など。
 */
export type ViewAction =
  /** お金の流れの、項目のページを開く。drill（内訳まで開く指定）は受け取るだけ：使いみちのページには、内訳がいつも出る */
  | { kind: 'flow'; id: string; drill: boolean }
  /** 政策の動きを、種類と分野で絞り込む（'all' は絞り込まない） */
  | { kind: 'updates'; type: string; theme: string }
  /** 1件の動きを開く */
  | { kind: 'update'; id: string }
  /**
   * 「制度をさがす」を、立場で絞り込む。matched なら「あなたに合う制度」。aud が 'jgrants' なら「受付中の補助金」で、
   * query（名前のことば）と area（lib/jgrants.ts の地域の値）があれば、それで絞って開く（どちらも、手元の答えだけが使う）
   */
  | { kind: 'programs'; aud: string; matched?: boolean; query?: string; area?: string }
  /** 制度を1つ、「制度をさがす」の一覧の中で開く（#find/制度）。手元の答えだけが使う（サーバーからは届かない） */
  | { kind: 'program'; id: string }
  /** 画面を切り替えるだけ。arg は、その画面の中の節（#about/about-privacy）。手元の答えだけが使う */
  | { kind: 'view'; view: ViewId; arg?: string }
  /** 申請の準備の画面を開く（申請の記録は作らない） */
  | { kind: 'apply'; id: string }
  /**
   * ウォッチの画面を開く。id は案件のID（その案件の行まで動かす）。
   * target はウォッチの画面の中の要素の id（待ち受け「ws-…」、締切「wd-…」、欄「w-stand」など）。
   */
  | { kind: 'watch'; id?: string; target?: string }
  /** 「事業と支出先」の、その府省の事業の一覧を開く（行政事業レビューの府省の id、m24 など）。手元の答えだけが使う */
  | { kind: 'projects'; ministry: string }
  /** 行政事業レビューの事業を1件開く（予算事業ID、6桁） */
  | { kind: 'project'; id: string }
  /** 支出先の法人を1つ開く（法人番号、13桁） */
  | { kind: 'payee'; id: string }
  /** さがす を、このことばで開く */
  | { kind: 'search'; query: string }
  /**
   * 起動のあとに届くファイルを1つ読み直す（画面の「もう一度読み込む」と同じ：store.retryFile）。
   * 手元の答えだけが、そのファイルを読めなかったときに、答えの下のボタンとして付ける（サーバーからは届かない）
   */
  | { kind: 'retry'; file: OptionalKey };

/** サーバーの操作（ChatAction）は、どれもそのまま画面の操作として実行できる（できなければ、型の検査で止まる） */
export const asViewAction = (a: ChatAction): ViewAction => a;

/** 答えに付けるボタン。label はボタンの文字 */
export interface ReplyAction {
  label: string;
  run: ViewAction;
  /**
   * いまは押しても何も起きない（読み直しのボタンで、そのファイルを読み直しているあいだ）。ボタンは同じ場所に置いたまま、押せないことを伝える
   * （消すと、キーボードで押した人のフォーカスが行き場をなくす）
   */
  busy?: boolean;
}

/**
 * 答えと一緒に、このブラウザーのウォッチを書きかえる操作。答えが届いたときに1回だけ行う
 * （あとから押し直せるボタンは、画面を動かすだけ）。
 */
export type ChatEffect =
  /** 案件をウォッチに足す */
  | { kind: 'watch-matter'; id: string }
  /** 締切をウォッチに足す（制度の行の「ウォッチする」と同じキー。すでにあれば、そのまま） */
  | { kind: 'watch-deadline'; key: string }
  /** 待ち受けを足す（近い条件がすでにあれば、足さない） */
  | { kind: 'add-condition'; cond: Condition };

export interface FigureItem {
  name: string;
  /** 兆円 */
  v: number;
  theme?: ThemeId;
}

/**
 * 答えに添える、控えめな知らせ。
 * limit：上限で止まった（答えは残す）／refusal：AIが答えを控えた（答えの文と出典は捨て、画面を動かしたボタンは残す）／
 * error：途中で失敗した（届いた分は残す）／wait：使いすぎで受け付けられなかった（待ち時間つき）／
 * fallback：AIにつながらないので、かんたん応答が答えた（画面は、答えのいちばん上に「かんたん応答」と並べて出す）／stopped：利用者が止めた／
 * stayed：届いた操作で画面を動かさなかった（読む人が、聞いたときとちがう画面にいた。chat/controller.ts の withStayed。見た目は stopped と同じ、控えめなもの）
 * （答えのもとにして読めなかったファイルを読み直した結果は、これとは別に持つ：chat/controller.ts の ChatMessage.fileNote）
 */
export interface ChatNote {
  kind: 'limit' | 'refusal' | 'error' | 'wait' | 'fallback' | 'stopped' | 'stayed';
  text: string;
}

export interface ChatReply {
  text: string;
  /** 答えた側。'ai'：サーバーのAI／'local'：手元の規則（かんたん応答）。省くと、その provider の kind */
  by?: 'ai' | 'local';
  /** 画面を動かす操作が1つのとき（かんたん応答）。届いたときに1回実行し、あとから押し直せるボタンも出す */
  action?: ReplyAction;
  /** 画面を動かす操作がいくつもあるとき（サーバーのAI。届いた順）。最初の1つだけを実行し、どれもボタンとして残す。action があれば、その後ろに並ぶ */
  actions?: ReplyAction[];
  /** このブラウザーのウォッチを書きかえる操作（届いたときに1回だけ） */
  effects?: ChatEffect[];
  /**
   * effects の書きかえが、このブラウザーに保存できなかったとき（state/store.ts の unsaved）に、text のかわりに出す文。
   * 「ウォッチとホームに出します」のような、タブを閉じたら守れない約束を言わず、保存できなかったことを言う（chat/watch.ts）
   */
  unstored?: string;
  /**
   * 書きかえ（effects）はないが、答えが言うウォッチ（すでにウォッチしている案件・近い待ち受け）が、このタブの中だけのもの
   * （このブラウザーに保存できていない。ChatContext の storedWatch）。答えの文がそう言い、答えの下に「ファイルに保存」を出す
   */
  unsaved?: boolean;
  /** 横棒の小さな図 */
  figure?: { title: string; items: FigureItem[] };
  /** 答えのもとにした公式ページ。答えの下に、小さなリンクで出す */
  sources?: SourceLink[];
  /** 出典の一行（リンクにできないとき） */
  source?: string;
  /** 答えに添える知らせ */
  note?: ChatNote;
  /**
   * この答えで分かった、サーバーのAIにつながるか（サーバーのAIの provider だけが入れる）。
   * up：サーバーが受けた（答えた・使いすぎで断った など）／down：AIにつながらず、かんたん応答が答えた
   */
  reach?: 'up' | 'down';
  /**
   * かんたん応答の中だけで使う印：この答えが、名前にそのことばがあるだけの、題だけの法案（chat/watch.ts の titleOnly）のことだけのとき。
   * ほかに中身のある答えがあれば、それを先に出して、法案は lines で添える（chat/local.ts の localAnswer が使い、答えからは外す）
   */
  thin?: ThinBill;
}
/** 題だけの法案のことを、短く言う文と、そのことば（名前のどのことばで当たったか。似ているだけなら無い）、その法案（案件のID）、1件ならそれを開くボタン */
export interface ThinBill {
  lines: string[];
  word?: string;
  ids?: string[];
  open?: ReplyAction;
}

export interface ChatContext {
  /** 読み込んだデータと索引 */
  model: Model;
  /**
   * 画面の状態（見ている画面、えらんでいる項目、このブラウザーの設定など）。
   * 端末の外に出す provider は、state.pf.sendToAi が false のとき、設定（state.pf）を送ってはいけない。
   */
  state: UiState;
  /** 「いま見ている画面」の言い方（例：お金の流れ › 防衛） */
  screen: string;
  /** きょう（日本時間、YYYY-MM-DD） */
  today: string;
  /** これまでのやりとり（古い順。最初のあいさつと、いまの質問は含まない） */
  history?: readonly ChatTurn[];
  /** サーバーのAIにつながるか（画面が知っていること）。'up' と分かるまで（'unknown'・'down'）は、設定の要約を送らない */
  ai?: AiStatus;
  /**
   * ウォッチがこのブラウザーに保存できていない（state.unsaved に 'watch'）ときの、保存されているウォッチ（state/store.ts の storedWatch）。
   * state.watch にあって、ここにないものは、このタブの中だけのもの（タブを閉じると消える）。保存できているときは省く。
   * 手元の規則だけが使う（サーバーには送らない）
   */
  storedWatch?: WatchState;
  /**
   * 名前からさがすときに、わきに置く案件のID（題だけを載せている法案）。手元の規則が、ほかに中身のある答えがあるかを見るとき
   * （chat/local.ts の localAnswer）だけ使う（サーバーには送らない）
   */
  aside?: ReadonlySet<string>;
}

export interface AskOptions {
  /** 利用者が「止める」を押したら中断する */
  signal?: AbortSignal;
  /** 少しずつ届く答えを、その時点の全文で知らせる（使わなければ、届いた全文を画面側が順に表示する） */
  onText?: (textSoFar: string) => void;
  /** いま調べていること（1行。「政策の動きを調べています」）。null で消す */
  onActivity?: (label: string | null) => void;
  /** 画面を動かす操作が届いた（届いた順）。画面は、この答えで最初の1つだけを、届いたときに実行する */
  onAction?: (action: ReplyAction) => void;
}

/**
 * サーバーのAIが、いま答えられるか。
 * unknown：まだ分からない（確かめている）／up：AIが答える／down：AIにつながらない（鍵がない・サーバーに届かない）。
 * down のあいだも質問はサーバーへ送り、AIが答えたら up に戻る。
 */
export type AiStatus = 'unknown' | 'up' | 'down';

export interface ChatProvider {
  /** 'ai'：サーバーのAIが答える／'local'：手元の規則で答える。省くと 'local' */
  readonly kind?: 'ai' | 'local';
  /** 見出しの横に出す、答え方の呼び名（'local' のとき。'ai' のときは、AIにつながるかで画面が言い分ける） */
  readonly modeLabel: string;
  /** 入力欄の下の説明（1行。'local' のとき） */
  readonly footnote: string;
  /** 1回に送れる質問の長さ（字）。超えたら送らずに、そう知らせる。省くと決まりなし */
  readonly maxQuestionChars?: number;
  /**
   * サーバーのAIが、いま答えられるか確かめる（'ai' の provider だけ。サーバーの GET /healthz の chat を読む）。
   * 読めなかったときも 'down'（このページからサーバーに届かない）
   */
  probe?(signal?: AbortSignal): Promise<'up' | 'down'>;
  ask(question: string, context: ChatContext, options?: AskOptions): Promise<ChatReply>;
}

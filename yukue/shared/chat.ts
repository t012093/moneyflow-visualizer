/**
 * ゆくえ：「AIに聞く」と「申請の下書き」の、画面（web）とサーバー（server）のあいだの約束ごと。
 * 型だけを置く（実行されるコードは置かない）。
 *
 * POST /api/chat
 *   送る：ChatRequest（JSON）
 *   受け取る：Server-Sent Events。1つのイベントは
 *     event: <ChatEvent の type>
 *     data: <ChatEvent をそのまま JSON にしたもの>
 *   の2行と空行。最後は必ず done で終わる（途中で error が来たときも、そのあとに done が来る）。
 *   受け付ける前に断ったとき（形がちがう・上限・AIの鍵がない）は、SSE ではなく ChatErrorBody（JSON）と
 *   400・403・413・429・503 などの状態コードを返す。429 には Retry-After（秒）が付く。
 *
 * POST /api/draft
 *   送る：DraftRequest（JSON）
 *   受け取る：DraftResponse（JSON）。断ったときは ChatErrorBody。
 */
import type { SourceLink } from './types.ts';

/* ---------- 送るもの ---------- */

export interface ChatTurn {
  role: 'user' | 'assistant';
  /** 本文（1件 2,000字まで） */
  text: string;
}

export interface ChatRequest {
  /** これまでのやりとり（古い順、20件まで）。最後は利用者の質問（user） */
  messages: ChatTurn[];
  /** いま見ている画面。view は画面のID（'flow' など）、label は「お金の流れ › 防衛」のような言い方 */
  screen?: { view: string; label: string };
  /**
   * 利用者の設定の要約（600字まで）。
   * 画面は、利用者が「AIに渡す」をオフにしているときは送らない。
   */
  profile?: string;
}

/* ---------- 画面を動かす操作 ---------- */

/**
 * 「画面を切り替えるだけ」（kind: 'view'）で開ける画面のID。yukue/web/src/content.ts の ViewId のうち、
 * 1件を指さなくても開ける画面（1件の事業・1つの支出先は、project・payee の操作で開く）。
 * サーバーの show_on_screen の view の選択肢（yukue/server/src/tools.ts の SCREEN_VIEWS）と、そろえておく。
 */
export type ChatViewId = 'home' | 'flow' | 'updates' | 'find' | 'watch' | 'me' | 'apply' | 'connect' | 'about' | 'projects' | 'search';

/**
 * AIが「画面にこれを出して」と頼む操作。画面の ViewAction（yukue/web/src/chat/types.ts）と同じ形で、
 * 画面はどれも実行できる（行き先のアドレスは #flow/項目、#updates/動き、#watch/案件、#project/予算事業ID、
 * #payee/法人番号、#search/ことば など）。
 * サーバーが送る種類（kind）は、tools.ts の SCREEN_KINDS（show_on_screen）と show_flow の flow。
 * 種類を足すときは、サーバーと画面の両方のテストにある一覧も直す。
 */
export type ChatAction =
  /** お金の流れで項目をえらぶ。drill なら内訳まで開く */
  | { kind: 'flow'; id: string; drill: boolean }
  /** 政策の動きを、種類と分野で絞り込む（'all' は絞り込まない） */
  | { kind: 'updates'; type: string; theme: string }
  /** 1件の動きを開く */
  | { kind: 'update'; id: string }
  /** 制度をさがす を、立場で絞り込む（'all' は絞り込まない）。matched なら「あなたに合う制度」 */
  | { kind: 'programs'; aud: string; matched?: boolean }
  /** 画面を切り替えるだけ */
  | { kind: 'view'; view: ChatViewId }
  /** 申請の準備の画面を開く（制度のID。申請の記録は作らない） */
  | { kind: 'apply'; id: string }
  /** ウォッチの画面を開く。id は案件（Matter）のID、target は画面の中の要素のID（サーバーは id だけを送る） */
  | { kind: 'watch'; id?: string; target?: string }
  /** 行政事業レビューの事業を開く（予算事業ID、6桁） */
  | { kind: 'project'; id: string }
  /** 行政事業レビューの支出先（法人）を開く（法人番号、13桁） */
  | { kind: 'payee'; id: string }
  /** 横断検索を、このことばで開く */
  | { kind: 'search'; query: string };

/** 操作の種類の名前 */
export type ChatActionKind = ChatAction['kind'];

/**
 * 答えの下のボタン（action の label）の長さの決まり。サーバー（server/src/tools.ts）が作り、画面（web/src/chat/actions.ts）が読む。
 * このファイルには型だけを置くので、数は型で決めておき、両方がこの型の値を書く（数がずれると、型の検査で止まる）。
 * - labelMax：ボタンの文字の長さの上限
 * - searchQueryMax：横断検索（kind: 'search'）の query の長さの上限
 * - searchLabelQueryMax：横断検索のボタンは「「ことば」でさがす」の形。ことばがこれより長いときは、
 *   かぎかっこの中のことばだけを縮めて「…」を付ける（できあがったボタンの文字は切らない）。
 *   40字のことばでも、ボタンは45字で labelMax におさまる
 */
export interface ActionLabelRule {
  labelMax: 60;
  searchQueryMax: 100;
  searchLabelQueryMax: 40;
}

/* ---------- 受け取るもの（SSE のイベント） ---------- */

/** 使った量。安全上の理由で別のモデルに引き継がれた回は、断ったモデルと答えたモデルの分の合計 */
export interface ChatUsage {
  /** キャッシュを使わずに読んだ入力のトークン数 */
  input: number;
  output: number;
  /** キャッシュから読んだ入力のトークン数 */
  cacheRead: number;
  /** キャッシュに書いた入力のトークン数 */
  cacheWrite: number;
  /** AIを呼んだ回数 */
  turns: number;
}

/**
 * 答えの終わり方。
 * end：ふつうに答え終えた
 * limit：上限（調べる回数・答えの長さ）に達して止めた。そこまでの答えは残してよい
 * refusal：AIが答えるのを控えた。この答えで届いた text は捨てて、done.message を出す
 * error：途中で失敗した（直前に error イベントが来る）
 */
export type ChatStop = 'end' | 'limit' | 'refusal' | 'error';

export type ChatErrorCode =
  /** 送ったものの形がちがう・長すぎる */
  | 'invalid_request'
  | 'too_large'
  /** 許可していない画面（Origin）から呼ばれた */
  | 'forbidden_origin'
  /** 1人あたりの上限（短い時間の回数・その人の1日の分）に達した／きょうの受付の上限（回数か額）に達した（全体） */
  | 'rate_limited'
  | 'daily_limit'
  /** サーバーにAIの鍵が設定されていない */
  | 'not_configured'
  | 'not_found'
  /** AIの側で失敗した・時間がかかりすぎた */
  | 'upstream'
  | 'timeout'
  | 'internal';

export type ChatEvent =
  /** 答えの文の続き（届いた順につなげる） */
  | { type: 'text'; text: string }
  /** AIがデータを調べはじめた。label は画面に出す短い言い方（「政策の動きを調べています」） */
  | { type: 'tool'; name: string; label: string }
  /** 画面を動かしてほしい。label はボタンに出す言い方 */
  | { type: 'action'; label: string; action: ChatAction }
  /** 答えのもとにした公式のページ（重なりなし）。done の直前に1回 */
  | { type: 'sources'; sources: SourceLink[] }
  /** 途中で失敗した。message はそのまま画面に出せる文 */
  | { type: 'error'; code: ChatErrorCode; message: string }
  /** 終わり。stop が end でないときは、message に画面に出す文が入る */
  | { type: 'done'; stop: ChatStop; usage: ChatUsage; message?: string };

/** 受け付ける前に断ったときの本文 */
export interface ChatErrorBody {
  error: { code: ChatErrorCode; message: string };
}

/* ---------- 申請の下書き ---------- */

export interface DraftRequest {
  /** 制度のID（programs/curated.json の id） */
  programId: string;
  /** 制度の下書きの質問（apply.draft の q1・q2 など）への、本人の答え。キーは質問のID。1件 2,000字まで */
  answers: Record<string, string>;
  /** 利用者の設定の要約（600字まで）。AIに渡さない設定のときは送らない */
  profile?: string;
}

export interface DraftSection {
  /** apply.draft.parts の id */
  id: string;
  name: string;
  /** 下書きの文。本人が答えていないことは「【要記入：…】」と書いてある */
  text: string;
}

export type DraftResponse =
  | {
      stop: 'end';
      programId: string;
      /** apply.draft.parts と同じ順・同じ数 */
      sections: DraftSection[];
      /** 画面に添える注意（「これは下書きです。…」） */
      note: string;
      usage: ChatUsage;
    }
  | {
      /** refusal：AIが書くのを控えた／limit：長くなりすぎて書き終えられなかった */
      stop: 'refusal' | 'limit';
      programId: string;
      message: string;
      usage: ChatUsage;
    };

/* ---------- 動いているかの確認（GET /healthz） ---------- */

export interface HealthResponse {
  ok: boolean;
  /** 主なファイルの generatedAt（ないものは null） */
  generatedAt: {
    updates: string | null;
    jgrants: string | null;
    briefing: string | null;
    runs: string | null;
    matters: string | null;
    rs: string | null;
    catalog: string | null;
  };
  /** 予算のデータの年度（「令和8年度」） */
  budget: string | null;
  /** 任意のデータが読めるか */
  datasets: { matters: boolean; rs: boolean; rsPayees: boolean; catalog: boolean };
  /** 「AIに聞く」と「申請の下書き」が使えるか（AIの鍵が設定されているか） */
  chat: boolean;
}

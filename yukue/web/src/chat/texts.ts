/**
 * 「AIに聞く」の決まった文言。
 * 手元の規則で答えるとき（かんたん応答）の呼び名と1行の説明は content.ts の CHAT_MODE_LABEL・CHAT_FOOTNOTE。
 *
 * 「だれが答えるか」は、いつでも本当のことを、見出しの札・入力欄の下の1行・答えのいちばん上の印の3か所で言う。
 * サーバーのAIを使う作りでは、AIにつながるか（AiStatus）で言い分ける（whoAnswers）。
 */
import { HELPLINES } from '../../../shared/helplines.ts';
import { CHAT_FOOTNOTE, CHAT_MODE_LABEL } from '../content.ts';
import { apiBase } from '../lib/api.ts';
import { PHONES } from '../lib/phones.ts';
import type { AiStatus } from './types.ts';

/** 見出しの横の呼び名（AIが答えるとき） */
export const AI_MODE_LABEL = 'AIが回答';

/** 入力欄の下の1行（AIが答えるとき。設定を送るかどうかは、Dock が利用者の設定に合わせて足す） */
export const AI_FOOTNOTE = '質問は、AIの会社（Anthropic）にも送ります。';

/** 設定の要約もいっしょに送るときの1行（Dock は、この文の「設定」をマイページへのリンクにして出す） */
export const AI_PROFILE_FOOTNOTE = '質問と設定の要約を、AIの会社（Anthropic）にも送ります。';

/** AIにつながらず、かんたん応答が代わりに答えたとき（答えのいちばん上に「かんたん応答」と並べて出す） */
export const FALLBACK_NOTE = 'AIにつながらないため、代わりに答えました。';

/** 答えのいちばん上の印 */
export const BY_LABEL = { ai: 'AIの回答', local: CHAT_MODE_LABEL } as const;

/** 「かんたん応答」が質問を読み取れないときの、はじめの文 */
export const UNKNOWN_LINE = 'この質問には、決まった規則では答えられません。';

/** どんな悩みでも話を聞いてもらえる電話（よりそいホットライン） */
const ANY_TALK = HELPLINES.life.lines[1]!;
/** その案内の1行。at は、どんなときかの書き出し（「つらい気持ちのときは」） */
export const talkLine = (at: string): string => `${at}、${ANY_TALK.name}（${ANY_TALK.tel}。${ANY_TALK.note}）で、24時間、無料で話を聞いてもらえます。`;
/** 困りごとかどうかまでは読めないときの案内 */
export const TALK_SOS = talkLine('困っていることや悩みがあるときは');

/**
 * 相談先を答えた文か。そのあとには、ほかの質問（お金や政策のこと）をすすめない（components/Dock.tsx）。
 * 読み取れない文の終わりに添えた1行（TALK_SOS。chat/local.ts の localAnswer）だけなら、ちがう：困りごととは限らないので、質問の例を並べる。
 * 答えを少しずつ出しているあいだも、同じに読む（その1行の途中までのときも）
 */
export function givesHelp(text: string): boolean {
  const last = text.lastIndexOf('\n') + 1;
  const onlyAside = last > 0 && text.startsWith(UNKNOWN_LINE) && TALK_SOS.startsWith(text.slice(last));
  return (onlyAside ? text.slice(0, last) : text).search(PHONES) >= 0;
}

/** 制度の行と申請の準備の、条件を聞くボタン。サーバーが無い作りでは、答えるのはAIではないので、AIに確認するとは言わない */
export const condAskLabel = (server: string | null = apiBase()): string => (server ? '条件をAIに確認' : '条件を「AIに聞く」で見る');

/** 見出しの札と、入力欄の下の説明（1行と、「くわしく」で開く残り） */
export interface WhoAnswers {
  /** 見出しの札 */
  tag: string;
  /** 札の説明（title と、読み上げ用） */
  title: string;
  /** 札の横に出す、いまの状態（AIにつながらないとき）。なければ空 */
  state: string;
  /** 入力欄の下の1行 */
  line: string;
  /** 「くわしく」で開く説明 */
  more: string;
}

const LOCAL_MORE =
  '答えられるのは、お金の流れ（財源・使いみち・内訳・推移）、政策の動き、制度の一覧、法案と予算の案件のことです。答えは、このサイトに載せているデータだけから作ります。質問も設定も、このブラウザーの外へは送りません。';

const AI_MORE =
  '質問とそれまでの会話は、答えを作るために、このサイトのサーバーとAIの会社（Anthropic）に送ります。答えは、このサイトに載せているデータだけから作り、出典を付けます。AIにつながらないときは、決まった規則で答える「かんたん応答」が代わりに答え、答えのいちばん上にそう示します。';

const DOWN_MORE =
  'いまは、このサイトのサーバーからAIにつながりません。質問とそれまでの会話は、AIにつながるか確かめるために、このサイトのサーバーへ送ります。つながらないあいだは、AIの会社（Anthropic）には届かず、決まった規則で答える「かんたん応答」が答えます。マイページの設定は、つながらないあいだは送りません。AIにつながれば、AIが答えます。';

/**
 * だれが答えるかの言い方。kind は provider の種類、status はサーバーのAIにつながるか（'local' のときは使わない）。
 * sendsProfile は、AIが答えるときに、設定の要約もいっしょに送るか（ホームの聞く欄は、1行だけで本当のことを言う）
 */
export function whoAnswers(kind: 'ai' | 'local', status: AiStatus, sendsProfile = false): WhoAnswers {
  if (kind === 'local') return { tag: CHAT_MODE_LABEL, title: 'AIではなく、決まった規則で答えます', state: '', line: CHAT_FOOTNOTE, more: LOCAL_MORE };
  if (status === 'down')
    return {
      tag: CHAT_MODE_LABEL,
      title: 'いまはAIにつながらないため、決まった規則で答えます',
      state: 'AIにつながりません',
      line: 'AIにつながらないため、決まった規則で答えます。',
      more: DOWN_MORE
    };
  // 確かめているあいだは、AIが答えるとも、AIの会社に送るとも言わない（設定の要約も、まだ送らない）
  if (status === 'unknown') return { tag: '確かめています', title: 'AIにつながるか確かめています', state: '', line: 'AIにつながるか、確かめています。', more: AI_MORE };
  return { tag: AI_MODE_LABEL, title: 'このサイトのサーバーを通して、AIが答えます', state: '', line: sendsProfile ? AI_PROFILE_FOOTNOTE : AI_FOOTNOTE, more: AI_MORE };
}

export const NOTE = {
  /** 止めたとき、そこまでに届いた答えの文があるとき（文はそのまま残す） */
  stopped: '止めました。ここまでの答えです。',
  /** 止めたとき、答えの文がまだ1字も届いていないとき（「ここまでの答え」が無いので、そうは言わない） */
  stoppedEmpty: '止めました。',
  /**
   * 答え（の操作）が届いたとき、読む人が聞いたときとちがう画面にいたので、画面を動かさなかったとき（答えの文が「画面に開きました」と言っていても）。
   * 操作は答えの下のボタンに残る。ほかの知らせがあれば、その文のあとに続ける（chat/controller.ts）
   */
  stayed: 'ほかの画面をご覧になっていたので、画面は動かしていません。上のボタンで開けます。',
  limit: '上限に達したため、ここまでで止まりました。',
  refusal: 'この質問には、お答えできませんでした。聞き方を変えて、もう一度お試しください。',
  error: 'うまく答えを作れませんでした。もう一度お試しください。',
  cut: '答えが途中で切れました。もう一度お試しください。',
  /** 答えの文が届きはじめてから、通信が切れたとき（届いた文はそのまま残す） */
  lost: '通信が途中で切れました。ここまでの答えです。もう一度お試しください。',
  /** 答えの文が1字も届かないうちに、通信が切れたとき（「ここまでの答え」が無いので、そうは言わない） */
  lostEmpty: '通信が途中で切れました。もう一度お試しください。',
  empty: '答えを受け取れませんでした。もう一度お試しください。',
  timeout: '答えに時間がかかりすぎたため、止めました。質問を絞って、もう一度お試しください。',
  forbidden: 'このサイトからは、いまAIを使えない設定になっています。',
  invalid: '質問を受け付けてもらえませんでした。言い方を変えて、もう一度お試しください。',
  tooLarge: '送った内容が長すぎました。質問を短くして、もう一度お試しください。',
  busy: '短い時間に多く使われています。しばらくしてから、もう一度お試しください。'
} as const;

/** 質問が長すぎて送れないとき */
export const tooLongNote = (chars: number, max: number): string =>
  `質問が長すぎるため、送っていません（${max.toLocaleString('ja-JP')}字まで。いまは${chars.toLocaleString('ja-JP')}字です）。短くしてから送ってください。`;

/** 待ち時間（Retry-After の秒数）を、ふつうの言い方にする（分か時間。秒では言わない）。分からなければ空 */
export function waitText(sec: number | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '';
  if (sec < 3600) return `約${Math.max(1, Math.ceil(sec / 60))}分`;
  return `約${Math.round(sec / 3600)}時間`;
}

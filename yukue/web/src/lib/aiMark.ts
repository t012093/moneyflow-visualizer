/**
 * AIが書いた文・整理した点・作ったポイントに付ける印のことば。印のことばは、ここにだけ書く（lib/aiMark.test.ts が、src のほかの
 * ファイルに、印のことばがそのまま書かれていないかを確かめる）。
 * 画面の札（components/UpdateBits.tsx の AiTag）、「このサイトについて」、ウォッチ、チャットの答え（chat/watch.ts・chat/local.ts）は、
 * どれもここから読む。React も CSS も読み込まない（チャットの答えを作るところが、画面の部品とその CSS を読み込まないように）
 */
import type { AboutSectionId } from './about.ts';

/** AIが書いた題・要約・説明の札（政策の動きの行、さがすの行、ウォッチ、ホーム） */
export const AI_MARK = 'AI要約';
/** 文の中で、AIが書いた文の前に付ける形（チャットの答え、押す前に出る文、読み上げの名前） */
export const AI_MARK_TEXT = `［${AI_MARK}］`;
/** 読み上げの名前などに、文（text）を引くとき：AIが書いた文（ai が、その文の中の題）なら、印を前に付ける */
export const aiMarked = (text: string, ai: unknown): string => `${ai ? AI_MARK_TEXT : ''}${text}`;
/** 案件の「まだ決まっていないこと」のうち、AIが発表から整理した点（OpenPoint の by が 'ai'）の札 */
export const AI_ARRANGED = 'AIが整理';
/** 文の中で、AIが整理した点のあとに添える形（チャットの答えの行、段階の線の札の押す前に出る文と読み上げの名前） */
export const AI_ARRANGED_TEXT = `（${AI_ARRANGED}）`;
/** 発表の資料から、AIが作ったポイント（政策の動きの「資料のポイント」）の札 */
export const AI_MADE = 'AIが作成';

/** 印の種類：AIが書いた文（summary）、AIが整理した点（arranged）、AIが作ったポイント（made） */
export type AiKind = 'summary' | 'arranged' | 'made';

/** 札のことば */
export const AI_WORD: Readonly<Record<AiKind, string>> = { summary: AI_MARK, arranged: AI_ARRANGED, made: AI_MADE };

/** 札を押す前に出る文（title）。何がAIの文かを1文で */
export const AI_TITLE: Readonly<Record<AiKind, string>> = {
  summary: 'AIが、発表のページと資料から作った文です',
  arranged: 'AIが、発表のページと資料から整理した点です',
  made: 'AIが、発表の資料から作ったポイントです'
};

/** 印の説明がある「このサイトについて」の節（#about/<id>。札のリンクの行き先） */
export const AI_SECTION_ID: AboutSectionId = 'about-rules';

/** リンクにした札の、読み上げの名前（何の印か、押すと印の説明を開くこと） */
export const aiMarkName = (kind: AiKind): string => `${AI_WORD[kind]}：${AI_TITLE[kind]}。札の説明を開きます`;

/**
 * 札をリンクにできない行（題がリンクやボタンの中にある行）を開いた中に置く、1行の説明（「「AI要約」の札：AIが、…作った文です。」）。
 * リンクのことば（AI_HELP_LINK）を添えて、「このサイトについて」の印の説明へ
 */
export const aiHelpLine = (kind: AiKind = 'summary'): string => `「${AI_WORD[kind]}」の札：${AI_TITLE[kind]}。`;
/** 1行の説明に添えるリンクのことば */
export const AI_HELP_LINK = '札の説明';

/**
 * 「このサイトについて」で、印の説明の見出し。印のことば（「AI要約」「AIが整理」「AIが作成」）は、見出しのすぐ下に札の形で並べる
 * （見出しは、どの幅でも1行。3つのことばを見出しに並べると、390px で2行になる）
 */
export const AI_MARKS_HEAD = 'AIの札が付いた文';

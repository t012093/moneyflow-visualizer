/** 申請の準備の記録（制度ごと）。この端末にだけ保存する。 */
import type { Program, ProgramApply } from '../types.ts';
import { dayText, parseYmd } from './dates.ts';
import { isOver, isTimeUp } from './find.ts';
import { isHttps } from './updates.ts';

export interface AppRecord {
  /** 最後にえらんだ段階（content.ts の ASTEPS の番号。0：対象を確かめる 〜 3：提出する。その制度にない段階のこともある：applySteps・stepIn） */
  step: number;
  /** そろえたものの印 */
  checks: Record<string, boolean>;
  q1: string;
  q2: string;
  /** 下書き（項目ID → 文章） */
  draft: Record<string, string>;
  /** 提出した日（「2026-11-24」か、前からの記録の「11月24日」）。日の分からない提出は NO_DAY。まだなら '' */
  done: string;
}

/** 提出したが、その日は記録していない（doneMark）。日の代わりに、このことばのまま残す（前の版のサイトで読み込んでも、日と同じ所に、そのまま出る） */
export const NO_DAY = '日は記録していません';

/**
 * 「提出した」を押した日（today）に、記録に残すこと。受付のあいだと、締切の日のうち（時刻を過ぎていても）は、その日。
 * 締切の日が過ぎたあと・受付が終わった回では、いつ出したかが分からないので、日を作らずに NO_DAY
 */
export const doneMark = (p: Pick<Program, 'status' | 'deadline' | 'timeUp'> | undefined, today: string): string => (p && isOver(p, today) && !isTimeUp(p, today) ? NO_DAY : today);

/**
 * 提出した日を画面に書く。日付（YYYY-MM-DD）として読めれば、ほかの日付と同じ形（「11月24日（火）」。lib/dates.ts の dayText）。
 * 前からの記録（年の無い「11月24日」）は、年を足さず、保存されたまま。NO_DAY も、そのまま（一覧の「提出ずみ」の下）
 */
export const doneText = (done: string, today: string): string => (parseYmd(done) ? dayText(done, today) : done);

/** 提出したことを、文で：「12月10日（木）に、提出しました。」。日を記録していなければ「提出しました。」 */
export const doneAnswer = (done: string, today: string): string => (done === NO_DAY ? '提出しました。' : `${doneText(done, today)}に、提出しました。`);

/** 提出を記録したことの知らせ。saved は、このブラウザーに保存できているか */
export function doneNote(done: string, today: string, saved: boolean): string {
  const day = done === NO_DAY ? '' : `${doneText(done, today)}に`;
  return `${day}${saved ? '提出ずみとして記録しました。' : '提出ずみとしました（このブラウザーには保存できていません）。'}${day ? '' : `${NO_DAY}。`}`;
}

/** 提出した申請の並び：提出した日の新しい順。日を記録していないものは、そのあと */
export function byDoneDay(a: Pick<AppRecord, 'done'>, b: Pick<AppRecord, 'done'>): number {
  const [x, y] = [a, b].map(r => (r.done === NO_DAY ? '' : r.done)) as [string, string];
  return x < y ? 1 : x > y ? -1 : 0;
}

export type AppRecords = Record<string, AppRecord>;

export const newAppRecord = (): AppRecord => ({ step: 0, checks: {}, q1: '', q2: '', draft: {}, done: '' });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 保存されていた値を、いまの型に合わせて読み直す */
export function cleanAppRecords(saved: unknown): AppRecords {
  const out: AppRecords = {};
  if (!isObj(saved)) return out;
  for (const [id, raw] of Object.entries(saved)) {
    if (!isObj(raw)) continue;
    const step = typeof raw.step === 'number' && Number.isInteger(raw.step) ? Math.min(3, Math.max(0, raw.step)) : 0;
    const checks: Record<string, boolean> = {};
    if (isObj(raw.checks)) for (const [k, v] of Object.entries(raw.checks)) checks[k] = v === true;
    const draft: Record<string, string> = {};
    if (isObj(raw.draft)) for (const [k, v] of Object.entries(raw.draft)) if (typeof v === 'string') draft[k] = v;
    out[id] = { step, checks, q1: str(raw.q1), q2: str(raw.q2), draft, done: str(raw.done) };
  }
  return out;
}

type DraftSpec = NonNullable<ProgramApply['draft']>;

/**
 * 下書きのひな形。本人の答えをそのまま置き、足りないところを【要記入】で示す。
 * 事実や数字、本人が書いていない目標は作らない。
 */
export function localDraft(spec: DraftSpec, q1: string, q2: string): Record<string, string> {
  const known: Record<string, string> = {
    gaiyo: `${q1.trim()}\n【要記入：創業の時期、主な商品やサービス、お客さまの層】`,
    torikumi: `この補助金を使って、次のことに取り組みます。${q2.trim()}\n【要記入：具体的な内容、行う時期、かかる費用の内訳】`,
    // めざすことは本人しか書けないので、決めつけずに【要記入】にする
    kouka: `【要記入：この取り組みでめざすこと（新しいお客さま・売上など）】\n【要記入：目標にする売上や客数と、その根拠】`
  };
  const out: Record<string, string> = {};
  for (const part of spec.parts) out[part.id] = known[part.id] ?? `【要記入：${part.name}】`;
  return out;
}

/** 下書きを作ってあるか（どの欄も消して空にしたものも、作ってある：書き直すところで、欄は出したまま） */
export const hasDraft = (spec: DraftSpec | null | undefined, rec: AppRecord): boolean =>
  !!spec && spec.parts.some(x => Object.hasOwn(rec.draft, x.id));

/** 下書きに文が入っているか（置きかえると消えるもの・コピーできるものがあるか） */
export const hasDraftText = (spec: DraftSpec | null | undefined, rec: AppRecord): boolean =>
  !!spec && spec.parts.some(x => !!rec.draft[x.id]?.trim());

/** コピー用に、下書きを1つの文章にまとめる */
export const draftText = (spec: DraftSpec, rec: AppRecord): string =>
  spec.parts.map(x => `【${x.name}】\n${rec.draft[x.id] ?? ''}`).join('\n\n');

/**
 * その制度の申請の準備の段階（content.ts の ASTEPS の番号）。制度のデータにあるものだけ：
 * 対象の確認と提出はいつも。そろえるものは一覧（needs）があるときだけ、下書きはひな形（draft）があるときだけ
 * （ない段階は出さない。「下書きのひな形はありません」と言うためだけの段階を置かない）。
 * 受付が終わった回（over：lib/find.ts の isOver）には、ひな形があっても下書きの段階を出さない（終わった回の申請書を書かせない。無い下書きを約束しない）
 */
export function applySteps(ap: Pick<ProgramApply, 'needs' | 'draft'>, over = false): number[] {
  return [0, ...(ap.needs.length ? [1] : []), ...(ap.draft && !over ? [2] : []), 3];
}

/**
 * steps のうち、n の段階。その制度にない段階（下書きのひな形がない制度の「下書き」など、前の版の記録やアドレスが指すもの）なら、
 * その前にある段階のうち、いちばん後ろ（それもなければ最初の段階）
 */
export function stepIn(steps: readonly number[], n: number): number {
  let out = steps[0] ?? 0;
  for (const s of steps) if (s <= n) out = s;
  return out;
}

/**
 * 提出の段階に、提出先の公式ページを開くボタンを出すか。受付が終わった制度（over）には出さない。https でなければ出さない。
 * 画面の頭の1文（applyLead）も、これで「公式ページ」と言うかを決める（出さないページを案内すると言わない）
 */
export const submitLink = (ap: Pick<ProgramApply, 'url'>, over: boolean): boolean => !over && isHttps(ap.url);

/** 下書きのひな形がある制度で、申請の準備が手伝うこと（applyLead と、チャットの答え） */
export const DRAFT_HELP = '対象の確認から下書きまでを手伝います。';

/**
 * どの制度でも、申請の準備がすること（applyLead の、そろえるものの一覧・下書きのひな形・公式ページへのリンクのない制度の形）と、
 * 制度によってあるもの。「このサイトについて」が言う
 */
export const APPLY_HELPS = '対象の確認を手伝い、提出先をご案内します。そろえるものの一覧と下書きのひな形は、その制度に用意があるときだけです。';

/**
 * 申請の準備の画面のリード（1行）。この制度で手伝えることだけを言う：下書きのひな形があれば「対象の確認から下書きまで」
 * （受付が終わった回（over）は、下書きの段階を出さないので言わない：applySteps）。
 * なければ、下書きのことは言わず、対象の確認・そろえるものの一覧（あれば）・提出先の案内。提出の段階に公式ページを開くボタンを
 * 出すときだけ「提出先の公式ページ」と言う（submitLink。受付が終わった制度（over）・https でないときは「提出先」）
 */
export function applyLead(ap: Pick<ProgramApply, 'needs' | 'draft' | 'url'>, over = false): string {
  if (ap.draft && !over) return `${DRAFT_HELP}提出は、ご本人が行います。`;
  const what = ap.needs.length ? '対象の確認と、そろえるものの一覧' : '対象の確認';
  return `${what}を手伝い、${submitLink(ap, over) ? '提出先の公式ページ' : '提出先'}をご案内します。提出は、ご本人が行います。`;
}

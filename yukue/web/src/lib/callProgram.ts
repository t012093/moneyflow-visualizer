/**
 * 公募の動き・Jグランツの補助金と、人が確かめた制度（programs/curated.json）を結ぶ決まり（callProgram・grantProgram）。
 * 結んだ制度に、締切より前に済ませる手順の期限（持続化補助金の「事業支援計画書（様式4）の発行依頼」など）があれば、
 * 公募のきょうの状態と並べて言う（lib/updates.ts の callState の prog、lib/jgrants.ts の jgrantPhase の prog）。動きの題や要約には書き足さない。
 */
import type { JGrant, Program, UpdateItem } from '../types.ts';
import { callKind, isHttps, sameRound } from './updates.ts';
import { jgrantKey, updateKey, type WatchIndex } from './watch.ts';

/** 結ぶのに使うもの（Model がそのまま渡せる） */
export interface CallProgramSource {
  /** 同じ補助金を1つにまとめた索引（lib/watch.ts の buildWatchIndex） */
  watchIndex: Pick<WatchIndex, 'byKey'>;
  /** 人が確かめた制度 */
  programs: readonly Program[];
}

/**
 * 索引のキー（lib/watch.ts の updateKey・jgrantKey）と同じ補助金としてまとめた、人が確かめた制度（無ければ null）。
 * 同じJグランツの補助金のページを、公式のページ・もとにしたページにしている制度（callProgram の決まり1。ホームの補助金の締切の行も、これで引く）
 */
export const keyProgram = (key: string, src: CallProgramSource): Program | null => src.watchIndex.byKey.get(key)?.prog ?? null;

/**
 * 公募の動きと同じ公募の、人が確かめた制度。次のどちらかが合い、しかも同じ回（制度の締切が動きの締切と同じ日。
 * lib/updates.ts の sameRound）なら、同じ公募とみなす：
 *   1. 同じJグランツの補助金のページ：動きがリンクするJグランツのページと、制度が公式のページ・もとにしたページにしている
 *      Jグランツのページが同じ（ウォッチの索引が、同じ補助金として1つにまとめたもの。keyProgram）
 *   2. 同じ公募のページ：動きのリンクのどれかが、制度の公式のページ（link）か申請のページ（apply.url）と同じ
 * 制度の公式のページは、回をまたいだ制度の案内（事務局のトップページなど）のこともあるので、ページが同じでも、
 * 締切がちがえば、ほかの回・ほかの枠の公募として結ばない（その公募に、この制度の手順の期限を言わない）。
 * 公募（callKind が call）の動きだけを結ぶ（意見募集は、制度の受付ではない）。どれも合わなければ null
 */
export function callProgram(u: Pick<UpdateItem, 'id' | 'links' | 'stage' | 'deadline'>, src: CallProgramSource): Program | null {
  if (callKind(u) !== 'call' || !u.deadline) return null;
  const sameGrant = keyProgram(updateKey(u.id), src);
  if (sameGrant && sameRound(sameGrant, u.deadline)) return sameGrant;
  const pages = new Set(u.links.map(l => l.url).filter(isHttps));
  if (!pages.size) return null;
  return src.programs.find(p => sameRound(p, u.deadline) && [p.link.url, p.apply?.url].some(url => isHttps(url) && pages.has(url))) ?? null;
}

/**
 * Jグランツの補助金（受付中の補助金の一覧の1件）と同じ公募の、人が確かめた制度。callProgram の決まり1と同じ：
 * 同じJグランツの補助金のページを、制度が公式のページ・もとにしたページにしていて（ウォッチの索引が同じ補助金として1つにまとめたもの。
 * keyProgram）、同じ回（制度の締切が補助金の締切と同じ日。sameRound）。題が似ているだけでは結ばない。合わなければ null。
 * 受付中の補助金の札・一覧・数（lib/jgrants.ts の jgrantPhase・filterJGrants）は、これで引いた制度で、締切より前の手順の期限を読む
 */
export function grantProgram(g: Pick<JGrant, 'id' | 'end'>, src: CallProgramSource): Program | null {
  const prog = keyProgram(jgrantKey(g.id), src);
  return prog && sameRound(prog, g.end) ? prog : null;
}

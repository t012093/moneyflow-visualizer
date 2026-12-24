/**
 * 締切より前に済ませる手順の期限（制度のデータの cutoffs）の1文。制度をさがす・申請の準備の行と、ウォッチの締切、同じ公募の動き
 * （政策の動き・ウォッチの案件：UpdateBits.tsx の CallCut）で、同じことばと形で言う。形は styles/kit.css の .fd-cut・.fd-cutpast
 */
import { dayText } from '../lib/dates.ts';
import { CUT_PAST_NOTE, cutoffOf, cutPastText } from '../lib/find.ts';
import { NEAR_DAYS } from '../lib/watch.ts';
import type { Program } from '../types.ts';
import { KeepDates } from './KeepDates.tsx';

/**
 * 期限の前：「事業支援計画書（様式4）の発行依頼は、12月4日（金）まで。あと1日です。」（日付は lib/dates.ts の dayText）。もうすぐなら日数を朱に。
 * counted は、行の左の大きな数が、この期限までの日数のとき（ウォッチの締切）。同じ日数を、1つの行で2回は言わない
 */
export function CutChip({ p, today, counted }: { p: Program; today: string; counted?: boolean }) {
  const { next } = cutoffOf(p, today);
  if (!next) return null;
  return (
    <p className={`fd-cut${next.left <= NEAR_DAYS ? ' near' : ''}`}>
      <KeepDates text={`${next.what}は、${dayText(next.date, today)}まで。`} />
      {!counted && <b className="up-nw">{next.left === 0 ? 'きょうが最後の日です。' : `あと${next.left}日です。`}</b>}
    </p>
  );
}

/**
 * 期限を過ぎて締切の前：「…は12月4日（金）で締め切られました。」と、すでに依頼した人だけが申請できること。
 * ウォッチの締切でも使う（その締切で読むので、受付の事実だけを受け取る）。狭い画面でも、日付と短いかっこ書き（「12月4日」「（様式4）」）は途中で折らない
 */
export function CutPast({ p, today }: { p: Pick<Program, 'status' | 'deadline' | 'cutoffs'>; today: string }) {
  const { passed } = cutoffOf(p, today);
  if (!passed) return null;
  return (
    <p className="fd-cutpast">
      <b>
        <KeepDates text={`${cutPastText(passed, today)}。`} />
      </b>
      {CUT_PAST_NOTE}
    </p>
  );
}

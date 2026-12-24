/**
 * AIに渡す設定の要約。「AIに聞く」（chat/request.ts から使う）、申請の下書き（lib/draft.ts）、
 * マイページの「送るもの」の表示（components/me/InfoSection.tsx）が、どれもこの1つを使う。画面に出す文と、送る文は同じ。
 * 送るかどうかの約束（「設定の要約をAIに送る」がオンのときだけ）も、ここで決める。
 */
import type { ChatRequest, DraftRequest } from '../../../shared/chat.ts';
import { AIMS, BFORM, INCOME, INDUSTRY, KIDS, KIND, KOYO, OFORM, WORK } from '../content.ts';
import { PROFILE_FIELDS, type Profile, type ProfileField } from './profile.ts';

/** サーバーが受け付ける設定の要約の長さ（yukue/server/src/config.ts の既定、yukue/docs/server.md） */
export const MAX_PROFILE_CHARS = 600;

const FIELD_LABEL: Record<ProfileField, string> = {
  kids: '子ども',
  work: '働き方',
  koyo: '雇用保険',
  income: '世帯の年収のめやす',
  bform: '事業の形',
  industry: '業種',
  years: '創業からの年数',
  staff: '人数',
  aims: '取り組みたいこと',
  oform: '団体の形'
};

/** max 字までに切る（サーバーと同じく、JavaScript の文字列の長さで数える）。切ったときは最後を「…」にする。2つで1文字のものは途中で切らない */
function clip(text: string, max: number, mark = '…'): string {
  if (text.length <= max) return text;
  let end = max - mark.length;
  const c = text.charCodeAt(end - 1);
  if (end > 0 && c >= 0xd800 && c <= 0xdbff) end--;
  return text.slice(0, Math.max(0, end)) + mark;
}

/** 数の入力（従業員の数・創業からの年数）。数字だけのときに使う */
const num = (v: string): string | null => (/^\d{1,6}$/.test(v.trim()) ? String(Number(v.trim())) : null);

function fieldText(pf: Profile, f: ProfileField): string | null {
  switch (f) {
    case 'kids':
      return pf.kids.length ? pf.kids.map(k => KIDS[k]).join('・') : null;
    case 'work':
      return pf.work ? WORK[pf.work] : null;
    case 'koyo':
      return pf.koyo ? KOYO[pf.koyo] : null;
    case 'income':
      return pf.income ? INCOME[pf.income] : null;
    case 'bform':
      return pf.bform ? BFORM[pf.bform] : null;
    case 'industry':
      return pf.industry ? INDUSTRY[pf.industry] : null;
    case 'years': {
      const n = num(pf.years);
      return n == null ? null : n + '年';
    }
    case 'staff': {
      const n = num(pf.staff);
      return n == null ? null : n + '人';
    }
    case 'aims':
      return pf.aims.length ? pf.aims.map(a => AIMS[a]).join('・') : null;
    case 'oform':
      return pf.oform ? OFORM[pf.oform] : null;
  }
}

/**
 * AIに渡す設定の要約（マイページの項目の名前と、えらんだものの言い方。600字まで）。
 * 立場をえらんでいなければ空。その立場の画面にない項目（ほかの立場のときに入れた値）は入れない。
 * 例：「立場：個人／住んでいる都道府県：東京都／子ども：小・中学生／働き方：会社員・公務員」
 */
export function aiProfileSummary(pf: Profile): string {
  if (!pf.kind) return '';
  const parts = [`立場：${KIND[pf.kind]}`];
  if (pf.pref.trim()) parts.push(`${pf.kind === 'person' ? '住んでいる' : '活動している'}都道府県：${pf.pref.trim().slice(0, 10)}`);
  for (const f of PROFILE_FIELDS[pf.kind]) {
    const v = fieldText(pf, f);
    if (!v) continue;
    const label = f === 'staff' ? (pf.kind === 'npo' ? '職員の数' : '従業員の数') : FIELD_LABEL[f];
    parts.push(`${label}：${v}`);
  }
  return clip(parts.join('／'), MAX_PROFILE_CHARS);
}

/** 送る設定の要約。利用者が「設定の要約をAIに送る」を切っているとき、何も入れていないときは undefined */
export function profileForAi(pf: Profile): string | undefined {
  if (!pf.sendToAi) return undefined;
  return aiProfileSummary(pf) || undefined;
}

/* ---------- AIに送るもの（マイページの「情報の扱い」に出す） ---------- */

/**
 * 「AIに聞く」（ChatRequest）と下書き（DraftRequest）が送る項目ごとの言い方。キーは、送る中身のキーと同じ
 * （送る中身に項目がふえると、型の検査で止まる。aiProfile.test.ts は、組み立てた中身のキーと突き合わせる）。
 * どれも、このサイトのサーバーを通して、AIの会社（Anthropic）に渡る（yukue/docs/server.md「外に送るもの」）
 */
export const AI_SENDS: { chat: Record<keyof ChatRequest, string>; draft: Record<keyof DraftRequest, string> } = {
  chat: {
    messages: '質問と、それまでのやりとり（AIの答えもふくむ）',
    screen: '見ている画面の名前（開いている項目や制度の名前もふくむ）',
    profile: '設定の要約'
  },
  draft: {
    programId: 'どの制度の下書きか',
    answers: '下書きの問いへの答え',
    profile: '設定の要約'
  }
};

/**
 * マイページに出す「AIに送るもの」の2行。withProfile は、設定の要約を送るとき
 * （「設定の要約をAIに送る」がオンで、立場をえらんでいる。profileForAi が文を返すとき）。
 * 「AIに聞く」の設定の要約は、AIにつながると分かっているときだけ添える（chat/remote.ts）
 */
export function aiSendNotes(withProfile: boolean): { chat: string; draft: string } {
  const { chat, draft } = AI_SENDS;
  const chatItems = [chat.messages, chat.screen];
  const draftItems = [draft.programId, draft.answers, ...(withProfile ? [draft.profile] : [])];
  return {
    chat:
      `AIに聞く：${chatItems.join('、')}を送ります。` +
      (withProfile ? `${chat.profile}は、AIにつながると分かっているときだけ添えます（つながるか確かめているあいだと、つながらないあいだは送りません）。` : ''),
    draft: `下書き：「AIに下書きを頼む」を押したときに、${draftItems.join('、')}を送ります。`
  };
}

/** 送り先と、送ったあと（yukue/docs/server.md「保存するもの・ログに残すもの」） */
export const AI_SEND_AFTER = '送り先は、このサイトのサーバーと、AIの会社（Anthropic）です。サーバーは答え終えたら捨て、保存しません。記録（ログ）にも中身は残しません。';

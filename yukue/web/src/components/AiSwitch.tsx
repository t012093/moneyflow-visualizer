/**
 * 「設定の要約をAIに送る」の切りかえ。マイページ・申請の準備・「AIに聞く」の3か所に、同じものを出す（どれも同じ設定を変える）。
 * はじめはオフ（lib/profile.ts。前の版で保存した設定も、設定のファイルから読み込んだ設定も、オフから始める）。
 * 切りかえのそばに、送る要約を1行で書く（送るのと同じ関数 aiProfileSummary で作り、そのまま見せる）。どこでも全部を見せ、狭い画面でも切らない。
 * オフでも、かんたん応答と合う制度の判定は、このブラウザーの中で設定を使う。そのちがいは、すぐ下のたたんだ説明
 * （マイページ・申請の準備）と、入力欄の下の「くわしく」（「AIに聞く」）で言う（説明が長くなるので、ここには書かない）。
 */
import { AI_PROFILE_SWITCH } from '../content.ts';
import { aiProfileSummary } from '../lib/aiProfile.ts';
import { useApp, useUi } from '../state/context.ts';
import '../styles/aiswitch.css';

interface Props {
  /** 入力の id（マイページは pf-ai、申請の準備は ad-ai、「AIに聞く」は ch-pf） */
  id: string;
  /** 狭い場所（「AIに聞く」の入力欄の上）：字を小さくし、まわりの間をつめる */
  compact?: boolean;
}

/** 送る要約の1行。立場をえらんでいなければ、送るものが無いと言う */
export function aiSwitchLine(summary: string, on: boolean): string {
  if (!summary) return '立場をえらぶまでは、オンにしても送りません。';
  return `${on ? '送る要約' : 'オンにすると送る要約'}：「${summary}」`;
}

export function AiSwitch({ id, compact = false }: Props) {
  const { store } = useApp();
  const { pf } = useUi();
  const line = aiSwitchLine(aiProfileSummary(pf), pf.sendToAi);
  return (
    <label className={compact ? 'sw ai-sw ai-sw-c' : 'sw ai-sw'} htmlFor={id}>
      <input type="checkbox" id={id} checked={pf.sendToAi} onChange={e => store.setSendToAi(e.target.checked)} />
      <span className="ai-sw-t">
        {AI_PROFILE_SWITCH}
        <small className="ai-sw-what">{line}</small>
      </span>
    </label>
  );
}

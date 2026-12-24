/**
 * 申請の準備の下書きを作る・入れる操作。ひな形（いつでも）と、AIのサーバーが設定されているときだけの「AIに下書きを頼む」。
 * AIがうまくいかなければ、理由を1行で伝える。いまの下書きがあれば、そのまま残す（ないときだけ、ひな形で作る。lib/draft.ts）。
 * 下書きは、全部の欄を1回で書く。ほかのタブで記録が変わっていたら書かずに、そう1行で言う
 * （AIに頼む前に確かめる。答えを待つあいだに変わったら、答えは捨てずに画面に残し、入れるかどうかを決めてもらう）
 */
import { useEffect, useRef, useState } from 'react';
import { requestDraft } from '../../lib/api.ts';
import { hasDraft, newAppRecord } from '../../lib/apply.ts';
import { askDraft, draftStep } from '../../lib/draft.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { Program, ProgramApply } from '../../types.ts';
import { claimStale, STALE_LINE, type StaleArea } from '../Unsaved.tsx';
import type { ApplyActs } from './record.tsx';

/** ボタンのあとの知らせ。stale は、ほかのタブで記録が変わっていて書かなかった（n はその操作の番号。次に何かを書いたら消す） */
export type Note = { pid: string; text: string; kind: 'info' | 'ai' | 'fallback' | 'stale'; n?: number };
/** 書けなかった下書き（答えを待つあいだに、ほかのタブで記録が変わった）。捨てずに画面に残す */
export type Kept = { pid: string; parts: Record<string, string>; text: string; kind: 'ai' | 'fallback' | 'info'; note: string | null };
/** 下書きを置きかえる前に、もう一度押してもらうボタン（'kept' は、残した下書きを入れる） */
type Arm = '' | 'local' | 'ai' | 'kept';

export interface DraftDesk {
  note: Note | null;
  /** AIが下書きに添えたひとこと */
  aiNote: string;
  busy: boolean;
  arm: Arm;
  kept: Kept | null;
  /** AIに送るものの切りかえの入れ物に付けるもの */
  sendArea: StaleArea;
  makeLocal: () => void;
  makeAi: () => Promise<void>;
  stop: () => void;
  /** 残した下書きを入れたら true */
  putKept: () => boolean;
  dropKept: () => void;
}

export function useDraftDesk(p: Program, d: NonNullable<ProgramApply['draft']> | null, acts: Pick<ApplyActs, 'lost' | 'claim'>): DraftDesk {
  const { store } = useApp();
  const st = useUi();
  const [note, setNote] = useState<Note | null>(null);
  const [aiNote, setAiNote] = useState<{ pid: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [arm, setArm] = useState<Arm>('');
  const [kept, setKept] = useState<Kept | null>(null);
  const abort = useRef<AbortController | null>(null);
  const sendBefore = useRef(0);
  useEffect(() => () => abort.current?.abort(), []);
  // ほかの制度に移ったら、「もう一度押すと」をやめる
  useEffect(() => setArm(''), [p.id]);

  const a = st.apps[p.id] ?? newAppRecord();
  const drafted = hasDraft(d, a);
  const say = (text: string, kind: Note['kind'] = 'info'): void => setNote({ pid: p.id, text, kind });

  const needAnswers = (): boolean => {
    if (a.q1.trim() && a.q2.trim()) return false;
    say('2つの質問に答えてから押してください。');
    return true;
  };
  const confirmReplace = (mode: Arm): boolean => {
    if (!drafted || arm === mode) return true;
    setArm(mode);
    say('もう一度押すと、いまの下書きを置きかえます。');
    return false;
  };
  /** ほかのタブで記録が変わっていて、しなかったとき：知らせの行で言う。記録が消えていたら、最初の段階へ戻って、帯の下で言う */
  const refused = (): void => {
    setArm('');
    if (acts.lost()) {
      acts.claim();
      return;
    }
    const n = store.getState().stale;
    claimStale(n);
    setNote({ pid: p.id, text: STALE_LINE, kind: 'stale', n });
  };
  const makeLocal = (): void => {
    // 答えの確かめ・置きかえの確認の前に、いまの記録かを確かめる（ほかのタブで答えが変わっていることもあるので）
    if (!store.isCurrent('apps')) {
      refused();
      return;
    }
    if (needAnswers() || !confirmReplace('local')) return;
    setArm('');
    setAiNote(null);
    const r = store.makeDraft(p.id);
    if (r === 'made') say('ひな形で下書きを作りました。色のついた【要記入】を書き足し、事実を確かめてください。');
    else if (r === 'stale') refused();
    else if (r === 'need-answers') say('2つの質問に答えてから押してください。');
  };
  /** base は、AIに頼んだときの記録（そのあとにほかのタブが記録を変えていたら、書かずに残す） */
  const put = (k: Kept, base?: ReturnType<typeof store.draftBase>): boolean => {
    if (base ? store.setDraftSince(p.id, k.parts, base) : store.setDraft(p.id, k.parts)) {
      setKept(null);
      say(k.text, k.kind);
      setAiNote(k.note ? { pid: p.id, text: k.note } : null);
      return true;
    }
    setKept(k);
    refused();
    return false;
  };
  const makeAi = async (): Promise<void> => {
    if (!d || busy) return;
    // 頼む前に、いまの記録と設定かを確かめる（書けない下書きのために頼まない。「設定の要約をAIに送る」を、ほかのタブで切っていたら送らない）
    if (!store.isCurrent('apps') || !store.isCurrent('profile')) {
      refused();
      return;
    }
    if (needAnswers() || !confirmReplace('ai')) return;
    setArm('');
    setAiNote(null);
    setKept(null);
    setBusy(true);
    say('AIが下書きを書いています…');
    const base = store.draftBase(p.id);
    const ctl = new AbortController();
    abort.current = ctl;
    // 送るのは、いま確かめた中身（保存されている記録と設定）
    const cur = store.getState();
    const rec = cur.apps[p.id] ?? newAppRecord();
    const out = await askDraft({ programId: p.id, spec: d, q1: rec.q1, q2: rec.q2, pf: cur.pf, request: requestDraft, signal: ctl.signal });
    abort.current = null;
    setBusy(false);
    // AIの下書きを使えなかったとき、いまの下書きは消さない（ないときだけ、ひな形で作る）
    const next = draftStep(out, drafted);
    const extra = out.mode === 'ai' ? out.note || null : null;
    if (!next.parts) {
      say(next.text, next.kind);
      setAiNote(extra ? { pid: p.id, text: extra } : null);
      return;
    }
    const parts = Object.fromEntries(d.parts.map(x => [x.id, next.parts?.[x.id] ?? '']));
    put({ pid: p.id, parts, text: next.text, kind: next.kind, note: extra }, base);
  };
  const mine = <T extends { pid: string }>(x: T | null): T | null => (x?.pid === p.id ? x : null);
  const snap = (): void => {
    sendBefore.current = store.getState().stale;
  };
  const check = (): void => {
    if (store.getState().stale !== sendBefore.current) refused();
  };
  return {
    note: mine(note),
    aiNote: mine(aiNote)?.text ?? '',
    busy,
    arm,
    kept: d ? mine(kept) : null,
    sendArea: { onClickCapture: snap, onClick: check, onChangeCapture: snap, onChange: check },
    makeLocal,
    makeAi,
    stop: () => abort.current?.abort(),
    putKept: () => {
      const k = mine(kept);
      if (!k || !confirmReplace('kept')) return false;
      setArm('');
      return put(k);
    },
    dropKept: () => {
      setKept(null);
      setArm('');
    }
  };
}

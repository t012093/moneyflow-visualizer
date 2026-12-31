/** 申請の準備の「下書きをつくる」：2つの質問、下書きを作るボタン、AIに送るもの、下書きの欄。操作は draft.ts */
import { Fragment, useEffect, useRef } from 'react';
import { AI_PROFILE_LOCAL, AI_PROFILE_RULE } from '../../content.ts';
import { apiBase } from '../../lib/api.ts';
import { hasDraft } from '../../lib/apply.ts';
import { OVER_LINE } from '../../lib/applyPage.ts';
import { draftProfile, splitPlaceholders } from '../../lib/draft.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { ProgramApply } from '../../types.ts';
import { AiSwitch } from '../AiSwitch.tsx';
import { Ic } from '../Icons.tsx';
import { Fold, P } from '../Kit.tsx';
import { Sure } from '../Sure.tsx';
import { StaleText } from '../Unsaved.tsx';
import { focusQuietly } from '../viewFocus.ts';
import { Law, StepSection, type StepProps } from './ApplySteps.tsx';
import type { DraftDesk } from './draft.ts';

type Spec = NonNullable<ProgramApply['draft']>;
/** 「ひな形で下書きを作る」のボタンの id */
const MAKE_ID = 'ap-make';
/** 「AIに下書きを頼む」のボタンの id */
const AI_ID = 'ap-ai';
/** 「この下書きを入れる」のボタンの id */
const PUT_ID = 'ap-put';

/** 下書きの1つの欄。【要記入：…】に色をつける（うしろに同じ文を置いて印をつけ、入力欄は透明にする） */
function DraftField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const pieces = splitPlaceholders(value);
  const n = pieces.filter(x => x.fill).length;
  return (
    <div className="ap-q">
      <p className="ap-part">
        <label htmlFor={id}>{label}</label>
        <span id={`${id}-n`}>{!value.trim() ? 'まだ書いていません' : n > 0 ? `書き足すところ ${n}` : '書き足すところはありません'}</span>
      </p>
      <div className="ap-hl">
        <div className="ta ap-hl-b" aria-hidden="true">
          {pieces.map((x, i) => (x.fill ? <mark key={i}>{x.text}</mark> : <span key={i}>{x.text}</span>))}
          {'\n​'}
        </div>
        <textarea className="ta" id={id} rows={5} value={value} aria-describedby={`${id}-n`} onChange={e => onChange(e.target.value)} />
      </div>
    </div>
  );
}

/** いまの下書きが消える前に言うこと */
const SURE = {
  local: 'いまの下書きを、ひな形に置きかえます。もとに戻せません。',
  ai: 'AIの下書きができたら、いまの下書きと置きかえます。もとに戻せません。',
  kept: 'いまの下書きを、この下書きに置きかえます。もとに戻せません。'
} as const;

/** 置きかえる前の確かめ（押したボタンの場所に出す） */
const Replace = ({ desk, arm, back, onYes }: { desk: DraftDesk; arm: keyof typeof SURE; back: string; onYes: () => void }) => (
  <Sure key={arm} label="置きかえる前の確認" line={SURE[arm]} yes={arm === 'ai' ? 'AIに頼む' : '置きかえる'} back={back} stay onYes={onYes} onNo={desk.disarm} />
);

/** 書けなかった下書き。中身を見て、入れるか捨てるかを決めてもらう */
export function KeptDraft({ desk, spec, onPut }: { desk: DraftDesk; spec: Spec; onPut: () => void }) {
  const { kept } = desk;
  if (!kept) return null;
  const put = (): void => {
    if (desk.putKept()) onPut();
  };
  return (
    <div className="fd-kept" role="group" aria-labelledby="ap-kept">
      <p id="ap-kept">
        <b>{kept.kind === 'ai' ? 'AIの下書き' : 'ひな形の下書き'}</b>
        {'は、まだ下書きの欄に入れていません。'}
      </p>
      <Fold label="中身を見る">
        {spec.parts.map(x => (
          <p key={x.id}>
            <b>{x.name}</b>
            <br />
            {kept.parts[x.id] ?? ''}
          </p>
        ))}
      </Fold>
      {desk.arm === 'kept' ? (
        <Replace desk={desk} arm="kept" back={PUT_ID} onYes={put} />
      ) : (
        <div className="k-acts">
          <button className="btn" id={PUT_ID} type="button" onClick={put}>
            この下書きを入れる
          </button>
          <button className="btn btn-ghost" type="button" onClick={desk.dropKept}>
            捨てる
          </button>
        </div>
      )}
    </div>
  );
}

/** AIに頼むときに、何をどこへ送るか */
function SendNote({ desk }: { desk: DraftDesk }) {
  const profile = draftProfile(useUi().pf);
  return (
    <div className="ap-send" {...desk.sendArea}>
      <P>
        <b>AIに頼むときに送るもの：</b>
        {profile ? '2つの答えと、設定の要約' : '2つの答え（設定は送りません）'}
      </P>
      <AiSwitch id="ad-ai" />
      <Fold label="送るものと送り先を見る">
        {profile && <P>{`設定の要約：「${profile}」`}</P>}
        <P>送り先は、このサイトのサーバーと、AIの会社（Anthropic）です。サーバーは答えたあとに捨て、保存しません。記録（ログ）にも中身は残しません。</P>
        <P>{AI_PROFILE_RULE}</P>
        <P>{AI_PROFILE_LOCAL}</P>
      </Fold>
    </div>
  );
}

/** ボタンのあとの知らせ */
function DraftNote({ desk }: { desk: DraftDesk }) {
  const { note } = desk;
  const stale = useUi().stale;
  return (
    <p className="ap-msg" role="status">
      {note?.kind === 'stale' ? note.n === stale && <StaleText key={note.n} n={note.n ?? 0} /> : note?.text}
    </p>
  );
}

/**
 * 開いているあいだに受付が終わったとき：打っている欄はそのまま残し（views/ApplyView.tsx）、終わったことと、書いた文がどうなるかを言う。
 * 作るボタンと、AIに送るものは、もう出さない（終わった回の申請書を書かせない）
 */
function Closed({ wrote }: { wrote: boolean }) {
  const unsaved = useUi().unsaved.includes('apps');
  return (
    <P>
      <b>{OVER_LINE}</b>
      {wrote && (unsaved ? '書いた文は、このブラウザーに保存できていません。' : '書いた文は、このブラウザーに残っています。')}
      この欄は、この画面を離れると出なくなります。
      {wrote && 'いるものは、写しておいてください。'}
    </P>
  );
}

export function DraftStep({ spec: d, desk, holes, onPut, ...s }: StepProps & { spec: Spec; desk: DraftDesk; holes: number; onPut: () => void }) {
  const { store } = useApp();
  const server = apiBase();
  const { a, p } = s;
  const drafted = hasDraft(d, a);
  const ready = drafted && !holes;
  const count = !drafted ? '2つの質問に答えます' : holes ? `書き足すところ あと${holes}か所` : '書き足すところは、もうありません';
  const mark = [ready && 'is-done', s.line.on.has('draft') && 'is-line', s.todo?.at === 'draft' && 'is-next'].filter(Boolean).join(' ');
  // AIの答えを待つあいだに押したボタン（「やめる」・押せなくなったボタン）からフォーカスが外れていたら、「AIに下書きを頼む」へ戻す
  const waited = useRef(false);
  const { busy } = desk;
  useEffect(() => {
    const at = document.activeElement;
    const b = document.getElementById(AI_ID);
    if (waited.current && !busy && b && (!at || at === document.body)) focusQuietly(b);
    waited.current = busy;
  }, [busy]);
  const ask = (k: 'q1' | 'q2') => (
    <div className="ap-q">
      <label htmlFor={`a${k}`}>{d[k]}</label>
      <textarea className="ta" id={`a${k}`} rows={3} placeholder={d[`${k}ph`]} value={a[k]} onChange={e => s.acts.act(() => store.setAnswer(p.id, k, e.target.value), k)} />
      {s.acts.staleHere(k)}
    </div>
  );
  return (
    <StepSection n={2} no={s.no} now={s.now} reached={s.line.reached(2)} side={!s.over && <P className="k-cn" role="status">{count}</P>} acts={s.acts}>
      <div className={`k-end ap-mid ${mark}`}>
        <span className="k-o" aria-hidden="true">
          <Ic name="check" />
        </span>
        <div className="ap-end">
          {s.over && <Closed wrote={!!a.q1.trim() || !!a.q2.trim() || drafted} />}
          {ask('q1')}
          {ask('q2')}
          {!s.over && (desk.arm === 'local' || desk.arm === 'ai') && (
            <Replace desk={desk} arm={desk.arm} back={desk.arm === 'ai' ? AI_ID : MAKE_ID} onYes={desk.arm === 'ai' ? () => void desk.makeAi() : desk.makeLocal} />
          )}
          {(s.over ? desk.busy : desk.arm !== 'local' && desk.arm !== 'ai') && (
            <div className="k-acts">
              {!s.over && (
                <button className={drafted ? 'btn btn-ghost' : 'btn'} id={MAKE_ID} type="button" onClick={desk.makeLocal} disabled={desk.busy}>
                  {drafted ? 'ひな形で作り直す' : 'ひな形で下書きを作る'}
                </button>
              )}
              {server && !s.over && (
                <button className="btn btn-ghost" id={AI_ID} type="button" onClick={() => void desk.makeAi()} disabled={desk.busy}>
                  AIに下書きを頼む
                </button>
              )}
              {desk.busy && (
                <button className="lnk" type="button" onClick={desk.stop}>
                  やめる
                </button>
              )}
            </div>
          )}
          <DraftNote desk={desk} />
          <Law />
          <KeptDraft desk={desk} spec={d} onPut={onPut} />
          {desk.aiNote && <P className="ap-quiet">{desk.aiNote}</P>}
          {/* 欄が消えても（ほかのタブで記録が消された）、書けなかったことの1行は、欄のあった所に出す */}
          {d.parts.map(x => (
            <Fragment key={x.id}>
              {drafted && <DraftField id={`ad-${x.id}`} label={x.name} value={a.draft[x.id] ?? ''} onChange={v => s.acts.act(() => store.setDraftPart(p.id, x.id, v), x.id, 'aq1')} />}
              {s.acts.staleHere(x.id)}
            </Fragment>
          ))}
          {server && !s.over && <SendNote desk={desk} />}
        </div>
      </div>
    </StepSection>
  );
}

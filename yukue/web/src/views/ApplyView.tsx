/**
 * 申請の準備（#apply/制度/段階）。1枚のページに、対象を確かめる → 書類をそろえる → 下書き → 提出する を、1本の縦の線でつないで並べる。
 * 段階は、制度のデータにあるものだけ（lib/apply.ts の applySteps。受付が終わった回には、下書きの段階を出さない。開いているあいだに終わったときは、離れるまで残す）。
 * 段階の見出しを押すと、その段階のアドレスになる（履歴に積む。「戻る」で前の所。動かし方は components/apply/place.ts）。
 * 手伝うのは、ご本人が自分の申請書を書くところまで。提出は、ご本人が公式の窓口で行う（ゆくえは送信を代行しない。理由は content.ts の LAW_NOTE）。
 * 開いただけでは記録を作らない。記録は、印を付けたり、答えを書いたりしたときにできる
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApplyMenu, ApplyNone } from '../components/apply/ApplyMine.tsx';
import { DraftStep, KeptDraft } from '../components/apply/ApplyDraft.tsx';
import { Checked, CheckStep, itemId, NeedsStep, SubmitStep, type StepProps } from '../components/apply/ApplySteps.tsx';
import { useDraftDesk } from '../components/apply/draft.ts';
import { NAME_ID, showItem, useStepPlace } from '../components/apply/place.ts';
import { useApplyActs } from '../components/apply/record.tsx';
import { CutChip, CutPast } from '../components/CutLine.tsx';
import { Band, Fold, Ja, Num, P, Section } from '../components/Kit.tsx';
import { WaitButton } from '../components/ProgramAct.tsx';
import { StaleLine } from '../components/StaleLine.tsx';
import { NotHereLine } from '../components/States.tsx';
import { SaveNote } from '../components/Unsaved.tsx';
import { say } from '../components/viewFocus.ts';
import type { Model } from '../data/model.ts';
import { applyLead, applySteps, draftText, hasDraft, hasDraftText, newAppRecord, stepIn, type AppRecord } from '../lib/apply.ts';
import { applyAnswer, applySupport, cutInBand, lineOf, OVER_LINE, todoOf, type Todo } from '../lib/applyPage.ts';
import { isOver, statusLine } from '../lib/find.ts';
import { matchProgram } from '../lib/match.ts';
import { holesOf, prepOf, type Prep } from '../lib/prep.ts';
import { useApp, useUi } from '../state/context.ts';
import { applyArgOf, routeHref, textArg } from '../state/route.ts';
import { applyStepTarget } from '../state/target.ts';
import type { Program, ProgramApply } from '../types.ts';
import '../styles/apply.css';

/**
 * いま準備する制度。アドレスに制度のIDがあれば、それだけを見る（申請の準備ができない・見つからないIDなら null）。
 * IDがなければ、前に開いていた制度（このサイトの中のボタンで画面を開いたとき）。どちらもなければ null（ほかの制度を勝手に出さない）。
 * アドレス（#apply）や「戻る」で来たときは、前に開いていた制度は無いことにする（state/store.ts の patchForArg）ので、準備の記録の一覧になる
 */
export function applyTarget(programs: Model['programs'], arg: string, applyId: string | null): { p: Program | null; asked: string } {
  const asked = arg ? applyArgOf(arg).id : '';
  const id = asked || applyId || '';
  return { p: id ? (programs.find(x => x.id === id && x.apply) ?? null) : null, asked };
}

/**
 * いまの段階（content.ts の ASTEPS の番号）。アドレスに段階があればそれ（#apply/制度/段階）。なければ、この端末の記録で
 * 最後に進めた段階。記録もなければ「対象を確かめる」（ほかの人から届いたアドレスは、そこから始まる）。
 * どれも、その制度にない段階（前の版の記録やアドレスが指す「下書き」、受付が終わった回の「下書き」など）なら、その前にある段階のうち、
 * いちばん後ろ（lib/apply.ts の stepIn）。over は、受付が終わった回か（lib/find.ts の isOver）
 */
export function applyStepOf(ap: Pick<ProgramApply, 'needs' | 'draft'>, arg: string, rec: AppRecord | undefined, over = false): number {
  return stepIn(applySteps(ap, over), (arg ? applyArgOf(arg).step : null) ?? rec?.step ?? 0);
}

/** 「次の項目へ」の行き先：印を付ける項目、下書きの空いている欄（答え → 作るボタン → 【要記入】の残る欄か、空の欄）、提出の印 */
function todoId(todo: Todo, prep: Prep, ap: ProgramApply, a: AppRecord): string {
  if (todo.item) return itemId(prep, todo.item);
  if (todo.at !== 'draft' || !ap.draft) return 'ap-end';
  if (!hasDraft(ap.draft, a)) return !a.q1.trim() ? 'aq1' : !a.q2.trim() ? 'aq2' : 'ap-make';
  const part = ap.draft.parts.find(x => holesOf({ ...ap.draft!, parts: [x] }, a));
  return part ? `ad-${part.id}` : 'ap-end';
}

/** 帯の、答えの下の行：いつまでと金額（か、期限の説明）、先の手順の期限、次にすること */
function Support({ p, a, todo }: { p: Program; a: AppRecord; todo: Todo | null }) {
  const today = useUi().today;
  const s = applySupport(p, a, today);
  return (
    <>
      {(s.day || s.text) && (
        <p className="k-sup">
          {s.day && <b className="ap-day">{s.day.split(/(?<=年)/).map(x => <span className="nb" key={x}>{x}</span>)}</b>}
          <wbr />
          <span>
            <Ja text={s.text} title={!!s.day} />
          </span>
        </p>
      )}
      {!a.done && cutInBand(p, today) && (
        <div className="k-sup ap-cut">
          <CutChip p={p} today={today} />
          <CutPast p={p} today={today} />
        </div>
      )}
      {todo && <P className="k-sup">{todo.text}</P>}
    </>
  );
}

/** 下書きを1つの文章にまとめてコピーする（受付が終わったあとも、前に書いたものを取り出せる） */
function CopyDraft({ text }: { text: string }) {
  const [label, setLabel] = useState('');
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const tell = (t: string): void => {
    setLabel(t);
    say(t);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLabel(''), 1800);
  };
  const copy = (): void => {
    void (async () => navigator.clipboard.writeText(text))().then(
      () => tell('コピーしました'),
      () => tell('コピーできませんでした')
    );
  };
  return (
    <button className="lnk" type="button" onClick={copy}>
      {label || '下書きをコピー'}
    </button>
  );
}

/** この制度の対象・金額・受付と、公式ページ。制度をさがすの、この制度の行へのリンク */
function AboutProgram({ p, ap }: { p: Program; ap: ProgramApply }) {
  const today = useUi().today;
  const rows: [string, ReactNode][] = [
    ['対象', p.who],
    ['金額', `${p.amt}${p.amtNote ? `。${p.amtNote}` : ''}`],
    ['受付', statusLine(p, today)],
    ['担当', p.by],
    ['この画面で手伝うこと', applyLead(ap, isOver(p, today))]
  ];
  return (
    <Section id="ap-about" title="この制度について">
      <Fold label="制度のくわしい内容">
        <dl className="k-dl">
          {rows.map(
            ([k, v]) =>
              v && (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{typeof v === 'string' ? <Ja text={v} /> : v}</dd>
                </div>
              )
          )}
        </dl>
        <Checked p={p} today={today} />
      </Fold>
      <p className="ap-words">
        <a className="lnk" href={routeHref('find', textArg(p.id))}>
          この制度のページを開く
        </a>
      </p>
    </Section>
  );
}

/**
 * この画面を開いたとき（制度を切りかえたときも）に、まだ受付が終わっていなかったか。下書きを書いているあいだに締切の時刻が来ても、
 * 打っている欄を消さないため：開いているあいだは下書きの段階を残し、開き直せば出さない
 */
function useOpenedInTime(id: string, over: boolean): boolean {
  const [at, setAt] = useState({ id, open: !over });
  if (at.id === id) return at.open;
  setAt({ id, open: !over });
  return !over;
}

function Prepare({ p, ap, arg }: { p: Program; ap: ProgramApply; arg: string }) {
  const { store, model } = useApp();
  const st = useUi();
  const today = st.today;
  const over = isOver(p, today);
  const inTime = useOpenedInTime(p.id, over);
  // 下書きの段階を出さない：開いたときに、もう受付が終わっていた回
  const noDraft = over && !inTime;
  const ended = over && inTime;
  useEffect(() => {
    if (ended) say(OVER_LINE);
  }, [ended, p.id]);
  const steps = applySteps(ap, noDraft);
  const step = applyStepOf(ap, arg, st.apps[p.id], noDraft);
  const own = useStepPlace(p.id, p.name, arg ? applyArgOf(arg).step : null, step);
  const acts = useApplyActs(p.id, step, own);
  const desk = useDraftDesk(p, ap.draft);
  const a = st.apps[p.id] ?? newAppRecord();
  const prep = prepOf(p, st.pf, st.apps[p.id], today);
  const spec = noDraft ? null : ap.draft;
  const drafted = hasDraft(ap.draft, a);
  const holes = holesOf(ap.draft, a);
  const todo = todoOf(prep, drafted);
  const line = lineOf(prep, spec ? drafted && !holes : null);
  const answer = applyAnswer(p, a, today);
  const onDone = (on: boolean, at: string): void => acts.act(() => store.setDone(p.id, on), at, on ? 'ap-done-t' : at ? 'ap-done-b' : NAME_ID);
  const onPut = (): void => acts.backTo(`ad-${ap.draft?.parts[0]?.id ?? ''}`);
  const props = (n: number): StepProps => ({ p, ap, a, prep, todo, line, no: steps.indexOf(n) + 1, now: step, over, acts });
  const action = a.done ? (
    <button className="lnk" key="undo" type="button" onClick={() => onDone(false, '')}>
      提出の記録を消す
    </button>
  ) : over ? (
    <WaitButton p={p} main />
  ) : (
    todo && (
      <button className="btn" key="next" type="button" onClick={() => showItem(todoId(todo, prep, ap, a))}>
        {todo.label}
      </button>
    )
  );
  return (
    <section className="view ap" id="v-apply" data-view="apply">
      <Band
        title="申請の準備"
        local={<ApplyMenu current={p} />}
        top={
          // この画面で読みはじめるのは、制度の名前（画面を切り替えたときのフォーカス：viewFocus.ts の mainTarget）
          <h2 className="k-top" id={NAME_ID} data-start>
            <Ja text={p.name} title />
          </h2>
        }
        answer={'left' in answer ? <>締切まで、あと<Num n={answer.left} after="日。" /></> : answer.text}
        support={
          <>
            <Support p={p} a={a} todo={todo} />
            <StaleLine />
          </>
        }
        action={action}
      />
      {/* 知らない段階の名前のアドレス、保存できていないこと、ほかのタブで記録が変わっていて、しなかった操作（言うことがあるときだけ、場所を取る） */}
      <div className="k-strip ap-strip">
        <NotHereLine target={applyStepTarget(model, arg)} />
        <SaveNote keys={['apps']} what="この準備の記録" />
        {acts.staleHere('')}
        {!spec && ap.draft && <KeptDraft desk={desk} spec={ap.draft} onPut={onPut} />}
      </div>
      <div className="k-steps">
        <CheckStep {...props(0)} m={matchProgram(p, st.pf)} />
        {steps.includes(1) && <NeedsStep {...props(1)} />}
        {spec && <DraftStep {...props(2)} spec={spec} desk={desk} holes={holes} onPut={onPut} />}
        <SubmitStep {...props(3)} holes={holes} onDone={onDone} copy={hasDraftText(ap.draft, a) && ap.draft && <CopyDraft text={draftText(ap.draft, a)} />} />
      </div>
      <AboutProgram p={p} ap={ap} />
    </section>
  );
}

export function ApplyView() {
  const { model } = useApp();
  const st = useUi();
  // 申請の準備の制度は、アドレス（#apply/制度/段階）から store が決める（state/store.ts の patchForArg）
  const arg = st.view === 'apply' ? st.arg : '';
  const { p, asked } = applyTarget(model.programs, arg, st.applyId);
  return p?.apply ? <Prepare p={p} ap={p.apply} arg={arg} /> : <ApplyNone asked={asked} />;
}

/**
 * 申請の準備：対象の確認 → そろえるもの → 下書き → 提出。段階は、制度のデータにあるものだけ（lib/apply.ts の applySteps：
 * そろえるものの一覧がない制度・下書きのひな形がない制度には、その段階を出さず、リードもできることだけを言う。
 * 受付が終わった回には、ひな形があっても下書きの段階を出さない）。
 * 段階はアドレスにも書く（#apply/制度/段階。state/route.ts の applyArg）。段階を変えるたびに履歴に積むので、「戻る」で前の段階、
 * 「進む」で次の段階。読み込み直しても同じ段階。段階のないアドレス（#apply/制度）は、この端末の記録で最後にえらんだ段階、
 * 記録がなければ「対象の確認」から。
 * 手伝うのは、ご本人が自分の申請書を書くところまで。提出は、ご本人が公式の窓口で行う（ゆくえは送信を代行しない。理由は content.ts の LAW_NOTE）。
 * 下書きは、端末の中のひな形（いつでも）と、AIのサーバーが設定されているときだけの「AIに下書きを頼む」。
 * AIがうまくいかなければ、理由を1行で伝える。いまの下書きがあれば、そのまま残す（ないときだけ、ひな形で作る。lib/draft.ts）。
 * 下書き（ひな形・AI）は、全部の欄を1回で書く。ほかのタブで記録が変わっていたら書かずに、そう1行で言う
 * （AIに頼む前に確かめる。答えを待つあいだに変わったら、答えは捨てずに画面に残し、入れるかどうかを決めてもらう）。
 * 開いただけでは記録を作らない。記録は、段階を進めたり、答えを書いたりしたときにできる。
 */
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { AiSwitch } from '../components/AiSwitch.tsx';
import { CheckLegend, CutChip, CutPast, DueChip, Fold, LevelMark, OfficialLink, Tick } from '../components/FindBits.tsx';
import { Ic } from '../components/Icons.tsx';
import { NotHere, NotHereLine } from '../components/States.tsx';
import { say as announce } from '../components/viewFocus.ts';
import { claimStale, SaveNote, STALE_LINE, StaleLine, StaleText, useStale } from '../components/Unsaved.tsx';
import { AI_PROFILE_LOCAL, AI_PROFILE_RULE, ASTEPS, LV } from '../content.ts';
import { LAW_SECTION_ID } from '../lib/about.ts';
import { apiBase, requestDraft } from '../lib/api.ts';
import { applyLead, applySteps, doneText, draftText, hasDraft, newAppRecord, stepIn, submitLink, type AppRecord } from '../lib/apply.ts';
import { askDraft, countPlaceholders, draftProfile, draftStep, splitPlaceholders } from '../lib/draft.ts';
import { cardChecks, cutoffOf, isOver, statusLine } from '../lib/find.ts';
import { dayText } from '../lib/dates.ts';
import { matchProgram } from '../lib/match.ts';
import { useApp, useUi } from '../state/context.ts';
import { applyArg, applyArgOf, routeHref, textArg } from '../state/route.ts';
import type { UiState } from '../state/store.ts';
import { applyStepTarget } from '../state/target.ts';
import type { Model } from '../data/model.ts';
import type { Program, ProgramApply } from '../types.ts';
import '../styles/find.css';

const COPY_LABEL = '下書きをコピー';

/**
 * いま準備する制度。アドレスに制度のIDがあれば、それだけを見る（申請の準備ができない・見つからないIDなら null）。
 * IDがなければ、前に開いていた制度。どちらもなければ null（ほかの制度を勝手に出さない）
 */
export function applyTarget(programs: Model['programs'], arg: string, applyId: string | null): { p: Program | null; asked: string } {
  const asked = arg ? applyArgOf(arg).id : '';
  const id = asked || applyId || '';
  return { p: id ? (programs.find(x => x.id === id && x.apply) ?? null) : null, asked };
}

/**
 * いま出す段階（content.ts の ASTEPS の番号）。アドレスに段階があればそれ（#apply/制度/段階）。なければ、この端末の記録で
 * 最後にえらんだ段階。記録もなければ「対象の確認」（ほかの人から届いたアドレスは、そこから始まる）。
 * どれも、その制度にない段階（前の版の記録やアドレスが指す「下書き」、受付が終わった回の「下書き」など）なら、その前にある段階のうち、
 * いちばん後ろ（lib/apply.ts の stepIn）。over は、受付が終わった回か（lib/find.ts の isOver）
 */
export function applyStepOf(ap: Pick<ProgramApply, 'needs' | 'draft'>, arg: string, rec: AppRecord | undefined, over = false): number {
  return stepIn(applySteps(ap, over), (arg ? applyArgOf(arg).step : null) ?? rec?.step ?? 0);
}

/**
 * 段階の名前。狭い画面で、ことばの途中で折り返さないように、区切ってよい所（「対象の｜確認」「そろえる｜もの」）にだけ <wbr> を置く
 * （CSS は keep-all。読み上げ・文字には何も足さない）
 */
function StepName({ n }: { n: number }) {
  const parts = (ASTEPS[n] ?? '').split(/(?<=の)(?=.)|(?=もの$)/);
  return (
    <>
      {parts.map((x, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {x}
        </Fragment>
      ))}
    </>
  );
}

/** 下書きの1つの欄。【要記入：…】に色をつける（うしろに同じ文を置いて印をつけ、入力欄は透明にする） */
function DraftField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const pieces = splitPlaceholders(value);
  const n = pieces.filter(x => x.fill).length;
  return (
    <div className="field">
      <div className="fd-part-h">
        <label className="f-l" htmlFor={id}>
          {label}
        </label>
        <span className="fd-fill" id={`${id}-n`}>
          {n > 0 ? (
            <>
              <i aria-hidden="true" />
              書き足すところ <b>{n}</b>
            </>
          ) : (
            '書き足すところはありません'
          )}
        </span>
      </div>
      <div className="fd-hl">
        <div className="ta fd-hl-back" aria-hidden="true">
          {pieces.map((x, i) => (x.fill ? <mark key={i}>{x.text}</mark> : <span key={i}>{x.text}</span>))}
          {'\n​'}
        </div>
        <textarea className="ta" id={id} rows={5} value={value} aria-describedby={`${id}-n`} onChange={e => onChange(e.target.value)} />
      </div>
    </div>
  );
}

/** 下書きのボタンのあとの知らせ。stale は、ほかのタブで記録が変わっていて書かなかった（n はその操作の番号。次に何かを書いたら消す） */
type Note = { pid: string; text: string; kind: 'info' | 'ai' | 'fallback' | 'stale'; n?: number };

/** 書けなかった下書き（答えを待つあいだに、ほかのタブで記録が変わった）。捨てずに画面に残す */
type Kept = { pid: string; parts: Record<string, string>; text: string; kind: 'ai' | 'fallback' | 'info'; note: string | null };

export function ApplyView() {
  const { store, chat, model } = useApp();
  const st = useUi();
  const uid = useId();
  const arg = st.view === 'apply' ? st.arg : '';
  const { p, asked } = applyTarget(model.programs, arg, st.applyId);
  // 申請の準備の制度は、アドレス（#apply/制度/段階）から store が決める（state/store.ts の patchForArg）
  /** 下書きのボタンを押したあとの知らせ（その制度のあいだだけ出す） */
  const [note, setNote] = useState<Note | null>(null);
  const [aiNote, setAiNote] = useState<{ pid: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** 下書きを置きかえる前に、もう一度押してもらう（'local'・'ai'・残した下書きを入れる 'kept'） */
  const [arm, setArm] = useState<'' | 'local' | 'ai' | 'kept'>('');
  const [kept, setKept] = useState<Kept | null>(null);
  /** ほかのタブで記録が変わっていて、操作をしなかったときの1行（段階の線のすぐ下）。下書きの段階では、下書きの知らせの行で言う */
  const stale = useStale();
  /** AIに送るものの切りかえ（.fd-send の中）を押す前の「しなかった操作」の番号 */
  const sendBefore = useRef(0);
  const [showCrit, setShowCrit] = useState(false);
  const [copyLabel, setCopyLabel] = useState(COPY_LABEL);
  const currentStep = useRef<HTMLButtonElement>(null);
  const focusStep = useRef(false);
  // しなかった操作の1行を出す所：押した印・ボタンのすぐ下（'' は、段階の線のすぐ下）
  const [staleAt, setStaleAt] = useState('');
  /** 残した下書きを入れたあと（押したボタンの箱が消えるので）、入れた下書きの最初の欄へフォーカスを移す */
  const focusPut = useRef(false);
  const copyTimer = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const server = apiBase();

  const step = p?.apply ? applyStepOf(p.apply, arg, st.apps[p.id], isOver(p, st.today)) : 0;
  const shownStep = useRef(step);
  // 段階を切り替えたら、いまの段階の見出しにフォーカスを移す。
  // ページのボタンでなく「戻る」「進む」で段階が変わったときは、段階の名前を、画面が変わったときと同じお知らせの欄で1回だけ言う
  // （「申請の準備：対象の確認」。components/viewFocus.ts の say。この画面の say は、下書きの知らせの行）。フォーカスは、行き場を失った（段階のカードといっしょに消えて、
  // ページの本体に落ちた）ときと、段階の線のボタン（いまの段階でなくなったボタン）にあったときだけ、いまの段階へ移す。
  // ほかの所（打っている欄など）からは動かさない。位置も動かさない（戻した位置は App.tsx が決める）
  useEffect(() => {
    const was = shownStep.current;
    shownStep.current = step;
    if (focusStep.current) {
      focusStep.current = false;
      currentStep.current?.focus();
    } else if (was !== step) {
      announce(`申請の準備：${ASTEPS[step] ?? ''}`);
      const at = document.activeElement;
      const onTrack = !!at?.closest('#v-apply .life') && at !== currentStep.current;
      if (!at || at === document.body || !at.isConnected || onTrack) currentStep.current?.focus({ preventScroll: true });
    }
  }, [step]);

  // 残した下書きを入れたら、入れた下書きの最初の欄へ。下書きの段階でなければ（提出の段階で入れたときなど）、いまの段階の見出しへ
  useEffect(() => {
    if (!focusPut.current) return;
    focusPut.current = false;
    const first = document.querySelector<HTMLElement>('#v-apply .apply-card .fd-hl textarea');
    (first ?? currentStep.current)?.focus();
  });

  useEffect(
    () => () => {
      window.clearTimeout(copyTimer.current);
      abort.current?.abort();
    },
    []
  );

  // アドレスの制度を、いま準備している制度として覚えるのは、アドレスを読むところ（state/store.ts の patchForArg。段階つきの #apply/制度/段階 も）。
  // 段階のない #apply から来たとき・「AIに聞く」が画面の制度を知るときに使う

  const ap = p?.apply;
  if (!p || !ap) {
    const ready = model.programs.filter(x => x.apply);
    const unknown = asked && model.programs.find(x => x.id === asked);
    // アドレスが指す制度が無い・ここでは準備できない：どの画面とも同じ「ここには無い」の形（components/States.tsx の NotHere）
    const missing = asked
      ? unknown
        ? { title: `「${unknown.name}」は、ここでは申請の準備ができません`, text: '申請のしかたは、制度をさがすのカードにある公式ページで確かめてください。' }
        : {
            title: '指定された制度が見つかりませんでした',
            text: ready.length ? '「制度をさがす」で制度をえらび、「申請の準備をする」を押すと、ここで準備できます。' : '申請の準備ができる制度は、いまのところありません。'
          }
      : null;
    return (
      <section className="view fd fd-apply" id="v-apply" data-view="apply">
        <header className="vh">
          <p className="eyebrow">
            <a className="lnk" href="#find">
              制度をさがす
            </a>{' '}
            ・ 申請の準備
          </p>
          <h1 className="vt">申請の準備</h1>
        </header>
        {missing ? (
          <NotHere
            page
            level={2}
            className="fd-apply-none"
            title={missing.title}
            text={missing.text}
            ways={[{ href: routeHref('find', unknown ? textArg(unknown.id) : ''), label: '制度をさがす' }]}
          />
        ) : (
          <div className="state fd-apply-none" role="status">
            <h2>準備する制度を、えらんでください</h2>
            <p>{ready.length ? '「制度をさがす」で制度をえらび、「申請の準備をする」を押すと、ここで準備できます。' : '申請の準備ができる制度は、いまのところありません。'}</p>
            <a className="btn btn-solid" href={routeHref('find')}>
              制度をさがす
            </a>
          </div>
        )}
      </section>
    );
  }

  const today = st.today;
  // 受付が終わった回（締切を過ぎた・データの状態が「受付終了」）。下書きの段階を出さない（applySteps）
  const over = isOver(p, today);
  const steps = applySteps(ap, over);
  const at = steps.indexOf(step);
  const prevStep = steps[at - 1] ?? null;
  const nextStep = at >= 0 ? (steps[at + 1] ?? null) : null;
  // 画面に出している記録があったか（ほかのタブで消されていたら、段階も最初に戻す：restart）
  const hadRec = !!st.apps[p.id];
  const a = st.apps[p.id] ?? newAppRecord();
  const m = matchProgram(p, st.pf);
  const d = ap.draft;
  const drafted = hasDraft(d, a);
  // 先に済ませる手順の期限を過ぎた（すでに済ませた人だけが申請できる）
  const cutPast = !over && !!cutoffOf(p, today).passed;
  const status = statusLine(p, today);
  const msg = note && note.pid === p.id ? note : null;
  const left = d && drafted ? countPlaceholders(d.parts.map(x => a.draft[x.id] ?? '')) : 0;
  const needDone = ap.needs.filter(n => a.checks[n.id]).length;
  // 判定があれば、判定の結果の「たしかめること」（対象外の見込みのときは出さない）。設定がまだなら、データのもの
  const confirm = m ? m.confirm : [...new Set(p.confirm ?? [])];

  /**
   * 記録を書く操作。ほかのタブで記録が変わっていて、しなかったら、1行で言う。
   * 言う所は、操作した所：at（押した印・ボタンのまとまり）を渡した操作で、段階がそのままなら、そのすぐ下
   * （段階の線まで画面を動かすと、押した印が画面の外へ出て、1行も上のヘッダーの下に入る）。それ以外は、段階の線のすぐ下。
   * 段階が変わったら（進めた・記録が消えていた）、いまの段階の見出しにフォーカスを移す（打っていた欄が消えても、フォーカスを落とさない）
   */
  const act = (fn: () => unknown, moving = false, at = ''): void => {
    const was = step;
    stale.act(fn);
    const s = restart();
    const now = stepNow(s);
    focusStep.current = now !== was && (moving || s.stale > 0);
    setStaleAt(now === was ? at : '');
    if (s.stale > 0) setArm('');
  };
  /** 状態 s で出す段階（描くときの step と同じ決まり） */
  const stepNow = (s: UiState): number => applyStepOf(ap, s.view === 'apply' ? s.arg : '', s.apps[p.id], over);
  /**
   * 出していた記録が消えていた（ほかのタブの「すべて消す」を、操作してから知った）：アドレスの段階も最初に戻す
   * （履歴は積まない。前のように、消えた記録の段階のまま空の欄を見せない）。いまの状態を返す
   */
  const restart = (): UiState => {
    const s = store.getState();
    if (!hadRec || s.apps[p.id] || stepNow(s) === steps[0]) return s;
    store.setArg(applyArg(p.id, steps[0]));
    return store.getState();
  };
  /** 押した印・ボタンのすぐ下の1行（at は、act に渡したもの） */
  const staleHere = (at: string) => <StaleLine on={stale.line && staleAt === at} n={stale.n} className="keep-at" />;
  /**
   * 段階を変える。記録に書けたら（ほかのタブで記録が変わっていたら、書かずに1行）、その段階のアドレスへ行く
   * （履歴に積む：「戻る」で前の段階、「進む」で次の段階。いまの段階を押したときは積まない）
   */
  const goStep = (n: number, at = ''): void => {
    setArm('');
    act(() => {
      if (!store.setStep(p.id, n) || n === step) return;
      // 段階の書いていないアドレス（#apply/制度）で来ていたら、先に、いまの項目のアドレスに、いま出している段階を書く（履歴は積まない）。
      // 書かないと、「戻る」でこの項目に来たとき、記録の段階（いま進めた段階）が出てしまう
      const now = store.getState();
      if (now.view === 'apply' && applyArgOf(now.arg).step == null) store.setArg(applyArg(p.id, step));
      store.go('apply', { arg: applyArg(p.id, n), applyId: p.id });
    }, true, at);
  };
  const nav = (prev: number | null, next: number | null) => (
    <>
      <div className="d-act">
        {prev != null && (
          <button className="btn btn-ghost" type="button" onClick={() => goStep(prev, 'nav')}>
            戻る
          </button>
        )}
        {next != null && (
          <button className="btn btn-solid" type="button" onClick={() => goStep(next, 'nav')}>
            {`次へ：${ASTEPS[next]}`}
            <Ic name="chev" />
          </button>
        )}
      </div>
      {staleHere('nav')}
    </>
  );
  const say = (text: string, kind: Note['kind'] = 'info'): void => setNote({ pid: p.id, text, kind });
  const needAnswers = (): boolean => {
    if (a.q1.trim() && a.q2.trim()) return false;
    say('2つの質問に答えてから押してください。');
    return true;
  };
  /** 下書きがあるときは、置きかえる前にもう一度押してもらう */
  const confirmReplace = (mode: 'local' | 'ai' | 'kept'): boolean => {
    if (!drafted || arm === mode) return true;
    setArm(mode);
    say('もう一度押すと、いまの下書きを置きかえます。');
    return false;
  };
  /**
   * ほかのタブで記録が変わっていて、下書きの操作をしなかったとき。下書きの段階のままなら、下書きの知らせの行で言う（押したボタンのすぐ下）。
   * 記録が消えたなどで段階が変わったなら、段階の線のすぐ下で言い、フォーカスをいまの段階へ移す
   */
  const refusedDraft = (): void => {
    setArm('');
    const s = restart();
    if (stepNow(s) === 2) {
      claimStale(s.stale);
      setNote({ pid: p.id, text: STALE_LINE, kind: 'stale', n: s.stale });
    } else {
      focusStep.current = true;
      stale.claim();
    }
  };
  /** AIに送るものの切りかえ：しなかったら（ほかのタブで設定が変わっていた）、下書きの知らせの行で言う（カードの知らせの行は1つ） */
  const sendSnap = (): void => {
    sendBefore.current = store.getState().stale;
  };
  const sendCheck = (): void => {
    if (store.getState().stale !== sendBefore.current) refusedDraft();
  };
  const sendArea = { onClickCapture: sendSnap, onClick: sendCheck, onChangeCapture: sendSnap, onChange: sendCheck };
  const makeLocal = (): void => {
    // 答えの確かめ・置きかえの確認の前に、いまの記録かを確かめる（ほかのタブで答えが変わっていることもあるので）
    if (!store.isCurrent('apps')) {
      refusedDraft();
      return;
    }
    if (needAnswers() || !confirmReplace('local')) return;
    setArm('');
    setAiNote(null);
    const r = store.makeDraft(p.id);
    if (r === 'made') say('ひな形で下書きを作りました。色のついた【要記入】を書き足し、事実を確かめてください。');
    else if (r === 'stale') refusedDraft();
    else if (r === 'need-answers') say('2つの質問に答えてから押してください。');
  };
  /**
   * 下書きを、全部の欄そろえて1回で書く。書けなかったら（待つあいだに、ほかのタブで記録が変わった）、捨てずに残す。
   * base は、AIに頼んだときの記録（届いた答えを書くとき。そのあとにほかのタブが記録を変えていたら書かない）
   */
  const putDraft = (k: Kept, base?: ReturnType<typeof store.draftBase>): boolean => {
    if (base ? store.setDraftSince(p.id, k.parts, base) : store.setDraft(p.id, k.parts)) {
      setKept(null);
      say(k.text, k.kind);
      setAiNote(k.note ? { pid: p.id, text: k.note } : null);
      return true;
    }
    setKept(k);
    refusedDraft();
    return false;
  };
  const makeAi = async (): Promise<void> => {
    if (!d || busy) return;
    // 頼む前に、いまの記録と設定かを確かめる（ほかのタブで変わっていたら、書けない下書きのためにAIに頼まない。
    // 「設定の要約をAIに送る」を、ほかのタブで切っていたら送らない。どちらも、いまの中身を見てから押し直してもらう）
    if (!store.isCurrent('apps') || !store.isCurrent('profile')) {
      refusedDraft();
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
    const note = out.mode === 'ai' ? out.note || null : null;
    if (!next.parts) {
      say(next.text, next.kind);
      setAiNote(note ? { pid: p.id, text: note } : null);
      return;
    }
    const parts = Object.fromEntries(d.parts.map(x => [x.id, next.parts?.[x.id] ?? '']));
    putDraft({ pid: p.id, parts, text: next.text, kind: next.kind, note }, base);
  };
  /** 残した下書きを入れる（いまの下書きがあれば、もう一度押してもらう） */
  const putKept = (): void => {
    if (!kept || kept.pid !== p.id || !confirmReplace('kept')) return;
    setArm('');
    if (putDraft(kept)) focusPut.current = true;
  };
  const copyDraft = async (): Promise<void> => {
    if (!d) return;
    try {
      await navigator.clipboard.writeText(draftText(d, a));
      setCopyLabel('コピーしました');
    } catch {
      setCopyLabel('コピーできませんでした');
    }
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyLabel(COPY_LABEL), 1800);
  };
  const lawLine = (
    <p className="fd-law">
      <Ic name="law" />
      <span>
        {'これは、ご自身の申請書を書くための手助けです。提出は、ご本人が行います。'}
        <a className="lnk" href={routeHref('about', LAW_SECTION_ID)}>
          わけ（このサイトについて）
        </a>
      </span>
    </p>
  );

  // 書けなかった下書き（答えを待つあいだに、ほかのタブで記録が変わった）。下書きの段階なら知らせの行のすぐ下、ほかの段階なら段階の線の下に出す
  const keptOn = !!d && !!kept && kept.pid === p.id;
  const keptBox = keptOn && d && kept && (
    <div className="fd-kept" role="group" aria-labelledby={`${uid}-kept`}>
      <p id={`${uid}-kept`}>
        <b>{kept.kind === 'ai' ? 'AIの下書き' : 'ひな形の下書き'}</b>
        {'は、まだ下書きの欄に入れていません。'}
      </p>
      <Fold label="中身を見る">
        {d.parts.map(x => (
          <p key={x.id}>
            <b>{x.name}</b>
            <br />
            {kept.parts[x.id] ?? ''}
          </p>
        ))}
      </Fold>
      <div className="fd-acts">
        <button className="btn btn-solid" type="button" onClick={putKept}>
          {arm === 'kept' ? 'もう一度押すと置きかえます' : 'この下書きを入れる'}
        </button>
        <button
          className="btn btn-ghost"
          type="button"
          onClick={() => {
            setKept(null);
            setArm('');
          }}
        >
          捨てる
        </button>
      </div>
    </div>
  );

  let body;
  if (step === 0) {
    const checks = m ? cardChecks(m, p) : [];
    body = (
      <>
        <h2>対象になりそうか</h2>
        {m ? (
          <>
            <p className={`fd-lv ${m.lv}`}>
              <LevelMark lv={m.lv} />
              {LV[m.lv].n}
            </p>
            {m.lv === 'when' && p.whenNote && (
              <p className="fd-when">
                <Ic name="clock" />
                <span>{p.whenNote}</span>
              </p>
            )}
            {checks.length > 0 && (
              <>
                <ul className="fd-ticks" aria-label="判定の理由">
                  {checks.map((c, i) => (
                    <Tick key={`${i}:${c.text}`} c={c} />
                  ))}
                </ul>
                <CheckLegend />
              </>
            )}
          </>
        ) : (
          <>
            <p>設定がまだないので、判定できません。マイページで立場などを入れると、ここに結果が出ます。</p>
          </>
        )}
        {confirm.length > 0 && (
          <>
            <h3 className="f-l">設定では分からないので、自分で確かめること</h3>
            <ul className="fd-crit">
              {confirm.map(c => (
                <li key={c}>
                  <Ic name="search" />
                  {c}
                </li>
              ))}
            </ul>
          </>
        )}
        {p.criteria && p.criteria.length > 0 && (
          <div className="fd-acts">
            <button className="mini" type="button" aria-expanded={showCrit} aria-controls={`${uid}-crit`} onClick={() => setShowCrit(!showCrit)}>
              {`くわしい条件（${p.criteria.length}）`}
              <Ic name="chev" />
            </button>
          </div>
        )}
        {showCrit && p.criteria && (
          <div className="fd-pane" id={`${uid}-crit`}>
            <h3>公式ページに書かれている条件</h3>
            <ul>
              {p.criteria.map(c => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            {p.checkedAt && (
              <p className="fd-checked">
                公式ページで確かめた日：<b>{dayText(p.checkedAt, today)}</b>
              </p>
            )}
            <div className="fd-srcs">
              <OfficialLink link={p.link} />
            </div>
          </div>
        )}
        <p className="cap">くらべた結果は、公式の条件を設定で分かる範囲に簡単にした、めやすです。対象になるかどうかは、担当の窓口が決めます。</p>
        <div className="d-act">
          {nextStep != null && (
            <button className="btn btn-solid" type="button" onClick={() => goStep(nextStep)}>
              {`次へ：${ASTEPS[nextStep]}`}
              <Ic name="chev" />
            </button>
          )}
          <button className="btn btn-ghost" type="button" onClick={() => void chat.ask(`「${p.name}」の対象になる条件を教えて`)}>
            <Ic name="spark" />
            条件をAIに確認
          </button>
          <a className="btn btn-ghost" href="#me">
            {m ? '設定を直す' : '設定を入れる'}
          </a>
        </div>
      </>
    );
  } else if (step === 1) {
    body = (
      <>
        <h2>そろえるもの</h2>
        <div className="fd-cnt" aria-live="polite">
          <p className="big-n">
            {needDone}
            <small>{`/ ${ap.needs.length} そろった`}</small>
          </p>
        </div>
        <div className="fd-meter" aria-hidden="true">
          <i style={{ width: `${ap.needs.length ? (needDone / ap.needs.length) * 100 : 0}%` }} />
        </div>
        <ul className="needs">
          {ap.needs.map(n => (
            <li key={n.id}>
              <label htmlFor={`need-${n.id}`}>
                <input type="checkbox" id={`need-${n.id}`} checked={!!a.checks[n.id]} onChange={e => act(() => store.setCheck(p.id, n.id, e.target.checked), false, `need:${n.id}`)} />
                <span>
                  <b>{n.name}</b>
                  {n.note && <small>{n.note}</small>}
                </span>
              </label>
              {staleHere(`need:${n.id}`)}
            </li>
          ))}
        </ul>
        <p className="cap">公式の案内をもとにした一覧です。人によって変わるので、正式に必要なものは、公募要領や窓口で確かめてください。</p>
        {nav(prevStep, nextStep)}
      </>
    );
  } else if (step === 2 && d) {
    const profile = draftProfile(st.pf);
    body = (
      <>
        <h2>下書きをつくる</h2>
        {lawLine}
        <div className="field">
          <label className="f-l" htmlFor="aq1">
            {d.q1}
          </label>
          <textarea className="ta" id="aq1" rows={2} placeholder={d.q1ph} value={a.q1} onChange={e => act(() => store.setAnswer(p.id, 'q1', e.target.value))} />
        </div>
        <div className="field">
          <label className="f-l" htmlFor="aq2">
            {d.q2}
          </label>
          <textarea className="ta" id="aq2" rows={2} placeholder={d.q2ph} value={a.q2} onChange={e => act(() => store.setAnswer(p.id, 'q2', e.target.value))} />
        </div>
        <div className="fd-acts">
          <button className="btn btn-solid" type="button" onClick={makeLocal} disabled={busy}>
            <Ic name="note" />
            {arm === 'local' ? 'もう一度押すと置きかえます' : drafted ? 'ひな形で作り直す' : 'ひな形で下書きを作る'}
          </button>
          {server && (
            <button className="btn btn-ghost" type="button" onClick={() => void makeAi()} disabled={busy}>
              <Ic name="spark" />
              {arm === 'ai' ? 'もう一度押すと置きかえます' : 'AIに下書きを頼む'}
            </button>
          )}
          {busy && (
            <button className="btn btn-ghost" type="button" onClick={() => abort.current?.abort()}>
              <Ic name="stop" />
              やめる
            </button>
          )}
        </div>
        {server && (
          <div className="fd-send" {...sendArea}>
            <p>
              <b>AIに頼むときに送るもの：</b>
              {profile ? '2つの答えと、設定の要約' : '2つの答え（設定は送りません）'}
            </p>
            <AiSwitch id="ad-ai" />
            <Fold label="送るものと送り先を見る">
              {profile && (
                <p>
                  {'設定の要約：'}
                  <code>{profile}</code>
                </p>
              )}
              <p>{'送り先は、このサイトのサーバーと、AIの会社（Anthropic）です。サーバーは答えたあとに捨て、保存しません。記録（ログ）にも中身は残しません。'}</p>
              <p>{AI_PROFILE_RULE}</p>
              <p>{AI_PROFILE_LOCAL}</p>
            </Fold>
          </div>
        )}
        <p className={msg?.kind === 'fallback' ? 'fd-why' : msg?.kind === 'ai' ? 'fd-why ai' : 'f-save'} role="status">
          {msg?.kind === 'stale' ? (
            msg.n === st.stale && <StaleText key={msg.n} n={msg.n ?? 0} />
          ) : (
            <>
              {msg && msg.kind !== 'info' && <Ic name={msg.kind === 'ai' ? 'check' : 'x'} />}
              <span>{msg?.text ?? ''}</span>
            </>
          )}
        </p>
        {keptBox}
        {aiNote && aiNote.pid === p.id && <p className="f-h">{aiNote.text}</p>}
        {drafted && (
          <>
            <p className="fd-fill" aria-live="polite">
              <i aria-hidden="true" />
              {left > 0 ? (
                <>
                  書き足すところ あと<b>{left}</b>か所
                </>
              ) : (
                '書き足すところは、もうありません'
              )}
            </p>
            {d.parts.map(x => (
              <DraftField key={x.id} id={`ad-${x.id}`} label={x.name} value={a.draft[x.id] ?? ''} onChange={v => act(() => store.setDraftPart(p.id, x.id, v))} />
            ))}
          </>
        )}
        {nav(prevStep, nextStep)}
      </>
    );
  } else {
    body = (
      <>
        <h2>提出する</h2>
        <p>
          <b>{`提出先：${ap.where}`}</b>
        </p>
        {ap.whereNote && <Fold label="提出先のくわしい説明">{<p>{ap.whereNote}</p>}</Fold>}
        {/* 受付が終わった・先の手順の期限を過ぎたことは、段階の線の下で1回だけ言う（ここでくり返さない） */}
        {!over && !cutPast && <p className="f-h">{`受付：${status}`}</p>}
        {lawLine}
        {/* 受付が終わった回は、下書きの段階が無いので、もどるように言わない（前に書いた下書きは、コピーできるように残す） */}
        {d && drafted && left > 0 && !over && (
          <p className="fd-why">
            <Ic name="x" />
            <span>
              {`下書きに、まだ書き足すところ（【要記入】）が${left}か所あります。`}
              <button className="lnk" type="button" onClick={() => goStep(2)}>
                下書きにもどる
              </button>
            </span>
          </p>
        )}
        <div className="d-act">
          {submitLink(ap, over) && (
            <a className={`btn ${cutPast ? 'btn-ghost' : 'btn-solid'}`} href={ap.url} target="_blank" rel="noopener">
              {`${ap.urlName || ap.where}を開く`}
              <Ic name="ext" />
              <span className="sr">（新しいタブで開きます）</span>
            </a>
          )}
          {drafted && (
            <button className="btn btn-ghost" type="button" onClick={() => void copyDraft()}>
              <Ic name="copy" />
              <span>{copyLabel}</span>
            </button>
          )}
          {!d && (
            // 下書きのひな形がない制度：申請のしかたで分からないところは、AIに聞ける（前は「下書き」の段階に置いていたもの）
            <button className="btn btn-ghost" type="button" onClick={() => void chat.ask(`「${p.name}」の申請で気をつけることは？`)}>
              <Ic name="spark" />
              気をつけることをAIに聞く
            </button>
          )}
        </div>
        {/* 受付が終わった制度は、提出の記録をつけさせない（前につけた記録は、外せるように出す） */}
        {(!over || !!a.done) && (
          <>
            <label className="sw" htmlFor="adone">
              <input type="checkbox" id="adone" checked={!!a.done} onChange={e => act(() => store.setDone(p.id, e.target.checked), false, 'done')} />
              <span>
                提出した
                <small>
                  {a.done
                    ? st.unsaved.includes('apps')
                      ? `${doneText(a.done, st.today)}に提出ずみとしました（このブラウザーには保存できていません）。`
                      : `${doneText(a.done, st.today)}に提出ずみとして記録しました。`
                    : 'チェックすると、マイページに記録します。'}
                </small>
              </span>
            </label>
            {staleHere('done')}
          </>
        )}
        {nav(prevStep, null)}
      </>
    );
  }

  return (
    <section className="view fd fd-apply" id="v-apply" data-view="apply">
      <header className="vh">
        <p className="eyebrow">
          <a className="lnk" href="#find">
            制度をさがす
          </a>{' '}
          ・ 申請の準備
        </p>
        <h1 className="vt">{p.name}</h1>
        {!over && (p.deadline || p.cutoffs?.length) ? (
          <p className="fd-apply-due">
            <CutChip p={p} today={today} />
            <DueChip p={p} today={today} />
          </p>
        ) : null}
      </header>
      {/* アドレスの段階が、知らない名前のとき（#apply/制度/なにか）：段階の線の上に1行。段階は、ふだんの決まり（applyStepOf）で出す */}
      <NotHereLine target={applyStepTarget(model, arg)} />
      {/* 先に、形で見せる（締切の札と、段階の線）。文はそのあと：リードと、受付が終わった・先の手順の期限を過ぎたことの文（ページに1回だけ） */}
      <ol className={`life s${steps.length}`} aria-label="申請の準備の段階">
        {steps.map(i => (
          <li key={i} className={i < step ? 'done' : i === step ? 'now' : undefined}>
            <button type="button" ref={i === step ? currentStep : undefined} aria-current={i === step ? 'step' : undefined} onClick={() => goStep(i)}>
              <StepName n={i} />
            </button>
          </li>
        ))}
      </ol>
      <p className="lead fd-apply-lead">{applyLead(ap, over)}</p>
      {over ? (
        <p className="fd-why fd-over">
          <Ic name="x" />
          <span>{`この制度の受付は終わっています。${status}`}</span>
        </p>
      ) : (
        <CutPast p={p} today={today} />
      )}
      {/* 答え・下書き・そろえたものの印が、このブラウザーに保存できていないときだけ出る */}
      <SaveNote keys={['apps']} what="この準備の記録" />
      {/* ほかのタブで記録が変わっていて、しなかった操作の1行（段階の線で段階を変えた・記録が消えていた。印や「次へ」は、押した所のすぐ下で言う） */}
      <StaleLine on={stale.line && !staleAt} n={stale.n} />
      {step !== 2 && keptBox}
      <section className="panel apply-card">{body}</section>
    </section>
  );
}

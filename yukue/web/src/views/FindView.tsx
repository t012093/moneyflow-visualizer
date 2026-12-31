/**
 * 制度をさがす：あなたに合う制度（設定と、制度の条件をくらべたもの）、すべての制度、Jグランツで受付中の補助金。
 * 帯で答え（いま申請できそうな制度の数）を言い、その下に、することで分けた一覧を並べる。「設定を変える」で、設定の欄が帯のすぐ下に開く。
 * はじめの2つは人が整えた制度（programs/curated.json。components/ProgramLists.tsx）、3つめは Jグランツの公開APIから集めたもの
 * （components/GrantList.tsx）。どの組に入るか・どの順に並ぶか・帯の答えは lib/find.ts が決める。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Either } from '../components/FindBits.tsx';
import { FileNote, fileUnsure } from '../components/FileNote.tsx';
import { FindSettings, SETTINGS_ID } from '../components/FindSettings.tsx';
import { GrantList, GrantSearch, useGrants, type Grants } from '../components/GrantList.tsx';
import { Band, Ja, jumpTo, Local, Num, P } from '../components/Kit.tsx';
import { AllList, AudPick, FitList } from '../components/ProgramLists.tsx';
import { focusSetting } from '../components/ProfileForm.tsx';
import { StaleLine } from '../components/StaleLine.tsx';
import { NotHereLine } from '../components/States.tsx';
import { useStay } from '../components/stayRow.ts';
import { SaveNote } from '../components/Unsaved.tsx';
import { AUD } from '../content.ts';
import { fitAnswer, groupPrograms, programsFor, type FitAnswer } from '../lib/find.ts';
import { isListedGrant } from '../lib/jgrants.ts';
import { matchPrograms } from '../lib/match.ts';
import { PRESET_NAMES, type PresetId, type ProfileField } from '../lib/profile.ts';
import { settingWords } from '../lib/settings.ts';
import { useApp, useUi } from '../state/context.ts';
import { argText, routeHref } from '../state/route.ts';
import { findModeOf, type FindMode } from '../state/store.ts';
import { findTarget } from '../state/target.ts';
import type { JGrant } from '../types.ts';
import '../styles/find.css';

/** 帯の「設定を変える」のボタン（設定の欄をとじたあと・例を使ったあとに、フォーカスを置く所） */
const settingsButton = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-open="settings"]');

/**
 * 横に送る列（帯のメニュー・立場と地域の札）の、押してあるものが、列の端で切れていたら、列の中だけを送って見せる
 * （アドレスや読み込み直しで、それを押した状態で来たとき。ページは動かさない。なめらかに動かさない）
 */
function keepPressedInRow(row: HTMLElement): void {
  const on = row.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (!on || row.scrollWidth <= row.clientWidth) return;
  const r = row.getBoundingClientRect();
  const b = on.getBoundingClientRect();
  const by = b.left < r.left ? b.left - r.left : b.right > r.right ? b.right - r.right : 0;
  if (by) row.scrollTo({ left: row.scrollLeft + by, behavior: 'instant' });
}

/** 押してあるものを、列の中で見える所へ（来たとき・切りかえたとき。書体が届いたあとも） */
function usePressedInRows(...on: readonly unknown[]): void {
  useLayoutEffect(() => {
    let live = true;
    const fix = (): void => {
      if (live) for (const row of document.querySelectorAll<HTMLElement>('.fd-modes .k-local, .fd-aud, .fd-area .chips')) keepPressedInRow(row);
    };
    fix();
    void document.fonts?.ready.then(fix);
    return () => {
      live = false;
    };
    // on の中身（いまの一覧・立場など）が変わったとき
  }, on);
}

/**
 * この画面の中でアドレスが変わった（「制度のくわしい内容を見る」、そのあとの「戻る」「進む」）とき、押したリンクが一覧ごと消えて、
 * フォーカスが行き場を失ったら（ページの本体に落ちた）：戻ってきたのなら、そこから行ったリンク（同じ画面にあれば）、来たのなら、
 * アドレスが指す1件（制度の行・「この補助金」の行）へ移す。スクロールは動かさない（位置は App.tsx が決める）。
 * 画面が変わったときは App.tsx（useViewArrival）が決める。フォーカスがほかにあれば（打っている欄など）、動かさない
 */
function useFocusOnArg(arg: string): void {
  const last = useRef(arg);
  useEffect(() => {
    const from = last.current;
    last.current = arg;
    if (from === arg) return;
    const at = document.activeElement;
    if (at && at !== document.body && at.isConnected && at.id !== 'main') return;
    const back = from ? document.getElementById('main')?.querySelector<HTMLElement>(`a[href="${CSS.escape(routeHref('find', from))}"]`) : null;
    const id = arg ? argText(arg) : '';
    const to = back ?? (id ? (document.getElementById(`prog-${id}`) ?? document.getElementById(`jg-${id}`)) : null);
    to?.focus({ preventScroll: true });
  }, [arg]);
}

/**
 * アドレスが補助金を指している（#find/…）のに、受付中の補助金の一覧が、まだ届いていない・読めなかったとき（waits）。
 * 届いたときに、読む人がもう何かしていて、その補助金を開かなかったら（store の pendingArg）、開くボタンを出す（landed）。
 * 届いた補助金が、受付中として並ぶものでなければ（締切を過ぎた・手続き用）、ボタンではなく「ここには無い」の1行（findTarget）
 */
function useAskedGrant(mode: FindMode): { waits: boolean; landed: JGrant | undefined } {
  const { model } = useApp();
  const st = useUi();
  const id = st.arg ? argText(st.arg) : '';
  const isProgram = !!id && model.programs.some(p => p.id === id);
  const grant = id && !isProgram ? model.data.jgrants.items.find(g => g.id === id) : undefined;
  const waits = !!id && !isProgram && !grant && mode !== 'jgrants' && !!fileUnsure(model.data, 'jgrants');
  const waitedFor = useRef<string | null>(null);
  if (waits) waitedFor.current = id;
  else if (mode === 'jgrants' || waitedFor.current !== id) waitedFor.current = null;
  const landed = !waits && mode !== 'jgrants' && waitedFor.current === id && grant && isListedGrant(grant, st.today) ? grant : undefined;
  return { waits, landed };
}

/** 帯のすぐ下の知らせ：保存できていないこと・読み込んでいること・アドレスのものが無いこと。無ければ、場所も取らない */
function Notes({ mode }: { mode: FindMode }) {
  const { store, model } = useApp();
  const st = useUi();
  const { waits, landed } = useAskedGrant(mode);
  return (
    <div className="k-strip fd-strip">
      <SaveNote keys={['profile', 'watch']} />
      {waits && <FileNote keys={['jgrants']} className="fd-arg" />}
      <NotHereLine target={findTarget(model, st.view === 'find' ? st.arg : '', st.today)} />
      {landed && (
        <p className="file-note fd-arg" role="status" data-state="ready">
          <span>{`開いたリンクの補助金：${landed.title}`}</span>
          <button className="lnk" type="button" onClick={() => store.showJGrant(landed.id)}>
            この補助金を見る
          </button>
        </p>
      )}
    </div>
  );
}

/** 「例でためす」：設定がまだのときに、決まった例を入れて、合う制度を見てもらう。フォーカスは「設定を変える」へ */
function TryExamples() {
  const { store } = useApp();
  const use = (id: PresetId): void => {
    store.usePreset(id);
    requestAnimationFrame(() => settingsButton()?.focus());
  };
  return (
    <p className="k-sup is-s fd-try">
      <span aria-hidden="true">
        <Either long="例でためす" short="例：" />
      </span>
      {PRESET_NAMES.map(([id, text]) => (
        <button key={id} className="lnk" type="button" onClick={() => use(id)}>
          <span className="sr">例でためす：</span>
          {text}
        </button>
      ))}
    </p>
  );
}

/** いまの設定（答えた項目だけ。項目の途中では折らない） */
const Facts = ({ words }: { words: readonly string[] }) => (
  <p className="k-sup fd-facts">
    <span className="sr">あなたの設定：</span>
    {words.map(w => (
      <b key={w}>{w}</b>
    ))}
  </p>
);

const answerOf = (a: FitAnswer): ReactNode => (a.n === undefined ? a.text : <>{a.text}<Num n={a.n} after="件。" /></>);
/** 同じ答えを、1つの文で（読み上げる） */
const answerText = (a: FitAnswer): string => (a.n === undefined ? a.text : `${a.text}${a.n.toLocaleString('ja-JP')}件。`);

/** 受付中の補助金の答え。数が分からないあいだ・無いときは、数を出さない */
function grantsAnswer({ state, open }: Grants): FitAnswer {
  if (state.kind === 'waiting') return { text: '受付中の補助金を、読み込んでいます…' };
  if (state.kind === 'missing') return { text: '受付中の補助金は、いま表示できません。' };
  if (state.kind !== 'ok') return { text: '受付中の補助金は、いまはありません。' };
  return { text: '受付中の補助金は、', n: open.length };
}

export function FindView() {
  const { store, model } = useApp();
  const st = useUi();
  const { pf, today } = st;
  const has = !!pf.kind;
  const mode = findModeOf(st);
  const grants = useGrants();
  const matches = useMemo(() => matchPrograms(model.programs, pf), [model.programs, pf]);
  const byId = useMemo(() => new Map(matches.map(x => [x.p.id, x.m])), [matches]);
  const groups = useMemo(() => groupPrograms(matches, today), [matches, today]);
  /** 一覧に並べる組。読んでいる行は、締切の時刻を過ぎても動かさない（数は、上の groups で言う） */
  const stay = useStay();
  const placed = useMemo(() => groupPrograms(matches, today, stay), [matches, today, stay]);
  const total = model.programs.length;

  // 設定の欄。開いたら見出しへ（1つの項目を答えるために開いたら、その項目へ）、とじたら帯のボタンへ、フォーカスを移す
  const [edit, setEdit] = useState<{ field: ProfileField | null } | null>(null);
  useEffect(() => {
    if (!edit) return;
    if (!edit.field || !focusSetting(edit.field)) jumpTo(SETTINGS_ID);
  }, [edit]);
  const close = (): void => {
    setEdit(null);
    const b = settingsButton();
    b?.focus({ preventScroll: true });
    b?.scrollIntoView({ block: 'nearest' });
  };
  const onSetting = (field: ProfileField): void => setEdit({ field });

  usePressedInRows(mode, st.aud, st.jgArea, has);
  useFocusOnArg(st.arg);

  const go = (m: FindMode) => ({ on: mode === m, go: () => store.setFindMode(m) });
  const local = (
    <Local
      className="fd-modes"
      label="表示する制度"
      items={[
        ...(has ? [{ label: 'あなたに合う制度', short: '合う制度', ...go('match') }] : []),
        { label: 'すべての制度', ...go('all') },
        { label: '受付中の補助金', ...go('jgrants') }
      ]}
    />
  );

  const answer = fitAnswer(groups);
  /** 帯の答え */
  const top: FitAnswer = mode === 'jgrants' ? grantsAnswer(grants) : mode === 'match' ? answer : total ? { text: '載せている制度は、', n: total } : { text: '制度の一覧が、まだありません。' };
  /** 操作で変わったことを、読み上げる（一覧ごと入れかわるので、どの一覧でも、帯の答えを1つの文で。立場でえらんだときは、その数） */
  const said = mode === 'all' && st.aud !== 'all' ? `${AUD[st.aud]}の制度は、${programsFor(model.programs, st.aud, today).length}件。` : answerText(top);

  let support: ReactNode = null;
  if (mode === 'match')
    support = (
      <>
        <Facts words={settingWords(pf)} />
        <p className="k-sup is-s">
          <span className="k-long">
            <Ja text={`この設定で、${total}の制度とくらべました。`} />
          </span>
          {answer.rest && <Either long={answer.rest} short={answer.restShort ?? answer.rest} />}
        </p>
      </>
    );
  else if (mode === 'all' && has)
    support = answer.n !== undefined && <P className="k-sup">{`いまの設定で、${answer.text.replace(/^いま/, '')}${answer.n}件です。`}</P>;
  else if (mode === 'all' && total)
    support = (
      <>
        <P className="k-sup">設定を入れると、合う制度が分かります。</P>
        <P className="k-sup is-s fd-wide">入力は任意で、このブラウザーの中にだけ保存します。</P>
        <TryExamples />
      </>
    );

  return (
    <section className="view" id="v-find" data-view="find">
      <Band
        className="fd-band"
        title="制度をさがす"
        local={local}
        answer={answerOf(top)}
        support={
          <>
            {support}
            <StaleLine first />
          </>
        }
        action={
          mode !== 'jgrants' && (
            <button className="btn" type="button" data-open="settings" aria-expanded={!!edit} aria-controls={SETTINGS_ID} onClick={() => (edit ? close() : setEdit({ field: null }))}>
              {edit ? '設定をとじる' : has ? '設定を変える' : '自分の設定を入れる'}
            </button>
          )
        }
      >
        {mode === 'jgrants' && grants.state.kind === 'ok' && <GrantSearch />}
        <p className="sr" role="status">
          {said}
        </p>
      </Band>
      <Notes mode={mode} />
      {edit && mode !== 'jgrants' && <FindSettings groups={has ? groups : null} total={total} onClose={close} />}
      {mode === 'jgrants' && <GrantList state={grants.state} />}
      {mode === 'all' && total > 0 && <AudPick />}
      {mode === 'all' && total > 0 && <AllList byId={byId} today={today} onSetting={onSetting} />}
      {mode === 'match' && <FitList groups={placed} matches={matches} today={today} onSetting={onSetting} />}
    </section>
  );
}

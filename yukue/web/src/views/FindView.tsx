/**
 * 制度をさがす：あなたに合う制度（設定と、制度の条件をくらべたもの）、すべての制度、Jグランツで受付中の補助金。
 * 帯で答え（いま申請できそうな制度の数）を言い、その下に、することで分けた一覧を並べる。「設定を変える」で、設定の欄が帯のすぐ下に開く。
 * はじめの2つは人が整えた制度（programs/curated.json。components/ProgramLists.tsx）、3つめは Jグランツの公開APIから集めたもの
 * （components/GrantList.tsx）。どの組に入るか・どの順に並ぶか・帯の答えは lib/find.ts が決める。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FileNote, fileUnsure } from '../components/FileNote.tsx';
import { FindSettings, SETTINGS_ID } from '../components/FindSettings.tsx';
import { GrantList, GrantSearch, useGrants, type Grants } from '../components/GrantList.tsx';
import { Band, Ja, jumpTo, Local, Num, P } from '../components/Kit.tsx';
import { AllList, AudChips, FitList } from '../components/ProgramLists.tsx';
import { focusSetting } from '../components/ProfileForm.tsx';
import { NotHereLine } from '../components/States.tsx';
import { SaveNote } from '../components/Unsaved.tsx';
import { AUD } from '../content.ts';
import { fitAnswer, groupPrograms, programsFor, type FitAnswer } from '../lib/find.ts';
import { isListedGrant } from '../lib/jgrants.ts';
import { matchPrograms } from '../lib/match.ts';
import type { PresetId, ProfileField } from '../lib/profile.ts';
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
 * 横に送る列（帯のメニュー・立場の札）の、押してあるものが、列の端で切れていたら、列の中だけを送って見せる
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
      if (live) for (const row of document.querySelectorAll<HTMLElement>('.fd-modes .k-local, .fd-aud')) keepPressedInRow(row);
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

/** 広い幅のことばと、電話の幅の短いことば */
const Either = ({ long, short }: { long: string; short: string }) => (
  <>
    <span className="k-long">
      <Ja text={long} />
    </span>
    <span className="k-local-s">
      <Ja text={short} />
    </span>
  </>
);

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
      {(
        [
          ['person', '子育て中の会社員'],
          ['biz', '創業2年の個人事業主']
        ] as const
      ).map(([id, text]) => (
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

/** 受付中の補助金の答え。数が分からないあいだ・無いときは、数を出さない */
function grantsAnswer({ state, open }: Grants): ReactNode {
  if (state.kind === 'waiting') return '受付中の補助金を、読み込んでいます…';
  if (state.kind === 'missing') return '受付中の補助金は、いま表示できません。';
  if (state.kind !== 'ok') return '受付中の補助金は、いまはありません。';
  return <>受付中の補助金は、<Num n={open.length} after="件。" /></>;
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

  usePressedInRows(mode, st.aud, has);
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
  const allCount: ReactNode = total ? <>載せている制度は、<Num n={total} after="件。" /></> : '制度の一覧が、まだありません。';
  /** 操作で変わった数を、読み上げる（一覧ごと入れかわるので、帯の答えを1つの文で） */
  const said =
    mode === 'match'
      ? `${answer.text}${answer.n === undefined ? '' : `${answer.n}件。`}`
      : mode === 'all' && st.aud !== 'all'
        ? `${AUD[st.aud]}の制度は、${programsFor(model.programs, st.aud, today).length}件。`
        : '';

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
  else if (mode === 'all')
    support = (
      <>
        <p className="k-sup">
          <Ja text="設定を入れると、合う制度が分かります。" />
          <span className="k-long">
            <Ja text="入力は任意で、このブラウザーの中にだけ保存します。" />
          </span>
        </p>
        <TryExamples />
      </>
    );

  return (
    <>
      <Band
        className="fd-band"
        title="制度をさがす"
        local={local}
        answer={mode === 'jgrants' ? grantsAnswer(grants) : mode === 'all' ? allCount : answerOf(answer)}
        support={support}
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
      {mode === 'all' && total > 0 && (
        <div className="k-strip fd-pick">
          <AudChips />
        </div>
      )}
      {mode === 'all' && total > 0 && <AllList byId={byId} today={today} onSetting={onSetting} />}
      {mode === 'match' && <FitList groups={groups} matches={matches} today={today} onSetting={onSetting} />}
    </>
  );
}

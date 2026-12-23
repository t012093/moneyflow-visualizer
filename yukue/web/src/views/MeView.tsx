/**
 * マイページ：アカウントはない。設定・ウォッチ・申請の準備の記録は、このブラウザーの中（localStorage）にだけある。
 * 上に、保存する場所と3つの操作（ファイルに保存・ファイルから読み込む・すべて消す）。
 * その下に、立場ごとの設定の項目と、段階ごとの合う制度の数（設定を変えると、すぐ変わる）、情報の扱い、申請の記録。
 * #me/<項目>（「答えると分かること」から来たとき）は、その項目まで動かしてフォーカスを移す。
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AiSwitch } from '../components/AiSwitch.tsx';
import { Chip } from '../components/Bits.tsx';
import { Fold, LevelTally, PresetButtons } from '../components/FindBits.tsx';
import { Ic } from '../components/Icons.tsx';
import { revealElement } from '../components/reveal.ts';
import { saveBackupFile } from '../components/saveFile.ts';
import { SaveNote, StaleLine, StaleText, unsavedNames, useStale } from '../components/Unsaved.tsx';
import { AI_PROFILE_LOCAL, AI_PROFILE_NONE, AI_PROFILE_SWITCH, AIMS, ASTEPS, BFORM, INCOME, INDUSTRY, KIDS, KIND, KOYO, OFORM, PREFS, SITE_NAME, WORK } from '../content.ts';
import { apiBase } from '../lib/api.ts';
import { applySteps, doneText, stepIn, type AppRecord } from '../lib/apply.ts';
import { BACKUP_MAX_BYTES, backupSummary, readBackup, type BackupData } from '../lib/backup.ts';
import { dateTimeText } from '../lib/dates.ts';
import { AI_SEND_AFTER, aiSendNotes, profileForAi } from '../lib/aiProfile.ts';
import { fieldLabel, isOver, levelCounts } from '../lib/find.ts';
import { prefersReducedMotion } from '../lib/hooks.ts';
import { POINT, readCount, type CountRead } from '../lib/ime.ts';
import { matchPrograms } from '../lib/match.ts';
import { cleanProfile, PROFILE_FIELDS, type AimId, type KidsId, type KindId, type Profile, type ProfileField } from '../lib/profile.ts';
import { WIPE_NOTE, wipeSiteKeys } from '../lib/wipe.ts';
import { hasWatches } from '../lib/watch.ts';
import { useApp, useUi } from '../state/context.ts';
import type { Program } from '../types.ts';
import '../styles/find.css';

const keysOf = <T extends string>(map: Record<T, string>): T[] => Object.keys(map) as T[];

/**
 * マイページの「申請の準備と記録」の行に出す段階（content.ts の ASTEPS の番号）。押して開く段階と同じ
 * （views/ApplyView.tsx の applyStepOf で、アドレスに段階がないとき）：記録の段階が、その制度に無い段階なら、その前の段階（lib/apply.ts の stepIn）。
 * 受付が終わった回（lib/find.ts の isOver）には、下書きの段階が無い（lib/apply.ts の applySteps）
 */
export function meApplyStep(p: Pick<Program, 'status' | 'deadline' | 'apply'>, rec: Pick<AppRecord, 'step'>, today: string): number {
  return p.apply ? stepIn(applySteps(p.apply, isOver(p, today)), rec.step) : 0;
}

/** 数の入力：全角の数字も受け取り、はじめの数字のまとまりだけを残す（6けたまで。マイナスの数は ''。lib/ime.ts の readCount の数字のところ） */
export const digitsOnly = (v: string): string => readCount(v).digits;

/**
 * 数の欄で、読めなかった字を言う1行（読めた字だけなら ''。けた区切りのカンマも言わない）。読めない字が長いとき（文をはりつけたときなど）は、はじめの10字だけを見せる
 *   ・マイナスの数（「-3」）：何も保存しないので、そう言う
 *   ・はじめの数字のまとまりのあとで読むのをやめたとき（「1.5」「1e3」）：どこから先を読まなかったかと、保存した数を言う
 */
export function countNote(r: CountRead): string {
  if (r.minus) return 'マイナスの数は入れられません。数字（例：12）で入れてください。';
  const what = r.dropped.length > 10 ? r.dropped.slice(0, 10) + '…' : r.dropped;
  const notNum = r.dropped ? `「${what}」は数字ではないので、読みませんでした。` : '';
  if (r.stop) return `${notNum}${POINT.test(r.stop) ? '小数点' : `「${r.stop}」`}から先は読みませんでした。${r.digits} を保存しました。`;
  if (r.dropped) return r.digits ? `${notNum}${r.digits} を保存しました。` : `「${what}」は数字ではないので、読めませんでした。数字（例：12）で入れてください。`;
  return r.cut ? `6けたまでなので、${r.digits} を保存しました。` : '';
}

/**
 * 数の欄（従業員の数・創業からの年数）。打った字を数として読み、設定に書く（全角の数字も受け取る。lib/ime.ts の readCount）。
 *   ・日本語入力で変換しているあいだは、入力方法が組み立てている字をそのまま見せ、設定には書かない（欄の値を書きかえると、変換がくずれる）
 *   ・変換を確定したとき（compositionend）と、欄を離れたとき（blur）に、全角の数字を半角にして、数として保存し、そろえた数を見せる
 *   ・入力方法を使わずに打った字は、そのつど数を読んで保存する（合う制度の数が、打つそばから変わる）。数字でない字（けた区切りのカンマも）があれば、離れるまで打ったまま見せる
 *   ・読めなかった字は黙って落とさず、確定したとき・離れたときに、欄のすぐ下の1行で言う（打っているあいだは言わない）。
 *     その1行は、欄の枠（.field）の中ではなく、となりに置く。横に並んだ項目（.f-row）の中では、並びの幅いっぱいに出る（keep.css の .f-row > .keep-stale）
 */
function NumberField({ field, label, hint, value, onValue }: { field: 'staff' | 'years'; label: string; hint: string; value: string; onValue: (digits: string) => void }) {
  /** 設定の値の代わりに見せる、打ったままの字（変換中か、数字でない字があるとき） */
  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const composing = useRef(false);
  const commit = (text: string): void => {
    const r = readCount(text);
    onValue(r.digits);
    setDraft(null);
    setNote(countNote(r));
  };
  return (
    <>
      <div className="field" data-stale-at={field}>
        <label className="f-l" htmlFor={`pf-${field}`}>
          {label}
        </label>
        <input
          className="inp"
          id={`pf-${field}`}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={draft ?? value}
          aria-describedby={note ? `h-${field} n-${field}` : `h-${field}`}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={e => {
            composing.current = false;
            commit(e.currentTarget.value);
          }}
          onChange={e => {
            const text = e.target.value;
            if (composing.current || (e.nativeEvent as InputEvent).isComposing) {
              setDraft(text);
              return;
            }
            const r = readCount(text);
            onValue(r.digits);
            // 打った字が、そろえた数と同じでなければ（「12人」「1,2」「1.5」「-3」など）、離れるまで打ったまま見せる（打っている途中で字が消えたり動いたりしない）
            setDraft(text !== r.digits ? text : null);
            setNote('');
          }}
          onBlur={e => {
            if (draft !== null) commit(e.currentTarget.value);
          }}
        />
        <p className="f-h" id={`h-${field}`}>
          {hint}
        </p>
      </div>
      <p className="keep-stale keep-at" id={`n-${field}`} role="status">
        {note ? (
          <span className="keep-stale-t">
            <Ic name="note" />
            {note}
          </span>
        ) : null}
      </p>
    </>
  );
}

function Options({ map, empty = 'えらぶ' }: { map: Record<string, string>; empty?: string }) {
  return (
    <>
      <option value="">{empty}</option>
      {Object.entries(map).map(([k, n]) => (
        <option key={k} value={k}>
          {n}
        </option>
      ))}
    </>
  );
}

type Loaded = { ok: true; data: BackupData; summary: string; savedAt: string } | { ok: false; message: string };

/** ファイルに保存・ファイルから読み込む・すべて消す */
function StoreCard() {
  const { store, model } = useApp();
  const st = useUi();
  const fileRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const [msg, setMsg] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [arm, setArm] = useState(false);
  /** このブラウザーに保存できていないものがあるか（あれば、ファイルに保存をすすめる） */
  const unsaved = st.unsaved.length > 0;
  /** 読み込むと「設定の要約をAIに送る」がオフになるか（この端末でオンにしていて、切りかえを出す作りのときだけ言う） */
  const aiGoesOff = !!apiBase() && st.pf.sendToAi;

  const say = (text: string): void => {
    setMsg(text);
    requestAnimationFrame(() => statusRef.current?.focus());
  };

  const save = (): void => {
    setArm(false);
    const name = saveBackupFile({ profile: st.pf, apps: st.apps, watch: st.watch }, store.now());
    setMsg(name ? `ファイルに保存しました（${name}）。` : 'ファイルに保存できませんでした。');
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    setArm(false);
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > BACKUP_MAX_BYTES) {
      setLoaded({ ok: false, message: `ファイルが大きすぎます。${SITE_NAME}で保存したファイルをえらんでください。` });
      setMsg('');
      return;
    }
    let text = '';
    try {
      text = await f.text();
    } catch {
      setLoaded({ ok: false, message: 'ファイルを読めませんでした。' });
      return;
    }
    const r = readBackup(text, store.now(), { applyIds: new Set(model.programs.filter(p => p.apply).map(p => p.id)) });
    setMsg('');
    setLoaded(r.ok ? { ok: true, data: r.data, savedAt: r.savedAt, summary: backupSummary(r.data, k => KIND[k]) } : r);
  };

  const apply = (): void => {
    if (!loaded?.ok) return;
    // 保存して、読み込み直さずに、画面の設定・ウォッチ・申請の記録を置きかえる。保存に届かなければ、何も変えない
    if (!store.restore({ pf: loaded.data.profile, apps: loaded.data.apps, watch: loaded.data.watch })) {
      setLoaded({ ok: false, message: 'このブラウザーに保存できませんでした（保存を止める設定か、空きがないのかもしれません）。何も変えていません。' });
      return;
    }
    setLoaded(null);
    // ファイルは「設定の要約をAIに送る」をオンにしない（lib/backup.ts）。この端末でオンにしていたら、オフになったことを言う
    say(`ファイルから読み込みました。設定・ウォッチ・申請の記録を置きかえました。${aiGoesOff ? `「${AI_PROFILE_SWITCH}」は、オフになりました。` : ''}`);
  };

  const wipeAll = (): void => {
    if (!arm) {
      setArm(true);
      return;
    }
    setArm(false);
    setLoaded(null);
    store.wipe();
    store.clearWatch();
    // このサイトが保存したものを、残さず消す（「AIに聞く」を開いていたか、前の版が残したものも）
    wipeSiteKeys();
    say('すべて消しました。このサイトがこのブラウザーに保存したものは、もうありません。');
  };

  return (
    <section className="panel fd-store" aria-labelledby="fd-store-h">
      <h2 className="sec-h" id="fd-store-h">
        保存する場所
      </h2>
      {unsaved ? (
        <p className="fd-store-p fd-store-off">
          <i className="keep-dot" aria-hidden="true" />
          <span>{`いまは、このブラウザーに保存できていません（${unsavedNames(st.unsaved)}）。このタブを閉じると消えるので、ファイルに保存してください。`}</span>
        </p>
      ) : (
        <p className="fd-store-p">
          <Ic name="layers" />
          <span>設定・ウォッチ・申請の準備の記録は、このブラウザーの中にだけあります。ほかの端末へ移すときは、ファイルに保存して、移した先で読み込みます。</span>
        </p>
      )}
      <div className="d-act">
        <button className={unsaved ? 'btn btn-solid' : 'btn btn-ghost'} type="button" onClick={save}>
          <Ic name="note" />
          ファイルに保存
        </button>
        <button className="btn btn-ghost" type="button" onClick={() => fileRef.current?.click()}>
          <Ic name="layers" />
          ファイルから読み込む
        </button>
        <input className="fd-file" type="file" accept="application/json,.json" ref={fileRef} tabIndex={-1} aria-hidden="true" onChange={e => void pick(e)} />
        <button className={`btn btn-ghost${arm ? ' fd-danger' : ''}`} type="button" aria-describedby="fd-wipe-what" onClick={wipeAll}>
          <Ic name="x" />
          {arm ? 'もう一度押すと、すべて消えます' : 'すべて消す'}
        </button>
      </div>
      <p className="f-h fd-wipe-what" id="fd-wipe-what">{`すべて消すと消えるもの：${WIPE_NOTE}`}</p>
      {loaded &&
        (loaded.ok ? (
          <div className="fd-load" role="group" aria-label="読み込むファイルの中身">
            <p>
              <b>このファイルの中身：</b>
              {loaded.summary}
              {/* 保存した日時は、ほかの日時と同じ形（lib/dates.ts の dateTimeText。曜日のかっこの外に、かっこを重ねない） */}
              {loaded.savedAt && dateTimeText(loaded.savedAt, st.today) && ` ・ ${dateTimeText(loaded.savedAt, st.today)}に保存`}
            </p>
            <p className="f-h">{`置きかえると、いまの設定・ウォッチ・申請の記録は、このファイルの内容になります。${aiGoesOff ? `「${AI_PROFILE_SWITCH}」は、オフになります（この端末で、またオンにできます）。` : ''}`}</p>
            <div className="fd-acts">
              <button className="btn btn-solid" type="button" onClick={apply}>
                この内容で置きかえる
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => setLoaded(null)}>
                やめる
              </button>
            </div>
          </div>
        ) : (
          <div className="fd-load bad" role="alert">
            <p className="fd-why">
              <Ic name="x" />
              <span>{loaded.message}</span>
            </p>
          </div>
        ))}
      <p className={`f-save${msg ? '' : ' fd-quiet'}`} role="status" ref={statusRef} tabIndex={-1}>
        {msg}
      </p>
    </section>
  );
}

export function MeView() {
  const { store, model } = useApp();
  const st = useUi();
  const { pf } = st;
  const k = pf.kind;
  /** 「保存しました」を出すか（この画面で何か変えたあとだけ） */
  const [saved, setSaved] = useState(false);
  /** ウォッチを消す前に、もう一度押してもらう */
  const [watchArm, setWatchArm] = useState(false);
  /** ウォッチを消したことを伝える */
  const [watchCleared, setWatchCleared] = useState(false);
  const watchStatusRef = useRef<HTMLParagraphElement>(null);
  /**
   * ほかのタブで設定が変わっていて、押した・えらんだ・打った操作をしなかったとき：操作した項目のすぐ下に1行（電話の幅でも、押した所で見えるように）。
   * その項目が画面から消えた（立場が変わった・消された）ときは、プロフィールの欄のいちばん下で言い、フォーカスもそこへ移す。
   * 情報の扱いの欄では、切りかえのすぐ下
   */
  const pfStale = useStale();
  const aiStale = useStale();
  const pfStatusRef = useRef<HTMLParagraphElement>(null);
  const watching = hasWatches(st.watch) || st.watch.follow.length > 0;
  const server = apiBase();
  // AIに送る設定の要約（送らないときは undefined）と、AIに送るもの。送るのと同じ関数で作り、そのまま見せる
  const aiSummary = profileForAi(pf);
  const sends = aiSendNotes(aiSummary !== undefined);

  /** 操作のあと。保存したときだけ「保存しました」を出す（ほかのタブで設定が変わっていて、しなかったときは出さない） */
  const touch = (): void => {
    if (store.getState().stale) return;
    setSaved(true);
    setWatchArm(false);
  };
  /**
   * 選ぶ欄・数の欄：知っている値だけを受け取り、値が変わったときだけ保存する。
   * 数の欄は打った字なので、ほかのタブで設定が変わっていても、同じ立場の設定に重ねて書く（打った字を落とさない：store の typeProfileField）
   */
  const setField = <K extends keyof Profile>(key: K, raw: string, typed = false): void => {
    const value = cleanProfile({ ...pf, [key]: raw })[key];
    if (typed ? store.typeProfileField(key, value) : store.setProfileField(key, value)) setSaved(true);
  };

  /** いまプロフィールの欄に出ている項目（data-stale-at の値）。操作した項目が無ければ、1行は欄のいちばん下 */
  const places = new Set<string>(['kind', ...(k ? ['pref', ...PROFILE_FIELDS[k]] : ['preset'])]);
  const pfAway = pfStale.line && !places.has(pfStale.at);
  /** 操作した項目のすぐ下の1行（いつも置いておき、その項目のときだけ中身を入れる） */
  const pfHere = (at: string) => <StaleLine on={pfStale.line && pfStale.at === at} n={pfStale.n} />;
  // 打っていた欄・押した部品が消えて、フォーカスが行き場をなくしたら、欄のいちばん下の1行へ移す（ページの先頭に飛ばないように）
  useEffect(() => {
    if (!pfAway) return;
    const id = requestAnimationFrame(() => {
      const el = document.activeElement;
      if (!el || el === document.body) pfStatusRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [pfAway, pfStale.n]);

  const matches = useMemo(() => matchPrograms(model.programs, pf), [model.programs, pf]);
  const counts = useMemo(() => levelCounts(matches), [matches]);
  const apps = Object.entries(st.apps).flatMap(([id, rec]) => {
    const p = model.programs.find(x => x.id === id && x.apply);
    return p ? [{ p, rec }] : [];
  });

  // #me/<項目>：その項目まで動かして、フォーカスを移す（その立場の画面にある項目だけ）
  const target = k && (PROFILE_FIELDS[k] as readonly string[]).includes(st.arg) ? (st.arg as ProfileField) : null;
  useEffect(() => {
    if (!target) return;
    const id = requestAnimationFrame(() => {
      const ctl = document.getElementById('pf-' + target);
      const box = ctl?.closest<HTMLElement>('.field');
      if (!ctl || !box) return;
      revealElement(box, { smooth: !prefersReducedMotion() });
      const focusable = ctl.matches('input,select,textarea,button') ? ctl : ctl.querySelector<HTMLElement>('button');
      focusable?.focus({ preventScroll: true });
      box.classList.add('fd-flash');
      window.setTimeout(() => box.classList.remove('fd-flash'), 2400);
    });
    return () => cancelAnimationFrame(id);
  }, [target]);

  const chips = <T extends string>(field: ProfileField, map: Record<T, string>, on: (v: T) => boolean, toggle: (v: T) => boolean) => (
    <>
      <div className="field" data-stale-at={field}>
        <span className="f-l" id={`l-${field}`}>
          {fieldLabel(field, k)}
        </span>
        <div className="chips" role="group" aria-labelledby={`l-${field}`} id={`pf-${field}`}>
          {keysOf<T>(map).map(v => (
            <Chip
              key={v}
              pressed={on(v)}
              onClick={() => {
                if (toggle(v)) touch();
              }}
            >
              {map[v]}
            </Chip>
          ))}
        </div>
      </div>
      {pfHere(field)}
    </>
  );
  const select = (field: 'work' | 'koyo' | 'income' | 'bform' | 'industry' | 'oform', map: Record<string, string>, empty?: string) => (
    <>
      <div className="field" data-stale-at={field}>
        <label className="f-l" htmlFor={`pf-${field}`}>
          {fieldLabel(field, k)}
        </label>
        <select className="sel" id={`pf-${field}`} value={pf[field]} onChange={e => setField(field, e.target.value)}>
          <Options map={map} empty={empty} />
        </select>
      </div>
      {pfHere(field)}
    </>
  );
  const number = (field: 'staff' | 'years', hint: string) => (
    <>
      <NumberField field={field} label={fieldLabel(field, k)} hint={hint} value={pf[field]} onValue={v => setField(field, v, true)} />
      {pfHere(field)}
    </>
  );
  const aims = chips<AimId>('aims', AIMS, v => pf.aims.includes(v), v => store.toggleAim(v));

  return (
    <section className="view fd fd-me" id="v-me" data-view="me">
      <header className="vh">
        <p className="eyebrow">マイページ</p>
        <h1 className="vt">あなたの設定</h1>
        <p className="lead">合いそうな制度をさがすための設定です。アカウントはありません。どの項目も、入れなくてかまいません。</p>
      </header>

      <StoreCard />

      <div className="me-grid">
        <div className="me-col">
          <section className="panel me-card" aria-labelledby="fd-pf-h" {...pfStale.area}>
            <h2 className="sec-h" id="fd-pf-h">
              プロフィール<small>どの項目も任意です</small>
            </h2>
            <div className="field" data-stale-at="kind">
              <span className="f-l" id="l-kind">
                立場
              </span>
              <div className="chips" role="group" aria-labelledby="l-kind">
                {keysOf<KindId>(KIND).map(v => (
                  <Chip
                    key={v}
                    pressed={k === v}
                    onClick={() => {
                      if (store.toggleKind(v)) touch();
                    }}
                  >
                    {KIND[v]}
                  </Chip>
                ))}
              </div>
            </div>
            {pfHere('kind')}
            {!k && (
              <>
                <div className="pf-act" data-stale-at="preset">
                  <PresetButtons onUse={touch} />
                </div>
                {pfHere('preset')}
              </>
            )}
            {k && (
              <div className="field" data-stale-at="pref">
                <label className="f-l" htmlFor="pf-pref">
                  {k === 'person' ? '住んでいる' : '活動している'}都道府県
                </label>
                <select className="sel" id="pf-pref" value={pf.pref} onChange={e => setField('pref', e.target.value)}>
                  <option value="">えらぶ</option>
                  {PREFS.map(p => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                {/* 1行は、選ぶ欄のすぐ下（説明の文より前） */}
                {pfHere('pref')}
                <p className="f-h">いまの制度の一覧は国の制度なので、判定には使いません。ウォッチの待ち受けで地域をしぼるときと、AIに聞くときに使います。</p>
              </div>
            )}
            {k === 'person' && (
              <>
                {chips<KidsId>('kids', KIDS, v => pf.kids.includes(v), v => store.toggleKid(v))}
                <div className="f-row">
                  {select('work', WORK)}
                  {select('koyo', KOYO)}
                  {select('income', INCOME, '答えない')}
                </div>
              </>
            )}
            {k === 'biz' && (
              <>
                <div className="f-row">
                  {select('bform', BFORM)}
                  {select('industry', INDUSTRY)}
                  {number('staff', '常時使用する従業員の数（数字で）')}
                  {number('years', '開業・設立からの年数（数字で）')}
                </div>
                {aims}
              </>
            )}
            {k === 'npo' && (
              <>
                <div className="f-row">
                  {select('oform', OFORM)}
                  {number('staff', '常時使用する職員の数（数字で）')}
                </div>
                {aims}
              </>
            )}
            {k === 'local' && <p className="f-h">自治体向けの制度は、立場だけでくらべます。ほかの項目はありません。</p>}
            {/* 保存に届いたときだけ「保存しました」。届かなかったときは、そう言って、ファイルに保存をすすめる。
                ほかのタブで設定が変わっていて、しなかったときは、そう言う */}
            <SaveNote keys={['profile']} what="この設定" />
            <p className="f-save" role="status" ref={pfStatusRef} tabIndex={-1}>
              {pfAway ? <StaleText key={pfStale.n} n={pfStale.n} /> : saved && k && !pfStale.line && !st.unsaved.includes('profile') ? 'このブラウザーに保存しました' : ''}
            </p>
          </section>
        </div>

        <div className="me-col">
          <section className="panel me-card" aria-labelledby="fd-cnt-h">
            <h2 className="sec-h" id="fd-cnt-h">
              いまの設定で合う制度<small>{`${model.programs.length}制度のうち`}</small>
            </h2>
            {k ? (
              <>
                <div aria-live="polite">
                  <LevelTally counts={counts} />
                </div>
                <div className="d-act">
                  <button className="btn btn-solid" type="button" onClick={() => store.setFindMode('match')}>
                    合う制度を見る
                    <Ic name="chev" />
                  </button>
                </div>
              </>
            ) : (
              <p>立場をえらぶと、段階ごとの制度の数がここに出ます。</p>
            )}
          </section>

          <section className="panel me-card" aria-labelledby="fd-ai-h" {...aiStale.area}>
            <h2 className="sec-h" id="fd-ai-h">
              情報の扱い
            </h2>
            {/* AIのサーバーにつないでいないときは、送る先がないので、切りかえは出さない */}
            {server && <AiSwitch id="pf-ai" />}
            {/* 切りかえをしなかった（ほかのタブで設定が変わっていた）ときの1行は、切りかえのすぐ下 */}
            {server && <StaleLine on={aiStale.line} n={aiStale.n} />}
            <ul className="chk">
              <li className="ok">
                <Ic name="check" />
                設定は、このブラウザーの中にだけ保存します。サーバーには保存しません。
              </li>
              <li className="ok">
                <Ic name="check" />
                合う制度の判定は、このブラウザーの中で行います。
              </li>
              {!server ? (
                <li className="ok">
                  <Ic name="check" />
                  {AI_PROFILE_NONE}
                </li>
              ) : (
                // 送るものの一覧は1つ。スイッチを切りかえても開いたままで、中身だけが変わる
                <li className={aiSummary ? undefined : 'ok'}>
                  <Ic name={aiSummary ? 'send' : 'check'} />
                  <div>
                    {aiSummary ? 'AIに聞くときと、AIに下書きを頼むときに、設定の要約を送ります。' : pf.sendToAi ? '立場をえらぶまでは、AIに設定を渡しません。' : 'AIには設定を渡しません。'}
                    <Fold label="AIに送るものと、送ったあと">
                      {aiSummary && <p>{`送る設定の要約：「${aiSummary}」`}</p>}
                      <p>{sends.chat}</p>
                      <p>{sends.draft}</p>
                      <p>{AI_SEND_AFTER}</p>
                      <p>{`この切りかえは、はじめはオフです。設定のファイルから読み込んだときも、オフになります。${AI_PROFILE_LOCAL}`}</p>
                    </Fold>
                  </div>
                </li>
              )}
            </ul>
            <div className="d-act">
              <button
                className="btn btn-ghost"
                type="button"
                disabled={!watching}
                onClick={() => {
                  if (!watchArm) {
                    setWatchArm(true);
                    setWatchCleared(false);
                    return;
                  }
                  setWatchArm(false);
                  setWatchCleared(true);
                  store.clearWatch();
                  // ボタンは押せなくなるので、フォーカスを知らせの文に移す（ページの先頭に飛ばないように）
                  requestAnimationFrame(() => watchStatusRef.current?.focus());
                }}
              >
                {watchArm ? 'もう一度押すと、ウォッチが消えます' : 'ウォッチをすべて消す'}
              </button>
            </div>
            <p className="f-save" role="status" ref={watchStatusRef} tabIndex={-1}>
              {watchCleared ? 'ウォッチを、すべて消しました' : ''}
            </p>
          </section>

          <section className="panel me-card" aria-labelledby="fd-apps-h" id="me-apps">
            <h2 className="sec-h" id="fd-apps-h">
              申請の準備と記録
            </h2>
            {apps.length ? (
              apps.map(({ p, rec }) => (
                <button className="d-link" type="button" key={p.id} onClick={() => store.startApply(p.id)}>
                  <span className="d-link-t">{p.name}</span>
                  {/* 段階の名前は、押して開く段階と同じ（meApplyStep：その制度に無い段階・受付が終わった回の下書きなら、その前の段階） */}
                  <span className="d-link-m">{rec.done ? `${doneText(rec.done, st.today)}に提出ずみ` : `準備中（${ASTEPS[meApplyStep(p, rec, st.today)]}）`}</span>
                  <Ic name="chev" />
                </button>
              ))
            ) : (
              <p>まだありません。「制度をさがす」で制度をえらび、「申請の準備をする」を押すと、ここに残ります。</p>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}

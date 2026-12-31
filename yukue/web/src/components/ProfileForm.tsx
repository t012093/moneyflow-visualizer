/**
 * 設定の欄：立場ごとの項目を、開かずに見えるボタンでえらぶ（都道府県だけは一覧から、数は打つ）。
 * マイページの「あなたの設定」と、制度をさがすの「設定を変える」で、同じものを使う（どちらか1つの画面にだけ出る）。
 * 変えたことは、すぐこのブラウザーに保存する。保存できなかったとき・ほかのタブで設定が変わっていて操作をしなかったときは、
 * 操作した項目のすぐ下で言う（Unsaved.tsx）。
 * 要素の id は、項目ごとに pf-<項目>（#me/<項目> と、focusSetting の行き先）
 */
import { useEffect, useRef, useState } from 'react';
import { AIMS, BFORM, INCOME, INDUSTRY, KIDS, KIND, KOYO, OFORM, PREFS, WORK } from '../content.ts';
import { fieldLabel } from '../lib/find.ts';
import { prefersReducedMotion } from '../lib/hooks.ts';
import { POINT, readCount, type CountRead } from '../lib/ime.ts';
import { cleanProfile, PROFILE_FIELDS, type AimId, type KidsId, type KindId, type Profile, type ProfileField } from '../lib/profile.ts';
import { prefLabel, settingItems } from '../lib/settings.ts';
import { useApp, useUi } from '../state/context.ts';
import { Chip } from './Bits.tsx';
import { Ic } from './Icons.tsx';
import { Ja, P } from './Kit.tsx';
import { PresetButtons } from './PresetButtons.tsx';
import { revealElement } from './reveal.ts';
import { SaveNote, StaleLine, StaleText, useStale } from './Unsaved.tsx';

const keysOf = <T extends string>(map: Record<T, string>): T[] => Object.keys(map) as T[];

/** 1つだけえらぶ項目 */
type PickField = 'work' | 'koyo' | 'income' | 'bform' | 'industry' | 'oform';

/** 打ってあるのに、数を1つも読めなかったか（「abc」「-3」）。設定のその項目は、空になる。空けただけの欄は、ちがう */
export const unreadCount = (r: CountRead): boolean => r.minus || (!r.digits && !!r.dropped);

/**
 * 数の欄で、読めなかった字を言う1行（読めた字だけなら ''。けた区切りのカンマも言わない）。読めない字が長いとき（文をはりつけたときなど）は、はじめの10字だけを見せる。
 * label は、欄の名前。
 *   ・数を1つも読めなかったとき（unreadCount）：前の数も残っていないので、いまは空だと言う
 *   ・はじめの数字のまとまりのあとで読むのをやめたとき（「1.5」「1e3」）：どこから先を読まなかったかと、保存した数を言う
 */
export function countNote(r: CountRead, label: string): string {
  const empty = `${label}は、いまは空です。数字（例：12）で入れてください。`;
  if (r.minus) return `マイナスの数は入れられません。${empty}`;
  const what = r.dropped.length > 10 ? r.dropped.slice(0, 10) + '…' : r.dropped;
  const notNum = r.dropped ? `「${what}」は数字ではないので、読みませんでした。` : '';
  if (r.stop) return `${notNum}${POINT.test(r.stop) ? '小数点' : `「${r.stop}」`}から先は読みませんでした。${r.digits} を保存しました。`;
  if (r.dropped) return r.digits ? `${notNum}${r.digits} を保存しました。` : `「${what}」は数字ではないので、読めませんでした。${empty}`;
  return r.cut ? `6けたまでなので、${r.digits} を保存しました。` : '';
}

/**
 * 数の欄（従業員の数・創業からの年数）。打った字を数として読み、設定に書く（全角の数字も受け取る。lib/ime.ts の readCount）。
 *   ・日本語入力で変換しているあいだは、入力方法が組み立てている字をそのまま見せ、設定には書かない（欄の値を書きかえると、変換がくずれる）
 *   ・変換を確定したとき（compositionend）と、欄を離れたとき（blur）に、全角の数字を半角にして、数として保存し、そろえた数を見せる
 *   ・入力方法を使わずに打った字は、そのつど数を読んで保存する（合う制度の数が、打つそばから変わる）。数字でない字（けた区切りのカンマも）は、離れるまで打ったまま見せる
 *   ・読めなかった字は黙って落とさず、確定したとき・離れたときに、欄のすぐ下の1行で言う（打っているあいだは言わない）
 */
function NumberField({ field, label, unit, hint, value, onValue }: { field: 'staff' | 'years'; label: string; unit: string; hint: string; value: string; onValue: (digits: string, unread: boolean) => void }) {
  /** 設定の値の代わりに見せる、打ったままの字（変換中か、数字でない字があるとき） */
  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const composing = useRef(false);
  const commit = (text: string): void => {
    const r = readCount(text);
    onValue(r.digits, unreadCount(r));
    setDraft(null);
    setNote(countNote(r, label));
  };
  return (
    <>
      <div className="k-field" data-stale-at={field}>
        <label className="k-label" htmlFor={`pf-${field}`}>
          <Ja text={label} />
        </label>
        <div className="k-opts">
          <input
            className="inp is-num"
            id={`pf-${field}`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={draft ?? value}
            aria-describedby={note ? `h-${field} n-${field}` : `h-${field}`}
            aria-invalid={(!!note && !value) || undefined}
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
              onValue(r.digits, unreadCount(r));
              // 打った字が、そろえた数と同じでなければ（「12人」「1,2」「1.5」「-3」など）、離れるまで打ったまま見せる（打っている途中で字が消えたように見えないように）
              setDraft(text !== r.digits ? text : null);
              setNote('');
            }}
            onBlur={e => {
              if (draft !== null) commit(e.currentTarget.value);
            }}
          />
          <span>{unit}</span>
          <span className="k-hint" id={`h-${field}`}>
            {hint}
          </span>
        </div>
      </div>
      <p className="keep-stale keep-at" id={`n-${field}`} role="status">
        {note ? (
          <span className="keep-stale-t">
            <Ic name="note" />
            <span>
              <Ja text={note} />
            </span>
          </span>
        ) : null}
      </p>
    </>
  );
}

/** 設定の1つの項目まで動かして、フォーカスを移し、少しのあいだ目立たせる（#me/<項目>、制度をさがすの「設定に入れるとはっきりすること」）。項目が画面に無ければ false */
export function focusSetting(field: ProfileField | 'pref' | 'kind'): boolean {
  const ctl = document.getElementById(`pf-${field}`);
  const box = ctl?.closest<HTMLElement>('.k-field');
  if (!ctl || !box) return false;
  revealElement(box, { smooth: !prefersReducedMotion() });
  const focusable = ctl.matches('input,select,textarea,button') ? ctl : ctl.querySelector<HTMLElement>('button');
  focusable?.focus({ preventScroll: true });
  box.classList.add('k-flash');
  window.setTimeout(() => box.classList.remove('k-flash'), 2400);
  return true;
}

/** onChange：設定を変えて、保存したとき */
export function ProfileForm({ onChange }: { onChange?: () => void }) {
  const { store } = useApp();
  const st = useUi();
  const { pf } = st;
  const k = pf.kind;
  /** 「保存しました」を出すか（この欄で何か変えたあとだけ。数の欄の字を読めなかったときは、出さない） */
  const [saved, setSaved] = useState(false);
  /**
   * ほかのタブで設定が変わっていて、押した・えらんだ・打った操作をしなかったとき：操作した項目のすぐ下に1行（電話の幅でも、押した所で見えるように）。
   * その項目が画面から消えた（立場が変わった・消された）ときは、欄のいちばん下で言い、フォーカスもそこへ移す
   */
  const stale = useStale();
  const statusRef = useRef<HTMLParagraphElement>(null);

  const done = (): void => {
    setSaved(true);
    onChange?.();
  };
  /** 押してえらぶ項目のあと。保存したときだけ「保存しました」を出す（ほかのタブで設定が変わっていて、しなかったときは出さない） */
  const touch = (): void => {
    if (!store.getState().stale) done();
  };
  /**
   * えらぶ項目・数の欄：知っている値だけを受け取り、値が変わったときだけ保存する。
   * 数の欄は打った字なので、ほかのタブで設定が変わっていても、同じ立場の設定に重ねて書く（打った字を落とさない：store の typeProfileField）
   */
  const setField = <K extends keyof Profile>(key: K, raw: string, typed = false): void => {
    const value = cleanProfile({ ...pf, [key]: raw })[key];
    if (typed ? store.typeProfileField(key, value) : store.setProfileField(key, value)) done();
  };

  /** いま欄に出ている項目（data-stale-at の値）。操作した項目が無ければ、1行は欄のいちばん下 */
  const places = new Set<string>(['kind', ...(k ? ['pref', ...PROFILE_FIELDS[k]] : ['preset'])]);
  const away = stale.line && !places.has(stale.at);
  /** 操作した項目のすぐ下の1行（いつも置いておき、その項目のときだけ中身を入れる） */
  const here = (at: string) => <StaleLine on={stale.line && stale.at === at} n={stale.n} className="keep-at" />;
  // 打っていた欄・押した部品が消えて、フォーカスが行き場をなくしたら、欄のいちばん下の1行へ移す（ページの先頭に飛ばないように）
  useEffect(() => {
    if (!away) return;
    const id = requestAnimationFrame(() => {
      const el = document.activeElement;
      if (!el || el === document.body) statusRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [away, stale.n]);

  /** ならんだボタンからえらぶ項目 */
  const pills = <T extends string>(field: 'kind' | ProfileField, label: string, map: Record<T, string>, on: (v: T) => boolean, press: (v: T) => void, note?: string) => (
    <>
      <div className="k-field" data-stale-at={field}>
        <span className="k-label" id={`l-${field}`}>
          {label}
          {note && <small>{note}</small>}
        </span>
        <div className="k-opts" role="group" aria-labelledby={`l-${field}`} id={`pf-${field}`}>
          {keysOf<T>(map).map(v => (
            <Chip key={v} value={v} pressed={on(v)} onClick={() => press(v)}>
              {map[v]}
            </Chip>
          ))}
        </div>
      </div>
      {here(field)}
    </>
  );
  /** 1つだけえらぶ項目。えらんであるものをもう一度押すと、空にもどる */
  const pick = (field: PickField, map: Record<string, string>) =>
    pills<string>(field, fieldLabel(field, k), map, v => pf[field] === v, v => setField(field, pf[field] === v ? '' : v));
  const number = (field: 'staff' | 'years', unit: string, hint: string) => (
    <>
      <NumberField
        field={field}
        label={fieldLabel(field, k)}
        unit={unit}
        hint={hint}
        value={pf[field]}
        onValue={(v, unread) => {
          setField(field, v, true);
          if (unread) setSaved(false);
        }}
      />
      {here(field)}
    </>
  );
  const aims = pills<AimId>('aims', fieldLabel('aims', k), AIMS, v => pf.aims.includes(v), v => store.toggleAim(v) && touch(), 'いくつでも');

  return (
    <div className="k-fields" {...stale.area}>
      {pills<KindId>('kind', '立場', KIND, v => k === v, v => store.toggleKind(v) && touch())}
      {!k && (
        <>
          <div className="k-field" data-stale-at="preset">
            <span className="k-label">ためす</span>
            <div className="k-opts">
              <PresetButtons
                onUse={() => {
                  touch();
                  // 押したボタンは消えるので、えらばれた立場のボタンへ
                  requestAnimationFrame(() => document.querySelector<HTMLElement>('#pf-kind [aria-pressed="true"]')?.focus({ preventScroll: true }));
                }}
              />
            </div>
          </div>
          {here('preset')}
        </>
      )}
      {k && (
        <>
          <div className="k-field" data-stale-at="pref">
            <label className="k-label" htmlFor="pf-pref">
              <Ja text={prefLabel(k)} />
            </label>
            <div className="k-opts">
              <select className="sel" id="pf-pref" value={pf.pref} aria-describedby="h-pref" onChange={e => setField('pref', e.target.value)}>
                <option value="">えらぶ</option>
                {PREFS.map(p => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <span className="k-hint" id="h-pref">
                補助金の地域を絞るときと、ウォッチの待ち受け、AIに聞くときに使います。合う制度の判定には使いません。
              </span>
            </div>
          </div>
          {here('pref')}
        </>
      )}
      {k === 'person' && (
        <>
          {pills<KidsId>('kids', fieldLabel('kids', k), KIDS, v => pf.kids.includes(v), v => store.toggleKid(v) && touch(), 'いくつでも')}
          {pick('work', WORK)}
          {pick('koyo', KOYO)}
          {pick('income', INCOME)}
        </>
      )}
      {k === 'biz' && (
        <>
          {pick('bform', BFORM)}
          {pick('industry', INDUSTRY)}
          {number('years', '年', '開業・設立からの年数です。')}
          {number('staff', '人', 'ふだん続けて雇っている人の数です（法律のことばでは「常時使用する従業員」）。')}
          {aims}
        </>
      )}
      {k === 'npo' && (
        <>
          {pick('oform', OFORM)}
          {number('staff', '人', 'ふだん続けて雇っている職員の数です（法律のことばでは「常時使用する職員」）。')}
          {aims}
        </>
      )}
      {k === 'local' && <P className="k-hint k-fields-n">自治体向けの制度は、立場だけでくらべます。ほかの項目はありません。</P>}
      {/* 保存に届いたときだけ「保存しました」。届かなかったときは、そう言って、ファイルに保存をすすめる。
          ほかのタブで設定が変わっていて、しなかったときは、そう言う */}
      <SaveNote keys={['profile']} what="この設定" />
      <p className="k-msg" role="status" ref={statusRef} tabIndex={-1}>
        {away ? <StaleText key={stale.n} n={stale.n} /> : saved && k && !stale.line && !st.unsaved.includes('profile') ? 'このブラウザーに保存しました。' : ''}
      </p>
    </div>
  );
}

/** 設定の一覧（項目と答え。答えていない項目は「（空いています）」） */
export function ProfileList({ pf }: { pf: Profile }) {
  return (
    <dl className="k-dl2">
      {settingItems(pf).map(x => (
        <div key={x.field}>
          <dt>{x.label}</dt>
          <dd className={x.value ? undefined : 'is-none'}>{x.value || '（空いています）'}</dd>
        </div>
      ))}
    </dl>
  );
}

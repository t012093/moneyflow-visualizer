/**
 * マイページの「あなたの設定」：いまの答えの一覧と、変えるための欄（ProfileForm）。その下に、この設定でくらべた制度の数。
 * 欄は、立場をえらぶ前・#me/<項目>・#me/settings で来たとき・「設定を変える」を押したときに開く。
 * 開いた欄は、とじるか、ほかの画面へ移るまで、そのまま（立場をえらんだとたんに、つづきの項目が消えないように）
 */
import { useEffect, useRef, useState } from 'react';
import { GROUPS } from '../../content.ts';
import type { GroupId, ProgramGroups } from '../../lib/find.ts';
import { prefersReducedMotion } from '../../lib/hooks.ts';
import { placeOf } from '../../lib/scrollMemory.ts';
import { PROFILE_FIELDS, type ProfileField } from '../../lib/profile.ts';
import { useApp, useUi } from '../../state/context.ts';
import { Ja, jumpTo, Nums, P, Section } from '../Kit.tsx';
import { focusSetting, ProfileForm, ProfileList } from '../ProfileForm.tsx';
import { revealElement } from '../reveal.ts';
import { focusQuietly } from '../viewFocus.ts';

const FORM_ID = 'me-form';
const NOTE = ['合う制度の判定、そろえる書類の一覧、補助金の地域の絞り込み、ウォッチの待ち受けに使います。', 'アカウントはありません。', 'どの項目も、入れなくてかまいません。'].map(t => (
  <span className="sn" key={t}>
    <Ja text={t} />
  </span>
));

/** この設定でくらべた制度の数（制度をさがすと同じ5つの組）。設定を変えると、すぐ変わる */
function Compared({ groups, all }: { groups: ProgramGroups; all: number }) {
  const { store } = useApp();
  const { pf } = useUi();
  if (!pf.kind) return <P className="k-text me-cmp-none">立場をえらぶと、合う制度の数がここに出ます。</P>;
  const items = (Object.keys(GROUPS) as GroupId[]).map(g => ({ label: GROUPS[g].n, n: groups[g].length }));
  return (
    <div className="me-cmp">
      <h3 className="k-h3">{`この設定でくらべた、${all}の制度`}</h3>
      <Nums items={items} />
      {/* 数が変わったことは、まとめて1文で読み上げる */}
      <p className="sr" role="status">
        {items.map(x => `${x.label}${x.n}件`).join('、')}
      </p>
      <button className="btn btn-ghost" type="button" onClick={() => store.setFindMode('match')}>
        合う制度を見る
      </button>
    </div>
  );
}

export function MySettings({ groups }: { groups: ProgramGroups }) {
  const { model } = useApp();
  const st = useUi();
  const { pf, arg } = st;
  const k = pf.kind;
  /** #me/<項目>：その立場の欄にある項目だけ */
  const target = k && (PROFILE_FIELDS[k] as readonly string[]).includes(arg) ? (arg as ProfileField) : null;
  const asked = !!target || arg === 'settings';
  const [open, setOpen] = useState(!k || asked);
  // 立場がまだのあいだは、いつも開いておく（えらんだあとも、とじるまで開いたまま）
  if (!k && !open) setOpen(true);
  const [seen, setSeen] = useState(arg);
  if (seen !== arg) {
    setSeen(arg);
    if (asked) setOpen(true);
  }
  const formRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  // #me/<項目>：その項目まで動かして、フォーカスを移す。#me/settings：設定の節へ。
  // 前に見ていた位置がある履歴の項目（「戻る」「進む」・読み込み直し）では、動かさない（App.tsx が、その位置へ戻す。読み方は components/apply/place.ts と同じ）
  const came = useRef<string | null>(null);
  useEffect(() => {
    const kept = came.current !== arg && !!placeOf(window.history.state);
    came.current = arg;
    if (kept || (!target && arg !== 'settings')) return;
    const id = requestAnimationFrame(() => (target ? focusSetting(target) : jumpTo('me-settings')));
    return () => cancelAnimationFrame(id);
  }, [target, arg]);

  /** 開く・とじるボタンは、電話の幅では欄の下にある。開いたら欄のはじめへ、とじたら一覧とボタンの見える所へ */
  const toggle = (): void => {
    const next = !open;
    setOpen(next);
    requestAnimationFrame(() => {
      const el = next ? formRef.current : btnRef.current;
      if (!el) return;
      focusQuietly(el);
      revealElement(next ? el : (document.getElementById('me-settings') ?? el), { smooth: !prefersReducedMotion() });
    });
  };

  return (
    <Section id="me-settings" title="あなたの設定" headId="fd-pf-h" note={NOTE}>
      <div className="k-two">
        <div id={FORM_ID} ref={formRef} role={open ? 'group' : undefined} aria-labelledby={open ? 'fd-pf-h' : undefined}>
          {open ? <ProfileForm /> : <ProfileList pf={pf} />}
        </div>
        {k && (
          <div className="k-two-b me-set-b">
            <button className="btn btn-ghost" type="button" ref={btnRef} data-open="settings" aria-expanded={open} aria-controls={FORM_ID} onClick={toggle}>
              {open ? '設定をとじる' : '設定を変える'}
            </button>
          </div>
        )}
      </div>
      <Compared groups={groups} all={model.programs.length} />
    </Section>
  );
}

/** 帯の「立場をえらぶ」：設定の欄の、立場の項目へ */
export const goKind = (): void => {
  if (!focusSetting('kind')) jumpTo('me-settings');
};

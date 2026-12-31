/** 線の印。ページに1つ置いた <symbol> から <use> で使う。ことばの代わりには使わない（虫めがね・外へのリンク・確かめた印・足す・閉じる・開くだけ）。 */
import type { ReactElement } from 'react';

const PATHS = {
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  note: <path d="M6 3.5h9l4 4v13H6zM14.5 3.5V8H19M9 12.5h7M9 16h5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  chev: <path d="M9 5.5 15.5 12 9 18.5" />,
  ext: <path d="M14 4.5h5.5V10M19.5 4.5 11 13M17.5 13.5v6h-13v-13h6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  plus: <path d="M12 4v16M4 12h16" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  layers: <path d="M12 4 3.5 8.5 12 13l8.5-4.5zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5" />
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof PATHS;

/** ページのいちばん上に1つだけ置く */
export function IconSprite() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <defs>
        {(Object.keys(PATHS) as IconName[]).map(name => (
          <symbol key={name} id={`i-${name}`} viewBox="0 0 24 24">
            {PATHS[name]}
          </symbol>
        ))}
      </defs>
    </svg>
  );
}

export function Ic({ name }: { name: IconName }) {
  return (
    <svg className="ic" aria-hidden="true">
      <use href={`#i-${name}`} />
    </svg>
  );
}

/** ロゴの印：右へ流れて下る、4本の線。線は、色の番号と形（濃いほうから数えて、左から順） */
const MARK: readonly (readonly [string, string])[] = [
  ['k1', 'M0.5 0C0.6 10.8 6.8 17.8 10.7 21.5C14.6 25.3 16.1 25.9 16.2 32'],
  ['k3', 'M5.6 0C5.7 9.3 10.3 14.1 14.2 17.8C18.1 21.6 21.2 24.3 21.3 32'],
  ['k0', 'M10.8 0C10.8 7.7 13.9 10.4 17.8 14.2C21.7 17.9 26.3 22.7 26.4 32'],
  ['k2 is-on', 'M15.8 0C15.9 6.1 17.4 6.7 21.3 10.5C25.2 14.2 31.4 21.2 31.5 32']
];

/** ロゴの印（名前は、となりの文字で出す） */
export function Mark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">
      {MARK.map(([k, d]) => (
        <path key={k} className={k} d={d} />
      ))}
    </svg>
  );
}

/** 下のメニューの絵：どれも、流れの線だけで描く（ホーム＝束、流れ＝分かれ、動き＝関門を下る、制度＝1本を引き出す、AIに聞く＝水面） */
const TAB_LINES = {
  home: ['M8 0C8 10 17 9 17 20', 'M12.5 0C12.5 10 21.5 9 21.5 20', 'M3.5 0C3.5 10 12.5 9 12.5 20'],
  flow: ['M4 0V20', 'M8.5 0V9Q8.5 14 13.5 14H28', 'M13 0V1Q13 6 18 6H28'],
  updates: ['M4 0V20', 'M11 0V14', 'M18 0V14', 'M25 0V7', 'M7.5 14H21.5'],
  find: ['M0 3H28', 'M0 6.5H5C10 6.5 9 10.5 14 10.5H28', 'M0 10H2C8 10 7 18 14 18H28'],
  ask: ['M2 18H28', 'M4 11C8 11 8 5 12 5S16 11 20 11 24 7 27 6']
} as const;
export type TabIconName = keyof typeof TAB_LINES;

export function TabIcon({ name }: { name: TabIconName }) {
  return (
    <svg viewBox="0 0 30 20" width="30" height="20" aria-hidden="true" focusable="false">
      {TAB_LINES[name].map(d => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/** 外のサイトを開くリンクの矢印（名前のあとに置く） */
export function Ext() {
  return (
    <svg className="ext" viewBox="0 0 13 13" width="13" height="13" aria-hidden="true" focusable="false">
      <path d="M4.5 1H1v11h11V8.5M7.5 1H12v4.5M12 1L6 7" />
    </svg>
  );
}

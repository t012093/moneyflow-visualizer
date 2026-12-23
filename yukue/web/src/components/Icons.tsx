/** 線の印。ページに1つ置いた <symbol> から <use> で使う。ことばの代わりには使わない（虫めがね・外へのリンク・確かめた印・足す・閉じる・開くだけ）。 */
import type { ReactElement } from 'react';

const PATHS = {
  home: <path d="M4 11.2 12 4.5l8 6.7v8.3h-5.5V14h-5v5.5H4z" />,
  flow: <path d="M3 6.5h3.5c4.5 0 4.5 5.5 9 5.5H21M3 17.5h3.5c4.5 0 4.5-5.5 9-5.5M3 12h5" />,
  pulse: <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  plug: <path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5" />,
  note: <path d="M6 3.5h9l4 4v13H6zM14.5 3.5V8H19M9 12.5h7M9 16h5" />,
  spark: (
    <path d="M11 3.5l1.9 5.1 5.1 1.9-5.1 1.9L11 17.5l-1.9-5.1L4 10.5l5.1-1.9zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />
  ),
  send: <path d="M12 19V5.5M6 11l6-6 6 6" />,
  stop: <rect x="7" y="7" width="10" height="10" rx="1.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  chev: <path d="M9 5.5 15.5 12 9 18.5" />,
  ext: <path d="M14 4.5h5.5V10M19.5 4.5 11 13M17.5 13.5v6h-13v-13h6" />,
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M5 15.5V5.5a1 1 0 0 1 1-1h9.5" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  plus: <path d="M12 4v16M4 12h16" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  law: <path d="M6 3.5h12v17H6zM9 8h6M9 12h6M9 16h4" />,
  yen: <path d="M7 4.5l5 7 5-7M12 11.5V20M8 12.5h8M8 16h8" />,
  gift: (
    <path d="M4 9.5h16v4H4zM5.5 13.5v7h13v-7M12 9.5v11M12 9.5c-2-4.5-6-3.5-5-1 .6 1.4 3 1 5 1zM12 9.5c2-4.5 6-3.5 5-1-.6 1.4-3 1-5 1z" />
  ),
  flag: <path d="M6 21V4M6 4.5h11l-2 4 2 4H6" />,
  pct: (
    <>
      <path d="M18 5 6 19" />
      <circle cx="7.5" cy="7.5" r="2.5" />
      <circle cx="16.5" cy="16.5" r="2.5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.7" />
      <path d="M4.5 20c.9-3.9 3.9-5.6 7.5-5.6s6.6 1.7 7.5 5.6" />
    </>
  ),
  layers: <path d="M12 4 3.5 8.5 12 13l8.5-4.5zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5" />,
  bell: <path d="M6.5 16.5v-5a5.5 5.5 0 0 1 11 0v5l1.5 2h-14zM10 21a2.2 2.2 0 0 0 4 0M12 3.5V6" />,
  eye: (
    <>
      <path d="M2.5 12c2.4-4.4 5.6-6.5 9.5-6.5s7.1 2.1 9.5 6.5c-2.4 4.4-5.6 6.5-9.5 6.5S4.9 16.4 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  /* 追加：「発表」（どの種類にも当てはまらない動き）。ほかのアイコンと同じ線の太さで描いた拡声器 */
  news: <path d="M4 10v4h3l7 4.5v-13L7 10zM7 14l1.2 5.5h2.6l-1-4M17.5 9.5a4 4 0 0 1 0 5" />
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

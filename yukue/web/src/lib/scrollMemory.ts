/**
 * 「戻る」「進む」で来た画面を、離れたときのスクロール位置で見せる。
 *
 * 履歴の項目（history.state）に、項目ごとの名前（ykPos）を書いておき、名前ごとに最後の位置を覚える。
 *   ・リンクや入力で新しく来た項目は、state が空なので新しい名前が付き、覚えた位置はない → いちばん上から見せる
 *     （同じページの中で条件を選んで来た新しい項目は、動かさない。一覧の府省の横棒のように、画面が自分で結果へ動かすこともある）
 *   ・「戻る」「進む」で来た項目は、前に付けた名前が残っている → 覚えた位置へ戻す。
 *     同じページの中の項目のあいだ（一覧で条件を選んだあとの「戻る」「進む」）でも、前の項目とちがう、位置を覚えている項目に来たら戻す
 *   ・同じ項目の中で条件だけが変わったとき（打っている間。履歴は積まず、state もそのまま）は、動かさない
 * 位置は、来たときと、スクロールしたときに覚える（来ただけでスクロールしなかった項目にも、戻る位置がある）。
 * 離れるとき（押した・「戻る」「進む」・ページを離れる）には、上のメニューのすぐ下に見えている要素の目印とずれ（Anchor）も覚える。
 * 戻すときは、まず位置へ動かし、目印の要素があれば、それが同じずれに来るように合わせる（書体が届く前と後のように、
 * ページの中の高さが離れたときとちがっても、同じ行を上に見せる。そのあと書体が届いて高さが変わっても、ブラウザーが
 * 上に見えている行を保つ）。
 * 来たとき（arrive）はすぐ動かすが、戻し終えたとはしない。画面を描いた直後は、まだ高さがそろっていない所がある（お金の流れの図は、
 * 入れ物の幅を測ってからもう一度描く。もう読んであるファイルの一覧も、次の描き直しで入る）。はじめのコマ（画面に出る前）に、
 * もう一度合わせて（step）、そこで決める。
 * 覚えた位置と目印は、その項目の state にも書いておく（ykAt。押したとき・スクロールが止まったとき・ページを離れるとき・見えなくなったとき）。
 * ブラウザーがふつうのページの位置を履歴の項目に覚えるのと同じで、読み込み直したとき・ほかの項目から「戻る」で来たときも、
 * その項目の state から読む。localStorage・sessionStorage には書かない（マイページの「すべて消す」の説明のとおり、このサイトが
 * ブラウザーに保存するものは、設定・ウォッチ・申請の準備の記録と「AIに聞く」を開いていたかだけ）。履歴に書けない環境では、いまのページの中だけ覚える。
 * 事業と支出先の一覧は、出していた範囲を同じ state の別の値（pjList）に書き、来たときに読む（lib/projects.ts）。範囲が先にそろうので、
 * 位置はここだけで戻せる（さがす画面の sxMore も同じ）。範囲は、その項目が位置も覚えているときだけ使う（placeOf。位置を覚えていない
 * 項目では、深い範囲だけがそろって、そのいちばん上に出てしまう）。どれも、state のほかの値は消さない。
 * もう1つ、項目ごとに、本文の中で最後にフォーカスした要素（または開いたリンク）の目印も覚える（focusOf。「戻る」で来たとき、そこへフォーカスを戻す：App.tsx）
 */

import { entryValueOf, withEntryValue } from './entryState.ts';

export const ENTRY_KEY = 'ykPos';

/** 項目の state に書く、その項目で覚えた位置と目印の値の名前 */
export const PLACE_KEY = 'ykAt';

/** メモリの中で覚えておく項目の数（新しいものから。古いものは捨てる。項目の state に書いたものは、その項目に残る） */
export const SAVED_MAX = 200;

/** 上のメニューのすぐ下に見えている要素の目印（mark。リンクの行き先か id で、要素をさがす文字）と、帯の下からのずれ（px） */
export interface Anchor {
  mark: string;
  off: number;
}

/** 覚えた位置（y）と、離れたときの目印 */
export interface Place {
  y: number;
  anchor?: Anchor;
}

/** 履歴の項目の名前。付いていなければ null */
export function entryKeyOf(state: unknown): string | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const k = (state as Record<string, unknown>)[ENTRY_KEY];
  return typeof k === 'string' && k !== '' ? k : null;
}

/** 名前を書き足した state（ほかの値はそのまま残す） */
export function withEntryKey(state: unknown, key: string): Record<string, unknown> {
  const base = state && typeof state === 'object' && !Array.isArray(state) ? (state as Record<string, unknown>) : {};
  return { ...base, [ENTRY_KEY]: key };
}

/** 項目の state から、覚えた位置と目印を読む。書いていない・形がちがうとき（前の版が書いた・壊れた）は null。目印が読めなければ、位置だけ */
export function placeOf(state: unknown): Place | null {
  const v = entryValueOf(state, PLACE_KEY);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { y, mark, off } = v as { y?: unknown; mark?: unknown; off?: unknown };
  if (typeof y !== 'number' || !Number.isFinite(y) || y < 0) return null;
  return typeof mark === 'string' && mark !== '' && typeof off === 'number' && Number.isFinite(off) ? { y, anchor: { mark, off } } : { y };
}

/** 覚えた位置と目印を書き足した state（ほかの値はそのまま残す） */
export function withPlace(state: unknown, place: Place): Record<string, unknown> {
  return withEntryValue(state, PLACE_KEY, place.anchor ? { y: place.y, mark: place.anchor.mark, off: place.anchor.off } : { y: place.y });
}

const samePlace = (a: Place | null, b: Place): boolean =>
  !!a && Math.abs(a.y - b.y) <= 1 && a.anchor?.mark === b.anchor?.mark && (a.anchor?.off ?? 0) === (b.anchor?.off ?? 0);

/** ブラウザーとのやりとり（テストでは差し替える） */
export interface ScrollEnv {
  readState(): unknown;
  writeState(state: Record<string, unknown>): void;
  scrollY(): number;
  /** いちばん下までスクロールしたときの位置 */
  maxScroll(): number;
  scrollTo(y: number): void;
  newKey(): string;
  /** いま上のメニューのすぐ下に見えている要素の目印（無い・測れないときは null） */
  anchor?(): Anchor | null;
  /** 目印の要素を、覚えたずれに見せるスクロール位置（near に近い要素をえらぶ）。要素が無ければ null */
  toAnchor?(anchor: Anchor, near: number): number | null;
}

export class ScrollMemory {
  /** 項目の名前ごとの、最後の位置と目印（古いものから順に入っている） */
  private readonly ys = new Map<string, Place>();
  /** 項目の名前ごとの、本文の中で最後にフォーカスした要素の目印 */
  private readonly focus = new Map<string, string>();
  private current: string | null = null;
  /** 戻している途中の位置 */
  private target: number | null = null;
  /** 戻している途中の項目の目印（位置に着いたら、これに合わせる。合わせたら null） */
  private targetAnchor: Anchor | null = null;
  /** いまの項目で、最後に合わせた・覚えた目印。読む人が動かすまで、覚え直さずに使い続ける（pin） */
  private held: Anchor | null = null;
  /** 戻し終えたあと、中身と書体が落ち着くまで、held を同じ高さに保っている途中か（hold）。その前のコマの、保つためのスクロール位置 */
  private holding = false;
  private holdAt: number | null = null;
  /** いちばん新しい画面の切り替えで、覚えた位置（0より下）へ戻したか */
  restored = false;
  /** いちばん新しい画面の切り替えが、「戻る」「進む」で、前に来たことのある別の項目に来たものか */
  traversed = false;
  /**
   * いちばん新しい画面の切り替えが、読む人のいた所へ戻るものか（そのときは、画面の「見せたい所へ動かす」をしない）：
   * 覚えた位置（0より下）へ戻したか、このページの中の「戻る」「進む」で、前に来た項目へ来た（いちばん上で離れたなら、いちばん上が、いた所）。
   * 読み込み直しで来た項目は、覚えた位置が 0 なら入れない（データが届かず、まだ何も見せていないうちに読み込み直したのかもしれない）
   */
  returned = false;
  /**
   * いちばん新しい画面の切り替えで来た項目を、前に離れたときの位置（px。「戻る」「進む」・読み込み直しで来たのでなければ null）。
   * 項目の state に書いてあるものは、スクロールが止まってから書くので、動かしてすぐ離れたときは、その前の位置のことがある。こちらを使う
   */
  leftAt: number | null = null;

  constructor(private readonly env: ScrollEnv) {}

  /** いまの履歴の項目の名前（なければ付ける。fresh は、いま付けたか）。書けない環境では null */
  private entry(): { key: string | null; fresh: boolean } {
    try {
      const k = entryKeyOf(this.env.readState());
      if (k) return { key: k, fresh: false };
      const key = this.env.newKey();
      this.env.writeState(withEntryKey(this.env.readState(), key));
      return { key, fresh: true };
    } catch {
      return { key: null, fresh: true };
    }
  }

  /**
   * 位置を覚える。目印は、anchor を渡したときに書きかえる。渡さなければ、位置が変わっていないときだけ前の目印を残す
   * （目印のずれは、覚えたときの位置でのもの。そのあとスクロールしたなら、その目印は使わない）
   */
  private remember(key: string, y: number, anchor?: Anchor | null): void {
    const was = this.ys.get(key);
    this.ys.delete(key);
    const keep = anchor === undefined ? (was && Math.abs(was.y - y) <= 1 ? was.anchor : undefined) : (anchor ?? undefined);
    this.ys.set(key, keep ? { y, anchor: keep } : { y });
    if (this.ys.size > SAVED_MAX) {
      const oldest = this.ys.keys().next().value;
      if (oldest !== undefined) {
        this.ys.delete(oldest);
        this.focus.delete(oldest);
      }
    }
  }

  /**
   * 項目の覚えた位置：このページの中で覚えたもの。無ければ、いまの項目の state に書いてあるもの（読み込み直したとき・前に開いていたとき）
   */
  private placeFor(key: string): Place | undefined {
    const known = this.ys.get(key);
    if (known) return known;
    let state: unknown;
    try {
      state = this.env.readState();
    } catch {
      return undefined;
    }
    const written = entryKeyOf(state) === key ? placeOf(state) : null;
    if (written) this.remember(key, written.y, written.anchor ?? null);
    return written ?? undefined;
  }

  /** いまの項目の state に、覚えた位置と目印を書く（変わっていなければ書かない。もう別の項目に移っていたら書かない） */
  private write(): void {
    const key = this.current;
    const place = key ? this.ys.get(key) : undefined;
    if (!key || !place) return;
    try {
      const state = this.env.readState();
      if (entryKeyOf(state) !== key || samePlace(placeOf(state), place)) return;
      this.env.writeState(withPlace(state, place));
    } catch {
      /* 書けなくても、このページの中では覚えている */
    }
  }

  get restoring(): boolean {
    return this.target != null;
  }

  /** スクロールしたとき。戻している途中は覚えない */
  record(): void {
    if (this.current && this.target == null) this.remember(this.current, Math.max(0, this.env.scrollY()));
  }

  /**
   * 離れるとき（押した・「戻る」「進む」・ページを離れる・見えなくなる）と、スクロールが止まったとき。
   * 位置と、上に見えている要素の目印を覚え、いまの項目の state にも書く（「戻る」「進む」のあとは、もう別の項目なので書かない。
   * そのときは、止まったときに書いたものが残っている）。戻している途中は覚えない
   */
  pin(): void {
    if (!this.current || this.target != null) return;
    const y = Math.max(0, this.env.scrollY());
    let anchor: Anchor | null = null;
    try {
      // 前に合わせた目印と 1px しかちがわない所にいるなら、読む人は動かしていないので、前の目印のまま。書体が届いて高さが変わったとき、
      // ブラウザーは 1px 単位で位置を直すので、覚え直すと、読み込み直すたびに同じ向きへずれていく（0.01 は、ずれを小数第2位までで覚える分）
      // 落ち着くまで保っている途中（hold）なら、何 px ずれていても、前の目印のまま（次のコマで合わせ直す）
      const to = this.held ? (this.env.toAnchor?.(this.held, y) ?? null) : null;
      anchor = this.held && (this.holding || (to != null && Math.abs(to - y) <= 1.01)) ? this.held : (this.env.anchor?.() ?? null);
    } catch {
      anchor = null;
    }
    this.held = anchor;
    this.remember(this.current, y, anchor);
    this.write();
  }

  /**
   * 本文の中でフォーカスした（開いた）要素の目印を、いまの項目に覚える（null は、目印にできない要素）。
   * 履歴がもう別の項目に移っているとき（来た画面が、描いたとたんに自分の欄へフォーカスを置いた。さがすの箱など。arrive はそのあと）は、
   * 覚えない：前の項目の、開いた行や節の目印を消してしまい、「戻る」で来たとき、そこへ戻れなくなる
   */
  noteFocus(mark: string | null): void {
    if (!this.current || !this.onCurrent()) return;
    if (mark) this.focus.set(this.current, mark);
    else this.focus.delete(this.current);
  }

  /** 履歴の項目が、いま覚えている項目（current）のままか */
  private onCurrent(): boolean {
    try {
      return entryKeyOf(this.env.readState()) === this.current;
    } catch {
      return false;
    }
  }

  /** いまの項目で、最後にフォーカスした要素の目印 */
  focusOf(): string | null {
    return this.current ? (this.focus.get(this.current) ?? null) : null;
  }

  /**
   * アドレスが変わったあと（画面を描いた直後）に呼ぶ。
   * pageChanged（別のページになった）なら、覚えた位置があればそこへ、なければいちばん上へ。
   * 覚えた位置へは、届くところまで動かすだけで、まだ戻している途中のまま（restoring）。はじめのコマで step を呼ぶと、決まる。
   * 同じページの中で条件が変わったときは、「戻る」「進む」で前に来たことのある別の項目に来たときだけ、その位置へ。
   * それ以外（打っている・新しく選んだ）は動かさない（覚える先の項目だけを切り替え、いまの位置をその項目の位置にする）。
   */
  arrive(pageChanged: boolean): void {
    const was = this.current;
    const { key, fresh } = this.entry();
    this.current = key;
    this.restored = false;
    this.returned = false;
    this.target = null;
    this.targetAnchor = null;
    this.held = null;
    this.letGo();
    const place = key != null && !fresh ? this.placeFor(key) : undefined;
    this.leftAt = place?.y ?? null;
    this.traversed = !fresh && key !== was && !!place;
    if (!pageChanged && !this.traversed) {
      this.record();
      return;
    }
    const y = place?.y ?? 0;
    this.restored = y > 0;
    this.returned = this.restored || (this.traversed && was != null);
    if (y <= 0) {
      this.env.scrollTo(0);
      this.record();
      return;
    }
    this.target = y;
    this.targetAnchor = place?.anchor ?? null;
    this.toTarget(y);
  }

  /**
   * 覚えた位置 y へ、届くところまで動かす。届いたら true。
   * 位置に着いたとき、目印の要素があれば、それが離れたときと同じずれに来るように、もう一度合わせる
   */
  private toTarget(y: number): boolean {
    const max = Math.max(0, this.env.maxScroll());
    this.env.scrollTo(Math.min(y, max));
    if (max + 1 < y) return false;
    let to: number | null = null;
    if (this.targetAnchor) {
      try {
        to = this.env.toAnchor?.(this.targetAnchor, y) ?? null;
      } catch {
        to = null;
      }
    }
    // 1px に足りないちがいも合わせる（合わせずにおくと、読み込み直すたびに、書体が届いたときの 1px のずれに足されて、積もっていく）
    if (to == null || !Number.isFinite(to) || to === y) return true;
    const at = Math.max(0, to);
    this.env.scrollTo(Math.min(at, max));
    return max + 1 >= at;
  }

  /** 戻している途中（はじめのコマから、コマごと）：もう一度、届くところまで動かす。届いたら（または戻していなければ）、そこで決めて true */
  step(): boolean {
    const y = this.target;
    if (y == null) return true;
    if (!this.toTarget(y)) return false;
    this.held = this.targetAnchor;
    this.target = null;
    this.targetAnchor = null;
    return true;
  }

  /**
   * 戻し終えたあと（コマごと。あとから届く中身と書体が落ち着くまで）：合わせた目印が、同じ高さに見えるように合わせ直す。
   * 読み込み直したときは、上の中身と書体が、戻し終えたあとに何回かに分けて届き、上の高さが変わる。ブラウザーが自分で直すのは 1px 単位で
   * （届くたびに、読んでいた所が 1px ずつずれる）、直さないブラウザーもある。
   * 目印の場所は変わらないのに、ページの位置だけが変わったら、読む人（スクロールバーなど）か、ほかの仕組みが動かした：取り合わずにやめる。
   * 続けてよければ true
   */
  hold(): boolean {
    if (!this.held || !this.current || this.target != null) return false;
    this.holding = true;
    const y = Math.max(0, this.env.scrollY());
    let to: number | null = null;
    try {
      to = this.env.toAnchor?.(this.held, y) ?? null;
    } catch {
      to = null;
    }
    // 目印の要素が、いまは無い（中身が入れかわっている途中）：次のコマでもう一度
    if (to == null || !Number.isFinite(to)) return true;
    const at = Math.min(Math.max(0, to), Math.max(0, this.env.maxScroll()));
    const same = this.holdAt != null && Math.abs(at - this.holdAt) < 1;
    if (same && Math.abs(at - y) >= 1) {
      this.letGo();
      return false;
    }
    this.holdAt = at;
    if (Math.abs(at - y) >= 0.5) {
      this.env.scrollTo(at);
      this.remember(this.current, at, this.held);
    }
    return true;
  }

  /** 保つのをやめる（落ち着いた・読む人が操作した） */
  letGo(): void {
    this.holding = false;
    this.holdAt = null;
  }

  /** 戻すのをやめる（読む人が自分で動かした、時間切れ）。いまの位置を覚える */
  stop(): void {
    this.target = null;
    this.targetAnchor = null;
    this.record();
  }

  /** 戻すのをやめる（別のアドレスへ移るとき）。もう別の画面を描いているので、位置は覚えない */
  cancel(): void {
    this.target = null;
    this.targetAnchor = null;
  }
}

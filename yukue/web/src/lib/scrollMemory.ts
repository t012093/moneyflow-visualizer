/**
 * 「戻る」「進む」で来た画面を、離れたときのスクロール位置で見せる。
 *
 * 履歴の項目（history.state）に、項目ごとの名前（ykPos）を書いておき、名前ごとに最後の位置を覚える（このタブの中だけ。保存はしない）。
 *   ・リンクや入力で新しく来た項目は、state が空なので新しい名前が付き、覚えた位置はない → いちばん上から見せる
 *   ・「戻る」「進む」で来た項目は、前に付けた名前が残っている → 覚えた位置へ戻す
 * ページが短くて届かないとき（データを読み込んでいる間など）は、届くまで少しのあいだ試し続ける。
 * 事業と支出先の一覧は、出していた件数と位置を同じ state の別の値（pjList）に書いて自分で戻す。
 * どちらも、離れたときのスクロール位置に戻すので、同じ所に落ち着く（state のほかの値は消さない）。
 */

export const ENTRY_KEY = 'ykPos';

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

/** ブラウザーとのやりとり（テストでは差し替える） */
export interface ScrollEnv {
  readState(): unknown;
  writeState(state: Record<string, unknown>): void;
  scrollY(): number;
  /** いちばん下までスクロールしたときの位置 */
  maxScroll(): number;
  scrollTo(y: number): void;
  newKey(): string;
}

export class ScrollMemory {
  private readonly ys = new Map<string, number>();
  private current: string | null = null;
  /** 戻している途中の位置 */
  private target: number | null = null;
  /** いちばん新しい画面の切り替えで、覚えた位置へ戻したか（そのときは、画面の「見せたい所へ動かす」をしない） */
  restored = false;

  constructor(private readonly env: ScrollEnv) {}

  /** いまの履歴の項目の名前。なければ付ける（書けない環境では null） */
  private key(): string | null {
    try {
      const k = entryKeyOf(this.env.readState());
      if (k) return k;
      const key = this.env.newKey();
      this.env.writeState(withEntryKey(this.env.readState(), key));
      return key;
    } catch {
      return null;
    }
  }

  get restoring(): boolean {
    return this.target != null;
  }

  /** スクロールしたとき。戻している途中は覚えない */
  record(): void {
    if (this.current && this.target == null) this.ys.set(this.current, Math.max(0, this.env.scrollY()));
  }

  /**
   * アドレスが変わったあと（画面を描いた直後）に呼ぶ。
   * pageChanged（別のページになった）なら、覚えた位置があればそこへ、なければいちばん上へ。
   * 同じページの中で条件だけが変わったときは、動かさない（覚える先の項目だけを切り替える）。
   */
  arrive(pageChanged: boolean): void {
    this.current = this.key();
    this.restored = false;
    if (!pageChanged) return;
    const y = this.current ? (this.ys.get(this.current) ?? 0) : 0;
    this.restored = y > 0;
    this.target = null;
    if (y <= 0) {
      this.env.scrollTo(0);
      return;
    }
    this.target = y;
    this.step();
  }

  /** 戻している途中：届くところまで動かす。届いたら（または戻していなければ）true */
  step(): boolean {
    const y = this.target;
    if (y == null) return true;
    const max = Math.max(0, this.env.maxScroll());
    this.env.scrollTo(Math.min(y, max));
    if (max + 1 < y) return false;
    this.target = null;
    return true;
  }

  /** 戻すのをやめる（読む人が自分で動かした、時間切れ）。いまの位置を覚える */
  stop(): void {
    this.target = null;
    this.record();
  }

  /** 戻すのをやめる（別のアドレスへ移るとき）。もう別の画面を描いているので、位置は覚えない */
  cancel(): void {
    this.target = null;
  }
}

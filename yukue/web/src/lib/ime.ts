/**
 * 日本語入力（入力方法・IME）で打つ欄の決まり。
 *   ・キーが入力方法のものか（isImeKey・imeWatch）：変換を確定する Enter を、送信と取りちがえない（「AIに聞く」の入力欄）
 *   ・数の欄の字を、数として読む（readCount）：全角の数字は半角に。はじめの数字のまとまりだけを数にし、読まなかった字は捨てずに返す（マイページの従業員の数・創業からの年数）
 */

/** keydown のうち、決めるのに見るところ（KeyboardEvent がそのまま渡せる） */
export interface KeyLike {
  key: string;
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * この keydown が、入力方法のものか。次のどれかなら、入力方法のもの（送信や改行に使わない）：
 *   ・isComposing が true：変換中に押したキー（Chrome・Firefox は、確定の Enter が compositionend の前に、これで届く）
 *   ・keyCode が 229：入力方法が受け取ったキー（Safari は、確定の Enter が compositionend のあとに、isComposing が false で、これで届く）
 *   ・compositionend の直後（同じタスクの中）に届いた Enter（justEnded）：keyCode が 229 でない届き方への備え
 */
export function isImeKey(e: KeyLike, justEnded = false): boolean {
  if (e.isComposing) return true;
  if (e.keyCode === 229) return true;
  return justEnded && e.key === 'Enter';
}

/** 欄ひとつぶんの見張り。compositionend で end を呼び、keydown を owns でたずねる */
export interface ImeWatch {
  /** compositionend のとき */
  end(): void;
  /** この keydown が入力方法のものか（isImeKey に、compositionend の直後かを添えてたずねる） */
  owns(e: KeyLike): boolean;
}

/**
 * compositionend の直後かを覚える見張り。直後とするのは、compositionend と同じタスクのあいだだけ
 * （次のタスクで忘れる。later は、次のタスクで関数を呼ぶもの。ふだんは setTimeout の 0 ミリ秒。テストでは手で呼べるものを渡す）
 */
export function imeWatch(later: (f: () => void) => void = f => void setTimeout(f, 0)): ImeWatch {
  let ended = false;
  return {
    end() {
      ended = true;
      later(() => {
        ended = false;
      });
    },
    owns: e => isImeKey(e, ended)
  };
}

/** 全角の数字（０〜９）を半角にする */
export const halfDigits = (s: string): string => s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/** 数の欄の字をそろえる：全角の数字は半角に、空白とけた区切りのカンマは除く */
export const plainCount = (s: string): string =>
  halfDigits(s)
    .replace(/[\s　]+/g, '')
    .replace(/(?<=[0-9])[,，](?=[0-9])/g, '');

/** 数の欄の字を読んだ結果 */
export interface CountRead {
  /** 数として残す字（半角の数字だけ。はじめの数字のまとまりを、max けたまで。何も読めなければ ''。マイナスの数なら ''） */
  digits: string;
  /** 数として読めなかった字（空白と、数字のあいだのけた区切りのカンマは数えない。「12人」の「人」、「十二」）。stop があるときは、stop より前の字だけ */
  dropped: string;
  /** max けたを超えた数字があって、切ったか */
  cut: boolean;
  /** はじめの数字のまとまりのあとに、まだ数字があって、そこで読むのをやめた字（「1.5」の「.」、「1e3」の「e」）。無ければ '' */
  stop: string;
  /** はじめの数字の前に、マイナスの記号があったか（「-3」。数の欄は 0 以上なので、何も保存しない） */
  minus: boolean;
}

/** マイナスの記号（半角・全角・数学の記号・ハイフンのなかま。かなの「ー」は、カタカナのあとでなければ伸ばす音ではなくマイナスとみる） */
const MINUS_END = /(?:^|[^ァ-ヺ])[-－−‐‑‒–—―ー]$/;
/** 小数点（半角・全角） */
export const POINT = /^[.．]$/;

/**
 * 数の欄の字を、数として読む。全角の数字は半角にし、空白は気にしない。数字でない字は dropped に集める（黙って落とさないため）。
 *   ・数にするのは、はじめの数字のまとまりだけ（「1.5」は 1。「1e3」は 1。前は数字を全部つないで 15・13 にしていた）。
 *     そのあとに、まだ数字があれば、読むのをやめた字を stop で返す
 *   ・数字のあいだのカンマ（「1,200」）は、けたの区切りとして黙って飛ばす
 *   ・はじめの数字の前がマイナスの記号（「-3」）なら、数にしない（minus。前は 3 にしていた）
 *   ・数字は max けたまで（それより長ければ cut）
 */
export function readCount(text: string, max = 6): CountRead {
  const s = plainCount(text);
  const m = /[0-9]+/.exec(s);
  if (!m) return { digits: '', dropped: s, cut: false, stop: '', minus: false };
  const head = s.slice(0, m.index);
  const tail = s.slice(m.index + m[0].length);
  const more = /[0-9]/.exec(tail);
  const stop = more ? tail.slice(0, 1) : '';
  // 読むのをやめたときは、やめた字から先は言わない（「から先は読みませんでした」で言う）。やめていなければ、あとの字もみな言う
  const dropped = head + (more ? '' : tail);
  if (MINUS_END.test(head)) return { digits: '', dropped: head.slice(0, -1), cut: false, stop: '', minus: true };
  return { digits: m[0].slice(0, max), dropped, cut: m[0].length > max, stop, minus: false };
}

/** 待つのが長くなったときの一言（灰色の箱や「読み込んでいます」だけでは、止まったのか待っているのか分からないので）。 */
import { useLongWait } from '../data/lazy.ts';

/** 大きいデータを待っているときの文 */
export function bigDataWait(what: string): string {
  return `まだ読み込んでいます。${what}は大きいので、通信が遅いと時間がかかります。`;
}

/** 起動のときのデータを待っているときの文 */
export const BOOT_WAIT = 'まだ読み込んでいます。通信が遅いと時間がかかります。このまま、もう少しお待ちください。';

/** 表示されてから LONG_WAIT_MS（data/lazy.ts）たっても待っていたら、文を1行出す */
export function LongWaitNote({ text }: { text: string }) {
  const long = useLongWait(true);
  return long ? <p className="wait-note">{text}</p> : null;
}

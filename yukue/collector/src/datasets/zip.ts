/**
 * ZIP の目次（中央ディレクトリ）から、CSV の更新日時を読む。
 * fflate は日時を教えてくれないので、目次を自分で読む。
 */

const u16 = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);
const u32 = (b: Uint8Array, at: number): number => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)) + b[at + 3] * 0x1000000;

/** 目次の終わりの印（PK 05 06）を、うしろから探す。見つからなければ -1 */
function endOfDirectory(b: Uint8Array): number {
  // 終わりの印のあとには、最大 65535 バイトのコメントが付きうる
  for (let at = b.length - 22; at >= 0 && at >= b.length - 22 - 0xffff; at--) {
    if (b[at] === 0x50 && b[at + 1] === 0x4b && b[at + 2] === 0x05 && b[at + 3] === 0x06) return at;
  }
  return -1;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * ZIP の中の CSV ごとの更新日時を「YYYY-MM-DDTHH:MM:SS」（日本時間）で返す。読めないものは入れない。
 * 拡張の日時（0x5455。UTC の秒）があればそれを日本時間に直して使う。
 * なければ、ZIP の基本の日時を使う。こちらには時刻帯の記録がないので、書かれた日時をそのまま日本時間として扱う。
 */
export function zipCsvTimes(zip: Uint8Array): string[] {
  const end = endOfDirectory(zip);
  if (end < 0) return [];
  const entries = u16(zip, end + 10);
  let at = u32(zip, end + 16);
  const times: string[] = [];
  for (let i = 0; i < entries; i++) {
    if (at + 46 > zip.length || u32(zip, at) !== 0x02014b50) break;
    const time = u16(zip, at + 12);
    const date = u16(zip, at + 14);
    const nameLen = u16(zip, at + 28);
    const extraLen = u16(zip, at + 30);
    const commentLen = u16(zip, at + 32);
    const name = zip.subarray(at + 46, at + 46 + nameLen);
    // 名前は Shift_JIS のこともあるので、拡張子（ASCII）だけを見る
    const ext = String.fromCharCode(...name.subarray(Math.max(0, name.length - 4))).toLowerCase();
    if (ext === '.csv') {
      let found: string | null = null;
      const extra = zip.subarray(at + 46 + nameLen, at + 46 + nameLen + extraLen);
      for (let p = 0; p + 4 <= extra.length;) {
        const id = u16(extra, p);
        const size = u16(extra, p + 2);
        if (id === 0x5455 && size >= 5 && extra[p + 4] & 1) {
          // 日本時間は UTC の9時間先（夏時間はない）
          found = new Date((u32(extra, p + 5) + 9 * 3600) * 1000).toISOString().slice(0, 19);
          break;
        }
        p += 4 + size;
      }
      if (!found) {
        const y = (date >> 9) + 1980;
        const mo = (date >> 5) & 15;
        const d = date & 31;
        if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) found = `${y}-${pad(mo)}-${pad(d)}T${pad(time >> 11)}:${pad((time >> 5) & 63)}:${pad((time & 31) * 2)}`;
      }
      if (found) times.push(found);
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  return times;
}

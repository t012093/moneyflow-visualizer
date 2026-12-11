import { unzipSync } from 'fflate';

/**
 * CSV の読み取り（RFC 4180）。
 * 行政事業レビューのCSVは、1つの欄の中に改行やカンマが入る（引用符で囲んである）ので、行ごとに切るだけでは読めない。
 *
 * 結果は、最初に Python で書いた版が使った csv.reader（既定の設定）と同じになるようにしている：
 * - 引用符の中の改行は、そのまま残す（\r\n も \r\n のまま）
 * - 引用符を閉じたあとに続く文字や、囲まれていない欄の途中の引用符は、そのまま文字として読む
 * ちがうのは次の2点。空の行は飛ばす。引用符が閉じないまま終わったファイルは、途中で切れたものとして読まない。
 */

const QUOTE = 34;
const COMMA = 44;
const LF = 10;
const CR = 13;

/** CSV の文字列を、行（欄の配列）の並びにする。先頭の BOM は読み飛ばす。 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  const n = text.length;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (;;) {
    // 行の区切り（\n・\r\n・\r）と空の行を、まとめて読み飛ばす
    while (i < n && (text.charCodeAt(i) === LF || text.charCodeAt(i) === CR)) i++;
    if (i >= n) break;
    const row: string[] = [];
    for (;;) {
      let field = '';
      if (text.charCodeAt(i) === QUOTE) {
        i++;
        for (;;) {
          const close = text.indexOf('"', i);
          if (close < 0) throw new Error(`CSV の引用符が閉じないまま終わっています（${rows.length + 1}行目）。ファイルが途中で切れている可能性があります。`);
          field += text.slice(i, close);
          i = close + 1;
          if (text.charCodeAt(i) !== QUOTE) break;
          // 引用符を2つ重ねたものは、引用符1つ
          field += '"';
          i++;
        }
      }
      // 囲まれていない欄（または、引用符を閉じたあとの残り）を、次の区切りまで読む
      const from = i;
      while (i < n) {
        const c = text.charCodeAt(i);
        if (c === COMMA || c === LF || c === CR) break;
        i++;
      }
      if (i > from) field += text.slice(from, i);
      row.push(field);
      if (i < n && text.charCodeAt(i) === COMMA) { i++; continue; }
      break;
    }
    rows.push(row);
  }
  return rows;
}

/** 1行目を見出しとして読んだ表 */
export interface CsvTable {
  header: string[];
  rows: string[][];
}

export function parseCsvTable(text: string): CsvTable {
  const [header = [], ...rows] = parseCsv(text);
  return { header, rows };
}

/**
 * ZIP の中の CSV 1つの、ほどいたあとの大きさの上限（バイト）。
 * 2026年度のいちばん大きいもの（5-1 支出先_支出情報）は約53メガバイト。
 * ほどくときの置き場は、ZIP に書かれた大きさの分だけ取り、それより多くは書かない（fflate の unzipSync）。
 * そのため、書かれた大きさをここで断れば、小さな ZIP が何ギガバイトにもほどける作りでも、メモリーを使い切らない。
 */
export const CSV_MAX_BYTES = 256 * 1024 * 1024;

/**
 * ZIP に入った1つの CSV（UTF-8）を読む。label はエラーの文に入れる名前。
 * ZIP の中のファイル名は Shift_JIS のことがあり、正しく読めるとは限らないので、拡張子だけを見る。
 * 文字コードが UTF-8 として正しくないときは、こわれたファイルとして止める。
 */
export function csvFromZip(zip: Uint8Array, label: string, maxBytes = CSV_MAX_BYTES): CsvTable {
  let files: Record<string, Uint8Array>;
  let tooLarge = 0;
  try {
    files = unzipSync(zip, {
      filter: f => {
        if (!/\.csv$/i.test(f.name)) return false;
        if (f.originalSize > maxBytes) tooLarge = f.originalSize;
        return f.originalSize <= maxBytes;
      }
    });
  } catch (e) {
    throw new Error(`${label} の ZIP を開けません（${e instanceof Error ? e.message : String(e)}）。`);
  }
  if (tooLarge) throw new Error(`${label} の CSV は、ほどくと ${tooLarge} バイトになり、上限（${maxBytes} バイト）を超えます。`);
  const csvs = Object.values(files);
  if (csvs.length !== 1) throw new Error(`${label} の ZIP には CSV が1つだけ入っているはずですが、${csvs.length}個ありました。`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(csvs[0]);
  } catch {
    throw new Error(`${label} の CSV が UTF-8 として読めません。`);
  }
  return parseCsvTable(text);
}

/**
 * 見出しの名前から、列の位置を引く。足りない列があれば、どの列がないかを添えて止める
 * （元のファイルの作りが変わったときに、まちがった数字を作らないため）。
 * 同じ名前の列が2つあるときは、うしろの列を使う。
 */
export function columns<K extends string>(table: CsvTable, label: string, names: readonly K[]): Record<K, number> {
  const at = new Map(table.header.map((name, i) => [name, i] as const));
  const missing = names.filter(name => !at.has(name));
  if (missing.length) throw new Error(`${label} に、必要な列がありません: ${missing.join('、')}`);
  return Object.fromEntries(names.map(name => [name, at.get(name)!])) as Record<K, number>;
}

/**
 * Jグランツの補助金のファイル（programs/jgrants.json）の状態と、読み直し。
 * このファイルは必須ではないので、起動のときに読めなくても画面は出る（data/load.ts）。
 * 「制度をさがす」は、まだ集めていない・読めなかった・集めたが受付中のものがない・1件もない、を分けて伝える。
 */
import { cleanJGrants, DATA_FILES } from '../data/load.ts';
import type { JGrantsFile } from '../types.ts';

/** 起動のときに読めなかった理由（data/load.ts の missing）から、まだ置かれていない（404 など）のかを見分ける */
export const isAbsentReason = (reason: string): boolean => /404|見つかりませんでした/.test(reason);

export type JGrantsState =
  | { kind: 'missing'; absent: boolean; reason: string }
  | { kind: 'empty'; file: JGrantsFile }
  | { kind: 'none-open'; file: JGrantsFile; total: number }
  | { kind: 'ok'; file: JGrantsFile };

/** いまの状態。missing はファイルが読めなかったとき、empty は1件もないとき、none-open は受付中のものがないとき */
export function jgrantsState(file: JGrantsFile, missing: { path: string; reason: string } | undefined, openCount: number): JGrantsState {
  if (missing) return { kind: 'missing', absent: isAbsentReason(missing.reason), reason: missing.reason };
  if (!file.items.length) return { kind: 'empty', file };
  if (!openCount) return { kind: 'none-open', file, total: file.items.length };
  return { kind: 'ok', file };
}

/** もう一度読む（「もう一度読み込む」）。読めなければ、理由を文にして投げる（data/load.ts と同じ言い方） */
export async function fetchJGrants(fetcher: typeof fetch = fetch): Promise<JGrantsFile> {
  let res: Response;
  try {
    res = await fetcher(`${import.meta.env.BASE_URL}data/${DATA_FILES.jgrants}`, { cache: 'no-cache' });
  } catch {
    throw new Error('サーバーにつながりませんでした');
  }
  if (res.status === 404) throw new Error(`サーバーの応答が ${res.status} でした`);
  if (!res.ok) throw new Error(`サーバーの応答が ${res.status} でした`);
  if ((res.headers.get('content-type') ?? '').includes('text/html')) throw new Error('ファイルが見つかりませんでした');
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new Error('JSON として読めませんでした');
  }
  const file = cleanJGrants(json);
  if (!file) throw new Error('中身の形が、想定とちがいます');
  return file;
}

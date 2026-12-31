/**
 * ウォッチの待ち受けの、画面のことば：下書きの札と一言、合うものの数の言い方。どれも純粋な関数。
 * 条件の読み方と合わせ方は lib/watch.ts、画面は components/watch/（Draft.tsx・StandRow.tsx）
 */
import { isThemeId } from '../content.ts';
import type { ThemeId } from '../types.ts';
import { COND_FIELDS, COND_LABELS, noAudNote, wordLines, wordSets, type CondField, type Condition } from './watch.ts';

/** 受付中の補助金（待ち受けに合うものの一部）が、待っている・読めなかったとき、その一言（数はまだ言い切れない） */
export const GRANTS_UNSURE = { waiting: '受付中の補助金は、読み込んでいます…', failed: '受付中の補助金は、読み込めませんでした' } as const;

/**
 * 下書きの条件に、いまのデータで合うものの数の一言。受付中の補助金を待っている・読めなかったときは、「ありません」と言い切らない。
 * 対象を条件にしていて、だれ向けかがデータに書かれていないもの（noAud）が合うものにあれば、その数も言う
 */
export function draftCapText(hits: number, withoutArea: number, grants: 'waiting' | 'failed' | null, noAud = 0): string {
  const aud = noAudNote(noAud, hits, false) ?? '';
  if (!grants) {
    if (hits) return `いまのデータで、この条件に合うものは${hits}件です。${aud}`;
    return withoutArea
      ? `いまのデータには、この条件に合うものはありません（地域の条件を外すと、${withoutArea}件あります）。出てきたら、ウォッチとホームに出します。`
      : 'いまのデータには、この条件に合うものはありません。出てきたら、ウォッチとホームに出します。';
  }
  const late = grants === 'waiting' ? '受付中の補助金は、読み込んでいるところなので、まだ数えていません。' : '受付中の補助金は、読み込めなかったので、数えていません。';
  if (hits) return `読み込めたデータで、この条件に合うものは${hits}件です。${aud}${late}`;
  return withoutArea
    ? `読み込めたデータには、この条件に合うものはありません（地域の条件を外すと、${withoutArea}件あります）。${late}`
    : `読み込めたデータには、この条件に合うものはありません。${late}`;
}

/**
 * 下書きのことばが題にある、もう記録のある案件のこと（lib/watch.ts の mattersFor。rows は、まだウォッチしていないもの、kept は、もうウォッチしているものの数）。
 * 待ち受けでは、案件が次の段階へ進んだことは分からないので、案件のウォッチをすすめる
 */
export function draftMatterText(words: readonly string[], rows: number, kept: number): string {
  const q = words.map(w => `「${w}」`).join('');
  if (!rows) return `題に${q}がある案件は、もうウォッチしています。次の段階に進んだときに、ウォッチとホームに出します。`;
  return `題に${q}がある案件が、いまのデータに${rows + kept}件あります。可決や決定を待つなら、案件をウォッチしてください。次の段階に進んだときに、ウォッチとホームに出します。`;
}

export function condValue(k: CondField, v: string, themeName: (t: ThemeId) => string): string {
  return k === 'theme' && isThemeId(v) ? themeName(v) : v;
}

/** ことば i が、ひとつ前のことばと同じ組（どれか1つ）か */
export function orWithPrev(c: Condition, i: number): boolean {
  if (i === 0) return false;
  const sets = wordSets(c);
  const prev = c.words[i - 1];
  const cur = c.words[i];
  return sets.some(g => g.includes(prev!) && g.includes(cur!));
}

/**
 * 下書きの札の、読み上げる名前（押すと、その条件を外す）。value は札に見せる値。
 * ことばは、ほかのことばとのつながりも言う：同じ組のことば（「か」：どれか1つ）と、別の組のことば（どれも題にあるものだけ）。
 * 見た目の「か」と「ことば」の札の分け方を、読み上げでも分かるように
 */
export function chipName(c: Pick<Condition, 'words' | 'group'>, k: CondField, i: number, value: string): string {
  if (k !== 'words') return `${COND_LABELS[k]}「${value}」を外す`;
  const sets = wordSets(c);
  const at = sets.findIndex(g => g.includes(c.words[i] ?? ''));
  const own = sets[at] ?? [value];
  const quote = (g: readonly string[]): string => g.map(w => `「${w}」`).join('か');
  const head = own.length > 1 ? `ことば${quote(own)}のうち、「${value}」` : `ことば「${value}」`;
  const others = sets.filter((_, j) => j !== at);
  return `${head}${others.length ? `（題に${others.map(quote).join('と')}もあるものだけ）` : ''}を外す`;
}

/** ことばの組が2つ以上あるときの一言（チャットの「どれも題にあるものだけ」と同じ）。組の中を「か」でつないでいれば、それも言う */
export function wordRelNote(c: Pick<Condition, 'words' | 'group'>): string | null {
  const sets = wordSets(c);
  if (sets.length < 2) return null;
  return `ことばは、どれも題にあるものだけ${sets.some(g => g.length > 1) ? '（「か」でつないだものは、どれか1つ）' : ''}`;
}

/** 合わないわけになっていることばの組を外すボタンの名前（何を外すか） */
export const wordMissDropName = (words: readonly string[]): string => `ことば${words.map(w => `「${w}」`).join('と')}を外す`;

/** ことばをどれも外すボタンの名前 */
export const wordMissDropAllName = (words: readonly string[]): string => `ことば${words.map(w => `「${w}」`).join('と')}を、どれも外す`;

/**
 * 待ち受けの条件を、行の1行に：[種類の名前, 値] の並び（「種類 補助金・助成金」「ことば GX」「対象 事業者（マイページから）」）。
 * ことばは組ごとに1つ（どれも題に要る）。組の中は「か」でつなぐ（どれか1つ）
 */
export function condParts(c: Condition, themeName: (t: ThemeId) => string): (readonly [string, string])[] {
  return COND_FIELDS.filter(k => c[k].length).flatMap(k =>
    (k === 'words' ? wordLines(c) : [c[k].map(v => condValue(k, v, themeName)).join('・')]).map(line => [COND_LABELS[k], line] as const)
  );
}

/**
 * マイページの「ファイルに保存」「ファイルから読み込む」。
 * 設定・ウォッチ・申請の準備の記録は、この端末（ブラウザー）にだけある。ほかの端末へ移すときや、控えを取るときに使う。
 * 読み込むときは、起動のときと同じ読み直し（cleanProfile・cleanAppRecords・cleanWatch）を通し、読み直しで1つでも
 * 値が落ちたり変わったりするファイルは、何も変えずに断る（どこが読めないかを1行で伝える）。ゆくえで保存したファイルは、そのまま通る。
 * 「設定の要約をAIに送る」は、ファイルに入れず、ファイルから読まない。読み込むと、いつもオフ（オンにするのは、その端末で本人が切りかえたときだけ。
 * 前に別の端末で作ったファイルや、人からもらったファイルで、知らないうちにオンにならないように）。前の版のファイルが持つ値は、受け取って読まない。
 */
import { PREFS, SITE_NAME } from '../content.ts';
import { cleanAppRecords, type AppRecords } from './apply.ts';
import { isUsableIso, parseYmd } from './dates.ts';
import { cleanProfile, type Profile } from './profile.ts';
import { cleanWatch, hasWatches, type WatchState } from './watch.ts';

/** ファイルの印。ほかのファイルとまちがえないため */
export const BACKUP_APP = 'yukue';
export const BACKUP_KIND = 'settings';
export const BACKUP_VERSION = 1;
/** 読み込むファイルの大きさの上限（バイト）。ふつうは数キロバイト */
export const BACKUP_MAX_BYTES = 1_000_000;

export interface BackupData {
  profile: Profile;
  apps: AppRecords;
  watch: WatchState;
}

/** ファイルに入れる設定（「設定の要約をAIに送る」は入れない） */
export type FileProfile = Omit<Profile, 'sendToAi'>;

export interface BackupFile extends Omit<BackupData, 'profile'> {
  app: typeof BACKUP_APP;
  kind: typeof BACKUP_KIND;
  version: number;
  savedAt: string;
  profile: FileProfile;
}

/** ファイルに入れる形の設定（AIに送るかどうかを除く） */
export function fileProfile(pf: Profile): FileProfile {
  const { sendToAi: _ai, ...rest } = pf;
  return rest;
}

export const makeBackup = (d: BackupData, now: Date): BackupFile => ({
  app: BACKUP_APP,
  kind: BACKUP_KIND,
  version: BACKUP_VERSION,
  savedAt: now.toISOString(),
  profile: fileProfile(d.profile),
  apps: d.apps,
  watch: d.watch
});

/** 保存するファイルの名前（「yukue-settings-2026-12-03.json」）。日付は日本時間 */
export const backupFileName = (today: string): string => `yukue-settings-${today}.json`;

export type ReadBackup = { ok: true; data: BackupData; savedAt: string } | { ok: false; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const refuse = (message: string): ReadBackup => ({ ok: false, message });
const KEEP = '何も変えていません。';
/** このサイトで保存した設定のファイルではないとき（読めない文字・ほかのファイル） */
const NOT_BACKUP = `${SITE_NAME}で保存した設定のファイルではありません。${KEEP}${SITE_NAME}の「ファイルに保存」で作ったファイルをえらんでください。`;

/** ウォッチの並びの上限（cleanWatch が残す数）。これより長いファイルは、読み直す前に断る */
export const WATCH_CAPS = { matters: 200, conds: 50, deadlines: 200, follow: 20 } as const;

/** 形を見くらべるための文字列（キーの順を問わない） */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (isObj(v)) {
    return `{${Object.keys(v)
      .filter(k => v[k] !== undefined)
      .sort()
      .map(k => `${JSON.stringify(k)}:${canon(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

export interface ReadOptions {
  /** 申請の準備ができる制度のID。渡したときは、ほかのIDの記録があるファイルを断る */
  applyIds?: ReadonlySet<string>;
}

/** 読み直しで落ちたり変わったりするところを探す。なければ null */
function checkProfile(v: unknown): string | null {
  if (!isObj(v)) return 'ファイルの「設定」を読み取れませんでした。';
  if (typeof v.pref === 'string' && v.pref !== '' && !PREFS.includes(v.pref)) return 'ファイルの「都道府県」が、47都道府県のどれでもありません。';
  for (const [k, name] of [
    ['staff', '従業員の数'],
    ['years', '創業からの年数']
  ] as const) {
    if (typeof v[k] === 'string' && v[k] !== '' && !/^\d{1,6}$/.test(v[k])) return `ファイルの「${name}」が、数字ではありません。`;
  }
  // 前の版のファイルは「useInAi」（はじめからオン）を持ち、少し前の版は「sendToAi」を持つ。どちらも受け取るが、値は読まない（readBackup でオフにする）。
  // オン・オフでない値（「sendToAi」が文字など）は、こわれたファイルとして断る
  const { useInAi: _old, ...cur } = v;
  if (canon(cleanProfile(v)) !== canon({ sendToAi: false, ...cur })) return 'ファイルの「設定」に、このサイトで読めない値があります。';
  return null;
}

function checkApps(v: unknown, ids: ReadonlySet<string> | undefined): string | null {
  if (!isObj(v)) return 'ファイルの「申請の準備の記録」を読み取れませんでした。';
  const keys = Object.keys(v);
  if (ids && keys.length > ids.size) return 'ファイルの「申請の準備の記録」が多すぎます。';
  const unknown = ids ? keys.find(k => !ids.has(k)) : undefined;
  if (unknown !== undefined) return `ファイルの「申請の準備の記録」に、このサイトで準備できない制度（${unknown.slice(0, 40)}）があります。`;
  if (canon(cleanAppRecords(v)) !== canon(v)) return 'ファイルの「申請の準備の記録」に、このサイトで読めない値があります。';
  return null;
}

function checkWatch(v: unknown, now: Date): string | null {
  if (!isObj(v)) return 'ファイルの「ウォッチ」を読み取れませんでした。';
  for (const [k, name] of [
    ['matters', '追っている案件'],
    ['conds', '待ち受けの条件'],
    ['deadlines', '締切'],
    ['follow', '追っている分野']
  ] as const) {
    if (!Array.isArray(v[k])) return `ファイルの「ウォッチ」の「${name}」を読み取れませんでした。`;
    // 読み直しは、上限より後ろを捨てる。とても長いファイルは、読み直す前に断る
    if ((v[k] as unknown[]).length > WATCH_CAPS[k]) return `ファイルの「ウォッチ」の「${name}」が多すぎます（${WATCH_CAPS[k]}件まで）。`;
  }
  // 日付は、読めても、画面の日付の関数が扱えないもの（とても遠い年など）は断る。読み込むと、画面が出なくなることがある
  if (typeof v.seen !== 'string' || !isUsableIso(v.seen)) return 'ファイルの「ウォッチ」の、確認した日時が読めませんでした。';
  if (canon(cleanWatch(v, now)) !== canon(v)) return 'ファイルの「ウォッチ」に、このサイトで読めない値があります。';
  if ((v.deadlines as unknown[]).some(d => isObj(d) && typeof d.date === 'string' && !parseYmd(d.date))) return 'ファイルの「ウォッチ」の「締切」に、読めない日付があります。';
  return null;
}

/**
 * ファイルの中身（文字）を読む。ゆくえで保存したファイルでなければ、理由を1行で返す（見に来た人のことばで。ファイルの形式や版の名前は言わない）。
 * 読み直しで値が1つでも落ちたり変わったりするファイル（手で書きかえた・こわれた・ほかの版）は、何も変えずに断る
 */
export function readBackup(text: string, now: Date, opts: ReadOptions = {}): ReadBackup {
  if (text.length > BACKUP_MAX_BYTES) return refuse(`ファイルが大きすぎます。${SITE_NAME}で保存したファイルをえらんでください。`);
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return refuse(NOT_BACKUP);
  }
  // 文字として読めない・ゆくえの印が無い・版の数が無いファイルは、どれも「ゆくえで保存した設定のファイルではない」
  if (!isObj(raw) || raw.app !== BACKUP_APP || raw.kind !== BACKUP_KIND) return refuse(NOT_BACKUP);
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) return refuse(NOT_BACKUP);
  if (raw.version > BACKUP_VERSION) return refuse('このサイトより新しい版で保存したファイルです。何も変えていません。');
  const why = checkProfile(raw.profile) ?? checkApps(raw.apps, opts.applyIds) ?? checkWatch(raw.watch, now);
  if (why) return refuse(`${why}${KEEP}`);
  // 保存した日時は、読み込む中身ではなく、見せるだけの印。読めない・扱えない日時なら、出さない
  const t = typeof raw.savedAt === 'string' && isUsableIso(raw.savedAt) ? Date.parse(raw.savedAt) : NaN;
  return {
    ok: true,
    savedAt: Number.isNaN(t) ? '' : new Date(t).toISOString(),
    // 「設定の要約をAIに送る」は、ファイルに何と書いてあっても、オフで読む
    data: { profile: { ...cleanProfile(raw.profile), sendToAi: false }, apps: cleanAppRecords(raw.apps), watch: cleanWatch(raw.watch, now) }
  };
}

/** 保存する場所（lib/storage.ts の storage と同じ形） */
export interface KeyStore {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

/**
 * 読んだ中身を、起動のときに読む場所（profile・apps・watch）へ書く。書けたか読み返して確かめる。
 * 書けなければ false（保存できないブラウザーの設定など）。画面は、このあと読み込み直して、起動のときと同じ道で読む
 */
export function writeBackup(d: BackupData, st: KeyStore): boolean {
  st.set('profile', d.profile);
  st.set('apps', d.apps);
  st.set('watch', d.watch);
  return JSON.stringify(st.get('profile')) === JSON.stringify(d.profile) && JSON.stringify(st.get('watch')) === JSON.stringify(d.watch) && JSON.stringify(st.get('apps')) === JSON.stringify(d.apps);
}

/**
 * 保存されていたウォッチの日付を、画面で扱える形にする（起動のとき・ほかのタブの知らせで読むとき。ファイルは直さずに断る：checkWatch）。
 * 画面の日付の関数が扱えない「確認した日時」（とても遠い年など）はいまにし、読めない日付の締切は捨てる。
 * そのままだと、画面が出なくなることがある。直すところがなければ、同じものを返す
 */
export function repairWatchDates(w: WatchState, now: Date): WatchState {
  const deadlines = w.deadlines.filter(d => parseYmd(d.date) != null);
  const seenOk = isUsableIso(w.seen);
  if (seenOk && deadlines.length === w.deadlines.length) return w;
  return { ...w, deadlines, seen: seenOk ? w.seen : now.toISOString() };
}

/**
 * 保存されている中身（文字のまま）を、ファイルに保存する形にする。こわれた部分は読み直しで捨て、日付は直す。
 * 画面が出せなくなったとき（components/ShellBoundary.tsx）に、消す前の控えを取るために使う。
 * 何も保存されていなければ null
 */
export function backupFromSaved(raw: Record<'profile' | 'apps' | 'watch', string | null>, now: Date): BackupData | null {
  if (raw.profile == null && raw.apps == null && raw.watch == null) return null;
  const parse = (text: string | null): unknown => {
    try {
      return text == null ? null : (JSON.parse(text) as unknown);
    } catch {
      return null;
    }
  };
  return { profile: cleanProfile(parse(raw.profile)), apps: cleanAppRecords(parse(raw.apps)), watch: repairWatchDates(cleanWatch(parse(raw.watch), now), now) };
}

/** 中身をひとことで（読み込む前に見せる）：「設定：事業者 ・ ウォッチ 3件 ・ 申請の準備 1件」 */
export function backupSummary(d: BackupData, kindName: (k: Exclude<Profile['kind'], ''>) => string): string {
  const w = d.watch;
  const n = w.matters.length + w.conds.length + w.deadlines.length;
  return [
    `設定：${d.profile.kind ? kindName(d.profile.kind) : 'なし'}`,
    `ウォッチ ${hasWatches(w) ? n : 0}件`,
    `申請の準備 ${Object.keys(d.apps).length}件`
  ].join(' ・ ');
}

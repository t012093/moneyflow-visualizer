/** 読み込んだデータから、画面のあちこちで使う索引と書式をまとめて作る。 */
import { calendarDone } from '../../../shared/calendar.ts';
import { laterRecords, matterRecordedAt, updateRecordedAt, type CollectedAt, type LaterRecords } from '../../../shared/recorded.ts';
import { makeFormatters, type Formatters } from '../lib/format.ts';
import { drillModel, rootModel, type FlowModel } from '../lib/flowModel.ts';
import { buildMatterIndex } from '../lib/matters.ts';
import { sameTimeUp, stampTimeUp } from '../lib/timeUp.ts';
import { sortUpdates, withoutNoise } from '../lib/updates.ts';
import { buildWatchIndex, type WatchIndex } from '../lib/watch.ts';
import type { BudgetFile, FlowSource, FlowUse, Matter, Program, UpdateItem } from '../types.ts';
import { fileStatus, type AppData } from './load.ts';

export interface Model {
  data: AppData;
  budget: BudgetFile;
  fy: BudgetFile['fy'];
  fmt: Formatters;
  useById: ReadonlyMap<string, FlowUse>;
  srcById: ReadonlyMap<string, FlowSource>;
  upById: ReadonlyMap<string, UpdateItem>;
  /** すべての動き。新しい順（同じ日は重要度の高い順） */
  updates: readonly UpdateItem[];
  /** 既定の一覧に出す動き（人事・入札・会見などを外したもの） */
  visibleUpdates: readonly UpdateItem[];
  /** 人が確かめた制度。きょうが締切で、その時刻を過ぎたものには印がある（lib/timeUp.ts） */
  programs: readonly Program[];
  themeName: (theme: string) => string;
  /** 全体の図 */
  root: FlowModel;
  /** 内訳の図。内訳のない使いみちなら null */
  drill: (id: string) => FlowModel | null;
  /**
   * 案件（ウォッチの単位）。matters.json の案件。ファイルを読めたのに案件が1つも無ければ、段階の付いた動きから組み立てたもの。
   * ファイルがまだ届いていない・読めなかった（置かれていないときも）ときは空（代わりを組み立てない。画面は fileStatus でそのことを言う）
   */
  matters: readonly Matter[];
  /** 案件のID（または動きのID）から案件を引く。一覧に無い動きは、その動きだけの小さな案件にする */
  matterOf: (id: string) => Matter | null;
  /** 動きのIDから、それが属する案件のIDを引く（無ければ動きのIDのまま） */
  matterIdOf: (updateId: string) => string;
  /** 同じ題の法案がほかにもある法案の、議案の番号（「第221回国会・衆議院1号」）。ほかに無ければ ''。題を出す行が、見分けられるように添える */
  twinNo: (id: string) => string;
  /** 案件の題。同じ題の法案がほかにもあれば、番号を添えて：「政治資金規正法の一部を改正する法律案（第221回国会・衆議院1号）」 */
  nameOf: (m: Pick<Matter, 'id' | 'title'>) => string;
  /**
   * 動き・案件の記録が、いつまでのものか（日時。shared/recorded.ts）：ふつうは動きを集めた日時。国会の法律・法案は、議案の記録を読んだ日時。
   * 人が公式の資料で確かめて書いた動きは、確かめた日。どれも、集めた日時より前にはならない
   */
  recordedAt: (x: UpdateItem | Matter) => string;
  /** 動きを集めた日よりあとの分として入っているもの（「法律・法案と、予算・税のおもな動き」）。無ければ null */
  later: LaterRecords | null;
  /** 待ち受けと締切のための索引 */
  watchIndex: WatchIndex;
  /** 人が書いた予定。案件の記録から、もう済んだと分かるもの（calendarDone）は入れない */
  calendar: AppData['calendar'];
}

/**
 * prev は、起動のあとに届いたファイルを入れて作り直すとき（App.tsx）の、前の model。予算と動きが同じなら、それから作った部品
 * （図・索引・書式・並べた動き）は前のものをそのまま使う（図や一覧を、同じ中身で描き直させない。強調などの画面の状態も残る）。
 * now（ミリ秒）は、締切の時刻を過ぎた制度に印を付けるための、いまの時刻。渡さなければ、締切はどれも日付だけで見る（テスト）
 */
export function buildModel(data: AppData, prev?: Model, now?: number): Model {
  const { budget } = data;
  const base = prev && prev.budget === budget ? prev : budgetParts(budget);
  const ups = prev && prev.data.updates === data.updates ? prev : updateParts(data.updates.items);
  const { updates, upById } = ups;
  const programs = now === undefined ? data.programs : programsAt(data.programs, now, prev);
  // 案件のファイルを待っている・読めなかったときは、動きから案件の一覧を組み立てない（届けば、作り直す：App.tsx）
  const matters = buildMatterIndex(data.matters.items, updates, upById, { derive: fileStatus(data, 'matters').state === 'ready' });
  const record = recordParts(data, updates, upById, matters.matterOf);
  return {
    ...base,
    data,
    budget,
    fy: budget.fy,
    updates,
    upById,
    visibleUpdates: ups.visibleUpdates,
    programs,
    matters: matters.matters,
    matterOf: matters.matterOf,
    matterIdOf: matters.matterIdOf,
    twinNo: matters.twinNo,
    nameOf: m => (matters.twinNo(m.id) ? `${m.title}（${matters.twinNo(m.id)}）` : m.title),
    ...record,
    watchIndex: buildWatchIndex({
      updates,
      updatesAt: data.updates.generatedAt,
      jgrants: data.jgrants.items,
      jgrantsAt: data.jgrants.generatedAt,
      laterAt: record.later?.at,
      programs
    }),
    calendar: data.calendar.filter(c => !calendarDone(c.title, matters.matters))
  };
}

/** 締切の時刻を過ぎたものに印を付けた制度。印の付いたものが前の model と同じなら、前のものをそのまま使う */
function programsAt(list: readonly Program[], now: number, prev?: Model): readonly Program[] {
  const next = stampTimeUp(list, now);
  return prev && prev.data.programs === list && sameTimeUp(prev.programs, next) ? prev.programs : next;
}

/** 予算だけから作る部品 */
function budgetParts(budget: BudgetFile): Pick<Model, 'fmt' | 'useById' | 'srcById' | 'themeName' | 'root' | 'drill'> {
  const themes: Record<string, { name: string; c: string } | undefined> = budget.themes;
  const fallback = themes.other;
  const themeName = (theme: string): string => themes[theme]?.name ?? fallback?.name ?? 'その他';
  const drills = new Map<string, FlowModel | null>();
  return {
    fmt: makeFormatters(budget.fy.total, budget.fy.pop),
    useById: new Map(budget.use.map(u => [u.id, u])),
    srcById: new Map(budget.src.map(s => [s.id, s])),
    themeName,
    root: rootModel(budget),
    drill(id) {
      if (!drills.has(id)) drills.set(id, drillModel(budget, id));
      return drills.get(id) ?? null;
    }
  };
}

/** 記録が、いつまでのものか */
function recordParts(data: AppData, updates: readonly UpdateItem[], upById: ReadonlyMap<string, UpdateItem>, matterOf: Model['matterOf']): Pick<Model, 'recordedAt' | 'later'> {
  const at: CollectedAt = { updatesAt: data.updates.generatedAt, mattersAt: data.matters.generatedAt };
  const isBill = (u: UpdateItem): boolean => u.sourceId === 'shugiin' || (u.sourceId === 'curated' && matterOf(u.id)?.origin === 'bill');
  return {
    recordedAt: x => ('updateIds' in x ? matterRecordedAt(x, id => upById.get(id), at) : updateRecordedAt(x, isBill(x), at)),
    later: laterRecords(updates, isBill, at)
  };
}

/** 動きだけから作る部品 */
function updateParts(items: readonly UpdateItem[]): Pick<Model, 'updates' | 'upById' | 'visibleUpdates'> {
  const updates = sortUpdates(items);
  return { updates, upById: new Map(updates.map(u => [u.id, u])), visibleUpdates: withoutNoise(updates) };
}

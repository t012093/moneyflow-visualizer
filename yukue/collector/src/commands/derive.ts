import { join } from 'node:path';
import type { MattersFile, UpdateItem, UpdatesFile } from '../../../shared/types.ts';
import { ATTACH_LIMIT, DATA_DIR, ENRICH_MODEL, POINTS_LIMIT, env } from '../config.ts';
import { attachDocs } from '../derive/attachments.ts';
import { PageCache } from '../derive/pages.ts';
import { createPointsClient, writePoints } from '../derive/points.ts';
import { countMatters, makeMatters } from '../derive/run.ts';
import { createClaudeSurveyWriter, mergeCandidates, runSurvey, type CandidatesFile } from '../derive/survey.ts';
import { keepOfficialDocs, keepOfficialDocsOf } from '../sources/official.ts';
import { classifyDefs, officialSitesOf } from '../sources/registry.ts';
import type { BillState } from '../sources/types.ts';
import { readJson, writeArchive, writeJson } from '../store.ts';
import { plainStrings } from '../text.ts';
import { politeClient, type CommandFlags, type CommandResult } from './shared.ts';

/**
 * 集めた動きから先を作る処理（発表に付いた資料、案件の組み立て、AIによる資料のポイント、情報源さがし）。
 */
export const DERIVE_HELP = `
  node src/cli.ts attachments [--limit 件数] [--dry-run]
      重要な発表のページを読み、付いている資料（PDF・Excel など）のリンクを、一覧（updates/latest.json）に書き足す
      まだ確かめていない項目を、重要度の高い順に読む。既定は YUKUE_ATTACH_LIMIT（30件）

  node src/cli.ts matters [--dry-run]
      国会の議案と、人が定義した案件（data/matters/curated.json）から、案件の一覧（data/matters.json）を作り直す
      通信はしない

  node src/cli.ts points [--limit 件数] [--model モデル] [--dry-run]
      資料のPDFを読み、ページと元の文つきのポイントをAIで作る。既定は YUKUE_POINTS_LIMIT（5件）
      （ANTHROPIC_API_KEY が必要。API の費用がかかる）

  node src/cli.ts survey <URL> [--limit ページ数] [--out ファイル] [--model モデル]
      府省のページと、そのナビゲーション先（既定8ページ）を読み、情報源の候補をAIに挙げてもらい、
      フィードとして読めるか・日付つきのリンクを何件読めるかを確かめて、data/sources/candidates.json に書く
      自動では登録しない。確かめてから src/sources/registry.ts に1行足す
      （ANTHROPIC_API_KEY が必要。API の費用がかかる）
`;

const latestFile = () => join(DATA_DIR, 'updates/latest.json');

function readLatest(): UpdatesFile | null {
  const latest = readJson<UpdatesFile | null>(latestFile(), null);
  if (!latest) console.error('一覧（updates/latest.json）がありません。先に collect を実行してください。');
  return latest;
}

function parseLimit(raw: string | undefined, fallback: number, max: number): number | null {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
}

/**
 * 一覧と、月ごとの保管用ファイルに、変わった項目を書く（attachments と points が書き出すところ）。
 * 資料の名前やAIが写した文に混じる部首の字（「⼩」「⾦」）は、collect と同じく、ふつうの漢字にしてから書く
 */
function saveItems(latest: UpdatesFile, items: UpdateItem[], changed: UpdateItem[]): void {
  const [all, touched] = plainStrings([items, changed]);
  writeJson(latestFile(), { generatedAt: latest.generatedAt, items: all } satisfies UpdatesFile);
  if (touched.length) writeArchive(DATA_DIR, touched, new Date());
}

async function attachmentsCommand(flags: CommandFlags): Promise<number> {
  const limit = parseLimit(flags.limit, ATTACH_LIMIT, 200);
  if (limit === null) { console.error('--limit は0〜200の整数で指定してください。'); return 2; }
  const latest = readLatest();
  if (!latest) return 1;
  // 単独で動かすときは、前回の取得の記録（state/http.json）を読まず、書きもしない
  const pages = new PageCache(politeClient({}));
  const found = await attachDocs(latest.items, pages, { limit, sources: new Set(classifyDefs().keys()), now: new Date(), log: msg => console.log(`    ${msg}`) });
  // 資料のリンクは、その情報源のサイトを指すものだけを残す
  const sites = officialSitesOf();
  const changed = found.changed.map(i => keepOfficialDocs(i, sites));
  const r = { ...found, items: keepOfficialDocsOf(found.items, sites, msg => console.log(`    ${msg}`)), changed, withDocs: changed.filter(i => i.docs?.length).length };
  for (const i of r.changed) {
    console.log(`  ${String(i.importance).padStart(3)}  ${i.date}  ${i.title.slice(0, 50)}  … 資料 ${i.docs?.length ?? 0}件`);
    for (const d of (i.docs ?? []).slice(0, 3)) console.log(`         [${d.kind}] ${d.title.slice(0, 50)}  ${d.url}`);
  }
  console.log(`\n  ${r.changed.length}件を確かめました（ページを読んだもの ${r.pages}件、資料があったもの ${r.withDocs}件、取得できなかったもの ${r.failed}件）。`);
  if (flags.dryRun) { console.log('  --dry-run のため、書き出していません。'); return 0; }
  if (r.changed.length) saveItems(latest, r.items, r.changed);
  return 0;
}

async function mattersCommand(flags: CommandFlags): Promise<number> {
  const latest = readLatest();
  if (!latest) return 1;
  const gian = readJson<Record<string, BillState>>(join(DATA_DIR, 'state/gian.json'), {});
  // 組み立て直すだけで、国会のページは読まない。いつまでの記録か（generatedAt。画面と「AIに聞く」が、法律と法案の記録の日として言う）は、前のまま
  const readAt = Date.parse(readJson<MattersFile | null>(join(DATA_DIR, 'matters.json'), null)?.generatedAt || latest.generatedAt);
  const r = await makeMatters({ dataDir: DATA_DIR, items: latest.items, gian, now: Number.isNaN(readAt) ? new Date() : new Date(readAt) });
  for (const e of r.errors) console.error(`  × 人が定義した案件を読めませんでした: ${e}`);
  for (const m of r.file.items.slice(0, 40)) {
    console.log(`  ${m.updatedAt}  ${m.origin === 'bill' ? '議案' : '定義'}${m.top ? '★' : '　'} ${m.title.slice(0, 44)}（${m.steps[m.cur]}、出来事${m.events.length}件）`);
  }
  console.log(`\n  案件 ${countMatters(r.file.items)}`);
  if (flags.dryRun) { console.log('  --dry-run のため、書き出していません。'); return r.errors.length ? 1 : 0; }
  // 人が定義した案件の題などに混じる部首の字も、collect と同じく、ふつうの漢字にしてから書く
  writeJson(join(DATA_DIR, 'matters.json'), plainStrings(r.file));
  return r.errors.length ? 1 : 0;
}

async function pointsCommand(flags: CommandFlags): Promise<number> {
  if (!env('ANTHROPIC_API_KEY')) { console.error('ANTHROPIC_API_KEY が設定されていません。資料のポイントづくりには API の利用（費用がかかります）が必要です。'); return 2; }
  const limit = parseLimit(flags.limit, POINTS_LIMIT, 50);
  if (limit === null) { console.error('--limit は0〜50の整数で指定してください。'); return 2; }
  const latest = readLatest();
  if (!latest) return 1;
  const pages = new PageCache(politeClient({}));
  const r = await writePoints(latest.items, { client: createPointsClient(), pages, model: flags.model ?? ENRICH_MODEL }, { limit, now: new Date(), log: msg => console.log(`    ${msg}`) });
  for (const i of r.changed) {
    console.log(`  ${i.title.slice(0, 50)}  … ポイント ${i.points?.length ?? 0}件`);
    for (const p of i.points ?? []) console.log(`      ・${p.text}（${p.page ?? '-'}ページ「${p.quote.slice(0, 30)}」）`);
  }
  console.log(`\n  ${r.tried}件を試し、${r.made}件にポイントができました。`);
  if (flags.dryRun) { console.log('  --dry-run のため、書き出していません。'); return 0; }
  if (r.changed.length) saveItems(latest, r.items, r.changed);
  return 0;
}

async function surveyCommand(args: string[], flags: CommandFlags): Promise<number> {
  const url = args[0];
  if (!url || !/^https:\/\//.test(url)) { console.error('調べるページのURL（https://…）を指定してください。例：node src/cli.ts survey https://www.mof.go.jp/'); return 2; }
  if (!env('ANTHROPIC_API_KEY')) {
    console.error('ANTHROPIC_API_KEY が設定されていません。survey は、ページのリンクから情報源の候補を挙げるのにAI（API の利用、費用がかかります）を使います。');
    console.error('AIを使わずに1つのページを確かめるだけなら、discover が使えます：node src/cli.ts discover <URL>');
    return 2;
  }
  const limit = parseLimit(flags.limit, 8, 30);
  if (limit === null) { console.error('--limit は0〜30の整数で指定してください。'); return 2; }
  const out = flags.out ?? join(DATA_DIR, 'sources/candidates.json');
  const now = new Date();
  const r = await runSurvey(url, { http: new PageCache(politeClient({})), writer: createClaudeSurveyWriter(undefined, flags.model ?? ENRICH_MODEL), now, limit, log: msg => console.log(`    ${msg}`) });
  console.log(`  ${r.pages}ページを読み、AIが${r.proposed}件の候補を挙げました${r.unknown ? `（読んだページにないURL ${r.unknown}件は捨てました）` : ''}。`);
  for (const c of r.candidates) {
    const ch = c.check;
    const what = !ch.ok ? `× ${ch.error ?? '読めませんでした'}` : ch.entries !== undefined ? `○ ${ch.entries}件${ch.newest ? `（${ch.oldest} 〜 ${ch.newest}）` : ''}` : ch.bytes !== undefined ? `○ ${ch.bytes}バイト` : '○';
    console.log(`  [${c.kind}/${c.category}] ${c.title}\n      ${c.url}\n      ${what}　${c.why}`);
  }
  writeJson(out, mergeCandidates(readJson<CandidatesFile | null>(out, null), r.candidates, now));
  console.log(`\n  ${out} に書き出しました。登録するときは、確かめてから src/sources/registry.ts に1行足してください。`);
  return 0;
}

export async function runDeriveCommand(command: string, args: string[], flags: CommandFlags): CommandResult {
  switch (command) {
    case 'attachments': return attachmentsCommand(flags);
    case 'matters': return mattersCommand(flags);
    case 'points': return pointsCommand(flags);
    case 'survey': return surveyCommand(args, flags);
    default: return undefined;
  }
}

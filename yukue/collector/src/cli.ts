import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Briefing, JGrant, JGrantsFile, MattersFile, RunReport, SourceStatus, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { DATASET_HELP, runDatasetCommand, type DatasetFlags } from './commands/datasets.ts';
import { DERIVE_HELP, runDeriveCommand } from './commands/derive.ts';
import { politeClient, type CommandFlags } from './commands/shared.ts';
import { ATTACH_LIMIT, DATA_DIR, ENRICH_LIMIT, MIN_INTERVAL_MS, POINTS_LIMIT, SettingError, TIMEOUT_MS, env, userAgent } from './config.ts';
import { compareModels, pickSamples, renderReport } from './compare.ts';
import { attachDocs } from './derive/attachments.ts';
import { loadCuratedMatters, matterChanges, rewordMatters, syncCuratedMatters } from './derive/matters.ts';
import { createClaudeOpenPointWriter } from './derive/openPoints.ts';
import { PageCache, forgetPages } from './derive/pages.ts';
import { createPointsClient, writePoints } from './derive/points.ts';
import { billUrlsOf, countMatters, makeMatters, rememberBills } from './derive/run.ts';
import { createClaudeEnricher, enrichItems } from './enrich.ts';
import { findFeedLinks, parseFeed } from './feeds.ts';
import { PoliteClient } from './http.ts';
import { bySoonestEnd, markGrant } from './sources/jgrants.ts';
import { billEventsAgain } from './sources/shugiin.ts';
import { cabinetMismatches, fillSections, parseKakugiMeeting } from './sources/kakugi.ts';
import { extractList } from './sources/list.ts';
import { keepOfficialDocs, keepOfficialDocsOf } from './sources/official.ts';
import { allSources, classifyDefs, knownFailures, officialSitesOf } from './sources/registry.ts';
import type { CollectorState, Ctx } from './sources/types.ts';
import { archiveFiles, archiveItems, buildBriefing, byNewest, grantsById, HandFileError, handsBehind, healthVerdict, itemChanges, plainKanjiFiles, ROUTINE_ONLY_DAYS, routineOnlyStatuses, loadGrantsRead, loadState, mergeReportSources, mergeUpdates, readArchive, readJson, rebuildFromArchive, reclassify, reclassifyArchive, reclassifyBillEvents, reclassifyHiddenBills, saveState, syncCurated, trackHealth, writeArchive, writeJson, type HealthState } from './store.ts';
import { jstDate, plainStrings } from './text.ts';

/** ほかのファイルが持つコマンドの説明を、前後の改行の付け方によらず、空行1つで区切って並べる */
function helpBlocks(...blocks: string[]): string {
  return blocks.map(b => b.replace(/^\n+|\s+$/g, '')).filter(Boolean).map(b => `\n${b}\n`).join('');
}

const HELP = `収集システム（yukue/collector）

  node src/cli.ts collect [--only id,id] [--dry-run] [--no-enrich]
      各情報源から集めて、yukue/data に書き出す
        --only       指定した情報源だけ実行する（例：--only mof,kakugi）
        --dry-run    書き出さずに、結果だけ表示する
        --no-enrich  AIを使う段（整形・資料のポイント・まだ決まっていないこと）をすべて行わない（ANTHROPIC_API_KEY があっても）

  node src/cli.ts health [--max-failures 回数]
      前回の実行の記録を見て、続けて失敗している情報源があれば、終了コード1で知らせる（既定は6回）
      理由の分かっている失敗（src/sources/registry.ts の knownFailure に合うもの）は、出すだけで、終了コードは0のまま

  node src/cli.ts discover <URL...>
      ページからフィード（RSS・Atom）のURLを探し、読めるかを確かめる
      フィードがないページでは、新着の並び（日付とリンク）を何件読み取れるかも表示する

  node src/cli.ts reclassify [--dry-run | --check]
      分類の規則を直したあと、通信をせずに、手元の一覧（updates/latest.json）と補助金の一覧（programs/jgrants.json）へ当て直す
      月ごとの保管用ファイル（updates/archive）の項目にも当てる（一覧から外れた項目も、いまの分類にそろえる）
      （collect も、前回までの一覧へ毎回当て直す）
      人が書いた動き（updates/curated.json）と、案件の定義（matters/curated.json）を直したあとも、これで一覧へ映す（画面は一覧のほうを読む）
      きょうの3件（briefing.json）も、作った日のままで、いまの決まりで選び直す
      人が書いた動きの陰の法案（state/gian.json）にも当て、案件の一覧（matters.json）の説明も、いまの書き方にそろえる
      （議案の記録の経過の出来事と案件の出来事の成立の印は、成立させた議決にだけ付け直す）
      （国会の議案の案件は、段階の並びを提出した者の種類の並びに、止まった印を議案の記録の審議状況にそろえる）
        --check      書き出さずに確かめ、変わるものがあれば終了コード1で知らせる（CI で使う）

  node src/cli.ts fill-kakugi [--from フォルダ] [--dry-run]
      保存した閣議案件の項目に、首相官邸の閣議案件のページの欄（一般案件・配布など）と印（決定・了解・報告）を書き入れる（一度だけの作業）
      欄を持たない項目が載っていた回のページを、1回分につき1度だけ読む。--from のフォルダに kakugi-<回>.html があれば、それを読み、
      なければ取りに行って、そのフォルダに残す（案件を読めたページだけ。--dry-run でも残す。案件を読めない写しは使わず、取りに行き直す）。
      相手が断ったら（エラー・robots.txt）、そこで取りに行くのをやめる（やり直さない）
      合わせられなかった項目は、名前を表示して、そのままにする。書き入れたあと、reclassify で種類・段階・説明の1文目を作り直す

  node src/cli.ts radicals [--dry-run | --check]
      保存したファイル（yukue/data の JSON すべて）の部首の字（「⼩」「⾦」。PDF から写った題や説明に混じる）を、ふつうの漢字にする
      通信はせず、集め直しもしない。ファイルの字だけを置きかえる（書き方はそのまま）。書きかえた場所を、ファイルと項目の id で表示する
      （collect と、事業・目録の取り込みは、集めたときにそろえる。これは、それより前に保存したものに使う）
        --check      書き出さずに確かめ、部首の字が残っていれば終了コード1で知らせる

  node src/cli.ts compare [--models a,b] [--limit 件数] [--out ファイル]
      AIによる整形を、同じ項目でモデルを変えて比べ、読み比べ用の報告（Markdown）を作る
      既定は claude-haiku-5-5 と claude-sonnet-5-5、10件、compare-report.md。一覧には書き込まない
      （ANTHROPIC_API_KEY が必要。API の費用がかかる）

  node src/cli.ts rebuild [--dry-run]
      一覧に残す期間や件数の決まりを変えたあと、月ごとの保管用ファイルから一覧を作り直す
      （人が書いた動きの陰の法案（state/gian.json）も collect と同じに重ね、人が書いた動きの写しは法案に合わせたまま）

  node src/cli.ts sources
      登録してある情報源の一覧を表示する
${helpBlocks(DATASET_HELP, DERIVE_HELP)}`;

function newClient(state: Ctx['state']): PoliteClient {
  return politeClient(state.http);
}

async function collect(opts: { only?: string[]; dryRun: boolean; enrich: boolean }): Promise<number> {
  const now = new Date();
  // 人が書いたファイル（次の行と、下の updates/curated.json）が読めないときは、取りに行く前に、ここで止まる（store.ts の readJson）。
  // 案件を組み立てる段は最後なので、そこで止まると、集めた分がむだになる
  loadCuratedMatters(join(DATA_DIR, 'matters/curated.json'));
  const state = loadState(DATA_DIR);
  const http = newClient(state);
  const curated = readJson<UpdatesFile>(join(DATA_DIR, 'updates/curated.json'), { generatedAt: '', items: [] }).items;
  // 人が書いた動きが指す法案は、案件を実際の経過から組み立てられるよう、経過を読んでおく
  const ctx: Ctx = { http, now, state, log: msg => console.log(`    ${msg}`), wantBills: billUrlsOf(curated) };
  const registered = allSources();
  const sources = registered.filter(s => !opts.only || opts.only.includes(s.id));
  if (!sources.length) { console.error('実行する情報源がありません。`sources` で一覧を確認してください。'); return 2; }
  const healthFile = join(DATA_DIR, 'state/health.json');
  const health = readJson<HealthState>(healthFile, {});

  const incoming: UpdateItem[] = [];
  const statuses: SourceStatus[] = [];
  let grants: JGrant[] | null = null;
  const defs = classifyDefs();
  for (const s of sources) {
    const t0 = Date.now();
    // 定例の発表だけを届けると登録した情報源は、記録にもそう書く（画面の「このサイトについて」が、定例の発表だけと言わないように）
    const base = { id: s.id, name: s.name, kind: s.kind, url: s.url, checkedAt: now.toISOString(), ...(defs.get(s.id)?.routine ? { routine: true as const } : {}) };
    try {
      const r = await s.run(ctx);
      // 部首の字（PDF から写した題などに混じる「⼩」「⾦」）は、ふつうの漢字にしてから重ねる（前回の項目と、字の形のちがいで別の題にならないように）
      incoming.push(...r.items.map(plainStrings));
      if (r.grants) grants = r.grants.map(plainStrings);
      statuses.push({ ...base, ok: true, fetched: r.fetched, added: 0, ...(r.unchanged ? { unchanged: true } : {}), ms: Date.now() - t0, ...trackHealth(health, s.id, true, now) });
      console.log(r.unchanged ? `  ○ ${s.name}: 前回から変化なし` : `  ○ ${s.name}: ${r.fetched}件を取得、${r.items.length}件を候補に`);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      const h = trackHealth(health, s.id, false, now);
      statuses.push({ ...base, ok: false, fetched: 0, added: 0, error, ms: Date.now() - t0, ...h });
      console.log(`  × ${s.name}: ${error}${h.failures > 1 ? `（${h.failures}回続けて失敗）` : ''}`);
    }
  }

  const latestFile = join(DATA_DIR, 'updates/latest.json');
  const prev = readJson<UpdatesFile>(latestFile, { generatedAt: '', items: [] });
  // 人が書いた動きの陰に隠れた法案（一覧には出さない）も、前回の分として重ねる。段階を人が書いた動きに映すため
  const prevIds = new Set(prev.items.map(i => i.id));
  // 記録した経過の出来事の成立の印を、成立させた議決にだけ付け直す（前の決まりで最後の議決に付けた印を外す。reclassifyBillEvents と同じ）
  for (const g of Object.values(state.gian)) if (g.events) g.events = billEventsAgain(g.events, g.status);
  // 前回までの項目と陰の法案にも、いまの分類の規則を当て直す（通信はしない。項目に残っている値から）
  const hidden = hiddenBills(state.gian, prevIds);
  // Jグランツの項目は、補助金の一覧のいまの姿（今回取れなければ、前の回のもの）に、締切などをそろえる（延びた締切・公式の説明で分かった締切）
  const held = reclassify(prev.items, classifyDefs(), { grants: grantsById(grants ?? storedGrants()?.items ?? []) });
  if (held.changed.length || held.removed.length) console.log(`  ○ 前回までの一覧に規則を当て直し: ${held.changed.length}件を直し、${held.removed.length}件を外しました`);
  const merged = mergeUpdates([...held.items, ...hidden], curated, incoming, now);
  let items = merged.items;
  for (const st of statuses) st.added = merged.addedIds.filter(id => items.find(i => i.id === id)?.sourceId === st.id).length;
  // 前の回まで陰にしていて、今回は陰にしない法案（陰にした動きの最初のリンクが、その法案の経過のページを指さなくなった：動きが
  // curated.json から消えた・リンクを外したか、ほかのページにした・2つ目以降のリンクで触れているだけになった。経過のページのURLが移って
  // （法案を読み直して、法案の項目のURLが新しくなったあと）、動きの最初のリンクが前のURLのままになったときも）。
  // 陰の法案は保管用ファイルに書いていないので、下で書く（一覧に戻ったものは最後の姿で、一覧からも外れたものは陰にしていたときの姿で
  // ＝ページが移ったときは前のURLのまま。
  // 書かないと、議案の記録の項目は rememberBills が消すので、一覧から外れたあと、法案の項目がどこにも残らない）。
  // 議案の記録に項目のある法案は、どれも見る（前回の一覧にあるものも：rebuild が一覧に戻した法案は、議案の記録の項目を残したまま一覧に並ぶ）
  const stillHidden = new Set(merged.shadowed.map(s => s.bill.id));
  const unshadowed = [...hidden, ...hiddenBills(state.gian, new Set()).filter(b => prevIds.has(b.id))].filter(b => !stillHidden.has(b.id));
  rememberBills(state.gian, items, merged.shadowed);

  // ここから先の段：資料 → AIによる整形 → 資料のポイント → 案件。同じページは1回の実行で1度だけ取る
  const allFailed = statuses.every(s => !s.ok);
  const pages = new PageCache(http);
  const httpBefore = { ...state.http };
  const ai = opts.enrich && !!env('ANTHROPIC_API_KEY');
  const noKey = opts.enrich ? '飛ばしました（ANTHROPIC_API_KEY が設定されていません）' : '飛ばしました（--no-enrich）';
  const derived = new Map<string, UpdateItem>();

  let docsChecked = 0;
  let withDocs = 0;
  if (ATTACH_LIMIT > 0 && !allFailed) {
    const r = await attachDocs(items, pages, { limit: ATTACH_LIMIT, sources: new Set(classifyDefs().keys()), now, log: ctx.log });
    // 資料のリンクは、その情報源のサイトを指すものだけを残す（外したものがあれば、記録に1行書く）
    const sites = officialSitesOf();
    items = keepOfficialDocsOf(r.items, sites, ctx.log);
    const checked = r.changed.map(i => keepOfficialDocs(i, sites));
    docsChecked = checked.length;
    withDocs = checked.filter(i => i.docs?.length).length;
    for (const c of checked) derived.set(c.id, c);
    console.log(`  ○ 発表に付いた資料: ${checked.length}件を確かめ、${withDocs}件に資料${r.failed ? `（${r.failed}件は取得できず、次回やり直し）` : ''}`);
  } else console.log(`  － 発表に付いた資料: ${allFailed ? '飛ばしました（どの情報源も取得できなかったため）' : '止めています（YUKUE_ATTACH_LIMIT=0）'}`);

  let enriched = 0;
  /** AIによる整形の段で変えた項目の id（AIの文にした・試した印を付けた） */
  let aiChanged: string[] = [];
  if (ai && ENRICH_LIMIT > 0 && !allFailed) {
    const r = await enrichItems(items, createClaudeEnricher(), pages, { limit: ENRICH_LIMIT, minImportance: 50, now, log: ctx.log });
    items = r.items;
    enriched = r.done;
    aiChanged = r.changed;
    console.log(`  ○ AIによる整形: ${enriched}件`);
  } else console.log(`  － AIによる整形: ${ai ? '止めています' : noKey}`);

  let pointed = 0;
  if (ai && POINTS_LIMIT > 0 && !allFailed) {
    const r = await writePoints(items, { client: createPointsClient(), pages }, { limit: POINTS_LIMIT, now, log: ctx.log });
    items = r.items;
    pointed = r.made;
    for (const c of r.changed) derived.set(c.id, c);
    console.log(`  ○ 資料のポイント（AI）: ${r.tried}件を試し、${r.made}件にポイント`);
  } else console.log(`  － 資料のポイント（AI）: ${ai ? '止めています' : noKey}`);
  // AIが書いた文（整形・ポイント）に部首の字が写っていても、ふつうの漢字にして残す
  items = items.map(plainStrings);
  // 一覧は、mergeUpdates と同じ並べ方（日付の新しい順、同じ日は重要度の高い順、同じなら id の順：store.ts の byNewest）に並べ直してから、
  // 案件・きょうの3件・書き出しに使う。AIによる整形は項目の重要度を AI の答えに変える（enrich.ts の applyEnrichment）ので、
  // 重ねたときの並びのまま書くと、その並べ方からずれる。reclassify もこの並べ方で書き、--check は、この並びで保存した一覧と比べる
  items = [...items].sort(byNewest);

  const matters = await makeMatters({
    dataDir: DATA_DIR, items, gian: state.gian, now,
    ...(ai && !allFailed ? { ai: { writer: createClaudeOpenPointWriter(), pages, log: ctx.log } } : {})
  });
  // この先の段で読んだページは、変化を見る記録（state/http.json）に残さない
  forgetPages(state.http, httpBefore, pages.urls());
  for (const e of matters.errors) console.log(`  × 人が定義した案件を読めませんでした: ${e}`);
  console.log(`  ○ 案件: ${countMatters(matters.file.items)}` + (matters.asked ? ` ／ まだ決まっていないことをAIに${matters.asked}件尋ね、${matters.added}点` : ''));

  const briefing = buildBriefing(items, readJson<Briefing | null>(join(DATA_DIR, 'briefing.json'), null), now);
  const reportFile = join(DATA_DIR, 'runs/latest.json');
  const report: RunReport = {
    startedAt: now.toISOString(),
    finishedAt: new Date().toISOString(),
    sources: mergeReportSources(readJson<RunReport | null>(reportFile, null), registered.map(s => s.id), statuses),
    totals: { fetched: statuses.reduce((n, s) => n + s.fetched, 0), added: merged.addedIds.length, items: items.length }
  };

  const derivedTotals = ` ／ 資料を確かめた ${docsChecked}件（うち資料あり ${withDocs}件）` + (enriched ? ` ／ AIで整形 ${enriched}件` : '') + (pointed ? ` ／ 資料のポイント ${pointed}件` : '') + ` ／ 案件 ${matters.file.items.length}件`;
  console.log(`\n  取得 ${report.totals.fetched}件 ／ 新しく加わったもの ${report.totals.added}件 ／ 一覧 ${items.length}件` + derivedTotals + ` ／ 通信 ${http.requests}回`);
  const fresh = items.filter(i => merged.addedIds.includes(i.id) && !i.noise).sort((a, b) => b.importance - a.importance).slice(0, 12);
  if (fresh.length) {
    console.log('\n  新しく加わったもの（重要度の高い順）');
    for (const i of fresh) console.log(`    ${String(i.importance).padStart(3)}  ${i.date}  [${i.type}/${i.theme}] ${i.title.slice(0, 60)}${i.stage ? `（${i.stage.label}）` : ''}`);
  }

  // 取れてはいるが、直近14日に届いたのが定例の発表（会見・人事など）だけの情報源。発表の場所が変わったのに気づくため
  const routineOnly = routineOnlyStatuses(statuses, items, now, classifyDefs());
  for (const s of routineOnly) console.log(`  △ ${s.name}: 直近${ROUTINE_ONLY_DAYS}日に届いたのは、定例の発表（会見・人事など）だけです`);
  ciSummary(statuses, `取得 ${report.totals.fetched}件 ／ 新しく加わったもの ${report.totals.added}件 ／ 一覧 ${items.length}件` + derivedTotals + (opts.dryRun ? ' ／ 試運転（書き出しなし）' : ''), now, routineOnly);
  if (opts.dryRun) { console.log('\n  --dry-run のため、書き出していません。'); return allFailed ? 1 : 0; }
  if (!allFailed) {
    writeJson(latestFile, { generatedAt: now.toISOString(), items } satisfies UpdatesFile);
    // 保管用ファイルには、今回触った項目と、陰から出た法案と、あとの段で変えた項目（資料やポイントを付けた・開催の知らせを直した・
    // AIの文にした・AIによる整形を試した印を付けた）を、最後の姿で書く
    writeArchive(DATA_DIR, archiveItems([...merged.touched, ...unshadowed], [...derived.keys(), ...held.changed.map(c => c.id), ...aiChanged], items), now);
    // 一覧から外れている補助金の項目も、補助金の一覧のいまの姿にそろえる（公式の説明で、受け付けていないと分かった・締切が早いと分かった・延びた。
    // 一覧から外した窓口の項目も、「公募中」のまま残さない）
    if (grants) reclassifyArchive(DATA_DIR, defs, true, { grants: grantsById(grants), only: 'jgrants' });
    writeJson(join(DATA_DIR, 'briefing.json'), briefing);
    if (grants) writeJson(join(DATA_DIR, 'programs/jgrants.json'), { generatedAt: now.toISOString(), items: grants } satisfies JGrantsFile);
    writeJson(join(DATA_DIR, 'matters.json'), plainStrings(matters.file));
    saveState(DATA_DIR, state, now);
  }
  writeJson(healthFile, Object.fromEntries(registered.filter(s => health[s.id]).map(s => [s.id, health[s.id]])));
  writeJson(reportFile, report);
  console.log(`\n  ${DATA_DIR} に書き出しました（${jstDate(now)}）。`);
  return allFailed ? 1 : 0;
}

/**
 * GitHub Actions で動いているときは、実行のまとめのページに結果の表を出し、失敗と、定例の発表しか届いていない情報源（routineOnly）を
 * 注意として目立たせる。
 */
function ciSummary(statuses: SourceStatus[], totals: string, now: Date, routineOnly: SourceStatus[] = []): void {
  const file = env('GITHUB_STEP_SUMMARY');
  if (!file) return;
  const cell = (v: string) => v.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  const routine = new Set(routineOnly.map(s => s.id));
  const okText = (s: SourceStatus) => `${s.unchanged ? '○ 変化なし' : '○'}${routine.has(s.id) ? `（直近${ROUTINE_ONLY_DAYS}日は定例の発表だけ）` : ''}`;
  const rows = statuses.map(s => `| ${cell(s.name)} | ${s.ok ? okText(s) : `× ${cell(s.error ?? '')}`} | ${s.fetched} | ${s.added} | ${(s.ms / 1000).toFixed(1)}秒 |`);
  try {
    appendFileSync(file, [`### 収集の結果（${jstDate(now)}）`, '', totals, '', '| 情報源 | 結果 | 取得 | 追加 | 時間 |', '|---|---|---:|---:|---:|', ...rows, ''].join('\n'));
  } catch { /* まとめが書けなくても、収集そのものは続ける */ }
  for (const s of statuses) if (!s.ok) console.log(`::warning title=取得できなかった情報源::${s.name}: ${(s.error ?? '').replace(/\r?\n/g, ' ')}`);
  for (const s of routineOnly) console.log(`::warning title=定例の発表しか届いていない情報源::${s.name}: 直近${ROUTINE_ONLY_DAYS}日に届いたのは、定例の発表（会見・人事など）だけです。発表の場所が変わっていないか、確かめてください。`);
}

/**
 * 続けて失敗している情報源があれば、終了コード1で知らせる。毎日の自動実行の最後に呼ぶ。
 * 理由の分かっている失敗の印（登録の knownFailure）に合う失敗は、知らせから外す（出しはするが、終了コードは0）。
 * 印の期限は、実行の記録の日（日本時間）で見る。印が付いているのに取れた情報源は、印を外すように言う
 */
function checkHealth(maxFailures: number): number {
  const report = readJson<RunReport | null>(join(DATA_DIR, 'runs/latest.json'), null);
  if (!report) { console.error('実行の記録（runs/latest.json）がありません。先に collect を実行してください。'); return 1; }
  const v = healthVerdict(report.sources, maxFailures, knownFailures(), jstDate(new Date(report.finishedAt)));
  // 人が書いた動きが、指している法案の実際の経過より前のままなら知らせる（終了コードは変えない）
  const curated = readJson<UpdatesFile | null>(join(DATA_DIR, 'updates/curated.json'), null);
  const latest = readJson<UpdatesFile | null>(join(DATA_DIR, 'updates/latest.json'), null);
  if (curated) warnHandsBehind(curated.items, billItems(latest?.items ?? []));
  for (const { status: s, known, expired } of v.failing) {
    console.log(`  × ${s.name}: ${s.failures ?? 1}回続けて失敗（${s.error ?? '理由不明'}）${s.lastOk ? `／最後に成功したのは ${jstDate(new Date(s.lastOk))}` : ''}`);
    if (known && expired) console.log(`    理由の分かっている失敗の印（${known.since} から）は、期限（${known.until}）を過ぎました。いまも同じ理由かを確かめて、印の期限を延ばすか、印を外してください：${known.reason}`);
    else if (known) console.log(`    理由の分かっている失敗です（${known.since} から。${known.until} までは、知らせから外します）：${known.reason}`);
  }
  for (const s of v.recovered) {
    console.log(`  △ ${s.name}: 取得できました。理由の分かっている失敗の印（src/sources/registry.ts の knownFailure）を外してください。`);
    if (env('GITHUB_ACTIONS')) console.log(`::warning title=理由の分かっている失敗の印が残っています::${s.name} は取得できました。yukue/collector/src/sources/registry.ts の knownFailure を外してください。`);
  }
  if (!v.bad.length) {
    if (v.excused.length) console.log(`  ${maxFailures}回以上続けて失敗しているのは、理由の分かっている ${v.excused.map(s => s.name).join('、')} だけです（知らせから外しています）。`);
    else console.log(v.failing.length ? `  ${maxFailures}回以上続けて失敗している情報源はありません。` : '  すべての情報源が、前回の実行で取得できています。');
    return 0;
  }
  console.error(`\n  ${v.bad.map(s => s.name).join('、')} が、${maxFailures}回以上続けて失敗しています。フィードやページの場所が変わっていないか、確かめてください。`);
  return 1;
}

async function discover(urls: string[]): Promise<number> {
  if (!urls.length) { console.error('URLを指定してください。例：node src/cli.ts discover https://www.mof.go.jp/'); return 2; }
  const http = newClient({ http: {}, seen: {}, gian: {} });
  for (const pageUrl of urls) {
    console.log(`\n${pageUrl}`);
    let candidates: string[] = [];
    try {
      const page = await http.get(pageUrl, { conditional: false });
      const body = page.text;
      // 渡されたURLそのものがフィードなら、それを確かめて終わる
      if (/^\s*(<\?xml|<rss|<rdf:RDF|<feed)/i.test(body)) candidates = [pageUrl];
      else {
        candidates = findFeedLinks(body, pageUrl);
        const list = extractList(body, page.url, new Date());
        if (list.length) {
          const dates = list.map(e => e.date).sort();
          console.log(`  新着の並びとして、日付つきのリンクを${list.length}件読み取れます（${dates[0]} 〜 ${dates[dates.length - 1]}）`);
          for (const e of list.slice(0, 3)) console.log(`      ${e.date}  ${e.title.slice(0, 50)}`);
          console.log('      → フィードがなければ、sources/registry.ts の LIST_PAGES に足せます');
        } else console.log('  新着の並び（日付とリンク）は読み取れませんでした');
      }
    } catch (e) {
      // ページそのものが取れないときは、同じサイトをそれ以上たたかない
      console.log(`  ページを取得できませんでした: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    if (!candidates.length) {
      console.log('  <link rel="alternate"> が見つからないので、よくある場所を試します');
      candidates = ['/rss.xml', '/news.rss', '/news.rdf', '/index.rdf', '/rss/news.xml', '/feed'].map(p => new URL(p, pageUrl).toString());
    }
    for (const c of candidates) {
      try {
        const got = await http.get(c, { conditional: false });
        const feed = parseFeed(got.text, got.url);
        const newest = feed.entries.map(e => e.date).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];
        console.log(`  ○ ${c}\n      「${feed.title}」 ${feed.entries.length}件、最新 ${newest ? jstDate(newest) : '日付なし'}`);
      } catch (e) {
        console.log(`  × ${c}  ${e instanceof Error ? e.message.slice(0, 80) : String(e)}`);
      }
    }
  }
  return 0;
}

/**
 * 議案の記録（state/gian.json）に残した、人が書いた動きの陰の法案のうち、一覧（listed の id）に無いものに、いまの規則を当てた姿。
 * 一覧を作る段（collect と rebuild）は、これも前回の分として重ねる（mergeUpdates が、人が書いた動きの写しを、この法案に合わせる。
 * 渡さないと、写しは法案を見失い、人が書いた段階と文に戻って、reclassify --check を通らない）
 */
function hiddenBills(gian: CollectorState['gian'], listed: ReadonlySet<string>): UpdateItem[] {
  return reclassify(Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i && !listed.has(i.id)), classifyDefs()).items;
}

/**
 * 法案の項目：一覧の法案と、議案の記録（state/gian.json）に残した、人が書いた動きの陰の法案（いまの規則を当てた姿）。
 * 人が書いた動きの写しは、これと比べる（並んでいれば段階を、前のままなら文も、これに合わせる。先に進んでいれば、段階も人が書いたまま：store.ts の liveHand）
 */
function billItems(listed: readonly UpdateItem[]): UpdateItem[] {
  const gian = readJson<CollectorState['gian']>(join(DATA_DIR, 'state/gian.json'), {});
  const hidden = reclassify(Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i), classifyDefs()).items;
  return [...listed.filter(i => i.sourceId === 'shugiin'), ...hidden];
}

/**
 * 人が書いた動きのうち、自分の段階が、指している法案の実際の経過より前のままのものを挙げる（store.ts の handsBehind）。
 * 画面は法案の集めた文を出すので、終了コードは変えない。人が curated.json を書き直す合図（CI では注意の印も出す）
 */
function warnHandsBehind(curated: readonly UpdateItem[], bills: readonly UpdateItem[]): number {
  const behind = handsBehind(curated, bills);
  for (const h of behind) {
    console.log(`  △ 人が書いた動き ${h.id}「${h.title.slice(0, 40)}」の段階（${h.own}）が、法案（${h.bill}）の実際の経過（${h.live}）より前のままです。一覧には法案の題と説明を出しています。updates/curated.json を書き直してください。`);
    if (env('GITHUB_ACTIONS')) console.log(`::warning title=人が書いた動きが法案の経過より前のままです::${h.id} の段階（${h.own}）が、${h.bill} の実際の経過（${h.live}）より前です。yukue/data/updates/curated.json を書き直してください。`);
  }
  return behind.length;
}

/** 保存してある補助金の一覧（programs/jgrants.json） */
const storedGrants = (): JGrantsFile | null => readJson<JGrantsFile | null>(join(DATA_DIR, 'programs/jgrants.json'), null);

/**
 * 分類の規則を、手元の一覧と補助金の一覧に当て直す。人が書いた動き（updates/curated.json）も、一覧の中の写しへ映す。
 * きょうの3件も、作った日のままで選び直す。通信はしない。
 * 一覧は、collect が書くのと同じ並べ方で書く（日付の新しい順、同じ日は重要度の高い順、同じなら id の順：store.ts の byNewest）。
 * check のときは書き出さず、変わるものがあれば1を返す（保存した一覧と3件が、いまの規則と人が書いた動きに合っているかを CI で確かめる。
 * 一覧は、その並べ方の並びで比べる）。
 */
function reclassifyLatest(dryRun: boolean, check: boolean): number {
  const file = join(DATA_DIR, 'updates/latest.json');
  const latest = readJson<UpdatesFile | null>(file, null);
  if (!latest) { console.error('一覧（updates/latest.json）がありません。先に collect を実行してください。'); return 1; }
  // 補助金の一覧の締切と「新しい申請を受け付けていない窓口」の印を、いまの決まりと、公式の説明から読んだこと（state/grants.json）で付け直す。
  // 一覧のJグランツの項目は、それにそろえる
  const grants = storedGrants();
  const read = loadGrantsRead(DATA_DIR);
  const marked = grants?.items.map(g => markGrant(g, read.windows[g.id])) ?? [];
  const differing = marked.map((g, n) => ({ g, old: grants!.items[n]! })).filter(({ g, old }) => JSON.stringify(g) !== JSON.stringify(old));
  const until = (g: JGrant): string => [g.end ?? 'なし', g.endTime].filter(Boolean).join(' ');
  for (const { g, old } of differing.slice(0, 40)) {
    const what = [!!g.procedure !== !!old.procedure && (g.procedure ? '新しい申請を受け付けていない印を付ける' : '新しい申請を受け付けていない印を外す'), until(g) !== until(old) && `締切 ${until(old)} → ${until(g)}`].filter(Boolean).join('・');
    console.log(`  補助金の一覧：${what || '公式の説明の文や、書き方をそろえる'}   ${g.title.slice(0, 44)}`);
  }
  const remarked = differing.length;
  // 締切が変わったら、並びも、collect と同じ並べ方（締切の近い順）に
  if (remarked) marked.sort(bySoonestEnd);
  const byId = grantsById(marked);
  const r = reclassify(latest.items, classifyDefs(), { grants: byId });
  const before = new Map(latest.items.map(i => [i.id, i] as const));
  const show = (x: UpdateItem) => `${x.type}/${x.theme}${x.stage ? `/${x.stage.label}` : ''} ${x.importance}${x.noise ? ' 定型' : ''}`;
  // 分類が同じなら、変わったところを言う（段階の並び：議員が提出した法案の段階を、提出から始まる並びに置き直したとき。sources/shugiin.ts の billStageAgain）
  const stepsOf = (x: UpdateItem) => x.stage?.steps.join('・') ?? '';
  const sameKind = (a: UpdateItem, b: UpdateItem): string => {
    const steps = stepsOf(a) !== stepsOf(b);
    const words = a.title !== b.title || a.summary !== b.summary;
    return steps && words ? '（分類は同じ。段階の並びと、題か説明を、いまの決まりと書き方に）' : steps ? '（分類は同じ。段階の並びを、いまの決まりに）' : '（分類は同じ。題か説明を、いまの書き方に）';
  };
  for (const i of r.changed.slice(0, 40)) {
    const was = show(before.get(i.id)!);
    console.log(`  ${was}  →  ${show(i) === was ? sameKind(before.get(i.id)!, i) : show(i)}   ${i.title.slice(0, 44)}`);
  }
  for (const i of r.removed.slice(0, 40)) console.log(`  ${show(i)}  →  外す   ${i.title.slice(0, 44)}`);
  // 人が書いた動きの写しを、いまの curated.json に合わせる（ファイルがないときは、写しに触らない）
  const curated = readJson<UpdatesFile | null>(join(DATA_DIR, 'updates/curated.json'), null);
  // 法案を指す動きの写しは、陰の法案（議案の記録に残した項目。下で当て直すのと同じ姿）と比べ、並んでいれば段階を、前のままなら文も合わせる。
  // 先に進んでいる写しは、段階も人が書いたまま（store.ts の liveHand）
  const bills = billItems(r.items);
  const hand = curated ? syncCurated(r.items, curated.items, bills) : { items: r.items, changed: [], removed: [] };
  for (const i of hand.changed) console.log(`  人が書いた動きの写しを、いまの updates/curated.json の内容に   ${i.title.slice(0, 44)}`);
  for (const i of hand.removed) console.log(`  人が書いた動きの写しを外す（updates/curated.json にない）   ${i.title.slice(0, 44)}`);
  // 一覧は、collect が書くのと同じ並べ方で書く（collect は mergeUpdates で重ね、AIの段のあとにも並べ直す。どちらも store.ts の byNewest）。当て直して重要度が
  // 変わった項目や、日付の変わった人が書いた動きの写しを、もとの位置のまま書くと、その並べ方からずれる（同じ日付の中で、重要度の低い
  // 項目が上に残る）。--check も、この並びで、保存した一覧と比べる（並びだけがずれていても、合っていないと知らせる）
  const listed = [...hand.items].sort(byNewest);
  // その並べ方で、すぐ上の項目より前に来るはずの項目（並びのずれ）。ひとつも無ければ、並びは collect と同じ
  const lifted = hand.items.filter((i, n) => n > 0 && byNewest(hand.items[n - 1]!, i) > 0);
  for (const i of lifted.slice(0, 40)) console.log(`  並びを、すぐ上の項目より前に（${i.date}・重要度${i.importance}）   ${i.title.slice(0, 44)}`);
  if (lifted.length) console.log(`  一覧の並びを、collect と同じ並べ方（日付の新しい順、同じ日は重要度の高い順）にそろえます（ずれは${lifted.length}か所）。`);

  console.log(`\n  ${r.changed.length}件の分類が変わりました（全${latest.items.length}件）。`);
  if (r.removed.length) console.log(`  ${r.removed.length}件は、いまの規則では一覧に載せないので外します。`);
  if (remarked) console.log(`  補助金の一覧（programs/jgrants.json）で、締切・新しい申請を受け付けていない窓口の印・公式の説明の文のどれかが変わるものが、${remarked}件あります。`);
  const handN = hand.changed.length + hand.removed.length;
  if (handN) console.log(`  人が書いた動き（updates/curated.json）の写しが${handN}件変わります。`);
  // 月ごとの保管用ファイル（一覧から外れた項目も残る）にも、同じ規則を当てる
  // （一覧にない項目ごとに、変わった欄の名前を言う：store.ts の itemChanges。一覧にある項目は、上の一覧の行で言う）
  const archived = reclassifyArchive(DATA_DIR, classifyDefs(), false, { grants: byId });
  const offList = archived.filter(a => !before.has(a.after.id));
  for (const c of offList.slice(0, 40)) console.log(`  保管用ファイルの項目の${itemChanges(c.before, c.after).join('・')}を、いまの決まりに   ${c.after.title.slice(0, 44)}`);
  if (archived.length) console.log(`  保管用ファイル（updates/archive）で、${archived.length}件の分類が変わります（一覧にない項目は${offList.length}件）。`);
  // 人が書いた動きの陰の法案（議案の記録 state/gian.json に残し、案件の一覧を組み立てる）にも、同じ規則を当てる
  const hiddenBills = reclassifyHiddenBills(DATA_DIR, classifyDefs(), false);
  for (const i of hiddenBills.slice(0, 40)) console.log(`  議案の記録（state/gian.json）の項目を、いまの分類と書き方に   ${i.title.slice(0, 44)}`);
  // 議案の記録の経過の出来事の成立の印も、成立させた議決にだけ付け直す（sources/shugiin.ts の billEventsAgain）
  const billEvents = reclassifyBillEvents(DATA_DIR, false);
  for (const id of billEvents.slice(0, 40)) console.log(`  議案の記録（state/gian.json）の経過の出来事の成立の印を、いまの決まりに   ${id}`);
  // 案件の一覧（matters.json）：国会の議案の案件の分野を議案の項目に、説明をいまの書き方に、段階の並びと止まった印を、いまの決まりと議案の記録にそろえる（rewordMatters）。
  // 人が定義した案件は、いまの定義（matters/curated.json）と一覧の動きから、collect と同じに組み立て直す（syncCuratedMatters。題・金額・次の節目・
  // まだ決まっていないこと・リンクの直しも、足した案件・消した案件も映す）。書きまちがいで読めない定義が1つでもあるときは、人が定義した案件を
  // どれも保存したままにして（読めない案件を一覧から外さず、読めた案件だけを書きかえることもしない）、わけを言って、終了コードを1にする。
  // 定義のファイルが無いときは、組み立て直さない。
  // 案件ごとに、変わった欄の名前を言う（matterChanges）。AIが書く「まだ決まっていないこと」は、collect が足す
  const mattersFile = join(DATA_DIR, 'matters.json');
  const matters = readJson<MattersFile | null>(mattersFile, null);
  const definedFile = join(DATA_DIR, 'matters/curated.json');
  const defined = loadCuratedMatters(definedFile);
  for (const e of defined.errors) console.error(`  × 人が定義した案件（matters/curated.json）を読めませんでした: ${e}`);
  const reworded = matters ? rewordMatters(matters.items, defined.defs, undefined, bills).items : [];
  const synced = matters && existsSync(definedFile) && !defined.errors.length ? syncCuratedMatters(reworded, defined.defs, listed) : null;
  const beforeMatter = new Map((matters?.items ?? []).map(m => [m.id, m] as const));
  const mattersNow = synced?.items ?? (defined.errors.length ? reworded.map(m => (m.origin === 'bill' ? m : beforeMatter.get(m.id)!)) : reworded);
  const matterEdits = mattersNow.filter(m => beforeMatter.has(m.id) && beforeMatter.get(m.id) !== m);
  for (const m of matterEdits.slice(0, 40)) {
    const was = beforeMatter.get(m.id)!;
    const stop = m.stop !== was.stop ? (m.stop ? `（止まった印は「${m.stop}」）` : '（止まった印を外す）') : '';
    console.log(`  案件の${matterChanges(was, m).join('・')}を、いまの${m.origin === 'curated' ? '定義と' : ''}決まりに${stop}   ${m.title.slice(0, 44)}`);
  }
  for (const m of synced?.added ?? []) console.log(`  人が定義した案件（matters/curated.json）を、案件の一覧に足す   ${m.title.slice(0, 44)}`);
  for (const m of synced?.removed ?? []) console.log(`  人が定義した案件を、案件の一覧から外す（matters/curated.json に無いか、出来事が無い）   ${m.title.slice(0, 44)}`);
  for (const d of synced?.empty ?? []) console.log(`  △ 人が定義した案件 ${d.id} は、出来事が1つも無いので、案件の一覧に出ません（match に合う動きが無く、events も空です）。`);
  if (synced?.moved) console.log('  案件の一覧の並びを、collect と同じ並べ方（いちばん新しい出来事の日付の新しい順）にそろえます。');
  const matterN = matterEdits.length + (synced?.added.length ?? 0) + (synced?.removed.length ?? 0);
  if (matterN) console.log(`  案件の一覧（matters.json）で、${matterN}件が変わります。`);
  const mattersDiffer = matterN > 0 || !!synced?.moved;
  // きょうの3件も、いまの決まりで選び直す。作った日のままで選ぶ（当て直しは新しく集めたわけではないので、日付を進めない）。
  // まとめのファイルがあって、選び直すと中身が変わるなら、それも「合っていない」として知らせる
  const now = new Date();
  const briefingFile = join(DATA_DIR, 'briefing.json');
  const prevBriefing = readJson<Briefing | null>(briefingFile, null);
  const asOf = new Date(prevBriefing?.generatedAt || latest.generatedAt || now.toISOString());
  const briefing = buildBriefing(listed, prevBriefing, asOf);
  const rebrief = !!prevBriefing && JSON.stringify([briefing.date, briefing.method, briefing.items]) !== JSON.stringify([prevBriefing.date, prevBriefing.method, prevBriefing.items]);
  if (rebrief) console.log('  きょうの3件（briefing.json）が、いまの決まりで選び直すと変わります。');
  const listChanged = r.changed.length + r.removed.length + handN + lifted.length > 0;
  const differs = listChanged || archived.length > 0 || remarked > 0 || rebrief || hiddenBills.length > 0 || billEvents.length > 0 || mattersDiffer;
  if (check) {
    // 保存した閣議案件が、ページの欄と印に合っているか（配った資料に段階や「決定」がない。決めた案件は「決定」と書き、その段階）。
    // 規則そのものがまちがっていると、当て直しても同じになるので、規則とは別に確かめる
    const cabinet = cabinetMismatches([...latest.items, ...readArchive(DATA_DIR)]);
    for (const m of cabinet.slice(0, 40)) console.error(`  閣議案件：${m}`);
    if (cabinet.length) {
      console.error(`  閣議案件の${cabinet.length}件が、ページの欄と印に合っていません。\`node src/cli.ts reclassify\` で直らなければ、collector/src/sources/kakugi.ts の決まりを確かめてください。`);
      return 1;
    }
    if (curated) warnHandsBehind(curated.items, bills);
    if (differs) console.error('  上に挙げたもの（保存した一覧とその並び・保管用ファイル・議案の記録・案件の一覧・補助金の一覧の締切と「新しい申請を受け付けていない窓口」の印・きょうの3件のどれか）が、いまの分類の規則か、読んだ公式の説明（state/grants.json）か、人が書いたもの（updates/curated.json・matters/curated.json）と合っていません（人が定義した案件は、いまの定義 matters/curated.json から組み立て直したものと、案件の止まった印は、議案の記録 state/gian.json の審議状況と比べます）。`node src/cli.ts reclassify` を実行して、結果をコミットしてください。');
    else console.log(`  保存した一覧と保管用ファイルは、いまの分類の規則と合っています。${curated ? '人が書いた動きの写しも、updates/curated.json と同じです。' : ''}${prevBriefing ? 'きょうの3件も、いまの決まりで選んだものと同じです。' : ''}${!matters || defined.errors.length ? '' : synced ? '案件の一覧も、いまの決まりと matters/curated.json のとおりです。' : '案件の一覧も、いまの決まりのとおりです。'}${grants ? '補助金の一覧の締切と「新しい申請を受け付けていない窓口」の印も、いまの決まりと、読んだ公式の説明のとおりです。' : ''}`);
    return differs || defined.errors.length ? 1 : 0;
  }
  if (dryRun) { console.log('  --dry-run のため、書き出していません。'); return defined.errors.length ? 1 : 0; }
  if (listChanged) {
    writeJson(file, { generatedAt: latest.generatedAt, items: listed } satisfies UpdatesFile);
    // 保管用ファイルに入るのは、集めた項目だけ（人が書いた動きは curated.json にある）
    // 集め直したのではないので、保管用ファイルの作成日時は、いまの時刻ではなく、一覧を集めた日時にする
    if (r.changed.length) writeArchive(DATA_DIR, r.changed, new Date(latest.generatedAt));
  }
  // 一覧の項目の分を重ねたあとで、保管用ファイルのほかの項目を当て直す（一覧の項目は、同じ規則なので2度目は変わらない）
  if (archived.length) reclassifyArchive(DATA_DIR, classifyDefs(), true, { grants: byId });
  if (hiddenBills.length) reclassifyHiddenBills(DATA_DIR, classifyDefs(), true);
  if (billEvents.length) reclassifyBillEvents(DATA_DIR, true);
  // 案件の一覧の作成日時（generatedAt）は進めない（新しく集めたのではなく、手元の定義と決まりにそろえただけ）
  if (matters && mattersDiffer) writeJson(mattersFile, { ...matters, items: mattersNow } satisfies MattersFile);
  if (listChanged || rebrief) writeJson(briefingFile, briefing);
  if (grants && remarked) writeJson(join(DATA_DIR, 'programs/jgrants.json'), { generatedAt: grants.generatedAt, items: marked } satisfies JGrantsFile);
  return defined.errors.length ? 1 : 0;
}

/** 閣議案件のページのURL（保存した項目のリンクから取る。このほかのURLは読みに行かない） */
const KAKUGI_PAGE = /^https:\/\/www\.kantei\.go\.jp\/jp\/kakugi\/\d{4}\/kakugi-(\d{10})\.html$/;

/**
 * 保存した閣議案件の項目に、その回のページの欄と印を書き入れる（一度だけの作業）。一覧と保管用ファイルの両方に書く。
 * 欄を持たない項目が載っていた回のページを、1回分につき1度だけ読む。from のフォルダに写し（kakugi-<回>.html）があれば、それを読む。
 * 写しにするのは、案件を読めたページだけ（dryRun でも残す）。案件を読めない写しは使わず、取りに行き直す。
 * 取りに行くときは、この収集の名乗りで、robots.txt に従い、間隔をあけ、やり直さない。相手が断ったら、そこでやめる
 */
async function fillKakugi(dryRun: boolean, from?: string): Promise<number> {
  const files = [join(DATA_DIR, 'updates/latest.json'), ...archiveFiles(DATA_DIR)];
  const data = files.map(f => readJson<UpdatesFile | null>(f, null));
  const all = data.flatMap(d => d?.items ?? []);
  const pages = [...new Set(all.filter(i => i.sourceId === 'kakugi' && !i.section && i.links[0]).map(i => i.links[0].url.split('#')[0]))].sort();
  if (!pages.length) { console.log('  欄を持たない閣議案件の項目はありません。'); return 0; }
  const http = new PoliteClient({ userAgent: userAgent(), minIntervalMs: MIN_INTERVAL_MS, timeoutMs: TIMEOUT_MS, state: {}, retries: 0 });
  let refused = '';
  let filledN = 0;
  let missed = 0;
  /** 今回、--from のフォルダに残した写しの数 */
  let copies = 0;
  for (const url of pages) {
    const key = KAKUGI_PAGE.exec(url)?.[1];
    if (!key) { console.log(`  × ${url}：閣議案件のページのURLではないので、読みません`); continue; }
    const saved = from ? join(from, `kakugi-${key}.html`) : '';
    let parsed: ReturnType<typeof parseKakugiMeeting> = [];
    let how = '';
    if (saved && existsSync(saved)) {
      parsed = parseKakugiMeeting(readFileSync(saved, 'utf8'));
      how = `保存した写し（${saved}）`;
      // 案件を読めない写し（混雑やメンテナンスの知らせを取ってしまったものなど）は使わず、取りに行き直す
      if (!parsed.length) console.log(`  △ ${saved}：保存した写しから案件を読み取れませんでした。取りに行き直します`);
    }
    if (!parsed.length) {
      if (refused) {
        console.log(`  － ${url}：取りに行きません（先に相手が断ったため：${refused}）`);
        continue;
      }
      let html: string;
      try {
        html = (await http.get(url, { accept: 'text/html', conditional: false })).text;
      } catch (e) {
        refused = e instanceof Error ? e.message : String(e);
        console.log(`  × ${url}：取得できませんでした（${refused}）。ここで取りに行くのをやめます`);
        continue;
      }
      how = '取得';
      parsed = parseKakugiMeeting(html);
      // 案件を読めないページは、写しにしない（残すと、次からもその写しを読んで、読み取れないままになる）
      if (!parsed.length) { console.log(`  × ${url}：案件を読み取れませんでした（${how}）`); continue; }
      // 写しの保存は、取得とは別のこと。書けなくても（フォルダを作れない・書きこめない）、取れたページはそのまま使い、
      // 相手に断られたことにはしない（残りの回も読みに行く）。フォルダが無ければ作る。
      // --dry-run でも残す（書き出さないのはデータだけ。本番の実行で、同じページをもう一度取りに行かないように）
      if (saved) {
        try {
          mkdirSync(dirname(saved), { recursive: true });
          writeFileSync(saved, html);
          copies++;
        } catch (e) {
          console.log(`  △ ${saved}：写しを保存できませんでした（${e instanceof Error ? e.message : String(e)}）。取れたページは、そのまま使います`);
        }
      }
    }
    const filled = new Map<string, UpdateItem>();
    const unmatched = new Map<string, UpdateItem>();
    for (const d of data) {
      if (!d) continue;
      const r = fillSections(d.items, url, parsed);
      d.items = r.items;
      for (const i of r.filled) filled.set(i.id, i);
      for (const i of r.unmatched) unmatched.set(i.id, i);
    }
    filledN += filled.size;
    missed += unmatched.size;
    console.log(`  ○ ${url}（${how}）：${filled.size}件に欄を書き入れました${unmatched.size ? `。${unmatched.size}件は合わせられず、そのままにします` : ''}`);
    for (const i of filled.values()) console.log(`      ${i.id}  ${i.section}${i.mark ? `／${i.mark}` : ''}  ${i.title.slice(0, 40)}`);
    for (const i of unmatched.values()) console.log(`      × ${i.id}  ${i.title.slice(0, 40)}`);
  }
  console.log(`\n  ${filledN}件に欄を書き入れました。合わせられなかった項目 ${missed}件。通信 ${http.requests}回。`);
  if (dryRun) {
    console.log(copies ? `  --dry-run のため、データは書き出していません（取ったページの写し${copies}件は、${from} に残しました。次の実行は、この写しを読みます）。` : '  --dry-run のため、書き出していません。');
    return 0;
  }
  files.forEach((f, n) => { const d = data[n]; if (d) writeJson(f, d); });
  if (filledN) console.log('  続けて `node src/cli.ts reclassify` で、欄と印から種類・段階・説明の1文目を作り直してください。');
  return refused ? 1 : 0;
}

/** 保存したファイルの部首の字を、ふつうの漢字にする。通信はしない */
function radicals(dryRun: boolean, check: boolean): number {
  const r = plainKanjiFiles(DATA_DIR, !dryRun && !check);
  for (const c of r.changes) console.log(`  ${c.file}  ${c.where}  ${c.pairs.join(' ')}`);
  const left = r.unknown.length ? `。ふつうの漢字の分からない字 ${r.unknown.map(c => `${c}（U+${c.codePointAt(0)!.toString(16).toUpperCase()}）`).join('・')}は、そのまま残します（src/text.ts の SUPPLEMENT に足してください）` : '';
  console.log(`\n  部首の字を持つ文 ${r.changes.length}か所（${new Set(r.changes.map(c => c.file)).size}ファイル）${left}。通信 0回。`);
  if (check) {
    if (r.changes.length) console.error('  部首の字が残っています。`node src/cli.ts radicals` で、ふつうの漢字にしてください。');
    return r.changes.length ? 1 : 0;
  }
  if (dryRun) { console.log('  --dry-run のため、書き出していません。'); return 0; }
  if (r.files.length) console.log(`  ${r.files.join('、')} を書きかえました。`);
  return r.unknown.length ? 1 : 0;
}

/** モデルを変えて整形を比べる。一覧には書き込まない。 */
async function compare(models: string[], limit: number, out: string): Promise<number> {
  if (!env('ANTHROPIC_API_KEY')) { console.error('ANTHROPIC_API_KEY が設定されていません。比較には API の利用（費用がかかります）が必要です。'); return 2; }
  const latest = readJson<UpdatesFile | null>(join(DATA_DIR, 'updates/latest.json'), null);
  if (!latest) { console.error('一覧（updates/latest.json）がありません。先に collect を実行してください。'); return 1; }
  const samples = pickSamples(latest.items, limit);
  if (!samples.length) { console.error('比べられる項目（定型でなく、重要度の高いもの）がありません。'); return 1; }
  console.log(`  ${samples.length}件を、${models.join(' と ')} で整形します`);
  const http = newClient({ http: {}, seen: {}, gian: {} });
  const results = await compareModels(samples, http, { models, makeEnricher: (model, onUsage) => createClaudeEnricher(undefined, model, onUsage), log: msg => console.log(`    ${msg}`) });
  const report = renderReport(results, models, new Date().toISOString());
  writeFileSync(out, report + '\n');
  const summary = env('GITHUB_STEP_SUMMARY');
  if (summary) { try { appendFileSync(summary, report + '\n'); } catch { /* まとめが書けなくても続ける */ } }
  console.log(`\n${report.split('## 項目ごとの結果')[0]}\n  報告を ${out} に書き出しました。`);
  return results.some(c => c.results.some(r => r.fields)) ? 0 : 1;
}

/**
 * 保管用ファイルから一覧を作り直す。通信はしない。
 * 人が書いた動きの陰の法案（議案の記録 state/gian.json にだけ残し、保管用ファイルには無い）も、collect と同じに重ねる
 * （人が書いた動きの写しを、法案の実際の経過に合わせたまま作り直す。作り直したあとも reclassify --check を通る）
 */
function rebuildLatest(dryRun: boolean): number {
  const file = join(DATA_DIR, 'updates/latest.json');
  const latest = readJson<UpdatesFile>(file, { generatedAt: '', items: [] });
  const curated = readJson<UpdatesFile>(join(DATA_DIR, 'updates/curated.json'), { generatedAt: '', items: [] }).items;
  const now = new Date();
  // 保管用ファイルの項目は、そのときの規則で分類したままなので、いまの規則を当ててから戻す
  const defs = classifyDefs();
  const gian = readJson<CollectorState['gian']>(join(DATA_DIR, 'state/gian.json'), {});
  const grants = grantsById(storedGrants()?.items ?? []);
  const held = [...reclassify(latest.items, defs, { grants }).items, ...hiddenBills(gian, new Set(latest.items.map(i => i.id)))];
  const r = rebuildFromArchive(held, curated, reclassify(readArchive(DATA_DIR), defs, { grants }).items, now);
  const before = new Set(latest.items.map(i => i.id));
  const after = new Set(r.items.map(i => i.id));
  const back = r.items.filter(i => !before.has(i.id));
  for (const i of [...back].sort((a, b) => b.importance - a.importance).slice(0, 15)) console.log(`  ＋ ${String(i.importance).padStart(3)}  ${i.date}  ${i.title.slice(0, 50)}`);
  console.log(`\n  一覧 ${latest.items.length}件 → ${r.items.length}件（戻したもの ${back.length}件、外したもの ${latest.items.filter(i => !after.has(i.id)).length}件）`);
  if (dryRun) { console.log('  --dry-run のため、書き出していません。'); return 0; }
  writeJson(file, { generatedAt: latest.generatedAt || now.toISOString(), items: r.items } satisfies UpdatesFile);
  writeJson(join(DATA_DIR, 'briefing.json'), buildBriefing(r.items, readJson<Briefing | null>(join(DATA_DIR, 'briefing.json'), null), now));
  return 0;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    only: { type: 'string' }, 'dry-run': { type: 'boolean', default: false }, check: { type: 'boolean', default: false }, 'no-enrich': { type: 'boolean', default: false }, 'max-failures': { type: 'string' },
    models: { type: 'string' }, limit: { type: 'string' }, out: { type: 'string' },
    force: { type: 'boolean', default: false }, full: { type: 'boolean', default: false }, year: { type: 'string' }, model: { type: 'string' },
    from: { type: 'string' }, 'as-of': { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false }
  }
});
const flags: CommandFlags & DatasetFlags = { dryRun: values['dry-run'], force: values.force, full: values.full, only: values.only, limit: values.limit, year: values.year, model: values.model, out: values.out, from: values.from, asOf: values['as-of'] };

/** コマンドを1つ動かして、終了コードを返す */
async function run(command: string, rest: string[]): Promise<number> {
  if (command === 'collect') return collect({ only: values.only?.split(',').map(s => s.trim()).filter(Boolean), dryRun: values['dry-run'], enrich: !values['no-enrich'] });
  if (command === 'health') {
    const max = Number(values['max-failures'] ?? 6);
    if (!Number.isInteger(max) || max < 1) { console.error('--max-failures は1以上の整数で指定してください。'); return 2; }
    return checkHealth(max);
  }
  if (command === 'reclassify') return reclassifyLatest(values['dry-run'], values.check);
  if (command === 'rebuild') return rebuildLatest(values['dry-run']);
  if (command === 'fill-kakugi') return fillKakugi(values['dry-run'], values.from);
  if (command === 'radicals') return radicals(values['dry-run'], values.check);
  if (command === 'compare') {
    const models = (values.models ?? 'claude-haiku-5-5,claude-sonnet-5-5').split(',').map(m => m.trim()).filter(Boolean);
    const limit = Number(values.limit ?? 10);
    if (models.length < 1 || !Number.isInteger(limit) || limit < 1 || limit > 50) { console.error('--models はカンマ区切り、--limit は1〜50の整数で指定してください。'); return 2; }
    return compare(models, limit, values.out ?? 'compare-report.md');
  }
  if (command === 'discover') return discover(rest);
  if (command === 'sources') {
    for (const s of allSources()) console.log(`${s.id.padEnd(12)} ${s.kind.padEnd(5)} ${s.name}  ${s.url}`);
    return 0;
  }
  const code = (await runDatasetCommand(command, rest, flags)) ?? (await runDeriveCommand(command, rest, flags));
  if (code === undefined) { console.error(`知らないコマンドです: ${command}\n\n${HELP}`); return 2; }
  return code;
}

const [command, ...rest] = positionals;
if (values.help || !command) console.log(HELP);
else {
  try {
    process.exitCode = await run(command, rest);
  } catch (e) {
    // 人が書いたファイルと設定の書きまちがいは、プログラムの不具合ではない。どこで止まったかの跡は出さず、わけだけを言う
    const title = e instanceof HandFileError ? '人が書いたファイルを読めません' : e instanceof SettingError ? '設定を使えません' : '';
    if (!(e instanceof Error) || !title) throw e;
    console.error(`  ${e.message}`);
    if (env('GITHUB_ACTIONS')) console.log(`::error title=${title}::${e.message.replace(/\r?\n/g, ' ')}`);
    process.exitCode = 1;
  }
}

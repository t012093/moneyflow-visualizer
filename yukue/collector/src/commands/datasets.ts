import { resolve } from 'node:path';
import { DATA_DIR } from '../config.ts';
import { importCatalog } from '../datasets/catalog.ts';
import { DATASETS, openEnv, runDataset } from '../datasets/record.ts';
import { importRs, importRsFrom } from '../datasets/rs-import.ts';
import { politeClient, type CommandFlags, type CommandResult } from './shared.ts';

/**
 * まとまったデータの取り込み（行政事業レビュー、国のデータの目録）。
 * 毎日の collect とは別に、週に1回ほど実行する。結果は runs/datasets.json に残る。
 */
export const DATASET_HELP = `
  node src/cli.ts rs [--year 年度] [--force] [--from フォルダー [--as-of 日付]] [--dry-run]
      行政事業レビュー（事業ごとの予算・執行・支出先）の CSV を取り込み、yukue/data/rs に書き出す
      元のファイルが前回から変わっていなければ、作り直さない（週に1回ほど）
        --year     レビューシートの年度（既定は日本時間の今年。手元にその年度のデータがなく、取れなければ前の年。--from のときはファイル名から）
        --force    変わっていなくても作り直す
        --from     サイトの「CSVデータ」のページからブラウザーで保存した4つの ZIP を置いたフォルダーから作る（ZIP は取りに行かない）
        --as-of    --from のときの、元のファイルの日付（YYYY-MM-DD。既定は ZIP の中の CSV の更新日）
        --dry-run  書き出さずに、件数と合計だけ表示する
      サイトがファイルを渡してくれなかったときは、終了コード 3 で終わる

  node src/cli.ts catalog [--full] [--dry-run]
      e-Govデータポータルの目録（国のデータセットの一覧）を取り込み、yukue/data/catalog/datasets.json に書き出す
      ふだんは新しく更新された分だけを読んで、手元の目録に重ねる
        --full     全件を読み直す（ポータルから消えたデータセットが目録から外れるのは、このときだけ）
        --dry-run  書き出さずに、結果だけ表示する
`;

/** rs だけの指定（cli.ts が読んで渡す） */
export interface DatasetFlags extends CommandFlags {
  from?: string;
  asOf?: string;
}

export async function runDatasetCommand(command: string, args: string[], flags: DatasetFlags): CommandResult {
  if (command !== 'rs' && command !== 'catalog') return undefined;
  if (args.length) {
    console.error(`${command} に余分な指定があります: ${args.join(' ')}`);
    return 2;
  }
  if (command === 'rs') {
    let year: number | undefined;
    if (flags.year !== undefined) {
      year = Number(flags.year);
      if (!/^\d{4}$/.test(flags.year) || year < 2000 || year > 2100) {
        console.error('--year は西暦の4桁で指定してください（例：--year 2026）。');
        return 2;
      }
    }
    if (flags.asOf !== undefined && flags.from === undefined) {
      console.error('--as-of は --from といっしょに使います。');
      return 2;
    }
    if (flags.asOf !== undefined && !isDate(flags.asOf)) {
      console.error('--as-of は YYYY-MM-DD の形の日付で指定してください（例：--as-of 2026-11-27）。');
      return 2;
    }
    if (flags.from !== undefined && !flags.from.trim()) {
      console.error('--from には、ZIP を置いたフォルダーを指定してください。');
      return 2;
    }
    const env = openEnv(DATA_DIR, politeClient);
    console.log(`  ${DATASETS.rs.name}`);
    const from = flags.from;
    if (from !== undefined) {
      return runDataset(env, DATASETS.rs, flags.dryRun, () => importRsFrom(env, { folder: resolve(from), year, asOf: flags.asOf, dryRun: flags.dryRun }));
    }
    return runDataset(env, DATASETS.rs, flags.dryRun, () => importRs(env, { year, force: flags.force, dryRun: flags.dryRun }));
  }
  if (flags.from !== undefined || flags.asOf !== undefined) {
    console.error('--from と --as-of は rs だけの指定です。');
    return 2;
  }
  const env = openEnv(DATA_DIR, politeClient);
  console.log(`  ${DATASETS.catalog.name}`);
  return runDataset(env, DATASETS.catalog, flags.dryRun, () => importCatalog(env, { full: flags.full, dryRun: flags.dryRun }));
}

/** YYYY-MM-DD の形で、実在する日付か */
function isDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

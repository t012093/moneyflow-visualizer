import { DATA_DIR } from '../config.ts';
import { importCatalog } from '../datasets/catalog.ts';
import { DATASETS, openEnv, runDataset } from '../datasets/record.ts';
import { importRs } from '../datasets/rs-import.ts';
import { politeClient, type CommandFlags, type CommandResult } from './shared.ts';

/**
 * まとまったデータの取り込み（行政事業レビュー、国のデータの目録）。
 * 毎日の collect とは別に、週に1回ほど実行する。結果は runs/datasets.json に残る。
 */
export const DATASET_HELP = `
  node src/cli.ts rs [--year 年度] [--force] [--dry-run]
      行政事業レビュー（事業ごとの予算・執行・支出先）の CSV を取り込み、yukue/data/rs に書き出す
      元のファイルが前回から変わっていなければ、作り直さない（週に1回ほど）
        --year     レビューシートの年度（既定は日本時間の今年。まだ公開されていなければ前の年）
        --force    変わっていなくても作り直す
        --dry-run  書き出さずに、件数と合計だけ表示する

  node src/cli.ts catalog [--full] [--dry-run]
      e-Govデータポータルの目録（国のデータセットの一覧）を取り込み、yukue/data/catalog/datasets.json に書き出す
      ふだんは新しく更新された分だけを読んで、手元の目録に重ねる
        --full     全件を読み直す（ポータルから消えたデータセットが目録から外れるのは、このときだけ）
        --dry-run  書き出さずに、結果だけ表示する`;

export async function runDatasetCommand(command: string, args: string[], flags: CommandFlags): CommandResult {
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
    const env = openEnv(DATA_DIR, politeClient);
    console.log(`  ${DATASETS.rs.name}`);
    return runDataset(env, DATASETS.rs, flags.dryRun, () => importRs(env, { year, force: flags.force, dryRun: flags.dryRun }));
  }
  const env = openEnv(DATA_DIR, politeClient);
  console.log(`  ${DATASETS.catalog.name}`);
  return runDataset(env, DATASETS.catalog, flags.dryRun, () => importCatalog(env, { full: flags.full, dryRun: flags.dryRun }));
}

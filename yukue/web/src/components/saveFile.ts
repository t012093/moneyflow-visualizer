/**
 * 設定・ウォッチ・申請の準備の記録を、ファイルに保存する（ブラウザーのダウンロード）。
 * マイページの「ファイルに保存」、保存できていないときの「ファイルに保存」（components/Unsaved.tsx）、
 * 画面が出せなくなったときの控え（components/ShellBoundary.tsx）が使う。ファイルの形は lib/backup.ts。
 */
import { backupFileName, makeBackup, type BackupData } from '../lib/backup.ts';
import { todayJst } from '../lib/dates.ts';

/** 保存したファイルの名前を返す。保存できなければ null */
export function saveBackupFile(d: BackupData, now: Date): string | null {
  try {
    const name = backupFileName(todayJst(now));
    const url = URL.createObjectURL(new Blob([JSON.stringify(makeBackup(d, now), null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return name;
  } catch {
    return null;
  }
}

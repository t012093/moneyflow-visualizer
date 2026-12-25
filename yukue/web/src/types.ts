/** 収集システムと共有するデータの型（正本は yukue/shared/types.ts）。 */
import type {
  JGrant as JGrantData,
  JGrantsFile as JGrantsFileData,
  Program as ProgramData,
  UpdateItem as UpdateItemData,
  UpdatesFile as UpdatesFileData
} from '../../shared/types.ts';

export type * from '../../shared/types.ts';

/** 締切の時刻を過ぎたものに、画面が付ける印。データには無い */
export interface Timed {
  /**
   * 締切の時刻を過ぎた（「12月25日 15時まで」の、25日の15時から）。model を作るときに付ける（lib/timeUp.ts）。
   * 締切の日のうちでも、締切の次の日と同じに扱う（読むのは lib/find.ts の isTimeUp）
   */
  timeUp?: true;
}

/** 人が確かめた制度・政策の動き・Jグランツの補助金（データの形は shared/types.ts）に、画面が付ける印を足したもの */
export interface Program extends ProgramData, Timed {}
export interface UpdateItem extends UpdateItemData, Timed {}
export interface JGrant extends JGrantData, Timed {}
export interface UpdatesFile extends Omit<UpdatesFileData, 'items'> {
  items: UpdateItem[];
}
export interface JGrantsFile extends Omit<JGrantsFileData, 'items'> {
  items: JGrant[];
}

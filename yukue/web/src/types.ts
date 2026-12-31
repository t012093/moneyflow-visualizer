/** 収集システムと共有するデータの型（正本は yukue/shared/types.ts）。 */
import type { Program as ProgramData } from '../../shared/types.ts';

export type * from '../../shared/types.ts';

/** 人が確かめた制度（データの形は shared/types.ts）に、画面が付ける印を足したもの */
export interface Program extends ProgramData {
  /**
   * 締切の日のうちに、締切の時刻を過ぎた（「12月25日 15時まで」の、25日の15時から）。データには無く、model を作るときに付ける
   * （lib/timeUp.ts）。締切の次の日と同じに扱う（lib/find.ts の dueOf）
   */
  timeUp?: true;
}

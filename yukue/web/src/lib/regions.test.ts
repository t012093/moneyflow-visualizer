/** 都道府県と地方の名前（yukue/shared/regions.ts）。画面とAIの道具（server）が、同じものを使う */
import { describe, expect, it } from 'vitest';
import { coresInTitle, inArea, isPartialArea, PREFS, prefCore, prefsOf, REGION_CHOICES, regionOf } from '../../../shared/regions.ts';

describe('都道府県と地方の名前', () => {
  it('都道府県は47。「都」「府」「県」が無くても読む（「北海道」は、そのまま）', () => {
    expect(new Set(PREFS).size).toBe(47);
    expect(PREFS.map(prefCore).filter(c => /[都府県]$/.test(c) && c !== '京都')).toEqual([]);
    for (const p of PREFS) {
      expect(prefsOf(p), p).toEqual([p]);
      expect(prefsOf(prefCore(p)), p).toEqual([p]);
      expect(regionOf(p), p).toBe('');
    }
    expect([prefCore('北海道'), prefCore('京都府'), prefCore('東京都')]).toEqual(['北海道', '京都', '東京']);
  });

  it('地方の名前は、そこに入る都道府県（北から）。「地方」「地域」「圏」や「・」が付いても、付かなくても', () => {
    for (const [word, name, prefs] of [
      ['東北', '東北', '青森県 岩手県 宮城県 秋田県 山形県 福島県'],
      ['東北地方', '東北', '青森県 岩手県 宮城県 秋田県 山形県 福島県'],
      ['関西', '関西', '滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県'],
      ['近畿地方', '近畿', '滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県'],
      ['関東エリア', '関東', '茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県'],
      ['首都圏', '首都圏', '茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 山梨県'],
      ['東京圏', '東京圏', '埼玉県 千葉県 東京都 神奈川県'],
      ['1都3県', '1都3県', '埼玉県 千葉県 東京都 神奈川県'],
      ['１都３県', '1都3県', '埼玉県 千葉県 東京都 神奈川県'],
      ['九州', '九州', '福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県'],
      ['九州沖縄', '九州・沖縄', '福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県'],
      ['中国', '中国地方', '鳥取県 島根県 岡山県 広島県 山口県'],
      ['中国・四国地方', '中国・四国', '鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県']
    ] as const) {
      expect(regionOf(word), word).toBe(name);
      expect(prefsOf(word).join(' '), word).toBe(prefs);
    }
    // 北海道は、地方でも都道府県でもある
    expect([regionOf('北海道地方'), prefsOf('北海道地方')]).toEqual(['', ['北海道']]);
  });

  it('地方の名前ではないことばは、読まない（市区町村の名前・国の名前・ほかの語の一部）', () => {
    for (const word of ['', '全国', '堺市', '大阪市', '大阪府堺市', '東北大学', '関西国際空港', '地方', '圏', '韓国', '日本', '京']) expect([regionOf(word), prefsOf(word)], word).toEqual(['', []]);
  });

  it('一覧でえらべる地方は、どの都道府県も1つずつに入る（北海道は、都道府県として）', () => {
    expect(REGION_CHOICES.map(regionOf)).toEqual(REGION_CHOICES);
    expect(['北海道', ...REGION_CHOICES.flatMap(prefsOf)].sort()).toEqual([...PREFS].sort());
  });

  it('対象地域の記録に、聞かれた地域が入っているか。地方の名前なら、その中のどれか1つでも', () => {
    for (const [recorded, asked, want] of [
      ['大阪府', '大阪府', true],
      ['大阪府', '大阪', true],
      ['大阪府', '関西', true],
      ['大阪府', '九州', false],
      ['東京都', '京都', false],
      ['京都府 / 滋賀県', '滋賀', true],
      ['北海道・宮城県・茨城県など15地域', '東北', true],
      ['北海道・宮城県・茨城県など15地域', '四国', false],
      // 記録のほうが地方の名前でも
      ['関東・甲信越地方', '東京都', true],
      ['関東・甲信越地方', '大阪府', false],
      // どこからでも申し込めるものは、「全国」と聞かれたときだけ（呼ぶ側が分けて数える）
      ['全国', '大阪府', false],
      ['全国', '全国', true],
      ['大阪府', '全国', false],
      // ひとまとまりの、ほかの名前は、そのまま聞かれたら
      ['その他の地域', 'その他の地域', true],
      ['その他の地域', '東京都', false],
      ['', '東京都', false],
      [null, '東京都', false]
    ] as const)
      expect(inArea(recorded, asked), `${recorded}：${asked}`).toBe(want);
  });

  it('題に名前のある都道府県。関係のない語の途中は数えない（「東京都」の「京都」）', () => {
    for (const [title, asked, want] of [
      ['京都市企業立地促進制度補助金', '京都府', '京都'],
      ['京都型グローバル・ニッチ・トップ企業育成補助金', '関西', '京都'],
      ['東京都の施設の補助金', '京都府', ''],
      ['東京都の施設の補助金', '東京', '東京'],
      ['大阪・兵庫の事業者向け', '関西', '大阪 兵庫'],
      ['大阪府の補助金', '全国', ''],
      ['大阪府の補助金', '堺市', '']
    ] as const)
      expect(coresInTitle(title, asked).join(' '), `${title}：${asked}`).toBe(want);
  });

  it('対象地域の名前が、一部しか記録に無いもの', () => {
    for (const [area, want] of [['北海道・宮城県・茨城県など15地域', true], ['北海道・宮城県', false], ['全国', false], ['', false], [null, false]] as const) expect(isPartialArea(area), String(area)).toBe(want);
  });
});

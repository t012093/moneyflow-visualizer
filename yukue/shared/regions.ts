/**
 * 都道府県と地方の名前と、Jグランツの補助金の「対象地域」の記録の読み方。
 * 画面（「制度をさがす」の一覧・「AIに聞く」・設定の選択肢）とAIのサーバーの道具が、同じものを使う。どれも純粋な関数。
 */

import { foldText, hasWord } from './words.ts';

/** どの地域からも申し込めるものの、記録の書き方 */
export const NATION = '全国';

/** 都道府県（北から） */
export const PREFS: readonly string[] =
  '北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県'.split(
    ' '
  );

/** 都道府県の名前から「都」「府」「県」を外したもの（「京都府」→「京都」。「北海道」はそのまま） */
export const prefCore = (pref: string): string => pref.replace(/[都府県]$/, '');

/**
 * 地方の名前（「／」で、ほかの呼び方）と、そこに入る都道府県。「中国」だけだと国の名前なので、「地方」を付けて言う。
 * 入れる県に幅のある名前もある（北陸に新潟県、近畿に三重県を入れることがある）ので、答えと道具では、どの都道府県として見たかも言う
 * （一覧では、行ごとに対象の地域が出る）
 */
const REGIONS: ReadonlyMap<string, { name: string; prefs: readonly string[] }> = new Map(
  [
    '東北 > 青森 岩手 宮城 秋田 山形 福島',
    '北東北 > 青森 岩手 秋田',
    '南東北 > 宮城 山形 福島',
    '関東 > 茨城 栃木 群馬 埼玉 千葉 東京 神奈川',
    '北関東 > 茨城 栃木 群馬',
    '南関東／東京圏／1都3県／一都三県 > 埼玉 千葉 東京 神奈川',
    '首都圏 > 茨城 栃木 群馬 埼玉 千葉 東京 神奈川 山梨',
    '関東・甲信越 > 茨城 栃木 群馬 埼玉 千葉 東京 神奈川 新潟 山梨 長野',
    '甲信越 > 新潟 山梨 長野',
    '北陸 > 富山 石川 福井',
    '東海 > 岐阜 静岡 愛知 三重',
    '東海・北陸 > 富山 石川 福井 岐阜 静岡 愛知 三重',
    '中部 > 新潟 富山 石川 福井 山梨 長野 岐阜 静岡 愛知',
    '近畿／関西 > 滋賀 京都 大阪 兵庫 奈良 和歌山',
    '京阪神 > 京都 大阪 兵庫',
    '中国地方 > 鳥取 島根 岡山 広島 山口',
    '山陰 > 鳥取 島根',
    '山陽 > 岡山 広島 山口',
    '四国 > 徳島 香川 愛媛 高知',
    '中国・四国／中四国 > 鳥取 島根 岡山 広島 山口 徳島 香川 愛媛 高知',
    '九州 > 福岡 佐賀 長崎 熊本 大分 宮崎 鹿児島',
    '九州・沖縄 > 福岡 佐賀 長崎 熊本 大分 宮崎 鹿児島 沖縄'
  ].flatMap(row => {
    const [names = '', cores = ''] = row.split(' > ');
    const prefs = PREFS.filter(p => cores.split(' ').includes(prefCore(p)));
    return names.split('／').map(name => [regionKey(name), { name, prefs }] as const);
  })
);

/** 地方の名前の書き方のちがいをそろえる：「東北地方」「関東圏」「九州・沖縄」→「東北」「関東」「九州沖縄」 */
function regionKey(word: string): string {
  const w = word.normalize('NFKC').replace(/[・、\s]/g, '');
  return w.replace(/(?<=..)(?:地方|地域|エリア|(?<!首都|東京)圏)$/, '');
}

/** 地方の名前なら、その言い方（「東北地方」→「東北」、「中国」→「中国地方」）。地方の名前でなければ '' */
export const regionOf = (word: string): string => REGIONS.get(regionKey(word))?.name ?? '';

/** 地域の名前が指す都道府県（北から）：「京都」「京都府」→ 京都府、「関西」「近畿地方」→ 6つの府県。どちらでもなければ空 */
export function prefsOf(word: string): readonly string[] {
  const w = word.normalize('NFKC').trim();
  // 「北海道地方」も、北海道
  const one = PREFS.find(p => p === w || prefCore(p) === w || p === regionKey(w));
  return one ? [one] : (REGIONS.get(regionKey(w))?.prefs ?? []);
}

/** 一覧を地域で絞るときに、えらべるようにしておく地方（北から） */
export const REGION_CHOICES: readonly string[] = ['東北', '関東', '甲信越', '北陸', '東海', '近畿', '中国地方', '四国', '九州・沖縄'];

/** 対象地域は「東京都 / 神奈川県」のように並ぶことがあるので、1つずつに分ける */
export function areaParts(area: string | null | undefined): string[] {
  return (area ?? '')
    .split(/[/／、,，]/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * 対象地域の記録に出てくる、地域の名前。収集システムは、いくつもの地域を「東京都・神奈川県」「北海道・宮城県・茨城県など15地域」と書く
 * （5つ以上は、はじめの3つの名前だけが残る）ので、都道府県が並んだものは1つずつに分ける。「関東・甲信越地方」のような1つの名前は、そのまま
 */
export function areaNames(area: string | null | undefined): string[] {
  return areaParts(area).flatMap(part => {
    const names = part.replace(/など\d+地域$/, '').split('・');
    return names.every(n => PREFS.includes(n)) ? names : [part];
  });
}

/**
 * 対象地域の記録 recorded に、地域 asked（「大阪府」「関西」「全国」）が入っているか。地方の名前は、その中の都道府県のどれか1つでも入っていれば。
 * 記録が「全国」のものは、「全国」と聞かれたときだけ（どこからでも申し込めることは、呼ぶ側が分けて数える）
 */
export function inArea(recorded: string | null | undefined, asked: string): boolean {
  const names = areaNames(recorded);
  if (names.includes(asked)) return true;
  const prefs = prefsOf(asked);
  return prefs.length > 0 && names.some(n => prefsOf(n).some(p => prefs.includes(p)));
}

/**
 * 題 title に名前のある、地域 asked（都道府県・地方）の中の都道府県。題に書いてある形で（「京都市企業立地…」の「京都」）。
 * 関係のない語の途中（「東京都」の「京都」）は数えない。市区町村の補助金の多くは、対象地域が「全国」と記録されているので、題で見分ける
 */
export const coresInTitle = (title: string, asked: string): string[] => {
  const text = foldText(title);
  return prefsOf(asked)
    .map(prefCore)
    .filter(core => hasWord(text, foldText(core)));
};

/** 対象地域の名前が、一部しか記録に無いもの（「北海道・宮城県・茨城県など15地域」）か。聞かれた地域が入っているかは、記録からは分からない */
export const isPartialArea = (area: string | null | undefined): boolean => /など\d+地域/.test(area ?? '');

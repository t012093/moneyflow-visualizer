/**
 * かんたん応答の、せまい読み方：質問が、その規則の知っていることばだけでできているか。
 * ほかに何か（「東京都」「省エネ」「持続化補助金」「ウォッチして」）があれば、その規則では答えず、ほかの規則に任せる
 * （chat/dues.ts・chat/bills.ts・chat/asks.ts の ownDataAsk）。略した名前の見分け（shortFor。chat/bills.ts・chat/sides.ts）も、ここ
 */

/** どの質問にあってもよいことば（たずねることば・助詞） */
const FILL =
  '(?:いくつ|いる|いく|くる|来る|なる|する|される|られる|迎える|むかえる|終わる|おわる|終了|もの|やつ|件|一覧|リスト|予定|(?:いま|今)(?=受付|の|$)|受付中|募集中|ありますか|ある|あり|ますか|ます|教えて|おしえて|知りたい|見せて|みせて|ください|下さい|お願い|何件|何本|何個|何時|何|なに|どれ|どんな|どの|全部|ぜんぶ|すべて|順番?|並べて|ですか|です|まで|から|は|が|の|を|に|で|も|と|って|か|ね|よ|な|日)';

/** rest が、words（正規表現の部分）と、どの質問にあってもよいことばだけか */
export const only = (rest: string, ...words: string[]): boolean => !rest.replace(new RegExp([...words, FILL].join('|'), 'g'), '');

/** 質問を、数字と英字を半角にし、空白と句読点を除いた形に */
export const plain = (typed: string): string => typed.normalize('NFKC').replace(/[\s?!。、,]/g, '');

/** 略した名前か（「公選法」と「公職選挙法」、「小規模持続化補助金」と「小規模事業者持続化補助金」）：はじめの字が同じで、short の字が、name の中に同じ順にある */
export const shortFor = (short: string, name: string): boolean => name[0] === short[0] && [...name].reduce((i, c) => (c === short[i] ? i + 1 : i), 0) === short.length;

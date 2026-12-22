import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { buildBriefing } from '../src/store.ts';
import { themeOf } from '../src/classify.ts';
import { rederiveCaseItem } from '../src/sources/pubcomment.ts';
import { classifyDefs } from '../src/sources/registry.ts';
import { classifyFor } from '../src/sources/rss.ts';

/*
 * 種類・段階・分野は、その発表のことばが言うときだけ付ける（2026年12月の第3回の見直しの指摘）。
 * 題は、どれも集めた一覧（yukue/data/updates）にある発表のもの。発表元の加点は、その情報源の登録（registry.ts）のまま
 */

const defs = classifyDefs();
/** 情報源の登録（発表元・加点）を使って、題を読む */
const read = (source: string, title: string, summary = '') => {
  const def = defs.get(source);
  assert.ok(def, source);
  return classifyFor(def, title, summary);
};
/** 種類・段階の呼び名・分野 */
const kind = (source: string, title: string, summary = '') => {
  const c = read(source, title, summary);
  return [c.type, c.stage?.label ?? null, c.theme];
};

test('決算：金融庁が出す銀行の決算の概要は、国の予算・決算ではない。国の決算は、これまでどおり予算の「決算」', () => {
  for (const title of ['主要行等の令和8年9月期決算の概要について公表しました。', '地域銀行の令和8年9月期決算の概要について公表しました。']) {
    assert.deepEqual(kind('fsa', title), ['news', null, 'other'], title);
    assert.ok(read('fsa', title).importance < 45, `${title}：きょうの3件の候補（重要度45以上）にしない`);
  }
  assert.deepEqual(kind('mhlw', '令和7年度決算の概要'), ['budget', '決算', 'whole'], '各府省の決算');
  assert.deepEqual(kind('mhlw', '決算に関する情報（年金特別会計）'), ['budget', '決算', 'whole'], '特別会計の決算');
  assert.deepEqual(kind('mof', '令和7年度決算の説明'), ['budget', '決算', 'whole'], '財務省の決算の説明');
  assert.deepEqual(kind('jbaudit', '「令和7年度決算検査報告」の本文を掲載しました。'), ['budget', '決算', 'whole'], '会計検査院の、国の決算の検査報告');
  assert.deepEqual(kind('digital', '令和7年度決算「国の債権に係る情報の公表」および「政策ごとの決算との対応について」を掲載しました'), ['budget', '決算', 'whole']);
});

test('決算：銀行の決算の概要は、きょうの3件の先頭に来ない（来ていたのは、予算の決算として重要度63だったから）', () => {
  const at = (id: string, source: string, title: string): UpdateItem => {
    const c = read(source, title);
    return { id, date: '2026-12-15', type: c.type, theme: c.theme, title, summary: '', ministry: defs.get(source)!.ministry, links: [], sourceId: source, firstSeen: '2026-12-15T00:00:00.000Z', importance: c.importance, enriched: 'rules', ...(c.stage ? { stage: c.stage } : {}) };
  };
  const items = [
    at('fsa:451ad388f9fc', 'fsa', '主要行等の令和8年9月期決算の概要について公表しました。'),
    at('mhlw:1ece4c026815', 'mhlw', '令和7年度決算の概要')
  ];
  const b = buildBriefing(items, null, new Date('2026-12-16T22:00:00Z'));
  assert.deepEqual(b.items.map(i => i.id), ['mhlw:1ece4c026815']);
});

test('取りまとめ：統計や調べた結果、フォローアップの結果をまとめたことは、決めたことではない（制度・決定にしない）', () => {
  assert.deepEqual(kind('mlitpress', '「国土交通省直轄工事等契約関係資料」の公表 ～令和8年度版(令和7年度実績)について取りまとめを行いました～'), ['news', null, 'infra']);
  assert.deepEqual(kind('mlitpress', '国土交通省のインフラ長寿命化に関する取組状況を取りまとめました ～インフラ長寿命化計画（行動計画）のフォローアップ結果～'), ['news', null, 'infra']);
  for (const title of ['「国土交通省直轄工事等契約関係資料」の公表 ～令和8年度版(令和7年度実績)について取りまとめを行いました～', '国土交通省のインフラ長寿命化に関する取組状況を取りまとめました ～インフラ長寿命化計画（行動計画）のフォローアップ結果～']) {
    assert.ok(read('mlitpress', title).importance < 45, `${title}：決定の加点をしない`);
  }
  // 会の取りまとめは、会の名前で制度。ただ、まとめたことだけでは段階を付けない
  assert.deepEqual(kind('mhlw', '〇〇検討会の議論の取りまとめについて'), ['system', '検討', 'social'], '検討会は、これまでどおり検討');
  assert.deepEqual(kind('mhlw', '社会保障審議会〇〇部会の中間とりまとめを公表しました'), ['system', null, 'social']);
  // 決めた・策定したと書いてあれば、これまでどおり決定
  assert.equal(read('mof', '「マネロン・テロ資金供与・拡散金融対策の推進に関する基本方針」を改訂しました（令和8年11月19日）').stage?.label, '決定');
  assert.equal(read('env', '日・インド間の二国間クレジット制度（JCM）の詳細規則（Operational Manual）を策定しました').stage?.label, '決定');
});

test('補助金：選んだ相手を決めた発表は採択。サービスや運動に加わる事業者の募集は、補助金の公募ではない', () => {
  assert.deepEqual(kind('mhlw', '「生涯現役地域づくり環境整備事業（令和8年度開始分・第2次募集）」の実施団体候補を決定').slice(0, 2), ['grant', '採択']);
  assert.deepEqual(kind('mhlw', '「生涯現役地域づくり環境整備事業（令和8年度開始分・第2次募集）」の実施団体を決定する予定').slice(0, 2), ['grant', '公募中'], '決める予定は、まだ採択ではない');
  // 選ぶことが、あとに続く公募の中身にすぎない題は、まだ受け付けている（公の文書の言い回し。rs/detail/042.json の「洋上風力発電の事業者選定に係る公募評価支援業務」）
  assert.deepEqual(kind('env', '令和9年度〇〇事業の実施事業者の選定に係る公募について').slice(0, 2), ['grant', '公募中']);
  assert.deepEqual(kind('mhlw', '〇〇モデル事業の委託先の選定に係る企画競争（公募）の実施について').slice(0, 2), ['grant', '公募中']);
  assert.deepEqual(kind('env', '〇〇事業の実施事業者の選定に関する公募について').slice(0, 2), ['grant', '公募中']);
  assert.deepEqual(kind('env', '〇〇事業の補助事業者の選定を行う公募について').slice(0, 2), ['grant', '公募中']);
  assert.deepEqual(kind('env', '〇〇事業の事業者選定公募について').slice(0, 2), ['grant', '公募中']);
  // 公募・企画競争を、選定のすぐあとか「について」のあとのかっこに書く題も、その選定のための公募
  assert.deepEqual(kind('env', '〇〇事業の実施事業者の選定について（公募）').slice(0, 2), ['grant', '公募中']);
  assert.deepEqual(kind('env', '〇〇事業の実施事業者の選定（公募）について').slice(0, 2), ['grant', '公募中']);
  assert.deepEqual(kind('env', '〇〇事業の実施事業者の選定（公募）について（第2回）').slice(0, 2), ['grant', '公募中']);
  assert.deepEqual(kind('env', '〇〇事業の実施事業者の選定（公募）（第2回）について').slice(0, 2), ['grant', '公募中']);
  // そのかっこのすぐあとに結果のことばがあれば、選んだ相手の知らせ。公募中とは言わない（採択のまま）。あいだに回のかっこが1つ入っても同じ
  for (const title of [
    '〇〇事業の実施事業者の選定（公募）結果について', '〇〇事業の実施事業者の選定（公募）の結果を公表します', '〇〇事業の補助事業者の決定（公募）結果',
    '〇〇事業の実施事業者の選定（公募）について（結果）', '〇〇事業の実施事業者の選定について（公募）（結果）', '〇〇事業の実施事業者の選定について（公募結果）',
    '〇〇事業の実施事業者の選定（公募）（第2回）結果', '〇〇事業の実施事業者の選定（公募）（第2回）の結果について'
  ]) assert.deepEqual(kind('env', title).slice(0, 2), ['grant', '採択'], title);
  // 選定と言わない公募の結果も、かっこを閉じたすぐあとの結果は、受け付けているのではない（「〇〇事業の実施事業者の公募結果について」と同じ）
  assert.deepEqual(kind('env', '〇〇事業の実施事業者の公募結果について').slice(0, 2), ['grant', null]);
  for (const title of [
    '〇〇事業（公募）の結果について', '〇〇事業（公募）結果', '令和8年度〇〇補助金（第2次募集）の結果について',
    // 回のかっこが1つ入る題と、結果をかっこに入れた題も同じ
    '〇〇事業（公募）（第2回）結果', '〇〇事業の公募（結果）', '〇〇事業の実施事業者の公募（結果）について'
  ]) {
    assert.deepEqual(kind('env', title).slice(0, 2), ['grant', null], title);
  }
  // 「を」で決めたことを言う題のかっこは、選んだやり方（rs/detail/002.json の「選定委員会による審査等を経て事業者を決定（公募）」）。採択のまま
  assert.deepEqual(kind('env', '〇〇事業の補助事業者を決定（公募）').slice(0, 2), ['grant', '採択']);
  assert.deepEqual(kind('digital', '令和9年度ガバメントクラウドにおける地方公共団体への窓口DXSaaS提供事業者の募集を開始しました').slice(0, 2), ['news', null], 'サービスを出す事業者の募集');
  assert.deepEqual(kind('maff', '「花一輪運動」に参画する事業者の募集について').slice(0, 2), ['news', null], '運動に加わる事業者の募集');
  // 事業の担い手を募るもの・補助事業者の募集は、これまでどおり公募
  assert.deepEqual(kind('env', '令和8年度〇〇モデル事業の実施事業者の募集について').slice(0, 2), ['grant', '公募中']);
  assert.deepEqual(kind('env', '令和8年度〇〇設備導入支援の補助事業者の募集について').slice(0, 2), ['grant', '公募中']);
  assert.deepEqual(kind('env', '令和8年度特定外来生物防除等対策事業（交付金）の追加公募（二次公募）について').slice(0, 2), ['grant', '公募中']);
});

test('募集の終わり：題の頭の【終了】は、その募集が終わった印。制度が始まった（開始）とも、公募中とも言わない', () => {
  const title = '【終了】令和8年度「病院情報システム等の刷新に向けた協議会」の構成員の追加募集（分科会C）を開始しました';
  assert.deepEqual(kind('digital', title).slice(0, 2), ['system', null]);
  assert.equal(read('digital', title).importance, 40, '開始の加点をしない');
  assert.equal(kind('digital', title.replace('【終了】', ''))[1], '開始', '印がなければ、これまでどおり');
  assert.deepEqual(kind('env', '【終了】令和8年度〇〇補助金の公募について').slice(0, 2), ['grant', null], '補助金の公募も、終わった印があれば公募中とは言わない');
});

test('分野：発表元のおもな分野を、話題の分からない発表に付けない（総務省・財務省・環境省・国土交通省）', () => {
  // 総務省：通信・放送・電波・AI・サイバーの発表は、地方ではない
  for (const title of ['フロンティアAI時代の通信事業におけるデータの保護・セキュリティの在り方に関する検討会（第5回）', '巧妙化・複雑化するサイバー攻撃への対策の在り方に関する検討会（第5回）', '周波数割当計画の一部を変更する告示案に係る意見募集の結果及び電波監理審議会からの答申', '日本放送協会令和7年度業務報告書等の国会への報告等', '「ワークデザインAX/DX大賞2026」総務大臣賞等の公表']) {
    assert.equal(read('soumu', title).theme, 'other', title);
  }
  // 地方の話は、題のことばで地方
  assert.equal(read('soumu', '令和8年熊本地震による被災地方公共団体における職員採用情報').theme, 'local');
  assert.equal(read('soumu', '第34次地方制度調査会第13回専門小委員会').theme, 'local');
  // 財務省：外為法・マネロン・大臣の面会は、予算全体・税ではない。国の財布の話と関税は、予算全体・税
  assert.equal(read('mof', '外為法改正に伴う各種資料の公表について（ガイドライン・事前届出に係る添付書類）').theme, 'other');
  assert.equal(read('mof', '片山大臣と国際金融公社（IFC）のディオップ長官との面会（令和8年12月14日）').theme, 'other');
  assert.equal(read('mof', '令和8年度第2・四半期国庫の状況の概要').theme, 'whole');
  assert.equal(read('mof', '大韓民国産及び中華人民共和国産溶融亜鉛めっき鋼帯及び鋼板に対する不当廉売関税の課税を決定しました').theme, 'whole');
  // 環境省：土壌汚染・自然保護は、産業・エネルギーではない。風力発電は、産業・エネルギー
  assert.equal(read('env', '土壌汚染対策法施行規則の一部を改正する省令等の公布について').theme, 'other');
  assert.equal(read('env', '「30by30ロードマップ中間評価（案）」に対する意見の募集（パブリックコメント）について').theme, 'other');
  assert.equal(read('env', 'むつ横浜風力発電事業に係る環境影響評価準備書に対する環境大臣意見の提出について').theme, 'industry');
  // 国土交通省：自動車のリコールは、公共事業・防災ではない。工事やインフラの話は、公共事業・防災
  assert.equal(read('mlitpress', 'リコールの届出について（ホンダ N-BOX 他）').theme, 'other');
  assert.equal(read('mlitpress', '山岳トンネル施工の自動化・遠隔化技術を公募します ～安全性と生産性の向上を実現する技術の開発・導入を促進～').theme, 'infra');
  assert.equal(read('mlitpress', '令和7年の水害被害額（暫定値）は全国で約3,100億円').theme, 'infra');
});

test('分野：首長と地方議会の選挙は地方。放送や国会の選挙、国際機関の役員の選挙は、総務省の案件でも地方ではない', () => {
  // 閣議案件の題（集めたとき、分野は themeOf で決める）
  for (const title of ['熊本市長選挙結果調', '福岡市長選挙結果調', '愛媛県知事選挙結果調']) assert.equal(themeOf(title, '総務省'), 'local', title);
  assert.equal(themeOf('日本放送協会令和7年度財産目録、貸借対照表、損益計算書、資本等変動計算書及びキャッシュ・フロー計算書並びにこれらに関する説明書並びに監査委員会及び会計監査人の意見書を国会に提出することについて', '総務省'), 'other');
  assert.equal(themeOf('第19回衆議院議員選挙区画定審議会', '総務省'), 'other');
  assert.equal(themeOf('アジア・太平洋電気通信共同体（APT）事務局次長選挙の結果', '総務省'), 'other');
});

test('分野：発表の大半がその分野の府省は、これまでどおり発表元から。話題を名指すことばは、ほかのことばや発表元より後に読む', () => {
  assert.equal(read('mhlw', '第82回ハンセン病元患者家族補償金認定審査会').theme, 'social');
  assert.equal(read('mod', '日米合同委員会合意について').theme, 'defense');
  assert.equal(read('maff', '令和8年産米の相対取引価格・数量について（令和8年10月）').theme, 'industry');
  assert.equal(read('nta', '令和8年分確定申告期の確定申告会場のお知らせ').theme, 'whole');
  // 「建設」があっても、厚生労働省の石綿被害の認定は社会保障。建設機械の電動化は、産業・エネルギー
  assert.equal(read('mhlw', '第58回特定石綿被害建設業務労働者等認定審査会 開催案内').theme, 'social');
  assert.equal(themeOf('令和7年度（補正） 商用車等の電動化促進事業（建設機械）', '', true), 'industry');
});

test('分野：パブリック・コメントは、e-Gov の分野の名前で決める（「分野は電気通信です」なら地方ではない）', () => {
  const pc = (title: string, ministry: string, category: string): UpdateItem => rederiveCaseItem({
    id: 'pubcomment:1', date: '2026-12-16', type: 'system', theme: 'local', title, summary: `意見募集（パブリック・コメント）の案件です。締切は2027年1月19日です。分野は${category}です。`,
    ministry, links: [], sourceId: 'pubcomment', firstSeen: '2026-12-16T00:00:00.000Z', importance: 44, enriched: 'rules'
  });
  assert.equal(pc('「電気通信事業法第27条の3等の運用に関するガイドライン」の改正案に対する意見募集', '総務省', '電気通信').theme, 'other');
  assert.equal(pc('住民基本台帳法施行令等の一部を改正する政令（案）に対する意見募集', '総務省', '地方自治').theme, 'local');
  assert.equal(pc('食品衛生法施行規則の一部を改正する省令案に関する御意見の募集について', '厚生労働省', '厚生').theme, 'social');
});

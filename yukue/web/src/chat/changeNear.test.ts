import { describe, expect, it } from 'vitest';
import { update } from '../test/fixtures.ts';
import type { Change, UpdateItem } from '../types.ts';
import { changesNear, contentWords, typedWords } from './changeNear.ts';

/** 質問のことばが、どの「変わること」の説明にいちばん多く書いてあるか（changeNear.ts）。作ったデータで */
const change = (name: string, over: Partial<Change> = {}): Change => ({ name, to: '新しくする', start: { none: '記載なし' }, checked: '2026-12-31', ...over });
const move = (id: string, title: string, changes: Change[], over: Partial<UpdateItem> = {}): UpdateItem => update({ id: `curated:${id}`, sourceId: 'curated', title, type: 'law', summary: `${title}の説明です。`, changes, ...over });
const ROWS = [
  move('flag', '国旗を守る法律が公布', [change('国旗を壊したり、汚したりすること', { to: '2年以下の拘禁刑か、20万円以下の罰金', qa: { what: '国旗を燃やした人は、罰せられます。', when: '記載がありません。' } })]),
  move('will', '遺言の法律が公布', [
    change('自分で書く遺言書のはんこ', { aka: ['遺言のはんこ'], to: 'はんこは、いらない' }),
    change('パソコンで作る遺言書', { to: '法務局に預ければ有効', qa: { what: '全文をパソコンで作り、署名をして、法務局に預けます。', when: '記載がありません。' } })
  ]),
  move('shop', '店の音楽の法律が公布', [change('店などで流す音楽の使用料', { aka: ['店のBGM'], to: '歌手にも払う', qa: { what: '店や会社で流す音楽のお金を、歌手にも払います。', when: '記載がありません。' } })]),
  move('mail', '会社の備蓄の法律が公布', [change('会社が持つ、米の備蓄', { to: '決まった量の米を、いつも持っておく' })]),
  move('total', '予算の政府案を閣議決定', [change('2027年度の国の予算', { to: '151.7兆円' })])
];
const light = (w: string): boolean => [...w].length < 2 || w === '会社';
const near = (q: string) => changesNear(q, ROWS, light).map(r => ({ key: `${r.u.id.replace('curated:', '')}~${r.i + 1}`, named: r.named, light: r.light, subject: r.subject, covered: Math.round(r.covered * 100) / 100, deedsOnly: r.deedsOnly }));

describe('質問の中身のことば', () => {
  it('漢字・カタカナ・英数字の続きを1つのことばに。数と、どの質問にも出てくることばは除く。「お店」の「お」は除く', () => {
    expect(contentWords('お店の防犯カメラの映像は、2027年から使っていい？').map(w => w.say)).toEqual(['店', '防犯カメラ', '映像']);
    expect(contentWords('住宅ローンの省エネの条件は？').map(w => w.say)).toEqual(['住宅ローン', '省エネ']);
    expect(contentWords('いつから？')).toEqual([]);
  });

  it('1字の漢字に送りがなが続けば、動きのことば（「燃やす」）。「使う」「出す」のように、どの話にも出るものは数えない', () => {
    expect(contentWords('国旗を燃やすと罪になる？')).toEqual([{ say: '国旗', deed: false }, { say: '燃', deed: true }, { say: '罪', deed: false }]);
    expect(contentWords('妻が使える年金は？')).toEqual([{ say: '妻', deed: false }, { say: '年金', deed: false }]);
    expect(contentWords('薬を買ってもいい？')).toEqual([{ say: '薬', deed: false }, { say: '買', deed: true }]);
    expect(contentWords('薬って何？')).toEqual([{ say: '薬', deed: false }]);
  });

  it('金額は「3000円」の形に。かなのまじる、ふだんのことば（「ひとりで子育て」）も、1つのことばに', () => {
    expect(contentWords('海外旅行で3,000円取られる？').map(w => w.say)).toEqual(['海外旅行', '3000円']);
    expect(contentWords('ひとりで子育てしている人の住宅は？').map(w => w.say)).toEqual(['ひとりで子育て', '住宅']);
  });
});

describe('いちばん近い「変わること」', () => {
  it('名前か呼び方に、質問のことばがあるものだけ。「ハンコ」と「はんこ」は同じ', () => {
    expect(near('遺言はハンコなしでいい？')[0]).toMatchObject({ key: 'will~1', named: ['遺言', 'ハンコ'], covered: 1 });
    // 「署名」は説明にだけある
    expect(near('署名は必要？')).toEqual([]);
    // 予算の総額は、専用の規則がある（chat/draftBudget.ts）
    expect(near('国の予算は増える？')).toEqual([]);
  });

  it('同じものを指す、ふだんのことば（「印鑑」と「はんこ」、「曲」と「音楽」）は、同じことばとみなす', () => {
    expect(near('遺言に印鑑は要る？')[0]).toMatchObject({ key: 'will~1', named: ['遺言', '印鑑'], covered: 1 });
    expect(near('お店で流す曲は？')[0]).toMatchObject({ key: 'shop~1', named: ['曲'] });
  });

  it('しぼれないことば（「会社」）が名前にあれば、しぼれることばとは別に、数だけ', () => {
    expect(near('会社の備蓄は？')[0]).toMatchObject({ key: 'mail~1', named: ['備蓄'], light: 1 });
    expect(near('備蓄は？')[0]).toMatchObject({ key: 'mail~1', named: ['備蓄'], light: 0 });
  });

  it('名前と呼び方にあることばは、説明にだけあることばより重い。しぼれないことば（「会社」）だけでは、当てない', () => {
    expect(near('遺言をパソコンで書いて法務局に預ける？').map(r => r.key)).toEqual(['will~2', 'will~1']);
    expect(near('会社は変わる？')).toEqual([]);
    expect(near('会社の備蓄は？').map(r => r.key)).toEqual(['mail~1']);
  });

  it('その行に書いていないことばがあれば、割合が下がる。無いのが動きのことばだけかも、分かる', () => {
    expect(near('国旗を燃やすと？')[0]).toMatchObject({ key: 'flag~1', covered: 1, deedsOnly: true });
    expect(near('国旗を破ったら？')[0]).toMatchObject({ key: 'flag~1', covered: 0.67, deedsOnly: true });
    expect(near('国旗の工場の見学は？')[0]).toMatchObject({ key: 'flag~1', covered: 0.33, deedsOnly: false });
  });

  it('主題は、名前か呼び方の、はじめのことば。「パソコンで作る遺言書」は、パソコンのことではない', () => {
    expect(near('国旗は？')[0]).toMatchObject({ subject: true });
    expect(near('パソコンは買える？')[0]).toMatchObject({ key: 'will~2', subject: false });
  });
});

describe('見せることば', () => {
  it('打ったままの字で、送りがなまで。「の」でつながっていれば、ひとつながりに', () => {
    expect(typedWords('手書きの遺言に印鑑は必要？', ['手書', '遺言', '印鑑'])).toEqual(['手書きの遺言', '印鑑']);
    expect(typedWords('RSウイルスの注射は定期接種になる？', ['rsウイルス', '注射'])).toEqual(['RSウイルスの注射']);
    expect(typedWords('賃上げしてくれない会社は？', ['賃上'])).toEqual(['賃上げ']);
  });

  it('文の中の動き（「手伝ってくれる」）は、ほかにことばがあれば、見せない', () => {
    expect(typedWords('身寄りのない人の手続きを手伝ってくれる？', ['身寄', '手伝'])).toEqual(['身寄り']);
    expect(typedWords('手伝ってくれる？', ['手伝'])).toEqual(['手伝']);
  });
});

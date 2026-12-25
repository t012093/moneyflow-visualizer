import { describe, expect, it } from 'vitest';
import { makeModel, update } from '../test/fixtures.ts';
import type { UpdateItem } from '../types.ts';
import { opinionAnswer, readOpinion } from './opinions.ts';
import type { ChatContext, ChatReply } from './types.ts';

const TODAY = '2026-12-17';
const call = (id: string, title: string, deadline: string | undefined, ministry: string, more: Partial<UpdateItem> = {}): UpdateItem =>
  update({
    id,
    title,
    ministry,
    date: '2026-12-10',
    type: 'system',
    stage: { steps: ['案の公表', '意見募集', '結果の公表'], index: 1, label: '意見募集中' },
    ...(deadline ? { deadline } : {}),
    links: [{ name: 'e-Gov', url: `https://example.go.jp/${id}` }],
    ...more
  });
const items: UpdateItem[] = [
  call('a', '食品表示基準の一部を改正する内閣府令案に関する意見募集について', '2027-01-10', '消費者庁'),
  call('b', '労働安全衛生規則の一部を改正する省令案に関する意見募集について', '2026-12-20', '厚生労働省'),
  call('c', '医薬品の指定に関する意見募集について', '2027-01-20', '厚生労働省', { summary: '薬の承認の決まりを変える案です。' }),
  call('d', '終わった意見募集', '2026-12-16', '厚生労働省'),
  // 締切の分からないものは、まだ出せるかが分からないので数えない
  call('e', '締切の分からない意見募集', undefined, '環境省'),
  call('f', 'きょうまでの意見募集', TODAY, '環境省'),
  update({ id: 'g', title: '食品の動き', date: '2026-12-12' })
];
const ctxOf = (us: UpdateItem[]): ChatContext => ({ model: makeModel({ updates: { generatedAt: `${TODAY}T00:00:00.000Z`, items: us } }), state: {} as ChatContext['state'], screen: '', today: TODAY });
const ctx = ctxOf(items);
const ask = (q: string, c = ctx): ChatReply | null => opinionAnswer(q, c);
const lines = (q: string): string[] => ask(q)?.text.split('\n') ?? [];
const rows = (q: string): string[] => lines(q).filter(l => l.startsWith('・'));

describe('国の意見募集を聞かれた質問の読み方', () => {
  it('意見を出したい・パブコメ・意見の出し方も。話題は、「と」「や」で分かれたどれか、「の」でつながったどれも', () => {
    for (const q of ['いま意見を出せるものは？', '意見募集中のものは？', 'パブリックコメントは？', 'パブコメを出したい', '意見はどこに出せる？', '国に意見を送りたい', '意見の出し方は？']) expect(readOpinion(q)?.topics, q).toEqual([]);
    expect(readOpinion('食品と医療の意見募集は？')?.topics).toEqual([['食品'], ['医療']]);
    expect(readOpinion('食品の表示の意見募集は？')?.topics).toEqual([['食品', '表示']]);
    expect(readOpinion('厚生労働省のパブコメは？')?.topics).toEqual([['厚生労働省']]);
  });

  it('結果や、1件のゆくえ、ほかのことの質問は、読まない', () => {
    for (const q of ['意見募集の結果は？', 'あの意見募集はどうなった？', '「食品表示基準」の意見募集は？', '反対意見は？', '専門家の意見は？', '補助金は？']) expect(readOpinion(q), q).toBeNull();
  });
});

describe('国の意見募集を聞かれたときの答え', () => {
  it('締切をまだ過ぎていないものを数えて、締切の近い順に。きょうまでのものは入れ、終わったものと締切の分からないものは入れない', () => {
    expect(lines('いま意見を出せるものは？')).toEqual([
      'いま意見を出せる意見募集（パブリック・コメント）は4件です（締切の近い順）。',
      '・12月17日（木）まで（きょうまで）：きょうまでの意見募集（環境省）',
      '・12月20日（日）まで（あと3日）：労働安全衛生規則の一部を改正する省令案に関する意見募集について（厚生労働省）',
      '・2027年1月10日（日）まで（あと24日）：食品表示基準の一部を改正する内閣府令案に関する意見募集について（消費者庁）',
      '・2027年1月20日（水）まで（あと34日）：医薬品の指定に関する意見募集について（厚生労働省）',
      '意見の出し方は、それぞれの公式のページに書いてあります。'
    ]);
    expect(ask('いま意見を出せるものは？')?.actions).toEqual([{ label: '政策の動きを、「意見募集」で絞って表示', run: { kind: 'updates', type: 'all', theme: 'all', query: '意見募集' } }]);
    expect(ask('いま意見を出せるものは？')?.sources?.map(s => s.url)).toEqual(['f', 'b', 'a', 'c'].map(id => `https://example.go.jp/${id}`));
  });

  it('話題は、題・説明に入っているもの。府省の名前なら、出したところ', () => {
    expect(lines('食品の意見募集は？')[0]).toBe('いま意見を出せる意見募集（パブリック・コメント）のうち、「食品」が題や説明に入っているものは1件です（締切の近い順）。');
    expect(ask('食品の意見募集は？')?.actions?.[0]?.run).toMatchObject({ query: '意見募集 食品' });
    expect(lines('厚生労働省のパブコメは？')[0]).toBe('いま意見を出せる意見募集（パブリック・コメント）のうち、「厚生労働省」のものは2件です（締切の近い順）。');
    // 無ければ、無いと言ってから、締切の近いもの。開く一覧は、話題では絞らない（空の一覧へ行かない）
    expect(lines('半導体の意見募集は？').slice(0, 2)).toEqual(['いま意見を出せる意見募集（パブリック・コメント）の中に、「半導体」が題や説明に入っているものはありません。', 'いま意見を出せるものは、ぜんぶで4件あります。締切が近いのは、次のものです。']);
    expect(rows('半導体の意見募集は？')).toHaveLength(3);
    expect(ask('半導体の意見募集は？')?.actions?.[0]?.run).toMatchObject({ query: '意見募集' });
  });

  it('締め切る日を言われたら、その日のもの', () => {
    expect(lines('今月締切のパブコメは？')[0]).toMatch(/締め切る意見募集（パブリック・コメント）は2件です（締切の近い順）。$/);
    expect(rows('今月締切のパブコメは？')).toHaveLength(2);
  });

  it('読めない条件が残れば、絞っていないと言う。1件も無ければ、無いと言う', () => {
    expect(lines('食品の安全のための決まりを変えることが気になるので意見を出したい')[0]).toContain('聞かれた話題や条件では、絞っていません');
    expect(ask('いま意見を出せるものは？', ctxOf([items[3]!]))?.text).toBe('いま意見を出せる意見募集（パブリック・コメント）は、このサイトのデータにありません。');
  });

  it('AIが書いた題には印を付け、長い題は60字まで', () => {
    const c = ctxOf([call('x', `${'長い題'.repeat(30)}の意見募集`, '2027-01-05', '総務省', { enriched: 'ai', originalTitle: 'もとの題' })]);
    const [, row = ''] = ask('いま意見を出せるものは？', c)!.text.split('\n');
    expect(row).toContain('［AI要約］長い題');
    expect(row).toMatch(/…（総務省）$/);
  });

  it('意見募集と言っていない質問は、締め切る日を言っていても、答えない', () => {
    for (const q of ['今月締切の補助金は？', '最近の動きは？', '意見募集の結果は？']) expect(ask(q), q).toBeNull();
  });
});

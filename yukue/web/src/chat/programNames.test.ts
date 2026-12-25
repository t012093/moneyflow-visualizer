import { describe, expect, it } from 'vitest';
import { program } from '../test/fixtures.ts';
import { knownName, listedNames, namedPrograms, nameLike, nameParts, nameSaid, saidPrograms } from './programNames.ts';

const P = [
  program({ id: 'jidou', name: '児童手当', who: '高校生年代までの子どもを育てている人' }),
  program({ id: 'jifu', name: '児童扶養手当', who: 'ひとり親家庭などの人' }),
  program({ id: 'it-dx', name: 'デジタル化・AI導入補助金2026（通常枠）', kind: '補助金', aud: ['biz'], aka: [{ name: 'IT導入補助金', now: 'デジタル化・AI導入補助金', src: { name: '公式', url: 'https://example.go.jp/' } }] }),
  program({ id: 'shinmono', name: '新事業進出・ものづくり商業サービス補助金（第2回）', kind: '補助金', aud: ['biz'] }),
  program({ id: 'jizoku-p', name: '小規模事業者持続化補助金（創業型）第4回', kind: '補助金', aud: ['biz'] }),
  program({ id: 'jizoku-tsujo', name: '小規模事業者持続化補助金（一般型 通常枠）第20回', kind: '補助金', aud: ['biz'] }),
  program({ id: 'gyomu', name: '業務改善助成金', kind: '助成金', aud: ['biz'] }),
  program({ id: 'ikukyu', name: '育児休業等給付（育児休業給付金・出生後休業支援給付金など）' }),
  program({ id: 'shoubyou', name: '傷病手当金（健康保険）' })
];
const ids = (ps: { id: string }[]): string[] => ps.map(p => p.id);

describe('質問の中の、制度の名前', () => {
  it('かっこの前と、かっこの中のことば', () => {
    expect(nameParts(P[7]!)).toEqual({ head: '育児休業等給付', inside: ['育児休業給付金', '出生後休業支援給付金'] });
    expect(nameParts(P[0]!)).toEqual({ head: '児童手当', inside: [''] });
  });

  it('そのまま入っている名前を、言った順に。ほかの語の一部（児童手当法・特別児童扶養手当）は、その制度のことではない', () => {
    expect(ids(saidPrograms('児童扶養手当と児童手当の違いは？', P))).toEqual(['jifu', 'jidou']);
    expect(ids(saidPrograms('3人目の児童手当はいくら？', P))).toEqual(['jidou']);
    expect(saidPrograms('児童手当法は成立した？', P)).toEqual([]);
    expect(saidPrograms('特別児童扶養手当は？', P)).toEqual([]);
    // かっこの中の給付の名前・前の名前・短い言い方
    expect(ids(saidPrograms('出生後休業支援給付金は？', P))).toEqual(['ikukyu']);
    expect(ids(saidPrograms('IT導入補助金は？', P))).toEqual(['it-dx']);
    expect(ids(saidPrograms('持続化補助金は？', P)).sort()).toEqual(['jizoku-p', 'jizoku-tsujo']);
    expect(ids(saidPrograms('創業型の持続化補助金は？', P))).toEqual(['jizoku-p']);
  });

  it('並べて言われた名前は、ひとつずつ読む', () => {
    expect(listedNames('ものづくり補助金とIT導入補助金はどちらが締切早い？')).toEqual(['ものづくり補助金', 'IT導入補助金']);
    expect(listedNames('児童手当は？')).toEqual([]);
    expect(ids(namedPrograms('ものづくり補助金とIT導入補助金はどちらが締切早い？', P))).toEqual(['shinmono', 'it-dx']);
  });

  it('名前が似ているもの。保険料・奨学金の返済・することの言い方では、似ているとしない', () => {
    expect(ids(namedPrograms('業務改善の助成金はまだ申し込める？', P))).toEqual(['gyomu']);
    for (const q of ['健康保険料は？', '奨学金の返還は？', '事業を広げるときの補助金は？', '社員に英語を習わせるための助成金は？', '補助金は？']) expect(namedPrograms(q, P), q).toEqual([]);
  });

  it('制度の名前の形をした語。頭がありふれたことばだけのもの（国の給付金）と、頭の年度は、名前ではない', () => {
    expect(nameLike('特別児童扶養手当は？')).toEqual([{ name: '特別児童扶養手当', at: 0 }]);
    expect(nameLike('令和8年度業務改善助成金は？')).toEqual([{ name: '業務改善助成金', at: 5 }]);
    for (const q of ['国の給付金は？', '新規補助金は？', '住民税は？']) expect(nameLike(q), q).toEqual([]);
    expect(knownName('育児休業給付金', P)).toBe(true);
    expect(knownName('事業再構築補助金', P)).toBe(false);
  });

  it('制度を言っていることば（答えに入っていないことばからは、除く）', () => {
    expect(nameSaid('3人目の児童手当はいくら？', P[0]!)).toContain('児童手当');
    expect(nameSaid('住民税はいくら？', P[0]!)).toEqual([]);
  });
});

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AI_ARRANGED, AI_ARRANGED_TEXT, AI_MADE, AI_MARK, AI_MARK_TEXT, AI_MARKS_HEAD, AI_SECTION_ID, aiHelpLine, aiMarked, aiMarkName } from './aiMark.ts';
import { ABOUT_SECTIONS } from './about.ts';

const SRC = fileURLToPath(new URL('..', import.meta.url));

/** src の中の、画面とチャットのコード（テストのファイルは除く） */
function codeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return codeFiles(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

/**
 * 注釈（/* … *\/、{/* … *\/}、// …）を除いた、コードの文字。注釈の中で印のことばを説明に引くのはよい。
 * 「https://」のように、コロンのあとの // は注釈の始まりとしない
 */
const withoutComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');

describe('AIの印のことば（lib/aiMark.ts）', () => {
  it('ことばと、文の中の形', () => {
    expect(AI_MARK).toBe('AI要約');
    expect(AI_MARK_TEXT).toBe(`［${AI_MARK}］`);
    expect(AI_ARRANGED).toBe('AIが整理');
    expect(AI_ARRANGED_TEXT).toBe(`（${AI_ARRANGED}）`);
    expect(AI_MADE).toBe('AIが作成');
    expect(AI_MARKS_HEAD).toBe('AIの札が付いた文');
  });

  it('読み上げの名前に引く題：AIが書いた題なら、前に印。人が書いた題は、そのまま', () => {
    expect(aiMarked('作った題', '作った題')).toBe(`${AI_MARK_TEXT}作った題`);
    expect(aiMarked('作った題', null)).toBe('作った題');
    expect(aiMarked('作った題', false)).toBe('作った題');
  });

  it('札のリンクの行き先は「このサイトについて」の節。読み上げの名前は、印のことばから始まり、説明を開くことを言う', () => {
    expect(ABOUT_SECTIONS.map(s => s.id)).toContain(AI_SECTION_ID);
    expect(aiMarkName('summary')).toMatch(new RegExp(`^${AI_MARK}：.+。札の説明を開きます$`));
    expect(aiMarkName('arranged').startsWith(AI_ARRANGED)).toBe(true);
    expect(aiHelpLine()).toMatch(new RegExp(`^「${AI_MARK}」の札：.+です。$`));
  });

  it('src のほかのファイルのコードには、印のことばをそのまま書かない（どれも lib/aiMark.ts から読む）', () => {
    const own = join(SRC, 'lib', 'aiMark.ts');
    const words = [AI_MARK, AI_ARRANGED, AI_MADE];
    const found = codeFiles(SRC)
      .filter(p => p !== own)
      .flatMap(p => {
        const code = withoutComments(readFileSync(p, 'utf8'));
        return words.filter(w => code.includes(w)).map(w => `${relative(SRC, p)}：「${w}」`);
      });
    expect(found).toEqual([]);
  });

  it('注釈を除く決まり：注釈の中のことばは数えず、文字列の中の「https://」のあとは残す', () => {
    const code = withoutComments(['// 「AI要約」の札', "const a = 'AI要約'; // 説明", '{/* AIが整理 */}', "const u = 'https://example.org/AIが作成';"].join('\n'));
    expect(code).toContain("'AI要約'");
    expect(code).not.toContain('AIが整理');
    expect(code).toContain('https://example.org/AIが作成');
    expect(code).not.toContain('説明');
  });
});

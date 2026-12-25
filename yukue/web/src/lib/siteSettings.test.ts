import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingProblems, unusableSettings } from './siteSettings.ts';

describe('ビルドのときに入れる設定（settingProblems）', () => {
  const good = {
    VITE_YUKUE_OPERATOR: 'お金の流れ編集室',
    VITE_YUKUE_CONTACT_URL: 'https://example.org/contact',
    VITE_YUKUE_API: 'https://ai.example.org',
    VITE_YUKUE_MCP_URL: 'https://ai.example.org/mcp'
  };
  it('使える値と、入れていない（空の）ものは、何も言わない', () => {
    expect(settingProblems(good)).toEqual([]);
    expect(settingProblems({})).toEqual([]);
    expect(settingProblems({ VITE_YUKUE_OPERATOR: '', VITE_YUKUE_CONTACT_URL: ' ', VITE_YUKUE_API: undefined, VITE_YUKUE_MCP_URL: '' })).toEqual([]);
  });
  it('入れてあるのに画面で使えないものは、GitHub の設定の名前と、手元のビルドの名前で言う', () => {
    const bad: [keyof typeof good, string, string][] = [
      ['VITE_YUKUE_OPERATOR', 'あ'.repeat(61), 'YUKUE_OPERATOR'],
      ['VITE_YUKUE_CONTACT_URL', 'someone@example.org', 'YUKUE_CONTACT_URL'],
      ['VITE_YUKUE_CONTACT_URL', 'http://example.org/', 'YUKUE_CONTACT_URL'],
      ['VITE_YUKUE_API', 'ai.example.org', 'YUKUE_API_URL'],
      ['VITE_YUKUE_MCP_URL', 'http://ai.example.org/mcp', 'YUKUE_MCP_URL']
    ];
    for (const [env, value, github] of bad) {
      const said = settingProblems({ ...good, [env]: value });
      expect(said, value).toHaveLength(1);
      expect(said[0]).toMatch(new RegExp(`^${github}（手元のビルドでは ${env}）：`));
      expect(said[0], '入れた値は出さない').not.toContain(value);
      expect(unusableSettings({ ...good, [env]: value })).toEqual([env]);
    }
    expect(unusableSettings(good)).toEqual([]);
    expect(settingProblems(Object.fromEntries(bad.map(([env, value]) => [env, value])))).toHaveLength(4);
  });
});

describe('使えない値の扱い（vite.config.ts）：配る JavaScript に残さず、ビルドのときに知らせる', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  type Built = { define: Record<string, unknown>; plugins: unknown[] };
  /** いまの設定（環境変数）での、ビルドの設定 */
  async function built(): Promise<Built> {
    const url = new URL('../../vite.config.ts', import.meta.url).href;
    const { default: config } = (await import(/* @vite-ignore */ url)) as { default: (e: { mode: string; command: 'build' }) => Built };
    return config({ mode: 'production', command: 'build' });
  }
  /** ビルドの設定が、画面のプログラムに渡す値を置きかえるもの */
  const define = async (): Promise<Record<string, unknown>> => (await built()).define;
  it('連絡先に入れたメールアドレス・合言葉の入った URL は、空に置きかえる。使える値は、そのまま渡す', async () => {
    for (const bad of ['someone@example.org', 'https://user:pass@example.org/']) {
      vi.stubEnv('VITE_YUKUE_CONTACT_URL', bad);
      vi.stubEnv('VITE_YUKUE_OPERATOR', 'お金の流れ編集室');
      const d = await define();
      expect(d['import.meta.env.VITE_YUKUE_CONTACT_URL'], bad).toBe('""');
      expect(Object.keys(d)).not.toContain('import.meta.env.VITE_YUKUE_OPERATOR');
    }
    vi.stubEnv('VITE_YUKUE_CONTACT_URL', 'https://example.org/contact');
    expect(Object.keys(await define()).filter(k => k.startsWith('import.meta.env.'))).toEqual([]);
  });
  it('使えない設定ごとに1行で知らせる（GitHub の上では、実行のまとめに出る警告の形）。使えるものだけなら、何も言わない。入れた値は出さない', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const said = async (): Promise<string[]> => {
      log.mockClear();
      type Notice = { name?: string; apply?: string; buildStart?: () => void };
      const notice = ((await built()).plugins.flat(9) as (Notice | null)[]).filter(p => p?.name === 'yukue-settings-notice');
      expect(notice).toHaveLength(1);
      expect(notice[0]?.apply).toBe('build');
      notice[0]?.buildStart?.();
      return log.mock.calls.map(c => String(c[0]));
    };
    vi.stubEnv('VITE_YUKUE_OPERATOR', 'お金の流れ編集室');
    vi.stubEnv('VITE_YUKUE_CONTACT_URL', 'https://example.org/contact');
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    expect(await said()).toEqual([]);
    vi.stubEnv('VITE_YUKUE_OPERATOR', 'あ'.repeat(61));
    vi.stubEnv('VITE_YUKUE_CONTACT_URL', 'someone@example.org');
    const onGitHub = await said();
    expect(onGitHub).toHaveLength(2);
    for (const l of onGitHub) expect(l).toMatch(/^::warning title=サイトの設定を使えません::YUKUE_(?:OPERATOR|CONTACT_URL)（/);
    expect(onGitHub.join()).not.toMatch(/someone@|ああ/);
    vi.stubEnv('GITHUB_ACTIONS', '');
    expect((await said()).map(l => l.slice(0, 11))).toEqual(['設定を使えません。YU', '設定を使えません。YU']);
  });
});

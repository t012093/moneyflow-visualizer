/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { apiOrigin, bundlesCsp, contentSecurityPolicy, REFERRER_POLICY } from './src/lib/csp.ts';
import { bundlesFonts, interleaveFontFaces, isFontFile, isFontsourceCss, slimFontCss } from './src/lib/fontCss.ts';
import { settingProblems, unusableSettings } from './src/lib/siteSettings.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(here, '../data');
/** 画面が読むファイルの一覧（src/data/load.ts、scripts/sync-data.mjs と共通） */
const dataFiles = new Set<string>(
  Object.values(JSON.parse(readFileSync(resolve(here, 'src/data/files.json'), 'utf8')) as Record<string, string>)
);

/** 要るときに読む、大きなファイル（src/data/lazy.ts、scripts/sync-data.mjs と共通） */
const lazyFiles = JSON.parse(readFileSync(resolve(here, 'src/data/lazy-files.json'), 'utf8')) as { files: string[]; dirs: string[] };
for (const f of lazyFiles.files) dataFiles.add(f);
/** フォルダーごと返すもの（その直下の .json だけ） */
const inLazyDir = (path: string): boolean => {
  const cut = path.lastIndexOf('/');
  return cut > 0 && lazyFiles.dirs.includes(path.slice(0, cut)) && /^[\w.-]+\.json$/.test(path.slice(cut + 1));
};

/**
 * 開発サーバーでは、yukue/data のファイルをそのまま /data として返す。
 * 収集システムが JSON を書きかえたら、画面を読み込み直すだけで反映される。
 * build では、npm run sync-data が写した public/data が dist/data に入る。
 * どちらも、返すのは画面が読むファイル（src/data/files.json）だけ。
 */
function liveData(): Plugin {
  return {
    name: 'yukue-live-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        let path = '';
        try {
          path = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
        } catch {
          next();
          return;
        }
        const m = /^\/data\/(.+\.json)$/.exec(path);
        if (!m || !m[1] || !(dataFiles.has(m[1]) || inLazyDir(m[1]))) {
          // 画面が読むファイルの一覧にないものは、ここでは返さない
          next();
          return;
        }
        const file = resolve(dataDir, m[1]);
        if (!file.startsWith(dataDir + sep)) {
          next();
          return;
        }
        // 無いファイルには 404 を返す（まかせると、開発サーバーが最初のページの HTML を返してしまう）
        const notFound = (): void => {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end('{"error":"not found"}');
        };
        try {
          if (!statSync(file).isFile()) {
            notFound();
            return;
          }
        } catch {
          notFound();
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        createReadStream(file).pipe(res);
      });
    }
  };
}

/** 書体（src/fonts.ts が読む @fontsource の CSS）を、配るのに要る分（woff2、日本語と英数字の範囲）だけにする */
function slimFonts(): Plugin {
  return {
    name: 'yukue-slim-fonts',
    enforce: 'pre',
    transform(code, id) {
      return isFontsourceCss(id) ? { code: slimFontCss(code), map: null } : null;
    }
  };
}

/**
 * ビルドした書体の CSS（src/fonts.ts の分。書体だけの CSS）の @font-face を、文字の範囲ごとに並べかえる。
 * 太さごとの同じ範囲の一覧がとなり合い、gzip で小さくなる（lib/fontCss.ts の interleaveFontFaces）
 */
function interleaveFonts(): Plugin {
  return {
    name: 'yukue-interleave-fonts',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.css') || typeof file.source !== 'string') continue;
        if (file.source.includes('@font-face')) file.source = interleaveFontFaces(file.source);
      }
    }
  };
}

/**
 * ビルドした index.html に、安全の決まり（Content-Security-Policy）と referrer の meta を入れる（src/lib/csp.ts）。
 * 決まりは、ほかのどれよりも先に効くよう、文字コードの meta のすぐあとに置く。index.html の <style> は、中身のハッシュで許す。
 * 開発サーバーには入れない。csp が false（VITE_YUKUE_CSP=none）なら、Content-Security-Policy は入れない（referrer は入れる）
 */
function securityMeta(opt: { csp: boolean; api: string | null }): Plugin {
  return {
    name: 'yukue-security-meta',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const metas = [`<meta name="referrer" content="${REFERRER_POLICY}" />`];
        if (opt.csp) {
          const styleHashes = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => createHash('sha256').update(m[1] ?? '').digest('base64'));
          metas.unshift(`<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy({ api: opt.api, styleHashes })}" />`);
        }
        const charset = /<meta charset="utf-8"\s*\/?>/i;
        if (!charset.test(html)) throw new Error('index.html に <meta charset="utf-8" /> がありません（安全の決まりを、その下に入れる）');
        return html.replace(charset, m => [m, ...metas].join('\n    '));
      }
    }
  };
}

/**
 * 入れてあるのに使えない設定（運営の名前・連絡先・AIのサーバーの場所）を、ビルドのときに知らせる（src/lib/siteSettings.ts）。
 * GitHub の上では、実行のまとめのページに出る警告にする。ビルドは止めない（その設定だけ、入れていないのと同じになる）
 */
function settingsNotice(problems: string[]): Plugin {
  return {
    name: 'yukue-settings-notice',
    apply: 'build',
    buildStart() {
      for (const p of problems) console.log(process.env.GITHUB_ACTIONS === 'true' ? `::warning title=サイトの設定を使えません::${p}` : `設定を使えません。${p}`);
    }
  };
}

export default defineConfig(({ mode }) => {
  // VITE_YUKUE_FONTS=none のときは、書体を配らない（main.tsx が src/fonts.ts を読まないので、書体のファイルも CSS も出ない）
  const env = loadEnv(mode, here, 'VITE_');
  const fonts = bundlesFonts(env.VITE_YUKUE_FONTS);
  // 安全の決まり：つなぐ先は、このサイトと、画面が使うAIのサーバー（VITE_YUKUE_API）だけ。VITE_YUKUE_CSP=none なら入れない
  const security = { csp: bundlesCsp(env.VITE_YUKUE_CSP), api: apiOrigin(env.VITE_YUKUE_API) };
  return {
    // どのパスに置いても動くように、資産とデータは相対パスで参照する
    base: './',
    // 使えない設定の値（連絡先に入れたメールアドレスなど）は、画面に出ないだけでなく、配る JavaScript にも残さない
    define: { __YUKUE_FONTS__: JSON.stringify(fonts), ...Object.fromEntries(unusableSettings(env).map(name => [`import.meta.env.${name}`, '""'])) },
    plugins: [slimFonts(), react(), liveData(), interleaveFonts(), securityMeta(security), settingsNotice(settingProblems(env))],
    build: {
      target: 'es2022',
      sourcemap: false,
      // 書体のファイルは CSS に埋めこまない（埋めこむと、ページに出ない文字の範囲の分まで、書体の CSS といっしょに届く）
      assetsInlineLimit: (file: string) => (isFontFile(file) ? false : undefined)
    },
    server: {
      host: '127.0.0.1',
      // 画面のフォルダーの外では、コネクターの道具の一覧（サーバーが書き出した JSON）と、画面・サーバー・収集システムが共有する決まり（shared/）のうち、画面が使うものだけを読ませる
      fs: { allow: [here, resolve(here, '../server/connector-tools.json'), resolve(here, '../shared/clock.ts'), resolve(here, '../shared/dates.ts'), resolve(here, '../shared/regions.ts'), resolve(here, '../shared/site.ts'), resolve(here, '../shared/words.ts'), resolve(here, '../shared/yen.ts')] }
    },
    preview: { host: '127.0.0.1' },
    test: {
      // 単体テスト1件の上限。既定の5秒だと、組み合わせを全部読むテスト（src/lib/watchRead.test.ts など）が、
      // 遅い機械（CI）で、時間だけを理由に落ちる。合否は時間では決めない：これは、終わらないテストを止めるためだけの上限
      testTimeout: 120_000,
      hookTimeout: 120_000
    }
  };
});

import { createReadStream, readFileSync, statSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { bundlesFonts, isFontsourceCss, slimFontCss } from './src/lib/fontCss.ts';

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

export default defineConfig(({ mode }) => {
  // VITE_YUKUE_FONTS=none のときは、書体を配らない（main.tsx が src/fonts.ts を読まないので、書体のファイルも CSS も出ない）
  const fonts = bundlesFonts(loadEnv(mode, here, 'VITE_').VITE_YUKUE_FONTS);
  return {
    // どのパスに置いても動くように、資産とデータは相対パスで参照する
    base: './',
    define: { __YUKUE_FONTS__: JSON.stringify(fonts) },
    plugins: [slimFonts(), react(), liveData()],
    build: {
      target: 'es2022',
      sourcemap: false
    },
    server: {
      host: '127.0.0.1',
      // 画面のフォルダーの外では、コネクターの道具の一覧（サーバーが書き出した JSON）だけを読ませる
      fs: { allow: [here, resolve(here, '../server/connector-tools.json')] }
    },
    preview: { host: '127.0.0.1' }
  };
});

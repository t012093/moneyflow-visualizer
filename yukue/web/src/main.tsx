import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

// 書体は、画面の CSS とは別に、最初の画面が使えるようになってから読む（App が、データの読み込みが落ち着いたら呼ぶ）。
// 書体が、画面に要るデータと通信を取り合わないように。読み込むまでは代わりの書体で出る。読めなくても、画面はそのまま使える。
// VITE_YUKUE_FONTS=none でビルドしたときは読まない（__YUKUE_FONTS__ が false になり、書体のファイルも CSS もビルドに入らない）
let fontsStarted = false;
const startFonts = __YUKUE_FONTS__
  ? (): void => {
      if (fontsStarted) return;
      fontsStarted = true;
      void import('./fonts.ts').catch(() => undefined);
    }
  : undefined;

const root = document.getElementById('root');
if (!root) throw new Error('#root がありません');

createRoot(root).render(
  <StrictMode>
    <App onReady={startFonts} />
  </StrictMode>
);

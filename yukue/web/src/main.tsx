import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

// 書体の CSS は大きい（日本語の書体は、文字の範囲ごとの指定が多い）ので、画面の CSS とは別にあとから読む。
// 読み込むまでは代わりの書体で出る。読めなくても、画面はそのまま使える。
// VITE_YUKUE_FONTS=none でビルドしたときは読まない（__YUKUE_FONTS__ が false になり、書体のファイルも CSS もビルドに入らない）
if (__YUKUE_FONTS__) void import('./fonts.ts').catch(() => undefined);

const root = document.getElementById('root');
if (!root) throw new Error('#root がありません');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);

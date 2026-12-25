/**
 * 「この区分の事業」（components/ProjectsOfCats.tsx）だけを、お金の流れの画面の本文と同じ幅の枠に出して確かめるページ。
 * アプリには入らない（scripts/projects-cats.html から、開発サーバーで開く）。scripts/browser-check-projects.cjs が使う。
 *   ?items=s-medical,f-gsdf   出す内訳（予算のデータ budget/current.json の内訳の id。主要経費 cats を持つもの）
 *   ?w=320,768,1440           枠の幅（px）。部品は本文の幅いっぱいに出るので、枠を本文と同じ入れもの（container main）にする
 */
import '../styles.css';
import '../styles/kit.css';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ProjectsOfCats } from '../components/ProjectsOfCats.tsx';
import { IconSprite } from '../components/Icons.tsx';
import { choOf } from '../lib/format.ts';
import type { BudgetFile, DrillItem } from '../types.ts';

const params = new URLSearchParams(location.search);
const wanted = (params.get('items') ?? 's-medical,s-pension,f-gsdf,e-science').split(',').filter(Boolean);
const widths = (params.get('w') ?? '320,768,1440').split(',').map(Number).filter(n => n > 0);

function Demo() {
  const [items, setItems] = useState<DrillItem[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/budget/current.json`)
      .then(r => r.json() as Promise<BudgetFile>)
      .then(b => {
        const all = b.use.flatMap(u => u.drill?.items ?? []);
        setItems(wanted.map(id => all.find(d => d.id === id)).filter((d): d is DrillItem => !!d && !!d.cats?.length));
      })
      .catch((e: unknown) => setError(String(e)));
  }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!items) return <p>読み込んでいます…</p>;
  return (
    <main className="main" style={{ padding: 16, display: 'grid', gap: 24 }}>
      {items.map(item => (
        <section key={item.id} data-item={item.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'start' }}>
          {widths.map(w => (
            <aside key={w} data-w={w} style={{ flex: 'none', width: w, containerType: 'inline-size', containerName: 'main' }}>
              <p>{`${item.name}（${item.cats?.join('・')}）・ 幅 ${w}px`}</p>
              <ProjectsOfCats cats={item.cats ?? []} amount={choOf(item)} />
            </aside>
          ))}
        </section>
      ))}
    </main>
  );
}

const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <IconSprite />
      <Demo />
    </StrictMode>
  );

/** 分野の事業（「防衛の事業」）：主要経費に入れられている、大きな事業（行政事業レビュー）。使いみちの内訳がどれも同じ主要経費（防衛）なら、使いみちのページにまとめる */
import { projectCatsOf, sharedCats } from '../../lib/flowModel.ts';
import { pageItem, type FlowPage } from '../../lib/flowPage.ts';
import { useApp } from '../../state/context.ts';
import { P } from '../Kit.tsx';
import { ProjectsOfCats } from '../ProjectsOfCats.tsx';
import { Block } from './Block.tsx';

/** 使いみちの事業の一覧の見出し（内訳のページから、ここへ移る） */
const headOf = (use: string): string => `fl-pj-${use}`;

/** ボタンの id は、「戻る」で来たときに、押したボタンへフォーカスを返すため（App.tsx の focusMark） */
export function Projects({ page }: { page: FlowPage }) {
  const { store, model } = useApp();
  if (page.kind !== 'use' && page.kind !== 'item') return null;
  const item = pageItem(model.budget, page), cats = projectCatsOf(model.budget, item);
  if (cats)
    return (
      <Block id={headOf(item.id)} className="mn-pj" title={`${item.name}の事業`} note={`${item.name}にあたる事業と、その予算です。名前を押すと、使いみちや支出先まで見られます。`}>
        <ProjectsOfCats cats={cats} amount={item.cho} />
      </Block>
    );
  const shared = page.kind === 'item' ? sharedCats(page.use) : null;
  if (!shared) return null;
  const { name, id } = page.use;
  return (
    <Block id="fl-pj" className="mn-pj" title={`${name}の事業`}>
      <div className="mn-in mn-shift">
        <P>{`${name}の内訳は、どれも同じ主要経費（${shared.join('・')}）に入るので、事業の一覧は${name}全体でまとめて出しています。`}</P>
        <button id="fl-pj-go" className="btn btn-ghost" type="button" onClick={() => store.selectFlow(id, `${headOf(id)}-h`)}>
          {`${name}の事業を見る`}
        </button>
      </div>
    </Block>
  );
}

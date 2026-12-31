/** 制度をさがすの「あなたの設定」：帯のボタンで開く、設定の欄（ProfileForm）と、いまの設定でくらべた数。変えると、下の一覧がすぐ変わる */
import { GROUPS } from '../content.ts';
import type { ProgramGroups } from '../lib/find.ts';
import { Nums, Section } from './Kit.tsx';
import { ProfileForm } from './ProfileForm.tsx';

export const SETTINGS_ID = 'fd-settings';

export function FindSettings({ groups, total, onClose }: { groups: ProgramGroups | null; total: number; onClose: () => void }) {
  const nums = groups ? (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).filter(k => groups[k].length).map(k => ({ label: GROUPS[k].n, n: groups[k].length })) : [];
  return (
    <Section id={SETTINGS_ID} title="あなたの設定" note="変えると、合う制度がすぐ変わります。入力は任意で、このブラウザーの中にだけ保存します。">
      <ProfileForm />
      <div className="k-two fd-result">
        <div>
          {nums.length > 0 && (
            <>
              <h3 className="k-h3">{`この設定でくらべた、${total}の制度`}</h3>
              <Nums items={nums} label="くらべた結果" />
            </>
          )}
        </div>
        <div className="k-two-b">
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            設定をとじる
          </button>
        </div>
      </div>
    </Section>
  );
}

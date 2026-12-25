import { describe, expect, it } from 'vitest';
import { ASTEPS } from '../content.ts';
import { APPLY_HELPS, applyLead, applySteps, cleanAppRecords, doneAnswer, doneMark, doneNote, doneText, DRAFT_HELP, hasDraft, hasDraftText, newAppRecord, NO_DAY, stepIn, submitLink } from './apply.ts';

const NEED = { id: 'n', name: '書類', note: '' };
const DRAFT = { q1: 'Q1', q1ph: '', q2: 'Q2', q2ph: '', parts: [{ id: 'gaiyo', name: '企業概要' }] };

describe('申請の準備の段階は、制度のデータにあるものだけ', () => {
  it('下書きのひな形があれば4つ。なければ「下書き」を出さない。そろえるものの一覧がなければ「そろえるもの」も出さない', () => {
    expect(applySteps({ needs: [NEED], draft: DRAFT }).map(i => ASTEPS[i])).toEqual(['対象を確かめる', '書類をそろえる', '下書きをつくる', '提出する']);
    expect(applySteps({ needs: [NEED], draft: null }).map(i => ASTEPS[i])).toEqual(['対象を確かめる', '書類をそろえる', '提出する']);
    expect(applySteps({ needs: [], draft: null }).map(i => ASTEPS[i])).toEqual(['対象を確かめる', '提出する']);
    expect(applySteps({ needs: [], draft: DRAFT }).map(i => ASTEPS[i])).toEqual(['対象を確かめる', '下書きをつくる', '提出する']);
  });

  it('受付が終わった回（over）には、下書きのひな形があっても「下書き」の段階を出さない（無い下書きを約束しない）', () => {
    expect(applySteps({ needs: [NEED], draft: DRAFT }, true).map(i => ASTEPS[i])).toEqual(['対象を確かめる', '書類をそろえる', '提出する']);
    expect(applySteps({ needs: [], draft: DRAFT }, true).map(i => ASTEPS[i])).toEqual(['対象を確かめる', '提出する']);
    // 受付中（over でない）は、いままでどおり
    expect(applySteps({ needs: [NEED], draft: DRAFT }, false)).toEqual(applySteps({ needs: [NEED], draft: DRAFT }));
    // 記録やアドレスが「下書き」を指していたら、その前の段階
    expect(stepIn(applySteps({ needs: [NEED], draft: DRAFT }, true), 2)).toBe(1);
  });

  it('記録やアドレスが、その制度にない段階を指していたら、その前にある段階のうち、いちばん後ろ', () => {
    const steps = applySteps({ needs: [NEED], draft: null });
    expect(stepIn(steps, 2)).toBe(1);
    expect(stepIn(steps, 3)).toBe(3);
    expect(stepIn(steps, 0)).toBe(0);
    expect(stepIn(applySteps({ needs: [], draft: null }), 2)).toBe(0);
    expect(stepIn(applySteps({ needs: [], draft: null }), 1)).toBe(0);
    // 数でないもの・範囲の外は、最初か、いちばん後ろ
    expect(stepIn(steps, -1)).toBe(0);
    expect(stepIn(steps, 9)).toBe(3);
  });
});

describe('申請の準備のリード（この制度で手伝えることだけ）', () => {
  it('下書きのひな形があれば、いままでの1行', () => {
    expect(applyLead({ needs: [NEED], draft: DRAFT, url: 'https://example.go.jp/' })).toBe('対象の確認から下書きまでを手伝います。提出は、ご本人が行います。');
  });

  it('なければ、下書きのことは言わず、対象の確認・そろえるものの一覧・提出先の公式ページの案内', () => {
    const lead = applyLead({ needs: [NEED], draft: null, url: 'https://example.go.jp/' });
    expect(lead).toBe('対象の確認と、そろえるものの一覧を手伝い、提出先の公式ページをご案内します。提出は、ご本人が行います。');
    expect(lead).not.toContain('下書き');
    expect(applyLead({ needs: [], draft: null, url: 'https://example.go.jp/' })).toBe('対象の確認を手伝い、提出先の公式ページをご案内します。提出は、ご本人が行います。');
    // 公式ページへのリンクを出せない（https でない）ときは、「公式ページ」と言わない
    expect(applyLead({ needs: [], draft: null, url: '' })).toBe('対象の確認を手伝い、提出先をご案内します。提出は、ご本人が行います。');
  });

  it('受付が終わった制度（提出の段階に公式ページを開くボタンを出さない）では、「公式ページ」と言わない', () => {
    const ap = { needs: [NEED], draft: null, url: 'https://example.go.jp/' };
    expect(submitLink(ap, true)).toBe(false);
    expect(submitLink(ap, false)).toBe(true);
    expect(submitLink({ url: 'http://example.go.jp/' }, false)).toBe(false);
    expect(applyLead(ap, true)).toBe('対象の確認と、そろえるものの一覧を手伝い、提出先をご案内します。提出は、ご本人が行います。');
    expect(applyLead(ap, false)).toContain('提出先の公式ページ');
  });

  it('下書きのひな形がある制度でも、受付が終わった回では下書きを言わない（「下書き」の段階を出さないので）', () => {
    const ap = { needs: [NEED], draft: DRAFT, url: 'https://example.go.jp/' };
    expect(applyLead(ap, true)).toBe('対象の確認と、そろえるものの一覧を手伝い、提出先をご案内します。提出は、ご本人が行います。');
    expect(applyLead(ap, true)).not.toContain('下書き');
    expect(applyLead({ ...ap, needs: [] }, true)).toBe('対象の確認を手伝い、提出先をご案内します。提出は、ご本人が行います。');
    expect(applyLead(ap, false)).toBe(`${DRAFT_HELP}提出は、ご本人が行います。`);
  });

  it('どの制度にも言えること（このサイトについて）は、リードの、何もない制度の形から始まる', () => {
    expect(APPLY_HELPS.startsWith(applyLead({ needs: [], draft: null, url: '' }, true).replace('提出は、ご本人が行います。', ''))).toBe(true);
    expect(applyLead({ needs: [NEED], draft: DRAFT, url: 'https://example.go.jp/' }).startsWith(DRAFT_HELP)).toBe(true);
  });
});

describe('提出した日（docs/dates.md の文と一覧の日の形）', () => {
  it('日付で残した日は、曜日つき。年がちがえば年から', () => {
    expect(doneText('2026-11-25', '2026-12-17')).toBe('11月25日（水）');
    expect(doneText('2026-11-25', '2027-01-26')).toBe('2026年11月25日（水）');
  });

  it('前からの記録（年の無い「11月24日」）は、年も曜日も足さず、保存されたまま', () => {
    expect(doneText('11月24日', '2026-12-17')).toBe('11月24日');
  });

  it('受付のあいだと締切の日のうちは、押した日を残す。締切の日のあと・終わった回では、日を作らない', () => {
    const p = { status: 'open', deadline: '2027-01-07' } as const;
    expect(doneMark(p, '2026-12-24')).toBe('2026-12-24');
    expect(doneMark(p, '2027-01-07')).toBe('2027-01-07');
    expect(doneMark({ ...p, timeUp: true }, '2027-01-07')).toBe('2027-01-07');
    expect(doneMark({ ...p, timeUp: true }, '2027-01-08')).toBe(NO_DAY);
    expect(doneMark(p, '2027-02-15')).toBe(NO_DAY);
    expect(doneMark({ status: 'closed' }, '2026-12-24')).toBe(NO_DAY);
    expect(doneMark({ status: 'always' }, '2026-12-24')).toBe('2026-12-24');
    expect(doneMark(undefined, '2026-12-24')).toBe('2026-12-24');
  });

  it('文の中では：日があれば「…に」、日を記録していなければ、そのことを別の文で', () => {
    const day = '2026-12-24';
    expect(doneAnswer('2026-12-10', day)).toBe('12月10日（木）に、提出しました。');
    expect(doneAnswer('11月24日', day)).toBe('11月24日に、提出しました。');
    expect(doneAnswer(NO_DAY, day)).toBe('提出しました。');
    expect(doneNote('2026-12-10', day, true)).toBe('12月10日（木）に提出ずみとして記録しました。');
    expect(doneNote('2026-12-10', day, false)).toBe('12月10日（木）に提出ずみとしました（このブラウザーには保存できていません）。');
    expect(doneNote(NO_DAY, day, true)).toBe('提出ずみとして記録しました。日は記録していません。');
    expect(doneNote(NO_DAY, day, false)).toBe('提出ずみとしました（このブラウザーには保存できていません）。日は記録していません。');
    expect(doneText(NO_DAY, day)).toBe('日は記録していません');
  });

  it('日を記録していない提出も、保存されていた記録から、そのまま読む', () => {
    expect(cleanAppRecords({ x: { ...newAppRecord(), done: NO_DAY } }).x?.done).toBe(NO_DAY);
  });
});

describe('下書きがあるか', () => {
  const spec = { ...DRAFT, parts: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] };
  const rec = (draft: Record<string, string>) => ({ ...newAppRecord(), draft });
  const both = (draft: Record<string, string>) => [hasDraft(spec, rec(draft)), hasDraftText(spec, rec(draft))];

  it('作ってあるか（欄を出すか）は、文があるかとは別。どの欄を消しても、欄は残る', () => {
    expect(both({})).toEqual([false, false]);
    expect(both({ a: '', b: ' ' })).toEqual([true, false]);
    expect(both({ a: '文' })).toEqual([true, true]);
  });

  it('ひな形の欄に無いもの（前のひな形の欄）は、数えない。ひな形が無ければ、下書きも無い', () => {
    expect(both({ z: '文' })).toEqual([false, false]);
    expect(hasDraft(null, rec({ a: '文' }))).toBe(false);
  });
});

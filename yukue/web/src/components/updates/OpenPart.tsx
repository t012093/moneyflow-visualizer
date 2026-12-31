/** 動きを開いた中の1段：左に見出し、右に中身（電話の幅では、見出しの下に中身）。note は、見出しの下の小さな一言 */
import type { ReactNode } from 'react';

export function OpenPart({ label, note, className, children }: { label: ReactNode; note?: string; className?: string; children: ReactNode }) {
  return (
    <div className={className ? `up-part ${className}` : 'up-part'}>
      <div>
        <p className="d-sub">{label}</p>
        {note && <p className="k-hint">{note}</p>}
      </div>
      <div className="up-part-b">{children}</div>
    </div>
  );
}

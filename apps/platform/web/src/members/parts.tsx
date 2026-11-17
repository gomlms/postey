/** Small pieces shared by the Members list, the add dialog and a person's panel. */
import type { ReactElement } from 'react';
import { Badge } from '@/lib/kit';
import { statusOf, tintOf, type MemberRow } from './model';

/** A round initial on the person's own tint. */
export function Avatar({ email, size = 36 }: { email: string; size?: number }): ReactElement {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, background: tintOf(email), fontSize: size * 0.4 }}
      className="flex shrink-0 items-center justify-center rounded-full border-[1.5px] border-[#2a2622] font-semibold uppercase text-[#2a2622]"
    >
      {email.charAt(0)}
    </span>
  );
}

export function RoleBadge({ role }: { role: MemberRow['role'] }): ReactElement {
  return (
    <span
      className={`inline-flex w-fit items-center whitespace-nowrap rounded-full px-2.5 py-[3px] text-[10.5px] font-bold uppercase tracking-[0.06em] ${
        role === 'admin' ? 'bg-ink-deep text-cream' : 'border border-line text-ink-soft'
      }`}
    >
      {role === 'admin' ? 'Admin' : 'Member'}
    </span>
  );
}

export function StatusBadge({ m }: { m: MemberRow }): ReactElement {
  const st = statusOf(m);
  return <Badge tone={st.tone}>{st.label}</Badge>;
}

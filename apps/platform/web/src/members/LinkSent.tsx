/**
 * Shown after an invite or password-reset link is created: whether it was
 * emailed, and the link itself to pass on by hand when email didn't get
 * there.
 */
import type { ReactElement } from 'react';
import { Check, Copy } from 'lucide-react';
import { fmtTime } from '@/lib/api';
import { Btn, Facts } from '@/lib/kit';
import { Modal, useCopy } from '@/lib/ui';
import type { LinkResult } from './model';

export type SentLink = LinkResult & { email: string; kind: 'invite' | 'reset' };

export function LinkSent({
  result,
  onClose,
}: {
  result: SentLink;
  onClose: () => void;
}): ReactElement {
  const { copied, copy } = useCopy();
  const what = result.kind === 'invite' ? 'Invite' : 'Password reset link';
  return (
    <Modal
      title={result.emailed ? `${what} sent` : `${what} ready`}
      sub={
        result.emailed
          ? 'Emailed to their personal address. If it doesn’t arrive, send them this link yourself.'
          : 'It could not be emailed (no sending domain is on). Send them this link yourself.'
      }
      onClose={onClose}
      dismissible={false}
    >
      <div className="mt-4 flex flex-wrap gap-2">
        <input
          readOnly
          id="member-link"
          aria-label="Link"
          value={result.link}
          className="h-[38px] min-w-0 flex-[1_1_240px] rounded-full border border-line bg-paper px-3.5 font-mono text-xs text-ink outline-none focus:border-accent"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Btn variant="secondary" onClick={() => copy(result.link)}>
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy link'}
        </Btn>
      </div>
      <div className="mt-4">
        <Facts
          rows={[
            ['Signs in as', <span className="font-mono text-xs">{result.email}</span>],
            ['Expires', fmtTime(result.expires_at)],
          ]}
        />
      </div>
      <p className="mt-2 border-t border-paper-deep pt-3 text-[12.5px] leading-relaxed text-ink-soft">
        Anyone with this link can set the password for {result.email}. Share it only with them.
      </p>
      <div className="mt-5 flex justify-end">
        <Btn onClick={onClose}>Done</Btn>
      </div>
    </Modal>
  );
}

/**
 * The "Add a member" dialog. First who they are (an employee with a mailbox,
 * or another admin), then the few fields that kind needs. The invite goes
 * to their personal email.
 */
import { useState, type FormEvent, type ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Btn, Label } from '@/lib/kit';
import { Sticker, type StickerName } from '@/lib/stickers';
import { Dropdown, ErrorNote, Modal } from '@/lib/ui';
import type { LinkResult } from './model';

type Kind = 'member' | 'admin';

function KindCard({
  icon,
  title,
  text,
  selected,
  onSelect,
}: {
  icon: StickerName;
  title: string;
  text: string;
  selected: boolean;
  onSelect: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex min-w-0 flex-1 basis-[200px] items-start gap-[11px] rounded-xl border px-3.5 py-3 text-left transition ${
        selected
          ? 'border-ink-deep bg-card shadow-[0_0_0_1px_#1c1916]'
          : 'border-line-soft bg-paper hover:border-line'
      }`}
    >
      <Sticker name={icon} className="h-[22px] w-[22px] shrink-0" />
      <span>
        <span className="block text-[13px] font-semibold text-ink">{title}</span>
        <span className="mt-0.5 block text-[12.5px] leading-normal text-ink-soft">{text}</span>
      </span>
    </button>
  );
}

const field =
  'h-11 w-full rounded-[11px] border border-line bg-paper px-3.5 text-sm text-ink outline-none transition placeholder:text-ink-soft/45 focus:border-accent focus:ring-[3px] focus:ring-accent/15';

export function AddMember({
  onClose,
  onSent,
}: {
  onClose: () => void;
  onSent: (r: LinkResult & { email: string }) => void;
}): ReactElement {
  const qc = useQueryClient();
  const domains = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.get<{ id: string; name: string; status: string }[]>('/api/domains'),
  });
  const usable = (domains.data ?? []).filter((d) => d.status !== 'archived');
  const [kind, setKind] = useState<Kind>('member');
  const [local, setLocal] = useState('');
  const [domainId, setDomainId] = useState('');
  const [contact, setContact] = useState('');
  const domain = domainId || usable[0]?.id || '';
  const asAdmin = kind === 'admin';
  // A member needs a mailbox, and a mailbox needs a domain.
  const noDomain = !asAdmin && !domains.isLoading && usable.length === 0;

  const invite = useMutation({
    mutationFn: () =>
      api.post<LinkResult & { id: string; email: string }>(
        '/api/members',
        asAdmin
          ? { role: 'admin', email: contact.trim() }
          : {
              role: 'member',
              domain_id: domain,
              local_part: local.trim(),
              contact_email: contact.trim(),
            }
      ),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['members'] });
      void qc.invalidateQueries({ queryKey: ['inbox-addresses'] });
      onSent(r);
    },
  });
  const ready = asAdmin
    ? contact.includes('@')
    : Boolean(local.trim() && domain && contact.includes('@'));
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (ready && !invite.isPending) invite.mutate();
  };

  return (
    <Modal title="Add a member" sub="They get an invite link by email." onClose={onClose}>
      <form onSubmit={submit} className="mt-4 grid gap-4">
        <div className="grid gap-1.5">
          <Label>Who are they</Label>
          <div role="radiogroup" aria-label="Who are they" className="flex flex-wrap gap-2.5">
            <KindCard
              icon="inbox"
              title="An employee"
              text="Gets one mailbox and signs in with it. Sees nothing else."
              selected={!asAdmin}
              onSelect={() => setKind('member')}
            />
            <KindCard
              icon="key"
              title="An admin"
              text="Manages everything, except members' own mailboxes."
              selected={asAdmin}
              onSelect={() => setKind('admin')}
            />
          </div>
        </div>

        {noDomain ? (
          <p className="rounded-[11px] bg-warn-soft px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#6b4a00]">
            An employee&apos;s mailbox lives on one of your domains, and there isn&apos;t one yet.
            Add a domain first, or add them as an admin.
          </p>
        ) : (
          <>
            {!asAdmin && (
              <div>
                <label htmlFor="member-local" className="mb-1.5 block">
                  <Label>Their mailbox</Label>
                </label>
                <div className="flex items-stretch">
                  <input
                    id="member-local"
                    autoFocus
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={local}
                    onChange={(e) => setLocal(e.target.value.toLowerCase())}
                    placeholder="sam"
                    className={`${field} min-w-0 flex-1 rounded-r-none font-mono`}
                  />
                  <span className="flex items-center border-y border-line bg-paper-deep px-2.5 font-mono text-sm text-ink-soft">
                    @
                  </span>
                  <div className="min-w-[180px] [&_button]:h-11 [&_button]:rounded-l-none [&_button]:rounded-r-[11px]">
                    <Dropdown
                      full
                      value={domain}
                      onChange={setDomainId}
                      options={usable.map((d) => ({ value: d.id, label: d.name }))}
                    />
                  </div>
                </div>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
                  This is also what they sign in with. Postey creates the mailbox if it doesn&apos;t
                  exist yet.
                </p>
              </div>
            )}

            <div>
              <label htmlFor="member-contact" className="mb-1.5 block">
                <Label>{asAdmin ? 'Their email' : 'Their personal email'}</Label>
              </label>
              <input
                id="member-contact"
                type="email"
                autoFocus={asAdmin}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="sam.rivera@gmail.com"
                className={field}
              />
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
                {asAdmin
                  ? 'They sign in with this, and the invite goes here. The link works once and expires in 7 days.'
                  : 'The invite and any password-reset link go here. Never used to sign in. The link works once and expires in 7 days.'}
              </p>
            </div>
          </>
        )}

        <ErrorNote error={invite.error} />
        <div className="flex justify-end gap-1.5">
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn type="submit" disabled={!ready || invite.isPending || noDomain}>
            {invite.isPending ? 'Sending…' : 'Send invite'}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}

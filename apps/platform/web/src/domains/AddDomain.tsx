/**
 * The "Add a domain" dialog. Only the name is asked: sending is set up on
 * the domain's own page, and receiving is turned on from its card there.
 * Postey reads the name's public DNS while it is typed and says what it
 * found before anything is saved.
 */
import { useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, TriangleAlert } from 'lucide-react';
import { api } from '@/lib/api';
import { Sticker } from '@/lib/stickers';
import { ErrorNote, Modal } from '@/lib/ui';
import { Btn, Label } from '@/lib/kit';

interface Inspect {
  name: string;
  zone: string | null;
  is_subdomain: boolean | null;
  cloudflare_dns: boolean | null;
  apex_routing: boolean | null;
  existing_id: string | null;
}

const HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i;

function Fact({ ok, children }: { ok: boolean; children: string }): ReactElement {
  const Icon = ok ? Check : TriangleAlert;
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[12.5px] ${ok ? 'text-ink' : 'font-medium text-[#8a5c00]'}`}
    >
      <Icon
        aria-hidden
        className={`h-3.5 w-3.5 ${ok ? 'text-ok' : 'text-[#8a5c00]'}`}
        strokeWidth={2.6}
      />
      {children}
    </span>
  );
}

function Lane({
  icon,
  title,
  children,
}: {
  icon: 'emails' | 'inbox';
  title: string;
  children: string;
}): ReactElement {
  return (
    <div className="flex min-w-0 flex-1 basis-[180px] items-start gap-[11px] rounded-xl border border-line-soft bg-paper px-3.5 py-3">
      <Sticker name={icon} className="h-[22px] w-[22px] shrink-0" />
      <div>
        <div className="text-[13px] font-semibold text-ink">{title}</div>
        <div className="mt-0.5 text-[12.5px] leading-normal text-ink-soft">{children}</div>
      </div>
    </div>
  );
}

export function AddDomain({
  onAdded,
  onClose,
}: {
  onAdded: (id: string) => void;
  onClose: () => void;
}): ReactElement {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(name.trim().toLowerCase()), 400);
    return () => clearTimeout(t);
  }, [name]);
  const inspect = useQuery({
    queryKey: ['domain-inspect', debounced],
    queryFn: () => api.get<Inspect>(`/api/domains/inspect?name=${encodeURIComponent(debounced)}`),
    enabled: HOST.test(debounced),
    staleTime: 60_000,
  });
  const add = useMutation({
    mutationFn: () => api.post<{ id: string }>('/api/domains', { name: name.trim().toLowerCase() }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['domains'] });
      void qc.invalidateQueries({ queryKey: ['counts'] });
      onAdded(created.id);
    },
  });
  const typed = name.trim().toLowerCase();
  const valid = HOST.test(typed);
  // Only show findings for exactly what is in the field right now.
  const f = HOST.test(debounced) && debounced === typed ? inspect.data : undefined;
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (valid && !f?.existing_id) add.mutate();
  };

  return (
    <Modal title="Add a domain" sub="Postey reads its DNS as you type." onClose={onClose}>
      <form onSubmit={submit} className="mt-4 grid gap-4">
        <div>
          <label htmlFor="domain-name" className="mb-1.5 block">
            <Label>Domain</Label>
          </label>
          <input
            autoFocus
            id="domain-name"
            placeholder="mail.yourcompany.com"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-11 w-full rounded-[11px] border border-line bg-paper px-3.5 font-mono text-sm text-ink outline-none transition placeholder:text-ink-soft/45 focus:border-accent focus:ring-[3px] focus:ring-accent/15"
          />
          <div
            className="mt-2.5 flex min-h-[20px] flex-wrap gap-x-[18px] gap-y-1.5"
            aria-live="polite"
          >
            {typed.length > 3 && !valid && (
              <span className="text-[12.5px] text-ink-soft">
                Type a full name, like mail.yourcompany.com
              </span>
            )}
            {valid && !f && inspect.isFetching && (
              <span className="text-[12.5px] text-ink-soft">Reading DNS…</span>
            )}
            {f?.existing_id && <Fact ok={false}>Already added</Fact>}
            {f && !f.existing_id && f.zone === null && (
              <Fact ok={false}>DNS doesn&apos;t answer for this name yet</Fact>
            )}
            {f && !f.existing_id && f.zone !== null && (
              <>
                <Fact ok={Boolean(f.cloudflare_dns)}>
                  {f.cloudflare_dns ? 'Cloudflare DNS' : `${f.zone} isn't on Cloudflare DNS`}
                </Fact>
                <Fact ok>{f.is_subdomain ? `Subdomain of ${f.zone}` : 'Zone apex'}</Fact>
              </>
            )}
          </div>
          {f && !f.existing_id && f.zone !== null && !f.cloudflare_dns && (
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">
              Email Service only works for domains whose DNS is on Cloudflare. You can add it now,
              but setup can&apos;t finish until {f.zone} moves.
            </p>
          )}
        </div>

        <div className="grid gap-1.5">
          <Label>What happens next</Label>
          <div className="flex flex-wrap gap-2.5">
            <Lane icon="emails" title="Sending">
              One step in Cloudflare. Postey checks it for you.
            </Lane>
            <Lane icon="inbox" title="Receiving">
              Optional. Turn it on from the domain&apos;s page, now or later.
            </Lane>
          </div>
        </div>

        <ErrorNote error={add.error} />
        <div className="flex justify-end gap-1.5">
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn type="submit" disabled={add.isPending || !valid || Boolean(f?.existing_id)}>
            {add.isPending ? 'Adding…' : 'Add domain'}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}

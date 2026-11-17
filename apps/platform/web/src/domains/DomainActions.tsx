/**
 * Archive, unarchive and delete for one domain, with their confirmations.
 * `onDone` gets the domain and the status it ended up in (`deleted` after a
 * delete).
 */
import { useState, type ReactElement } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ConfirmDialog, ErrorNote } from '@/lib/ui';
import type { DomainRow } from './model';
import { Btn } from '@/lib/kit';

type Pending = { kind: 'archive' | 'unarchive' | 'delete'; d: DomainRow } | null;

export function DomainActions({
  d,
  onDone,
  onBusy,
}: {
  d: DomainRow;
  onDone?: (id: string, status: string) => void;
  onBusy?: (busy: boolean) => void;
}): ReactElement {
  const qc = useQueryClient();
  const [pending, setPending] = useState<Pending>(null);
  const run = useMutation({
    mutationFn: async (p: NonNullable<Pending>) => {
      onBusy?.(true);
      if (p.kind === 'archive') await api.post(`/api/domains/${p.d.id}/archive`);
      if (p.kind === 'unarchive') await api.post(`/api/domains/${p.d.id}/activate`);
      if (p.kind === 'delete') await api.delete(`/api/domains/${p.d.id}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['domains'] }),
        qc.invalidateQueries({ queryKey: ['counts'] }),
        qc.invalidateQueries({ queryKey: ['domain-setup', p.d.id] }),
        // A delete also removes the domain's inbox addresses and mail,
        // revokes its scoped keys and unscopes its templates.
        ...(p.kind === 'delete'
          ? ['inbox-addresses', 'inbox-messages', 'keys', 'templates'].map((key) =>
              qc.invalidateQueries({ queryKey: [key] })
            )
          : []),
      ]);
      return p;
    },
    onSettled: () => onBusy?.(false),
    onSuccess: (p) => {
      setPending(null);
      onDone?.(
        p.d.id,
        p.kind === 'archive' ? 'archived' : p.kind === 'unarchive' ? 'active' : 'deleted'
      );
    },
  });
  const open = (kind: NonNullable<Pending>['kind']): void => {
    run.reset();
    setPending({ kind, d });
  };
  const cancel = (): void => {
    run.reset();
    setPending(null);
  };

  return (
    <>
      <div className="flex items-center justify-end gap-2">
        {d.status === 'archived' && (
          <Btn variant="secondary" onClick={() => open('unarchive')}>
            Unarchive
          </Btn>
        )}
        {d.status === 'active' && (
          <Btn variant="secondary" onClick={() => open('archive')}>
            Archive
          </Btn>
        )}
        {/* An active domain is archived first: that is what stops sending. */}
        {d.status !== 'active' && (
          <Btn variant="danger" onClick={() => open('delete')}>
            Delete
          </Btn>
        )}
      </div>

      {pending?.kind === 'delete' && (
        <ConfirmDialog
          title={`Delete ${d.name}?`}
          sub="This cannot be undone."
          confirmLabel="Delete domain"
          confirmWord={d.name}
          busy={run.isPending}
          onConfirm={() => run.mutate(pending)}
          onCancel={cancel}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            The domain is unregistered from this instance and sending from{' '}
            <code className="font-mono">@{d.name}</code> stops immediately. A domain with send
            history can't be deleted: archive it instead.
          </p>
          {(d.key_count > 0 || d.template_count > 0 || d.address_count > 0) && (
            <ul className="mt-3 space-y-1 rounded-[10px] bg-bad-soft px-3.5 py-3 text-xs leading-relaxed text-[#7a1f16]">
              {d.key_count > 0 && (
                <li>
                  • {d.key_count} API key{d.key_count > 1 ? 's' : ''} scoped to this domain will be
                  revoked
                </li>
              )}
              {d.template_count > 0 && (
                <li>
                  • {d.template_count} scoped template{d.template_count > 1 ? 's' : ''} become
                  shared
                </li>
              )}
              {d.address_count > 0 && (
                <li>
                  • {d.address_count} inbox address{d.address_count > 1 ? 'es' : ''} and their
                  stored mail are deleted
                </li>
              )}
              <li>• Suppressions scoped to this domain are removed</li>
            </ul>
          )}
          <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-soft">
            Nothing changes in Cloudflare: onboarding, DNS records and routing rules stay as they
            are, and re-adding the domain later picks them right back up.
          </p>
          <ErrorNote error={run.error} />
        </ConfirmDialog>
      )}

      {pending?.kind === 'archive' && (
        <ConfirmDialog
          title={`Archive ${d.name}?`}
          sub="You can unarchive it any time."
          confirmLabel="Archive domain"
          danger={false}
          busy={run.isPending}
          onConfirm={() => run.mutate(pending)}
          onCancel={cancel}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            Sending from <code className="font-mono">@{d.name}</code> stops immediately: the API
            rejects new sends for it. The email history, scoped keys, and templates stay exactly as
            they are, and unarchiving proves the account again and turns sending back on.
            {d.address_count > 0 &&
              ` Receiving is separate: its ${d.address_count} inbox address${d.address_count > 1 ? 'es keep' : ' keeps'} receiving until you turn receiving off.`}
          </p>
          <ErrorNote error={run.error} />
        </ConfirmDialog>
      )}

      {pending?.kind === 'unarchive' && (
        <ConfirmDialog
          title={`Unarchive ${d.name}?`}
          sub="Re-verifies the onboarding records, then turns sending back on."
          confirmLabel="Unarchive domain"
          danger={false}
          busy={run.isPending}
          onConfirm={() => run.mutate(pending)}
          onCancel={cancel}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-soft">
            Sending from <code className="font-mono">@{d.name}</code> resumes as soon as Cloudflare
            accepts a test send from it. Keys, templates and the email history were never touched.
          </p>
          <ErrorNote error={run.error} />
        </ConfirmDialog>
      )}
    </>
  );
}

import type { ReactElement } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { DomainPage, TABS, type Tab } from '@/domains/DomainPage';

/* One tab of a domain's page: /domains/:id/sending, /receiving, /mailboxes. */
export const Route = createFileRoute('/domains/$id/$tab')({
  beforeLoad: ({ params }) => {
    // An unknown tab goes to the domain, which picks one.
    if (!TABS.includes(params.tab as Tab)) {
      throw redirect({ to: '/domains/$id', params: { id: params.id }, replace: true });
    }
  },
  component: DomainTab,
});

function DomainTab(): ReactElement {
  const { id, tab } = Route.useParams();
  return <DomainPage id={id} tab={tab as Tab} />;
}

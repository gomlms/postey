import type { ReactElement } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { DomainPage } from '@/domains/DomainPage';

/* /domains/:id carries no tab. The page picks the one that needs the person
 * and moves to /domains/:id/<tab>. */
export const Route = createFileRoute('/domains/$id/')({
  component: DomainLanding,
});

function DomainLanding(): ReactElement {
  const { id } = Route.useParams();
  return <DomainPage id={id} tab={undefined} />;
}

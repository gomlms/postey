import { createFileRoute, redirect } from '@tanstack/react-router';

/* Domains is the dashboard's home: the one page that spans both
 * capabilities. The sending dashboard lives under Sending. */
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({ to: '/domains' });
  },
});

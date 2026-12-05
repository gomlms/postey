import { describe, expect, test } from 'bun:test';
import { deliverNow, type DeliverArgs } from '../apps/platform/send/src/deliver';

/** The sender the send_email binding gets. Its runtime refuses an address object without a string name. */
async function sentFrom(fromName: string | null): Promise<unknown> {
  let from: unknown;
  const stmt = { bind: () => stmt, run: async () => ({}), all: async () => ({ results: [] }), first: async () => null };
  const env = {
    DB: { prepare: () => stmt, batch: async () => [] },
    EMAIL: {
      send: async (m: { from: unknown }) => {
        from = m.from;
        return { messageId: '<x@acme.dev>' };
      },
    },
  };
  const args: DeliverArgs = {
    id: 'msg_1',
    domainId: 'dom_1',
    fromEmail: 'hi@acme.dev',
    fromName,
    replyTo: null,
    subject: 'Re: hello',
    headers: null,
    tagsJson: null,
    lists: { to: ['sam@example.com'], cc: [], bcc: [] },
    html: null,
    text: 'x',
  };
  await deliverNow(env as unknown as Parameters<typeof deliverNow>[0], { waitUntil: () => {} }, args);
  return from;
}

describe('deliverNow sender', () => {
  test('a reply with no display name sends a bare address string', async () => {
    expect(await sentFrom(null)).toBe('hi@acme.dev');
  });
  test('a display name sends the address object', async () => {
    expect(await sentFrom('Acme')).toEqual({ email: 'hi@acme.dev', name: 'Acme' });
  });
});

import { describe, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import {
  contentDisposition,
  likeContains,
  pageLimit,
  parseAddress,
  renderTemplate,
  replyThreadHeaders,
  sendEmailSchema,
  signWebhook,
  webhookSignatureHeaders,
} from '../packages/shared/src/index';

const valid = { from: 'Acme <hi@acme.dev>', to: 'sam@example.com', subject: 'Hello', text: 'x' };

describe('sendEmailSchema', () => {
  test('accepts a minimal send', () => {
    expect(sendEmailSchema.safeParse(valid).success).toBe(true);
  });

  test('accepts the full Resend-compatible shape', () => {
    const r = sendEmailSchema.safeParse({
      ...valid,
      from: { email: 'hi@acme.dev', name: 'Acme' },
      to: ['a@example.com', 'b@example.com'],
      cc: 'c@example.com',
      reply_to: ['r@example.com'],
      headers: { 'X-Campaign': 'welcome' },
      variables: { name: 'Sam', count: 3, vip: true },
      scheduled_at: '2026-12-04T10:00:00+05:30',
      tags: [{ name: 'kind', value: 'welcome' }],
      attachments: [{ filename: 'a.txt', content: 'aGk=', disposition: 'attachment' }],
    });
    expect(r.success).toBe(true);
  });

  test('refuses header injection through the subject', () => {
    expect(sendEmailSchema.safeParse({ ...valid, subject: 'Hi\r\nBcc: x@evil.com' }).success).toBe(
      false
    );
  });

  test('refuses header injection through a custom header value or name', () => {
    expect(
      sendEmailSchema.safeParse({ ...valid, headers: { 'X-A': 'ok\nBcc: x@evil.com' } }).success
    ).toBe(false);
    expect(sendEmailSchema.safeParse({ ...valid, headers: { 'Bad Name': 'v' } }).success).toBe(
      false
    );
  });

  test('refuses invalid recipients and too many of them', () => {
    expect(sendEmailSchema.safeParse({ ...valid, to: 'not-an-email' }).success).toBe(false);
    const many = Array.from({ length: 51 }, (_, i) => `u${i}@example.com`);
    expect(sendEmailSchema.safeParse({ ...valid, to: many }).success).toBe(false);
  });

  test('refuses non-scalar template variables', () => {
    expect(sendEmailSchema.safeParse({ ...valid, variables: { a: { b: 1 } } }).success).toBe(
      false
    );
  });
});

describe('parseAddress', () => {
  test('reads "Name <addr>", bare addresses and objects, lowercasing the address', () => {
    expect(parseAddress('Acme Team <Hi@Acme.dev>')).toEqual({ email: 'hi@acme.dev', name: 'Acme Team' });
    expect(parseAddress('"Acme" <hi@acme.dev>')).toEqual({ email: 'hi@acme.dev', name: 'Acme' });
    expect(parseAddress('  hi@acme.dev ')).toEqual({ email: 'hi@acme.dev' });
    expect(parseAddress({ email: 'HI@acme.dev', name: 'A' })).toEqual({ email: 'hi@acme.dev', name: 'A' });
  });

  test('returns null for junk', () => {
    expect(parseAddress('nobody')).toBeNull();
    expect(parseAddress('a <b@c> <d@e>')).toBeNull();
  });
});

describe('renderTemplate', () => {
  test('escapes {{var}} in HTML and inserts {{{var}}} raw', () => {
    const vars = { name: '<script>x</script>', link: '<a href="/x">x</a>' };
    expect(renderTemplate('Hi {{name}}', vars, { html: true })).toBe(
      'Hi &lt;script&gt;x&lt;/script&gt;'
    );
    expect(renderTemplate('{{{ link }}}', vars, { html: true })).toBe('<a href="/x">x</a>');
  });

  test('leaves plain text unescaped and drops unknown variables', () => {
    expect(renderTemplate('{{a}} & {{missing}}!', { a: 'Tom & Jerry' })).toBe('Tom & Jerry & !');
  });
});

describe('webhook signing', () => {
  test('signWebhook is HMAC-SHA256 of the body, hex, prefixed', async () => {
    const expected = createHmac('sha256', 'whsec_test').update('{"a":1}').digest('hex');
    expect(await signWebhook('whsec_test', '{"a":1}')).toBe(`sha256=${expected}`);
  });

  test('V2 signature covers "<timestamp>.<body>"', async () => {
    const h = await webhookSignatureHeaders('whsec_test', 'body');
    const ts = h['Postey-Timestamp'];
    expect(Math.abs(Number(ts) - Date.now() / 1000)).toBeLessThan(5);
    const expected = createHmac('sha256', 'whsec_test').update(`${ts}.body`).digest('hex');
    expect(h['Postey-Signature-V2']).toBe(`sha256=${expected}`);
  });
});

describe('replyThreadHeaders', () => {
  test('chains References and sets In-Reply-To', () => {
    expect(
      replyThreadHeaders({ message_id_header: 'b@x', references_header: '<a@x>' })
    ).toEqual({ 'In-Reply-To': '<b@x>', References: '<a@x> <b@x>' });
  });

  test('falls back to the send it answered, and dedupes', () => {
    expect(
      replyThreadHeaders({ message_id_header: '<b@x>', parent_provider_message_id: '<b@x>' })
    ).toEqual({ 'In-Reply-To': '<b@x>', References: '<b@x>' });
  });

  test('returns undefined with nothing to thread on, and caps long chains at 30', () => {
    expect(replyThreadHeaders({ message_id_header: null })).toBeUndefined();
    const refs = Array.from({ length: 40 }, (_, i) => `<m${i}@x>`).join(' ');
    const out = replyThreadHeaders({ message_id_header: 'last@x', references_header: refs })!;
    const list = out.References.split(' ');
    expect(list).toHaveLength(30);
    expect(list[0]).toBe('<m0@x>');
    expect(list.at(-1)).toBe('<last@x>');
  });
});

describe('small helpers', () => {
  test('pageLimit clamps and falls back', () => {
    expect(pageLimit(undefined, 20, 100)).toBe(20);
    expect(pageLimit('-1', 20, 100)).toBe(20);
    expect(pageLimit('abc', 20, 100)).toBe(20);
    expect(pageLimit('500', 20, 100)).toBe(100);
    expect(pageLimit('7', 20, 100)).toBe(7);
  });

  test('likeContains escapes LIKE wildcards', () => {
    expect(likeContains('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });

  test('contentDisposition survives quotes, CR/LF and non-ASCII', () => {
    const v = contentDisposition('attachment', '简历 "final"\r\n.pdf');
    expect(v).not.toMatch(/[\r\n]/);
    expect(v).toStartWith('attachment; filename="');
    expect(() => new Headers({ 'Content-Disposition': v })).not.toThrow();
  });
});

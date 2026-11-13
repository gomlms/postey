import type { ReactElement, ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { SiteChrome, usePageTitle } from '../site/chrome';

export const Route = createFileRoute('/docs')({
  component: DocsPage,
});

/* One-page reference. Everything here describes shipped behavior - when the
 * platform changes, this page changes in the same batch. */

function H2({ id, children }: { id: string; children: ReactNode }): ReactElement {
  return (
    <h2 id={id} className="display mt-16 scroll-mt-24 font-display text-3xl text-ink first:mt-0">
      <a href={`#${id}`} className="hover:text-accent">
        {children}
      </a>
    </h2>
  );
}

function H3({ children }: { children: ReactNode }): ReactElement {
  return <h3 className="mt-8 font-display text-lg font-semibold text-ink">{children}</h3>;
}

function P({ children }: { children: ReactNode }): ReactElement {
  return <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">{children}</p>;
}

function Code({ children }: { children: string }): ReactElement {
  return (
    <pre className="mt-4 overflow-x-auto rounded-xl bg-ink-deep p-4 font-mono text-[12.5px] leading-relaxed text-cream/90">
      <code>{children}</code>
    </pre>
  );
}

function Mono({ children }: { children: ReactNode }): ReactElement {
  return (
    <code className="rounded bg-paper-deep px-1.5 py-0.5 font-mono text-[13px] text-ink">
      {children}
    </code>
  );
}

function FieldTable({ rows }: { rows: [string, string][] }): ReactElement {
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-line-soft bg-white">
      <table className="w-full text-left text-sm">
        <tbody className="divide-y divide-line-soft">
          {rows.map(([field, desc]) => (
            <tr key={field}>
              <td className="whitespace-nowrap px-4 py-2.5 align-top font-mono text-[12.5px] font-semibold text-ink">
                {field}
              </td>
              <td className="px-4 py-2.5 text-[13.5px] leading-relaxed text-ink-soft">{desc}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const NAV: { id: string; label: string }[] = [
  { id: 'quickstart', label: 'Quickstart' },
  { id: 'auth', label: 'Authentication' },
  { id: 'api', label: 'Send API' },
  { id: 'replies', label: 'Replies API' },
  { id: 'webhooks', label: 'Webhooks' },
  { id: 'inbox', label: 'Inbox setup' },
  { id: 'mcp', label: 'MCP for agents' },
  { id: 'updates', label: 'Updates' },
  { id: 'security', label: 'Security' },
  { id: 'backups', label: 'Backups' },
];

function DocsPage(): ReactElement {
  usePageTitle('Docs');
  return (
    <SiteChrome>
      <main className="mx-auto flex max-w-6xl gap-12 px-5 py-16">
        {/* sticky section nav */}
        <nav className="sticky top-24 hidden h-max w-44 shrink-0 lg:block">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
            On this page
          </p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {NAV.map((n) => (
              <li key={n.id}>
                <a href={`#${n.id}`} className="text-ink-soft transition hover:text-ink">
                  {n.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <article className="min-w-0 max-w-3xl">
          <p className="text-[15px] font-medium text-accent">Docs</p>
          <h1 className="display mt-2 font-display text-4xl text-ink sm:text-5xl">
            The whole platform on one page
          </h1>
          <P>
            Postey runs in your Cloudflare account, so every URL below is on <strong>your</strong>{' '}
            Workers - the API lives at{' '}
            <Mono>https://&lt;instance&gt;-send.&lt;subdomain&gt;.workers.dev</Mono> and the
            dashboard at <Mono>https://&lt;instance&gt;-api.&lt;subdomain&gt;.workers.dev</Mono>.
            This page documents shipped behavior - the API is deliberately small enough to read in
            one sitting.
          </P>

          <H2 id="quickstart">Quickstart</H2>
          <P>
            <a className="font-semibold text-accent-deep underline" href="/deploy">
              Deploy Postey
            </a>{' '}
            (a Workers Paid plan and a domain on Cloudflare DNS are the prerequisites). In the
            dashboard, open your domain under <strong>Domains</strong>: the Sending card walks the
            one Cloudflare step (Onboard Domain), then turns sending on by itself. Create an API
            key, and send:
          </P>
          <Code>{`curl https://<instance>-send.<subdomain>.workers.dev/api/emails \\
  -H "Authorization: Bearer pk_live_…" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "Acme <hello@yourdomain.com>",
    "to": ["customer@example.com"],
    "subject": "Your receipt",
    "html": "<h1>Thanks!</h1>"
  }'

→ 200 { "id": "msg_8fk2…" }`}</Code>
          <P>
            Resend SDKs work as-is: point the client's base URL at your instance and swap the key.
            The SDK's <Mono>POST /emails</Mono> path is served alongside{' '}
            <Mono>POST /api/emails</Mono>.
          </P>

          <H2 id="auth">Authentication</H2>
          <P>
            Every API request carries <Mono>Authorization: Bearer pk_live_…</Mono>. Keys are created
            in the dashboard, hashed at rest, and optionally scoped to one domain - a scoped key can
            only send from, and read mail belonging to, that domain. Revocation is immediate.
          </P>
          <P>
            Admins create <b>admin keys</b>, which use the whole API. Members (people an admin
            invited, each with their own mailbox) create <b>inbox keys</b>: they work only on the
            Replies API and the MCP server, and only for that member&apos;s mailboxes - their own
            and any shared inbox they were given, or just one of them. Anything else answers{' '}
            <Mono>403 restricted_api_key</Mono>. An inbox key stops working the moment its owner is
            paused or removed, and loses a shared inbox the moment it is taken away from them.
          </P>
          <P>
            A member&apos;s own mailbox (the address they sign in with) is private: admin keys
            don&apos;t list or read its mail, don&apos;t see what it sent, can&apos;t send from it (
            <Mono>403 invalid_from_address</Mono>), and webhooks don&apos;t fire for it. Shared
            inboxes and other addresses work as before.
          </P>

          <H2 id="api">Send API</H2>
          <H3>POST /api/emails</H3>
          <FieldTable
            rows={[
              ['from', 'Sender - "Name <addr@yourdomain>" or a bare address on an active domain.'],
              ['to, cc, bcc', 'Recipient addresses (arrays; to also accepts a single string).'],
              ['subject', 'Subject line. Optional when template_id supplies one.'],
              ['html, text', 'Body parts - at least one required (or use a template).'],
              ['reply_to', 'Optional Reply-To address.'],
              ['headers', 'Optional custom headers (string map).'],
              ['tags', 'Optional [{ name, value }] pairs, echoed in webhooks.'],
              [
                'attachments',
                'Optional [{ filename, content (base64), content_type?, disposition?, content_id? }]. Inline images: disposition "inline" + reference as cid:<content_id> in the HTML.',
              ],
              [
                'template_id',
                'Send a stored template by id or slug; variables fills its {{placeholders}}. In the HTML part values are HTML-escaped; use {{{placeholder}}} to insert trusted HTML as-is.',
              ],
              [
                'idempotency_key',
                'Also accepted as an Idempotency-Key header (header wins). Retries with the same key return the same message; a previously failed message is re-attempted, not replayed. The same key with a different payload is refused with 409 invalid_idempotent_request.',
              ],
            ]}
          />
          <H3>Responses are Cloudflare's real answer</H3>
          <P>
            Delivery happens inline in the request - there is no queue pretending a send worked.{' '}
            <Mono>200</Mono> means Email Service accepted the message. <Mono>429</Mono> with{' '}
            <Mono>Retry-After</Mono> means the reputation-gated daily cap hit - back off and retry.{' '}
            <Mono>422</Mono> is a validation or suppression rejection - including Cloudflare
            refusing a multi-recipient send because one address is on its suppression list, in which
            case no one received it; <Mono>502</Mono> is an upstream failure, safe to retry under
            the same idempotency key. <Mono>409</Mono> means the idempotency key was reused with a
            different payload (<Mono>invalid_idempotent_request</Mono>), or that an earlier request
            with the same key is still sending (<Mono>concurrent_idempotent_requests</Mono>) - retry
            in a few seconds. A <Mono>409</Mono> with <Mono>outcome_unknown</Mono> means an earlier
            attempt stopped before Postey recorded Cloudflare's answer, so it may have been sent: it
            is never re-sent under that key. Check <Mono>GET /api/emails/:id</Mono>, and use a new
            key if it still needs to go out.
          </P>
          <H3>Limits</H3>
          <FieldTable
            rows={[
              [
                'Recipients',
                'At most 50 per email, across to, cc and bcc (an Email Service limit).',
              ],
              ['Attachments', '4 MiB total, decoded, per email.'],
              [
                'Email size',
                'Bodies and attachments together up to 4.5 MiB (Cloudflare refuses messages over 5 MiB); larger is refused with 422 payload_too_large before anything is stored. Request bodies over 12 MB get 413.',
              ],
              ['Inbound mail', "Up to 25 MiB per message (Email Routing's limit)."],
              [
                'Daily volume',
                'Set by Cloudflare per account and raised with clean sending; hitting it returns 429.',
              ],
              ['Scheduling', 'scheduled_at is refused with 422 - emails send immediately.'],
              ['Batch', 'No batch endpoint yet: one request per email.'],
            ]}
          />
          <H3>Reading sends</H3>
          <P>
            <Mono>GET /api/emails</Mono> lists sends newest first; <Mono>GET /api/emails/:id</Mono>{' '}
            returns one message with per-recipient status, lifecycle timestamps, and errors.
            Delivery states upgrade asynchronously (sent → delivered / bounced / complained) as
            Cloudflare's events arrive.
          </P>
          <P>
            Lists answer <Mono>{'{ object: "list", has_more, data }'}</Mono>, like Resend.{' '}
            <Mono>?limit</Mono> takes up to 100 (default 20). To page back, pass{' '}
            <Mono>?after=</Mono> the last id you received; <Mono>?before=</Mono> an id pages the
            other way, to newer items.
          </P>
          <H3>Errors</H3>
          <P>
            Error bodies follow Resend's shape, so its SDKs read them as they do Resend's:{' '}
            <Mono>{'{ statusCode, name, message }'}</Mono>, where <Mono>name</Mono> is a stable
            identifier such as <Mono>validation_error</Mono>, <Mono>missing_api_key</Mono>,{' '}
            <Mono>invalid_api_key</Mono>, <Mono>rate_limit_exceeded</Mono> or{' '}
            <Mono>daily_quota_exceeded</Mono>. The same text is also in <Mono>error</Mono>, and
            Cloudflare's own code, when there is one, in <Mono>code</Mono>.
          </P>

          <H2 id="replies">Replies API</H2>
          <P>Inbound mail stored by the Inbox is readable with the same API key:</P>
          <FieldTable
            rows={[
              [
                'GET /api/replies',
                'Inbound mail, newest first. ?unread=true filters; ?limit up to 100; page back with ?after=<last id> (see has_more).',
              ],
              [
                'GET /api/replies/:id',
                'Full content: text + html, sender, subject, the outbound message id it replies to, and attachment metadata [{ index, filename, type, size, disposition }]. Reading marks it read.',
              ],
              [
                'GET /api/replies/:id/attachments/:idx',
                'Attachment content - raw bytes by default; ?format=base64 returns a JSON envelope (4 MiB inline limit).',
              ],
              [
                'POST /api/replies/:id/reply',
                "{ text } - replies as the address that received the mail, to the sender's Reply-To when they set one, threaded via In-Reply-To, recorded in the send log like any send. Accepts an Idempotency-Key header (or idempotency_key in the body) so a retry after a timeout sends once.",
              ],
              [
                'GET /api/conversations/:id',
                'The whole exchange around any message id (msg_… or inb_…) as one chronological list - sends, replies, answers, bodies and attachment metadata included. Reading it marks inbound mail read.',
              ],
            ]}
          />

          <H2 id="webhooks">Webhooks</H2>
          <P>
            Endpoints are configured in the dashboard, each with its own signing secret. Postey
            POSTs JSON events - <Mono>email.sent</Mono>, <Mono>email.delivered</Mono>,{' '}
            <Mono>email.bounced</Mono>, <Mono>email.complained</Mono>, <Mono>email.failed</Mono>,{' '}
            <Mono>email.suppressed</Mono>, <Mono>email.reply.received</Mono> (or <Mono>*</Mono>) -
            with up to four attempts (retried after 30 s, 2 min and 10 min through the instance's
            queue) and a delivery log. A <strong>Send test</strong> button in the dashboard fires a
            signed sample event so you can verify your handler before real traffic.
          </P>
          <P>
            <Mono>email.reply.received</Mono> is full-fidelity: alongside the ids it carries the
            parsed <Mono>text</Mono> (capped at 20k chars, with <Mono>text_truncated</Mono> set when
            cut) and the attachment manifest <Mono>[{'{ index, filename, type, size }'}]</Mono> - so
            most receivers can act on a reply without fetching anything back. HTML stays behind{' '}
            <Mono>GET /api/replies/:id</Mono>.
          </P>
          <H3>Verifying signatures</H3>
          <P>
            Every delivery carries <Mono>Postey-Event</Mono> (the event name),{' '}
            <Mono>Postey-Event-Id</Mono> (the same on every retry of one event, for de-duplicating),
            <Mono>Postey-Timestamp</Mono> (Unix seconds) and <Mono>Postey-Signature-V2</Mono>:{' '}
            <Mono>sha256=</Mono> + HMAC-SHA256 of <Mono>timestamp.body</Mono> (the timestamp, a dot,
            then the raw request body), hex-encoded, keyed with the endpoint's secret. Verify
            against the raw bytes before parsing, and reject timestamps more than 5 minutes old so a
            captured request can't be replayed. <Mono>Postey-Signature</Mono> (the body alone) is
            still sent for existing receivers:
          </P>
          <Code>{`import { createHmac, timingSafeEqual } from "node:crypto";

function verifyPostey(rawBody, timestamp, signature) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = "sha256=" +
    createHmac("sha256", process.env.POSTEY_WEBHOOK_SECRET)
      .update(\`\${timestamp}.\${rawBody}\`, "utf8").digest("hex");
  const got = Buffer.from(signature ?? "");
  const want = Buffer.from(expected);
  return got.length === want.length && timingSafeEqual(got, want);
}
// verifyPostey(rawBody, req.get("Postey-Timestamp"), req.get("Postey-Signature-V2"))`}</Code>

          <H2 id="inbox">Inbox setup</H2>
          <P>
            Receiving is turned on per domain by creating its first address, on the domain's page
            under <strong>Receiving</strong>. The routing itself is two steps in Cloudflare that
            Postey never performs for you - your mail routing stays yours:
          </P>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-[15px] leading-relaxed text-ink-soft">
            <li>
              Turn on <strong>Email Routing</strong> for the domain (for a subdomain: the zone's
              Settings › Subdomains). Cloudflare adds the MX records.
            </li>
            <li>
              Set the zone's <strong>catch-all</strong> to <strong>Send to a Worker</strong> → your{' '}
              <Mono>…-inbound</Mono> worker, or add one rule per address instead.
            </li>
          </ol>
          <P>
            Mail to addresses that don't exist in Postey is rejected, so the catch-all never becomes
            a spam trap. Postey knows receiving works when mail for the domain actually reaches the
            inbound worker. It sends a test email to your address to make that happen (any email you
            send there counts too), and the domain's page ticks each step off as it sees it.
          </P>
          <P>
            Stored mail is parsed with postal-mime, threaded to the send it answers via{' '}
            <Mono>References</Mono>, kept with its attachments in your R2, and announced with an{' '}
            <Mono>email.reply.received</Mono> webhook. A mail counts as a reply to a send only when
            that send went out from the receiving domain and the mail comes from one of its
            recipients, so a forged <Mono>In-Reply-To</Mono> can't attach mail to someone else's
            thread or set the webhook's <Mono>message_id</Mono>.
          </P>

          <H2 id="mcp">MCP for agents</H2>
          <P>
            The send worker hosts an MCP server (Streamable HTTP, same Bearer key as the REST API)
            so coding agents get the whole loop - send, read replies, fetch attachments, answer:
          </P>
          <Code>{`claude mcp add --transport http postey \\
  https://<your-send-worker>/api/mcp \\
  --header "Authorization: Bearer pk_live_…"`}</Code>
          <P>
            Twelve tools: <Mono>send_email</Mono>, <Mono>get_email</Mono>, <Mono>list_emails</Mono>,{' '}
            <Mono>list_templates</Mono>, <Mono>create_template</Mono>, <Mono>list_replies</Mono>,{' '}
            <Mono>get_reply</Mono>, <Mono>get_reply_attachment</Mono>, <Mono>get_conversation</Mono>
            , <Mono>reply_to</Mono>, <Mono>suppress_address</Mono>, <Mono>list_suppressions</Mono>.
            Every tool dispatches to the real REST routes, so key scoping, idempotency, and
            suppression checks apply exactly as they do to your own code. An inbox key is offered
            only the five inbox tools (<Mono>list_replies</Mono>, <Mono>get_reply</Mono>,{' '}
            <Mono>get_reply_attachment</Mono>, <Mono>get_conversation</Mono>, <Mono>reply_to</Mono>
            ).
          </P>

          <H2 id="updates">Updates</H2>
          <P>
            Releases are prebuilt, versioned bundles (worker code + D1 migrations). Your instance
            checks the registry and applies updates with one click from the dashboard. Database
            changes only add to the schema, so an update that stops part-way leaves the running
            version working, and running it again finishes it. Nothing in an update, or in normal
            operation, gives Postey the project access to your mail.
          </P>

          <H2 id="security">Security</H2>
          <P>
            The wizard uses your Cloudflare token only for the length of a deploy, update or
            destroy, and never stores it; your instance holds no Cloudflare token at all. API keys
            are stored as SHA-256 hashes. The dashboard is single-operator: PBKDF2 password hashes,
            rate-limited sign-in, same-origin checks on writes, HttpOnly session cookies and "sign
            out everywhere". Received mail is treated as hostile - sanitized, remote images held
            back, attachments served with a locked-down CSP. Webhooks are signed with HMAC-SHA256
            per endpoint.
          </P>

          <H2 id="backups">Backups</H2>
          <P>
            Every night at 02:00 UTC the dashboard worker exports the database - every table, one
            JSON-lines file each - into your own R2 bodies bucket under{' '}
            <Mono>backups/&lt;date&gt;/</Mono>, with a <Mono>manifest.json</Mono> beside them. The
            last 14 days are kept. Bodies and attachments already live in the same bucket, so a date
            folder plus the <Mono>bodies/</Mono> and <Mono>inbox/</Mono> prefixes is a complete copy
            of the instance. The Overview shows when the last backup ran. Nothing to configure, and
            nothing leaves your account.
          </P>
        </article>
      </main>
    </SiteChrome>
  );
}

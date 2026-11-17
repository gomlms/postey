/** Domains: the list, adding one, the server-driven setup behind each
 *  domain's page (see lib/domain-setup.ts), and turning its two
 *  capabilities on and off. */
import { Hono } from 'hono';
import { z } from 'zod';
import { validate } from '../lib/validate';
import { newId } from '@postey/shared';
import { sendingDnsChecks, sendingDnsReady, zoneFacts } from '../lib/dns';
import { advance, DOMAIN_SELECT, toView, type DomainView } from '../lib/domain-setup';
import { inboxFootprint, memberMailboxes, purgeAddresses } from '../lib/inbox-purge';
import { parseProbe, probeKey, sendProbe } from '../lib/probe';
import { verifyKey, verifySendingByMail } from '../lib/sending-verify';
import type { Bindings, Variables } from '../types';

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

const domainName = z
  .string()
  .max(253)
  .regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i, 'must be a hostname');

type Ctx = { env: Bindings };

/** A zone ID Postey already knows for a zone (the deploy wizard stamps one
 *  for the first domain; every other domain in that zone shares it). It
 *  feeds the deep links into the zone's Email Routing tabs. */
async function knownZoneId(env: Bindings, zoneName: string): Promise<string | null> {
  const row = await env.DB.prepare(
    'SELECT zone_id FROM domains WHERE zone_name = ? AND zone_id IS NOT NULL LIMIT 1'
  )
    .bind(zoneName)
    .first<{ zone_id: string }>();
  return row?.zone_id ?? null;
}

/** Members sign in with their mailbox, so its domain can't lose receiving
 *  (or be deleted) while they exist. */
const memberMailboxError = (owners: string[]): string =>
  `Members sign in with mailboxes on this domain (${owners.join(', ')}). Remove them first.`;

/** `Name <local@domain>` or a bare address: the address part. */
const fromAddress = (from: string): string => (/<([^<>]+)>\s*$/.exec(from)?.[1] ?? from).trim();

async function loadRows(c: Ctx, id?: string): Promise<DomainView[]> {
  const stmt = id
    ? c.env.DB.prepare(`${DOMAIN_SELECT} WHERE d.id = ?`).bind(id)
    : c.env.DB.prepare(`${DOMAIN_SELECT} ORDER BY d.created_at`);
  const rows = await stmt.all<Parameters<typeof toView>[0]>();
  return rows.results.map(toView);
}

/* Fill in the zone a domain lives in (public DNS, capped per call) and reuse
 * a zone_id Postey already knows for that zone - the deploy wizard stamps
 * one for the first domain, and subdomains of it share it. Both feed the
 * checklist's deep links into the right zone's Email Routing tabs. */
async function fillZones(c: Ctx, views: DomainView[]): Promise<void> {
  for (const v of views.filter((v) => !v.zone_name && v.status !== 'archived').slice(0, 5)) {
    const facts = await zoneFacts(v.name);
    if (!facts) continue;
    v.zone_name = facts.zone;
    await c.env.DB.prepare('UPDATE domains SET zone_name = ? WHERE id = ?')
      .bind(facts.zone, v.id)
      .run();
  }
  const known = new Map<string, string>();
  for (const v of views) if (v.zone_name && v.zone_id) known.set(v.zone_name, v.zone_id);
  for (const v of views) {
    const zoneId = v.zone_name && !v.zone_id ? known.get(v.zone_name) : undefined;
    if (!zoneId) continue;
    v.zone_id = zoneId;
    await c.env.DB.prepare('UPDATE domains SET zone_id = ? WHERE id = ? AND zone_id IS NULL')
      .bind(zoneId, v.id)
      .run();
  }
}

/* The list carries everything a row needs: capability state, and for
 * domains still being set up, how far along they are. A plain read by
 * default - every dropdown in the dashboard loads it. `?advance=1` (the
 * Domains page, polled while anything is in setup) also fills zones and
 * advances every domain in setup (capped), which takes DNS lookups and
 * can send verification/test emails. */
app.get('/domains', async (c) => {
  const views = await loadRows(c);
  if (c.req.query('advance') === '1') {
    await fillZones(c, views);
    const email = c.get('user')?.email;
    await Promise.all(
      views
        .filter((v) => v.in_setup)
        .slice(0, 10)
        .map((v) => advance(c.env, v, { userEmail: email }))
    );
  }
  return c.json({ data: views });
});

/** What public DNS says about a name, while it is being typed. */
app.get('/domains/inspect', async (c) => {
  const parsed = domainName.safeParse(c.req.query('name') ?? '');
  if (!parsed.success) return c.json({ error: 'must be a hostname' }, 422);
  const name = parsed.data.toLowerCase();
  const [facts, existing] = await Promise.all([
    zoneFacts(name),
    c.env.DB.prepare('SELECT id FROM domains WHERE name = ?').bind(name).first<{ id: string }>(),
  ]);
  return c.json({
    data: {
      name,
      zone: facts?.zone ?? null,
      is_subdomain: facts?.isSubdomain ?? null,
      cloudflare_dns: facts?.cloudflareDns ?? null,
      apex_routing: facts?.apexRouting ?? null,
      existing_id: existing?.id ?? null,
    },
  });
});

app.post('/domains', validate('json', z.object({ name: domainName })), async (c) => {
  const body = c.req.valid('json');
  const name = body.name.toLowerCase();
  const id = newId('dom');
  const facts = await zoneFacts(name);
  const zoneId = facts ? await knownZoneId(c.env, facts.zone) : null;
  try {
    await c.env.DB.prepare(
      "INSERT INTO domains (id, name, zone_id, zone_name, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)"
    )
      .bind(id, name, zoneId, facts?.zone ?? null, Date.now())
      .run();
  } catch (err) {
    if (err instanceof Error && /UNIQUE/i.test(err.message)) {
      return c.json({ error: 'Domain already exists' }, 409);
    }
    throw err;
  }
  return c.json({ data: { id, name, status: 'pending' } });
});

/* One domain's setup, for the checklist (polled every few seconds while it
 * is open). Includes the per-record sending checks and live zone facts, and
 * advances the domain the same way the list does. */
app.get('/domains/:id/setup', async (c) => {
  const [v] = await loadRows(c, c.req.param('id'));
  if (!v) return c.json({ error: 'Not found' }, 404);
  const [checks, facts] = await Promise.all([
    v.status === 'pending' ? sendingDnsChecks(v.name) : Promise.resolve(null),
    zoneFacts(v.name),
  ]);
  if (facts && facts.zone !== v.zone_name) {
    v.zone_name = facts.zone;
    await c.env.DB.prepare('UPDATE domains SET zone_name = ? WHERE id = ?')
      .bind(facts.zone, v.id)
      .run();
  }
  if (!v.zone_id && v.zone_name) v.zone_id = await knownZoneId(c.env, v.zone_name);
  if (v.status !== 'archived') {
    await advance(c.env, v, { userEmail: c.get('user')?.email, dkim: checks?.dkim });
  }
  return c.json({
    data: {
      domain: v,
      checks,
      zone: facts
        ? {
            zone: facts.zone,
            is_subdomain: facts.isSubdomain,
            cloudflare_dns: facts.cloudflareDns,
            apex_routing: facts.apexRouting,
          }
        : null,
    },
  });
});

/* ── receiving on/off ────────────────────────────────────────────
 * Receiving is on when a domain has inbox addresses; they are created with
 * POST /inbox/addresses. Turning it off removes them and their mail. The
 * Cloudflare side (routing, catch-all) is never touched. */

/** What turning receiving off would remove, for the confirmation. */
app.get('/domains/:id/receiving', async (c) => {
  return c.json({ data: await inboxFootprint(c.env, c.req.param('id')) });
});

app.delete('/domains/:id/receiving', async (c) => {
  const id = c.req.param('id');
  const owners = await memberMailboxes(c.env, { domainId: id });
  if (owners.length) {
    return c.json({ error: memberMailboxError(owners) }, 409);
  }
  await purgeAddresses(c.env, { domainId: id });
  // Turning it back on proves routing again: it may have changed meanwhile.
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(probeKey(id)),
    c.env.DB.prepare('UPDATE domains SET receiving_seen_at = NULL WHERE id = ?').bind(id),
  ]);
  return c.json({ data: { ok: true } });
});

/** Send a receiving test email now (the button, and coming back to the tab). */
app.post('/domains/:id/receiving/test', async (c) => {
  const [v] = await loadRows(c, c.req.param('id'));
  if (!v) return c.json({ error: 'Not found' }, 404);
  if (v.status !== 'active') {
    return c.json(
      { error: `Sending isn't on for ${v.name} yet, and the test email is sent from it.` },
      409
    );
  }
  const probe = await c.env.DB.prepare('SELECT value FROM settings WHERE key = ?')
    .bind(probeKey(v.id))
    .first<{ value: string }>();
  const result = await sendProbe(c.env, v, { auto: false, prev: parseProbe(probe?.value) });
  if (!result.ok) return c.json({ error: result.error }, 502);
  return c.json({ data: result.probe });
});

/* Explicit activation: Unarchive, and "Try again" after a refused
 * verification send (pending domains are otherwise activated by advance()).
 * Re-checks DNS, then proves the account with a real send. */
app.post('/domains/:id/activate', async (c) => {
  const domain = await c.env.DB.prepare('SELECT id, name, zone_name FROM domains WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ id: string; name: string; zone_name: string | null }>();
  if (!domain) return c.json({ error: 'Not found' }, 404);
  const to = c.get('user')?.email;
  if (!to) return c.json({ error: 'Sign in again to send the test email' }, 401);
  if (!(await sendingDnsReady(domain.name))) {
    return c.json(
      {
        error:
          `${domain.name} isn't in Email Sending yet: no cf-bounce DKIM record found. ` +
          `Add it (Cloudflare dashboard › Email Service › Email Sending › Onboard Domain, or ` +
          `\`npx cf@latest email-sending subdomains create -z ${domain.zone_name ?? domain.name} --name ${domain.name}\`), ` +
          `then try again. DNS can take a few minutes to show up.`,
      },
      409
    );
  }
  const result = await verifySendingByMail(c.env, domain, to);
  if (!result.ok) {
    return c.json(
      {
        error:
          `Cloudflare refused a test send from ${domain.name} (${result.error}). ` +
          `The onboarding records exist, so the domain is most likely onboarded in a different ` +
          `Cloudflare account than this instance. Onboard it in this account, then try again.`,
      },
      409
    );
  }
  await c.env.DB.prepare("UPDATE domains SET status = 'active', onboarded_at = ? WHERE id = ?")
    .bind(Date.now(), domain.id)
    .run();
  return c.json({ data: { ok: true } });
});

app.put(
  '/domains/:id',
  validate('json', z.object({ default_from: z.string().max(320).nullable() })),
  async (c) => {
    const id = c.req.param('id');
    const from = c.req.valid('json').default_from?.trim() || null;
    const domain = await c.env.DB.prepare('SELECT name FROM domains WHERE id = ?')
      .bind(id)
      .first<{ name: string }>();
    if (!domain) return c.json({ error: 'Not found' }, 404);
    // Cloudflare only sends from the domain itself, so a default from any
    // other domain would fail on every send that uses it.
    if (
      from &&
      !new RegExp(`^[^\\s@<>]+@${domain.name.replace(/\./g, '\\.')}$`, 'i').test(fromAddress(from))
    ) {
      return c.json(
        { error: `Use an address @${domain.name}, like Acme <hello@${domain.name}>` },
        422
      );
    }
    await c.env.DB.prepare('UPDATE domains SET default_from = ? WHERE id = ?').bind(from, id).run();
    return c.json({ data: { ok: true } });
  }
);

// Archive: keeps the domain and its history but stops sending immediately -
// the send worker refuses any non-'active' status. Receiving is separate and
// keeps working for its addresses. Reversible via activate (which proves the
// account again before sending turns back on).
app.post('/domains/:id/archive', async (c) => {
  const { meta } = await c.env.DB.prepare(
    "UPDATE domains SET status = 'archived' WHERE id = ? AND status = 'active'"
  )
    .bind(c.req.param('id'))
    .run();
  if (!meta.changes) return c.json({ error: 'Domain not found or not active' }, 409);
  return c.json({ data: { ok: true } });
});

app.delete('/domains/:id', async (c) => {
  const id = c.req.param('id');
  const exists = await c.env.DB.prepare('SELECT 1 AS ok FROM domains WHERE id = ?')
    .bind(id)
    .first();
  if (!exists) return c.json({ error: 'Not found' }, 404);
  const used = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE domain_id = ?')
    .bind(id)
    .first<{ n: number }>();
  if ((used?.n ?? 0) > 0) {
    return c.json({ error: 'Domain has send history; archive it instead' }, 409);
  }
  const owners = await memberMailboxes(c.env, { domainId: id });
  if (owners.length) {
    return c.json({ error: memberMailboxError(owners) }, 409);
  }
  // Detach scoped resources first so the FK references never dangle: scoped
  // keys are revoked and unscoped, scoped templates become shared, scoped
  // suppressions go with the domain, inbox addresses go with their mail,
  // and its setup state is forgotten.
  await purgeAddresses(c.env, { domainId: id });
  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE api_keys SET domain_id = NULL, revoked_at = COALESCE(revoked_at, ?) WHERE domain_id = ?'
    ).bind(Date.now(), id),
    c.env.DB.prepare('UPDATE templates SET domain_id = NULL WHERE domain_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM suppressions WHERE domain_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM settings WHERE key IN (?, ?, ?, ?)').bind(
      verifyKey(id),
      probeKey(id),
      `lease:verify:${id}`,
      `lease:probe:${id}`
    ),
    c.env.DB.prepare('DELETE FROM domains WHERE id = ?').bind(id),
  ]);
  return c.json({ data: { ok: true } });
});

export const domainsRoute = app;

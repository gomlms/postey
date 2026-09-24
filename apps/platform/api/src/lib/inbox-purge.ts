/**
 * Removes inbox addresses and everything stored for them: message rows, R2
 * bodies, and the attachment blobs each body's manifest names. Used when an
 * address is removed, when a domain's receiving is turned off, and when a
 * domain is deleted - so none of them leaves orphaned rows or objects.
 */
import type { Bindings } from '../types';

type Scope = { addressId: string } | { domainId: string };

export async function purgeAddresses(env: Bindings, scope: Scope): Promise<void> {
  const [column, id] =
    'addressId' in scope ? ['address_id', scope.addressId] : ['domain_id', scope.domainId];
  const keys = await env.DB.prepare(
    `SELECT body_r2_key FROM inbox_messages WHERE ${column} = ? AND body_r2_key IS NOT NULL`
  )
    .bind(id)
    .all<{ body_r2_key: string }>();
  await Promise.all(
    keys.results.map(async (k) => {
      try {
        const obj = await env.BODIES.get(k.body_r2_key);
        const manifest = obj
          ? ((await obj.json()) as { attachments?: { key: string }[] }).attachments
          : undefined;
        await Promise.all(
          (manifest ?? []).map((a) => env.BODIES.delete(a.key).catch(() => undefined))
        );
        await env.BODIES.delete(k.body_r2_key);
      } catch {
        /* a missing body must not block removal */
      }
    })
  );
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM inbox_messages WHERE ${column} = ?`).bind(id),
    env.DB.prepare(
      `DELETE FROM inbox_addresses WHERE ${'addressId' in scope ? 'id' : 'domain_id'} = ?`
    ).bind(id),
  ]);
}

/** How much a purge would remove, for confirmations. */
export async function inboxFootprint(
  env: Bindings,
  domainId: string
): Promise<{ addresses: number; messages: number }> {
  const row = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM inbox_addresses WHERE domain_id = ?1) AS addresses,
            (SELECT COUNT(*) FROM inbox_messages WHERE domain_id = ?1) AS messages`
  )
    .bind(domainId)
    .first<{ addresses: number; messages: number }>();
  return { addresses: row?.addresses ?? 0, messages: row?.messages ?? 0 };
}

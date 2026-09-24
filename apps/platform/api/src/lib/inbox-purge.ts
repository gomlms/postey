/**
 * Removes inbox addresses and everything stored for them: message rows, R2
 * bodies, and the attachment blobs each body's manifest names. Used when an
 * address is removed, when a domain's receiving is turned off, and when a
 * domain is deleted - so none of them leaves orphaned rows or objects.
 */
import type { Bindings } from '../types';

type Scope = { addressId: string } | { domainId: string };

/** Stored attachments per message: the inbound worker keeps at most 20,
 *  at inbox/<id>/att/0..19. Deleting a key that doesn't exist is fine. */
const MAX_ATTACHMENTS = 20;
/** Messages per R2 delete call: (1 body + 20 attachments) × 45 < 1000 keys. */
const CHUNK = 45;

export async function purgeAddresses(env: Bindings, scope: Scope): Promise<void> {
  const [column, id] =
    'addressId' in scope ? ['address_id', scope.addressId] : ['domain_id', scope.domainId];
  const rows = (
    await env.DB.prepare(`SELECT id, body_r2_key FROM inbox_messages WHERE ${column} = ?`)
      .bind(id)
      .all<{ id: string; body_r2_key: string | null }>()
  ).results;

  // Chunk by chunk: a chunk's rows go only after its objects are gone, so a
  // failure part-way leaves every remaining row still pointing at its files
  // (and a retry picks up where this stopped) instead of orphaning them.
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const keys = chunk.flatMap((r) => [
      ...(r.body_r2_key ? [r.body_r2_key] : []),
      ...Array.from({ length: MAX_ATTACHMENTS }, (_, n) => `inbox/${r.id}/att/${n}`),
    ]);
    await env.BODIES.delete(keys);
    await env.DB.prepare(
      `DELETE FROM inbox_messages WHERE id IN (${chunk.map(() => '?').join(', ')})`
    )
      .bind(...chunk.map((r) => r.id))
      .run();
  }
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

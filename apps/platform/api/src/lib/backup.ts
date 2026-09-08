import type { Bindings } from '../types';

/**
 * Nightly export of the D1 records into the instance's own R2 bucket, as
 * one JSON-lines file per table under backups/<date>/, plus a manifest.
 * No configuration: it runs at 02:00 UTC from the cron trigger the wizard
 * sets, and keeps the last KEEP_DAYS days. Bodies and attachments already
 * live in the same bucket, so a date folder plus the bodies/ and inbox/
 * prefixes is a complete copy of the instance.
 *
 * Big tables stream through an R2 multipart upload in ~5 MB parts, paged by
 * rowid, so memory stays flat however large the email log gets.
 */
const TABLES = [
  'users',
  'domains',
  'api_keys',
  'messages',
  'message_recipients',
  'message_events',
  'suppressions',
  'templates',
  'webhooks',
  'webhook_deliveries',
  'inbox_addresses',
  'inbox_messages',
  'settings',
] as const;

const KEEP_DAYS = 14;
const PAGE = 1000;
const PART_BYTES = 5 * 1024 * 1024;

export interface BackupSummary {
  date: string;
  at: number;
  rows: Record<string, number>;
}

export async function runBackup(env: Bindings): Promise<BackupSummary> {
  const at = Date.now();
  const date = new Date(at).toISOString().slice(0, 10);
  const prefix = `backups/${date}/`;
  const rows: Record<string, number> = {};

  for (const table of TABLES) {
    rows[table] = await exportTable(env, table, `${prefix}${table}.jsonl`).catch((err) => {
      // A table that does not exist yet (older schema) is skipped, not fatal.
      console.error(`backup: ${table} failed:`, err);
      return -1;
    });
  }

  await env.BODIES.put(
    `${prefix}manifest.json`,
    JSON.stringify({ version: env.POSTEY_VERSION ?? null, created_at: at, date, tables: rows }),
    { httpMetadata: { contentType: 'application/json' } }
  );

  await pruneOld(env, at);

  const summary: BackupSummary = { date, at, rows };
  await env.DB.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
    .bind('last_backup', JSON.stringify(summary))
    .run();
  return summary;
}

/** Last completed backup, for the Overview's quiet status line. */
export async function lastBackup(env: Bindings): Promise<BackupSummary | null> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'last_backup'")
    .first<{ value: string }>()
    .catch(() => null);
  if (!row) return null;
  try {
    return JSON.parse(row.value) as BackupSummary;
  } catch {
    return null;
  }
}

async function exportTable(env: Bindings, table: string, key: string): Promise<number> {
  const encoder = new TextEncoder();
  let upload: R2MultipartUpload | null = null;
  const parts: R2UploadedPart[] = [];
  let buffer: Uint8Array[] = [];
  let buffered = 0;
  let count = 0;
  let lastRowid = 0;

  const flush = async (): Promise<void> => {
    if (buffered === 0) return;
    const chunk = concat(buffer, buffered);
    buffer = [];
    buffered = 0;
    if (!upload) upload = await env.BODIES.createMultipartUpload(key);
    parts.push(await upload.uploadPart(parts.length + 1, chunk));
  };

  for (;;) {
    const page = await env.DB.prepare(
      `SELECT rowid AS _rowid, * FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ?`
    )
      .bind(lastRowid, PAGE)
      .all<Record<string, unknown> & { _rowid: number }>();
    if (page.results.length === 0) break;
    for (const { _rowid, ...row } of page.results) {
      lastRowid = Number(_rowid);
      const line = encoder.encode(`${JSON.stringify(row)}\n`);
      buffer.push(line);
      buffered += line.byteLength;
      count++;
    }
    if (buffered >= PART_BYTES) await flush();
    if (page.results.length < PAGE) break;
  }

  // Read through a function: `upload` is only ever assigned inside flush(),
  // which TypeScript's flow analysis cannot see.
  const started = (): R2MultipartUpload | null => upload;
  if (!started()) {
    // Small table: a single put, no multipart bookkeeping.
    await env.BODIES.put(key, concat(buffer, buffered), {
      httpMetadata: { contentType: 'application/x-ndjson' },
    });
    return count;
  }
  await flush();
  await (started() as R2MultipartUpload).complete(parts);
  return count;
}

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** Delete backup folders older than KEEP_DAYS. Folder names are dates. */
async function pruneOld(env: Bindings, now: number): Promise<void> {
  const cutoff = new Date(now - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const listing = await env.BODIES.list({ prefix: 'backups/', delimiter: '/' });
  for (const folder of listing.delimitedPrefixes) {
    const date = folder.slice('backups/'.length, -1);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= cutoff) continue;
    let cursor: string | undefined;
    do {
      const objects = await env.BODIES.list({ prefix: folder, cursor });
      if (objects.objects.length) await env.BODIES.delete(objects.objects.map((o) => o.key));
      cursor = objects.truncated ? objects.cursor : undefined;
    } while (cursor);
  }
}

-- Receiving is proven by mail actually reaching the inbound worker, not by a
-- special probe: any message Email Routing delivers for a domain (Postey's
-- test email, a real email, even spam) proves MX -> routing -> worker.
-- The inbound worker stamps this on every delivery (at most once a minute).
ALTER TABLE domains ADD COLUMN receiving_seen_at INTEGER;
--> statement-breakpoint
-- Carry over what is already known: a probe that landed, or stored mail.
UPDATE domains SET receiving_seen_at = (
  SELECT MAX(t) FROM (
    SELECT json_extract(s.value, '$.received_at') AS t FROM settings s
      WHERE s.key = 'receiving_probe:' || domains.id
    UNION ALL
    SELECT MAX(m.created_at) FROM inbox_messages m WHERE m.domain_id = domains.id
  )
);
--> statement-breakpoint
-- Receiving is now on exactly when a domain has inbox addresses. Addresses
-- that were requested at setup but waiting for the probe are created now.
INSERT INTO inbox_addresses (id, domain_id, local_part, created_at)
SELECT 'adr_' || lower(hex(randomblob(12))), d.id,
       lower(json_extract(s.value, '$.local_part')),
       CAST(COALESCE(json_extract(s.value, '$.at'), d.created_at) AS INTEGER)
FROM settings s JOIN domains d ON s.key = 'domain_setup:' || d.id
WHERE json_extract(s.value, '$.receive') = 1
  AND json_extract(s.value, '$.local_part') IS NOT NULL
  AND json_extract(s.value, '$.address_id') IS NULL
ON CONFLICT (domain_id, local_part) DO NOTHING;
--> statement-breakpoint
DELETE FROM settings WHERE key LIKE 'domain_setup:%';
--> statement-breakpoint
-- Probe state is re-created in the new shape on the next test email.
DELETE FROM settings WHERE key LIKE 'receiving_probe:%';

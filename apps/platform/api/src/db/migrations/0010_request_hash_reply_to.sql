-- Additive only: safe to apply before the new workers are live.

-- SHA-256 of a send request's payload. A reused idempotency key with a
-- different payload is refused (409) instead of replaying or re-sending
-- something else under the same id.
ALTER TABLE messages ADD COLUMN request_hash TEXT;
--> statement-breakpoint
-- The Reply-To of received mail: contact forms and help desks send from
-- noreply@ with the customer in Reply-To, and replies must go there.
ALTER TABLE inbox_messages ADD COLUMN reply_to_email TEXT;
--> statement-breakpoint
-- Threading a follow-up to earlier received mail, and skipping a
-- redelivered copy of the same message.
CREATE INDEX IF NOT EXISTS idx_inbox_messages_message_id ON inbox_messages(message_id_header)
  WHERE message_id_header IS NOT NULL;
--> statement-breakpoint
-- The email log pages on (created_at, id), so emails sent in the same
-- millisecond are never skipped at a page boundary.
CREATE INDEX IF NOT EXISTS idx_messages_log ON messages(created_at DESC, id DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_messages_domain_log ON messages(domain_id, created_at DESC, id DESC);
